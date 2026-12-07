import { describe, expect, it } from "vitest";

import {
  buildBurnup, criterionResult, effectiveProgressBps, evaluateKpi, expectedKpiValue, initiativeHealth, monthsBetween, objectiveProgressBps, statusAt, weeklyFocus,
  type HealthInput, type KpiDefinition,
} from "./roadmap-rules";

const attendance: KpiDefinition = { unit: "BPS", direction: "UP", baselineValue: 3840, baselineDate: "2026-12-07", targetValue: 5000, targetDate: "2027-03-31" };
const cac: KpiDefinition = { unit: "CENTS", direction: "DOWN", baselineValue: 143_386, baselineDate: "2026-12-07", targetValue: 125_100, targetDate: "2027-06-30" };
const value = (amount: number) => ({ state: "VALUE" as const, value: amount });

describe("avaliação de KPI", () => {
  it("compara com a meta proporcional ao tempo entre a linha de base e a meta", () => {
    const expected = expectedKpiValue(attendance, "2027-01-31", "2026-12-01")!;
    expect(expected).toBeGreaterThan(3840);
    expect(expected).toBeLessThan(5000);
    expect(evaluateKpi(attendance, value(Math.round(expected)), "2027-01-31", "2026-12-01").tone).toBe("GREEN");
    expect(evaluateKpi(attendance, value(Math.round(expected * 0.85)), "2027-01-31", "2026-12-01").tone).toBe("YELLOW");
    expect(evaluateKpi(attendance, value(Math.round(expected * 0.5)), "2027-01-31", "2026-12-01").tone).toBe("RED");
  });

  it("depois da data da meta compara com a meta cheia", () => {
    expect(expectedKpiValue(attendance, "2027-05-01", "2026-12-01")).toBe(5000);
    const result = evaluateKpi(attendance, value(5100), "2027-05-01", "2026-12-01");
    expect(result).toMatchObject({ tone: "GREEN", met: true, progressBps: 10_000 });
  });

  it("inverte a regra para direção DOWN", () => {
    expect(evaluateKpi(cac, value(120_000), "2027-07-01", "2026-12-01")).toMatchObject({ tone: "GREEN", met: true });
    expect(evaluateKpi(cac, value(140_000), "2027-07-01", "2026-12-01").tone).toBe("YELLOW");
    expect(evaluateKpi(cac, value(200_000), "2027-07-01", "2026-12-01")).toMatchObject({ tone: "RED", met: false });
  });

  it("teto já cumprido na base não é interpolado (CPL abaixo do limite)", () => {
    const cpl: KpiDefinition = { unit: "CENTS", direction: "DOWN", baselineValue: 2087, baselineDate: "2026-12-07", targetValue: 3500, targetDate: "2027-06-30" };
    expect(expectedKpiValue(cpl, "2027-01-15", "2026-12-01")).toBe(3500);
    expect(evaluateKpi(cpl, value(3000), "2027-01-15", "2026-12-01").tone).toBe("GREEN");
  });

  it("sem dado não vira zero: Indisponível e Sem base ficam neutros", () => {
    expect(evaluateKpi(attendance, { state: "NOT_AVAILABLE", value: null }, "2027-01-31", "2026-12-01")).toMatchObject({ tone: "NEUTRAL", met: null, progressBps: null });
    expect(evaluateKpi(attendance, { state: "NO_DENOMINATOR", value: null }, "2027-01-31", "2026-12-01")).toMatchObject({ tone: "NEUTRAL", met: null });
    expect(evaluateKpi(attendance, null, "2027-01-31", "2026-12-01").tone).toBe("NEUTRAL");
  });

  it("contagem com base zero não fica vermelha antes de haver algo esperado", () => {
    const publicContracts: KpiDefinition = { unit: "COUNT", direction: "UP", baselineValue: 0, baselineDate: "2026-12-05", targetValue: 7, targetDate: "2027-03-31" };
    expect(evaluateKpi(publicContracts, { state: "ZERO", value: 0 }, "2026-12-10", "2026-12-01").tone).toBe("GREEN");
    expect(evaluateKpi(publicContracts, { state: "ZERO", value: 0 }, "2027-03-01", "2026-12-01").tone).toBe("RED");
  });

  it("booleano: atingido é verde; vencido sem atingir é vermelho", () => {
    const legal: KpiDefinition = { unit: "BOOLEAN", direction: "UP", baselineValue: 0, baselineDate: null, targetValue: 1, targetDate: "2027-09-30" };
    expect(evaluateKpi(legal, value(1), "2027-05-01", "2026-12-01").tone).toBe("GREEN");
    expect(evaluateKpi(legal, { state: "ZERO", value: 0 }, "2027-05-01", "2026-12-01").tone).toBe("NEUTRAL");
    expect(evaluateKpi(legal, { state: "ZERO", value: 0 }, "2027-10-01", "2026-12-01").tone).toBe("RED");
  });
});

const baseInitiative: HealthInput = {
  status: "EM_ANDAMENTO", horizon: "AGORA", startDate: "2026-12-01", endDate: "2027-03-31", ownerLabel: "dev", ownerUserId: null,
  progressBps: 2000, blocker: null, lastTouchedAt: "2026-12-07", kpis: [], dependencies: [],
};

describe("saúde da iniciativa", () => {
  it("fica no caminho quando nada dispara", () => {
    expect(initiativeHealth(baseInitiative, "2026-12-10")).toEqual({ health: "GREEN", reasons: ["No caminho."] });
  });

  it("correr atrás: bloqueada, sem resultado, vencida, KPI vermelho, sem dono e sem check-in", () => {
    expect(initiativeHealth({ ...baseInitiative, status: "BLOQUEADO", blocker: "Política da Meta" }, "2026-12-10").reasons[0]).toContain("Política da Meta");
    expect(initiativeHealth({ ...baseInitiative, status: "RODANDO_SEM_RESULTADO" }, "2026-12-10").health).toBe("RED");
    expect(initiativeHealth({ ...baseInitiative, endDate: "2026-12-09" }, "2026-12-10").health).toBe("RED");
    expect(initiativeHealth({ ...baseInitiative, kpis: [{ code: "K01", tone: "RED" }] }, "2026-12-10").reasons).toContain("Meta K01 no vermelho.");
    expect(initiativeHealth({ ...baseInitiative, ownerLabel: null }, "2026-12-10").health).toBe("RED");
    expect(initiativeHealth(baseInitiative, "2026-12-30").reasons.join(" ")).toContain("sem avanço registrado");
  });

  it("iniciativa de Agora que ainda não começou não cobra check-in", () => {
    expect(initiativeHealth({ ...baseInitiative, startDate: "2027-01-04" }, "2026-12-30").health).toBe("GREEN");
  });

  it("atenção: prazo curto com pouco progresso, a confirmar, KPI amarelo e dependência aberta", () => {
    expect(initiativeHealth({ ...baseInitiative, endDate: "2026-12-20", lastTouchedAt: "2026-12-10" }, "2026-12-12").health).toBe("YELLOW");
    expect(initiativeHealth({ ...baseInitiative, status: "A_CONFIRMAR" }, "2026-12-10").health).toBe("YELLOW");
    expect(initiativeHealth({ ...baseInitiative, kpis: [{ code: "K02", tone: "YELLOW" }] }, "2026-12-10").health).toBe("YELLOW");
    expect(initiativeHealth({ ...baseInitiative, dependencies: [{ code: "T41", status: "BLOQUEADO" }] }, "2026-12-10").reasons).toContain("Depende de T41, ainda não entregue.");
  });

  it("Depois sem datas fica sem prazo; concluída e descartada encerram", () => {
    expect(initiativeHealth({ ...baseInitiative, horizon: "DEPOIS", startDate: null, endDate: null }, "2026-12-10").health).toBe("NO_DATE");
    expect(initiativeHealth({ ...baseInitiative, status: "CONCLUIDO" }, "2026-12-10").health).toBe("DONE");
    expect(initiativeHealth({ ...baseInitiative, status: "DESCARTADO" }, "2026-12-10").health).toBe("DONE");
  });
});

describe("progresso", () => {
  it("usa as tarefas quando existem e o manual quando não", () => {
    expect(effectiveProgressBps({ status: "EM_ANDAMENTO", progressBps: 1000, tasksTotal: 4, tasksDone: 3 })).toBe(7500);
    expect(effectiveProgressBps({ status: "EM_ANDAMENTO", progressBps: 1000, tasksTotal: 0, tasksDone: 0 })).toBe(1000);
    expect(effectiveProgressBps({ status: "CONCLUIDO", progressBps: 0, tasksTotal: 2, tasksDone: 0 })).toBe(10_000);
  });

  it("objetivo pondera pela prioridade e ignora as descartadas", () => {
    expect(objectiveProgressBps([{ status: "RODANDO", priority: 1, progressBps: 10_000 }, { status: "DO_ZERO", priority: 5, progressBps: 0 }])).toBe(Math.round(10_000 * 5 / 6));
    expect(objectiveProgressBps([{ status: "DESCARTADO", priority: 1, progressBps: 0 }])).toBeNull();
  });

  it("foco da semana ordena por crítico, prioridade e prazo", () => {
    const item = (id: string, extra: Partial<Parameters<typeof weeklyFocus>[0][number]>) => ({ id, status: "DO_ZERO" as const, horizon: "AGORA" as const, critical: false, priority: 3, endDate: "2027-03-01", sortOrder: 0, ...extra });
    const focus = weeklyFocus([item("a", {}), item("b", { critical: true, priority: 2 }), item("c", { priority: 1 }), item("d", { horizon: "PROXIMO", critical: true }), item("e", { status: "CONCLUIDO", critical: true })]);
    expect(focus.map((entry) => entry.id)).toEqual(["b", "c", "a"]);
  });
});

describe("burn-up", () => {
  it("reconstrói o status pelos eventos e mostra só o plano antes do histórico", () => {
    expect(statusAt("CONCLUIDO", [{ at: "2027-02-10", from: "EM_ANDAMENTO", to: "CONCLUIDO" }], "2027-01-31")).toBe("EM_ANDAMENTO");
    expect(statusAt("CONCLUIDO", [{ at: "2027-02-10", from: "EM_ANDAMENTO", to: "CONCLUIDO" }], "2027-02-28")).toBe("CONCLUIDO");
    const burnup = buildBurnup({
      periodStart: "2026-12-01", periodEnd: "2027-03-31", today: "2027-02-15", historyStart: "2026-12-07",
      initiatives: [
        { status: "CONCLUIDO", endDate: "2027-01-31", changes: [{ at: "2027-02-10", from: "EM_ANDAMENTO", to: "CONCLUIDO" }] },
        { status: "RODANDO", endDate: "2027-03-31", changes: [] },
        { status: "DESCARTADO", endDate: "2027-01-31", changes: [] },
      ],
    });
    expect(burnup.months).toEqual(monthsBetween("2026-12-01", "2027-03-31"));
    expect(burnup.planned).toEqual([0, 1, 1, 2]);
    expect(burnup.actual).toEqual([1, 1, 2, null]);
    expect(buildBurnup({ periodStart: "2026-11-01", periodEnd: "2026-12-31", today: "2026-12-15", historyStart: "2026-12-07", initiatives: [] }).actual).toEqual([null, 0]);
  });
});

describe("critério de marco", () => {
  it("critério ligado a KPI com valor é avaliado sozinho; sem valor vale o manual", () => {
    expect(criterionResult({ met: false, kpiId: "k" }, { tone: "GREEN", expected: 1, attainmentBps: 10_000, progressBps: 10_000, met: true })).toEqual({ met: true, auto: true });
    expect(criterionResult({ met: false, kpiId: "k" }, { tone: "NEUTRAL", expected: 1, attainmentBps: null, progressBps: null, met: null })).toEqual({ met: false, auto: false });
    expect(criterionResult({ met: null, kpiId: null }, undefined)).toEqual({ met: null, auto: false });
  });
});
