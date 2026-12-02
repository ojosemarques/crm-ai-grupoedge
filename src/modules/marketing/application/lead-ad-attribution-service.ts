import { createHmac } from "node:crypto";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { environmentSecretResolver, type SecretResolver } from "@/modules/integrations/application/secret-resolver";
import { META_ADS_REPORTING_TOKEN_REFERENCE, resolveMetaAdsExtraAccountTokens } from "@/modules/integrations/application/meta-ads-credentials";
import { META_ADS_ACCESS_TOKEN_ALIAS, META_ADS_APP_SECRET_ALIAS, META_ADS_DEFAULT_API_VERSION } from "@/modules/integrations/domain/meta-ads-contracts";
import { META_AD_DETAIL_FIELDS, normalizeMetaAdDetails } from "@/modules/integrations/domain/meta-ads-details";
import { workspaceDateAt, workspaceDayRange } from "@/shared/core/time/workspace-time";
import { getDatabaseClient } from "@/shared/core/database/client";
import { logger } from "@/shared/core/logging/logger";

const DISCOVERY_BATCH = 500;
const DETAILS_BATCH = 25;
const INFERENCE_BATCH = 50;
const DISCOVERY_INTERVAL_MS = 5 * 60_000;
const RESOLVE_BATCH = 20;
const MAX_ATTEMPTS = 5;
const RETRY_MS = 30 * 60_000;
const META_ID = /^[0-9]{6,30}$/;

type Credential = Readonly<{ label: string; token: string; appSecret: string | null }>;
type LeadgenFields = Readonly<{ adKey: string | null; adSetKey: string | null; campaignKey: string | null; formKey: string | null; platform: string | null; organic: boolean }>;

export function metaIdOrNull(value: string | null | undefined) {
  const text = value?.trim();
  return text && META_ID.test(text) ? text : null;
}

/** UTM convention for Meta ads: utm_campaign={{campaign.id}}, utm_term={{adset.id}}, utm_content={{ad.id}}. */
export function utmAttribution(utm: Readonly<{ utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; utmContent: string | null; utmTerm: string | null }>) {
  const adKey = metaIdOrNull(utm.utmContent);
  const campaignKey = metaIdOrNull(utm.utmCampaign);
  const adSetKey = metaIdOrNull(utm.utmTerm);
  const source = utm.utmSource?.trim().toLowerCase() ?? "";
  const platform = ["ig", "instagram"].includes(source) ? "ig" : ["fb", "facebook"].includes(source) ? "fb" : null;
  return { adKey, campaignKey, adSetKey, platform, status: adKey || campaignKey || adSetKey ? "RESOLVED" as const : "NOT_AVAILABLE" as const };
}

export function readLeadgenFields(body: Record<string, unknown>): LeadgenFields {
  const id = (value: unknown) => metaIdOrNull(typeof value === "string" || typeof value === "number" ? String(value) : null);
  const platform = typeof body.platform === "string" ? body.platform.trim().toLowerCase().slice(0, 20) || null : null;
  return { adKey: id(body.ad_id), adSetKey: id(body.adset_id), campaignKey: id(body.campaign_id), formKey: id(body.form_id), platform, organic: body.is_organic === true || body.is_organic === "true" };
}

type MetaCandidate = { workspaceId: string; leadId: string; occurredAt: Date; leadgenId: string | null; formKey: string | null; pageKey: string | null; adKey: string | null; adSetKey: string | null; campaignKey: string | null; platform: string | null };
type UtmCandidate = { workspaceId: string; leadId: string; occurredAt: Date; utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; utmContent: string | null; utmTerm: string | null };

export function createLeadAdAttributionService(options: Readonly<{ database: PrismaClient; secrets: SecretResolver; fetcher: typeof fetch; now: () => Date }>) {
  // Lead forms inside Meta carry the ad that produced the lead; the earliest submission is the first touch.
  async function discoverMetaLeads() {
    const rows = await options.database.$queryRaw<MetaCandidate[]>(Prisma.sql`
      SELECT DISTINCT ON (s."leadId") s."workspaceId", s."leadId", s."submittedAt" AS "occurredAt",
        s."rawPayload"->>'eventId' AS "leadgenId", s."rawPayload"->>'formId' AS "formKey", s."rawPayload"->>'pageId' AS "pageKey",
        s."rawPayload"->>'adId' AS "adKey", s."rawPayload"->>'adsetId' AS "adSetKey", s."rawPayload"->>'campaignId' AS "campaignKey",
        s."rawPayload"->>'platform' AS "platform"
      FROM "lead_form_submissions" s
      WHERE s."leadId" IS NOT NULL AND s."formIdentifier" LIKE 'meta-native:%' AND s."rawPayload"->>'provider' = 'META_LEAD_ADS'
        AND s."rawPayload" ? 'nativeResponse'
        AND NOT EXISTS (SELECT 1 FROM "lead_ad_attributions" a WHERE a."workspaceId" = s."workspaceId" AND a."leadId" = s."leadId")
      ORDER BY s."leadId", s."submittedAt" ASC
      LIMIT ${DISCOVERY_BATCH}`);
    if (!rows.length) return 0;
    const now = options.now();
    const result = await options.database.leadAdAttribution.createMany({
      skipDuplicates: true,
      data: rows.map((row) => {
        const adKey = metaIdOrNull(row.adKey);
        return {
          workspaceId: row.workspaceId, leadId: row.leadId, occurredAt: row.occurredAt, evidence: "META_LEADGEN",
          status: adKey ? "RESOLVED" as const : "PENDING" as const, leadgenId: metaIdOrNull(row.leadgenId), formKey: metaIdOrNull(row.formKey),
          pageKey: metaIdOrNull(row.pageKey), adKey, adSetKey: metaIdOrNull(row.adSetKey), campaignKey: metaIdOrNull(row.campaignKey),
          platform: row.platform?.slice(0, 20) ?? null, resolvedAt: adKey ? now : null, nextAttemptAt: adKey ? null : now,
        };
      }),
    });
    return result.count;
  }

  // Site, landing page and WhatsApp leads: the first visit with UTM wins; later visits never overwrite it.
  async function discoverUtmLeads() {
    const rows = await options.database.$queryRaw<UtmCandidate[]>(Prisma.sql`
      SELECT DISTINCT ON (x."leadId") x."workspaceId", x."leadId", x."occurredAt", x."utmSource", x."utmMedium", x."utmCampaign", x."utmContent", x."utmTerm"
      FROM (
        SELECT s."workspaceId", s."leadId", r."submittedAt" AS "occurredAt", r."utmSource", r."utmMedium", r."utmCampaign", r."utmContent", r."utmTerm"
        FROM "lead_form_submissions" s JOIN "marketing_form_receipts" r ON r."id" = s."marketingFormReceiptId"
        WHERE s."leadId" IS NOT NULL
        UNION ALL
        SELECT s."workspaceId", s."leadId", p."firstAnsweredAt", p."utmSource", p."utmMedium", p."utmCampaign", p."utmContent", p."utmTerm"
        FROM "lead_form_submissions" s JOIN "marketing_form_partial_responses" p ON s."idempotencyKey" = 'marketing-form-partial-lead:' || p."id"::text
        WHERE s."leadId" IS NOT NULL
        UNION ALL
        SELECT t."workspaceId", t."leadId", t."occurredAt", t."utmSource", t."utmMedium", t."utmCampaign", t."utmContent", t."utmTerm"
        FROM "marketing_touchpoints" t WHERE t."leadId" IS NOT NULL
      ) x
      WHERE COALESCE(x."utmSource", x."utmCampaign", x."utmContent", x."utmTerm") IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM "lead_ad_attributions" a WHERE a."workspaceId" = x."workspaceId" AND a."leadId" = x."leadId")
      ORDER BY x."leadId", x."occurredAt" ASC
      LIMIT ${DISCOVERY_BATCH}`);
    if (!rows.length) return 0;
    const now = options.now();
    const trim = (value: string | null) => value?.trim().slice(0, 300) || null;
    const result = await options.database.leadAdAttribution.createMany({
      skipDuplicates: true,
      data: rows.map((row) => {
        const utm = { utmSource: trim(row.utmSource), utmMedium: trim(row.utmMedium), utmCampaign: trim(row.utmCampaign), utmContent: trim(row.utmContent), utmTerm: trim(row.utmTerm) };
        const match = utmAttribution(utm);
        return {
          workspaceId: row.workspaceId, leadId: row.leadId, occurredAt: row.occurredAt, evidence: "UTM", status: match.status, ...utm,
          adKey: match.adKey, adSetKey: match.adSetKey, campaignKey: match.campaignKey, platform: match.platform,
          resolvedAt: now, lastErrorCode: match.status === "RESOLVED" ? null : "UTM_WITHOUT_META_ID",
        };
      }),
    });
    return result.count;
  }

  async function credentialsFor(workspaceId: string): Promise<Credential[]> {
    const connections = await options.database.integrationConnection.findMany({
      where: { workspaceId, providerKey: { in: ["META_LEAD_ADS", "META_ADS"] }, enabled: true },
      orderBy: { createdAt: "asc" },
      select: { providerKey: true, secrets: { where: { present: true, disabledAt: null }, orderBy: { version: "desc" }, select: { alias: true, referenceKey: true } } },
    });
    const resolve = async (referenceKey: string | undefined) => referenceKey ? options.secrets.resolve(referenceKey) : null;
    const credentials: Credential[] = [];
    for (const connection of connections) {
      if (connection.providerKey === "META_LEAD_ADS") {
        const token = await resolve(connection.secrets.find((item) => item.alias === "lead-enrichment-token")?.referenceKey);
        if (token) credentials.push({ label: "NATIVE", token, appSecret: await resolve(connection.secrets.find((item) => item.alias === "webhook-hmac")?.referenceKey) });
        continue;
      }
      const tokenReference = connection.secrets.find((item) => item.alias === META_ADS_ACCESS_TOKEN_ALIAS)?.referenceKey;
      const token = await resolve(tokenReference);
      if (token) credentials.push({ label: "ADS", token, appSecret: await resolve(connection.secrets.find((item) => item.alias === META_ADS_APP_SECRET_ALIAS)?.referenceKey) });
      if (tokenReference === META_ADS_REPORTING_TOKEN_REFERENCE) {
        for (const [accountId, extraToken] of Object.entries(await resolveMetaAdsExtraAccountTokens(options.secrets))) credentials.push({ label: `ADS_${accountId}`, token: extraToken, appSecret: null });
      }
    }
    // The Page token reads every lead; ads tokens only help when they also hold lead access.
    return credentials.sort((left, right) => Number(right.label === "NATIVE") - Number(left.label === "NATIVE"));
  }

  async function readLeadgen(leadgenId: string, credential: Credential): Promise<{ ok: true; fields: LeadgenFields } | { ok: false; code: string }> {
    const url = new URL(`https://graph.facebook.com/${META_ADS_DEFAULT_API_VERSION}/${leadgenId}`);
    url.searchParams.set("fields", "id,created_time,form_id,ad_id,adset_id,campaign_id,platform,is_organic");
    if (credential.appSecret) url.searchParams.set("appsecret_proof", createHmac("sha256", credential.appSecret).update(credential.token).digest("hex"));
    try {
      const response = await options.fetcher(url, { headers: { Authorization: `Bearer ${credential.token}`, Accept: "application/json" }, signal: AbortSignal.timeout(10_000), redirect: "manual" });
      const text = await response.text();
      const body = (() => { try { return JSON.parse(text) as Record<string, unknown>; } catch { return null; } })();
      if (!response.ok || !body || String(body.id) !== leadgenId) {
        const error = body?.error as { code?: unknown; error_subcode?: unknown } | undefined;
        return { ok: false, code: `${credential.label}_${response.status}_${String(error?.code ?? "x")}_${String(error?.error_subcode ?? "x")}`.slice(0, 120) };
      }
      return { ok: true, fields: readLeadgenFields(body) };
    } catch {
      return { ok: false, code: `${credential.label}_NETWORK` };
    }
  }

  async function resolvePending() {
    const now = options.now();
    const pending = await options.database.leadAdAttribution.findMany({
      where: { status: "PENDING", evidence: "META_LEADGEN", leadgenId: { not: null }, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
      orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }], take: RESOLVE_BATCH,
    });
    const credentialsByWorkspace = new Map<string, Credential[]>();
    let resolved = 0;
    for (const row of pending) {
      if (!credentialsByWorkspace.has(row.workspaceId)) credentialsByWorkspace.set(row.workspaceId, await credentialsFor(row.workspaceId));
      const errors: string[] = [];
      let outcome: LeadgenFields | null = null;
      for (const credential of credentialsByWorkspace.get(row.workspaceId)!) {
        const read = await readLeadgen(row.leadgenId!, credential);
        if (!read.ok) { errors.push(read.code); continue; }
        // A token without ads permission returns the lead without ad fields; try the next one.
        if (read.fields.adKey || read.fields.organic) { outcome = read.fields; break; }
        errors.push(`${credential.label}_NO_AD_ID`);
      }
      const attempts = row.attempts + 1;
      if (outcome) {
        await options.database.leadAdAttribution.update({ where: { id: row.id }, data: {
          status: outcome.adKey ? "RESOLVED" : "ORGANIC", adKey: outcome.adKey, adSetKey: outcome.adSetKey, campaignKey: outcome.campaignKey,
          formKey: outcome.formKey ?? row.formKey, platform: outcome.platform, attempts, resolvedAt: now, nextAttemptAt: null, lastErrorCode: null,
        } });
        resolved += 1;
        continue;
      }
      // Missing ad fields and permission errors (HTTP 400) do not change on retry.
      const exhausted = attempts >= MAX_ATTEMPTS || errors.every((code) => code.endsWith("_NO_AD_ID") || /_400_/.test(code));
      await options.database.leadAdAttribution.update({ where: { id: row.id }, data: {
        status: exhausted ? "NOT_AVAILABLE" : "PENDING", attempts, nextAttemptAt: exhausted ? null : new Date(now.getTime() + RETRY_MS),
        lastErrorCode: (errors.join(",") || "NO_CREDENTIAL").slice(0, 300), ...(exhausted ? { resolvedAt: now } : {}),
      } });
    }
    return { checked: pending.length, resolved };
  }

  async function graphGet(path: string, fields: string, credential: Credential) {
    const url = new URL(`https://graph.facebook.com/${META_ADS_DEFAULT_API_VERSION}/${path}`);
    url.searchParams.set("fields", fields);
    if (credential.appSecret) url.searchParams.set("appsecret_proof", createHmac("sha256", credential.appSecret).update(credential.token).digest("hex"));
    try {
      const response = await options.fetcher(url, { headers: { Authorization: `Bearer ${credential.token}`, Accept: "application/json" }, signal: AbortSignal.timeout(10_000), redirect: "manual" });
      const text = await response.text();
      const body = (() => { try { return JSON.parse(text) as Record<string, unknown>; } catch { return null; } })();
      if (response.ok && body && String(body.id) === path) return { ok: true as const, body };
      const error = body?.error as { code?: unknown } | undefined;
      return { ok: false as const, code: `${credential.label}_${response.status}_${String(error?.code ?? "x")}` };
    } catch {
      return { ok: false as const, code: `${credential.label}_NETWORK` };
    }
  }

  // Ads outside the daily sync window never got their creative read; fetch it once so their lead form is known.
  async function backfillAdDetails() {
    const ads = await options.database.$queryRaw<{ id: string; workspaceId: string; key: string; details: Prisma.JsonValue }[]>(Prisma.sql`
      SELECT a."id", a."workspaceId", a."key", a."details" FROM "marketing_ads" a
      WHERE a."deletedAt" IS NULL AND (a."details" IS NULL OR NOT (a."details" ? 'leadFormId'))
      ORDER BY a."updatedAt" DESC LIMIT ${DETAILS_BATCH}`);
    const credentialsByWorkspace = new Map<string, Credential[]>();
    let updated = 0;
    for (const ad of ads) {
      if (!credentialsByWorkspace.has(ad.workspaceId)) credentialsByWorkspace.set(ad.workspaceId, (await credentialsFor(ad.workspaceId)).filter((item) => item.label.startsWith("ADS")));
      const errors: string[] = [];
      let details: ReturnType<typeof normalizeMetaAdDetails> | null = null;
      for (const credential of credentialsByWorkspace.get(ad.workspaceId)!) {
        const read = await graphGet(ad.key, META_AD_DETAIL_FIELDS, credential);
        if (read.ok) { details = normalizeMetaAdDetails(read.body); break; }
        errors.push(read.code);
      }
      const previous = ad.details && typeof ad.details === "object" && !Array.isArray(ad.details) ? ad.details as Record<string, unknown> : {};
      // An unreadable ad keeps leadFormId null so it is not requested again.
      const next = details ?? { ...previous, leadFormId: null, detailsError: (errors.join(",") || "NO_CREDENTIAL").slice(0, 200) };
      await options.database.marketingAd.update({ where: { id: ad.id }, data: { details: JSON.parse(JSON.stringify(next)) as Prisma.InputJsonValue, ...(details ? { detailsSyncedAt: options.now() } : {}) } });
      updated += 1;
    }
    return updated;
  }

  // When Meta does not return the ad of a native lead, the instant form identifies it: lead ads name the form they use.
  async function inferFromForm() {
    const rows = await options.database.leadAdAttribution.findMany({
      where: { evidence: "META_LEADGEN", status: "NOT_AVAILABLE", adKey: null, formKey: { not: null }, OR: [{ lastErrorCode: null }, { NOT: { lastErrorCode: { startsWith: "FORM_" } } }] },
      orderBy: { occurredAt: "asc" }, take: INFERENCE_BATCH,
    });
    let resolved = 0;
    const pendingDetails = new Map<string, boolean>();
    const timeZones = new Map<string, string>();
    for (const row of rows) {
      const candidates = await options.database.marketingAd.findMany({
        where: { workspaceId: row.workspaceId, deletedAt: null, details: { path: ["leadFormId"], equals: row.formKey! } },
        select: { id: true, key: true, adGroupId: true },
      });
      if (!candidates.length) {
        if (!pendingDetails.has(row.workspaceId)) {
          pendingDetails.set(row.workspaceId, (await options.database.$queryRaw<{ pending: bigint }[]>(Prisma.sql`
            SELECT COUNT(*)::bigint AS "pending" FROM "marketing_ads" WHERE "workspaceId" = ${row.workspaceId}::uuid AND "deletedAt" IS NULL AND ("details" IS NULL OR NOT ("details" ? 'leadFormId'))`))[0]!.pending > 0n);
        }
        if (pendingDetails.get(row.workspaceId)) continue;
        await options.database.leadAdAttribution.update({ where: { id: row.id }, data: { lastErrorCode: `FORM_NO_AD|${row.lastErrorCode ?? ""}`.slice(0, 300) } });
        continue;
      }
      let chosen = candidates;
      if (candidates.length > 1) {
        if (!timeZones.has(row.workspaceId)) timeZones.set(row.workspaceId, (await options.database.workspace.findUniqueOrThrow({ where: { id: row.workspaceId }, select: { timeZone: true } })).timeZone);
        const day = workspaceDayRange(workspaceDateAt(row.occurredAt, timeZones.get(row.workspaceId)!), timeZones.get(row.workspaceId)!);
        const delivering = await options.database.marketingPerformanceFact.findMany({
          where: { workspaceId: row.workspaceId, adId: { in: candidates.map((ad) => ad.id) }, status: "CONFIRMED", periodStart: { gte: day.start, lt: day.end }, reportedLeads: { gt: 0n } },
          select: { adId: true }, distinct: ["adId"],
        });
        const withLeads = candidates.filter((ad) => delivering.some((fact) => fact.adId === ad.id));
        if (withLeads.length) chosen = withLeads;
      }
      const groups = await options.database.marketingAdGroup.findMany({ where: { id: { in: [...new Set(chosen.map((ad) => ad.adGroupId))] } }, select: { id: true, key: true, campaignId: true } });
      const campaignIds = [...new Set(groups.map((group) => group.campaignId))];
      const campaign = campaignIds.length === 1 ? await options.database.marketingCampaign.findUnique({ where: { id: campaignIds[0]! }, select: { key: true } }) : null;
      if (!campaign) {
        await options.database.leadAdAttribution.update({ where: { id: row.id }, data: { lastErrorCode: `FORM_AMBIGUOUS_${candidates.length}|${row.lastErrorCode ?? ""}`.slice(0, 300) } });
        continue;
      }
      // One ad is exact; several ads of the same ad set or campaign keep only the common level.
      await options.database.leadAdAttribution.update({ where: { id: row.id }, data: {
        status: "RESOLVED", evidence: "META_FORM", campaignKey: campaign.key,
        adSetKey: groups.length === 1 ? groups[0]!.key : null, adKey: chosen.length === 1 ? chosen[0]!.key : null,
        resolvedAt: options.now(),
      } });
      resolved += 1;
    }
    return resolved;
  }

  // Discovery scans submissions, so it runs at most once per 5-minute slot per isolate.
  let lastDiscoverySlot = -1;
  async function processNext() {
    const now = options.now();
    const slot = Math.floor(now.getTime() / DISCOVERY_INTERVAL_MS);
    let discovered = 0;
    if (slot !== lastDiscoverySlot && now.getUTCMinutes() % 5 === 2) {
      lastDiscoverySlot = slot;
      discovered = (await discoverMetaLeads()) + (await discoverUtmLeads());
    }
    const result = await resolvePending();
    const detailed = await backfillAdDetails();
    const inferred = await inferFromForm();
    if (discovered || result.checked || detailed || inferred) logger.info({ event: "lead_ad_attribution.tick", discovered, ...result, detailed, inferred }, "Origem de anúncio dos leads atualizada.");
    return { status: discovered || result.resolved || detailed || inferred ? "PROCESSED" : "IDLE" };
  }

  return Object.freeze({ processNext, discoverMetaLeads, discoverUtmLeads, resolvePending, backfillAdDetails, inferFromForm });
}

let singleton: ReturnType<typeof createLeadAdAttributionService> | undefined;
export function getLeadAdAttributionService() {
  singleton ??= createLeadAdAttributionService({ database: getDatabaseClient(), secrets: environmentSecretResolver, fetcher: fetch, now: () => new Date() });
  return singleton;
}
