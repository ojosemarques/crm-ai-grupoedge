import { Prisma, type MarketingMediaStatus } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { leadVisibilityWhere, resolveLeadVisibilityScope } from "@/modules/leads/application/lead-list-service";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";
import { workspaceDayRange } from "@/shared/core/time/workspace-time";

type Database = ReturnType<typeof getDatabaseClient>;
const NO_MATCH = "00000000-0000-0000-0000-000000000000";

export const leadOriginStatuses = ["RESOLVED", "NOT_AVAILABLE", "PENDING", "ORGANIC"] as const;
export const metaPerformanceLevels = ["account", "campaign", "adset", "ad"] as const;
export type MetaPerformanceLevel = (typeof metaPerformanceLevels)[number];
type MetaFilter = Readonly<{ accountId?: string | undefined; campaignId?: string | undefined; adsetId?: string | undefined; adId?: string | undefined }>;

function assertMediaRead(context: AuthenticatedContext) {
  return getAuthorizationService().assertAuthorized(context, PermissionKeys.MARKETING_MEDIA_READ, { workspaceId: context.workspaceId, resourceType: "MarketingMedia", resourceId: context.workspaceId });
}

function normalizeAccount(value: string | undefined) {
  if (!value) return undefined;
  const id = value.trim();
  return id.startsWith("act_") ? id : `act_${id}`;
}

async function workspaceTimeZone(database: Database, workspaceId: string) {
  return (await database.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timeZone: true } })).timeZone;
}

export function assertDayPeriod(periodStart: string, periodEnd: string, maxDays = 93) {
  const start = Date.parse(`${periodStart}T00:00:00Z`);
  const end = Date.parse(`${periodEnd}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || (end - start) / 86_400_000 + 1 > maxDays) {
    throw new ApplicationError(`Informe um período válido de até ${maxDays} dias.`, { code: "CRM_MCP_INVALID_PERIOD", statusCode: 400, expose: true });
  }
}

/**
 * Resolves Meta ID filters to the synced media rows (account → campaign → ad set → ad).
 * Returns null for a level when no filter narrows it, so callers can skip the condition.
 */
async function resolveMetaFilter(database: Database, workspaceId: string, filter: MetaFilter) {
  const accountKey = normalizeAccount(filter.accountId);
  if (!accountKey && !filter.campaignId && !filter.adsetId && !filter.adId) return null;
  const accounts = accountKey ? await database.marketingAdAccount.findMany({ where: { workspaceId, key: accountKey, deletedAt: null }, select: { id: true } }) : null;
  const campaigns = accountKey || filter.campaignId ? await database.marketingCampaign.findMany({
    where: { workspaceId, deletedAt: null, ...(filter.campaignId ? { key: filter.campaignId } : {}), ...(accounts ? { adAccountId: { in: accounts.length ? accounts.map((row) => row.id) : [NO_MATCH] } } : {}) },
    select: { id: true, key: true },
  }) : null;
  const groups = campaigns || filter.adsetId ? await database.marketingAdGroup.findMany({
    where: { workspaceId, deletedAt: null, ...(filter.adsetId ? { key: filter.adsetId } : {}), ...(campaigns ? { campaignId: { in: campaigns.length ? campaigns.map((row) => row.id) : [NO_MATCH] } } : {}) },
    select: { id: true, key: true },
  }) : null;
  const ads = groups || filter.adId ? await database.marketingAd.findMany({
    where: { workspaceId, deletedAt: null, ...(filter.adId ? { key: filter.adId } : {}), ...(groups ? { adGroupId: { in: groups.length ? groups.map((row) => row.id) : [NO_MATCH] } } : {}) },
    select: { id: true, key: true },
  }) : null;
  return { accounts, campaigns, groups, ads };
}

type AdDetails = Record<string, unknown> | null;
function creativeSummary(details: unknown) {
  const value = (details && typeof details === "object" ? details : null) as AdDetails;
  if (!value) return null;
  const pick = (key: string) => (typeof value[key] === "string" && value[key] ? value[key] as string : null);
  return {
    format: pick("format"), creativeName: pick("creativeName"), creativeId: pick("creativeId"), title: pick("title"), body: pick("body"),
    callToAction: pick("callToAction"), linkUrl: pick("linkUrl"), thumbnailUrl: pick("thumbnailUrl"), imageUrl: pick("imageUrl"), videoId: pick("videoId"),
    leadFormId: pick("leadFormId"), effectiveStatus: pick("effectiveStatus"),
  };
}

type CandidateRow = { adKey: string; adName: string; adStatus: string; details: unknown; adsetKey: string; adsetName: string; campaignKey: string; campaignName: string; campaignStatus: string; reportedLeads: bigint; spendCents: bigint };

/**
 * Native-form leads arrive without the ad when one instant form is shared by many ads.
 * Candidates = ads using that form with Meta-reported leads on the lead's local day.
 */
async function loadFormCandidates(database: Database, workspaceId: string, timeZone: string, formKey: string, occurredAt: Date) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(occurredAt);
  const { start, end } = workspaceDayRange(day, timeZone);
  const rows = await database.$queryRaw<CandidateRow[]>(Prisma.sql`
    SELECT ad."key" AS "adKey", ad."name" AS "adName", ad."status"::text AS "adStatus", ad."details",
      grp."key" AS "adsetKey", grp."name" AS "adsetName", camp."key" AS "campaignKey", camp."name" AS "campaignName", camp."status"::text AS "campaignStatus",
      SUM(fact."reportedLeads")::bigint AS "reportedLeads", SUM(fact."spendCents")::bigint AS "spendCents"
    FROM "marketing_ads" AS ad
    JOIN "marketing_ad_groups" AS grp ON grp."id" = ad."adGroupId"
    JOIN "marketing_campaigns" AS camp ON camp."id" = grp."campaignId"
    JOIN (
      SELECT DISTINCT ON ("grainKey") "adId", "reportedLeads", "spendCents", "status"
      FROM "marketing_performance_facts"
      WHERE "workspaceId" = ${workspaceId}::uuid AND "periodStart" >= ${start} AND "periodStart" < ${end}
      ORDER BY "grainKey", "revision" DESC
    ) AS fact ON fact."adId" = ad."id" AND fact."status" = 'CONFIRMED'
    WHERE ad."workspaceId" = ${workspaceId}::uuid AND ad."deletedAt" IS NULL AND ad."details"->>'leadFormId' = ${formKey}
    GROUP BY ad."id", grp."id", camp."id"
    HAVING SUM(fact."reportedLeads") > 0
    ORDER BY "reportedLeads" DESC, "spendCents" DESC
    LIMIT 15`);
  const campaigns = [...new Set(rows.map((row) => row.campaignKey))];
  return {
    day, form: formKey,
    conclusion: !rows.length ? "SEM_CANDIDATOS" : rows.length === 1 ? "ANUNCIO_UNICO" : campaigns.length === 1 ? "CAMPANHA_UNICA" : "AMBIGUO",
    campaignIds: campaigns, campaignNames: [...new Set(rows.map((row) => row.campaignName))],
    ads: rows.map((row) => ({
      adId: row.adKey, name: row.adName, status: row.adStatus, adsetId: row.adsetKey, adsetName: row.adsetName,
      campaignId: row.campaignKey, campaignName: row.campaignName, campaignStatus: row.campaignStatus,
      reportedLeadsThatDay: Number(row.reportedLeads), spendCentsThatDay: Number(row.spendCents), creative: creativeSummary(row.details),
    })),
  };
}

export type LeadMetaOriginInput = Readonly<MetaFilter & {
  periodStart?: string | undefined; periodEnd?: string | undefined; leadIds?: readonly string[] | undefined;
  status?: (typeof leadOriginStatuses)[number] | undefined; incluirCandidatos: boolean; page: number; pageSize: number;
}>;

/** First-touch Meta origin of each visible lead: account, campaign, ad set, ad and creative. */
export async function listLeadMetaOrigins(context: AuthenticatedContext, input: LeadMetaOriginInput) {
  const database = getDatabaseClient();
  const { workspaceId } = context;
  const visibility = await resolveLeadVisibilityScope(database, getAuthorizationService(), context, PermissionKeys.LEADS_READ);
  const timeZone = await workspaceTimeZone(database, workspaceId);
  if (Boolean(input.periodStart) !== Boolean(input.periodEnd)) throw new ApplicationError("Informe periodStart e periodEnd juntos.", { code: "CRM_MCP_INVALID_PERIOD", statusCode: 400, expose: true });
  if (input.periodStart && input.periodEnd) assertDayPeriod(input.periodStart, input.periodEnd);
  const media = await resolveMetaFilter(database, workspaceId, input);

  const attributionWhere: Prisma.LeadAdAttributionWhereInput = {
    workspaceId,
    ...(input.status ? { status: input.status } : {}),
    ...(media ? { OR: [
      ...(media.campaigns ? [{ campaignKey: { in: media.campaigns.map((row) => row.key) } }] : []),
      ...(media.groups ? [{ adSetKey: { in: media.groups.map((row) => row.key) } }] : []),
      ...(media.ads ? [{ adKey: { in: media.ads.map((row) => row.key) } }] : []),
    ] } : {}),
  };
  const filterByAttribution = Boolean(media || input.status);
  const where: Prisma.LeadWhereInput = {
    workspaceId, deletedAt: null,
    ...(input.leadIds?.length ? { id: { in: [...input.leadIds] } } : {}),
    ...(input.periodStart && input.periodEnd ? { createdAt: { gte: workspaceDayRange(input.periodStart, timeZone).start, lt: workspaceDayRange(input.periodEnd, timeZone).end } } : {}),
    ...(filterByAttribution ? { leadAdAttributions: { some: attributionWhere } } : {}),
    AND: [leadVisibilityWhere(context, visibility)],
  };
  const [total, leads] = await Promise.all([
    database.lead.count({ where }),
    database.lead.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (input.page - 1) * input.pageSize, take: input.pageSize,
      select: {
        id: true, fullName: true, status: true, createdAt: true, city: true, stateCode: true, budgetCents: true,
        pipeline: { select: { name: true } }, currentStage: { select: { name: true } },
        owner: { select: { id: true, user: { select: { displayName: true } } } },
      },
    }),
  ]);
  const attributions = leads.length ? await database.leadAdAttribution.findMany({
    where: { workspaceId, leadId: { in: leads.map((lead) => lead.id) } },
    select: {
      leadId: true, status: true, evidence: true, platform: true, leadgenId: true, formKey: true, pageKey: true, campaignKey: true, adSetKey: true, adKey: true,
      utmSource: true, utmMedium: true, utmCampaign: true, utmContent: true, utmTerm: true, occurredAt: true, lastErrorCode: true,
    },
  }) : [];
  const keys = (field: "adKey" | "adSetKey" | "campaignKey") => [...new Set(attributions.flatMap((row) => row[field] ? [row[field]!] : []))];
  const ads = keys("adKey").length ? await database.marketingAd.findMany({ where: { workspaceId, deletedAt: null, key: { in: keys("adKey") } }, select: { id: true, key: true, name: true, status: true, details: true, adGroupId: true } }) : [];
  const groups = await database.marketingAdGroup.findMany({
    where: { workspaceId, deletedAt: null, OR: [{ id: { in: ads.map((ad) => ad.adGroupId) } }, { key: { in: keys("adSetKey") } }] },
    select: { id: true, key: true, name: true, status: true, campaignId: true },
  });
  const campaigns = await database.marketingCampaign.findMany({
    where: { workspaceId, deletedAt: null, OR: [{ id: { in: groups.map((group) => group.campaignId) } }, { key: { in: keys("campaignKey") } }] },
    select: { id: true, key: true, name: true, status: true, adAccountId: true },
  });
  const accounts = await database.marketingAdAccount.findMany({
    where: { workspaceId, id: { in: [...new Set(campaigns.flatMap((row) => row.adAccountId ? [row.adAccountId] : []))] } },
    select: { id: true, key: true, name: true },
  });
  const adByKey = new Map(ads.map((row) => [row.key, row]));
  const groupById = new Map(groups.map((row) => [row.id, row]));
  const groupByKey = new Map(groups.map((row) => [row.key, row]));
  const campaignById = new Map(campaigns.map((row) => [row.id, row]));
  const campaignByKey = new Map(campaigns.map((row) => [row.key, row]));
  const accountById = new Map(accounts.map((row) => [row.id, row]));
  const attributionByLead = new Map(attributions.map((row) => [row.leadId, row]));

  const candidateCache = new Map<string, Awaited<ReturnType<typeof loadFormCandidates>>>();
  const items = [];
  for (const lead of leads) {
    const row = attributionByLead.get(lead.id);
    let origin = null;
    if (row) {
      const ad = row.adKey ? adByKey.get(row.adKey) : undefined;
      const group = ad ? groupById.get(ad.adGroupId) : row.adSetKey ? groupByKey.get(row.adSetKey) : undefined;
      const campaign = group ? campaignById.get(group.campaignId) : row.campaignKey ? campaignByKey.get(row.campaignKey) : undefined;
      const account = campaign?.adAccountId ? accountById.get(campaign.adAccountId) : undefined;
      let candidates = null;
      if (input.incluirCandidatos && !row.adKey && row.formKey) {
        const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(row.occurredAt);
        const cacheKey = `${row.formKey}|${day}`;
        if (!candidateCache.has(cacheKey)) candidateCache.set(cacheKey, await loadFormCandidates(database, workspaceId, timeZone, row.formKey, row.occurredAt));
        candidates = candidateCache.get(cacheKey)!;
      }
      origin = {
        status: row.status, evidence: row.evidence, platform: row.platform, occurredAt: row.occurredAt,
        leadgenId: row.leadgenId, formId: row.formKey, pageId: row.pageKey, failureCode: row.status === "RESOLVED" ? null : row.lastErrorCode,
        account: account ? { accountId: account.key, name: account.name } : null,
        campaign: campaign ? { campaignId: campaign.key, name: campaign.name, status: campaign.status } : row.campaignKey ? { campaignId: row.campaignKey, name: null, status: null } : null,
        adset: group ? { adsetId: group.key, name: group.name, status: group.status } : row.adSetKey ? { adsetId: row.adSetKey, name: null, status: null } : null,
        ad: ad ? { adId: ad.key, name: ad.name, status: ad.status, creative: creativeSummary(ad.details) } : row.adKey ? { adId: row.adKey, name: null, status: null, creative: null } : null,
        utm: { source: row.utmSource, medium: row.utmMedium, campaign: row.utmCampaign, content: row.utmContent, term: row.utmTerm },
        ...(candidates ? { candidates } : {}),
      };
    }
    items.push({
      leadId: lead.id, fullName: lead.fullName, status: lead.status, createdAt: lead.createdAt, city: lead.city, stateCode: lead.stateCode,
      budgetCents: lead.budgetCents, pipeline: lead.pipeline.name, stage: lead.currentStage.name,
      owner: lead.owner ? { memberId: lead.owner.id, name: lead.owner.user.displayName } : null,
      origin,
    });
  }
  return {
    total, page: input.page, pageSize: input.pageSize, hasMore: input.page * input.pageSize < total, timeZone, items,
    method: "Origem = primeiro toque do lead na mídia paga da Meta, gravado uma vez e nunca sobrescrito. evidence: UTM (IDs Meta em utm_campaign/utm_term/utm_content da página), META_LEADGEN (anúncio informado pela Meta no formulário instantâneo) ou META_FORM (inferido pelo formulário usado por um único anúncio). status NOT_AVAILABLE = a Meta não informou o anúncio (comum quando o mesmo formulário instantâneo roda em vários anúncios). candidates (incluirCandidatos=true) lista os anúncios que usam o mesmo formulário e tiveram leads reportados pela Meta no dia local do lead: é inferência, não atribuição. IDs são os da Meta; centavos em BRL.",
  };
}

type PerformanceRow = { day: string; accountKey: string | null; campaignId: string | null; adGroupId: string | null; adId: string | null; currency: string; spendCents: bigint; impressions: bigint; reach: bigint; clicks: bigint; linkClicks: bigint; landingPageViews: bigint; reportedLeads: bigint };
type Totals = { spendCents: number; impressions: number; reachSum: number; clicks: number; linkClicks: number; landingPageViews: number; reportedLeads: number };

export function withMediaRates(totals: Totals) {
  const per = (numerator: number, denominator: number) => denominator > 0 ? Math.round(numerator / denominator) : null;
  return {
    ...totals,
    ctrBps: totals.impressions > 0 ? Math.round(totals.clicks * 10_000 / totals.impressions) : null,
    linkCtrBps: totals.impressions > 0 ? Math.round(totals.linkClicks * 10_000 / totals.impressions) : null,
    cpcCents: per(totals.spendCents, totals.clicks),
    cpmCents: totals.impressions > 0 ? Math.round(totals.spendCents * 1000 / totals.impressions) : null,
    costPerReportedLeadCents: per(totals.spendCents, totals.reportedLeads),
  };
}

export type MetaPerformanceInput = Readonly<MetaFilter & {
  periodStart: string; periodEnd: string; level: MetaPerformanceLevel; porDia: boolean; limit: number; cursor?: string | undefined;
}>;

/** Daily Meta delivery (latest confirmed revision of each ad-day) aggregated by account, campaign, ad set or ad. */
export async function readMetaPerformance(context: AuthenticatedContext, input: MetaPerformanceInput) {
  await assertMediaRead(context);
  assertDayPeriod(input.periodStart, input.periodEnd);
  const database = getDatabaseClient();
  const { workspaceId } = context;
  const timeZone = await workspaceTimeZone(database, workspaceId);
  const start = workspaceDayRange(input.periodStart, timeZone).start;
  const end = workspaceDayRange(input.periodEnd, timeZone).end;
  const media = await resolveMetaFilter(database, workspaceId, input);
  const adFilter = media?.ads ? Prisma.sql`AND fact."adId" = ANY(${media.ads.length ? media.ads.map((row) => row.id) : [NO_MATCH]}::uuid[])` : Prisma.empty;
  const facts = await database.$queryRaw<PerformanceRow[]>(Prisma.sql`
    SELECT to_char(fact."periodStart" AT TIME ZONE fact."timeZone", 'YYYY-MM-DD') AS "day", account."key" AS "accountKey",
      fact."campaignId", fact."adGroupId", fact."adId", fact."currency", fact."spendCents", fact."impressions", fact."reach",
      fact."clicks", fact."linkClicks", fact."landingPageViews", fact."reportedLeads"
    FROM (
      SELECT DISTINCT ON ("grainKey") *
      FROM "marketing_performance_facts"
      WHERE "workspaceId" = ${workspaceId}::uuid AND "periodStart" >= ${start} AND "periodStart" < ${end} AND "granularity" = 'DAILY'
      ORDER BY "grainKey", "revision" DESC
    ) AS fact
    LEFT JOIN "marketing_ad_accounts" AS account ON account."id" = fact."adAccountId"
    WHERE fact."status" = 'CONFIRMED' ${adFilter}`);

  const entityOf = (fact: PerformanceRow) => input.level === "account" ? fact.accountKey : input.level === "campaign" ? fact.campaignId : input.level === "adset" ? fact.adGroupId : fact.adId;
  const empty = (): Totals => ({ spendCents: 0, impressions: 0, reachSum: 0, clicks: 0, linkClicks: 0, landingPageViews: 0, reportedLeads: 0 });
  const add = (target: Totals, fact: PerformanceRow) => {
    target.spendCents += Number(fact.spendCents); target.impressions += Number(fact.impressions); target.reachSum += Number(fact.reach);
    target.clicks += Number(fact.clicks); target.linkClicks += Number(fact.linkClicks); target.landingPageViews += Number(fact.landingPageViews);
    target.reportedLeads += Number(fact.reportedLeads);
  };
  const totals = empty();
  const byEntity = new Map<string, { totals: Totals; days: Map<string, Totals> }>();
  const currencies = new Set<string>();
  for (const fact of facts) {
    currencies.add(fact.currency);
    add(totals, fact);
    const id = entityOf(fact) ?? "_nao_identificado";
    const entry = byEntity.get(id) ?? { totals: empty(), days: new Map<string, Totals>() };
    byEntity.set(id, entry);
    add(entry.totals, fact);
    if (input.porDia) {
      const day = entry.days.get(fact.day) ?? empty();
      entry.days.set(fact.day, day);
      add(day, fact);
    }
  }

  const ids = [...byEntity.keys()].filter((id) => id !== "_nao_identificado");
  const names = await loadNames(database, workspaceId, input.level, ids);
  const rows = [...byEntity.entries()].map(([id, entry]) => ({
    ...(names.get(id) ?? { metaId: null, name: id === "_nao_identificado" ? "Não identificado" : "Fora da mídia sincronizada" }),
    ...withMediaRates(entry.totals),
    ...(input.porDia ? { days: [...entry.days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, ...withMediaRates(value) })) } : {}),
  })).sort((left, right) => right.spendCents - left.spendCents || right.reportedLeads - left.reportedLeads);
  const offset = Math.max(0, Number.parseInt(input.cursor ?? "0", 10) || 0);
  return {
    periodStart: input.periodStart, periodEnd: input.periodEnd, timeZone, level: input.level, currencies: [...currencies],
    totals: withMediaRates(totals), totalRows: rows.length,
    rows: rows.slice(offset, offset + input.limit), nextCursor: offset + input.limit < rows.length ? String(offset + input.limit) : null,
    method: "Fatos diários da Meta: só a revisão mais recente de cada anúncio por dia (a coleta reescreve o mesmo dia várias vezes) e com status CONFIRMED. reportedLeads = leads atribuídos pela Meta (podem diferir dos leads do CRM). reachSum soma o alcance diário e não é alcance único do período. Centavos na moeda da conta; CTR em pontos-base (10000 = 100%); CPM por mil impressões. Para leads, reuniões e vendas do CRM por anúncio use consultar_funil_midia.",
  };
}

async function loadNames(database: Database, workspaceId: string, level: MetaPerformanceLevel, ids: readonly string[]) {
  const names = new Map<string, Record<string, unknown>>();
  if (!ids.length) return names;
  if (level === "account") {
    const rows = await database.marketingAdAccount.findMany({ where: { workspaceId, key: { in: [...ids] } }, select: { key: true, name: true, status: true, currency: true } });
    for (const row of rows) names.set(row.key, { metaId: row.key, name: row.name, status: row.status, currency: row.currency });
    return names;
  }
  const ads = level === "ad" ? await database.marketingAd.findMany({ where: { workspaceId, id: { in: [...ids] } }, select: { id: true, key: true, name: true, status: true, adGroupId: true, details: true } }) : [];
  const groups = level === "campaign" ? [] : await database.marketingAdGroup.findMany({ where: { workspaceId, id: { in: level === "ad" ? ads.map((row) => row.adGroupId) : [...ids] } }, select: { id: true, key: true, name: true, status: true, campaignId: true } });
  const campaigns = await database.marketingCampaign.findMany({ where: { workspaceId, id: { in: level === "campaign" ? [...ids] : groups.map((row) => row.campaignId) } }, select: { id: true, key: true, name: true, status: true } });
  const groupById = new Map(groups.map((row) => [row.id, row]));
  const campaignById = new Map(campaigns.map((row) => [row.id, row]));
  if (level === "campaign") for (const row of campaigns) names.set(row.id, { metaId: row.key, name: row.name, status: row.status });
  if (level === "adset") for (const row of groups) {
    const campaign = campaignById.get(row.campaignId);
    names.set(row.id, { metaId: row.key, name: row.name, status: row.status, campaignId: campaign?.key ?? null, campaignName: campaign?.name ?? null });
  }
  if (level === "ad") for (const row of ads) {
    const group = groupById.get(row.adGroupId);
    const campaign = group ? campaignById.get(group.campaignId) : undefined;
    names.set(row.id, { metaId: row.key, name: row.name, status: row.status, adsetId: group?.key ?? null, adsetName: group?.name ?? null, campaignId: campaign?.key ?? null, campaignName: campaign?.name ?? null, creative: creativeSummary(row.details) });
  }
  return names;
}

/** Synced Meta campaigns with their account, status, flight dates and ad set/ad counts. */
export async function listMetaCampaigns(context: AuthenticatedContext, input: Readonly<{ accountId?: string | undefined; campaignId?: string | undefined; status?: MarketingMediaStatus | undefined; q?: string | undefined; limit: number; cursor?: string | undefined }>) {
  await assertMediaRead(context);
  const database = getDatabaseClient();
  const { workspaceId } = context;
  const accountKey = normalizeAccount(input.accountId);
  const accounts = await database.marketingAdAccount.findMany({ where: { workspaceId, deletedAt: null, ...(accountKey ? { key: accountKey } : {}) }, select: { id: true, key: true, name: true, currency: true, timeZone: true, status: true } });
  const where: Prisma.MarketingCampaignWhereInput = {
    workspaceId, deletedAt: null,
    ...(input.campaignId ? { key: input.campaignId } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.q ? { name: { contains: input.q, mode: "insensitive" } } : {}),
    ...(accountKey ? { adAccountId: { in: accounts.length ? accounts.map((row) => row.id) : [NO_MATCH] } } : {}),
  };
  const offset = Math.max(0, Number.parseInt(input.cursor ?? "0", 10) || 0);
  const [total, rows] = await Promise.all([
    database.marketingCampaign.count({ where }),
    database.marketingCampaign.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: offset, take: input.limit, select: { id: true, key: true, name: true, status: true, startsAt: true, endsAt: true, adAccountId: true, createdAt: true, updatedAt: true } }),
  ]);
  const groups = rows.length ? await database.marketingAdGroup.findMany({ where: { workspaceId, deletedAt: null, campaignId: { in: rows.map((row) => row.id) } }, select: { id: true, campaignId: true, status: true } }) : [];
  const adCounts = groups.length ? await database.marketingAd.groupBy({ by: ["adGroupId", "status"], where: { workspaceId, deletedAt: null, adGroupId: { in: groups.map((row) => row.id) } }, _count: { _all: true } }) : [];
  const campaignOfGroup = new Map(groups.map((row) => [row.id, row.campaignId]));
  const accountById = new Map(accounts.map((row) => [row.id, row]));
  const counts = new Map<string, { adsets: number; activeAdsets: number; ads: number; activeAds: number }>();
  const count = (campaignId: string) => { const value = counts.get(campaignId) ?? { adsets: 0, activeAdsets: 0, ads: 0, activeAds: 0 }; counts.set(campaignId, value); return value; };
  for (const group of groups) { const value = count(group.campaignId); value.adsets += 1; if (group.status === "ACTIVE") value.activeAdsets += 1; }
  for (const row of adCounts) { const value = count(campaignOfGroup.get(row.adGroupId)!); value.ads += row._count._all; if (row.status === "ACTIVE") value.activeAds += row._count._all; }
  return {
    total, nextCursor: offset + input.limit < total ? String(offset + input.limit) : null,
    accounts: accounts.map((row) => ({ accountId: row.key, name: row.name, currency: row.currency, timeZone: row.timeZone, status: row.status })),
    items: rows.map((row) => {
      const account = row.adAccountId ? accountById.get(row.adAccountId) : undefined;
      return {
        campaignId: row.key, name: row.name, status: row.status, startsAt: row.startsAt, endsAt: row.endsAt,
        accountId: account?.key ?? null, accountName: account?.name ?? null, syncedAt: row.updatedAt, firstSeenAt: row.createdAt,
        ...(counts.get(row.id) ?? { adsets: 0, activeAdsets: 0, ads: 0, activeAds: 0 }),
      };
    }),
  };
}
