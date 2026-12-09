import { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { loadLeadArrivalDates } from "@/modules/marketing/application/acquisition-form-arrivals";
import { loadLeadAdOrigins } from "@/modules/marketing/application/lead-ad-origin";
import { summarizeAcquisitionReceipts, type AcquisitionReceipt } from "@/modules/marketing/domain/acquisition-funnel";
import { excludedMetricLeadIds } from "@/modules/metrics/application/metric-lead-exclusions";
import { PAYMENT_PROVIDER_KEY } from "@/modules/payments/domain/payment-contracts";
import { ADVERTISING_PIPELINE_NAME } from "@/modules/pipelines/domain/prospecting-pipeline-profile";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";

export const mediaLevels = ["campaign", "adset", "ad"] as const;
export type MediaLevel = (typeof mediaLevels)[number];
export type MediaFunnelInput = Readonly<{
  start: Date; end: Date; level: MediaLevel; accountId?: string | undefined; campaignId?: string | undefined; adsetId?: string | undefined; adId?: string | undefined;
  limit: number; cursor?: string | undefined; resumo: boolean;
}>;

type FactRow = { adAccountId: string | null; campaignId: string | null; adGroupId: string | null; adId: string | null; currency: string; spendCents: bigint; impressions: bigint; clicks: bigint; reportedLeads: bigint; landingPageViews: bigint };
type Counters = { spendCents: number; impressions: number; clicks: number; reportedLeads: number; landingPageViews: number; leads: number; meetingsScheduled: number; meetingsCompleted: number; noShows: number; proposals: number; sales: number; contractedRevenueCents: number; receivedNetCents: number };
const UNIDENTIFIED = "_nao_identificado";

function emptyCounters(): Counters {
  return { spendCents: 0, impressions: 0, clicks: 0, reportedLeads: 0, landingPageViews: 0, leads: 0, meetingsScheduled: 0, meetingsCompleted: 0, noShows: 0, proposals: 0, sales: 0, contractedRevenueCents: 0, receivedNetCents: 0 };
}

export function withUnitEconomics(counters: Counters) {
  const per = (numerator: number, denominator: number) => denominator > 0 ? Math.round(numerator / denominator) : null;
  const bps = (numerator: number, denominator: number) => denominator > 0 ? Math.round(numerator * 10_000 / denominator) : null;
  return {
    ...counters,
    costPerLeadCents: per(counters.spendCents, counters.leads),
    costPerCompletedMeetingCents: per(counters.spendCents, counters.meetingsCompleted),
    costPerSaleCents: per(counters.spendCents, counters.sales),
    leadToCompletedMeetingBps: bps(counters.meetingsCompleted, counters.leads),
    completedMeetingToSaleBps: bps(counters.sales, counters.meetingsCompleted),
    roasContractedBps: bps(counters.contractedRevenueCents, counters.spendCents),
    roasReceivedBps: bps(counters.receivedNetCents, counters.spendCents),
  };
}

function normalizeAccount(value: string | undefined) {
  if (!value) return undefined;
  const id = value.trim();
  return id.startsWith("act_") ? id : `act_${id}`;
}

export async function readMediaFunnel(context: AuthenticatedContext, input: MediaFunnelInput) {
  await getAuthorizationService().assertAuthorized(context, PermissionKeys.MARKETING_MEDIA_READ, { workspaceId: context.workspaceId, resourceType: "MarketingMedia", resourceId: context.workspaceId });
  const database = getDatabaseClient();
  const { workspaceId } = context;
  const { start, end } = input;

  // Filters use Meta IDs; resolve them to the synced media once and reuse for spend and leads.
  const accountKey = normalizeAccount(input.accountId);
  const [accounts, campaigns, adGroups, ads] = await Promise.all([
    accountKey ? database.marketingAdAccount.findMany({ where: { workspaceId, key: accountKey, deletedAt: null }, select: { id: true } }) : null,
    input.campaignId ? database.marketingCampaign.findMany({ where: { workspaceId, key: input.campaignId, deletedAt: null }, select: { id: true } }) : null,
    input.adsetId ? database.marketingAdGroup.findMany({ where: { workspaceId, key: input.adsetId, deletedAt: null }, select: { id: true } }) : null,
    input.adId ? database.marketingAd.findMany({ where: { workspaceId, key: input.adId, deletedAt: null }, select: { id: true } }) : null,
  ]);
  const ids = (rows: { id: string }[] | null) => rows ? new Set(rows.map((row) => row.id)) : null;
  const filter = { account: ids(accounts), campaign: ids(campaigns), adGroup: ids(adGroups), ad: ids(ads) };
  const matches = (row: { accountId: string | null; campaignId: string | null; adGroupId: string | null; adId: string | null }) =>
    (!filter.account || (row.accountId !== null && filter.account.has(row.accountId)))
    && (!filter.campaign || (row.campaignId !== null && filter.campaign.has(row.campaignId)))
    && (!filter.adGroup || (row.adGroupId !== null && filter.adGroup.has(row.adGroupId)))
    && (!filter.ad || (row.adId !== null && filter.ad.has(row.adId)));
  const levelId = (row: { campaignId: string | null; adGroupId: string | null; adId: string | null }) =>
    (input.level === "campaign" ? row.campaignId : input.level === "adset" ? row.adGroupId : row.adId) ?? UNIDENTIFIED;

  const facts = await database.$queryRaw<FactRow[]>(Prisma.sql`
    SELECT fact."adAccountId", fact."campaignId", fact."adGroupId", fact."adId", fact."currency", fact."spendCents", fact."impressions",
      fact."clicks", fact."reportedLeads", fact."landingPageViews"
    FROM "marketing_performance_facts" AS fact
    INNER JOIN (
      SELECT "grainKey", MAX("revision") AS "revision" FROM "marketing_performance_facts"
      WHERE "workspaceId" = ${workspaceId}::uuid AND "periodStart" >= ${start} AND "periodStart" < ${end}
      GROUP BY "grainKey"
    ) AS latest ON latest."grainKey" = fact."grainKey" AND latest."revision" = fact."revision"
    WHERE fact."workspaceId" = ${workspaceId}::uuid AND fact."periodStart" >= ${start} AND fact."periodStart" < ${end} AND fact."status" = 'CONFIRMED'`);

  const rows = new Map<string, Counters>();
  const row = (id: string) => { const current = rows.get(id) ?? emptyCounters(); rows.set(id, current); return current; };
  let otherCurrencyFacts = 0;
  for (const fact of facts) {
    if (!matches({ accountId: fact.adAccountId, campaignId: fact.campaignId, adGroupId: fact.adGroupId, adId: fact.adId })) continue;
    if (fact.currency !== "BRL") { otherCurrencyFacts += 1; continue; }
    const target = row(levelId(fact));
    target.spendCents += Number(fact.spendCents); target.impressions += Number(fact.impressions); target.clicks += Number(fact.clicks);
    target.reportedLeads += Number(fact.reportedLeads); target.landingPageViews += Number(fact.landingPageViews);
  }

  // Lead cohort: same rule as the advertising funnel (arrival in the period, metric exclusions removed).
  const excluded = await excludedMetricLeadIds(database, workspaceId);
  const candidates = await database.lead.findMany({
    where: { workspaceId, deletedAt: null, id: { notIn: excluded }, createdAt: { gte: start, lt: end }, pipeline: { name: ADVERTISING_PIPELINE_NAME, deletedAt: null } },
    select: { id: true, createdAt: true }, take: 10_001,
  });
  const truncated = candidates.length > 10_000;
  if (truncated) candidates.pop();
  const arrival = await loadLeadArrivalDates(database, workspaceId, candidates);
  const cohort = candidates.filter((lead) => { const at = arrival.dates.get(lead.id)!; return at >= start && at < end; }).map((lead) => lead.id);
  const origins = await loadLeadAdOrigins(database, workspaceId, cohort);
  const leadEntity = new Map<string, string>();
  const coverage = { cohortLeads: cohort.length, withAd: 0, withCampaignOnly: 0, organic: 0, pending: 0, notAvailable: 0, withoutOrigin: 0 };
  const hasFilter = Boolean(filter.account || filter.campaign || filter.adGroup || filter.ad);
  for (const leadId of cohort) {
    const origin = origins.get(leadId);
    if (!origin) coverage.withoutOrigin += 1;
    else if (origin.ad) coverage.withAd += 1;
    else if (origin.campaign) coverage.withCampaignOnly += 1;
    else if (origin.status === "ORGANIC") coverage.organic += 1;
    else if (origin.status === "PENDING") coverage.pending += 1;
    else coverage.notAvailable += 1;
    const ref = { accountId: origin?.accountId ?? null, campaignId: origin?.campaign?.id ?? null, adGroupId: origin?.adGroup?.id ?? null, adId: origin?.ad?.id ?? null };
    if (hasFilter && !matches(ref)) continue;
    leadEntity.set(leadId, levelId(ref));
  }
  const leadIds = [...leadEntity.keys()];
  const [meetings, proposals, opportunities] = leadIds.length ? await Promise.all([
    database.meeting.findMany({ where: { workspaceId, leadId: { in: leadIds }, deletedAt: null, createdAt: { lt: end } }, select: { leadId: true, status: true } }),
    database.stageHistory.findMany({ where: { workspaceId, leadId: { in: leadIds }, enteredAt: { lt: end }, stage: { leadStageCode: { in: ["PROPOSAL", "NEGOTIATION"] } } }, select: { leadId: true } }),
    database.opportunity.findMany({ where: { workspaceId, leadId: { in: leadIds }, deletedAt: null }, select: { id: true, leadId: true, status: true, closedAt: true, amountCents: true } }),
  ]) : [[], [], []];
  const contracts = opportunities.length ? await database.commercialContract.findMany({ where: { workspaceId, opportunityId: { in: opportunities.map((item) => item.id) } }, select: { id: true, opportunityId: true } }) : [];
  const invoices = contracts.length ? await database.invoice.findMany({ where: { workspaceId, contractId: { in: contracts.map((item) => item.id) } }, select: { id: true, contractId: true, currency: true } }) : [];
  const payments = invoices.length ? await database.payment.findMany({
    where: { workspaceId, invoiceId: { in: invoices.map((item) => item.id) }, providerKey: { not: PAYMENT_PROVIDER_KEY }, occurredAt: { lt: end }, OR: [{ occurredAt: { gte: start, lt: end } }, { reversedAt: { gte: start, lt: end } }] },
    select: { id: true, invoiceId: true, amountCents: true, currency: true, providerKey: true, status: true, occurredAt: true, reversedAt: true },
  }) : [];

  for (const entity of leadEntity.values()) row(entity).leads += 1;
  const flags = new Map<string, Set<string>>();
  const flag = (leadId: string, name: string) => { const set = flags.get(leadId) ?? new Set<string>(); set.add(name); flags.set(leadId, set); };
  for (const meeting of meetings) {
    flag(meeting.leadId, "scheduled");
    if (meeting.status === "COMPLETED") flag(meeting.leadId, "completed");
    if (meeting.status === "NO_SHOW") flag(meeting.leadId, "noShow");
  }
  for (const proposal of proposals) if (proposal.leadId) flag(proposal.leadId, "proposal");
  for (const [leadId, set] of flags) {
    const target = row(leadEntity.get(leadId)!);
    if (set.has("scheduled")) target.meetingsScheduled += 1;
    if (set.has("completed")) target.meetingsCompleted += 1;
    if (set.has("noShow")) target.noShows += 1;
    if (set.has("proposal")) target.proposals += 1;
  }
  for (const sale of opportunities) {
    if (!sale.leadId || sale.status !== "WON" || !sale.closedAt || sale.closedAt >= end) continue;
    const target = row(leadEntity.get(sale.leadId)!);
    target.sales += 1; target.contractedRevenueCents += Number(sale.amountCents);
  }
  const leadByOpportunity = new Map(opportunities.map((item) => [item.id, item.leadId]));
  const leadByContract = new Map(contracts.map((item) => [item.id, leadByOpportunity.get(item.opportunityId) ?? null]));
  const invoiceById = new Map(invoices.map((item) => [item.id, item]));
  const receiptsByEntity = new Map<string, AcquisitionReceipt[]>();
  for (const payment of payments) {
    const invoice = invoiceById.get(payment.invoiceId);
    const leadId = invoice ? leadByContract.get(invoice.contractId) : null;
    if (!invoice || !leadId) continue;
    const entity = leadEntity.get(leadId)!;
    receiptsByEntity.set(entity, [...(receiptsByEntity.get(entity) ?? []), { ...payment, amountCents: payment.amountCents.toString(), invoiceCurrency: invoice.currency }]);
  }
  for (const [entity, receipts] of receiptsByEntity) row(entity).receivedNetCents += Number(summarizeAcquisitionReceipts(receipts, start, end).netReceivedCents);

  const entityIds = [...rows.keys()].filter((id) => id !== UNIDENTIFIED);
  const hierarchy = await loadHierarchy(database, workspaceId, input.level, entityIds);
  const names = new Map(hierarchy.map((item) => [item.id, item]));
  const all = [...rows.entries()].map(([id, counters]) => {
    const meta = names.get(id);
    return { metaId: meta?.key ?? null, name: id === UNIDENTIFIED ? "Não identificado" : meta?.name ?? "Fora da mídia sincronizada", status: meta?.status ?? null, ...(meta?.parents ?? {}), ...withUnitEconomics(counters) };
  }).sort((left, right) => right.spendCents - left.spendCents || right.leads - left.leads || (left.metaId ?? "").localeCompare(right.metaId ?? ""));
  const totals = withUnitEconomics(all.reduce((sum, item) => {
    for (const key of Object.keys(sum) as (keyof Counters)[]) sum[key] += item[key];
    return sum;
  }, emptyCounters()));
  const offset = Math.max(0, Number.parseInt(input.cursor ?? "0", 10) || 0);
  const page = all.slice(offset, offset + input.limit);
  const nextOffset = offset + input.limit;
  return {
    level: input.level, currency: "BRL", totals,
    coverage: { ...coverage, withAdBps: coverage.cohortLeads ? Math.round(coverage.withAd * 10_000 / coverage.cohortLeads) : null },
    rows: page, totalRows: all.length,
    ...(input.resumo ? {} : { nextCursor: nextOffset < all.length ? String(nextOffset) : null }),
    ...(otherCurrencyFacts ? { otherCurrencyFacts } : {}), ...(truncated || arrival.truncated ? { truncated: true } : {}),
    method: "Coorte: leads do pipeline Anúncios que chegaram no período (mesma regra do funil de Anúncios). Origem = primeiro toque: anúncio informado pela Meta no formulário nativo, inferido pelo formulário instantâneo usado pelo anúncio (evidência META_FORM; com vários anúncios no mesmo formulário fica no conjunto ou campanha em comum) ou IDs Meta em utm_campaign/utm_term/utm_content. Reuniões e propostas registradas até o fim do período; vendas fechadas até o fim; receita contratada = valor das oportunidades ganhas; recebido líquido = pagamentos confirmados no período menos estornos. Investimento e métricas de mídia: fatos diários confirmados da Meta no período. Centavos (BRL) e pontos-base (10000 = 100%).",
  };
}

export function assertMediaPeriod(start: Date, end: Date) {
  if (end <= start || end.getTime() - start.getTime() > 93 * 86_400_000) {
    throw new ApplicationError("Informe um período válido de até 93 dias.", { code: "CRM_MCP_INVALID_PERIOD", statusCode: 400, expose: true });
  }
}

type AcquisitionPaging = Readonly<{ modo: "resumo" | "completo"; limit: number; cursor?: string | undefined }>;
const pagedPaths = [
  ["mediaBreakdown", "channel"], ["mediaBreakdown", "campaign"], ["mediaBreakdown", "creative"],
  ["advertisingFunnel", "byDimension", "source"], ["advertisingFunnel", "byDimension", "campaign"], ["advertisingFunnel", "byDimension", "creative"],
  ["advertisingFunnel", "byDimension", "utmCampaign"], ["advertisingFunnel", "byDimension", "utmContent"],
  ["acquisitionFunnel", "byDimension", "source"], ["acquisitionFunnel", "byDimension", "campaign"], ["acquisitionFunnel", "byDimension", "creative"],
  ["acquisitionFunnel", "byDimension", "utmCampaign"], ["acquisitionFunnel", "byDimension", "utmContent"],
  ["pageAnalytics", "rows"], ["campaigns"], ["issues"],
] as const;

/**
 * Shapes Marketing > Anúncios e funil for agents. "resumo" keeps totals and the N largest rows of each list;
 * "completo" pages every list with the same cursor until nextCursor is null, so no row is dropped.
 */
export function shapeAcquisitionScreen(screen: Record<string, unknown>, paging: AcquisitionPaging) {
  const result = structuredClone(screen);
  const offset = paging.modo === "resumo" ? 0 : Math.max(0, Number.parseInt(paging.cursor ?? "0", 10) || 0);
  const totals: Record<string, number> = {};
  let hasMore = false;
  for (const path of pagedPaths) {
    let parent: Record<string, unknown> | undefined = result;
    for (const key of path.slice(0, -1)) parent = parent?.[key] as Record<string, unknown> | undefined;
    const leaf = path[path.length - 1]!;
    const list = parent?.[leaf];
    if (!parent || !Array.isArray(list)) continue;
    totals[path.join(".")] = list.length;
    parent[leaf] = list.slice(offset, offset + paging.limit);
    if (offset + paging.limit < list.length) hasMore = true;
  }
  if (paging.modo === "resumo") { delete result.channels; delete result.runs; }
  const pageRows = (result.pageAnalytics as { rows?: unknown[] } | undefined)?.rows;
  const missing = Array.isArray(result.missingInformation) ? result.missingInformation as string[] : [];
  if (Array.isArray(pageRows) && totals["pageAnalytics.rows"] === 0) {
    missing.push("pageAnalytics vazio: nenhum evento do rastreador de páginas do site (page-tracking-v1) foi recebido no período. landingPageViews em totals vem da Meta. Para visitas, início e conclusão por formulário use consultar_estatisticas_formulario.");
  }
  result.missingInformation = missing;
  result.paging = { modo: paging.modo, limit: paging.limit, cursor: String(offset), nextCursor: paging.modo === "completo" && hasMore ? String(offset + paging.limit) : null, totalRows: totals };
  return result;
}

type MediaDatabase = ReturnType<typeof getDatabaseClient>;

/** Media rows are linked by foreign keys only; parents are read level by level. */
async function loadHierarchy(database: MediaDatabase, workspaceId: string, level: MediaLevel, ids: readonly string[]) {
  if (!ids.length) return [];
  const ads = level === "ad" ? await database.marketingAd.findMany({ where: { workspaceId, id: { in: [...ids] } }, select: { id: true, key: true, name: true, status: true, adGroupId: true } }) : [];
  const groups = level === "campaign" ? [] : await database.marketingAdGroup.findMany({ where: { workspaceId, id: { in: level === "ad" ? ads.map((ad) => ad.adGroupId) : [...ids] } }, select: { id: true, key: true, name: true, status: true, campaignId: true } });
  const campaigns = await database.marketingCampaign.findMany({ where: { workspaceId, id: { in: level === "campaign" ? [...ids] : groups.map((group) => group.campaignId) } }, select: { id: true, key: true, name: true, status: true } });
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const campaignById = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
  if (level === "campaign") return campaigns.map((campaign) => ({ id: campaign.id, key: campaign.key, name: campaign.name, status: campaign.status as string, parents: {} as Record<string, string | null> }));
  if (level === "adset") return groups.map((group) => {
    const campaign = campaignById.get(group.campaignId);
    return { id: group.id, key: group.key, name: group.name, status: group.status as string, parents: { campaignId: campaign?.key ?? null, campaignName: campaign?.name ?? null } };
  });
  return ads.map((ad) => {
    const group = groupById.get(ad.adGroupId);
    const campaign = group ? campaignById.get(group.campaignId) : undefined;
    return { id: ad.id, key: ad.key, name: ad.name, status: ad.status as string, parents: { adsetId: group?.key ?? null, adsetName: group?.name ?? null, campaignId: campaign?.key ?? null, campaignName: campaign?.name ?? null } };
  });
}

export async function listMetaAds(context: AuthenticatedContext, input: Readonly<{ level: "ad" | "adset"; accountId?: string | undefined; campaignId?: string | undefined; adsetId?: string | undefined; adId?: string | undefined; limit: number; cursor?: string | undefined }>) {
  await getAuthorizationService().assertAuthorized(context, PermissionKeys.MARKETING_MEDIA_READ, { workspaceId: context.workspaceId, resourceType: "MarketingMedia", resourceId: context.workspaceId });
  const database = getDatabaseClient();
  const { workspaceId } = context;
  const offset = Math.max(0, Number.parseInt(input.cursor ?? "0", 10) || 0);
  const accountKey = normalizeAccount(input.accountId);
  const account = accountKey ? await database.marketingAdAccount.findFirst({ where: { workspaceId, key: accountKey, deletedAt: null }, select: { id: true } }) : null;
  const campaignIds = input.campaignId || accountKey ? (await database.marketingCampaign.findMany({
    where: { workspaceId, deletedAt: null, ...(input.campaignId ? { key: input.campaignId } : {}), ...(accountKey ? { adAccountId: account?.id ?? "00000000-0000-0000-0000-000000000000" } : {}) }, select: { id: true },
  })).map((row) => row.id) : null;
  const groupWhere = { workspaceId, deletedAt: null, ...(input.adsetId ? { key: input.adsetId } : {}), ...(campaignIds ? { campaignId: { in: campaignIds } } : {}) };
  const page = (total: number) => ({ total, nextCursor: offset + input.limit < total ? String(offset + input.limit) : null });
  if (input.level === "adset") {
    const [total, rows] = await Promise.all([
      database.marketingAdGroup.count({ where: groupWhere }),
      database.marketingAdGroup.findMany({ where: groupWhere, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: offset, take: input.limit, select: { id: true, details: true, detailsSyncedAt: true } }),
    ]);
    const parents = new Map((await loadHierarchy(database, workspaceId, "adset", rows.map((row) => row.id))).map((item) => [item.id, item]));
    return { level: "adset", ...page(total), items: rows.map((row) => {
      const item = parents.get(row.id)!;
      return { adsetId: item.key, name: item.name, status: item.status, ...item.parents, details: row.details, detailsSyncedAt: row.detailsSyncedAt };
    }) };
  }
  const groupIds = input.adsetId || campaignIds ? (await database.marketingAdGroup.findMany({ where: groupWhere, select: { id: true } })).map((row) => row.id) : null;
  const adWhere = { workspaceId, deletedAt: null, ...(input.adId ? { key: input.adId } : {}), ...(groupIds ? { adGroupId: { in: groupIds } } : {}) };
  const [total, rows] = await Promise.all([
    database.marketingAd.count({ where: adWhere }),
    database.marketingAd.findMany({ where: adWhere, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: offset, take: input.limit, select: { id: true, details: true, detailsSyncedAt: true } }),
  ]);
  const parents = new Map((await loadHierarchy(database, workspaceId, "ad", rows.map((row) => row.id))).map((item) => [item.id, item]));
  return { level: "ad", ...page(total), items: rows.map((row) => {
    const item = parents.get(row.id)!;
    return { adId: item.key, name: item.name, status: item.status, ...item.parents, details: row.details, detailsSyncedAt: row.detailsSyncedAt };
  }) };
}
