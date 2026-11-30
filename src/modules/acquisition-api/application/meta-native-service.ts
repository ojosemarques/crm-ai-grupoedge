import { createHmac } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { getAcquisitionWebhookService } from "./acquisition-webhook-service";
import { metaIdSchema, metaNativeConfigurationSchema, saoPauloDay } from "../domain/meta-native-contracts";
import { environmentSecretResolver, type SecretResolver } from "@/modules/integrations/application/secret-resolver";
import { canonicalJson, sha256 } from "@/modules/integrations/domain/integration-policy";
import { META_ADS_DEFAULT_API_VERSION } from "@/modules/integrations/domain/meta-ads-contracts";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";
import { logger } from "@/shared/core/logging/logger";
import { assertMetaNativeTarget } from "./meta-native-target";
import { z } from "zod";

const POLL_INTERVAL_MINUTES = 5;
const POLL_LOOKBACK_MS = 7 * 86_400_000;
const POLL_MAX_LEADS_PER_RUN = 15;

function fail(code: string, message: string, statusCode = 422): never { throw new ApplicationError(message, { code, statusCode, expose: true }); }
type Options = { database: PrismaClient; secrets: SecretResolver; fetcher: typeof fetch; now: () => Date; webhooks: Pick<ReturnType<typeof getAcquisitionWebhookService>, "receive"> };

export function createMetaNativeService(options: Options) {
  const authorization = getAuthorizationService();
  async function authorize(context: AuthenticatedContext, manage = false) {
    await authorization.assertAuthorized(context, manage ? PermissionKeys.INTEGRATIONS_EXECUTE : PermissionKeys.MARKETING_JOURNEY_READ, { workspaceId: context.workspaceId, resourceType: "IntegrationConnection", resourceId: context.workspaceId });
  }
  async function list(context: AuthenticatedContext) {
    await authorize(context);
    const connections = await options.database.integrationConnection.findMany({ where: { workspaceId: context.workspaceId, providerKey: "META_LEAD_ADS" }, include: { configVersions: { orderBy: { version: "desc" }, take: 1 } }, orderBy: { createdAt: "asc" } });
    const { start, end } = saoPauloDay(options.now());
    return Promise.all(connections.flatMap((connection) => {
      const config = connection.configVersions[0]?.config as Record<string, unknown> | undefined;
      const parsed = metaNativeConfigurationSchema.safeParse(config?.metaNative);
      if (!parsed.success) return [];
      const native = parsed.data;
      return [(async () => {
        const forms = await Promise.all(native.forms.map(async (form) => {
          const where = { workspaceId: context.workspaceId, channel: "AD" as const, formIdentifier: `meta-native:${form.id}`, rawPayload: { path: ["pageId"], equals: native.pageId } };
          const [total, today] = await Promise.all([options.database.leadFormSubmission.count({ where }), options.database.leadFormSubmission.count({ where: { ...where, submittedAt: { gte: start, lt: end } } })]);
          return { ...form, total, today };
        }));
        const [processed, pending, failed, lastReceived, feedback] = await Promise.all([
          options.database.webhookInbox.count({ where: { workspaceId: context.workspaceId, connectionId: connection.id, status: "PROCESSED" } }),
          options.database.webhookInbox.count({ where: { workspaceId: context.workspaceId, connectionId: connection.id, status: { in: ["RECEIVED", "VERIFIED", "PROCESSING", "RETRY_PENDING"] } } }),
          options.database.webhookInbox.count({ where: { workspaceId: context.workspaceId, connectionId: connection.id, status: "DEAD_LETTER" } }),
          options.database.webhookInbox.findFirst({ where: { workspaceId: context.workspaceId, connectionId: connection.id, status: "PROCESSED" }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
          options.database.outboxEvent.groupBy({ by: ["status"], where: { workspaceId: context.workspaceId, connectionId: connection.id, eventType: "meta.native.lifecycle" }, _count: true }),
        ]);
        return { id: connection.id, name: connection.displayName, enabled: connection.enabled, status: connection.status, pageId: native.pageId, forms, processed, pending, failed, lastReceivedAt: lastReceived?.receivedAt.toISOString() ?? null, feedback: feedback.map((row) => ({ status: row.status, count: row._count })), importFrom: native.importFrom };
      })()];
    }));
  }

  async function graph(path: string, token: string, parameters: Record<string, string>, appSecret: string) {
    const url = new URL(`https://graph.facebook.com/${META_ADS_DEFAULT_API_VERSION}/${path}`);
    for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, value);
    url.searchParams.set("appsecret_proof", createHmac("sha256", appSecret).update(token).digest("hex"));
    const response = await options.fetcher(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(10_000), redirect: "manual" });
    const text = await response.text();
    if (!response.ok || text.length > 512 * 1024) {
      const metaError = z.object({ error: z.object({ code: z.number().optional(), error_subcode: z.number().optional(), type: z.string().max(80).optional() }).passthrough() }).safeParse((() => { try { return JSON.parse(text); } catch { return null; } })());
      logger.warn({ event: "meta_native.graph_read_failed", status: response.status, metaErrorCode: metaError.data?.error.code, metaErrorSubcode: metaError.data?.error.error_subcode, metaErrorType: metaError.data?.error.type }, "Leitura da Graph API recusada para a conexão nativa.");
      fail("META_NATIVE_READ_FAILED", "A Meta não permitiu consultar os formulários. Confira acesso à Página e a leads.", 502);
    }
    try { return JSON.parse(text) as Record<string, unknown>; } catch { fail("META_NATIVE_READ_FAILED", "Resposta Meta inválida.", 502); }
  }
  async function graphList(path: string, token: string, parameters: Record<string, string>, appSecret: string) {
    const rows: Record<string, unknown>[] = [];
    let after: string | undefined;
    for (let page = 0; page < 50; page++) {
      const result = await graph(path, token, { ...parameters, limit: "100", ...(after ? { after } : {}) }, appSecret);
      if (!Array.isArray(result.data)) fail("META_NATIVE_READ_FAILED", "Lista de formulários ou leads inválida.", 502);
      rows.push(...result.data as Record<string, unknown>[]);
      const paging = result.paging as { next?: string; cursors?: { after?: string } } | undefined;
      if (!paging?.next) return rows;
      if (!paging.cursors?.after || paging.cursors.after === after) fail("META_NATIVE_PAGINATION_INVALID", "Cursor de paginação Meta inválido.", 502);
      after = paging.cursors.after;
    }
    fail("META_NATIVE_PAGE_LIMIT", "A consulta excedeu o limite de páginas. Nenhum histórico adicional será importado.", 502);
  }
  async function sync(context: AuthenticatedContext, connectionId: string, importToday: boolean) {
    await authorize(context, true);
    await authorization.assertAuthorized(context, PermissionKeys.INTEGRATIONS_MANAGE, { workspaceId: context.workspaceId, resourceType: "IntegrationConnection", resourceId: connectionId });
    const connection = await options.database.integrationConnection.findFirst({ where: { id: connectionId, workspaceId: context.workspaceId, providerKey: "META_LEAD_ADS", enabled: true, status: { in: ["ACTIVE_LOCAL", "CONNECTED"] } }, include: { configVersions: { orderBy: { version: "desc" }, take: 1 }, secrets: { where: { present: true, disabledAt: null }, orderBy: { version: "desc" } } } });
    if (!connection) fail("META_NATIVE_CONNECTION_NOT_READY", "Conexão nativa não está ativa.", 409);
    const current = connection.configVersions[0]!;
    const config = current.config as Record<string, unknown>;
    const native = metaNativeConfigurationSchema.parse(config.metaNative);
    await assertMetaNativeTarget(options.secrets, context.workspaceId, native);
    const ref = connection.secrets.find((item) => item.alias === "lead-enrichment-token");
    const token = ref ? await options.secrets.resolve(ref.referenceKey) : null;
    const signingRef = connection.secrets.find((item) => item.alias === "webhook-hmac");
    const signingSecret = signingRef ? await options.secrets.resolve(signingRef.referenceKey) : null;
    if (!token || !signingSecret) fail("META_NATIVE_CREDENTIAL_UNAVAILABLE", "Credencial nativa indisponível.", 503);
    const page = await graph(native.pageId, token, { fields: "id" }, signingSecret);
    if (String(page.id) !== native.pageId) fail("META_NATIVE_PAGE_MISMATCH", "Página retornada difere da conexão.");
    const forms = (await graphList(`${native.pageId}/leadgen_forms`, token, { fields: "id,name,status,page_id" }, signingSecret)).map((form) => {
      if (String(form.page_id) !== native.pageId) fail("META_NATIVE_FORM_MISMATCH", "Formulário pertence a outra Página.");
      return { id: metaIdSchema.parse(String(form.id)), name: String(form.name).slice(0, 200), status: String(form.status).slice(0, 40) };
    });
    if (forms.length > 500) fail("META_NATIVE_FORM_LIMIT", "A Página excede o limite de formulários desta conexão.");
    await options.database.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`meta-native:${connection.id}`}, 0))`;
      const latest = await tx.integrationConnection.findUniqueOrThrow({ where: { id: connection.id } });
      if (!latest.enabled || latest.revision !== connection.revision) fail("META_NATIVE_REVISION_CONFLICT", "A conexão mudou durante a consulta.", 409);
      const next = { ...config, metaNative: { ...native, forms } };
      const hash = sha256(canonicalJson(next));
      if (hash !== current.configHash) {
        await tx.integrationConnectionConfigVersion.create({ data: { workspaceId: context.workspaceId, connectionId: connection.id, version: current.version + 1, schemaVersion: current.schemaVersion, config: next as Prisma.InputJsonValue, configHash: hash, createdByActorId: context.actorId } });
        await tx.integrationConnection.update({ where: { id: connection.id }, data: { currentConfigVersion: current.version + 1, revision: { increment: 1 }, updatedByActorId: context.actorId } });
      }
    });
    const { start, end } = saoPauloDay(options.now());
    const floor = new Date(Math.max(start.getTime(), new Date(native.importFrom).getTime()));
    let processed = 0;
    let replayed = 0;
    let ignored = 0;
    if (importToday && floor < end) for (const form of forms) {
      const leads = await graphList(`${form.id}/leads`, token, { fields: "id,created_time,form_id", filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: Math.floor(floor.getTime() / 1000) - 1 }, { field: "time_created", operator: "LESS_THAN", value: Math.floor(end.getTime() / 1000) }]) }, signingSecret);
      for (const lead of leads) {
        const at = new Date(String(lead.created_time));
        if (!Number.isFinite(at.getTime()) || at < floor || at >= end) continue;
        if (String(lead.form_id) !== form.id) fail("META_NATIVE_LEAD_MISMATCH", "Lead retornado pertence a outro formulário.");
        const id = metaIdSchema.parse(String(lead.id));
        const rawBody = canonicalJson({ object: "page", entry: [{ id: native.pageId, changes: [{ field: "leadgen", value: { page_id: native.pageId, form_id: form.id, leadgen_id: id, created_time: Math.floor(at.getTime() / 1000) } }] }] });
        const result = await options.webhooks.receive({ workspaceSlug: context.workspaceSlug, connectionKey: connection.key, rawBody, headers: { signature: `sha256=${createHmac("sha256", signingSecret).update(rawBody).digest("hex")}` }, historicalImport: true });
        if (result.idempotentReplay) replayed++;
        else if (result.status === "PROCESSED") processed++;
        else if (result.status === "IGNORED") ignored++;
      }
    }
    await options.database.auditLog.create({ data: { workspaceId: context.workspaceId, actorId: context.actorId, action: "acquisition.meta_native.synchronized", entityType: "IntegrationConnection", entityId: connection.id, changes: { forms: forms.length, processed, replayed, ignored, importToday, start: floor.toISOString(), end: end.toISOString() } } });
    return { forms: forms.length, processed, replayed, ignored, start: floor.toISOString(), end: end.toISOString() };
  }
  async function recoverNext(workerId: string) {
    const now = options.now();
    const item = await options.database.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT i.id FROM webhook_inbox i JOIN integration_connections c ON c.id=i."connectionId" AND c."workspaceId"=i."workspaceId"
        JOIN workspaces w ON w.id=i."workspaceId"
        JOIN integration_connection_config_versions v ON v."connectionId"=c.id AND v."workspaceId"=c."workspaceId" AND v.version=c."currentConfigVersion"
        WHERE w.slug='politizai' AND w.status='ACTIVE' AND w."deletedAt" IS NULL
          AND c."providerKey"='META_LEAD_ADS' AND c.enabled=true AND c.status IN ('ACTIVE_LOCAL','CONNECTED') AND v.config ? 'metaNative'
          AND i."signatureStatus"='VERIFIED' AND i.attempts<i."maxAttempts"
          AND ((i.status='DEAD_LETTER' AND i."errorCode"='INVALID_PAYLOAD' AND (i."nextRetryAt" IS NULL OR i."nextRetryAt"<=${now}))
            OR (i.status='RETRY_PENDING' AND i."errorCode"='META_NATIVE_RECOVERY_FAILED' AND i."nextRetryAt"<=${now})
            OR (i.status='PROCESSING' AND i."lockedBy" LIKE 'native-recovery:%' AND i."lockExpiresAt"<${now}))
        ORDER BY i."receivedAt" FOR UPDATE OF i SKIP LOCKED LIMIT 1
      `);
      if (!rows[0]) return null;
      return tx.webhookInbox.update({ where: { id: rows[0].id }, data: { status: "PROCESSING", lockedBy: `native-recovery:${workerId}`, lockedAt: now, lockExpiresAt: new Date(now.getTime() + 60000) }, include: { connection: { select: { key: true, secrets: { where: { alias: "webhook-hmac", present: true, disabledAt: null }, orderBy: { version: "desc" }, take: 1, select: { referenceKey: true } } } } } });
    });
    if (!item) return { status: "IDLE" };
    try {
      const payload = z.object({ pageId: metaIdSchema, formId: metaIdSchema, leadId: metaIdSchema, createdTime: z.iso.datetime() }).parse(item.payload);
      if (payload.leadId !== item.providerEventId || new Date(payload.createdTime).getTime() !== item.externalOccurredAt?.getTime()) throw new Error("Recovery identity mismatch");
      const reference = item.connection.secrets[0]?.referenceKey;
      const secret = reference ? await options.secrets.resolve(reference) : null;
      if (!secret) throw new Error("Missing recovery credential");
      const rawBody = canonicalJson({ object: "page", entry: [{ id: payload.pageId, changes: [{ field: "leadgen", value: { page_id: payload.pageId, form_id: payload.formId, leadgen_id: payload.leadId, created_time: Math.floor(new Date(payload.createdTime).getTime() / 1000) } }] }] });
      const result = await options.webhooks.receive({ workspaceSlug: "politizai", connectionKey: item.connection.key, rawBody, headers: { signature: `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}` } });
      await options.database.webhookInbox.updateMany({ where: { id: item.id, lockedBy: `native-recovery:${workerId}` }, data: { lockedAt: null, lockedBy: null, lockExpiresAt: null, nextRetryAt: null, errorClass: null, errorCode: null, errorMessage: null } });
      return { status: String(result.status) };
    } catch (error) {
      const databaseErrorCode = typeof error === "object" && error !== null && "code" in error
        && typeof error.code === "string" && /^P\d{4}$/.test(error.code)
        ? error.code
        : undefined;
      const failureReason = error instanceof Error && /unable to start a transaction/i.test(error.message)
        ? "TRANSACTION_START_TIMEOUT"
        : error instanceof Error && /transaction.*(?:closed|timeout|timed out)/i.test(error.message)
          ? "TRANSACTION_EXECUTION_TIMEOUT"
          : "UNCLASSIFIED";
      logger.error({
        event: "meta_native.recovery_failed",
        inboxId: item.id,
        connectionId: item.connectionId,
        errorName: error instanceof Error ? error.name : "UnknownError",
        databaseErrorCode,
        failureReason,
      }, "Falha controlada ao recuperar lead nativo da Meta.");
      const latest = await options.database.webhookInbox.findUniqueOrThrow({ where: { id: item.id }, select: { attempts: true } });
      const attempts = Math.max(item.attempts + 1, latest.attempts);
      await options.database.webhookInbox.updateMany({ where: { id: item.id, lockedBy: `native-recovery:${workerId}` }, data: { attempts, status: attempts >= item.maxAttempts ? "DEAD_LETTER" : "RETRY_PENDING", nextRetryAt: new Date(now.getTime() + 300000), lockedAt: null, lockedBy: null, lockExpiresAt: null, errorCode: "META_NATIVE_RECOVERY_FAILED", errorMessage: "Falha ao recuperar lead nativo; revisar entrada e conexão." } });
      return { status: attempts >= item.maxAttempts ? "DEAD_LETTER" : "RETRY_PENDING" };
    }
  }
  // Webhook delivery from Meta is not guaranteed; polling the Page forms closes the gap
  // through the same idempotent intake path, so leads already received are skipped.
  async function pollRecentLeads() {
    const now = options.now();
    if (now.getUTCMinutes() % POLL_INTERVAL_MINUTES !== 0) return { status: "IDLE" };
    const connections = await options.database.integrationConnection.findMany({
      where: { providerKey: "META_LEAD_ADS", enabled: true, status: { in: ["ACTIVE_LOCAL", "CONNECTED"] }, workspace: { status: "ACTIVE", deletedAt: null } },
      include: { workspace: { select: { slug: true } }, configVersions: { orderBy: { version: "desc" }, take: 1 }, secrets: { where: { present: true, disabledAt: null }, orderBy: { version: "desc" } } },
    });
    let imported = 0;
    for (const connection of connections) {
      const native = metaNativeConfigurationSchema.safeParse((connection.configVersions[0]?.config as Record<string, unknown> | undefined)?.metaNative);
      if (!native.success) continue;
      await assertMetaNativeTarget(options.secrets, connection.workspaceId, native.data);
      const tokenRef = connection.secrets.find((item) => item.alias === "lead-enrichment-token");
      const signingRef = connection.secrets.find((item) => item.alias === "webhook-hmac");
      const token = tokenRef ? await options.secrets.resolve(tokenRef.referenceKey) : null;
      const signingSecret = signingRef ? await options.secrets.resolve(signingRef.referenceKey) : null;
      if (!token || !signingSecret) fail("META_NATIVE_CREDENTIAL_UNAVAILABLE", "Credencial nativa indisponível.", 503);
      const floor = new Date(Math.max(now.getTime() - POLL_LOOKBACK_MS, new Date(native.data.importFrom).getTime()));
      const forms = await graphList(`${native.data.pageId}/leadgen_forms`, token, { fields: "id,status,page_id" }, signingSecret);
      const candidates: { id: string; formId: string; at: Date }[] = [];
      for (const form of forms) {
        if (String(form.page_id) !== native.data.pageId || String(form.status) !== "ACTIVE") continue;
        const formId = metaIdSchema.parse(String(form.id));
        let leads: Record<string, unknown>[];
        try {
          leads = await graphList(`${formId}/leads`, token, { fields: "id,created_time,form_id", filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: Math.floor(floor.getTime() / 1000) - 1 }]) }, signingSecret);
        } catch (error) {
          // One unreadable form must not block intake from the others.
          logger.warn({ event: "meta_native.poll_form_failed", connectionId: connection.id, formId, errorName: error instanceof Error ? error.name : "UnknownError" }, "Formulário nativo Meta ignorado nesta consulta periódica.");
          continue;
        }
        for (const lead of leads) {
          const at = new Date(String(lead.created_time));
          const id = metaIdSchema.safeParse(String(lead.id));
          if (!id.success || String(lead.form_id) !== formId || !Number.isFinite(at.getTime()) || at < floor) continue;
          candidates.push({ id: id.data, formId, at });
        }
      }
      if (candidates.length === 0) continue;
      const known = new Set((await options.database.webhookInbox.findMany({
        where: { workspaceId: connection.workspaceId, connectionId: connection.id, providerEventId: { in: candidates.map((item) => item.id) } },
        select: { providerEventId: true },
      })).map((row) => row.providerEventId));
      const missing = candidates.filter((item) => !known.has(item.id)).sort((left, right) => left.at.getTime() - right.at.getTime()).slice(0, POLL_MAX_LEADS_PER_RUN - imported);
      for (const lead of missing) {
        const rawBody = canonicalJson({ object: "page", entry: [{ id: native.data.pageId, changes: [{ field: "leadgen", value: { page_id: native.data.pageId, form_id: lead.formId, leadgen_id: lead.id, created_time: Math.floor(lead.at.getTime() / 1000) } }] }] });
        await options.webhooks.receive({ workspaceSlug: connection.workspace.slug, connectionKey: connection.key, rawBody, headers: { signature: `sha256=${createHmac("sha256", signingSecret).update(rawBody).digest("hex")}` } });
        imported++;
      }
      if (missing.length > 0) logger.info({ event: "meta_native.poll_imported", connectionId: connection.id, imported: missing.length, pending: candidates.length - known.size - missing.length }, "Leads nativos Meta recuperados por consulta periódica.");
      if (imported >= POLL_MAX_LEADS_PER_RUN) break;
    }
    return { status: imported > 0 ? "POLL_IMPORTED" : "IDLE" };
  }
  return Object.freeze({ list, sync, recoverNext, pollRecentLeads });
}
let singleton: ReturnType<typeof createMetaNativeService> | undefined;
export function getMetaNativeService() { singleton ??= createMetaNativeService({ database: getDatabaseClient(), secrets: environmentSecretResolver, fetcher: fetch, now: () => new Date(), webhooks: getAcquisitionWebhookService() }); return singleton; }
