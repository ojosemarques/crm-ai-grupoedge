import { createHmac } from "node:crypto";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { environmentSecretResolver, type SecretResolver } from "@/modules/integrations/application/secret-resolver";
import { META_ADS_REPORTING_TOKEN_REFERENCE, resolveMetaAdsExtraAccountTokens } from "@/modules/integrations/application/meta-ads-credentials";
import { META_ADS_ACCESS_TOKEN_ALIAS, META_ADS_APP_SECRET_ALIAS, META_ADS_DEFAULT_API_VERSION } from "@/modules/integrations/domain/meta-ads-contracts";
import { getDatabaseClient } from "@/shared/core/database/client";
import { logger } from "@/shared/core/logging/logger";

const DISCOVERY_BATCH = 500;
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
    return credentials;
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
      const exhausted = attempts >= MAX_ATTEMPTS || errors.every((code) => code.endsWith("_NO_AD_ID"));
      await options.database.leadAdAttribution.update({ where: { id: row.id }, data: {
        status: exhausted ? "NOT_AVAILABLE" : "PENDING", attempts, nextAttemptAt: exhausted ? null : new Date(now.getTime() + RETRY_MS),
        lastErrorCode: (errors.join(",") || "NO_CREDENTIAL").slice(0, 300), ...(exhausted ? { resolvedAt: now } : {}),
      } });
    }
    return { checked: pending.length, resolved };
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
    if (discovered || result.checked) logger.info({ event: "lead_ad_attribution.tick", discovered, ...result }, "Origem de anúncio dos leads atualizada.");
    return { status: discovered || result.resolved ? "PROCESSED" : "IDLE" };
  }

  return Object.freeze({ processNext, discoverMetaLeads, discoverUtmLeads, resolvePending });
}

let singleton: ReturnType<typeof createLeadAdAttributionService> | undefined;
export function getLeadAdAttributionService() {
  singleton ??= createLeadAdAttributionService({ database: getDatabaseClient(), secrets: environmentSecretResolver, fetcher: fetch, now: () => new Date() });
  return singleton;
}
