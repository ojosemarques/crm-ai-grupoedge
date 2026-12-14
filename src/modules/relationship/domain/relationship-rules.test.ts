import { describe, expect, it } from "vitest";

import {
  addBusinessDays,
  defaultTemplateItems,
  demandDueAt,
  nextOccurrence,
  nextPhaseWhenComplete,
  nextWeekdayOnOrAfter,
  projectRelationship,
  recurrenceActive,
  renderMessage,
  suggestHealth,
  templateDueAt,
  weekStartOf,
} from "./relationship-rules";

const tz = "America/Sao_Paulo";
const item = (overrides: Partial<Parameters<typeof projectRelationship>[1][number]>) => ({ id: overrides.id ?? Math.random().toString(16), phase: "WELCOME", kind: "DO", title: "x", status: "OPEN", required: true, recurrence: "NONE", dueAt: null, position: 0, ...overrides });

describe("prazos do template", () => {
  it("calcula V+2 às 18h locais e deixa sem prazo o que depende de D0", () => {
    const anchors = { saleAt: new Date("2026-12-14T13:00:00Z"), integrationAt: null, renewalAt: null };
    expect(templateDueAt({ anchor: "SALE", offsetDays: 2 }, anchors, tz)?.toISOString()).toBe("2026-12-16T21:00:00.000Z");
    expect(templateDueAt({ anchor: "INTEGRATION", offsetDays: -1 }, anchors, tz)).toBeNull();
  });
  it("usa o dia local da âncora, mesmo perto da meia-noite UTC", () => {
    const anchors = { saleAt: new Date("2026-12-15T01:30:00Z"), integrationAt: null, renewalAt: null };
    expect(templateDueAt({ anchor: "SALE", offsetDays: 0 }, anchors, tz)?.toISOString()).toBe("2026-12-14T21:00:00.000Z");
  });
  it("tem chaves únicas no template padrão", () => {
    expect(new Set(defaultTemplateItems.map((entry) => entry.key)).size).toBe(defaultTemplateItems.length);
  });
});

describe("recorrências", () => {
  it("sexta na mesma data ou depois", () => {
    expect(nextWeekdayOnOrAfter("2026-12-14", 5)).toBe("2026-12-18");
    expect(nextWeekdayOnOrAfter("2026-12-18", 5)).toBe("2026-12-18");
    expect(weekStartOf("2026-12-20")).toBe("2026-12-14");
  });
  it("não começa antes do início e respeita os intervalos", () => {
    expect(nextOccurrence("WEEKLY_FRI", "2026-12-21", "2026-12-14")).toBe("2026-12-25");
    expect(nextOccurrence("EVERY_15_DAYS", "2026-12-01", "2026-12-14")).toBe("2026-12-16");
    expect(nextOccurrence("EVERY_15_DAYS", "2026-12-01", "2026-12-16")).toBe("2026-12-16");
    expect(nextOccurrence("MONTHLY", "2026-01-31", "2026-02-10")).toBe("2026-02-28");
    expect(nextOccurrence("NONE", "2026-01-31", "2026-02-10")).toBeNull();
  });
  it("só vale da fase do item em diante", () => {
    expect(recurrenceActive("ADOPTION", "WELCOME")).toBe(false);
    expect(recurrenceActive("ADOPTION", "ONGOING")).toBe(true);
    expect(recurrenceActive("ADOPTION", "PAUSED")).toBe(false);
  });
});

describe("fases", () => {
  it("avança quando todos os obrigatórios da fase fecham", () => {
    const items = [item({ status: "DONE" }), item({ status: "SKIPPED" }), item({ required: false, status: "OPEN" }), item({ phase: "INTEGRATION", status: "OPEN" })];
    expect(nextPhaseWhenComplete("WELCOME", items)).toBe("INTEGRATION");
    expect(nextPhaseWhenComplete("WELCOME", [...items, item({ status: "WAITING_CLIENT" })])).toBeNull();
    expect(nextPhaseWhenComplete("ONGOING", items)).toBeNull();
    expect(nextPhaseWhenComplete("WELCOME", [])).toBeNull();
  });
});

describe("projeção", () => {
  it("escolhe o próximo passo pelo prazo e conta pendências e atrasos", () => {
    const now = new Date("2026-12-14T15:00:00Z");
    const projection = projectRelationship("WELCOME", [
      item({ id: "a", title: "Grupo", status: "DONE", position: 0 }),
      item({ id: "b", title: "Formulário", kind: "ASK_CLIENT", dueAt: new Date("2026-12-13T21:00:00Z"), position: 1 }),
      item({ id: "c", title: "Agendar", kind: "ASK_CLIENT", dueAt: new Date("2026-12-15T21:00:00Z"), position: 2 }),
      item({ id: "d", title: "Demanda", kind: "DEMAND", required: false, dueAt: new Date("2026-12-20T21:00:00Z"), position: 3 }),
    ], now);
    expect(projection).toMatchObject({ stepLabel: "Formulário", nextItemId: "b", progressDone: 1, progressTotal: 3, openClientPendingCount: 2, openDemandCount: 1, overdueCount: 1 });
  });
});

describe("demandas", () => {
  it("prazo por prioridade em dias úteis", () => {
    expect(addBusinessDays("2026-12-18", 1)).toBe("2026-12-21");
    const friday = new Date("2026-12-18T13:00:00Z");
    expect(demandDueAt("HIGH", friday, tz).toISOString()).toBe("2026-12-21T21:00:00.000Z");
    expect(demandDueAt("URGENT", friday, tz).toISOString()).toBe("2026-12-18T17:00:00.000Z");
    expect(demandDueAt("URGENT", new Date("2026-12-18T20:00:00Z"), tz).toISOString()).toBe("2026-12-21T15:00:00.000Z");
  });
});

describe("saúde sugerida", () => {
  const base = { phase: "ONGOING" as const, integratedAt: new Date("2026-11-01T00:00:00Z"), lastAccessAt: new Date("2026-12-13T00:00:00Z"), usageKnown: true, activePeople7: 3, overdueClientPendingDays: 0, overdueUrgentDemands: 0, reportMissedLastWeek: false, reportsUnopenedStreak: 0, latestNps: null };
  const now = new Date("2026-12-14T12:00:00Z");
  it("saudável sem sinais", () => expect(suggestHealth(base, now).health).toBe("HEALTHY"));
  it("atenção com 7 dias sem acesso e risco com 14", () => {
    expect(suggestHealth({ ...base, lastAccessAt: new Date("2026-12-07T12:00:00Z") }, now).health).toBe("ATTENTION");
    expect(suggestHealth({ ...base, lastAccessAt: new Date("2026-11-30T12:00:00Z") }, now).health).toBe("RISK");
  });
  it("risco por pendência parada ou nota baixa", () => {
    expect(suggestHealth({ ...base, overdueClientPendingDays: 10 }, now).health).toBe("RISK");
    expect(suggestHealth({ ...base, latestNps: 5 }, now).reasons).toContain("Nota de satisfação 5");
  });
  it("sem dados nem integração fica sem avaliação", () => {
    expect(suggestHealth({ ...base, phase: "WELCOME", integratedAt: null, usageKnown: false }, now).health).toBe("UNKNOWN");
  });
});

describe("mensagens", () => {
  it("troca variáveis e marca as vazias como a definir", () => {
    expect(renderMessage("Olá, {cliente}! {plano_30} {desconhecida}", { cliente: "Gabinete X", responsavel: "M", plano_30: "" })).toBe("Olá, Gabinete X! a definir {desconhecida}");
  });
});
