import { z } from "zod";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys, type PermissionKey } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";
import { workspaceDateAt } from "@/shared/core/time/workspace-time";

import {
  codePrefixes, defaultAreas, entityCreateRequired, entityPatchSchemas, entityTypeLabels, horizonLabels, initiativeStatusMeta, kpiSourceLabels, normalizeRoadmapDocument,
  roadmapCommandSchema, roadmapDocumentSchema, roadmapQuerySchema, roadmapStatusLabels, type HorizonCode, type InitiativeStatus, type KpiDirection, type KpiSource,
  type KpiSourcePeriod, type KpiUnit, type LinkKind, type NormalizedRoadmapDocument, type RoadmapCommand, type RoadmapEntityType,
} from "../domain/roadmap-contracts";
import {
  buildBurnup, criterionResult, daysBetween, effectiveProgressBps, evaluateKpi, healthLabels, initiativeHealth, objectiveProgressBps, weeklyFocus,
  type Health, type KpiEvaluation, type StatusChange, type Tone,
} from "../domain/roadmap-rules";
import { createRoadmapKpiValues, type GrowthPlanRef, type KpiValueResult } from "./roadmap-kpi-values";

type Authorization = ReturnType<typeof getAuthorizationService>;
type Options = Readonly<{ database: PrismaClient; authorization: Authorization; now: () => Date }>;
type Tx = Prisma.TransactionClient;

const resource = (workspaceId: string) => ({ workspaceId, resourceType: "Roadmap" });
function invalid(message: string, code = "INVALID_ROADMAP", statusCode = 400): never { throw new ApplicationError(message, { code, statusCode, expose: true }); }
function notFound(what = "Roadmap"): never { throw new ApplicationError(`${what} não encontrado.`, { code: "ROADMAP_NOT_FOUND", statusCode: 404, expose: true }); }
function conflict(): never { throw new ApplicationError("Alguém mudou o roadmap agora. Recarregamos os dados: confira e tente de novo.", { code: "ROADMAP_REVISION_CONFLICT", statusCode: 409, expose: true }); }

const dateOnly = (value: Date | null | undefined) => value ? value.toISOString().slice(0, 10) : null;
const toDate = (value: string | null | undefined) => value ? new Date(`${value}T00:00:00.000Z`) : null;
const num = (value: bigint | Prisma.Decimal | number | null | undefined) => value === null || value === undefined ? null : Number(value);
const json = (value: unknown) => JSON.parse(JSON.stringify(value ?? null, (_key, item) => typeof item === "bigint" ? Number(item) : item)) as Prisma.InputJsonValue;

const include = {
  horizons: { orderBy: { sortOrder: "asc" } },
  areas: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } },
  objectives: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } },
  kpis: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } },
  kpiTargets: { orderBy: { month: "asc" } },
  kpiReadings: { orderBy: [{ measuredAt: "asc" }, { createdAt: "asc" }] },
  initiatives: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } },
  initiativeKpis: true,
  dependencies: true,
  tasks: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } },
  milestones: { where: { archivedAt: null }, orderBy: [{ date: "asc" }, { sortOrder: "asc" }] },
  criteria: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } },
  decisions: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } },
  decisionLinks: true,
  risks: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } },
  riskObjectives: true,
  triggers: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" } },
  triggerKpis: true,
} satisfies Prisma.RoadmapInclude;
type FullRoadmap = Prisma.RoadmapGetPayload<{ include: typeof include }>;

/** Prisma delegate de cada tipo de entidade editável. */
const delegateNames: Readonly<Record<RoadmapEntityType, string>> = {
  ROADMAP: "roadmap", OBJECTIVE: "roadmapObjective", KPI: "roadmapKpi", INITIATIVE: "roadmapInitiative", TASK: "roadmapTask", MILESTONE: "roadmapMilestone",
  CRITERION: "roadmapMilestoneCriterion", DECISION: "roadmapDecision", RISK: "roadmapRisk", TRIGGER: "roadmapTrigger", AREA: "roadmapArea", HORIZON: "roadmapHorizon",
};
type Row = Record<string, unknown> & { id: string };
type Delegate = {
  findFirst(args: unknown): Promise<Row | null>;
  findMany(args: unknown): Promise<Row[]>;
  update(args: unknown): Promise<Row>;
  create(args: unknown): Promise<Row>;
  aggregate(args: unknown): Promise<{ _max: Record<string, number | null> }>;
};
const delegate = (tx: Tx, type: RoadmapEntityType) => (tx as unknown as Record<string, Delegate>)[delegateNames[type]]!;
const actorTracked = new Set<RoadmapEntityType>(["ROADMAP", "OBJECTIVE", "KPI", "INITIATIVE", "TASK", "MILESTONE", "DECISION", "RISK", "TRIGGER"]);
const dateFields = new Set(["startDate", "endDate", "dueDate", "date", "baselineDate", "targetDate", "periodStart", "periodEnd"]);
const bigintFields = new Set(["baselineValue", "targetValue"]);
const decimalFields = new Set(["impact", "effort"]);
const hiddenDiffFields = new Set(["updatedAt", "updatedByActorId", "createdAt", "createdByActorId", "workspaceId", "roadmapId", "id", "revision"]);

/** Valor serializável para diff e para a tela (datas AAAA-MM-DD, BigInt e Decimal como número). */
function plain(field: string, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return dateFields.has(field) ? dateOnly(value) : value.toISOString();
  if (typeof value === "bigint") return Number(value);
  if (decimalFields.has(field)) return Number(value);
  return value;
}
function toDb(field: string, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (dateFields.has(field)) return toDate(value as string);
  if (bigintFields.has(field)) return BigInt(Math.round(value as number));
  if (decimalFields.has(field)) return new Prisma.Decimal(value as number);
  return value;
}
function diffOf(before: Row | null, patch: Readonly<Record<string, unknown>>) {
  const changed: Record<string, { before: unknown; after: unknown }> = {};
  for (const [field, value] of Object.entries(patch)) {
    if (hiddenDiffFields.has(field)) continue;
    const previous = before ? plain(field, before[field]) : null;
    const next = plain(field, toDb(field, value));
    if (JSON.stringify(previous) !== JSON.stringify(next)) changed[field] = { before: previous, after: next };
  }
  return changed;
}

type WriteContext = {
  tx: Tx;
  context: AuthenticatedContext;
  roadmap: { id: string; workspaceId: string; status: string; revision: number; key: string; version: number };
  key: string;
  sequence: number;
  written: number;
  afterApproval: boolean;
  now: Date;
};

export function createRoadmapService(options: Options) {
  const kpiValues = createRoadmapKpiValues(options);

  async function can(context: AuthenticatedContext, permission: PermissionKey) {
    return (await options.authorization.authorize(context, permission, resource(context.workspaceId))).allowed;
  }

  async function resolveRoadmap(workspaceId: string, key?: string, version?: number) {
    const where = { workspaceId, ...(key ? { key } : {}) };
    if (key && version) return options.database.roadmap.findFirst({ where: { ...where, version }, select: { id: true } });
    return await options.database.roadmap.findFirst({ where: { ...where, status: "APPROVED" }, orderBy: [{ version: "desc" }], select: { id: true } })
      ?? await options.database.roadmap.findFirst({ where: { ...where, status: { not: "RETIRED" } }, orderBy: [{ version: "desc" }, { updatedAt: "desc" }], select: { id: true } })
      ?? await options.database.roadmap.findFirst({ where, orderBy: [{ updatedAt: "desc" }], select: { id: true } });
  }

  async function loadFull(workspaceId: string, roadmapId: string): Promise<FullRoadmap> {
    return (await options.database.roadmap.findFirst({ where: { workspaceId, id: roadmapId }, include })) ?? notFound();
  }

  async function growthPlanFor(roadmap: FullRoadmap): Promise<GrowthPlanRef | null> {
    const select = { id: true, name: true, months: { orderBy: { month: "asc" as const }, select: { month: true, leads: true, meetingsScheduled: true, meetingsHeld: true, newContracts: true } } };
    const plan = roadmap.growthPlanId
      ? await options.database.growthPlan.findFirst({ where: { workspaceId: roadmap.workspaceId, id: roadmap.growthPlanId, status: "PUBLISHED" }, select })
      : null;
    return plan ?? await options.database.growthPlan.findFirst({ where: { workspaceId: roadmap.workspaceId, status: "PUBLISHED" }, orderBy: [{ periodStart: "desc" }, { version: "desc" }], select });
  }

  async function actorNames(workspaceId: string, ids: readonly string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map<string, string>();
    const actors = await options.database.actor.findMany({ where: { workspaceId, id: { in: unique } }, select: { id: true, displayName: true } });
    return new Map(actors.map((item) => [item.id, item.displayName]));
  }

  /** Monta a visão completa do roadmap (todas as telas leem daqui). */
  async function build(context: AuthenticatedContext, roadmap: FullRoadmap, timeZone: string) {
    const now = options.now();
    const today = workspaceDateAt(now, timeZone);
    const periodStart = dateOnly(roadmap.periodStart)!;
    const periodEnd = dateOnly(roadmap.periodEnd)!;
    const plan = await growthPlanFor(roadmap);
    const readings = roadmap.kpiReadings.map((item) => ({ kpiId: item.kpiId, value: Number(item.value), measuredAt: dateOnly(item.measuredAt)!, periodLabel: item.periodLabel, source: item.source, note: item.note, evidenceUrl: item.evidenceUrl, createdAt: item.createdAt }));
    const kpiInputs = roadmap.kpis.map((kpi) => ({ id: kpi.id, unit: kpi.unit as KpiUnit, source: kpi.source as KpiSource, sourceRef: kpi.sourceRef, sourcePeriod: kpi.sourcePeriod as KpiSourcePeriod }));
    const [values, funnel, statusEvents, changesSinceApproval, snapshots] = await Promise.all([
      kpiValues.load({ context, timeZone, today, roadmapStart: periodStart, kpis: kpiInputs, readings, plan }),
      kpiValues.funnel(context, timeZone, today, plan).catch(() => null),
      options.database.roadmapEvent.findMany({ where: { workspaceId: roadmap.workspaceId, roadmapId: roadmap.id, entityType: "INITIATIVE" }, orderBy: { sequence: "asc" }, select: { entityId: true, diff: true, at: true } }),
      roadmap.approvedAt ? options.database.roadmapEvent.count({ where: { workspaceId: roadmap.workspaceId, roadmapId: roadmap.id, afterApproval: true, at: { gt: roadmap.approvedAt } } }) : Promise.resolve(0),
      options.database.roadmapSnapshot.findMany({ where: { workspaceId: roadmap.workspaceId, roadmapId: roadmap.id }, orderBy: { takenAt: "desc" }, take: 36, select: { id: true, kind: true, label: true, takenAt: true, actorId: true } }),
    ]);

    const objectiveById = new Map(roadmap.objectives.map((item) => [item.id, item]));
    const kpiById = new Map(roadmap.kpis.map((item) => [item.id, item]));
    const initiativeById = new Map(roadmap.initiatives.map((item) => [item.id, item]));

    const kpis = roadmap.kpis.map((kpi) => {
      const result: KpiValueResult = values.get(kpi.id) ?? { current: { state: "NOT_AVAILABLE", value: null, note: "Sem dado.", periodLabel: null, measuredAt: null, sourceLabel: kpiSourceLabels[kpi.source as KpiSource] }, history: [] };
      const definition = { unit: kpi.unit as KpiUnit, direction: kpi.direction as KpiDirection, baselineValue: num(kpi.baselineValue), baselineDate: dateOnly(kpi.baselineDate), targetValue: num(kpi.targetValue), targetDate: dateOnly(kpi.targetDate) };
      const evaluation = evaluateKpi(definition, result.current, today, periodStart);
      return {
        id: kpi.id, code: kpi.code, objectiveId: kpi.objectiveId, objectiveCode: objectiveById.get(kpi.objectiveId)?.code ?? null, label: kpi.label, unit: definition.unit, direction: definition.direction,
        source: kpi.source as KpiSource, sourceLabel: kpiSourceLabels[kpi.source as KpiSource], sourceRef: kpi.sourceRef, sourcePeriod: kpi.sourcePeriod as KpiSourcePeriod,
        baselineValue: definition.baselineValue, baselineSource: kpi.baselineSource, baselineDate: definition.baselineDate, targetValue: definition.targetValue, targetDate: definition.targetDate,
        featured: kpi.featured, sortOrder: kpi.sortOrder, current: result.current, history: result.history, evaluation,
        targets: roadmap.kpiTargets.filter((item) => item.kpiId === kpi.id).map((item) => ({ month: item.month, value: Number(item.targetValue) })),
        readings: readings.filter((item) => item.kpiId === kpi.id).map((item) => ({ value: item.value, measuredAt: item.measuredAt, periodLabel: item.periodLabel, source: item.source, note: item.note, evidenceUrl: item.evidenceUrl })),
      };
    });
    const kpiView = new Map(kpis.map((item) => [item.id, item]));
    const kpiEvaluation = (id: string): KpiEvaluation | undefined => kpiView.get(id)?.evaluation;

    const statusChanges = new Map<string, StatusChange[]>();
    for (const event of statusEvents) {
      const status = (event.diff as { status?: { before?: string; after?: string } } | null)?.status;
      if (!status?.before || !status.after) continue;
      const list = statusChanges.get(event.entityId) ?? [];
      list.push({ at: workspaceDateAt(event.at, timeZone), from: status.before as InitiativeStatus, to: status.after as InitiativeStatus });
      statusChanges.set(event.entityId, list);
    }

    const initiatives = roadmap.initiatives.map((item) => {
      const tasks = roadmap.tasks.filter((task) => task.initiativeId === item.id);
      const tasksDone = tasks.filter((task) => task.done).length;
      const status = item.status as InitiativeStatus;
      const progressBps = effectiveProgressBps({ status, progressBps: item.progressBps, tasksTotal: tasks.length, tasksDone });
      const kpiIds = roadmap.initiativeKpis.filter((link) => link.initiativeId === item.id).map((link) => link.kpiId).filter((id) => kpiById.has(id));
      const dependsOnIds = roadmap.dependencies.filter((link) => link.initiativeId === item.id).map((link) => link.dependsOnId).filter((id) => initiativeById.has(id));
      const health = initiativeHealth({
        status, horizon: item.horizon as HorizonCode, startDate: dateOnly(item.startDate), endDate: dateOnly(item.endDate), ownerLabel: item.ownerLabel, ownerUserId: item.ownerUserId,
        progressBps, blocker: item.blocker, lastTouchedAt: workspaceDateAt(item.lastCheckinAt ?? item.createdAt, timeZone),
        kpis: kpiIds.map((id) => ({ code: kpiById.get(id)!.code, tone: kpiEvaluation(id)?.tone ?? "NEUTRAL" as Tone })),
        dependencies: dependsOnIds.map((id) => ({ code: initiativeById.get(id)!.code, status: initiativeById.get(id)!.status as InitiativeStatus })),
      }, today);
      const decisions = roadmap.decisionLinks.filter((link) => link.initiativeId === item.id).map((link) => link.decisionId);
      return {
        id: item.id, code: item.code, title: item.title, objectiveId: item.objectiveId, objectiveCode: objectiveById.get(item.objectiveId)?.code ?? null, area: item.area, status, horizon: item.horizon as HorizonCode,
        startDate: dateOnly(item.startDate), endDate: dateOnly(item.endDate), whenLabel: item.whenLabel, ownerLabel: item.ownerLabel, why: item.why, currentState: item.currentState, nextStep: item.nextStep,
        impact: num(item.impact), effort: num(item.effort), priority: item.priority, critical: item.critical, manualProgressBps: item.progressBps, progressBps, blocker: item.blocker, proposedBy: item.proposedBy,
        confidence: item.confidence, lastCheckinAt: item.lastCheckinAt?.toISOString() ?? null, sortOrder: item.sortOrder, updatedAt: item.updatedAt.toISOString(),
        health: health.health, healthReasons: health.reasons, kpiIds, dependsOnIds, decisionIds: decisions,
        tasks: tasks.map((task) => ({ id: task.id, title: task.title, done: task.done, doneAt: task.doneAt?.toISOString() ?? null, ownerLabel: task.ownerLabel, dueDate: dateOnly(task.dueDate), sortOrder: task.sortOrder })),
        tasksTotal: tasks.length, tasksDone,
      };
    });

    const milestones = roadmap.milestones.map((milestone) => {
      const criteria = roadmap.criteria.filter((item) => item.milestoneId === milestone.id).map((item) => {
        const result = criterionResult({ met: item.met, kpiId: item.kpiId }, item.kpiId ? kpiEvaluation(item.kpiId) : undefined);
        return { id: item.id, text: item.text, kpiId: item.kpiId, kpiCode: item.kpiId ? kpiById.get(item.kpiId)?.code ?? null : null, manualMet: item.met, metNote: item.metNote, met: result.met, auto: result.auto, sortOrder: item.sortOrder };
      });
      const date = dateOnly(milestone.date)!;
      const objectiveIds = [...new Set(criteria.flatMap((item) => item.kpiId ? [kpiById.get(item.kpiId)?.objectiveId].filter((id): id is string => Boolean(id)) : []))];
      return { id: milestone.id, code: milestone.code, title: milestone.title, date, daysLeft: daysBetween(today, date), ifMissed: milestone.ifMissed, status: milestone.status, reviewedAt: milestone.reviewedAt?.toISOString() ?? null, reviewNote: milestone.reviewNote, criteria, objectiveIds, sortOrder: milestone.sortOrder };
    });
    const nextMilestone = milestones.find((item) => item.date >= today && item.status === "PENDENTE") ?? milestones.find((item) => item.date >= today) ?? null;

    const objectives = roadmap.objectives.map((objective) => {
      const own = initiatives.filter((item) => item.objectiveId === objective.id);
      const counts: Record<Health, number> = { RED: 0, YELLOW: 0, GREEN: 0, NO_DATE: 0, DONE: 0 };
      for (const item of own) counts[item.health] += 1;
      const next = milestones.find((item) => item.date >= today && item.objectiveIds.includes(objective.id)) ?? null;
      return {
        id: objective.id, code: objective.code, title: objective.title, problem: objective.problem, emoji: objective.emoji, color: objective.color, ownerLabel: objective.ownerLabel, sortOrder: objective.sortOrder,
        progressBps: objectiveProgressBps(own.map((item) => ({ status: item.status, priority: item.priority, progressBps: item.progressBps }))),
        healthCounts: counts, initiativeCount: own.length, kpiIds: kpis.filter((item) => item.objectiveId === objective.id).map((item) => item.id),
        nextMilestone: next ? { id: next.id, code: next.code, title: next.title, date: next.date, daysLeft: next.daysLeft } : null,
      };
    });

    const decisions = roadmap.decisions.map((decision) => ({
      id: decision.id, code: decision.code, title: decision.title, ownerLabel: decision.ownerLabel, dueDate: dateOnly(decision.dueDate), status: decision.status, outcome: decision.outcome,
      decidedAt: decision.decidedAt?.toISOString() ?? null, overdue: decision.status === "ABERTA" && decision.dueDate !== null && dateOnly(decision.dueDate)! < today, sortOrder: decision.sortOrder,
      initiativeIds: roadmap.decisionLinks.filter((link) => link.decisionId === decision.id && link.initiativeId).map((link) => link.initiativeId!),
      objectiveIds: roadmap.decisionLinks.filter((link) => link.decisionId === decision.id && link.objectiveId).map((link) => link.objectiveId!),
    }));
    const risks = roadmap.risks.map((risk) => ({
      id: risk.id, code: risk.code, title: risk.title, severity: risk.severity, likelihood: risk.likelihood, mitigation: risk.mitigation, status: risk.status, sortOrder: risk.sortOrder,
      objectiveIds: roadmap.riskObjectives.filter((link) => link.riskId === risk.id).map((link) => link.objectiveId),
    }));
    const triggers = roadmap.triggers.map((trigger) => ({
      id: trigger.id, code: trigger.code, front: trigger.front, accelerateRule: trigger.accelerateRule, holdRule: trigger.holdRule, state: trigger.state, stateNote: trigger.stateNote,
      stateUpdatedAt: trigger.stateUpdatedAt?.toISOString() ?? null, sortOrder: trigger.sortOrder,
      kpiIds: roadmap.triggerKpis.filter((link) => link.triggerId === trigger.id).map((link) => link.kpiId).filter((id) => kpiById.has(id)),
    }));

    const focus = weeklyFocus(initiatives).map((item) => item.id);
    const catchUp = {
      initiatives: initiatives.filter((item) => item.health === "RED").sort((left, right) => Number(right.critical) - Number(left.critical) || left.priority - right.priority).map((item) => item.id),
      decisions: decisions.filter((item) => item.overdue).map((item) => item.id),
      triggers: triggers.filter((item) => item.state === "SEGURAR").map((item) => item.id),
      risks: risks.filter((item) => item.severity === "ALTA" && item.status === "ABERTO").map((item) => item.id),
    };
    const statusCounts = Object.fromEntries(Object.keys(initiativeStatusMeta).map((status) => [status, initiatives.filter((item) => item.status === status).length])) as Record<InitiativeStatus, number>;
    const areaStatus = roadmap.areas.map((area) => ({ code: area.code, counts: Object.fromEntries(Object.keys(initiativeStatusMeta).map((status) => [status, initiatives.filter((item) => item.area === area.code && item.status === status).length])) as Record<InitiativeStatus, number> }));
    const burnup = buildBurnup({
      periodStart, periodEnd, today, historyStart: workspaceDateAt(roadmap.createdAt, timeZone),
      initiatives: initiatives.map((item) => ({ status: item.status, endDate: item.endDate, changes: statusChanges.get(item.id) ?? [] })),
    });
    const snapshotActors = await actorNames(roadmap.workspaceId, [...snapshots.map((item) => item.actorId), ...(roadmap.approvedByActorId ? [roadmap.approvedByActorId] : [])]);

    return {
      generatedAt: now.toISOString(), today, timeZone,
      roadmap: {
        id: roadmap.id, key: roadmap.key, version: roadmap.version, title: roadmap.title, vision: roadmap.vision, status: roadmap.status, statusLabel: roadmapStatusLabels[roadmap.status as keyof typeof roadmapStatusLabels] ?? roadmap.status,
        approvedAt: roadmap.approvedAt?.toISOString() ?? null, approvedDate: roadmap.approvedAt ? workspaceDateAt(roadmap.approvedAt, timeZone) : null, approvedBy: roadmap.approvedByActorId ? snapshotActors.get(roadmap.approvedByActorId) ?? null : null,
        revision: roadmap.revision, periodStart, periodEnd, focusLabel: roadmap.focusLabel, sourceNote: roadmap.sourceNote, changesSinceApproval,
        growthPlan: plan ? { id: plan.id, name: plan.name, firstMonth: plan.months[0]?.month ?? null, lastMonth: plan.months.at(-1)?.month ?? null } : null,
      },
      horizons: roadmap.horizons.map((item) => ({ id: item.id, code: item.code as HorizonCode, label: item.label || horizonLabels[item.code as HorizonCode], startDate: dateOnly(item.startDate), endDate: dateOnly(item.endDate), meaning: item.meaning })),
      areas: roadmap.areas.map((item) => ({ id: item.id, code: item.code, label: item.label, color: item.color })),
      objectives, kpis, initiatives, milestones, nextMilestoneId: nextMilestone?.id ?? null, decisions, risks, triggers, focus, catchUp,
      charts: { statusCounts, areaStatus, burnup, funnel },
      snapshots: snapshots.map((item) => ({ id: item.id, kind: item.kind, label: item.label, takenAt: item.takenAt.toISOString(), by: snapshotActors.get(item.actorId) ?? null })),
    };
  }

  async function screen(context: AuthenticatedContext, raw: unknown = {}) {
    await options.authorization.assertAuthorized(context, PermissionKeys.ROADMAP_READ, resource(context.workspaceId));
    const query = roadmapQuerySchema.parse(raw ?? {});
    const workspace = await options.database.workspace.findUniqueOrThrow({ where: { id: context.workspaceId }, select: { timeZone: true } });
    const [manage, approve] = await Promise.all([can(context, PermissionKeys.ROADMAP_MANAGE), can(context, PermissionKeys.ROADMAP_APPROVE)]);
    const found = await resolveRoadmap(context.workspaceId, query.key, query.version);
    const versions = await options.database.roadmap.findMany({ where: { workspaceId: context.workspaceId }, orderBy: [{ key: "asc" }, { version: "desc" }], select: { id: true, key: true, version: true, title: true, status: true, approvedAt: true } });
    const permissions = { manage, approve };
    if (!found) return { empty: true as const, permissions, versions: versions.map((item) => ({ ...item, approvedAt: item.approvedAt?.toISOString() ?? null })) };
    const view = await build(context, await loadFull(context.workspaceId, found.id), workspace.timeZone);
    return { empty: false as const, permissions, versions: versions.map((item) => ({ ...item, approvedAt: item.approvedAt?.toISOString() ?? null })), ...view };
  }

  /** Detalhe de uma entidade para o drawer: check-ins, histórico com diff e leituras. */
  async function item(context: AuthenticatedContext, raw: unknown) {
    await options.authorization.assertAuthorized(context, PermissionKeys.ROADMAP_READ, resource(context.workspaceId));
    const input = z.object({ roadmapId: z.uuid(), entityType: z.enum(["INITIATIVE", "OBJECTIVE", "KPI", "MILESTONE", "DECISION", "RISK", "TRIGGER", "ROADMAP"]), id: z.uuid() }).parse(raw);
    const workspaceId = context.workspaceId;
    const roadmap = await options.database.roadmap.findFirst({ where: { workspaceId, id: input.roadmapId }, select: { id: true } }) ?? notFound();
    const taskIds = input.entityType === "INITIATIVE" ? (await options.database.roadmapTask.findMany({ where: { workspaceId, initiativeId: input.id }, select: { id: true } })).map((row) => row.id) : [];
    const criterionIds = input.entityType === "MILESTONE" ? (await options.database.roadmapMilestoneCriterion.findMany({ where: { workspaceId, milestoneId: input.id }, select: { id: true } })).map((row) => row.id) : [];
    const entityIds = input.entityType === "ROADMAP" ? undefined : [input.id, ...taskIds, ...criterionIds];
    const [events, checkins] = await Promise.all([
      options.database.roadmapEvent.findMany({ where: { workspaceId, roadmapId: roadmap.id, ...(entityIds ? { entityId: { in: entityIds } } : {}) }, orderBy: { sequence: "desc" }, take: 200 }),
      options.database.roadmapCheckin.findMany({ where: { workspaceId, roadmapId: roadmap.id, entityId: input.id }, orderBy: { createdAt: "desc" }, take: 100 }),
    ]);
    const names = await actorNames(workspaceId, [...events.map((row) => row.actorId), ...checkins.map((row) => row.actorId)]);
    return {
      events: events.map((row) => ({ id: row.id, sequence: row.sequence, entityType: row.entityType, entityLabel: entityTypeLabels[row.entityType as RoadmapEntityType] ?? row.entityType, entityCode: row.entityCode, action: row.action, diff: row.diff, afterApproval: row.afterApproval, by: names.get(row.actorId) ?? "—", at: row.at.toISOString() })),
      checkins: checkins.map((row) => ({ id: row.id, note: row.note, statusFrom: row.statusFrom, statusTo: row.statusTo, progressFrom: row.progressFrom, progressTo: row.progressTo, evidenceUrl: row.evidenceUrl, by: names.get(row.actorId) ?? "—", at: row.createdAt.toISOString() })),
    };
  }

  // -------------------------------------------------------------------------------------------------------
  // Escrita
  // -------------------------------------------------------------------------------------------------------
  async function event(ctx: WriteContext, entityType: RoadmapEntityType, entityId: string, entityCode: string | null, action: string, diff: unknown) {
    ctx.sequence += 1;
    const idempotencyKey = ctx.written === 0 ? ctx.key : `${ctx.key}:${ctx.written + 1}`;
    ctx.written += 1;
    await ctx.tx.roadmapEvent.create({ data: { workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, sequence: ctx.sequence, entityType, entityId, entityCode, action, diff: json(diff), afterApproval: ctx.afterApproval, actorId: ctx.context.actorId, idempotencyKey, at: ctx.now } });
  }

  async function findEntity(ctx: WriteContext, type: RoadmapEntityType, id: string, label = entityTypeLabels[type]) {
    const where = type === "ROADMAP" ? { workspaceId: ctx.roadmap.workspaceId, id } : { workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, id };
    return (await delegate(ctx.tx, type).findFirst({ where })) ?? notFound(label);
  }

  async function assertReferences(ctx: WriteContext, type: RoadmapEntityType, merged: Record<string, unknown>) {
    const check = async (refType: RoadmapEntityType, id: unknown) => { if (typeof id === "string") { const row = await findEntity(ctx, refType, id); if (row.archivedAt) invalid(`${entityTypeLabels[refType]} arquivado não pode ser usado.`); } };
    if ("objectiveId" in merged && (type === "INITIATIVE" || type === "KPI")) await check("OBJECTIVE", merged.objectiveId);
    if (type === "TASK") await check("INITIATIVE", merged.initiativeId);
    if (type === "CRITERION") { await check("MILESTONE", merged.milestoneId); if (merged.kpiId) await check("KPI", merged.kpiId); }
    if (type === "INITIATIVE" && typeof merged.area === "string") {
      const area = await ctx.tx.roadmapArea.findFirst({ where: { workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, code: merged.area, archivedAt: null }, select: { id: true } });
      if (!area) invalid("Área não existe neste roadmap.");
    }
    if (type === "INITIATIVE" && merged.status === "BLOQUEADO" && !String(merged.blocker ?? "").trim()) invalid("Para marcar como Bloqueado, diga o que está bloqueando.", "ROADMAP_BLOCKER_REQUIRED");
    for (const [start, end] of [["startDate", "endDate"], ["periodStart", "periodEnd"]] as const) {
      const from = merged[start] instanceof Date ? dateOnly(merged[start] as Date) : merged[start];
      const to = merged[end] instanceof Date ? dateOnly(merged[end] as Date) : merged[end];
      if (typeof from === "string" && typeof to === "string" && to < from) invalid("A data final precisa ser igual ou depois da inicial.");
    }
  }

  /** Atualiza uma entidade e grava um evento com o diff (antes → depois). */
  async function updateEntity(ctx: WriteContext, type: RoadmapEntityType, id: string, rawPatch: unknown, action = "UPDATED") {
    const patch = entityPatchSchemas[type].parse(rawPatch) as Record<string, unknown>;
    const before = await findEntity(ctx, type, id);
    if (before.archivedAt) invalid(`${entityTypeLabels[type]} arquivado: restaure antes de editar.`);
    const merged = { ...before, ...patch };
    await assertReferences(ctx, type, merged);
    const diff = diffOf(before, patch);
    if (!Object.keys(diff).length) return { changed: false, before };
    const data: Record<string, unknown> = Object.fromEntries(Object.keys(diff).map((field) => [field, toDb(field, patch[field])]));
    if (type === "TASK" && "done" in diff) data.doneAt = patch.done ? ctx.now : null;
    if (type === "DECISION" && "status" in diff) { data.decidedAt = patch.status === "ABERTA" ? null : ctx.now; data.decidedByActorId = patch.status === "ABERTA" ? null : ctx.context.actorId; }
    if (type === "TRIGGER" && ("state" in diff || "stateNote" in diff)) data.stateUpdatedAt = ctx.now;
    if (actorTracked.has(type)) data.updatedByActorId = ctx.context.actorId;
    await delegate(ctx.tx, type).update({ where: { id }, data });
    await event(ctx, type, id, (before.code as string | undefined) ?? (type === "TASK" ? String(before.title).slice(0, 60) : null), action, diff);
    return { changed: true, before };
  }

  async function nextCode(ctx: WriteContext, type: RoadmapEntityType) {
    const prefix = codePrefixes[type];
    if (!prefix) return null;
    const rows = await delegate(ctx.tx, type).findMany({ where: { workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id }, select: { code: true } });
    const numbers = rows.map((row) => Number(String(row.code).slice(prefix.length))).filter((value) => Number.isInteger(value));
    const next = (numbers.length ? Math.max(...numbers) : 0) + 1;
    const pad = ["T", "K", "D-"].includes(prefix) ? 2 : 1;
    return `${prefix}${String(next).padStart(pad, "0")}`;
  }

  async function createEntity(ctx: WriteContext, type: RoadmapEntityType, raw: unknown) {
    const data = entityPatchSchemas[type].parse(raw) as Record<string, unknown>;
    for (const field of entityCreateRequired[type] ?? []) if (data[field] === undefined || data[field] === null || data[field] === "") invalid(`Campo obrigatório: ${field}.`);
    const defaults: Partial<Record<RoadmapEntityType, Record<string, unknown>>> = {
      INITIATIVE: { priority: 3, progressBps: 0, critical: false },
      KPI: { sourcePeriod: "CURRENT_MONTH", featured: false },
      MILESTONE: { status: "PENDENTE" }, DECISION: { status: "ABERTA" }, RISK: { status: "ABERTO" }, TRIGGER: { state: "SEM_BASE" },
    };
    const merged: Record<string, unknown> = { ...defaults[type], ...data };
    if (codePrefixes[type] && !merged.code) merged.code = await nextCode(ctx, type);
    await assertReferences(ctx, type, merged);
    if (merged.sortOrder === undefined) {
      const scope = type === "TASK" ? { initiativeId: merged.initiativeId } : type === "CRITERION" ? { milestoneId: merged.milestoneId } : {};
      const max = await delegate(ctx.tx, type).aggregate({ where: { workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, ...scope }, _max: { sortOrder: true } });
      merged.sortOrder = (max._max.sortOrder ?? -1) + 1;
    }
    const dbData: Record<string, unknown> = Object.fromEntries(Object.entries(merged).map(([field, value]) => [field, toDb(field, value)]));
    if (type === "TASK" && merged.done) dbData.doneAt = ctx.now;
    if (actorTracked.has(type)) { dbData.createdByActorId = ctx.context.actorId; dbData.updatedByActorId = ctx.context.actorId; }
    const created = await delegate(ctx.tx, type).create({ data: { ...dbData, workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id } });
    await event(ctx, type, created.id, (created.code as string | undefined) ?? (type === "TASK" ? String(created.title).slice(0, 60) : null), "CREATED", diffOf(null, merged));
    return created;
  }

  const linkTables: Readonly<Record<LinkKind, { from: RoadmapEntityType; to: RoadmapEntityType; model: string; fromField: string; toField: string }>> = {
    INITIATIVE_KPIS: { from: "INITIATIVE", to: "KPI", model: "roadmapInitiativeKpi", fromField: "initiativeId", toField: "kpiId" },
    INITIATIVE_DEPENDENCIES: { from: "INITIATIVE", to: "INITIATIVE", model: "roadmapInitiativeDependency", fromField: "initiativeId", toField: "dependsOnId" },
    DECISION_INITIATIVES: { from: "DECISION", to: "INITIATIVE", model: "roadmapDecisionLink", fromField: "decisionId", toField: "initiativeId" },
    DECISION_OBJECTIVES: { from: "DECISION", to: "OBJECTIVE", model: "roadmapDecisionLink", fromField: "decisionId", toField: "objectiveId" },
    RISK_OBJECTIVES: { from: "RISK", to: "OBJECTIVE", model: "roadmapRiskObjective", fromField: "riskId", toField: "objectiveId" },
    TRIGGER_KPIS: { from: "TRIGGER", to: "KPI", model: "roadmapTriggerKpi", fromField: "triggerId", toField: "kpiId" },
  };

  async function setLinks(ctx: WriteContext, kind: LinkKind, id: string, targetIds: readonly string[]) {
    const spec = linkTables[kind];
    const from = await findEntity(ctx, spec.from, id);
    const targets = [...new Set(targetIds)];
    if (kind === "INITIATIVE_DEPENDENCIES" && targets.includes(id)) invalid("Uma iniciativa não pode depender dela mesma.");
    const codes = new Map<string, string>();
    for (const target of targets) codes.set(target, String((await findEntity(ctx, spec.to, target)).code));
    const table = (ctx.tx as unknown as Record<string, { findMany(args: unknown): Promise<Record<string, string>[]>; deleteMany(args: unknown): Promise<unknown>; createMany(args: unknown): Promise<unknown> }>)[spec.model]!;
    const where = { workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, [spec.fromField]: id, [spec.toField]: { not: null } };
    const existing = await table.findMany({ where });
    const beforeIds = existing.map((row) => row[spec.toField]!);
    const beforeCodes = await Promise.all(beforeIds.map(async (target) => String((await delegate(ctx.tx, spec.to).findFirst({ where: { id: target } }))?.code ?? target)));
    await table.deleteMany({ where });
    if (targets.length) await table.createMany({ data: targets.map((target) => ({ workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, [spec.fromField]: id, [spec.toField]: target })) });
    const after = targets.map((target) => codes.get(target)!);
    if (JSON.stringify([...beforeCodes].sort()) === JSON.stringify([...after].sort())) return;
    await event(ctx, spec.from, id, String(from.code ?? ""), "LINKS_UPDATED", { [kind]: { before: beforeCodes.sort(), after: [...after].sort() } });
  }

  async function snapshotPayload(tx: Tx | PrismaClient, workspaceId: string, roadmapId: string) {
    const full = await (tx as PrismaClient).roadmap.findFirst({ where: { workspaceId, id: roadmapId }, include }) ?? notFound();
    return { document: toDocument(full), revision: full.revision, status: full.status };
  }

  async function freeze(ctx: WriteContext, kind: "MANUAL" | "APROVACAO", label: string) {
    const payload = await snapshotPayload(ctx.tx, ctx.roadmap.workspaceId, ctx.roadmap.id);
    const snapshot = await ctx.tx.roadmapSnapshot.create({ data: { workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, kind, label, payload: json(payload), actorId: ctx.context.actorId, idempotencyKey: `${ctx.key}:snapshot`, takenAt: ctx.now } });
    return snapshot;
  }

  const permissionFor = (action: RoadmapCommand["action"]) => action === "APPROVE" || action === "IMPORT" ? PermissionKeys.ROADMAP_APPROVE : PermissionKeys.ROADMAP_MANAGE;

  async function command(context: AuthenticatedContext, raw: unknown) {
    const input = roadmapCommandSchema.parse(raw);
    await options.authorization.assertAuthorized(context, permissionFor(input.action), resource(context.workspaceId));
    if (input.action === "IMPORT") return importDocument(context, input.document, input.idempotencyKey);
    const workspaceId = context.workspaceId;
    try {
      return await options.database.$transaction(async (tx) => {
        const roadmap = await tx.roadmap.findFirst({ where: { workspaceId, id: input.roadmapId }, select: { id: true, workspaceId: true, status: true, revision: true, key: true, version: true, approvedAt: true } }) ?? notFound();
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`roadmap:${roadmap.id}`}))`;
        const replay = await tx.roadmapEvent.findFirst({ where: { workspaceId, idempotencyKey: input.idempotencyKey }, select: { id: true } });
        if (replay) return { replayed: true, revision: roadmap.revision };
        if (roadmap.status === "RETIRED") invalid("Versão retirada não aceita mudanças.");
        if ("expectedRevision" in input && input.expectedRevision !== roadmap.revision) conflict();
        const sequence = (await tx.roadmapEvent.aggregate({ where: { workspaceId, roadmapId: roadmap.id }, _max: { sequence: true } }))._max.sequence ?? 0;
        const ctx: WriteContext = { tx, context, roadmap, key: input.idempotencyKey, sequence, written: 0, afterApproval: roadmap.status === "APPROVED", now: options.now() };
        const result = await handle(ctx, input);
        let revision = roadmap.revision;
        if (ctx.written > 0 && input.action !== "SNAPSHOT") {
          const bumped = await tx.roadmap.updateMany({ where: { workspaceId, id: roadmap.id, revision: roadmap.revision }, data: { revision: { increment: 1 }, updatedByActorId: context.actorId } });
          if (bumped.count !== 1) conflict();
          revision += 1;
        }
        if (ctx.written > 0) await tx.auditLog.create({ data: { workspaceId, actorId: context.actorId, action: `roadmap.${input.action.toLowerCase()}`, entityType: "Roadmap", entityId: roadmap.id, changes: json({ action: input.action, events: ctx.written }), metadata: { idempotencyKey: input.idempotencyKey } } });
        return { replayed: false, revision, changed: ctx.written > 0, ...result };
      }, { timeout: 30_000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") invalid("Já existe um item com esse código neste roadmap.", "ROADMAP_DUPLICATE_CODE", 409);
      throw error;
    }
  }

  async function handle(ctx: WriteContext, input: Exclude<RoadmapCommand, { action: "IMPORT" }>): Promise<Record<string, unknown>> {
    switch (input.action) {
      case "UPDATE": {
        if (input.entityType === "ROADMAP" && input.id !== ctx.roadmap.id) notFound();
        await updateEntity(ctx, input.entityType, input.id, input.patch);
        return {};
      }
      case "CREATE": {
        const created = await createEntity(ctx, input.entityType, input.data);
        return { id: created.id, code: created.code ?? null };
      }
      case "ARCHIVE": {
        const before = await findEntity(ctx, input.entityType, input.id);
        if (before.archivedAt) return {};
        await delegate(ctx.tx, input.entityType).update({ where: { id: input.id }, data: { archivedAt: ctx.now, ...(actorTracked.has(input.entityType) ? { updatedByActorId: ctx.context.actorId } : {}) } });
        await event(ctx, input.entityType, input.id, (before.code as string | undefined) ?? (input.entityType === "TASK" ? String(before.title).slice(0, 60) : null), "ARCHIVED", { archivedAt: { before: null, after: ctx.now.toISOString() } });
        return {};
      }
      case "SET_LINKS": await setLinks(ctx, input.kind, input.id, input.targetIds); return {};
      case "REORDER_TASKS": {
        const initiative = await findEntity(ctx, "INITIATIVE", input.initiativeId);
        const tasks = await ctx.tx.roadmapTask.findMany({ where: { workspaceId: ctx.roadmap.workspaceId, initiativeId: input.initiativeId, archivedAt: null }, orderBy: { sortOrder: "asc" }, select: { id: true, title: true } });
        const known = new Set(tasks.map((task) => task.id));
        if (input.taskIds.length !== tasks.length || input.taskIds.some((id) => !known.has(id))) invalid("Envie todas as tarefas da iniciativa na nova ordem.");
        if (input.taskIds.every((id, index) => tasks[index]!.id === id)) return {};
        for (const [index, id] of input.taskIds.entries()) await ctx.tx.roadmapTask.update({ where: { id }, data: { sortOrder: index, updatedByActorId: ctx.context.actorId } });
        const title = new Map(tasks.map((task) => [task.id, task.title]));
        await event(ctx, "INITIATIVE", initiative.id, String(initiative.code), "TASKS_REORDERED", { tasks: { before: tasks.map((task) => task.title), after: input.taskIds.map((id) => title.get(id)) } });
        return {};
      }
      case "CHECKIN": {
        const before = await findEntity(ctx, "INITIATIVE", input.initiativeId);
        const patch: Record<string, unknown> = {};
        if (input.statusTo && input.statusTo !== before.status) patch.status = input.statusTo;
        if (input.progressTo !== undefined && input.progressTo !== before.progressBps) patch.progressBps = input.progressTo;
        if (input.blocker !== undefined) patch.blocker = input.blocker;
        if (input.nextStep !== undefined) patch.nextStep = input.nextStep;
        const merged = { ...before, ...patch };
        if (merged.status === "BLOQUEADO" && !String(merged.blocker ?? "").trim()) invalid("Para marcar como Bloqueado, diga o que está bloqueando.", "ROADMAP_BLOCKER_REQUIRED");
        await ctx.tx.roadmapCheckin.create({ data: {
          workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, entityType: "INITIATIVE", entityId: before.id, note: input.note,
          statusFrom: patch.status ? String(before.status) : null, statusTo: (patch.status as string | undefined) ?? null,
          progressFrom: patch.progressBps !== undefined ? Number(before.progressBps) : null, progressTo: (patch.progressBps as number | undefined) ?? null,
          evidenceUrl: input.evidenceUrl ?? null, actorId: ctx.context.actorId, idempotencyKey: ctx.key, createdAt: ctx.now,
        } });
        const diff = diffOf(before, patch);
        await ctx.tx.roadmapInitiative.update({ where: { id: before.id }, data: { ...Object.fromEntries(Object.keys(diff).map((field) => [field, toDb(field, patch[field])])), lastCheckinAt: ctx.now, updatedByActorId: ctx.context.actorId } });
        await event(ctx, "INITIATIVE", before.id, String(before.code), "CHECKIN", { ...diff, note: { before: null, after: input.note } });
        return {};
      }
      case "ADD_READING": {
        const kpi = await findEntity(ctx, "KPI", input.kpiId);
        if (kpi.archivedAt) invalid("KPI arquivado.");
        if (kpi.unit === "BOOLEAN" && input.value !== 0 && input.value !== 1) invalid("Para metas sim/não, lance 1 (sim) ou 0 (não).");
        await ctx.tx.roadmapKpiReading.create({ data: { workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, kpiId: kpi.id, value: BigInt(input.value), measuredAt: toDate(input.measuredAt)!, periodLabel: input.periodLabel ?? null, source: input.source ?? null, note: input.note ?? null, evidenceUrl: input.evidenceUrl ?? null, actorId: ctx.context.actorId, idempotencyKey: ctx.key, createdAt: ctx.now } });
        await event(ctx, "KPI", kpi.id, String(kpi.code), "READING", { value: { before: null, after: input.value }, measuredAt: { before: null, after: input.measuredAt }, ...(input.note ? { note: { before: null, after: input.note } } : {}) });
        return {};
      }
      case "REVIEW_MILESTONE": {
        const milestone = await findEntity(ctx, "MILESTONE", input.milestoneId);
        const criteria = await ctx.tx.roadmapMilestoneCriterion.findMany({ where: { workspaceId: ctx.roadmap.workspaceId, milestoneId: milestone.id } });
        const criteriaDiff: Record<string, unknown> = {};
        for (const change of input.criteria) {
          const criterion = criteria.find((item) => item.id === change.id) ?? notFound("Critério");
          if (criterion.met === change.met && (change.metNote === undefined || criterion.metNote === change.metNote)) continue;
          await ctx.tx.roadmapMilestoneCriterion.update({ where: { id: criterion.id }, data: { met: change.met, ...(change.metNote !== undefined ? { metNote: change.metNote } : {}) } });
          criteriaDiff[criterion.text.slice(0, 80)] = { before: criterion.met, after: change.met };
        }
        const diff = diffOf(milestone, { status: input.status, reviewNote: input.reviewNote });
        await ctx.tx.roadmapMilestone.update({ where: { id: milestone.id }, data: { status: input.status, reviewNote: input.reviewNote, reviewedAt: ctx.now, reviewedByActorId: ctx.context.actorId, updatedByActorId: ctx.context.actorId } });
        await ctx.tx.roadmapCheckin.create({ data: { workspaceId: ctx.roadmap.workspaceId, roadmapId: ctx.roadmap.id, entityType: "MILESTONE", entityId: milestone.id, note: input.reviewNote, statusFrom: String(milestone.status), statusTo: input.status, actorId: ctx.context.actorId, idempotencyKey: ctx.key, createdAt: ctx.now } });
        await event(ctx, "MILESTONE", milestone.id, String(milestone.code), "REVIEWED", { ...diff, ...(Object.keys(criteriaDiff).length ? { criteria: criteriaDiff } : {}) });
        return {};
      }
      case "DECIDE": {
        const decision = await findEntity(ctx, "DECISION", input.decisionId);
        await updateEntity(ctx, "DECISION", decision.id, { status: input.status, outcome: input.outcome }, input.status === "DECIDIDA" ? "DECIDED" : "CANCELLED");
        for (const effect of input.effects) {
          const patch = Object.fromEntries(Object.entries({ status: effect.status, horizon: effect.horizon, blocker: effect.blocker }).filter(([, value]) => value !== undefined));
          if (Object.keys(patch).length) await updateEntity(ctx, "INITIATIVE", effect.initiativeId, patch, `DECISION_EFFECT:${String(decision.code)}`);
        }
        return {};
      }
      case "SET_TRIGGER_STATE": await updateEntity(ctx, "TRIGGER", input.triggerId, { state: input.state, stateNote: input.stateNote }, "STATE_SET"); return {};
      case "APPROVE": {
        const before = { status: ctx.roadmap.status };
        ctx.afterApproval = false;
        await ctx.tx.roadmap.update({ where: { id: ctx.roadmap.id }, data: { status: "APPROVED", approvedAt: ctx.now, approvedByActorId: ctx.context.actorId, updatedByActorId: ctx.context.actorId } });
        const snapshot = await freeze(ctx, "APROVACAO", `Aprovação v${ctx.roadmap.version} em ${workspaceDateAt(ctx.now, "America/Sao_Paulo")}`);
        await event(ctx, "ROADMAP", ctx.roadmap.id, `${ctx.roadmap.key}:v${ctx.roadmap.version}`, "APPROVED", { status: { before: before.status, after: "APPROVED" }, snapshotId: { before: null, after: snapshot.id }, ...(input.note ? { note: { before: null, after: input.note } } : {}) });
        return { snapshotId: snapshot.id };
      }
      case "SNAPSHOT": {
        const snapshot = await freeze(ctx, "MANUAL", input.label);
        await event(ctx, "ROADMAP", ctx.roadmap.id, `${ctx.roadmap.key}:v${ctx.roadmap.version}`, "SNAPSHOT", { snapshot: { before: null, after: input.label } });
        return { snapshotId: snapshot.id };
      }
    }
  }

  async function importDocument(context: AuthenticatedContext, raw: unknown, idempotencyKey: string) {
    const parsed = roadmapDocumentSchema.safeParse(raw);
    if (!parsed.success) invalid(`JSON inválido: ${parsed.error.issues.slice(0, 3).map((issue) => `${issue.path.join(".") || "documento"}: ${issue.message}`).join("; ")}`, "ROADMAP_IMPORT_INVALID");
    const doc = normalizeRoadmapDocument(parsed.data);
    return options.database.$transaction(async (tx) => {
      const existing = await tx.roadmap.findFirst({ where: { workspaceId: context.workspaceId, idempotencyKey: `import:${idempotencyKey}` }, select: { id: true, version: true } });
      if (existing) return { replayed: true, roadmapId: existing.id, version: existing.version };
      const max = await tx.roadmap.aggregate({ where: { workspaceId: context.workspaceId, key: doc.key }, _max: { version: true } });
      const version = (max._max.version ?? 0) + 1;
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT roadmap_import_document(${context.workspaceId}::uuid, ${context.actorId}::uuid, ${JSON.stringify(doc)}::jsonb, ${version}::int, ${`import:${idempotencyKey}`}) AS id`;
      const id = rows[0]!.id;
      await tx.auditLog.create({ data: { workspaceId: context.workspaceId, actorId: context.actorId, action: "roadmap.import", entityType: "Roadmap", entityId: id, changes: json({ key: doc.key, version }), metadata: { idempotencyKey } } });
      return { replayed: false, roadmapId: id, version };
    }, { timeout: 30_000 });
  }

  async function exportDocument(context: AuthenticatedContext, raw: unknown) {
    await options.authorization.assertAuthorized(context, PermissionKeys.ROADMAP_READ, resource(context.workspaceId));
    const query = roadmapQuerySchema.extend({ roadmapId: z.uuid().optional() }).parse(raw ?? {});
    const found = query.roadmapId ? { id: query.roadmapId } : await resolveRoadmap(context.workspaceId, query.key, query.version);
    if (!found) notFound();
    return toDocument(await loadFull(context.workspaceId, found.id));
  }

  /** Compara o roadmap atual com um snapshot: o que entrou, saiu e mudou, por código. */
  async function compare(context: AuthenticatedContext, raw: unknown) {
    await options.authorization.assertAuthorized(context, PermissionKeys.ROADMAP_READ, resource(context.workspaceId));
    const input = z.object({ roadmapId: z.uuid(), snapshotId: z.uuid() }).parse(raw);
    const snapshot = await options.database.roadmapSnapshot.findFirst({ where: { workspaceId: context.workspaceId, roadmapId: input.roadmapId, id: input.snapshotId } }) ?? notFound("Snapshot");
    const current = toDocument(await loadFull(context.workspaceId, input.roadmapId));
    const before = (snapshot.payload as { document?: NormalizedRoadmapDocument } | null)?.document;
    if (!before) invalid("Snapshot sem documento.");
    return { snapshot: { id: snapshot.id, kind: snapshot.kind, label: snapshot.label, takenAt: snapshot.takenAt.toISOString() }, changes: diffDocuments(before, current) };
  }

  /** Snapshot automático no 1º dia útil de cada mês (ou no primeiro tique depois dele). Chave roadmapId:auto:AAAA-MM. */
  async function processMonthlySnapshot() {
    const now = options.now();
    const roadmaps = await options.database.roadmap.findMany({ where: { status: { in: ["DRAFT", "APPROVED"] } }, select: { id: true, workspaceId: true, periodStart: true, periodEnd: true } });
    for (const roadmap of roadmaps) {
      const workspace = await options.database.workspace.findUnique({ where: { id: roadmap.workspaceId }, select: { timeZone: true } });
      const today = workspaceDateAt(now, workspace?.timeZone ?? "America/Sao_Paulo");
      if (today < dateOnly(roadmap.periodStart)! || today > dateOnly(roadmap.periodEnd)!) continue;
      if (!isOnOrAfterFirstBusinessDay(today)) continue;
      const idempotencyKey = `${roadmap.id}:auto:${today.slice(0, 7)}`;
      if (await options.database.roadmapSnapshot.findUnique({ where: { workspaceId_idempotencyKey: { workspaceId: roadmap.workspaceId, idempotencyKey } }, select: { id: true } })) continue;
      const actor = await options.database.actor.findFirst({ where: { workspaceId: roadmap.workspaceId, type: "SYSTEM" }, orderBy: { createdAt: "asc" }, select: { id: true } });
      if (!actor) continue;
      const payload = await snapshotPayload(options.database, roadmap.workspaceId, roadmap.id);
      try {
        await options.database.roadmapSnapshot.create({ data: { workspaceId: roadmap.workspaceId, roadmapId: roadmap.id, kind: "AUTO_MENSAL", label: `Automático de ${today.slice(5, 7)}/${today.slice(0, 4)}`, payload: json(payload), actorId: actor.id, idempotencyKey, takenAt: now } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
        throw error;
      }
      return { status: "SUCCEEDED" as const };
    }
    return { status: "IDLE" as const };
  }

  // -------------------------------------------------------------------------------------------------------
  // Leitura para os agentes (MCP): só números agregados, nada de lead.
  // -------------------------------------------------------------------------------------------------------
  type Screen = Extract<Awaited<ReturnType<typeof screen>>, { empty: false }>;
  async function loaded(context: AuthenticatedContext, raw: unknown = {}) {
    const data = await screen(context, raw);
    if (data.empty) notFound();
    return data as Screen;
  }

  async function mcpSummary(context: AuthenticatedContext, raw: unknown = {}) {
    const data = await loaded(context, raw);
    const kpi = (id: string) => data.kpis.find((item) => item.id === id)!;
    const next = data.milestones.find((item) => item.id === data.nextMilestoneId) ?? null;
    return {
      roadmap: { key: data.roadmap.key, version: data.roadmap.version, title: data.roadmap.title, status: data.roadmap.statusLabel, approvedDate: data.roadmap.approvedDate, vision: data.roadmap.vision, changesSinceApproval: data.roadmap.changesSinceApproval, today: data.today },
      objectives: data.objectives.map((item) => ({ code: item.code, title: item.title, why: item.problem, progressPercent: item.progressBps === null ? null : item.progressBps / 100, health: { correrAtras: item.healthCounts.RED, atencao: item.healthCounts.YELLOW, noCaminho: item.healthCounts.GREEN }, nextMilestone: item.nextMilestone?.code ?? null })),
      kpis: data.kpis.map((item) => ({ code: item.code, objective: item.objectiveCode, label: item.label, unit: item.unit, direction: item.direction, current: item.current.value, state: item.current.state, note: item.current.note ?? null, period: item.current.periodLabel, source: item.current.sourceLabel, baseline: item.baselineValue, target: item.targetValue, targetDate: item.targetDate, expectedToday: item.evaluation.expected, status: item.evaluation.tone })),
      initiativesByStatus: Object.fromEntries(Object.entries(data.charts.statusCounts).filter(([, count]) => count > 0).map(([status, count]) => [initiativeStatusMeta[status as InitiativeStatus].label, count])),
      initiativesByHorizon: Object.fromEntries(data.horizons.map((horizon) => [horizon.label, data.initiatives.filter((item) => item.horizon === horizon.code).length])),
      initiativesByHealth: Object.fromEntries((["RED", "YELLOW", "GREEN", "NO_DATE", "DONE"] as const).map((health) => [healthLabels[health], data.initiatives.filter((item) => item.health === health).length])),
      weeklyFocus: data.focus.map((id) => { const item = data.initiatives.find((entry) => entry.id === id)!; return { code: item.code, title: item.title, status: initiativeStatusMeta[item.status].label, owner: item.ownerLabel, endDate: item.endDate, nextStep: item.nextStep }; }),
      catchUp: data.catchUp.initiatives.map((id) => { const item = data.initiatives.find((entry) => entry.id === id)!; return { code: item.code, title: item.title, reasons: item.healthReasons }; }),
      nextMilestone: next ? { code: next.code, title: next.title, date: next.date, daysLeft: next.daysLeft, criteria: next.criteria.map((item) => ({ text: item.text, met: item.met, auto: item.auto })), ifMissed: next.ifMissed } : null,
      openDecisions: data.decisions.filter((item) => item.status === "ABERTA").map((item) => ({ code: item.code, title: item.title, owner: item.ownerLabel, dueDate: item.dueDate, overdue: item.overdue })),
      featuredKpis: data.kpis.filter((item) => item.featured).map((item) => kpi(item.id).code),
    };
  }

  async function mcpInitiatives(context: AuthenticatedContext, filters: Readonly<{ objective?: string | undefined; area?: string | undefined; status?: string | undefined; horizon?: string | undefined; health?: string | undefined; owner?: string | undefined; page: number; pageSize: number }>) {
    const data = await loaded(context);
    const owner = filters.owner?.toLowerCase();
    const rows = data.initiatives.filter((item) => (!filters.objective || item.objectiveCode === filters.objective) && (!filters.area || item.area === filters.area) && (!filters.status || item.status === filters.status)
      && (!filters.horizon || item.horizon === filters.horizon) && (!filters.health || item.health === filters.health) && (!owner || (item.ownerLabel ?? "").toLowerCase().includes(owner)));
    const page = rows.slice((filters.page - 1) * filters.pageSize, filters.page * filters.pageSize);
    return {
      total: rows.length, page: filters.page, pageSize: filters.pageSize,
      items: page.map((item) => ({ code: item.code, title: item.title, objective: item.objectiveCode, area: item.area, status: item.status, statusLabel: initiativeStatusMeta[item.status].label, horizon: item.horizon, startDate: item.startDate, endDate: item.endDate, when: item.whenLabel, owner: item.ownerLabel, priority: item.priority, critical: item.critical, progressPercent: item.progressBps / 100, health: item.health, healthReasons: item.healthReasons, nextStep: item.nextStep, blocker: item.blocker, proposedBy: item.proposedBy })),
    };
  }

  async function mcpInitiative(context: AuthenticatedContext, code: string) {
    const data = await loaded(context);
    const found = data.initiatives.find((item) => item.code.toLowerCase() === code.trim().toLowerCase()) ?? notFound("Iniciativa");
    const detail = await item(context, { roadmapId: data.roadmap.id, entityType: "INITIATIVE", id: found.id });
    const code2 = (id: string) => data.initiatives.find((entry) => entry.id === id)?.code ?? id;
    return {
      ...found, statusLabel: initiativeStatusMeta[found.status].label, objective: data.objectives.find((item) => item.id === found.objectiveId)?.title ?? null,
      kpis: found.kpiIds.map((id) => { const kpi = data.kpis.find((item) => item.id === id)!; return { code: kpi.code, label: kpi.label, current: kpi.current.value, state: kpi.current.state, target: kpi.targetValue, status: kpi.evaluation.tone }; }),
      dependsOn: found.dependsOnIds.map(code2), decisions: found.decisionIds.map((id) => data.decisions.find((item) => item.id === id)?.code ?? id),
      checkins: detail.checkins, history: detail.events,
    };
  }

  async function mcpMilestones(context: AuthenticatedContext) {
    const data = await loaded(context);
    return { today: data.today, milestones: data.milestones.map((item) => ({ code: item.code, title: item.title, date: item.date, daysLeft: item.daysLeft, status: item.status, reviewNote: item.reviewNote, reviewedAt: item.reviewedAt, ifMissed: item.ifMissed, criteria: item.criteria.map((criterion) => ({ text: criterion.text, kpi: criterion.kpiCode, met: criterion.met, auto: criterion.auto })) })) };
  }

  return Object.freeze({ screen, item, command, exportDocument, compare, processMonthlySnapshot, mcpSummary, mcpInitiatives, mcpInitiative, mcpMilestones });
}

/** 1º dia útil do mês (seg–sex) já chegou? Feriados nacionais ficam de fora por simplicidade; o tique seguinte cobre. */
export function isOnOrAfterFirstBusinessDay(today: string) {
  const first = `${today.slice(0, 7)}-01`;
  let day = first;
  for (let index = 0; index < 7; index += 1) {
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) break;
    day = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  }
  return today >= day;
}

/** Documento no formato do Anexo A (normalizado), a partir do banco. É o export e o conteúdo dos snapshots. */
export function toDocument(roadmap: FullRoadmap): NormalizedRoadmapDocument {
  const objectiveCode = new Map(roadmap.objectives.map((item) => [item.id, item.code]));
  const kpiCode = new Map(roadmap.kpis.map((item) => [item.id, item.code]));
  const initiativeCode = new Map(roadmap.initiatives.map((item) => [item.id, item.code]));
  const codes = (list: readonly (string | null | undefined)[]) => list.filter((value): value is string => Boolean(value));
  return {
    key: roadmap.key, version: roadmap.version, title: roadmap.title, status: roadmap.status as NormalizedRoadmapDocument["status"],
    period: { start: dateOnly(roadmap.periodStart)!, end: dateOnly(roadmap.periodEnd)!, focus: roadmap.focusLabel },
    vision: roadmap.vision, sourceNote: roadmap.sourceNote, growthPlanKey: null,
    horizons: roadmap.horizons.map((item) => ({ code: item.code as HorizonCode, label: item.label, start: dateOnly(item.startDate), end: dateOnly(item.endDate), meaning: item.meaning })),
    areas: roadmap.areas.length ? roadmap.areas.map((item) => ({ code: item.code, label: item.label, color: item.color })) : [...defaultAreas],
    objectives: roadmap.objectives.map((item) => ({ code: item.code, emoji: item.emoji, title: item.title, problem: item.problem, color: item.color, owner: item.ownerLabel })),
    kpis: roadmap.kpis.map((item) => ({
      code: item.code, objective: objectiveCode.get(item.objectiveId) ?? "", label: item.label, unit: item.unit as KpiUnit, direction: item.direction as KpiDirection, source: item.source as KpiSource,
      sourceRef: item.sourceRef, sourcePeriod: item.sourcePeriod as KpiSourcePeriod, baseline: num(item.baselineValue), baselineSource: item.baselineSource, baselineDate: dateOnly(item.baselineDate),
      target: num(item.targetValue), targetDate: dateOnly(item.targetDate), featured: item.featured,
      targets: roadmap.kpiTargets.filter((target) => target.kpiId === item.id).map((target) => ({ month: target.month, value: Number(target.targetValue) })),
    })),
    initiatives: roadmap.initiatives.map((item) => ({
      code: item.code, title: item.title, objective: objectiveCode.get(item.objectiveId) ?? "", area: item.area, status: item.status as InitiativeStatus, horizon: item.horizon as HorizonCode,
      startDate: dateOnly(item.startDate), endDate: dateOnly(item.endDate), owner: item.ownerLabel, currentState: item.currentState, why: item.why, nextStep: item.nextStep, whenLabel: item.whenLabel,
      impact: num(item.impact), effort: num(item.effort), critical: item.critical, priority: item.priority, blocker: item.blocker, proposedBy: item.proposedBy,
      confidence: item.confidence as "ALTA" | "MEDIA" | "BAIXA" | null, progressBps: item.progressBps,
      kpis: codes(roadmap.initiativeKpis.filter((link) => link.initiativeId === item.id).map((link) => kpiCode.get(link.kpiId))),
      dependsOn: codes(roadmap.dependencies.filter((link) => link.initiativeId === item.id).map((link) => initiativeCode.get(link.dependsOnId))),
      tasks: roadmap.tasks.filter((task) => task.initiativeId === item.id).map((task) => ({ title: task.title, done: task.done, owner: task.ownerLabel, dueDate: dateOnly(task.dueDate) })),
    })),
    milestones: roadmap.milestones.map((item) => ({
      code: item.code, title: item.title, date: dateOnly(item.date)!, ifMissed: item.ifMissed, status: item.status as NormalizedRoadmapDocument["milestones"][number]["status"], reviewNote: item.reviewNote, kpis: [],
      criteria: roadmap.criteria.filter((criterion) => criterion.milestoneId === item.id).map((criterion) => ({ text: criterion.text, kpi: criterion.kpiId ? kpiCode.get(criterion.kpiId) ?? null : null, met: criterion.met, note: criterion.metNote })),
    })),
    decisions: roadmap.decisions.map((item) => ({
      code: item.code, title: item.title, owner: item.ownerLabel, due: dateOnly(item.dueDate), status: item.status as "ABERTA" | "DECIDIDA" | "CANCELADA", outcome: item.outcome,
      initiatives: codes(roadmap.decisionLinks.filter((link) => link.decisionId === item.id && link.initiativeId).map((link) => initiativeCode.get(link.initiativeId!))),
      objectives: codes(roadmap.decisionLinks.filter((link) => link.decisionId === item.id && link.objectiveId).map((link) => objectiveCode.get(link.objectiveId!))),
    })),
    risks: roadmap.risks.map((item) => ({ code: item.code, title: item.title, objectives: codes(roadmap.riskObjectives.filter((link) => link.riskId === item.id).map((link) => objectiveCode.get(link.objectiveId))), severity: item.severity as "ALTA" | "MEDIA" | "BAIXA", likelihood: item.likelihood as "ALTA" | "MEDIA" | "BAIXA" | null, mitigation: item.mitigation, status: item.status as "ABERTO" })),
    triggers: roadmap.triggers.map((item) => ({ code: item.code, front: item.front, accelerate: item.accelerateRule, hold: item.holdRule, kpis: codes(roadmap.triggerKpis.filter((link) => link.triggerId === item.id).map((link) => kpiCode.get(link.kpiId))), state: item.state as "NEUTRO", stateNote: item.stateNote })),
  };
}

/** JSON com chaves ordenadas: o JSONB do snapshot não preserva a ordem das chaves. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value as Record<string, unknown>).sort().filter((key) => (value as Record<string, unknown>)[key] !== undefined).map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key] ?? null)}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}

const collections = ["objectives", "kpis", "initiatives", "milestones", "decisions", "risks", "triggers"] as const;
export type DocumentChange = Readonly<{ collection: string; code: string; change: "ADDED" | "REMOVED" | "CHANGED"; fields: readonly Readonly<{ field: string; before: unknown; after: unknown }>[] }>;

export function diffDocuments(before: NormalizedRoadmapDocument, after: NormalizedRoadmapDocument): DocumentChange[] {
  const changes: DocumentChange[] = [];
  const top = (["title", "vision"] as const).flatMap((field) => stable(before[field]) !== stable(after[field]) ? [{ field, before: before[field] ?? null, after: after[field] ?? null }] : []);
  if (top.length) changes.push({ collection: "roadmap", code: after.key, change: "CHANGED", fields: top });
  for (const collection of collections) {
    const left = new Map((before[collection] as readonly Record<string, unknown>[]).map((item) => [String(item.code), item]));
    const right = new Map((after[collection] as readonly Record<string, unknown>[]).map((item) => [String(item.code), item]));
    for (const [code, item] of right) {
      const previous = left.get(code);
      if (!previous) { changes.push({ collection, code, change: "ADDED", fields: [] }); continue; }
      const fields = [...new Set([...Object.keys(previous), ...Object.keys(item)])].flatMap((field) => {
        const a = stable(previous[field]), b = stable(item[field]);
        return a === b ? [] : [{ field, before: previous[field] ?? null, after: item[field] ?? null }];
      });
      if (fields.length) changes.push({ collection, code, change: "CHANGED", fields });
    }
    for (const code of left.keys()) if (!right.has(code)) changes.push({ collection, code, change: "REMOVED", fields: [] });
  }
  return changes;
}

let singleton: ReturnType<typeof createRoadmapService> | undefined;
export function getRoadmapService() {
  singleton ??= createRoadmapService({ database: getDatabaseClient(), authorization: getAuthorizationService(), now: () => new Date() });
  return singleton;
}
