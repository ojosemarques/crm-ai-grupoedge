import {
  compareDealQueue,
  dealReturnStatus,
  type DealReturnStatus,
  type DealStageCode,
} from "@/modules/pipelines/domain/lead-deal";

export type OpenDealRow = Readonly<{
  leadId: string;
  fullName: string;
  organizationName: string | null;
  stageCode: DealStageCode;
  stageName: string;
  ownerName: string;
  enteredAt: Date;
  returnAt: Date | null;
  returnIsDealTask: boolean;
  valueCents: bigint | null;
  expectedCloseAt: Date | null;
  summary: string | null;
}>;

export type ClosedDealRow = Readonly<{
  leadId: string;
  fullName: string;
  closedAt: Date;
  valueCents: bigint | null;
  ownerName: string;
}>;

export type NegotiationQueueItem = Readonly<{
  leadId: string;
  fullName: string;
  organizationName: string | null;
  stageCode: DealStageCode;
  stageName: string;
  ownerName: string;
  enteredAt: string;
  daysInStage: number;
  returnAt: string | null;
  returnIsDealTask: boolean;
  returnStatus: DealReturnStatus;
  valueCents: string | null;
  expectedCloseAt: string | null;
  summary: string | null;
}>;

type Bucket = Readonly<{ count: number; valueCents: string }>;

export type NegotiationSummary = Readonly<{
  open: Bucket;
  proposal: Bucket;
  negotiation: Bucket;
  won: Bucket;
  lost: Readonly<{ count: number }>;
  winRatePercent: number | null;
  overdueReturns: number;
  todayReturns: number;
  missingReturns: number;
  missingValue: number;
  forecastByMonth: readonly Readonly<{ month: string | null; count: number; valueCents: string }>[];
  queue: readonly NegotiationQueueItem[];
  wonDeals: readonly Readonly<{ leadId: string; fullName: string; closedAt: string; valueCents: string | null; ownerName: string }>[];
}>;

function sum(values: readonly (bigint | null)[]): bigint {
  return values.reduce<bigint>((total, value) => total + (value ?? BigInt(0)), BigInt(0));
}

function bucket(rows: readonly Readonly<{ valueCents: bigint | null }>[]): Bucket {
  return { count: rows.length, valueCents: sum(rows.map((row) => row.valueCents)).toString() };
}

/**
 * Consolida a visão "Em negociação": totais em aberto (Proposta + Em negociação),
 * fechados e perdidos no período, previsão por mês e a fila ordenada pela data de retorno.
 */
export function buildNegotiationSummary(input: Readonly<{
  openDeals: readonly OpenDealRow[];
  wonDeals: readonly ClosedDealRow[];
  lostCount: number;
  now: Date;
  todayRange: Readonly<{ start: Date; end: Date }>;
  monthKey: (instant: Date) => string;
}>): NegotiationSummary {
  const queue = [...input.openDeals].sort(compareDealQueue).map((deal): NegotiationQueueItem => ({
    leadId: deal.leadId,
    fullName: deal.fullName,
    organizationName: deal.organizationName,
    stageCode: deal.stageCode,
    stageName: deal.stageName,
    ownerName: deal.ownerName,
    enteredAt: deal.enteredAt.toISOString(),
    daysInStage: Math.max(0, Math.floor((input.now.getTime() - deal.enteredAt.getTime()) / 86_400_000)),
    returnAt: deal.returnAt?.toISOString() ?? null,
    returnIsDealTask: deal.returnIsDealTask,
    returnStatus: dealReturnStatus(deal.returnAt, input.now, input.todayRange),
    valueCents: deal.valueCents?.toString() ?? null,
    expectedCloseAt: deal.expectedCloseAt?.toISOString() ?? null,
    summary: deal.summary,
  }));
  const forecast = new Map<string | null, OpenDealRow[]>();
  for (const deal of input.openDeals) {
    const key = deal.expectedCloseAt ? input.monthKey(deal.expectedCloseAt) : null;
    forecast.set(key, [...(forecast.get(key) ?? []), deal]);
  }
  const forecastByMonth = [...forecast.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)))
    .map(([month, rows]) => ({ month, ...bucket(rows) }));
  const won = bucket(input.wonDeals);
  const decided = won.count + input.lostCount;
  return {
    open: bucket(input.openDeals),
    proposal: bucket(input.openDeals.filter((deal) => deal.stageCode === "PROPOSAL")),
    negotiation: bucket(input.openDeals.filter((deal) => deal.stageCode === "NEGOTIATION")),
    won,
    lost: { count: input.lostCount },
    winRatePercent: decided === 0 ? null : Math.round((won.count / decided) * 100),
    overdueReturns: queue.filter((item) => item.returnStatus === "OVERDUE").length,
    todayReturns: queue.filter((item) => item.returnStatus === "TODAY").length,
    missingReturns: queue.filter((item) => item.returnStatus === "MISSING").length,
    missingValue: queue.filter((item) => item.valueCents === null).length,
    forecastByMonth,
    queue,
    wonDeals: [...input.wonDeals]
      .sort((a, b) => b.closedAt.getTime() - a.closedAt.getTime())
      .map((deal) => ({
        leadId: deal.leadId,
        fullName: deal.fullName,
        closedAt: deal.closedAt.toISOString(),
        valueCents: deal.valueCents?.toString() ?? null,
        ownerName: deal.ownerName,
      })),
  };
}
