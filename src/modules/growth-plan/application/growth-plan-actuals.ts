import type { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { createFinanceService } from "@/modules/finance/application/finance-service";
import { loadAcquisitionFunnel } from "@/modules/marketing/application/acquisition-funnel-service";
import { readCurrentMediaPerformanceFacts } from "@/modules/marketing/application/media-performance-service";
import { PAYMENT_PROVIDER_KEY, paymentCashCents } from "@/modules/payments/domain/payment-contracts";
import { readRealtimeDashboardFacts, realtimeActivityFact } from "@/modules/realtime-dashboard/application/realtime-dashboard-facts";
import { advertisingLeadArrivals, advertisingPeriodFacts } from "@/modules/realtime-dashboard/domain/realtime-advertising-metrics";
import { summarizeRealtimeDashboardTotals } from "@/modules/realtime-dashboard/domain/realtime-dashboard-domain";
import { reconstructMrr } from "@/modules/revenue/domain/revenue-contracts";
import { AccessDeniedError } from "@/modules/users/permissions/authorization-errors";
import { PermissionKeys } from "@/modules/users/permissions/permission-keys";
import type { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { addLocalDays, workspaceDateAt, workspaceDayRange } from "@/shared/core/time/workspace-time";

import { growthPlanCostLines, type GrowthPlanCostLine } from "../domain/growth-plan-contracts";
import { metric, ratio, sumMetrics, type MetricValue } from "../domain/growth-plan-status";

type Authorization = ReturnType<typeof getAuthorizationService>;
export type ActualsOptions = Readonly<{ database: PrismaClient; authorization: Authorization; now: () => Date }>;

export type MonthWindow = Readonly<{ month: string; start: Date; end: Date; to: Date; firstDay: string; lastDay: string; toDay: string; started: boolean; timeZone: string }>;

export function monthWindow(month: string, timeZone: string, now: Date): MonthWindow {
  const firstDay = `${month}-01`;
  const [year, value] = month.split("-").map(Number) as [number, number];
  const next = new Date(Date.UTC(year, value, 1)).toISOString().slice(0, 10);
  const start = workspaceDayRange(firstDay, timeZone).start;
  const end = workspaceDayRange(next, timeZone).start;
  const to = now < end ? now : end;
  const today = workspaceDateAt(now, timeZone);
  const lastDay = addLocalDays(next, -1);
  return { month, start, end, to, firstDay, lastDay, toDay: today < lastDay ? today : lastDay, started: now > start, timeZone };
}

/** Links para as telas de origem já filtradas no mesmo período (drill-down; nada é duplicado aqui). */
export function drilldownLinks(window: MonthWindow) {
  const [year, month] = window.month.split("-").map(Number);
  const custom = new URLSearchParams({ periodPreset: "CUSTOM", periodStart: window.firstDay, periodEnd: window.toDay });
  return {
    advertising: `/anuncios?${new URLSearchParams({ view: "metrics", metricsPreset: "CUSTOM", metricsFrom: window.firstDay, metricsTo: window.toDay })}`,
    acquisition: `/aquisicao?${custom}`,
    media: `/aquisicao/midia?${custom}`,
    cashFlow: `/financeiro?${new URLSearchParams({ section: "fluxo-caixa", from: window.firstDay, to: window.toDay })}`,
    dre: `/financeiro?section=dre&month=${month}&year=${year}`,
    expenses: `/financeiro?section=despesas&month=${month}&year=${year}`,
    commissions: `/financeiro?section=comissoes&month=${month}&year=${year}`,
    receivables: `/financeiro?section=pagar-receber&month=${month}&year=${year}`,
    revenue: "/metricas-receita",
    team: "/gestao-equipe",
  };
}

export const actualMethods = {
  advertising: "Mesma contagem de Trabalho › Anúncios para o período: leads que chegaram ao pipeline de Anúncios, reuniões agendadas e concluídas e vendas ganhas registradas como fatos comerciais na data em que aconteceram (todas as pessoas do workspace).",
  acquisition: "Marketing › Aquisição conta a coorte de leads que chegaram no mês: pessoas únicas, agendamentos até o fim do período e vendas fechadas até o fim do período. Pode diferir de Anúncios, que conta eventos do mês independentemente de quando o lead chegou.",
  media: "Soma de spendCents da revisão vigente de cada fato de mídia confirmado no mês (Marketing › Mídia). Revisões antigas não são somadas.",
  cashIn: "Entradas realizadas do Fluxo de Caixa no mês (recebimentos liquidados, por data de liquidação).",
  upfront: "Pagamentos confirmados no mês de cobranças dos contratos cujas oportunidades foram ganhas no próprio mês (líquido de estornos).",
  installments: "Total que entra no caixa menos a entrada das vendas do mês.",
  cashEnd: "Saldo final registrado no Fluxo de Caixa no último dia do período.",
  commissions: "Comissões pagas no período, como na aba Comissões.",
  costs: "Despesas liquidadas no mês agrupadas pelo mapeamento de categorias; estornos de despesa abatem a própria linha.",
  mrr: "MRR reconstruído pelo livro de receita (movimentos até o fim do período), a mesma base das métricas de receita.",
  team: "Pessoas ativas na gestão de equipe com a função correspondente (posição atual). Ajuste manual tem prioridade e fica auditado.",
};

const TEAM_FUNCTIONS = { closers: "CLOSER", sdrs: "SDR", customerSuccess: "SUPPORT" } as const;

export type MonthActualsResult = Readonly<{
  month: string;
  window: MonthWindow;
  values: Readonly<Record<string, MetricValue>>;
  acquisition: Readonly<Record<"leads" | "meetingsScheduled" | "meetingsHeld" | "newContracts" | "soldAcvCents", MetricValue>> | null;
  unmapped: readonly { categoryId: string; name: string; amountCents: number }[];
  links: ReturnType<typeof drilldownLinks>;
}>;

async function optional<T>(load: () => Promise<T>): Promise<T | null> {
  try { return await load(); } catch (error) { if (error instanceof AccessDeniedError) return null; throw error; }
}

export function createGrowthPlanActualsLoader(options: ActualsOptions) {
  const finance = createFinanceService(options);
  const cache = new Map<string, Promise<MonthActualsResult>>();

  async function advertising(workspaceId: string, window: MonthWindow) {
    const selected = await readRealtimeDashboardFacts(options.database, workspaceId, window.start, window.to, "ADVERTISING");
    const facts = advertisingPeriodFacts(selected.factRows.map(realtimeActivityFact));
    const totals = summarizeRealtimeDashboardTotals(facts, []);
    return { leads: advertisingLeadArrivals(facts).size, meetingsScheduled: totals.meetingsScheduled, meetingsHeld: totals.meetingsCompleted, newContracts: totals.sales, soldAcvCents: Number(totals.salesValueCents) };
  }

  async function acquisition(workspaceId: string, window: MonthWindow) {
    const funnel = await loadAcquisitionFunnel(options.database, workspaceId, window.start, window.to);
    const rows = funnel.byDimension.source;
    const total = (key: "leads" | "scheduled" | "completed" | "sales" | "revenueCents") => rows.reduce((sum, row) => sum + row[key], 0);
    const make = (value: number) => funnel.truncated ? metric.partial(value, `${actualMethods.acquisition} Resultado parcial: limite de leads atingido.`) : metric.of(value, actualMethods.acquisition);
    return { leads: make(total("leads")), meetingsScheduled: make(total("scheduled")), meetingsHeld: make(total("completed")), newContracts: make(total("sales")), soldAcvCents: make(total("revenueCents")) };
  }

  async function upfront(workspaceId: string, window: MonthWindow) {
    const won = await options.database.opportunity.findMany({ where: { workspaceId, status: "WON", deletedAt: null, closedAt: { gte: window.start, lt: window.to } }, select: { id: true } });
    if (!won.length) return 0;
    const contracts = await options.database.commercialContract.findMany({ where: { workspaceId, opportunityId: { in: won.map((item) => item.id) } }, select: { id: true } });
    if (!contracts.length) return 0;
    const invoices = await options.database.invoice.findMany({ where: { workspaceId, contractId: { in: contracts.map((item) => item.id) } }, select: { id: true } });
    if (!invoices.length) return 0;
    const payments = await options.database.payment.findMany({ where: { workspaceId, invoiceId: { in: invoices.map((item) => item.id) }, providerKey: { not: PAYMENT_PROVIDER_KEY }, OR: [{ occurredAt: { gte: window.start, lt: window.to } }, { reversedAt: { gte: window.start, lt: window.to } }] }, select: { amountCents: true, netSettledCents: true, occurredAt: true, reversedAt: true } });
    return payments.reduce((sum, item) => sum + (item.occurredAt >= window.start && item.occurredAt < window.to ? Number(paymentCashCents(item)) : 0) - (item.reversedAt && item.reversedAt >= window.start && item.reversedAt < window.to ? Number(paymentCashCents(item)) : 0), 0);
  }

  async function revenue(workspaceId: string, window: MonthWindow) {
    const movements = await options.database.revenueMovement.findMany({ where: { workspaceId, effectiveAt: { lt: window.to }, currency: "BRL" }, select: { accountId: true, deltaMrrCents: true, effectiveAt: true, sequence: true } });
    if (!movements.length) return null;
    const cutoff = new Date(window.to.getTime() - 1);
    const byAccount = new Map<string, typeof movements>();
    for (const movement of movements) byAccount.set(movement.accountId, [...(byAccount.get(movement.accountId) ?? []), movement]);
    let active = 0;
    for (const rows of byAccount.values()) if (reconstructMrr(rows, cutoff) > 0n) active += 1;
    return { mrrCents: Number(reconstructMrr(movements, cutoff)), activeCustomers: active };
  }

  async function team(workspaceId: string, planId: string | null, month: string) {
    const [members, overrides] = await Promise.all([
      options.database.teamMember.findMany({ where: { workspaceId, deletedAt: null, function: { in: ["CLOSER", "SDR", "SUPPORT"] }, member: { status: "ACTIVE", deletedAt: null } }, distinct: ["workspaceMemberId", "function"], select: { workspaceMemberId: true, function: true } }),
      planId ? options.database.growthPlanMonthActualOverride.findMany({ where: { workspaceId, planId, month }, orderBy: { createdAt: "desc" } }) : [],
    ]);
    const result: Record<string, MetricValue> = {};
    for (const [key, fn] of Object.entries(TEAM_FUNCTIONS)) {
      const override = overrides.find((item) => item.metric === key);
      if (override && override.value !== null) { result[key] = { ...metric.of(override.value, `Ajuste manual: ${override.reason}`), manual: true }; continue; }
      const count = new Set(members.filter((item) => item.function === fn).map((item) => item.workspaceMemberId)).size;
      result[key] = count > 0 ? metric.of(count, actualMethods.team) : metric.unavailable("Nenhuma pessoa ativa com esta função na gestão de equipe. Cadastre a função ou use o ajuste manual.");
    }
    return result;
  }

  async function costs(workspaceId: string, entries: readonly Record<string, unknown>[], window: MonthWindow) {
    const [mappings, categories] = await Promise.all([
      options.database.growthPlanCostMapping.findMany({ where: { workspaceId }, select: { categoryId: true, line: true } }),
      options.database.financialCategory.findMany({ where: { workspaceId }, select: { id: true, name: true } }),
    ]);
    const lineOf = new Map(mappings.map((item) => [item.categoryId, item.line as GrowthPlanCostLine]));
    const nameOf = new Map(categories.map((item) => [item.id, item.name]));
    const totals = new Map<GrowthPlanCostLine, number>();
    const unmapped = new Map<string, number>();
    for (const entry of entries) {
      if (entry.type !== "MANUAL" || entry.status !== "SETTLED" || entry.reportingKind === "BALANCE_ONLY" || typeof entry.settledAt !== "string") continue;
      const settledAt = new Date(entry.settledAt);
      if (settledAt < window.start || settledAt >= window.to) continue;
      const sign = entry.direction === "EXPENSE" ? 1 : entry.reportingKind === "EXPENSE_REFUND" ? -1 : 0;
      if (!sign) continue;
      const amount = sign * Number(entry.amountCents);
      const categoryId = String(entry.categoryId);
      const line = lineOf.get(categoryId);
      if (line) totals.set(line, (totals.get(line) ?? 0) + amount);
      else unmapped.set(categoryId, (unmapped.get(categoryId) ?? 0) + amount);
    }
    const mapped = new Set(mappings.map((item) => item.line));
    const lineValue = (line: GrowthPlanCostLine) => mapped.has(line) ? metric.of(totals.get(line) ?? 0, actualMethods.costs) : metric.unavailable("Nenhuma categoria do Financeiro mapeada para esta linha. Ajuste o mapeamento de custos.");
    return {
      line: Object.fromEntries(growthPlanCostLines.map((line) => [line, lineValue(line)])) as Record<GrowthPlanCostLine, MetricValue>,
      raw: totals,
      unmapped: [...unmapped].map(([categoryId, amountCents]) => ({ categoryId, name: nameOf.get(categoryId) ?? "Categoria removida", amountCents })).sort((left, right) => right.amountCents - left.amountCents),
    };
  }

  async function load(context: AuthenticatedContext, month: string, timeZone: string, planId: string | null): Promise<MonthActualsResult> {
    const window = monthWindow(month, timeZone, options.now());
    const links = drilldownLinks(window);
    if (!window.started) return { month, window, values: {}, acquisition: null, unmapped: [], links };
    const workspaceId = context.workspaceId;
    const [ads, cohort, mediaFacts, screen, upfrontCents, revenueState, teamValues] = await Promise.all([
      advertising(workspaceId, window),
      acquisition(workspaceId, window),
      readCurrentMediaPerformanceFacts(options.database, workspaceId, window.start, window.to),
      optional(() => finance.screen(context, { from: window.start, to: window.to }, { section: "dashboard", dashboard: true, accountId: undefined })),
      upfront(workspaceId, window),
      revenue(workspaceId, window),
      team(workspaceId, planId, month),
    ]);
    const v: Record<string, MetricValue> = {};
    v.leads = metric.of(ads.leads, actualMethods.advertising, links.advertising);
    v.meetingsScheduled = metric.of(ads.meetingsScheduled, actualMethods.advertising, links.advertising);
    v.meetingsHeld = metric.of(ads.meetingsHeld, actualMethods.advertising, links.advertising);
    v.newContracts = metric.of(ads.newContracts, actualMethods.advertising, links.advertising);
    v.soldAcvCents = metric.of(ads.soldAcvCents, actualMethods.advertising, links.advertising);
    v.upfrontCents = metric.of(upfrontCents, actualMethods.upfront, links.receivables);
    v.upfrontShareBps = ratio(v.upfrontCents, v.soldAcvCents, "Entrada ÷ valor vendido.");
    if (v.upfrontShareBps.value !== null) v.upfrontShareBps = { ...v.upfrontShareBps, value: Math.round(v.upfrontShareBps.value * 10_000) };

    const spend = mediaFacts.reduce((sum, fact) => sum + Number(fact.spendCents), 0);
    const financeDenied = "Sem permissão para ler o Financeiro (finance.read) ou dado indisponível.";
    let unmapped: MonthActualsResult["unmapped"] = [];
    if (screen) {
      const report = screen.cashFlowReport;
      const entries = (screen.entries ?? []) as unknown as Record<string, unknown>[];
      v.cashInCents = metric.of(Number(report?.totals.incomeCents ?? 0), actualMethods.cashIn, links.cashFlow);
      v.cashEndCents = metric.of(Number(report?.closingCents ?? 0), actualMethods.cashEnd, links.cashFlow);
      v.installmentsCents = metric.of(Number(report?.totals.incomeCents ?? 0) - upfrontCents, actualMethods.installments, links.cashFlow);
      const paid = screen.dashboard?.commission?.paidCents;
      v.commissionsCents = paid !== undefined ? metric.of(Number(paid), actualMethods.commissions, links.commissions) : metric.unavailable("Sem permissão para ler comissões (finance.commissions).");
      const cost = await costs(workspaceId, entries, window);
      unmapped = cost.unmapped;
      const linked = (item: MetricValue) => item.value === null ? item : { ...item, href: links.expenses };
      v.adSpendCents = mediaFacts.length ? metric.of(spend, actualMethods.media, links.media)
        : cost.line.adSpend.value !== null ? { ...linked(cost.line.adSpend), note: "Sem fatos de mídia no mês: usa as despesas mapeadas em Anúncios." } : metric.unavailable("Sem fatos de mídia nem categoria mapeada em Anúncios.");
      v.payrollCents = linked(cost.line.payroll);
      v.officeCents = linked(cost.line.office);
      v.infraCents = linked(cost.line.infra);
      v.aiCents = linked(cost.line.ai);
      v.taxCents = linked(cost.line.tax);
      v.proLaboreCents = linked(cost.line.proLabore);
      v.totalCostCents = sumMetrics([v.adSpendCents, v.payrollCents, v.commissionsCents, v.officeCents, v.infraCents, v.aiCents, v.taxCents], "Soma das linhas de custo; linhas indisponíveis ficam fora e o total aparece como parcial.");
      v.profitCents = ratioFree(v.cashInCents, v.totalCostCents, "Total que entra − total de custos.");
      v.reinvestedCents = v.proLaboreCents.value === null ? metric.unavailable("Pró-labore sem categoria mapeada.") : ratioFree(v.profitCents, v.proLaboreCents, "Lucro − pró-labore.");
    } else {
      for (const key of ["cashInCents", "cashEndCents", "installmentsCents", "commissionsCents", "payrollCents", "officeCents", "infraCents", "aiCents", "taxCents", "proLaboreCents", "totalCostCents", "profitCents", "reinvestedCents"]) v[key] = metric.unavailable(financeDenied);
      v.adSpendCents = mediaFacts.length ? metric.of(spend, actualMethods.media, links.media) : metric.unavailable("Sem fatos de mídia no mês.");
    }
    v.mediaSpendCents = mediaFacts.length ? metric.of(spend, actualMethods.media, links.media) : metric.unavailable("Sem fatos de mídia confirmados no mês.");
    if (revenueState) {
      v.mrrCents = metric.of(revenueState.mrrCents, actualMethods.mrr, links.revenue);
      v.activeCustomers = metric.of(revenueState.activeCustomers, "Contas com MRR positivo no fim do período (livro de receita).", links.revenue);
    } else {
      v.mrrCents = metric.unavailable("Sem movimentos no livro de receita (assinaturas) até o fim do período.");
      v.activeCustomers = metric.unavailable("Sem movimentos no livro de receita (assinaturas) até o fim do período.");
    }
    Object.assign(v, teamValues);
    return { month, window, values: v, acquisition: cohort, unmapped, links };
  }

  return Object.freeze({
    month(context: AuthenticatedContext, month: string, timeZone: string, planId: string | null) {
      const key = `${context.workspaceId}:${month}:${planId ?? "-"}`;
      let pending = cache.get(key);
      if (!pending) { pending = load(context, month, timeZone, planId); cache.set(key, pending); }
      return pending;
    },
    /** Parcelas em aberto da base (antes do plano) por mês de vencimento, como em A Pagar / Receber. */
    async receivablesBase(context: AuthenticatedContext, timeZone: string, planStart: Date, months: readonly string[]) {
      const allowed = (await options.authorization.authorize(context, PermissionKeys.FINANCE_READ, { workspaceId: context.workspaceId, resourceType: "Finance" })).allowed;
      if (!allowed) return null;
      const balanceOnly = await options.database.financialCategory.findMany({ where: { workspaceId: context.workspaceId, dreGroup: { in: ["movimentacao_interna", "ajuste_saldo"] } }, select: { id: true } });
      const [invoices, entries] = await Promise.all([
        options.database.invoice.findMany({ where: { workspaceId: context.workspaceId, status: { in: ["OPEN", "PARTIALLY_PAID"] } }, select: { totalCents: true, paidCents: true, dueAt: true, contractId: true } }),
        options.database.financialEntry.findMany({ where: { workspaceId: context.workspaceId, status: "PLANNED", direction: "INCOME", approvalStatus: { not: "REJECTED" }, categoryId: { notIn: balanceOnly.map((item) => item.id) } }, select: { amountCents: true, dueAt: true } }),
      ]);
      const contractIds = [...new Set(invoices.map((item) => item.contractId))];
      const contracts = contractIds.length ? await options.database.commercialContract.findMany({ where: { workspaceId: context.workspaceId, id: { in: contractIds } }, select: { id: true, opportunityId: true } }) : [];
      const opportunities = contracts.length ? await options.database.opportunity.findMany({ where: { workspaceId: context.workspaceId, id: { in: contracts.map((item) => item.opportunityId) } }, select: { id: true, closedAt: true } }) : [];
      const closedAt = new Map(opportunities.map((item) => [item.id, item.closedAt]));
      const contractClosedAt = new Map(contracts.map((item) => [item.id, closedAt.get(item.opportunityId) ?? null]));
      const result: Record<string, number> = Object.fromEntries(months.map((month) => [month, 0]));
      for (const invoice of invoices) {
        const closed = contractClosedAt.get(invoice.contractId);
        if (closed && closed >= planStart) continue;
        const month = workspaceDateAt(invoice.dueAt, timeZone).slice(0, 7);
        if (month in result) result[month]! += Number(invoice.totalCents - invoice.paidCents);
      }
      for (const entry of entries) {
        const month = workspaceDateAt(entry.dueAt, timeZone).slice(0, 7);
        if (month in result) result[month]! += Number(entry.amountCents);
      }
      return result;
    },
  });
}

function ratioFree(left: MetricValue | undefined, right: MetricValue | undefined, note: string): MetricValue {
  if (!left || !right || left.value === null || right.value === null) return metric.unavailable(`${note} Uma das parcelas está indisponível.`);
  const value = left.value - right.value;
  return left.state === "PARTIAL" || right.state === "PARTIAL" ? metric.partial(value, `${note} Base parcial.`) : metric.of(value, note);
}
