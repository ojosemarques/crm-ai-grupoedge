import { createHash, randomBytes } from "node:crypto";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys, type PermissionKey } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";
import { addLocalDays, parseWorkspaceLocalDateTime, workspaceDateAt } from "@/shared/core/time/workspace-time";

import { commandSchema, formSubmissionSchema, screenQuerySchema, type RelationshipCommand } from "../domain/relationship-contracts";
import {
  closedItemStatuses,
  defaultFormQuestions,
  defaultTemplateItems,
  demandDueAt,
  dueAtLocal,
  formatLocalDateTime,
  isActivePhase,
  journeyPhases,
  nextOccurrence,
  nextPhaseWhenComplete,
  occurrenceSourceKey,
  openItemStatuses,
  phaseIndex,
  phaseLabels,
  projectRelationship,
  recurrenceActive,
  renderMessage,
  suggestHealth,
  templateDueAt,
  templateSourceKey,
  weekStartOf,
  type Anchor,
  type FormQuestion,
  type JourneyPhase,
  type Recurrence,
  type RelationshipPhase,
} from "../domain/relationship-rules";
import { buildWeeklyReportText, suggestHighlight, sumMetrics, type ValueMetrics } from "../domain/weekly-report";
import { getAppUsageSource, type AppUsageSource } from "./app-usage-source";
import { getSlackNotifier, type SlackNotifier } from "./slack-notifier";

type Authorization = ReturnType<typeof getAuthorizationService>;
type Tx = Prisma.TransactionClient;
type Db = PrismaClient;
type Options = Readonly<{
  database: Db;
  authorization: Authorization;
  now: () => Date;
  usageSource?: AppUsageSource | null;
  slack?: SlackNotifier | null;
  publicBaseUrl?: string;
}>;

type RelationshipRow = Prisma.ClientRelationshipGetPayload<object>;
type TemplateRow = Prisma.RelationshipTemplateItemGetPayload<object>;

const FORM_TOKEN_DAYS = 30;
const REPORT_TOKEN_DAYS = 120;
const SWEEP_INTERVAL_MS = 10 * 60_000;

function fail(message: string, code = "RELATIONSHIP_INVALID", statusCode = 400): never {
  throw new ApplicationError(message, { code, statusCode, expose: true });
}
function notFound(): never { fail("Cliente ou atividade não encontrado.", "RELATIONSHIP_NOT_FOUND", 404); }
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(24).toString("base64url");
const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? Number(item) : item)) as Prisma.InputJsonValue;

function resource(workspaceId: string, row?: Pick<RelationshipRow, "id" | "ownerMemberId" | "sellerMemberId"> | null, memberId?: string) {
  return {
    workspaceId,
    resourceType: "ClientRelationship",
    ...(row ? { resourceId: row.id, ownerMemberId: row.ownerMemberId, memberId: row.sellerMemberId } : { ownerMemberId: memberId ?? null }),
  };
}

function localToInstant(value: string, timeZone: string): Date {
  return value.length === 10 ? dueAtLocal(value, timeZone) : parseWorkspaceLocalDateTime(value, timeZone);
}

async function lock(tx: Tx, key: string) {
  await tx.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`relationship:${key}`}))::text AS "locked"`);
}

export function createRelationshipService(options: Options) {
  const db = options.database;
  const usageSource = options.usageSource === undefined ? getAppUsageSource() : options.usageSource;
  const slack = options.slack === undefined ? getSlackNotifier() : options.slack;
  const baseUrl = (options.publicBaseUrl ?? process.env.APP_CANONICAL_URL ?? "https://crm.edgegrupo.com").replace(/\/$/, "");

  // -------------------------------------------------------------------------------------------------------
  // Base: configurações e template padrão (criados na primeira leitura, idempotente).
  // -------------------------------------------------------------------------------------------------------

  async function ensureSetup(client: Tx | Db, workspaceId: string) {
    const existing = await client.relationshipSettings.findUnique({ where: { workspaceId } });
    const settings = existing ?? await client.relationshipSettings.upsert({
      where: { workspaceId },
      create: { workspaceId, autoCreateSince: options.now(), formQuestions: json(defaultFormQuestions) },
      update: {},
    });
    if (!await client.relationshipTemplateItem.findFirst({ where: { workspaceId }, select: { id: true } })) {
      await client.relationshipTemplateItem.createMany({
        data: defaultTemplateItems.map((item, index) => ({
          workspaceId, key: item.key, phase: item.phase, kind: item.kind, title: item.title, description: item.description ?? null,
          anchor: item.anchor, offsetDays: item.offsetDays, required: item.required, defaultAssignee: item.defaultAssignee,
          recurrence: item.recurrence, messageTemplate: item.messageTemplate ?? null, position: index * 10,
        })),
        skipDuplicates: true,
      });
    }
    return settings;
  }

  async function workspaceTimeZone(client: Tx | Db, workspaceId: string) {
    return (await client.workspace.findUnique({ where: { id: workspaceId }, select: { timeZone: true } }))?.timeZone ?? "America/Sao_Paulo";
  }

  async function systemActorId(client: Tx | Db, workspaceId: string) {
    const actor = await client.actor.findFirst({ where: { workspaceId, type: "SYSTEM" }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (!actor) fail("Ator de sistema ausente.", "RELATIONSHIP_SYSTEM_ACTOR_MISSING", 503);
    return actor.id;
  }

  async function templates(client: Tx | Db, workspaceId: string) {
    return client.relationshipTemplateItem.findMany({ where: { workspaceId, archivedAt: null }, orderBy: [{ position: "asc" }, { key: "asc" }] });
  }

  function assigneeFor(template: Pick<TemplateRow, "defaultAssignee">, relationship: Pick<RelationshipRow, "ownerMemberId" | "sellerMemberId">) {
    return template.defaultAssignee === "SELLER" ? relationship.sellerMemberId ?? relationship.ownerMemberId : relationship.ownerMemberId;
  }

  function anchorsOf(relationship: Pick<RelationshipRow, "saleAt" | "integrationAt" | "renewalAt">) {
    return { saleAt: relationship.saleAt, integrationAt: relationship.integrationAt, renewalAt: relationship.renewalAt };
  }

  async function materializeTemplate(tx: Tx, relationship: RelationshipRow, actorId: string, timeZone: string, list?: readonly TemplateRow[]) {
    const items = (list ?? await templates(tx, relationship.workspaceId)).filter((item) => item.recurrence === "NONE");
    if (!items.length) return 0;
    const result = await tx.relationshipItem.createMany({
      data: items.map((item) => ({
        workspaceId: relationship.workspaceId, relationshipId: relationship.id, phase: item.phase, kind: item.kind, title: item.title,
        description: item.description, assigneeMemberId: assigneeFor(item, relationship),
        dueAt: templateDueAt({ anchor: item.anchor as Anchor, offsetDays: item.offsetDays }, anchorsOf(relationship), timeZone),
        required: item.required, templateItemKey: item.key, sourceKey: templateSourceKey(item.key), recurrence: "NONE",
        messageTemplate: item.messageTemplate, position: item.position, createdByActorId: actorId, updatedByActorId: actorId,
      })),
      skipDuplicates: true,
    });
    return result.count;
  }

  /** Cria a próxima ocorrência dos itens recorrentes ativos (uma por template; não empilha atrasados). */
  async function syncRecurring(tx: Tx, relationship: RelationshipRow, list: readonly TemplateRow[], actorId: string, timeZone: string, now: Date) {
    let created = 0;
    const today = workspaceDateAt(now, timeZone);
    for (const template of list) {
      if (template.recurrence === "NONE" || !recurrenceActive(template.phase as JourneyPhase, relationship.phase as RelationshipPhase)) continue;
      const anchor = template.anchor === "SALE" ? relationship.saleAt : template.anchor === "INTEGRATION" ? relationship.integrationAt : relationship.renewalAt;
      if (!anchor) continue;
      const start = addLocalDays(workspaceDateAt(anchor, timeZone), template.offsetDays);
      const occurrence = nextOccurrence(template.recurrence as Recurrence, start, today);
      if (!occurrence) continue;
      const open = await tx.relationshipItem.findFirst({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, templateItemKey: template.key, status: { in: [...openItemStatuses] }, deletedAt: null }, select: { id: true } });
      if (open) continue;
      const result = await tx.relationshipItem.createMany({
        data: [{
          workspaceId: relationship.workspaceId, relationshipId: relationship.id, phase: template.phase, kind: template.kind, title: template.title,
          description: template.description, assigneeMemberId: assigneeFor(template, relationship), dueAt: dueAtLocal(occurrence, timeZone),
          required: false, templateItemKey: template.key, sourceKey: occurrenceSourceKey(template.key, occurrence), recurrence: template.recurrence,
          messageTemplate: template.messageTemplate, position: template.position, createdByActorId: actorId, updatedByActorId: actorId,
        }],
        skipDuplicates: true,
      });
      created += result.count;
    }
    return created;
  }

  /** Recalcula prazos dos itens abertos ancorados em D0 ou R depois que a data muda. */
  async function recomputeAnchored(tx: Tx, relationship: RelationshipRow, anchor: Anchor, actorId: string, timeZone: string) {
    const list = (await templates(tx, relationship.workspaceId)).filter((item) => item.anchor === anchor && item.recurrence === "NONE");
    const byKey = new Map(list.map((item) => [item.key, item]));
    const open = await tx.relationshipItem.findMany({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, recurrence: "NONE", status: { in: [...openItemStatuses] }, deletedAt: null, templateItemKey: { in: [...byKey.keys()] } } });
    for (const item of open) {
      const template = byKey.get(item.templateItemKey!);
      if (!template) continue;
      const dueAt = templateDueAt({ anchor, offsetDays: template.offsetDays }, anchorsOf(relationship), timeZone);
      if ((dueAt?.getTime() ?? null) !== (item.dueAt?.getTime() ?? null)) await tx.relationshipItem.update({ where: { id: item.id }, data: { dueAt, updatedByActorId: actorId } });
    }
  }

  async function addSystemUpdate(tx: Tx, relationship: Pick<RelationshipRow, "id" | "workspaceId">, actorId: string, body: string, metadata?: Prisma.InputJsonValue, itemId?: string | null) {
    await tx.relationshipUpdate.create({ data: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, kind: "SYSTEM", body, actorId, itemId: itemId ?? null, ...(metadata ? { metadata } : {}) } });
  }

  /** Avança fases concluídas, entra em Renovação na data e atualiza a projeção da linha do quadro. */
  async function applyRules(tx: Tx, relationshipId: string, workspaceId: string, actorId: string, now: Date) {
    let relationship = await tx.clientRelationship.findUnique({ where: { workspaceId_id: { workspaceId, id: relationshipId } } });
    if (!relationship) notFound();
    const items = await tx.relationshipItem.findMany({ where: { workspaceId, relationshipId, deletedAt: null } });
    let phase = relationship.phase as RelationshipPhase;
    const data: Prisma.ClientRelationshipUpdateInput = {};
    for (let guard = 0; guard < 4; guard += 1) {
      const next = nextPhaseWhenComplete(phase, items);
      if (!next) break;
      await addSystemUpdate(tx, relationship, actorId, `Fase ${phaseLabels[phase]} concluída. Cliente entrou em ${phaseLabels[next]}.`, { from: phase, to: next, automatic: true });
      if (next === "ADOPTION" && !relationship.integratedAt) data.integratedAt = now;
      phase = next;
    }
    if ((phase === "ADOPTION" || phase === "ONGOING") && relationship.renewalAt && now.getTime() >= relationship.renewalAt.getTime() - 60 * 86_400_000) {
      await addSystemUpdate(tx, relationship, actorId, `Faltam 60 dias ou menos para a renovação. Cliente entrou em ${phaseLabels.RENEWAL}.`, { from: phase, to: "RENEWAL", automatic: true });
      phase = "RENEWAL";
    }
    if (phase !== relationship.phase) data.phase = phase;
    const projection = projectRelationship(phase, items, now);
    const changed = data.phase !== undefined || data.integratedAt !== undefined
      || projection.stepLabel !== relationship.stepLabel || projection.nextItemId !== relationship.nextItemId || projection.nextItemTitle !== relationship.nextItemTitle
      || (projection.nextItemDueAt?.getTime() ?? null) !== (relationship.nextItemDueAt?.getTime() ?? null)
      || projection.progressDone !== relationship.progressDone || projection.progressTotal !== relationship.progressTotal
      || projection.openClientPendingCount !== relationship.openClientPendingCount || projection.openDemandCount !== relationship.openDemandCount
      || projection.overdueCount !== relationship.overdueCount;
    if (changed) {
      relationship = await tx.clientRelationship.update({ where: { id: relationship.id }, data: { ...data, ...projection, updatedByActorId: actorId, revision: { increment: 1 } } });
    }
    return relationship;
  }

  // -------------------------------------------------------------------------------------------------------
  // Criação (manual, pela venda ganha ou pela importação dos clientes atuais)
  // -------------------------------------------------------------------------------------------------------

  async function createRelationshipTx(tx: Tx, input: Readonly<{
    workspaceId: string; accountId: string; actorId: string; ownerMemberId: string | null; phase?: JourneyPhase | undefined; integrationAt?: Date | null | undefined; reason: string; now: Date;
  }>) {
    await lock(tx, `${input.workspaceId}:account:${input.accountId}`);
    const existing = await tx.clientRelationship.findUnique({ where: { workspaceId_accountId: { workspaceId: input.workspaceId, accountId: input.accountId } } });
    if (existing) return { relationship: existing, created: false };
    const account = await tx.account.findFirst({ where: { workspaceId: input.workspaceId, id: input.accountId, deletedAt: null }, select: { id: true, name: true } });
    if (!account) fail("Cliente não encontrado em Clientes e empresas.", "RELATIONSHIP_ACCOUNT_NOT_FOUND", 404);
    const opportunity = await tx.opportunity.findFirst({ where: { workspaceId: input.workspaceId, accountId: input.accountId, status: "WON", deletedAt: null }, orderBy: [{ closedAt: "desc" }, { createdAt: "desc" }], select: { id: true, ownerMemberId: true, closedAt: true, mrrCents: true } });
    const contract = opportunity ? await tx.commercialContract.findFirst({ where: { workspaceId: input.workspaceId, opportunityId: opportunity.id }, select: { id: true, effectiveEndsAt: true, effectiveStartsAt: true } }) : null;
    const timeZone = await workspaceTimeZone(tx, input.workspaceId);
    const saleAt = opportunity?.closedAt ?? input.now;
    const renewalAt = contract?.effectiveEndsAt ?? new Date(Date.UTC(saleAt.getUTCFullYear() + 1, saleAt.getUTCMonth(), saleAt.getUTCDate(), 21));
    if (input.ownerMemberId && !await tx.workspaceMember.findFirst({ where: { workspaceId: input.workspaceId, id: input.ownerMemberId, status: "ACTIVE", deletedAt: null }, select: { id: true } })) fail("Responsável inválido.");
    const phase = input.phase ?? "WELCOME";
    const created = await tx.clientRelationship.create({ data: {
      workspaceId: input.workspaceId, accountId: input.accountId, opportunityId: opportunity?.id ?? null, contractId: contract?.id ?? null,
      ownerMemberId: input.ownerMemberId, sellerMemberId: opportunity?.ownerMemberId ?? null, phase, saleAt, renewalAt,
      integrationAt: input.integrationAt ?? null, integratedAt: phaseIndex(phase) >= phaseIndex("ADOPTION") ? input.integrationAt ?? saleAt : null,
      mrrCents: opportunity?.mrrCents ?? 0n, createdByActorId: input.actorId, updatedByActorId: input.actorId,
    } });
    await materializeTemplate(tx, created, input.actorId, timeZone);
    if (phase !== "WELCOME") {
      const earlier = journeyPhases.slice(0, phaseIndex(phase));
      await tx.relationshipItem.updateMany({ where: { workspaceId: input.workspaceId, relationshipId: created.id, phase: { in: [...earlier] }, status: { in: [...openItemStatuses] } }, data: { status: "SKIPPED", result: "Etapa anterior à entrada do cliente no Relacionamento.", completedAt: input.now, updatedByActorId: input.actorId } });
      // Cliente que já estava andando: o que venceu antes da entrada no quadro não vira atraso falso.
      await tx.relationshipItem.updateMany({ where: { workspaceId: input.workspaceId, relationshipId: created.id, phase, recurrence: "NONE", status: { in: [...openItemStatuses] }, dueAt: { lt: new Date(input.now.getTime() - 86_400_000) } }, data: { status: "SKIPPED", result: "Prazo anterior à entrada do cliente no Relacionamento.", completedAt: input.now, updatedByActorId: input.actorId } });
    }
    await syncRecurring(tx, created, await templates(tx, input.workspaceId), input.actorId, timeZone, input.now);
    await addSystemUpdate(tx, created, input.actorId, `${account.name} entrou no Relacionamento em ${phaseLabels[phase]}. ${input.reason}`, { phase, opportunityId: opportunity?.id ?? null });
    await tx.auditLog.create({ data: { workspaceId: input.workspaceId, actorId: input.actorId, action: "relationship.create", entityType: "ClientRelationship", entityId: created.id, changes: json({ accountId: input.accountId, phase, ownerMemberId: input.ownerMemberId }) } });
    const relationship = await applyRules(tx, created.id, input.workspaceId, input.actorId, input.now);
    return { relationship, created: true };
  }

  // -------------------------------------------------------------------------------------------------------
  // Leitura
  // -------------------------------------------------------------------------------------------------------

  async function access(context: AuthenticatedContext, key: PermissionKey) {
    return options.authorization.authorize(context, key, resource(context.workspaceId, null, context.memberId));
  }

  async function visibleRelationships(context: AuthenticatedContext, where: Prisma.ClientRelationshipWhereInput = {}) {
    const decision = await access(context, PermissionKeys.RELATIONSHIP_READ);
    if (!decision.allowed) fail("Sem acesso ao Relacionamento Clientes.", "ACCESS_DENIED", 403);
    const scopeWhere: Prisma.ClientRelationshipWhereInput = decision.scope === "WORKSPACE" ? {} : decision.scope === "OWN" ? { OR: [{ ownerMemberId: context.memberId }, { sellerMemberId: context.memberId }] } : {};
    const rows = await db.clientRelationship.findMany({ where: { workspaceId: context.workspaceId, ...scopeWhere, ...where }, orderBy: [{ nextItemDueAt: { sort: "asc", nulls: "last" } }, { saleAt: "asc" }] });
    if (decision.scope !== "TEAM") return rows;
    const visible = [];
    for (const row of rows) if ((await options.authorization.authorize(context, PermissionKeys.RELATIONSHIP_READ, resource(context.workspaceId, row))).allowed) visible.push(row);
    return visible;
  }

  async function loadForWrite(tx: Tx, context: AuthenticatedContext, relationshipId: string, permission: PermissionKey = PermissionKeys.RELATIONSHIP_MANAGE) {
    await lock(tx, `${context.workspaceId}:${relationshipId}`);
    const row = await tx.clientRelationship.findUnique({ where: { workspaceId_id: { workspaceId: context.workspaceId, id: relationshipId } } });
    if (!row) notFound();
    const decision = await options.authorization.authorize(context, permission, resource(context.workspaceId, row));
    if (!decision.allowed) {
      const canRead = (await options.authorization.authorize(context, PermissionKeys.RELATIONSHIP_READ, resource(context.workspaceId, row))).allowed;
      if (!canRead) notFound();
      fail("Seu perfil não pode alterar este cliente.", "ACCESS_DENIED", 403);
    }
    return row;
  }

  async function screen(context: AuthenticatedContext, raw: unknown = {}) {
    // URL vinda do navegador: parâmetro inválido é ignorado (não derruba a tela).
    const source = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const query = Object.fromEntries(Object.entries(source).filter(([key, value]) => screenQuerySchema.safeParse({ [key]: value }).success && value !== "")) as ReturnType<typeof screenQuerySchema.parse>;
    const now = options.now();
    const [readDecision, manage, templatesManage, financial] = await Promise.all([
      access(context, PermissionKeys.RELATIONSHIP_READ), access(context, PermissionKeys.RELATIONSHIP_MANAGE),
      access(context, PermissionKeys.RELATIONSHIP_TEMPLATES_MANAGE), access(context, PermissionKeys.RELATIONSHIP_FINANCIAL_READ),
    ]);
    if (!readDecision.allowed) fail("Sem acesso ao Relacionamento Clientes.", "ACCESS_DENIED", 403);
    const settings = await ensureSetup(db, context.workspaceId);
    const timeZone = await workspaceTimeZone(db, context.workspaceId);
    const rows = await visibleRelationships(context);
    const ids = rows.map((row) => row.id);
    const accountIds = rows.map((row) => row.accountId);
    const today = workspaceDateAt(now, timeZone);
    const weekStart = weekStartOf(today);
    const [accounts, items, members, templateRows, reports, usage, wonWithout] = await Promise.all([
      db.account.findMany({ where: { workspaceId: context.workspaceId, id: { in: accountIds } }, select: { id: true, name: true } }),
      db.relationshipItem.findMany({ where: { workspaceId: context.workspaceId, relationshipId: { in: ids }, deletedAt: null }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
      db.workspaceMember.findMany({ where: { workspaceId: context.workspaceId, status: "ACTIVE", deletedAt: null }, select: { id: true, user: { select: { displayName: true } } }, orderBy: { user: { displayName: "asc" } } }),
      db.relationshipTemplateItem.findMany({ where: { workspaceId: context.workspaceId, archivedAt: null }, orderBy: [{ position: "asc" }, { key: "asc" }] }),
      db.relationshipReport.findMany({ where: { workspaceId: context.workspaceId, relationshipId: { in: ids }, weekStart: { gte: new Date(`${addLocalDays(weekStart, -56)}T00:00:00Z`) } }, orderBy: { weekStart: "desc" } }),
      db.relationshipUsageSnapshot.findMany({ where: { workspaceId: context.workspaceId, relationshipId: { in: ids }, day: { gte: new Date(`${addLocalDays(today, -60)}T00:00:00Z`) } }, orderBy: { day: "desc" } }),
      manage.allowed && readDecision.scope === "WORKSPACE" ? db.opportunity.findMany({ where: { workspaceId: context.workspaceId, status: "WON", deletedAt: null, accountId: { not: null }, account: { clientRelationship: null } }, select: { id: true, accountId: true, closedAt: true, name: true, account: { select: { name: true } } }, orderBy: { closedAt: "asc" } }) : Promise.resolve([]),
    ]);
    const accountName = new Map(accounts.map((account) => [account.id, account.name]));
    const memberName = new Map(members.map((member) => [member.id, member.user.displayName]));
    let detail = null;
    if (query.cliente && ids.includes(query.cliente)) {
      const [updates, reportList] = await Promise.all([
        db.relationshipUpdate.findMany({ where: { workspaceId: context.workspaceId, relationshipId: query.cliente }, orderBy: { createdAt: "desc" }, take: 200 }),
        db.relationshipReport.findMany({ where: { workspaceId: context.workspaceId, relationshipId: query.cliente }, orderBy: { weekStart: "desc" }, take: 30 }),
      ]);
      const actorIds = [...new Set(updates.map((update) => update.actorId))];
      const actors = await db.actor.findMany({ where: { workspaceId: context.workspaceId, id: { in: actorIds } }, select: { id: true, type: true, displayName: true } });
      const actorName = new Map(actors.map((actor) => [actor.id, actor.type === "SYSTEM" ? "Sistema" : actor.displayName || "Equipe"]));
      detail = {
        relationshipId: query.cliente,
        updates: updates.map((update) => ({ id: update.id, kind: update.kind, body: update.body, itemId: update.itemId, author: actorName.get(update.actorId) ?? "Equipe", createdAt: update.createdAt.toISOString(), metadata: update.metadata })),
        reports: reportList.map(serializeReport),
      };
    }
    const latestUsage = new Map<string, (typeof usage)[number]>();
    for (const row of usage) if (!latestUsage.has(row.relationshipId)) latestUsage.set(row.relationshipId, row);
    const latestReport = new Map<string, (typeof reports)[number]>();
    for (const row of reports) if (!latestReport.has(row.relationshipId)) latestReport.set(row.relationshipId, row);
    return {
      now: now.toISOString(),
      today,
      weekStart,
      timeZone,
      me: { memberId: context.memberId, name: context.displayName },
      permissions: { manage: manage.allowed, templates: templatesManage.allowed, financial: financial.allowed, scope: readDecision.scope },
      settings: {
        defaultOwnerMemberId: settings.defaultOwnerMemberId, automationsEnabled: settings.automationsEnabled, weeklyReportEnabled: settings.weeklyReportEnabled,
        formTitle: settings.formTitle, formIntro: settings.formIntro, formQuestions: settings.formQuestions as unknown as FormQuestion[],
        minutesSavedPerAiAction: settings.minutesSavedPerAiAction, slackChannel: settings.slackChannel, slackConfigured: Boolean(slack?.configured),
        usageConfigured: Boolean(usageSource?.configured), autoCreateSince: settings.autoCreateSince.toISOString(),
      },
      members: members.map((member) => ({ id: member.id, name: member.user.displayName })),
      clients: rows.map((row) => {
        const lastUsage = latestUsage.get(row.id);
        const report = latestReport.get(row.id);
        return {
          id: row.id, accountId: row.accountId, name: accountName.get(row.accountId) ?? "Cliente", phase: row.phase, stepLabel: row.stepLabel,
          ownerMemberId: row.ownerMemberId, ownerName: row.ownerMemberId ? memberName.get(row.ownerMemberId) ?? null : null,
          sellerMemberId: row.sellerMemberId, sellerName: row.sellerMemberId ? memberName.get(row.sellerMemberId) ?? null : null,
          saleAt: row.saleAt.toISOString(), integrationAt: row.integrationAt?.toISOString() ?? null, integratedAt: row.integratedAt?.toISOString() ?? null,
          renewalAt: row.renewalAt?.toISOString() ?? null, endedAt: row.endedAt?.toISOString() ?? null, endReason: row.endReason,
          health: row.health, healthNote: row.healthNote, healthReviewedAt: row.healthReviewedAt?.toISOString() ?? null,
          suggestedHealth: row.suggestedHealth, suggestedHealthReasons: (row.suggestedHealthReasons as string[] | null) ?? [],
          appAccountRef: row.appAccountRef, whatsappGroupName: row.whatsappGroupName, plan30: row.plan30, plan60: row.plan60, plan90: row.plan90,
          mrrCents: financial.allowed ? Number(row.mrrCents) : null,
          nextItemId: row.nextItemId, nextItemTitle: row.nextItemTitle, nextItemDueAt: row.nextItemDueAt?.toISOString() ?? null,
          progressDone: row.progressDone, progressTotal: row.progressTotal, openClientPendingCount: row.openClientPendingCount,
          openDemandCount: row.openDemandCount, overdueCount: row.overdueCount, formSubmittedAt: row.formSubmittedAt?.toISOString() ?? null,
          formLinkActive: Boolean(row.formTokenHash && row.formTokenExpiresAt && row.formTokenExpiresAt > now),
          lastReportSentAt: row.lastReportSentAt?.toISOString() ?? null,
          latestReport: report ? { id: report.id, weekStart: report.weekStart.toISOString().slice(0, 10), status: report.status, viewCount: report.viewCount } : null,
          usage: lastUsage ? { day: lastUsage.day.toISOString().slice(0, 10), lastAccessAt: lastUsage.lastAccessAt?.toISOString() ?? null, activePeople7: lastUsage.activePeople7, activePeople30: lastUsage.activePeople30, activeDays7: lastUsage.activeDays7, totalPeople: lastUsage.totalPeople, modules: lastUsage.modules, people: lastUsage.people } : null,
          usageHistory: usage.filter((entry) => entry.relationshipId === row.id).slice(0, 60).map((entry) => ({ day: entry.day.toISOString().slice(0, 10), activePeople7: entry.activePeople7, activeDays7: entry.activeDays7 })),
          revision: row.revision,
        };
      }),
      items: items.map((item) => ({
        id: item.id, relationshipId: item.relationshipId, phase: item.phase, kind: item.kind, title: item.title, description: item.description,
        assigneeMemberId: item.assigneeMemberId, assigneeName: item.assigneeMemberId ? memberName.get(item.assigneeMemberId) ?? null : null,
        dueAt: item.dueAt?.toISOString() ?? null, status: item.status, required: item.required, templateItemKey: item.templateItemKey, recurrence: item.recurrence,
        messageTemplate: item.messageTemplate, result: item.result, completedAt: item.completedAt?.toISOString() ?? null,
        category: item.category, priority: item.priority, requestedBy: item.requestedBy, channel: item.channel, position: item.position, createdAt: item.createdAt.toISOString(),
      })),
      templates: templateRows.map((item) => ({ id: item.id, key: item.key, phase: item.phase, kind: item.kind, title: item.title, description: item.description, anchor: item.anchor, offsetDays: item.offsetDays, required: item.required, defaultAssignee: item.defaultAssignee, recurrence: item.recurrence, messageTemplate: item.messageTemplate, position: item.position })),
      reports: reports.filter((report) => report.weekStart.toISOString().slice(0, 10) >= addLocalDays(weekStart, -7)).map(serializeReport),
      pendingImports: wonWithout.map((row) => ({ opportunityId: row.id, accountId: row.accountId!, accountName: row.account?.name ?? row.name, closedAt: row.closedAt?.toISOString() ?? null })),
      detail,
      query,
    };
  }

  function serializeReport(report: Prisma.RelationshipReportGetPayload<object>) {
    return { id: report.id, relationshipId: report.relationshipId, weekStart: report.weekStart.toISOString().slice(0, 10), status: report.status, body: report.body, data: report.data, highlight: report.highlight, sentAt: report.sentAt?.toISOString() ?? null, publicLinkActive: Boolean(report.publicTokenHash), viewCount: report.viewCount, firstViewedAt: report.firstViewedAt?.toISOString() ?? null, lastViewedAt: report.lastViewedAt?.toISOString() ?? null };
  }

  // -------------------------------------------------------------------------------------------------------
  // Comandos
  // -------------------------------------------------------------------------------------------------------

  async function command(context: AuthenticatedContext, raw: unknown) {
    const input = commandSchema.parse(raw);
    const now = options.now();
    await ensureSetup(db, context.workspaceId);
    const timeZone = await workspaceTimeZone(db, context.workspaceId);
    return db.$transaction(async (tx) => run(tx, context, input, now, timeZone), { timeout: 30_000, maxWait: 10_000 });
  }

  async function audit(tx: Tx, context: AuthenticatedContext, action: string, entityId: string, changes: unknown) {
    await tx.auditLog.create({ data: { workspaceId: context.workspaceId, actorId: context.actorId, action: `relationship.${action}`, entityType: "ClientRelationship", entityId, changes: json(changes) } });
  }

  async function memberOrNull(tx: Tx, workspaceId: string, memberId: string | null | undefined) {
    if (!memberId) return null;
    const member = await tx.workspaceMember.findFirst({ where: { workspaceId, id: memberId, status: "ACTIVE", deletedAt: null }, select: { id: true } });
    if (!member) fail("Responsável inválido.");
    return member.id;
  }

  async function loadItem(tx: Tx, context: AuthenticatedContext, itemId: string) {
    const item = await tx.relationshipItem.findFirst({ where: { workspaceId: context.workspaceId, id: itemId, deletedAt: null } });
    if (!item) notFound();
    const relationship = await loadForWrite(tx, context, item.relationshipId);
    return { item: (await tx.relationshipItem.findUniqueOrThrow({ where: { id: item.id } })), relationship };
  }

  async function run(tx: Tx, context: AuthenticatedContext, input: RelationshipCommand, now: Date, timeZone: string): Promise<Record<string, unknown>> {
    const actorId = context.actorId;
    const done = async (relationshipId: string, extra: Record<string, unknown> = {}) => {
      const relationship = await applyRules(tx, relationshipId, context.workspaceId, actorId, now);
      return { ok: true, relationshipId, phase: relationship.phase, revision: relationship.revision, ...extra };
    };
    switch (input.action) {
      case "CREATE_RELATIONSHIP": {
        if (!(await access(context, PermissionKeys.RELATIONSHIP_MANAGE)).allowed) fail("Seu perfil não pode adicionar clientes.", "ACCESS_DENIED", 403);
        const settings = await ensureSetup(tx, context.workspaceId);
        const owner = await memberOrNull(tx, context.workspaceId, input.ownerMemberId ?? settings.defaultOwnerMemberId ?? context.memberId);
        const { relationship, created } = await createRelationshipTx(tx, { workspaceId: context.workspaceId, accountId: input.accountId, actorId, ownerMemberId: owner, phase: input.phase, reason: "Adicionado manualmente.", now });
        return { ok: true, relationshipId: relationship.id, created };
      }
      case "IMPORT_CLIENTS": {
        if (!(await access(context, PermissionKeys.RELATIONSHIP_TEMPLATES_MANAGE)).allowed) fail("Seu perfil não pode importar clientes.", "ACCESS_DENIED", 403);
        const results = [];
        for (const entry of input.entries) {
          const owner = await memberOrNull(tx, context.workspaceId, entry.ownerMemberId ?? null);
          const { relationship, created } = await createRelationshipTx(tx, { workspaceId: context.workspaceId, accountId: entry.accountId, actorId, ownerMemberId: owner, phase: entry.phase, integrationAt: entry.integrationAt ? localToInstant(entry.integrationAt, timeZone) : null, reason: "Importado da carteira de clientes já vendidos.", now });
          results.push({ accountId: entry.accountId, relationshipId: relationship.id, created });
        }
        return { ok: true, results };
      }
      case "UPDATE_RELATIONSHIP": {
        const row = await loadForWrite(tx, context, input.relationshipId);
        const data: Prisma.ClientRelationshipUpdateInput = { updatedByActorId: actorId };
        const changes: Record<string, unknown> = {};
        if (input.ownerMemberId !== undefined) {
          data.ownerMemberId = await memberOrNull(tx, context.workspaceId, input.ownerMemberId);
          changes.ownerMemberId = data.ownerMemberId;
          await tx.relationshipItem.updateMany({ where: { workspaceId: context.workspaceId, relationshipId: row.id, assigneeMemberId: row.ownerMemberId, status: { in: [...openItemStatuses] }, deletedAt: null }, data: { assigneeMemberId: data.ownerMemberId as string | null, updatedByActorId: actorId } });
        }
        for (const field of ["whatsappGroupName", "appAccountRef", "plan30", "plan60", "plan90"] as const) {
          if (input[field] !== undefined) { (data as Record<string, unknown>)[field] = input[field]; changes[field] = input[field]; }
        }
        let renewalChanged = false;
        if (input.renewalAt !== undefined) { data.renewalAt = input.renewalAt ? localToInstant(input.renewalAt, timeZone) : null; changes.renewalAt = data.renewalAt; renewalChanged = true; }
        const updated = await tx.clientRelationship.update({ where: { id: row.id }, data });
        if (renewalChanged) await recomputeAnchored(tx, updated, "RENEWAL", actorId, timeZone);
        if (input.appAccountRef !== undefined && input.appAccountRef !== row.appAccountRef) await addSystemUpdate(tx, row, actorId, input.appAccountRef ? `Conta do app vinculada: ${input.appAccountRef}.` : "Vínculo com a conta do app removido.");
        if (input.ownerMemberId !== undefined && data.ownerMemberId !== row.ownerMemberId) await addSystemUpdate(tx, row, actorId, "Dono da conta alterado.", { from: row.ownerMemberId, to: data.ownerMemberId as string | null });
        await audit(tx, context, "update", row.id, changes);
        return done(row.id);
      }
      case "SET_INTEGRATION": {
        const row = await loadForWrite(tx, context, input.relationshipId);
        const integrationAt = input.integrationAt ? localToInstant(input.integrationAt, timeZone) : null;
        const updated = await tx.clientRelationship.update({ where: { id: row.id }, data: { integrationAt, updatedByActorId: actorId } });
        await recomputeAnchored(tx, updated, "INTEGRATION", actorId, timeZone);
        if (integrationAt) {
          await tx.relationshipItem.updateMany({ where: { workspaceId: context.workspaceId, relationshipId: row.id, templateItemKey: "welcome-schedule", status: { in: [...openItemStatuses] }, deletedAt: null }, data: { status: "DONE", completedAt: now, completedByMemberId: context.memberId, result: `Integração marcada para ${formatLocalDateTime(integrationAt, timeZone)}.`, updatedByActorId: actorId } });
        }
        await syncRecurring(tx, updated, await templates(tx, context.workspaceId), actorId, timeZone, now);
        await addSystemUpdate(tx, row, actorId, integrationAt ? `${row.integrationAt ? "Integração remarcada" : "Integração marcada"} para ${formatLocalDateTime(integrationAt, timeZone)}. Prazos recalculados a partir do D0.` : "Data da integração removida.");
        await audit(tx, context, "set_integration", row.id, { integrationAt });
        return done(row.id);
      }
      case "MARK_INTEGRATED": {
        const row = await loadForWrite(tx, context, input.relationshipId);
        const integrationAt = row.integrationAt ?? now;
        await tx.clientRelationship.update({ where: { id: row.id }, data: { integrationAt, integratedAt: now, phase: phaseIndex(row.phase as RelationshipPhase) < phaseIndex("ADOPTION") && isActivePhase(row.phase as RelationshipPhase) ? "ADOPTION" : row.phase, updatedByActorId: actorId } });
        await tx.relationshipItem.updateMany({ where: { workspaceId: context.workspaceId, relationshipId: row.id, phase: { in: ["WELCOME", "INTEGRATION"] }, status: { in: [...openItemStatuses] }, deletedAt: null, kind: { not: "DEMAND" } }, data: { status: "DONE", completedAt: now, completedByMemberId: context.memberId, result: "Concluído ao marcar a integração como feita.", updatedByActorId: actorId } });
        const updated = await tx.clientRelationship.findUniqueOrThrow({ where: { id: row.id } });
        await recomputeAnchored(tx, updated, "INTEGRATION", actorId, timeZone);
        await syncRecurring(tx, updated, await templates(tx, context.workspaceId), actorId, timeZone, now);
        await addSystemUpdate(tx, row, actorId, "Integração concluída. Cliente entrou em Adoção.");
        await audit(tx, context, "mark_integrated", row.id, { integratedAt: now });
        return done(row.id);
      }
      case "CHANGE_PHASE": {
        const row = await loadForWrite(tx, context, input.relationshipId);
        if (input.phase === "ENDED" && !input.endReason) fail("Informe o motivo do encerramento.");
        const data: Prisma.ClientRelationshipUpdateInput = { phase: input.phase, updatedByActorId: actorId };
        if (input.phase === "ENDED") { data.endedAt = now; data.endReason = input.endReason!; }
        if (input.phase === "PAUSED") data.pausedAt = now;
        if (input.phase !== "ENDED" && input.phase !== "PAUSED") { data.pausedAt = null; data.endedAt = null; data.endReason = null; }
        if (input.renewedUntil) data.renewalAt = localToInstant(input.renewedUntil, timeZone);
        if (input.phase === "ENDED" || input.phase === "PAUSED") {
          await tx.relationshipItem.updateMany({ where: { workspaceId: context.workspaceId, relationshipId: row.id, recurrence: { not: "NONE" }, status: { in: [...openItemStatuses] }, deletedAt: null }, data: { status: "CANCELLED", completedAt: now, result: input.phase === "ENDED" ? "Cliente encerrado." : "Cliente pausado.", updatedByActorId: actorId } });
        }
        const updated = await tx.clientRelationship.update({ where: { id: row.id }, data });
        if (input.renewedUntil) {
          // Renovado: novo ciclo de renovação com os itens da fase recriados para a nova data.
          const renewalKeys = (await templates(tx, context.workspaceId)).filter((item) => item.phase === "RENEWAL" && item.recurrence === "NONE");
          await tx.relationshipItem.updateMany({ where: { workspaceId: context.workspaceId, relationshipId: row.id, phase: "RENEWAL", status: { in: [...openItemStatuses] }, deletedAt: null }, data: { status: "DONE", completedAt: now, completedByMemberId: context.memberId, result: "Renovação concluída.", updatedByActorId: actorId } });
          const cycle = workspaceDateAt(updated.renewalAt!, timeZone);
          await tx.relationshipItem.createMany({ data: renewalKeys.map((item) => ({ workspaceId: context.workspaceId, relationshipId: row.id, phase: item.phase, kind: item.kind, title: item.title, description: item.description, assigneeMemberId: assigneeFor(item, updated), dueAt: templateDueAt({ anchor: "RENEWAL", offsetDays: item.offsetDays }, anchorsOf(updated), timeZone), required: item.required, templateItemKey: item.key, sourceKey: `${templateSourceKey(item.key)}:${cycle}`, recurrence: "NONE", messageTemplate: item.messageTemplate, position: item.position, createdByActorId: actorId, updatedByActorId: actorId })), skipDuplicates: true });
        }
        await syncRecurring(tx, updated, await templates(tx, context.workspaceId), actorId, timeZone, now);
        await addSystemUpdate(tx, row, actorId, `Fase alterada de ${phaseLabels[row.phase as RelationshipPhase]} para ${phaseLabels[input.phase]}. Motivo: ${input.reason}`, { from: row.phase, to: input.phase, endReason: input.endReason ?? null, manual: true });
        await audit(tx, context, "change_phase", row.id, { from: row.phase, to: input.phase, reason: input.reason, endReason: input.endReason ?? null });
        return done(row.id);
      }
      case "SET_HEALTH": {
        const row = await loadForWrite(tx, context, input.relationshipId);
        await tx.clientRelationship.update({ where: { id: row.id }, data: { health: input.health, healthNote: input.note, healthReviewedAt: now, healthReviewedByMemberId: context.memberId, updatedByActorId: actorId } });
        await addSystemUpdate(tx, row, actorId, `Saúde avaliada: ${({ HEALTHY: "Saudável", ATTENTION: "Atenção", RISK: "Risco", UNKNOWN: "Sem avaliação" })[input.health]}${input.note ? ` (${input.note})` : ""}.`, { from: row.health, to: input.health });
        await audit(tx, context, "set_health", row.id, { from: row.health, to: input.health });
        return done(row.id);
      }
      case "ADD_ITEM": {
        const row = await loadForWrite(tx, context, input.relationshipId);
        const assignee = input.assigneeMemberId === undefined ? row.ownerMemberId : await memberOrNull(tx, context.workspaceId, input.assigneeMemberId);
        const isDemand = input.kind === "DEMAND";
        const priority = isDemand ? input.priority ?? "NORMAL" : input.priority ?? null;
        const dueAt = input.dueAt ? localToInstant(input.dueAt, timeZone) : input.dueAt === null ? null : isDemand ? demandDueAt(priority!, now, timeZone) : null;
        const phase = input.phase ?? (isActivePhase(row.phase as RelationshipPhase) ? row.phase as JourneyPhase : "ONGOING");
        const last = await tx.relationshipItem.findFirst({ where: { workspaceId: context.workspaceId, relationshipId: row.id, phase }, orderBy: { position: "desc" }, select: { position: true } });
        const item = await tx.relationshipItem.create({ data: {
          workspaceId: context.workspaceId, relationshipId: row.id, phase, kind: input.kind, title: input.title, description: input.description,
          assigneeMemberId: assignee, dueAt, required: input.required ?? false, status: "OPEN", recurrence: "NONE", messageTemplate: input.messageTemplate,
          category: isDemand ? input.category ?? "OTHER" : null, priority, requestedBy: input.requestedBy, channel: isDemand ? input.channel ?? "WHATSAPP" : null,
          position: (last?.position ?? 0) + 1, createdByActorId: actorId, updatedByActorId: actorId,
        } });
        if (isDemand) await addSystemUpdate(tx, row, actorId, `Nova demanda: ${input.title}${input.requestedBy ? ` (pedido de ${input.requestedBy})` : ""}.`, { priority, category: item.category }, item.id);
        await audit(tx, context, "add_item", row.id, { itemId: item.id, kind: input.kind, title: input.title });
        return done(row.id, { itemId: item.id });
      }
      case "UPDATE_ITEM": {
        const { item, relationship } = await loadItem(tx, context, input.itemId);
        const data: Prisma.RelationshipItemUpdateInput = { updatedByActorId: actorId };
        if (input.title !== undefined) data.title = input.title;
        if (input.description !== undefined) data.description = input.description;
        if (input.assigneeMemberId !== undefined) data.assigneeMemberId = await memberOrNull(tx, context.workspaceId, input.assigneeMemberId);
        if (input.dueAt !== undefined) data.dueAt = input.dueAt ? localToInstant(input.dueAt, timeZone) : null;
        if (input.priority !== undefined) data.priority = input.priority;
        if (input.category !== undefined) data.category = input.category;
        if (input.requestedBy !== undefined) data.requestedBy = input.requestedBy;
        if (input.channel !== undefined) data.channel = input.channel;
        if (input.messageTemplate !== undefined) data.messageTemplate = input.messageTemplate;
        if (input.status !== undefined) {
          data.status = input.status;
          if ((closedItemStatuses as readonly string[]).includes(input.status)) { data.completedAt = item.completedAt ?? now; data.completedByMemberId = context.memberId; }
          else { data.completedAt = null; data.completedByMemberId = null; }
        }
        await tx.relationshipItem.update({ where: { id: item.id }, data });
        if (input.status && input.status !== item.status && ((closedItemStatuses as readonly string[]).includes(input.status) || (closedItemStatuses as readonly string[]).includes(item.status))) {
          await addSystemUpdate(tx, relationship, actorId, `${item.title}: ${({ OPEN: "reaberto", IN_PROGRESS: "em andamento", WAITING_CLIENT: "esperando cliente", DONE: "feito", SKIPPED: "pulado", CANCELLED: "cancelado" })[input.status]}.`, { status: input.status }, item.id);
        }
        await audit(tx, context, "update_item", relationship.id, { itemId: item.id, fields: Object.keys(data) });
        return done(relationship.id, { itemId: item.id });
      }
      case "COMPLETE_ITEM": {
        const { item, relationship } = await loadItem(tx, context, input.itemId);
        if (item.status === "DONE") return done(relationship.id, { itemId: item.id });
        await tx.relationshipItem.update({ where: { id: item.id }, data: { status: "DONE", completedAt: now, completedByMemberId: context.memberId, result: input.result ?? item.result, updatedByActorId: actorId } });
        await addSystemUpdate(tx, relationship, actorId, `${item.kind === "DEMAND" ? "Demanda resolvida" : "Concluído"}: ${item.title}${input.result ? `. ${input.result}` : "."}`, { kind: item.kind }, item.id);
        if (item.templateItemKey === "welcome-form-answer") await tx.clientRelationship.update({ where: { id: relationship.id }, data: { formSubmittedAt: relationship.formSubmittedAt ?? now } });
        if (item.recurrence !== "NONE") await syncRecurring(tx, relationship, await templates(tx, context.workspaceId), actorId, timeZone, now);
        await audit(tx, context, "complete_item", relationship.id, { itemId: item.id });
        return done(relationship.id, { itemId: item.id });
      }
      case "REOPEN_ITEM": {
        const { item, relationship } = await loadItem(tx, context, input.itemId);
        await tx.relationshipItem.update({ where: { id: item.id }, data: { status: "OPEN", completedAt: null, completedByMemberId: null, updatedByActorId: actorId } });
        await addSystemUpdate(tx, relationship, actorId, `Reaberto: ${item.title}.`, undefined, item.id);
        await audit(tx, context, "reopen_item", relationship.id, { itemId: item.id });
        return done(relationship.id, { itemId: item.id });
      }
      case "SKIP_ITEM": {
        const { item, relationship } = await loadItem(tx, context, input.itemId);
        await tx.relationshipItem.update({ where: { id: item.id }, data: { status: "SKIPPED", completedAt: now, completedByMemberId: context.memberId, result: input.reason ?? "Pulado.", updatedByActorId: actorId } });
        await addSystemUpdate(tx, relationship, actorId, `Pulado: ${item.title}${input.reason ? ` (${input.reason})` : ""}.`, undefined, item.id);
        if (item.recurrence !== "NONE") await syncRecurring(tx, relationship, await templates(tx, context.workspaceId), actorId, timeZone, now);
        await audit(tx, context, "skip_item", relationship.id, { itemId: item.id });
        return done(relationship.id, { itemId: item.id });
      }
      case "DELETE_ITEM": {
        const { item, relationship } = await loadItem(tx, context, input.itemId);
        if (item.templateItemKey) fail("Atividades do template não são apagadas: use Pular.");
        await tx.relationshipItem.update({ where: { id: item.id }, data: { deletedAt: now, updatedByActorId: actorId } });
        await addSystemUpdate(tx, relationship, actorId, `Removido: ${item.title}.`, undefined, item.id);
        await audit(tx, context, "delete_item", relationship.id, { itemId: item.id });
        return done(relationship.id);
      }
      case "ADD_UPDATE": {
        const row = await loadForWrite(tx, context, input.relationshipId);
        const update = await tx.relationshipUpdate.create({ data: { workspaceId: context.workspaceId, relationshipId: row.id, kind: input.kind, body: input.body, authorMemberId: context.memberId, actorId } });
        await audit(tx, context, "add_update", row.id, { updateId: update.id, kind: input.kind });
        return { ok: true, relationshipId: row.id, updateId: update.id };
      }
      case "GENERATE_FORM_LINK": {
        const row = await loadForWrite(tx, context, input.relationshipId);
        const token = newToken();
        await tx.clientRelationship.update({ where: { id: row.id }, data: { formTokenHash: hashToken(token), formTokenExpiresAt: new Date(now.getTime() + FORM_TOKEN_DAYS * 86_400_000), updatedByActorId: actorId } });
        await addSystemUpdate(tx, row, actorId, `Link do formulário de onboarding gerado (vale ${FORM_TOKEN_DAYS} dias).`);
        await audit(tx, context, "form_link", row.id, {});
        return { ok: true, relationshipId: row.id, url: `${baseUrl}/cliente/formulario/${token}` };
      }
      case "SAVE_SETTINGS": {
        if (!(await access(context, PermissionKeys.RELATIONSHIP_TEMPLATES_MANAGE)).allowed) fail("Seu perfil não pode alterar as configurações.", "ACCESS_DENIED", 403);
        const data: Prisma.RelationshipSettingsUpdateInput = { updatedByActorId: actorId };
        if (input.defaultOwnerMemberId !== undefined) data.defaultOwnerMemberId = await memberOrNull(tx, context.workspaceId, input.defaultOwnerMemberId);
        if (input.automationsEnabled !== undefined) data.automationsEnabled = input.automationsEnabled;
        if (input.weeklyReportEnabled !== undefined) data.weeklyReportEnabled = input.weeklyReportEnabled;
        if (input.formTitle !== undefined) data.formTitle = input.formTitle;
        if (input.formIntro !== undefined) data.formIntro = input.formIntro;
        if (input.minutesSavedPerAiAction !== undefined) data.minutesSavedPerAiAction = input.minutesSavedPerAiAction;
        if (input.slackChannel !== undefined) data.slackChannel = input.slackChannel;
        if (input.formQuestions !== undefined) {
          if (new Set(input.formQuestions.map((question) => question.id)).size !== input.formQuestions.length) fail("Perguntas com identificador repetido.");
          data.formQuestions = json(input.formQuestions);
        }
        const settings = await tx.relationshipSettings.update({ where: { workspaceId: context.workspaceId }, data });
        await tx.auditLog.create({ data: { workspaceId: context.workspaceId, actorId, action: "relationship.settings", entityType: "RelationshipSettings", entityId: settings.id, changes: json(Object.keys(data)) } });
        return { ok: true };
      }
      case "SAVE_TEMPLATE_ITEM": {
        if (!(await access(context, PermissionKeys.RELATIONSHIP_TEMPLATES_MANAGE)).allowed) fail("Seu perfil não pode alterar o template.", "ACCESS_DENIED", 403);
        const values = { phase: input.phase, kind: input.kind, title: input.title, description: input.description, anchor: input.anchor, offsetDays: input.offsetDays, required: input.recurrence === "NONE" ? input.required : false, defaultAssignee: input.defaultAssignee, recurrence: input.recurrence, messageTemplate: input.messageTemplate, ...(input.position !== undefined ? { position: input.position } : {}) };
        let id = input.id;
        if (id) {
          const existing = await tx.relationshipTemplateItem.findFirst({ where: { workspaceId: context.workspaceId, id, archivedAt: null } });
          if (!existing) notFound();
          await tx.relationshipTemplateItem.update({ where: { id }, data: values });
        } else {
          const last = await tx.relationshipTemplateItem.findFirst({ where: { workspaceId: context.workspaceId }, orderBy: { position: "desc" }, select: { position: true } });
          const key = `custom-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
          id = (await tx.relationshipTemplateItem.create({ data: { workspaceId: context.workspaceId, key, position: (last?.position ?? 0) + 10, ...values } })).id;
        }
        await tx.relationshipSettings.update({ where: { workspaceId: context.workspaceId }, data: { templateVersion: { increment: 1 }, updatedByActorId: actorId } });
        await tx.auditLog.create({ data: { workspaceId: context.workspaceId, actorId, action: "relationship.template_item", entityType: "RelationshipTemplateItem", entityId: id, changes: json(values) } });
        return { ok: true, id };
      }
      case "ARCHIVE_TEMPLATE_ITEM": {
        if (!(await access(context, PermissionKeys.RELATIONSHIP_TEMPLATES_MANAGE)).allowed) fail("Seu perfil não pode alterar o template.", "ACCESS_DENIED", 403);
        const existing = await tx.relationshipTemplateItem.findFirst({ where: { workspaceId: context.workspaceId, id: input.id, archivedAt: null } });
        if (!existing) notFound();
        await tx.relationshipTemplateItem.update({ where: { id: existing.id }, data: { archivedAt: now } });
        await tx.relationshipSettings.update({ where: { workspaceId: context.workspaceId }, data: { templateVersion: { increment: 1 }, updatedByActorId: actorId } });
        await tx.auditLog.create({ data: { workspaceId: context.workspaceId, actorId, action: "relationship.template_item_archive", entityType: "RelationshipTemplateItem", entityId: existing.id } });
        return { ok: true };
      }
      case "APPLY_TEMPLATE_TO_EXISTING": {
        if (!(await access(context, PermissionKeys.RELATIONSHIP_TEMPLATES_MANAGE)).allowed) fail("Seu perfil não pode aplicar o template.", "ACCESS_DENIED", 403);
        const list = await templates(tx, context.workspaceId);
        const rows = await tx.clientRelationship.findMany({ where: { workspaceId: context.workspaceId, phase: { notIn: ["ENDED"] } } });
        let created = 0;
        for (const row of rows) {
          // Só itens de fases atuais ou futuras: o que ficou para trás não vira pendência.
          const current = phaseIndex(row.phase as RelationshipPhase);
          const eligible = list.filter((item) => current < 0 || phaseIndex(item.phase as RelationshipPhase) >= current);
          created += await materializeTemplate(tx, row, actorId, timeZone, eligible);
          await applyRules(tx, row.id, context.workspaceId, actorId, now);
        }
        await tx.auditLog.create({ data: { workspaceId: context.workspaceId, actorId, action: "relationship.template_apply", entityType: "RelationshipSettings", entityId: (await tx.relationshipSettings.findUniqueOrThrow({ where: { workspaceId: context.workspaceId } })).id, changes: json({ created }) } });
        return { ok: true, created };
      }
      case "GENERATE_REPORT": {
        const row = await loadForWrite(tx, context, input.relationshipId);
        const report = await generateReport(tx, row, now, timeZone, actorId, true);
        return { ok: true, relationshipId: row.id, reportId: report?.id ?? null };
      }
      case "SAVE_REPORT":
      case "MARK_REPORT_SENT":
      case "REPORT_PUBLIC_LINK": {
        const report = await tx.relationshipReport.findFirst({ where: { workspaceId: context.workspaceId, id: input.reportId } });
        if (!report) notFound();
        const row = await loadForWrite(tx, context, report.relationshipId);
        if (input.action === "SAVE_REPORT") {
          if (report.status === "SENT") fail("Relatório já enviado: gere um novo para corrigir.");
          await tx.relationshipReport.update({ where: { id: report.id }, data: { body: input.body, highlight: input.highlight } });
          return { ok: true, reportId: report.id };
        }
        if (input.action === "REPORT_PUBLIC_LINK") {
          const token = newToken();
          await tx.relationshipReport.update({ where: { id: report.id }, data: { publicTokenHash: hashToken(token) } });
          await audit(tx, context, "report_link", row.id, { reportId: report.id });
          return { ok: true, reportId: report.id, url: `${baseUrl}/cliente/relatorio/${token}` };
        }
        await tx.relationshipReport.update({ where: { id: report.id }, data: { status: "SENT", sentAt: now, sentByMemberId: context.memberId, ...(input.body ? { body: input.body } : {}) } });
        await tx.clientRelationship.update({ where: { id: row.id }, data: { lastReportSentAt: now } });
        const weekly = await tx.relationshipItem.findFirst({ where: { workspaceId: context.workspaceId, relationshipId: row.id, templateItemKey: "ongoing-weekly-report", status: { in: [...openItemStatuses] }, deletedAt: null }, orderBy: { dueAt: "asc" } });
        if (weekly) await tx.relationshipItem.update({ where: { id: weekly.id }, data: { status: "DONE", completedAt: now, completedByMemberId: context.memberId, result: "Relatório enviado ao cliente.", updatedByActorId: actorId } });
        await tx.relationshipUpdate.create({ data: { workspaceId: context.workspaceId, relationshipId: row.id, kind: "REPORT", body: input.body ?? report.body, authorMemberId: context.memberId, actorId, metadata: json({ reportId: report.id, weekStart: report.weekStart.toISOString().slice(0, 10) }) } });
        await audit(tx, context, "report_sent", row.id, { reportId: report.id });
        if (weekly) await syncRecurring(tx, row, await templates(tx, context.workspaceId), actorId, timeZone, now);
        return done(row.id, { reportId: report.id });
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------
  // Relatório semanal
  // -------------------------------------------------------------------------------------------------------

  async function generateReport(tx: Tx, relationship: RelationshipRow, now: Date, timeZone: string, actorId: string, force = false) {
    const today = workspaceDateAt(now, timeZone);
    const weekStart = weekStartOf(today);
    const weekEnd = addLocalDays(weekStart, 4);
    const existing = await tx.relationshipReport.findUnique({ where: { workspaceId_relationshipId_weekStart: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, weekStart: new Date(`${weekStart}T00:00:00Z`) } } });
    if (existing && (existing.status === "SENT" || !force)) return existing;
    const range = { start: parseWorkspaceLocalDateTime(`${weekStart}T00:00`, timeZone), end: now };
    const [account, completed, openItems, snapshots, previous, owner, settings] = await Promise.all([
      tx.account.findUnique({ where: { workspaceId_id: { workspaceId: relationship.workspaceId, id: relationship.accountId } }, select: { name: true } }),
      tx.relationshipItem.findMany({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, status: "DONE", completedAt: { gte: range.start, lte: range.end }, deletedAt: null, kind: { in: ["DO", "DELIVERY", "MEETING", "DEMAND"] }, OR: [{ templateItemKey: null }, { templateItemKey: { not: "ongoing-weekly-report" } }] }, orderBy: { completedAt: "asc" } }),
      tx.relationshipItem.findMany({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, status: { in: [...openItemStatuses] }, deletedAt: null, dueAt: { lte: new Date(now.getTime() + 10 * 86_400_000) } }, orderBy: { dueAt: "asc" } }),
      tx.relationshipUsageSnapshot.findMany({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id }, orderBy: { day: "desc" }, take: 1 }),
      tx.relationshipReport.findMany({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, status: "SENT", weekStart: { lt: new Date(`${weekStart}T00:00:00Z`) } }, select: { data: true } }),
      relationship.ownerMemberId ? tx.workspaceMember.findUnique({ where: { workspaceId_id: { workspaceId: relationship.workspaceId, id: relationship.ownerMemberId } }, select: { user: { select: { displayName: true } } } }) : null,
      tx.relationshipSettings.findUnique({ where: { workspaceId: relationship.workspaceId } }),
    ]);
    const snapshot = snapshots[0];
    const weekly = ((snapshot?.valueMetrics as { week?: ValueMetrics } | null)?.week) ?? {};
    const cumulative = sumMetrics(...previous.map((entry) => ((entry.data as { metrics?: ValueMetrics } | null)?.metrics) ?? {}), weekly);
    const usageKnown = Boolean(snapshot);
    const highlight = suggestHighlight(weekly);
    const data = {
      clientName: account?.name ?? "Cliente", weekStart, weekEnd, usageKnown, metrics: weekly,
      activePeople: snapshot ? snapshot.activePeople7 : null, totalPeople: snapshot ? snapshot.totalPeople : null,
      teamDone: completed.filter((item) => item.kind !== "DEMAND").map((item) => item.title),
      demandsResolved: completed.filter((item) => item.kind === "DEMAND").map((item) => item.title),
      cumulative, cumulativeSince: relationship.integrationAt ? workspaceDateAt(relationship.integrationAt, timeZone) : null,
      minutesSavedPerAiAction: settings?.minutesSavedPerAiAction ?? 3,
      nextSteps: openItems.filter((item) => item.kind !== "ASK_CLIENT" && item.kind !== "DELIVERY" && item.kind !== "DEMAND").slice(0, 5).map((item) => item.title),
      clientPending: openItems.filter((item) => item.kind === "ASK_CLIENT").slice(0, 3).map((item) => item.title),
      highlight, ownerName: owner?.user.displayName ?? "Equipe Politizai",
    };
    const body = buildWeeklyReportText(data);
    const payload = json({ ...data, metrics: weekly });
    if (existing) return tx.relationshipReport.update({ where: { id: existing.id }, data: { body, data: payload, highlight } });
    const report = await tx.relationshipReport.create({ data: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, weekStart: new Date(`${weekStart}T00:00:00Z`), body, data: payload, highlight } });
    await addSystemUpdate(tx, relationship, actorId, `Rascunho do relatório da semana ${weekStart.slice(8, 10)}/${weekStart.slice(5, 7)} pronto para revisão.`, { reportId: report.id });
    return report;
  }

  // -------------------------------------------------------------------------------------------------------
  // Formulário público e relatório público (por token)
  // -------------------------------------------------------------------------------------------------------

  async function publicForm(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    const row = await db.clientRelationship.findUnique({ where: { formTokenHash: hashToken(token) } });
    if (!row || !row.formTokenExpiresAt || row.formTokenExpiresAt < options.now()) return null;
    const [account, settings] = await Promise.all([
      db.account.findUnique({ where: { workspaceId_id: { workspaceId: row.workspaceId, id: row.accountId } }, select: { name: true } }),
      ensureSetup(db, row.workspaceId),
    ]);
    return { clientName: account?.name ?? "Cliente", title: settings.formTitle, intro: settings.formIntro, questions: settings.formQuestions as unknown as FormQuestion[], submittedAt: row.formSubmittedAt?.toISOString() ?? null };
  }

  async function submitPublicForm(token: string, raw: unknown) {
    const input = formSubmissionSchema.parse(raw);
    if (input.website) return { ok: true };
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) fail("Link inválido ou expirado.", "RELATIONSHIP_FORM_INVALID", 404);
    const now = options.now();
    return db.$transaction(async (tx) => {
      const row = await tx.clientRelationship.findUnique({ where: { formTokenHash: hashToken(token) } });
      if (!row || !row.formTokenExpiresAt || row.formTokenExpiresAt < now) fail("Link inválido ou expirado.", "RELATIONSHIP_FORM_INVALID", 404);
      await lock(tx, `${row.workspaceId}:${row.id}`);
      const settings = await ensureSetup(tx, row.workspaceId);
      const questions = settings.formQuestions as unknown as FormQuestion[];
      const missing = questions.filter((question) => question.required && !input.answers[question.id]?.trim());
      if (missing.length) fail(`Responda: ${missing.map((question) => question.label).join("; ")}`, "RELATIONSHIP_FORM_REQUIRED", 422);
      const actorId = await systemActorId(tx, row.workspaceId);
      const answers = questions.filter((question) => input.answers[question.id]?.trim()).map((question) => ({ id: question.id, label: question.label, answer: input.answers[question.id]!.trim() }));
      const body = answers.map((answer) => `**${answer.label}**\n${answer.answer}`).join("\n\n");
      await tx.relationshipUpdate.create({ data: { workspaceId: row.workspaceId, relationshipId: row.id, kind: "FORM_RESPONSE", body, actorId, metadata: json({ answers }) } });
      await tx.clientRelationship.update({ where: { id: row.id }, data: { formSubmittedAt: now, updatedByActorId: actorId } });
      await tx.relationshipItem.updateMany({ where: { workspaceId: row.workspaceId, relationshipId: row.id, templateItemKey: { in: ["welcome-form-answer", "welcome-form-send"] }, status: { in: [...openItemStatuses] }, deletedAt: null }, data: { status: "DONE", completedAt: now, result: "Formulário respondido pelo cliente.", updatedByActorId: actorId } });
      await tx.relationshipItem.updateMany({ where: { workspaceId: row.workspaceId, relationshipId: row.id, sourceKey: { startsWith: "chase:" }, title: { contains: "formulário" }, status: { in: [...openItemStatuses] }, deletedAt: null }, data: { status: "CANCELLED", completedAt: now, result: "Formulário respondido.", updatedByActorId: actorId } });
      if (row.ownerMemberId) {
        const alertKey = `form:${row.id}:${now.toISOString().slice(0, 13)}`;
        const created = await tx.relationshipAlert.createMany({ data: [{ workspaceId: row.workspaceId, key: alertKey, relationshipId: row.id, recipientMemberId: row.ownerMemberId, channel: "IN_APP" }], skipDuplicates: true });
        if (created.count) {
          const account = await tx.account.findUnique({ where: { workspaceId_id: { workspaceId: row.workspaceId, id: row.accountId } }, select: { name: true } });
          await tx.notification.create({ data: { workspaceId: row.workspaceId, recipientMemberId: row.ownerMemberId, type: "SYSTEM", title: "Formulário de onboarding respondido", body: `${account?.name ?? "Cliente"} respondeu o formulário. Veja em Relacionamento Clientes.`, createdByActorId: actorId } });
        }
      }
      await applyRules(tx, row.id, row.workspaceId, actorId, now);
      return { ok: true };
    });
  }

  async function publicReport(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    const report = await db.relationshipReport.findUnique({ where: { publicTokenHash: hashToken(token) } });
    if (!report || report.createdAt.getTime() < options.now().getTime() - REPORT_TOKEN_DAYS * 86_400_000) return null;
    const now = options.now();
    await db.relationshipReport.update({ where: { id: report.id }, data: { viewCount: { increment: 1 }, firstViewedAt: report.firstViewedAt ?? now, lastViewedAt: now } });
    return { body: report.body, weekStart: report.weekStart.toISOString().slice(0, 10), data: report.data };
  }

  // -------------------------------------------------------------------------------------------------------
  // Automações (rodam no tick do worker; cada chamada faz um bloco pequeno e idempotente)
  // -------------------------------------------------------------------------------------------------------

  /** Responsável do pós-venda escolhido no fechamento da venda (gravado na auditoria sale.completed), se ainda ativo. */
  async function saleOwner(opportunityId: string) {
    const sale = await db.auditLog.findFirst({ where: { action: "sale.completed", entityType: "Opportunity", entityId: opportunityId }, orderBy: { occurredAt: "desc" }, select: { workspaceId: true, metadata: true } });
    const memberId = (sale?.metadata as { relationshipOwnerMemberId?: unknown } | null)?.relationshipOwnerMemberId;
    if (!sale || typeof memberId !== "string") return null;
    return (await db.workspaceMember.findFirst({ where: { workspaceId: sale.workspaceId, id: memberId, status: "ACTIVE", deletedAt: null }, select: { id: true } }))?.id ?? null;
  }

  async function processNext(): Promise<{ status: string }> {
    const now = options.now();
    const all = await db.relationshipSettings.findMany({ where: { automationsEnabled: true } });
    for (const settings of all) {
      // A1: venda ganha depois da ativação vira cliente no Relacionamento, com o responsável escolhido no fechamento (se houver).
      const pending = await db.opportunity.findFirst({ where: { workspaceId: settings.workspaceId, status: "WON", deletedAt: null, accountId: { not: null }, closedAt: { gte: settings.autoCreateSince }, account: { clientRelationship: null } }, orderBy: { closedAt: "asc" }, select: { id: true, accountId: true } });
      if (pending?.accountId) {
        await ensureSetup(db, settings.workspaceId);
        const actorId = await systemActorId(db, settings.workspaceId);
        const ownerMemberId = await saleOwner(pending.id) ?? settings.defaultOwnerMemberId;
        await db.$transaction((tx) => createRelationshipTx(tx, { workspaceId: settings.workspaceId, accountId: pending.accountId!, actorId, ownerMemberId, reason: "Criado automaticamente pela venda ganha.", now }), { timeout: 30_000 });
        return { status: "CLIENT_CREATED" };
      }
      if (settings.lastSweepAt && now.getTime() - settings.lastSweepAt.getTime() < SWEEP_INTERVAL_MS) continue;
      const claimed = await db.relationshipSettings.updateMany({ where: { id: settings.id, OR: [{ lastSweepAt: null }, { lastSweepAt: { lt: new Date(now.getTime() - SWEEP_INTERVAL_MS) } }] }, data: { lastSweepAt: now } });
      if (!claimed.count) continue;
      await sweep(settings.workspaceId, now);
      return { status: "SWEPT" };
    }
    return { status: "IDLE" };
  }

  async function sweep(workspaceId: string, now: Date) {
    const timeZone = await workspaceTimeZone(db, workspaceId);
    const actorId = await systemActorId(db, workspaceId);
    const settings = await db.relationshipSettings.findUniqueOrThrow({ where: { workspaceId } });
    const list = await templates(db, workspaceId);
    const today = workspaceDateAt(now, timeZone);
    const localHour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
    const rows = await db.clientRelationship.findMany({ where: { workspaceId, phase: { notIn: ["ENDED"] } } });
    const usageDay = settings.lastHealthSweepOn?.toISOString().slice(0, 10);
    const collectUsage = Boolean(usageSource?.configured) && usageDay !== today && localHour >= 5;
    const usage = collectUsage ? await usageSource!.fetch(rows.filter((row) => row.appAccountRef).map((row) => row.appAccountRef!), now).catch(() => null) : null;
    for (const row of rows) {
      await db.$transaction(async (tx) => {
        await lock(tx, `${workspaceId}:${row.id}`);
        const current = await tx.clientRelationship.findUniqueOrThrow({ where: { id: row.id } });
        await syncRecurring(tx, current, list, actorId, timeZone, now);
        await chaseClientPendings(tx, current, actorId, timeZone, now);
        if (usage && current.appAccountRef && usage.has(current.appAccountRef)) {
          const entry = usage.get(current.appAccountRef)!;
          await tx.relationshipUsageSnapshot.upsert({
            where: { workspaceId_relationshipId_day: { workspaceId, relationshipId: current.id, day: new Date(`${today}T00:00:00Z`) } },
            create: { workspaceId, relationshipId: current.id, day: new Date(`${today}T00:00:00Z`), lastAccessAt: entry.lastAccessAt, activePeople7: entry.activePeople7, activePeople30: entry.activePeople30, activeDays7: entry.activeDays7, totalPeople: entry.totalPeople, modules: json(entry.modules), valueMetrics: json({ week: entry.week, last30: entry.last30 }), people: json(entry.people) },
            update: { lastAccessAt: entry.lastAccessAt, activePeople7: entry.activePeople7, activePeople30: entry.activePeople30, activeDays7: entry.activeDays7, totalPeople: entry.totalPeople, modules: json(entry.modules), valueMetrics: json({ week: entry.week, last30: entry.last30 }), people: json(entry.people) },
          });
        }
        const updated = await applyRules(tx, current.id, workspaceId, actorId, now);
        await refreshSuggestedHealth(tx, updated, timeZone, now);
        // Sexta, a partir das 8h: rascunho do relatório para quem está em Adoção, Acompanhamento ou Renovação.
        if (settings.weeklyReportEnabled && weekday === 5 && localHour >= 8 && ["ADOPTION", "ONGOING", "RENEWAL"].includes(updated.phase)) {
          await generateReport(tx, updated, now, timeZone, actorId);
        }
      }, { timeout: 30_000 });
    }
    if (collectUsage && usage) await db.relationshipSettings.update({ where: { workspaceId }, data: { lastHealthSweepOn: new Date(`${today}T00:00:00Z`) } });
    await overdueAlerts(workspaceId, actorId, timeZone, now);
    if (localHour >= 8 && weekday >= 1 && weekday <= 5 && settings.lastDailyDigestOn?.toISOString().slice(0, 10) !== today) {
      await db.relationshipSettings.update({ where: { workspaceId }, data: { lastDailyDigestOn: new Date(`${today}T00:00:00Z`) } });
      await dailyDigest(workspaceId, settings.slackChannel, timeZone, now, weekday === 5);
    }
  }

  /** A6: pedido ao cliente vencido há 2+ dias vira "Cobrar …" com a mensagem pronta (uma vez por pedido). */
  async function chaseClientPendings(tx: Tx, relationship: RelationshipRow, actorId: string, timeZone: string, now: Date) {
    if (!isActivePhase(relationship.phase as RelationshipPhase)) return;
    const stale = await tx.relationshipItem.findMany({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, kind: "ASK_CLIENT", status: { in: [...openItemStatuses] }, deletedAt: null, dueAt: { lt: new Date(now.getTime() - 2 * 86_400_000) } } });
    for (const item of stale) {
      await tx.relationshipItem.createMany({ data: [{
        workspaceId: relationship.workspaceId, relationshipId: relationship.id, phase: item.phase, kind: "DO", title: `Cobrar do cliente: ${item.title.charAt(0).toLowerCase()}${item.title.slice(1)}`,
        description: "Pedido ao cliente parado há mais de 2 dias. Use a mensagem pronta e, se não houver resposta, envolva o vendedor.",
        assigneeMemberId: item.assigneeMemberId ?? relationship.ownerMemberId, dueAt: dueAtLocal(workspaceDateAt(now, timeZone), timeZone), required: false,
        sourceKey: `chase:${item.id}`, recurrence: "NONE", messageTemplate: item.messageTemplate, position: item.position + 1, createdByActorId: actorId, updatedByActorId: actorId,
      }], skipDuplicates: true });
    }
  }

  async function refreshSuggestedHealth(tx: Tx, relationship: RelationshipRow, timeZone: string, now: Date) {
    const [snapshot, oldestPending, urgent, lastReport, recentReports, nps] = await Promise.all([
      tx.relationshipUsageSnapshot.findFirst({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id }, orderBy: { day: "desc" } }),
      tx.relationshipItem.findFirst({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, kind: "ASK_CLIENT", status: { in: [...openItemStatuses] }, deletedAt: null, dueAt: { lt: now } }, orderBy: { dueAt: "asc" }, select: { dueAt: true } }),
      tx.relationshipItem.count({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, kind: "DEMAND", priority: "URGENT", status: { in: [...openItemStatuses] }, deletedAt: null, dueAt: { lt: now } } }),
      tx.relationshipItem.findFirst({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, templateItemKey: "ongoing-weekly-report", status: { in: [...openItemStatuses] }, deletedAt: null, dueAt: { lt: new Date(now.getTime() - 86_400_000) } }, select: { id: true } }),
      tx.relationshipReport.findMany({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, status: "SENT", publicTokenHash: { not: null } }, orderBy: { weekStart: "desc" }, take: 2, select: { viewCount: true } }),
      tx.relationshipItem.findFirst({ where: { workspaceId: relationship.workspaceId, relationshipId: relationship.id, templateItemKey: "ongoing-review-90", status: "DONE" }, orderBy: { completedAt: "desc" }, select: { result: true } }),
    ]);
    const npsValue = nps?.result?.match(/\b(10|[0-9])\b/)?.[1];
    const suggestion = suggestHealth({
      phase: relationship.phase as RelationshipPhase, integratedAt: relationship.integratedAt, lastAccessAt: snapshot?.lastAccessAt ?? null, usageKnown: Boolean(snapshot),
      activePeople7: snapshot?.activePeople7 ?? 0, overdueClientPendingDays: oldestPending?.dueAt ? Math.floor((now.getTime() - oldestPending.dueAt.getTime()) / 86_400_000) : 0,
      overdueUrgentDemands: urgent, reportMissedLastWeek: Boolean(lastReport), reportsUnopenedStreak: recentReports.length === 2 && recentReports.every((report) => report.viewCount === 0) ? 2 : 0,
      latestNps: npsValue ? Number(npsValue) : null,
    }, now);
    const reasons = JSON.stringify(suggestion.reasons);
    if (suggestion.health === relationship.suggestedHealth && reasons === JSON.stringify(relationship.suggestedHealthReasons ?? [])) return;
    await tx.clientRelationship.update({ where: { id: relationship.id }, data: { suggestedHealth: suggestion.health, suggestedHealthReasons: suggestion.reasons } });
    if (suggestion.health === "RISK" && relationship.suggestedHealth !== "RISK" && relationship.ownerMemberId) {
      const day = workspaceDateAt(now, timeZone);
      const created = await tx.relationshipItem.createMany({ data: [{
        workspaceId: relationship.workspaceId, relationshipId: relationship.id, phase: isActivePhase(relationship.phase as RelationshipPhase) ? relationship.phase : "ONGOING", kind: "DO",
        title: `Ligar para o cliente: ${suggestion.reasons[0] ?? "saúde em risco"}`, assigneeMemberId: relationship.ownerMemberId, dueAt: dueAtLocal(day, timeZone),
        required: false, sourceKey: `risk:${day}`, recurrence: "NONE", position: 9_999, createdByActorId: relationship.updatedByActorId, updatedByActorId: relationship.updatedByActorId,
      }], skipDuplicates: true });
      if (created.count) await addSystemUpdate(tx, relationship, relationship.updatedByActorId, `Saúde sugerida mudou para Risco: ${suggestion.reasons.join("; ")}.`);
    }
  }

  /** A4: atividade vencida avisa o responsável (uma vez); com 3 dias, avisa também o dono da conta. */
  async function overdueAlerts(workspaceId: string, actorId: string, timeZone: string, now: Date) {
    const overdue = await db.relationshipItem.findMany({ where: { workspaceId, status: { in: [...openItemStatuses] }, deletedAt: null, dueAt: { lt: now, gte: new Date(now.getTime() - 30 * 86_400_000) }, relationship: { phase: { notIn: ["PAUSED", "ENDED"] } } }, include: { relationship: { select: { id: true, accountId: true, ownerMemberId: true } } }, take: 300 });
    if (!overdue.length) return;
    const accounts = new Map((await db.account.findMany({ where: { workspaceId, id: { in: [...new Set(overdue.map((item) => item.relationship.accountId))] } }, select: { id: true, name: true } })).map((account) => [account.id, account.name]));
    for (const item of overdue) {
      const clientName = accounts.get(item.relationship.accountId) ?? "Cliente";
      const due = item.dueAt!;
      const targets: Array<[string, string, string]> = [];
      if (item.assigneeMemberId) targets.push([`overdue:${item.id}`, item.assigneeMemberId, `Atrasado: ${item.title}`]);
      if (now.getTime() - due.getTime() >= 3 * 86_400_000 && item.relationship.ownerMemberId && item.relationship.ownerMemberId !== item.assigneeMemberId) targets.push([`overdue3:${item.id}`, item.relationship.ownerMemberId, `Atrasado há 3 dias: ${item.title}`]);
      for (const [key, recipient, title] of targets) {
        const created = await db.relationshipAlert.createMany({ data: [{ workspaceId, key, relationshipId: item.relationship.id, recipientMemberId: recipient, channel: "IN_APP" }], skipDuplicates: true });
        if (!created.count) continue;
        await db.notification.create({ data: { workspaceId, recipientMemberId: recipient, type: "TASK_DUE", title, body: `${clientName}: prazo era ${formatLocalDateTime(due, timeZone)}. Abra Relacionamento Clientes.`, createdByActorId: actorId } });
      }
    }
  }

  /** Resumo do dia no Slack (DM para cada dono e resumo no canal). Sem Slack configurado, não faz nada. */
  async function dailyDigest(workspaceId: string, channel: string | null, timeZone: string, now: Date, friday: boolean) {
    if (!slack?.configured) return;
    const endOfToday = dueAtLocal(workspaceDateAt(now, timeZone), timeZone);
    const items = await db.relationshipItem.findMany({ where: { workspaceId, status: { in: [...openItemStatuses] }, deletedAt: null, dueAt: { lte: new Date(endOfToday.getTime() + 6 * 3_600_000) }, relationship: { phase: { notIn: ["PAUSED", "ENDED"] } } }, include: { relationship: { select: { accountId: true } } }, orderBy: { dueAt: "asc" } });
    const accounts = new Map((await db.account.findMany({ where: { workspaceId, id: { in: [...new Set(items.map((item) => item.relationship.accountId))] } }, select: { id: true, name: true } })).map((account) => [account.id, account.name]));
    const members = await db.workspaceMember.findMany({ where: { workspaceId, status: "ACTIVE", deletedAt: null, id: { in: [...new Set(items.map((item) => item.assigneeMemberId).filter((id): id is string => Boolean(id)))] } }, select: { id: true, user: { select: { displayName: true, email: true } } } });
    const link = `${baseUrl}/relacionamento?visao=semana`;
    for (const member of members) {
      const mine = items.filter((item) => item.assigneeMemberId === member.id);
      const late = mine.filter((item) => item.dueAt! < now);
      const today = mine.filter((item) => item.dueAt! >= now);
      const lines = [`*Seu dia no Relacionamento Clientes*`, `${late.length} atrasada(s) · ${today.length} para hoje`];
      for (const item of [...late, ...today].slice(0, 15)) lines.push(`• ${item.dueAt! < now ? "⚠️ " : ""}${accounts.get(item.relationship.accountId) ?? "Cliente"}: ${item.title}`);
      if (friday) lines.push("Hoje é sexta: revise e envie os relatórios da semana.");
      lines.push(link);
      await slack.sendDirect(member.user.email, lines.join("\n")).catch(() => undefined);
    }
    if (channel) {
      const late = items.filter((item) => item.dueAt! < now).length;
      await slack.sendChannel(channel, `*Relacionamento Clientes · ${workspaceDateAt(now, timeZone).split("-").reverse().join("/")}*\n${items.length} atividade(s) para hoje, ${late} atrasada(s).\n${link}`).catch(() => undefined);
    }
  }

  async function appAccounts(context: AuthenticatedContext) {
    if (!(await access(context, PermissionKeys.RELATIONSHIP_MANAGE)).allowed) fail("Seu perfil não pode vincular contas do app.", "ACCESS_DENIED", 403);
    if (!usageSource?.configured) return { configured: false, tenants: [] };
    return { configured: true, tenants: await usageSource.tenants() };
  }

  return Object.freeze({ screen, command, publicForm, submitPublicForm, publicReport, processNext, ensureSetup, renderMessage, applyRules, appAccounts });
}

let singleton: ReturnType<typeof createRelationshipService> | undefined;
export function getRelationshipService() {
  singleton ??= createRelationshipService({ database: getDatabaseClient(), authorization: getAuthorizationService(), now: () => new Date() });
  return singleton;
}
