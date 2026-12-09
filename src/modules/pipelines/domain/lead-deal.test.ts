import { describe, expect, it } from "vitest";

import {
  compareDealQueue,
  dealReturnStatus,
  dealReturnTaskSourceKey,
  dealReturnTaskSourcePrefix,
  isDealStageCode,
  leadDealInputSchema,
  stageRequiresDealDetails,
} from "@/modules/pipelines/domain/lead-deal";
import { buildNegotiationSummary } from "@/modules/pipelines/domain/negotiation-summary";

describe("dados da negociação do lead", () => {
  it("exige os dados apenas ao mover manualmente para Proposta ou Em negociação", () => {
    expect(isDealStageCode("PROPOSAL")).toBe(true);
    expect(isDealStageCode("NEGOTIATION")).toBe(true);
    expect(isDealStageCode("CLIENT")).toBe(false);
    expect(stageRequiresDealDetails("NEGOTIATION", "PIPELINE_BOARD")).toBe(true);
    expect(stageRequiresDealDetails("PROPOSAL", "PIPELINE_LIST")).toBe(true);
    expect(stageRequiresDealDetails("PROPOSAL", "LEAD_CARD")).toBe(true);
    expect(stageRequiresDealDetails("MEETING_COMPLETED", "PIPELINE_BOARD")).toBe(false);
    // Fluxos integrados (reunião, proposta registrada no negócio) não são bloqueados.
    expect(stageRequiresDealDetails("PROPOSAL", "MEETING", "MEETING_COMPLETED")).toBe(false);
    expect(stageRequiresDealDetails("PROPOSAL", "OPPORTUNITY_CARD", "PROPOSAL_REGISTERED")).toBe(false);
    expect(stageRequiresDealDetails("NEGOTIATION", "SYSTEM")).toBe(false);
  });

  it("valida data de retorno, valor previsto e resumo", () => {
    const valid = leadDealInputSchema.safeParse({ returnAt: "2026-12-10T10:00", valueCents: 650_000, summary: "Aguardando aprovação do contrato", expectedCloseDate: "" });
    expect(valid.success).toBe(true);
    expect(valid.data?.expectedCloseDate).toBeNull();
    expect(leadDealInputSchema.safeParse({ returnAt: "", valueCents: 650_000, summary: "ok ok" }).success).toBe(false);
    expect(leadDealInputSchema.safeParse({ returnAt: "2026-12-10", valueCents: 650_000, summary: "ok ok" }).success).toBe(false);
    expect(leadDealInputSchema.safeParse({ returnAt: "2026-12-10T10:00", valueCents: 0, summary: "ok ok" }).success).toBe(false);
    expect(leadDealInputSchema.safeParse({ returnAt: "2026-12-10T10:00", valueCents: 10.5, summary: "ok ok" }).success).toBe(false);
    expect(leadDealInputSchema.safeParse({ returnAt: "2026-12-10T10:00", valueCents: 100, summary: "  " }).success).toBe(false);
    expect(leadDealInputSchema.safeParse({ returnAt: "2026-12-10T10:00", valueCents: 100, summary: "Resumo", extra: true }).success).toBe(false);
  });

  it("identifica as tarefas de retorno de cada lead", () => {
    expect(dealReturnTaskSourceKey("lead-1", "abc")).toBe("lead-deal-return:lead-1:abc");
    expect(dealReturnTaskSourceKey("lead-1", "abc").startsWith(dealReturnTaskSourcePrefix("lead-1"))).toBe(true);
    expect(dealReturnTaskSourceKey("lead-10", "abc").startsWith(dealReturnTaskSourcePrefix("lead-1"))).toBe(false);
  });

  it("classifica o retorno em atrasado, hoje, agendado ou ausente", () => {
    const now = new Date("2026-12-09T15:00:00.000Z");
    const today = { start: new Date("2026-12-09T03:00:00.000Z"), end: new Date("2026-12-10T03:00:00.000Z") };
    expect(dealReturnStatus(null, now, today)).toBe("MISSING");
    expect(dealReturnStatus(new Date("2026-12-08T13:00:00.000Z"), now, today)).toBe("OVERDUE");
    expect(dealReturnStatus(new Date("2026-12-09T13:00:00.000Z"), now, today)).toBe("OVERDUE");
    expect(dealReturnStatus(new Date("2026-12-09T20:00:00.000Z"), now, today)).toBe("TODAY");
    expect(dealReturnStatus(new Date("2026-12-10T13:00:00.000Z"), now, today)).toBe("UPCOMING");
  });

  it("ordena a fila com sem retorno primeiro e depois pela data", () => {
    const entered = new Date("2026-12-01T00:00:00.000Z");
    const items = [
      { id: "c", returnAt: new Date("2026-12-12T00:00:00.000Z"), enteredAt: entered },
      { id: "a", returnAt: null, enteredAt: entered },
      { id: "b", returnAt: new Date("2026-12-05T00:00:00.000Z"), enteredAt: entered },
    ];
    expect(items.sort(compareDealQueue).map((item) => item.id)).toEqual(["a", "b", "c"]);
  });
});

describe("resumo da visão Em negociação", () => {
  const now = new Date("2026-12-09T15:00:00.000Z");
  const todayRange = { start: new Date("2026-12-09T03:00:00.000Z"), end: new Date("2026-12-10T03:00:00.000Z") };
  const base = {
    organizationName: null,
    ownerName: "Ana",
    enteredAt: new Date("2026-12-01T12:00:00.000Z"),
    returnIsDealTask: true,
    summary: "Resumo",
  };

  it("soma em aberto, separa etapas, fechados e previsão por mês", () => {
    const summary = buildNegotiationSummary({
      openDeals: [
        { ...base, leadId: "1", fullName: "Proposta atrasada", stageCode: "PROPOSAL", stageName: "Proposta", returnAt: new Date("2026-12-08T13:00:00.000Z"), valueCents: BigInt(500_000), expectedCloseAt: new Date("2026-12-20T15:00:00.000Z") },
        { ...base, leadId: "2", fullName: "Negociação hoje", stageCode: "NEGOTIATION", stageName: "Em negociação", returnAt: new Date("2026-12-09T20:00:00.000Z"), valueCents: BigInt(1_000_000), expectedCloseAt: new Date("2027-01-10T15:00:00.000Z") },
        { ...base, leadId: "3", fullName: "Sem dados", stageCode: "NEGOTIATION", stageName: "Em negociação", returnAt: null, valueCents: null, expectedCloseAt: null, summary: null, returnIsDealTask: false },
      ],
      wonDeals: [
        { leadId: "9", fullName: "Cliente", closedAt: new Date("2026-12-03T15:00:00.000Z"), valueCents: BigInt(700_000), ownerName: "Ana" },
      ],
      lostCount: 1,
      now,
      todayRange,
      monthKey: (instant) => instant.toISOString().slice(0, 7),
    });
    expect(summary.open).toEqual({ count: 3, valueCents: "1500000" });
    expect(summary.proposal).toEqual({ count: 1, valueCents: "500000" });
    expect(summary.negotiation).toEqual({ count: 2, valueCents: "1000000" });
    expect(summary.won).toEqual({ count: 1, valueCents: "700000" });
    expect(summary.winRatePercent).toBe(50);
    expect(summary.overdueReturns).toBe(1);
    expect(summary.todayReturns).toBe(1);
    expect(summary.missingReturns).toBe(1);
    expect(summary.missingValue).toBe(1);
    expect(summary.queue.map((item) => item.leadId)).toEqual(["3", "1", "2"]);
    expect(summary.queue[1]?.daysInStage).toBe(8);
    expect(summary.forecastByMonth).toEqual([
      { month: "2026-12", count: 1, valueCents: "500000" },
      { month: "2027-01", count: 1, valueCents: "1000000" },
      { month: null, count: 1, valueCents: "0" },
    ]);
  });

  it("não calcula taxa de fechamento sem decisões no período", () => {
    const summary = buildNegotiationSummary({ openDeals: [], wonDeals: [], lostCount: 0, now, todayRange, monthKey: () => "2026-12" });
    expect(summary.winRatePercent).toBeNull();
    expect(summary.open).toEqual({ count: 0, valueCents: "0" });
  });
});
