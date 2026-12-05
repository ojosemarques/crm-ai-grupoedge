import { createHash } from "node:crypto";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys, type PermissionKey } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";
import { workspaceDateAt, workspaceDayRange } from "@/shared/core/time/workspace-time";

import {
  growthPlanActionSchema, growthPlanAssumptionCatalog, growthPlanCentsKeys, growthPlanCountKeys, growthPlanCostLineLabels, growthPlanQuerySchema,
  monthsBetween, parseAssumptions, previousMonth, type GrowthPlanAction, type GrowthPlanAssumptionKey, type GrowthPlanCostLine,
  type GrowthPlanHeadcountRow, type GrowthPlanMonthRow, type GrowthPlanSalaryRow, type StoredAssumption,
} from "../domain/growth-plan-contracts";
import { derivedCacCents, runGrowthPlanEngine } from "../domain/growth-plan-engine";
import { buildForecast, type MonthActuals, type RealRates } from "../domain/growth-plan-forecast";
import { growthPlanLines, targetFor, type GrowthPlanLineKey } from "../domain/growth-plan-lines";
import { attainment, businessDaysInMonth, elapsedBusinessDays, hasValue, monthPhase, paceRatio, ratio, semesterVerdictLabels, type MetricValue } from "../domain/growth-plan-status";
import { mapaAssumptions, mapaSalaryTable, suggestedCostMapping, suggestedCostMappingByName } from "../domain/mapa-s1-2027";
import { actualMethods, createGrowthPlanActualsLoader, monthWindow, type MonthActualsResult } from "./growth-plan-actuals";

type Authorization = ReturnType<typeof getAuthorizationService>;
type Options = Readonly<{ database: PrismaClient; authorization: Authorization; now: () => Date }>;
type Tx = Prisma.TransactionClient;
type PlanWithChildren = Prisma.GrowthPlanGetPayload<{ include: { assumptions: true; months: true; headcount: true; salaries: true } }>;

const SERIALIZABLE_MAX_ATTEMPTS = 4;
const resource = (workspaceId: string, resourceId?: string) => ({ workspaceId, resourceType: "GrowthPlan", ...(resourceId ? { resourceId } : {}) });
function invalid(message: string, code = "INVALID_GROWTH_PLAN", statusCode = 400): never { throw new ApplicationError(message, { code, statusCode, expose: true }); }
function notFound(): never { throw new ApplicationError("Plano de crescimento não encontrado.", { code: "GROWTH_PLAN_NOT_FOUND", statusCode: 404, expose: true }); }
const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as Prisma.InputJsonValue;

async function withSerializableRetry<T>(database: PrismaClient, operation: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 1; attempt <= SERIALIZABLE_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await database.$transaction(operation, { isolationLevel: "Serializable", timeout: 30_000 });
    } catch (error) {
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
      if (!retryable || attempt === SERIALIZABLE_MAX_ATTEMPTS) throw error;
    }
  }
  throw new Error("Limite de tentativas serializáveis atingido.");
}

export function planMonthRows(plan: PlanWithChildren): (GrowthPlanMonthRow & { holidays: readonly string[] })[] {
  return [...plan.months].sort((left, right) => left.month.localeCompare(right.month)).map((row) => ({
    month: row.month, holidays: row.holidays,
    ...Object.fromEntries(growthPlanCountKeys.map((key) => [key, row[key]])),
    ...Object.fromEntries(growthPlanCentsKeys.map((key) => [key, Number(row[key])])),
  }) as unknown as GrowthPlanMonthRow & { holidays: readonly string[] });
}
export const planAssumptionRows = (plan: PlanWithChildren): StoredAssumption[] => plan.assumptions.map((row) => ({ key: row.key, valueKind: row.valueKind, value: row.value, note: row.note }));
export const planHeadcountRows = (plan: PlanWithChildren): GrowthPlanHeadcountRow[] => [...plan.headcount].sort((left, right) => left.month.localeCompare(right.month) || left.role.localeCompare(right.role) || left.startsOn.getTime() - right.startsOn.getTime()).map((row) => ({ month: row.month, role: row.role, level: row.level, count: row.count, monthlySalaryCents: Number(row.monthlySalaryCents), monthlyBonusCents: Number(row.monthlyBonusCents), startsOn: row.startsOn.toISOString().slice(0, 10), note: row.note }));
export const planSalaryRows = (plan: PlanWithChildren): GrowthPlanSalaryRow[] => plan.salaries.map((row) => ({ role: row.role, level: row.level, monthlySalaryCents: Number(row.monthlySalaryCents), monthlyBonusCents: Number(row.monthlyBonusCents), note: row.note }));

function monthData(row: GrowthPlanMonthRow & { holidays?: readonly string[] }) {
  return {
    month: row.month, holidays: [...(row.holidays ?? [])],
    ...Object.fromEntries(growthPlanCountKeys.map((key) => [key, row[key]])),
    ...Object.fromEntries(growthPlanCentsKeys.map((key) => [key, BigInt(Math.round(row[key]))])),
  } as Omit<Prisma.GrowthPlanMonthCreateManyInput, "workspaceId" | "planId">;
}
const headcountData = (row: GrowthPlanHeadcountRow) => ({ month: row.month, role: row.role, level: row.level, count: row.count, monthlySalaryCents: BigInt(row.monthlySalaryCents), monthlyBonusCents: BigInt(row.monthlyBonusCents), startsOn: new Date(`${row.startsOn}T00:00:00Z`), note: row.note ?? null });
const salaryData = (row: GrowthPlanSalaryRow) => ({ role: row.role, level: row.level, monthlySalaryCents: BigInt(row.monthlySalaryCents), monthlyBonusCents: BigInt(row.monthlyBonusCents), note: row.note ?? null });

export function inputsHash(value: unknown) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }

export function createGrowthPlanService(options: Options) {
  async function can(context: AuthenticatedContext, permission: PermissionKey) {
    return (await options.authorization.authorize(context, permission, resource(context.workspaceId))).allowed;
  }
  async function lock(tx: Tx, workspaceId: string, key: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`growth-plan:${workspaceId}:${key}`}))`;
  }
  async function appendEvent(tx: Tx, input: { workspaceId: string; planId: string; type: Prisma.GrowthPlanEventCreateManyInput["type"]; reason: string; actorId: string; idempotencyKey: string; snapshot: unknown }) {
    const sequence = (await tx.growthPlanEvent.aggregate({ where: { workspaceId: input.workspaceId, planId: input.planId }, _max: { sequence: true } }))._max.sequence ?? 0;
    await tx.growthPlanEvent.create({ data: { workspaceId: input.workspaceId, planId: input.planId, sequence: sequence + 1, type: input.type, reason: input.reason, snapshot: json(input.snapshot), actorId: input.actorId, idempotencyKey: input.idempotencyKey, occurredAt: options.now() } });
  }
  async function audit(tx: Tx, context: Pick<AuthenticatedContext, "workspaceId" | "actorId">, action: string, entityId: string, changes: unknown, idempotencyKey: string) {
    await tx.auditLog.create({ data: { workspaceId: context.workspaceId, actorId: context.actorId, action, entityType: "GrowthPlan", entityId, changes: json(changes), metadata: { idempotencyKey } } });
  }
  async function replayed(tx: Tx, workspaceId: string, action: string, idempotencyKey: string) {
    return tx.auditLog.findFirst({ where: { workspaceId, action, metadata: { path: ["idempotencyKey"], equals: idempotencyKey } }, select: { entityId: true } });
  }
  const include = { assumptions: true, months: true, headcount: true, salaries: true } as const;

  async function resolvePlan(workspaceId: string, key?: string, version?: number): Promise<PlanWithChildren | null> {
    if (key && version) return options.database.growthPlan.findFirst({ where: { workspaceId, key, version }, include });
    const where = { workspaceId, ...(key ? { key } : {}) };
    const today = options.now();
    return await options.database.growthPlan.findFirst({ where: { ...where, status: "PUBLISHED", periodEnd: { gt: today } }, orderBy: [{ periodStart: "asc" }, { version: "desc" }], include })
      ?? await options.database.growthPlan.findFirst({ where: { ...where, status: "PUBLISHED" }, orderBy: [{ periodStart: "desc" }, { version: "desc" }], include })
      ?? await options.database.growthPlan.findFirst({ where, orderBy: [{ updatedAt: "desc" }], include });
  }

  async function context0(context: AuthenticatedContext, raw: unknown) {
    await options.authorization.assertAuthorized(context, PermissionKeys.GROWTH_PLAN_READ, resource(context.workspaceId));
    const query = growthPlanQuerySchema.parse(raw ?? {});
    const workspace = await options.database.workspace.findUniqueOrThrow({ where: { id: context.workspaceId }, select: { timeZone: true } });
    const plan = await resolvePlan(context.workspaceId, query.plan, query.version);
    const [manage, publish, financeManage] = await Promise.all([can(context, PermissionKeys.GROWTH_PLAN_MANAGE), can(context, PermissionKeys.GROWTH_PLAN_PUBLISH), can(context, PermissionKeys.FINANCE_MANAGE)]);
    const versions = plan ? await options.database.growthPlan.findMany({ where: { workspaceId: context.workspaceId, key: plan.key }, orderBy: { version: "desc" }, select: { id: true, key: true, version: true, name: true, status: true, publishedAt: true, revision: true } }) : [];
    const otherPlans = await options.database.growthPlan.findMany({ where: { workspaceId: context.workspaceId }, distinct: ["key"], orderBy: [{ key: "asc" }, { version: "desc" }], select: { key: true, name: true } });
    return { query, timeZone: workspace.timeZone, today: workspaceDateAt(options.now(), workspace.timeZone), plan, permissions: { manage, publish, financeManage, mapping: manage && financeManage }, versions, otherPlans };
  }

  function planSummary(plan: PlanWithChildren, timeZone: string) {
    const months = planMonthRows(plan);
    return {
      id: plan.id, key: plan.key, version: plan.version, name: plan.name, description: plan.description, status: plan.status, revision: plan.revision,
      publishedAt: plan.publishedAt?.toISOString() ?? null, publishedDate: plan.publishedAt ? workspaceDateAt(plan.publishedAt, timeZone) : null,
      firstMonth: months[0]?.month ?? null, lastMonth: months.at(-1)?.month ?? null, months,
      assumptions: planAssumptionRows(plan).map((row) => ({ ...row, label: growthPlanAssumptionCatalog[row.key as GrowthPlanAssumptionKey]?.label ?? row.key })).sort((left, right) => growthPlanAssumptionKeys.indexOf(left.key) - growthPlanAssumptionKeys.indexOf(right.key)),
      headcount: planHeadcountRows(plan), salaryTable: planSalaryRows(plan),
    };
  }

  async function costMapping(context: AuthenticatedContext) {
    const [categories, mappings] = await Promise.all([
      options.database.financialCategory.findMany({ where: { workspaceId: context.workspaceId }, orderBy: [{ kind: "desc" }, { name: "asc" }], select: { id: true, key: true, name: true, kind: true, dreGroup: true, active: true } }),
      options.database.growthPlanCostMapping.findMany({ where: { workspaceId: context.workspaceId } }),
    ]);
    const byCategory = new Map(mappings.map((item) => [item.categoryId, item]));
    return categories.filter((item) => item.dreGroup !== "movimentacao_interna" && item.dreGroup !== "ajuste_saldo" && (item.kind === "EXPENSE" || item.key.startsWith("estorno_despesa_"))).map((item) => {
      const mapping = byCategory.get(item.id);
      return { categoryId: item.id, key: item.key, name: item.name, kind: item.kind, active: item.active, line: (mapping?.line ?? null) as GrowthPlanCostLine | null, confirmed: Boolean(mapping?.confirmedAt), suggested: suggestedCostMapping[item.key] ?? suggestedCostMappingByName[item.name] ?? null, revision: mapping?.revision ?? null };
    });
  }

  function lineRow(key: GrowthPlanLineKey, row: GrowthPlanMonthRow, values: Readonly<Record<string, MetricValue>>, phase: ReturnType<typeof monthPhase>, pace: number, meetingsPerDay: number, elapsed: number) {
    const definition = growthPlanLines.find((item) => item.key === key)!;
    const target = targetFor(row, key, meetingsPerDay);
    let actual = values[key];
    if (key === "heldPerCloserPerDay") actual = elapsed > 0 ? ratio(values.meetingsHeld, values.closers && hasValue(values.closers) ? { ...values.closers, value: values.closers.value * elapsed } : values.closers, "Realizados ÷ vendedores ÷ dias úteis decorridos.") : undefined;
    if (key === "contractsPerCloser") actual = ratio(values.newContracts, values.closers, "Contratos ÷ vendedores.");
    if (key === "leadsPerSdr") actual = ratio(values.leads, values.sdrs, "Leads ÷ pré-vendas.");
    const prorate = definition.prorate && key !== "heldPerCloserPerDay";
    const result = phase === "FUTURE" ? null : attainment(actual, target, definition.kind, pace, prorate);
    return { key, label: definition.label, section: definition.section, kind: definition.kind, format: definition.format, target, actual: phase === "FUTURE" ? null : actual ?? null, attainment: result };
  }

  function funnelRows(row: GrowthPlanMonthRow, values: Readonly<Record<string, MetricValue>>, acquisition: MonthActualsResult["acquisition"], assumptions: ReturnType<typeof parseAssumptions>, pace: number, phase: ReturnType<typeof monthPhase>) {
    const spend = values.adSpendCents;
    const cpl = assumptions.costPerLeadCents;
    const stages = [
      { key: "leads", label: "Leads", target: row.leads, targetRate: null, rateNote: null, previous: null, unitTarget: cpl },
      { key: "meetingsScheduled", label: "Agendaram (MQL)", target: row.meetingsScheduled, targetRate: assumptions.leadToScheduledBps, previous: "leads", unitTarget: cpl / (assumptions.leadToScheduledBps / 10_000) },
      { key: "meetingsHeld", label: "Compareceram", target: row.meetingsHeld, targetRate: assumptions.scheduledToHeldBps, previous: "meetingsScheduled", unitTarget: cpl / (assumptions.leadToScheduledBps / 10_000) / (assumptions.scheduledToHeldBps / 10_000) },
      { key: "newContracts", label: "Contratos novos", target: row.newContracts, targetRate: assumptions.heldToContractBps, previous: "meetingsHeld", unitTarget: derivedCacCents(assumptions) },
    ] as const;
    return stages.map((stage) => {
      const actual = phase === "FUTURE" ? null : values[stage.key] ?? null;
      const rate = stage.previous && actual ? ratio(actual, values[stage.previous], "Etapa ÷ etapa anterior.") : null;
      const unit = actual ? ratio(spend, actual, "Gasto de mídia ÷ quantidade da etapa.") : null;
      return {
        key: stage.key, label: stage.label, target: stage.target, actual, cohort: acquisition?.[stage.key as keyof NonNullable<MonthActualsResult["acquisition"]>] ?? null,
        attainment: phase === "FUTURE" ? null : attainment(actual ?? undefined, stage.target, "VOLUME", pace),
        expectedToday: phase === "CURRENT" ? Math.round(stage.target * pace) : phase === "CLOSED" ? stage.target : null,
        targetRateBps: stage.targetRate, actualRate: rate && rate.value !== null ? { ...rate, value: Math.round(rate.value * 10_000) } : rate,
        targetUnitCents: Math.round(stage.unitTarget), actualUnit: unit,
        unitAttainment: phase === "FUTURE" || !unit ? null : attainment(unit, stage.unitTarget, "COST", 1, false),
      };
    });
  }

  async function screen(context: AuthenticatedContext, raw: unknown = {}) {
    const base = await context0(context, raw);
    const mapping = base.permissions.manage || base.permissions.financeManage ? await costMapping(context) : [];
    if (!base.plan) return { ...base, plan: null, generatedAt: options.now().toISOString(), costMapping: mapping, month: null };
    const plan = base.plan;
    const summary = planSummary(plan, base.timeZone);
    const assumptions = parseAssumptions(summary.assumptions);
    const months = summary.months;
    const requested = base.query.month;
    const current = base.today.slice(0, 7);
    const selected = months.find((row) => row.month === requested)?.month ?? months.find((row) => row.month === current)?.month ?? (current < months[0]!.month ? months[0]!.month : months.at(-1)!.month);
    const loader = createGrowthPlanActualsLoader(options);
    const actuals = await Promise.all(months.map((row) => loader.month(context, row.month, base.timeZone, plan.id)));
    const byMonth = new Map(actuals.map((item) => [item.month, item]));
    const lineKeys = growthPlanLines.map((item) => item.key);
    const meetingsPerDay = assumptions.meetingsPerCloserPerDay;
    const semester = lineKeys.map((key) => {
      const definition = growthPlanLines.find((item) => item.key === key)!;
      const cells = months.map((row) => {
        const phase = monthPhase(row.month, base.today);
        const elapsed = elapsedBusinessDays(row.month, row.holidays, base.today, row.businessDays);
        const result = lineRow(key, row, byMonth.get(row.month)!.values, phase, paceRatio(phase, elapsed, row.businessDays), meetingsPerDay, elapsed);
        return { month: row.month, phase, target: result.target, actual: result.actual, tone: result.attainment?.tone ?? "NEUTRAL", attainmentBps: result.attainment?.attainmentBps ?? null };
      });
      const targets = cells.map((cell) => cell.target);
      const targetTotal = definition.additive ? targets.reduce<number>((sum, value) => sum + (value ?? 0), 0) : targets.at(-1) ?? null;
      const observed = cells.filter((cell) => cell.phase !== "FUTURE" && cell.actual && hasValue(cell.actual));
      const actualTotal = definition.additive ? (observed.length ? observed.reduce((sum, cell) => sum + cell.actual!.value!, 0) : null) : null;
      return { key, label: definition.label, section: definition.section, format: definition.format, kind: definition.kind, cells, total: { target: targetTotal, actual: actualTotal } };
    });
    const selectedRow = months.find((row) => row.month === selected)!;
    const selectedActuals = byMonth.get(selected)!;
    const phase = monthPhase(selected, base.today);
    const elapsed = elapsedBusinessDays(selected, selectedRow.holidays, base.today, selectedRow.businessDays);
    const pace = paceRatio(phase, elapsed, selectedRow.businessDays);
    const lines = lineKeys.map((key) => lineRow(key, selectedRow, selectedActuals.values, phase, pace, meetingsPerDay, elapsed));
    const cardKeys: GrowthPlanLineKey[] = ["newContracts", "soldAcvCents", "cashInCents", "profitCents", "cashEndCents"];
    const cac = phase === "FUTURE" ? null : ratio(selectedActuals.values.adSpendCents, selectedActuals.values.newContracts, "Gasto de mídia ÷ contratos novos.");
    const events = await options.database.growthPlanEvent.findMany({ where: { workspaceId: context.workspaceId, planId: plan.id }, orderBy: { sequence: "desc" }, take: 20, select: { sequence: true, type: true, reason: true, occurredAt: true } });
    return {
      ...base, generatedAt: options.now().toISOString(), plan: summary, costMapping: mapping, costLineLabels: growthPlanCostLineLabels,
      month: {
        month: selected, phase, businessDays: selectedRow.businessDays, plannedBusinessDays: businessDaysInMonth(selected, selectedRow.holidays), elapsedBusinessDays: elapsed, pace,
        cards: [...cardKeys.map((key) => lines.find((item) => item.key === key)!), { key: "cacCents", label: "CAC", format: "CENTS", kind: "COST", section: "FUNNEL", target: Math.round(derivedCacCents(assumptions)), actual: cac, attainment: phase === "FUTURE" ? null : attainment(cac ?? undefined, derivedCacCents(assumptions), "COST", 1, false) }],
        funnel: funnelRows(selectedRow, selectedActuals.values, selectedActuals.acquisition, assumptions, pace, phase),
        lines, unmapped: selectedActuals.unmapped, links: selectedActuals.links, mediaSpend: selectedActuals.values.mediaSpendCents ?? null,
      },
      semester: { months: months.map((row) => ({ month: row.month, phase: monthPhase(row.month, base.today) })), rows: semester },
      events: events.map((item) => ({ ...item, occurredAt: item.occurredAt.toISOString() })),
      methods: actualMethods,
    };
  }

  async function forecastData(context: AuthenticatedContext, plan: PlanWithChildren, timeZone: string, today: string) {
    const months = planMonthRows(plan);
    const assumptions = parseAssumptions(planAssumptionRows(plan));
    const loader = createGrowthPlanActualsLoader(options);
    const current = today.slice(0, 7);
    // Nada anterior ao 1º mês do plano entra no forecast: antes disso a projeção é o próprio plano.
    const startMonth = months[0]!.month;
    const started = current >= startMonth;
    const rateMonths = [previousMonth(current), previousMonth(previousMonth(current))].filter((month) => month >= startMonth);
    const [planActuals, rateActuals, receivables] = await Promise.all([
      Promise.all(months.map((row) => loader.month(context, row.month, timeZone, plan.id))),
      Promise.all(rateMonths.map((month) => loader.month(context, month, timeZone, plan.id))),
      started ? loader.receivablesBase(context, timeZone, plan.periodStart, months.map((row) => row.month)) : Promise.resolve(null),
    ]);
    const sum = (key: string) => { const items = rateActuals.map((item) => item.values[key]); return items.length > 0 && items.every(hasValue) ? items.reduce((total, item) => total + item!.value!, 0) : null; };
    const rate = (numerator: string, denominator: string, scale = 10_000) => { const top = sum(numerator); const bottom = sum(denominator); return top !== null && bottom !== null && bottom > 0 && top > 0 ? Math.round(top / bottom * scale) : undefined; };
    const realRates: RealRates = Object.fromEntries(Object.entries({
      leadToScheduledBps: rate("meetingsScheduled", "leads"), scheduledToHeldBps: rate("meetingsHeld", "meetingsScheduled"), heldToContractBps: rate("newContracts", "meetingsHeld"),
      costPerLeadCents: rate("mediaSpendCents", "leads", 1), upfrontShareBps: rate("upfrontCents", "soldAcvCents"),
    }).filter(([, value]) => value !== undefined)) as RealRates;
    const teamMonth = months.some((row) => row.month === current) ? current : null;
    const teamValue = teamMonth ? (await loader.month(context, teamMonth, timeZone, plan.id)).values.closers : undefined;
    const actualMonths = new Set(months.filter((row) => row.month <= current).map((row) => row.month));
    const elapsed = Object.fromEntries(months.map((row) => [row.month, elapsedBusinessDays(row.month, row.holidays, today, row.businessDays)]));
    const actuals: Record<string, MonthActuals> = Object.fromEntries(planActuals.filter((item) => actualMonths.has(item.month)).map((item) => [item.month, item.values]));
    const headcount = planHeadcountRows(plan);
    const input = {
      plan: months, assumptions, headcount, salaryTable: planSalaryRows(plan), today, elapsedBusinessDays: elapsed, actuals, realRates,
      realClosers: teamMonth && teamValue && hasValue(teamValue) && teamValue.value > 0 ? { month: teamMonth, count: teamValue.value } : null,
      receivablesBaseByMonth: receivables ?? undefined,
    };
    const forecast = buildForecast(input);
    const hash = inputsHash({ planId: plan.id, revision: plan.revision, today, actuals: planActuals.map((item) => [item.month, Object.fromEntries(Object.entries(item.values).map(([key, value]) => [key, value.value]))]), realRates, realClosers: input.realClosers, receivables });
    return { forecast, input, hash, rateMonths, rateSources: rateActuals.map((item) => ({ month: item.month, links: item.links })), receivablesSource: receivables ? "CRM" as const : "PLAN" as const, startMonth, started };
  }

  function snapshotSummary(payload: Prisma.JsonValue) {
    const data = payload as { verdict?: string; deciders?: { key: string; projected: number; plan: number }[]; projection?: GrowthPlanMonthRow[] } | null;
    return { verdict: data?.verdict ?? null, deciders: data?.deciders ?? [], projection: data?.projection ?? [] };
  }

  async function forecast(context: AuthenticatedContext, raw: unknown = {}) {
    const base = await context0(context, raw);
    if (!base.plan) return { ...base, plan: null, generatedAt: options.now().toISOString(), forecast: null, snapshots: [] };
    const summary = planSummary(base.plan, base.timeZone);
    const data = await forecastData(context, base.plan, base.timeZone, base.today);
    const snapshots = await options.database.growthForecastSnapshot.findMany({ where: { workspaceId: context.workspaceId, planId: base.plan.id }, orderBy: { asOf: "desc" }, take: 36, select: { id: true, asOf: true, asOfDate: true, method: true, trigger: true, note: true, inputsHash: true, payload: true } });
    return {
      ...base, generatedAt: options.now().toISOString(), plan: summary, inputsHash: data.hash,
      forecast: { ...data.forecast, verdictLabel: semesterVerdictLabels[data.forecast.verdict], realRates: data.input.realRates, rateMonths: data.rateMonths, rateSources: data.rateSources, realClosers: data.input.realClosers, receivablesSource: data.receivablesSource, startMonth: data.startMonth, started: data.started },
      snapshots: snapshots.map((item) => ({ id: item.id, asOf: item.asOf.toISOString(), asOfDate: item.asOfDate, method: item.method, trigger: item.trigger, note: item.note, inputsHash: item.inputsHash, ...snapshotSummary(item.payload) })),
    };
  }

  async function freeze(context: Pick<AuthenticatedContext, "workspaceId" | "actorId">, plan: PlanWithChildren, readContext: AuthenticatedContext, idempotencyKey: string, trigger: "MANUAL" | "AUTOMATIC", note?: string | null) {
    const existing = await options.database.growthForecastSnapshot.findUnique({ where: { workspaceId_idempotencyKey: { workspaceId: context.workspaceId, idempotencyKey } } });
    if (existing) return existing;
    const workspace = await options.database.workspace.findUniqueOrThrow({ where: { id: context.workspaceId }, select: { timeZone: true } });
    const asOf = options.now();
    const today = workspaceDateAt(asOf, workspace.timeZone);
    const data = await forecastData(readContext, plan, workspace.timeZone, today);
    const payload = { verdict: data.forecast.verdict, deciders: data.forecast.deciders, projection: data.forecast.projection, plan: data.input.plan, realRates: data.input.realRates, realClosers: data.input.realClosers, levers: data.forecast.levers, baseline: data.forecast.baseline };
    return withSerializableRetry(options.database, async (tx) => {
      const replay = await tx.growthForecastSnapshot.findUnique({ where: { workspaceId_idempotencyKey: { workspaceId: context.workspaceId, idempotencyKey } } });
      if (replay) return replay;
      const snapshot = await tx.growthForecastSnapshot.create({ data: { workspaceId: context.workspaceId, planId: plan.id, asOf, asOfDate: today, method: "MAPA_ENGINE_V1: meses fechados = realizado; mês corrente = realizado ÷ dias úteis decorridos × dias úteis; meses futuros = motor com taxas reais dos 2 últimos meses fechados e time realizado + contratações planejadas.", trigger, note: note ?? null, payload: json(payload), inputsHash: data.hash, actorId: context.actorId, idempotencyKey } });
      await audit(tx, context, "growthplan.forecast.frozen", plan.id, { snapshotId: snapshot.id, trigger, asOfDate: today }, idempotencyKey);
      return snapshot;
    });
  }

  async function command(context: AuthenticatedContext, raw: unknown) {
    const input = growthPlanActionSchema.parse(raw);
    const required: Record<GrowthPlanAction["action"], PermissionKey> = {
      CREATE_DRAFT: PermissionKeys.GROWTH_PLAN_MANAGE, UPDATE_DRAFT: PermissionKeys.GROWTH_PLAN_MANAGE, RECALCULATE_TARGETS: PermissionKeys.GROWTH_PLAN_MANAGE,
      PUBLISH: PermissionKeys.GROWTH_PLAN_PUBLISH, NEW_VERSION: PermissionKeys.GROWTH_PLAN_PUBLISH, RETIRE: PermissionKeys.GROWTH_PLAN_PUBLISH,
      UPDATE_COST_MAPPING: PermissionKeys.GROWTH_PLAN_MANAGE, SET_ACTUAL_OVERRIDE: PermissionKeys.GROWTH_PLAN_MANAGE, FREEZE_FORECAST: PermissionKeys.GROWTH_PLAN_MANAGE,
    };
    await options.authorization.assertAuthorized(context, required[input.action], resource(context.workspaceId, "planId" in input ? input.planId : undefined));
    if (input.action === "UPDATE_COST_MAPPING") await options.authorization.assertAuthorized(context, PermissionKeys.FINANCE_MANAGE, { workspaceId: context.workspaceId, resourceType: "Finance" });
    const ws = context.workspaceId;
    const now = options.now();
    const findPlan = async (tx: Tx | PrismaClient, planId: string) => {
      const plan = await tx.growthPlan.findFirst({ where: { id: planId, workspaceId: ws }, include });
      if (!plan) notFound();
      return plan;
    };

    switch (input.action) {
      case "CREATE_DRAFT": {
        const workspace = await options.database.workspace.findUniqueOrThrow({ where: { id: ws }, select: { timeZone: true } });
        const source = input.copyFromPlanId ? await findPlan(options.database, input.copyFromPlanId) : null;
        const months = monthsBetween(input.firstMonth, input.monthCount);
        const [year, month] = months.at(-1)!.split("-").map(Number) as [number, number];
        const periodStart = workspaceDayRange(`${months[0]}-01`, workspace.timeZone).start;
        const periodEnd = workspaceDayRange(new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10), workspace.timeZone).start;
        const assumptions = source ? planAssumptionRows(source) : mapaAssumptions;
        const salaries = source ? planSalaryRows(source) : mapaSalaryTable;
        const headcount = source ? planHeadcountRows(source).filter((row) => months.includes(row.month)) : [];
        const engine = runGrowthPlanEngine({ months: months.map((value) => ({ month: value, businessDays: businessDaysInMonth(value, []) })), assumptions: parseAssumptions(assumptions), headcount, salaryTable: salaries });
        return withSerializableRetry(options.database, async (tx) => {
          await lock(tx, ws, `plan:${input.key}`);
          const replay = await tx.growthPlan.findUnique({ where: { workspaceId_idempotencyKey: { workspaceId: ws, idempotencyKey: input.idempotencyKey } } });
          if (replay) return replay;
          const latest = await tx.growthPlan.findFirst({ where: { workspaceId: ws, key: input.key }, orderBy: { version: "desc" }, select: { version: true } });
          const plan = await tx.growthPlan.create({ data: {
            workspaceId: ws, key: input.key, version: (latest?.version ?? 0) + 1, name: input.name, description: input.description ?? null, periodStart, periodEnd, timeZone: workspace.timeZone,
            idempotencyKey: input.idempotencyKey, createdByActorId: context.actorId, updatedByActorId: context.actorId, updatedAt: now,
            assumptions: { create: assumptions.map((row) => ({ key: row.key, valueKind: row.valueKind, value: row.value, note: row.note ?? null })) },
            months: { create: engine.map((row) => monthData(source ? planMonthRows(source).find((item) => item.month === row.month) ?? row : row)) },
            headcount: { create: headcount.map(headcountData) }, salaries: { create: salaries.map(salaryData) },
          } });
          await appendEvent(tx, { workspaceId: ws, planId: plan.id, type: "DRAFT_CREATED", reason: source ? `Rascunho copiado de ${source.name} v${source.version}.` : "Rascunho criado.", actorId: context.actorId, idempotencyKey: `${input.idempotencyKey}:event`, snapshot: { key: plan.key, version: plan.version, months } });
          await audit(tx, context, "growthplan.plan.created", plan.id, { key: plan.key, version: plan.version }, input.idempotencyKey);
          return plan;
        });
      }
      case "UPDATE_DRAFT":
      case "RECALCULATE_TARGETS": {
        const action = input.action === "UPDATE_DRAFT" ? "growthplan.plan.updated" : "growthplan.plan.recalculated";
        return withSerializableRetry(options.database, async (tx) => {
          const plan = await findPlan(tx, input.planId);
          await lock(tx, ws, `plan:${plan.key}`);
          const replay = await replayed(tx, ws, action, input.idempotencyKey);
          if (replay) return tx.growthPlan.findFirstOrThrow({ where: { workspaceId: ws, id: plan.id } });
          if (plan.status !== "DRAFT") invalid("O plano publicado não muda. Crie uma nova versão para editar.", "GROWTH_PLAN_NOT_DRAFT", 409);
          if (plan.revision !== input.expectedRevision) invalid("O plano foi alterado por outra pessoa. Recarregue antes de salvar.", "GROWTH_PLAN_CONFLICT", 409);
          const planMonths = planMonthRows(plan).map((row) => row.month);
          if (input.action === "UPDATE_DRAFT") {
            if (input.assumptions?.length) {
              const merged = new Map(planAssumptionRows(plan).map((row) => [row.key, row]));
              for (const item of input.assumptions) merged.set(item.key, { key: item.key, valueKind: growthPlanAssumptionCatalog[item.key].kind, value: item.value, note: item.note ?? merged.get(item.key)?.note ?? null });
              parseAssumptions([...merged.values()]);
              for (const item of input.assumptions) await tx.growthPlanAssumption.upsert({ where: { workspaceId_planId_key: { workspaceId: ws, planId: plan.id, key: item.key } }, create: { workspaceId: ws, planId: plan.id, key: item.key, valueKind: growthPlanAssumptionCatalog[item.key].kind, value: item.value, note: item.note ?? null }, update: { value: item.value, ...(item.note !== undefined ? { note: item.note } : {}) } });
            }
            if (input.months?.length) {
              if (input.months.some((row) => !planMonths.includes(row.month))) invalid("Só é possível editar meses do período do plano.");
              for (const row of input.months) await tx.growthPlanMonth.update({ where: { workspaceId_planId_month: { workspaceId: ws, planId: plan.id, month: row.month } }, data: monthData(row) });
            }
            if (input.headcount) {
              if (input.headcount.some((row) => !planMonths.includes(row.month))) invalid("O time precisa estar dentro do período do plano.");
              await tx.growthPlanHeadcount.deleteMany({ where: { workspaceId: ws, planId: plan.id } });
              if (input.headcount.length) await tx.growthPlanHeadcount.createMany({ data: input.headcount.map((row) => ({ workspaceId: ws, planId: plan.id, ...headcountData({ ...row, note: row.note ?? null }) })) });
            }
          } else {
            const assumptions = parseAssumptions(planAssumptionRows(plan));
            const rows = runGrowthPlanEngine({ months: planMonthRows(plan).map(({ month, businessDays }) => ({ month, businessDays })), assumptions, headcount: planHeadcountRows(plan), salaryTable: planSalaryRows(plan) });
            for (const row of rows) await tx.growthPlanMonth.update({ where: { workspaceId_planId_month: { workspaceId: ws, planId: plan.id, month: row.month } }, data: { ...monthData(row), holidays: planMonthRows(plan).find((item) => item.month === row.month)!.holidays as string[] } });
            await tx.growthPlanAssumption.update({ where: { workspaceId_planId_key: { workspaceId: ws, planId: plan.id, key: "cacCents" } }, data: { value: String(Math.round(derivedCacCents(assumptions))) } });
          }
          const updated = await tx.growthPlan.update({ where: { id: plan.id }, data: { revision: { increment: 1 }, updatedByActorId: context.actorId, updatedAt: now, ...(input.action === "UPDATE_DRAFT" && input.name ? { name: input.name } : {}), ...(input.action === "UPDATE_DRAFT" && input.description !== undefined ? { description: input.description ?? null } : {}) } });
          await appendEvent(tx, { workspaceId: ws, planId: plan.id, type: input.action === "UPDATE_DRAFT" ? "DRAFT_UPDATED" : "TARGETS_RECALCULATED", reason: input.action === "UPDATE_DRAFT" ? "Rascunho revisado." : "Metas recalculadas pelas premissas.", actorId: context.actorId, idempotencyKey: `${input.idempotencyKey}:event`, snapshot: { revision: updated.revision } });
          await audit(tx, context, action, plan.id, { revision: updated.revision }, input.idempotencyKey);
          return updated;
        });
      }
      case "PUBLISH":
      case "NEW_VERSION":
      case "RETIRE": {
        const action = `growthplan.plan.${input.action.toLowerCase()}`;
        return withSerializableRetry(options.database, async (tx) => {
          const found = await findPlan(tx, input.planId);
          await lock(tx, ws, `plan:${found.key}`);
          const replay = await replayed(tx, ws, action, input.idempotencyKey);
          if (replay) return tx.growthPlan.findFirstOrThrow({ where: { workspaceId: ws, id: replay.entityId ?? found.id } });
          if (found.revision !== input.expectedRevision) invalid("O plano foi alterado por outra pessoa. Recarregue antes de continuar.", "GROWTH_PLAN_CONFLICT", 409);
          if (input.action === "NEW_VERSION") {
            if (found.status === "DRAFT") invalid("Publique o rascunho atual antes de criar uma nova versão.", "GROWTH_PLAN_DRAFT_EXISTS", 409);
            const latest = await tx.growthPlan.findFirst({ where: { workspaceId: ws, key: found.key }, orderBy: { version: "desc" }, select: { version: true, status: true } });
            if (latest?.status === "DRAFT") invalid("Já existe um rascunho para este plano.", "GROWTH_PLAN_DRAFT_EXISTS", 409);
            const created = await tx.growthPlan.create({ data: {
              workspaceId: ws, key: found.key, version: (latest?.version ?? found.version) + 1, name: found.name, description: found.description, periodStart: found.periodStart, periodEnd: found.periodEnd, timeZone: found.timeZone,
              supersedesPlanId: found.id, idempotencyKey: input.idempotencyKey, createdByActorId: context.actorId, updatedByActorId: context.actorId, updatedAt: now,
              assumptions: { create: found.assumptions.map((row) => ({ key: row.key, valueKind: row.valueKind, value: row.value, note: row.note })) },
              months: { create: planMonthRows(found).map(monthData) }, headcount: { create: planHeadcountRows(found).map(headcountData) }, salaries: { create: planSalaryRows(found).map(salaryData) },
            } });
            await appendEvent(tx, { workspaceId: ws, planId: created.id, type: "NEW_VERSION", reason: input.reason, actorId: context.actorId, idempotencyKey: `${input.idempotencyKey}:event`, snapshot: { supersedesPlanId: found.id, version: created.version } });
            await audit(tx, context, action, created.id, { planId: created.id, supersedesPlanId: found.id, version: created.version }, input.idempotencyKey);
            return created;
          }
          if (input.action === "PUBLISH") {
            if (found.status !== "DRAFT") invalid("Somente rascunho pode ser publicado.", "GROWTH_PLAN_NOT_DRAFT", 409);
            if (!found.months.length) invalid("O rascunho não tem metas mensais.");
            parseAssumptions(planAssumptionRows(found));
            const prior = await tx.growthPlan.findFirst({ where: { workspaceId: ws, key: found.key, status: "PUBLISHED", id: { not: found.id } } });
            if (prior) {
              await tx.growthPlan.update({ where: { id: prior.id }, data: { status: "RETIRED", retiredAt: now, revision: { increment: 1 }, updatedByActorId: context.actorId, updatedAt: now } });
              await appendEvent(tx, { workspaceId: ws, planId: prior.id, type: "SUPERSEDED", reason: input.reason, actorId: context.actorId, idempotencyKey: `${input.idempotencyKey}:superseded`, snapshot: { supersededByPlanId: found.id } });
            }
            const published = await tx.growthPlan.update({ where: { id: found.id }, data: { status: "PUBLISHED", publishedAt: now, revision: { increment: 1 }, updatedByActorId: context.actorId, updatedAt: now } });
            await appendEvent(tx, { workspaceId: ws, planId: found.id, type: "PUBLISHED", reason: input.reason, actorId: context.actorId, idempotencyKey: `${input.idempotencyKey}:event`, snapshot: { version: found.version, months: found.months.length } });
            await audit(tx, context, action, found.id, { planId: found.id, status: "PUBLISHED", reason: input.reason }, input.idempotencyKey);
            return published;
          }
          if (found.status !== "PUBLISHED") invalid("Somente plano publicado pode ser retirado.", "GROWTH_PLAN_NOT_PUBLISHED", 409);
          const retired = await tx.growthPlan.update({ where: { id: found.id }, data: { status: "RETIRED", retiredAt: now, revision: { increment: 1 }, updatedByActorId: context.actorId, updatedAt: now } });
          await appendEvent(tx, { workspaceId: ws, planId: found.id, type: "RETIRED", reason: input.reason, actorId: context.actorId, idempotencyKey: `${input.idempotencyKey}:event`, snapshot: { version: found.version } });
          await audit(tx, context, action, found.id, { planId: found.id, status: "RETIRED", reason: input.reason }, input.idempotencyKey);
          return retired;
        });
      }
      case "UPDATE_COST_MAPPING": {
        return withSerializableRetry(options.database, async (tx) => {
          await lock(tx, ws, "cost-mapping");
          if (await replayed(tx, ws, "growthplan.cost_mapping.updated", input.idempotencyKey)) return { updated: 0, replayed: true };
          const categoryIds = input.mappings.map((item) => item.categoryId);
          if (new Set(categoryIds).size !== categoryIds.length) invalid("Categoria repetida no mapeamento.");
          const categories = await tx.financialCategory.count({ where: { workspaceId: ws, id: { in: categoryIds } } });
          if (categories !== categoryIds.length) invalid("Uma categoria não pertence a este workspace.");
          const before = await tx.growthPlanCostMapping.findMany({ where: { workspaceId: ws, categoryId: { in: categoryIds } }, select: { categoryId: true, line: true } });
          for (const item of input.mappings) {
            if (item.line === null) { await tx.growthPlanCostMapping.deleteMany({ where: { workspaceId: ws, categoryId: item.categoryId } }); continue; }
            await tx.growthPlanCostMapping.upsert({ where: { workspaceId_categoryId: { workspaceId: ws, categoryId: item.categoryId } }, create: { workspaceId: ws, categoryId: item.categoryId, line: item.line, confirmedAt: now, createdByActorId: context.actorId, updatedByActorId: context.actorId, updatedAt: now }, update: { line: item.line, confirmedAt: now, revision: { increment: 1 }, updatedByActorId: context.actorId, updatedAt: now } });
          }
          await audit(tx, context, "growthplan.cost_mapping.updated", ws, { before, after: input.mappings }, input.idempotencyKey);
          return { updated: input.mappings.length, replayed: false };
        });
      }
      case "SET_ACTUAL_OVERRIDE": {
        return withSerializableRetry(options.database, async (tx) => {
          const plan = await findPlan(tx, input.planId);
          const replay = await tx.growthPlanMonthActualOverride.findUnique({ where: { workspaceId_idempotencyKey: { workspaceId: ws, idempotencyKey: input.idempotencyKey } } });
          if (replay) return replay;
          if (!plan.months.some((row) => row.month === input.month)) invalid("O mês não pertence ao plano.");
          const override = await tx.growthPlanMonthActualOverride.create({ data: { workspaceId: ws, planId: plan.id, month: input.month, metric: input.metric, value: input.value, reason: input.reason, actorId: context.actorId, idempotencyKey: input.idempotencyKey } });
          await audit(tx, context, "growthplan.actual_override.set", plan.id, { month: input.month, metric: input.metric, value: input.value, reason: input.reason }, input.idempotencyKey);
          return override;
        });
      }
      case "FREEZE_FORECAST": {
        const plan = await findPlan(options.database, input.planId);
        return freeze(context, plan, context, input.idempotencyKey, "MANUAL", input.note);
      }
    }
  }

  /** Snapshot automático no 1º dia útil de cada mês (ou no primeiro tique depois dele). */
  async function processMonthlySnapshot() {
    const now = options.now();
    const plans = await options.database.growthPlan.findMany({ where: { status: "PUBLISHED", periodStart: { lte: new Date(now.getTime() + 31 * 86_400_000) }, periodEnd: { gt: new Date(now.getTime() - 31 * 86_400_000) } }, include });
    for (const plan of plans) {
      const today = workspaceDateAt(now, plan.timeZone);
      const month = today.slice(0, 7);
      const row = plan.months.find((item) => item.month === month);
      // Só congela snapshots nos meses do plano: antes do 1º mês não há o que comparar.
      if (!row) continue;
      if (elapsedBusinessDays(month, row.holidays, today) < 1) continue;
      const idempotencyKey = `${plan.id}:auto:${month}`;
      if (await options.database.growthForecastSnapshot.findUnique({ where: { workspaceId_idempotencyKey: { workspaceId: plan.workspaceId, idempotencyKey } }, select: { id: true } })) continue;
      const actor = await options.database.actor.findFirst({ where: { workspaceId: plan.workspaceId, type: "SYSTEM" }, orderBy: { createdAt: "asc" }, select: { id: true } });
      if (!actor) continue;
      const systemContext = { workspaceId: plan.workspaceId, actorId: actor.id, memberId: "", userId: "", sessionId: "", roleId: "", roleKey: "system", roleName: "Sistema", displayName: "Sistema" } as unknown as AuthenticatedContext;
      await createGrowthPlanService({ ...options, authorization: systemAuthorization }).freezeAs(systemContext, plan, idempotencyKey);
      return { status: "SUCCEEDED" as const };
    }
    return { status: "IDLE" as const };
  }

  async function freezeAs(context: AuthenticatedContext, plan: PlanWithChildren, idempotencyKey: string) {
    return freeze(context, plan, context, idempotencyKey, "AUTOMATIC", "Snapshot automático do 1º dia útil do mês.");
  }

  return Object.freeze({ screen, forecast, command, processMonthlySnapshot, freezeAs });
}

const growthPlanAssumptionKeys = Object.keys(growthPlanAssumptionCatalog);

/** Autorização do job de sistema: só leitura agregada para o snapshot automático, sem sessão humana. */
const systemAuthorization = {
  async authorize() { return { allowed: true, scope: "WORKSPACE" }; },
  async assertAuthorized() {},
  async getEffectivePermissionKeys() { return []; },
} as unknown as Authorization;

let singleton: ReturnType<typeof createGrowthPlanService> | undefined;
export function getGrowthPlanService() {
  singleton ??= createGrowthPlanService({ database: getDatabaseClient(), authorization: getAuthorizationService(), now: () => new Date() });
  return singleton;
}

export function currentMonthWindow(timeZone: string, now: Date) { return monthWindow(workspaceDateAt(now, timeZone).slice(0, 7), timeZone, now); }
