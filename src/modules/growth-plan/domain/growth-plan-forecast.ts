import type { GrowthPlanAssumptions, GrowthPlanHeadcountRow, GrowthPlanMetricKey, GrowthPlanMonthRow, GrowthPlanSalaryRow } from "./growth-plan-contracts";
import { plannedTeam, runGrowthPlanEngine, type GrowthPlanEngineActuals, type GrowthPlanEngineTeam } from "./growth-plan-engine";
import { growthPlanLines } from "./growth-plan-lines";
import { hasValue, monthPhase, semesterVerdict, verdictFor, type MetricValue, type MonthPhase, type SemesterVerdict } from "./growth-plan-status";

export type MonthActuals = Readonly<Partial<Record<string, MetricValue>>>;
export type RealRates = Readonly<Partial<Record<"costPerLeadCents" | "leadToScheduledBps" | "scheduledToHeldBps" | "heldToContractBps" | "upfrontShareBps" | "annualChurnBps", number>>>;

export type ForecastInput = Readonly<{
  plan: readonly GrowthPlanMonthRow[];
  assumptions: GrowthPlanAssumptions;
  headcount: readonly GrowthPlanHeadcountRow[];
  salaryTable: readonly GrowthPlanSalaryRow[];
  today: string;
  elapsedBusinessDays: Readonly<Record<string, number>>;
  actuals: Readonly<Record<string, MonthActuals>>;
  /** Taxas reais dos últimos 2 meses fechados; ausentes mantêm a premissa do plano. */
  realRates: RealRates;
  /** Vendedores realizados no último mês com dado; somam-se às contratações planejadas depois dele. */
  realClosers?: Readonly<{ month: string; count: number }> | null;
  receivablesBaseByMonth?: Readonly<Record<string, number>> | undefined;
}>;

/** Linhas de fluxo pró-rateadas no mês corrente (realizado ÷ dias úteis decorridos × dias úteis do mês). */
const prorated: readonly GrowthPlanMetricKey[] = ["leads", "meetingsScheduled", "meetingsHeld", "newContracts", "soldAcvCents", "upfrontCents", "adSpendCents"];
/** Linhas observadas que ancoram meses fechados. */
const anchored: readonly GrowthPlanMetricKey[] = [
  "leads", "meetingsScheduled", "meetingsHeld", "newContracts", "soldAcvCents", "upfrontCents", "installmentsCents", "cashInCents",
  "adSpendCents", "payrollCents", "commissionsCents", "officeCents", "infraCents", "aiCents", "taxCents", "proLaboreCents", "cashEndCents", "activeCustomers", "mrrCents",
];

export function withRealRates(assumptions: GrowthPlanAssumptions, rates: RealRates): GrowthPlanAssumptions {
  const next = { ...assumptions };
  for (const [key, value] of Object.entries(rates)) if (typeof value === "number" && Number.isFinite(value) && value > 0) (next as Record<string, unknown>)[key] = value;
  return Object.freeze(next);
}

function engineActuals(input: ForecastInput, phases: Readonly<Record<string, MonthPhase>>) {
  const result: Record<string, GrowthPlanEngineActuals> = {};
  for (const row of input.plan) {
    const phase = phases[row.month];
    const observed = input.actuals[row.month] ?? {};
    const values: Partial<Record<GrowthPlanMetricKey, number>> = {};
    if (phase === "CLOSED") {
      for (const key of anchored) { const item = observed[key]; if (hasValue(item)) values[key] = item.value; }
    } else if (phase === "CURRENT") {
      const elapsed = input.elapsedBusinessDays[row.month] ?? 0;
      if (elapsed > 0) for (const key of prorated) { const item = observed[key]; if (hasValue(item)) values[key] = item.value / elapsed * row.businessDays; }
    }
    if (Object.keys(values).length) result[row.month] = values;
  }
  return result;
}

function projectedTeam(input: ForecastInput, phases: Readonly<Record<string, MonthPhase>>) {
  if (!input.realClosers) return undefined;
  // Antes do plano, o time realizado substitui quem o plano já contava como "pronto" no 1º mês.
  const beforePlan = input.realClosers.month < input.plan[0]!.month;
  const baseline = plannedTeam(input.headcount, beforePlan ? input.plan[0]!.month : input.realClosers.month);
  const baselineTotal = beforePlan ? baseline.readyClosers : baseline.readyClosers + baseline.newClosers;
  const team: Record<string, GrowthPlanEngineTeam> = {};
  for (const row of input.plan) {
    if (phases[row.month] === "CLOSED" || row.month <= input.realClosers.month) continue;
    const planned = plannedTeam(input.headcount, row.month);
    const plannedTotal = planned.readyClosers + planned.newClosers;
    const total = Math.max(0, input.realClosers.count + plannedTotal - baselineTotal);
    const newClosers = Math.min(planned.newClosers, total);
    team[row.month] = { readyClosers: total - newClosers, newClosers, sdrs: planned.sdrs };
  }
  return team;
}

export function projectSemester(input: ForecastInput, rates: RealRates = input.realRates) {
  const phases = Object.fromEntries(input.plan.map((row) => [row.month, monthPhase(row.month, input.today)])) as Record<string, MonthPhase>;
  const team = projectedTeam(input, phases);
  return runGrowthPlanEngine({
    months: input.plan.map(({ month, businessDays }) => ({ month, businessDays })),
    assumptions: withRealRates(input.assumptions, rates),
    headcount: input.headcount,
    salaryTable: input.salaryTable,
    actuals: engineActuals(input, phases),
    ...(team ? { team } : {}),
    ...(input.receivablesBaseByMonth ? { receivablesBaseByMonth: input.receivablesBaseByMonth } : {}),
  });
}

const sumKey = (rows: readonly GrowthPlanMonthRow[], key: GrowthPlanMetricKey) => rows.reduce((total, row) => total + row[key], 0);
const cacOf = (rows: readonly GrowthPlanMonthRow[]) => { const contracts = sumKey(rows, "newContracts"); return contracts > 0 ? sumKey(rows, "adSpendCents") / contracts : null; };

export const leverCatalog = [
  { key: "costPerLeadCents", label: "CPL", format: "CENTS" },
  { key: "leadToScheduledBps", label: "Agendamento", format: "BPS" },
  { key: "scheduledToHeldBps", label: "Comparecimento", format: "BPS" },
  { key: "heldToContractBps", label: "Fechamento", format: "BPS" },
  { key: "upfrontShareBps", label: "% de entrada", format: "BPS" },
  { key: "annualChurnBps", label: "Churn (ao ano)", format: "BPS" },
] as const;

export function buildForecast(input: ForecastInput) {
  const phases = Object.fromEntries(input.plan.map((row) => [row.month, monthPhase(row.month, input.today)])) as Record<string, MonthPhase>;
  const projection = projectSemester(input);
  const lines = growthPlanLines.filter((item) => item.engine).map((item) => {
    const key = item.key as GrowthPlanMetricKey;
    const plan = input.plan.map((row) => row[key]);
    const actual = input.plan.map((row) => phases[row.month] === "FUTURE" ? null : input.actuals[row.month]?.[key] ?? null);
    const projected = projection.map((row) => row[key]);
    const deviation = projected.map((value, index) => value - plan[index]!);
    const deviationBps = projected.map((value, index) => plan[index] ? Math.round((value - plan[index]!) / Math.abs(plan[index]!) * 10_000) : null);
    const semesterPlan = item.additive ? plan.reduce((total, value) => total + value, 0) : plan.at(-1)!;
    const semesterProjected = item.additive ? projected.reduce((total, value) => total + value, 0) : projected.at(-1)!;
    const semesterActual = actual.filter((value): value is MetricValue & { value: number } => value !== null && hasValue(value)).reduce((total, value) => total + value.value, 0);
    return { key, label: item.label, format: item.format, kind: item.kind, additive: item.additive, plan, actual, projected, deviation, deviationBps,
      semester: { plan: semesterPlan, actualToDate: item.additive ? semesterActual : null, projected: semesterProjected, deviation: semesterProjected - semesterPlan, deviationBps: semesterPlan ? Math.round((semesterProjected - semesterPlan) / Math.abs(semesterPlan) * 10_000) : null } };
  });
  const byKey = new Map(lines.map((item) => [item.key, item]));
  const deciders = (["newContracts", "cashInCents", "cashEndCents"] as const).map((key) => {
    const item = byKey.get(key)!;
    const verdict = verdictFor(item.semester.projected, item.semester.plan);
    return { key, label: item.label, plan: item.semester.plan, projected: item.semester.projected, attainmentBps: item.semester.plan ? Math.round(item.semester.projected / item.semester.plan * 10_000) : null, verdict };
  });
  const verdict: SemesterVerdict = semesterVerdict(deciders.map((item) => item.verdict));
  const baselineContracts = sumKey(projection, "newContracts");
  const baselineCac = cacOf(projection);
  const levers = leverCatalog.map((lever) => {
    const planValue = input.assumptions[lever.key];
    const realValue = input.realRates[lever.key] ?? null;
    if (realValue === null) return { ...lever, plan: planValue, real: null, contractsEffect: null, cacEffectCents: null };
    const scenario = projectSemester(input, { ...input.realRates, [lever.key]: planValue });
    const scenarioCac = cacOf(scenario);
    return { ...lever, plan: planValue, real: realValue, contractsEffect: sumKey(scenario, "newContracts") - baselineContracts, cacEffectCents: scenarioCac !== null && baselineCac !== null ? Math.round(scenarioCac - baselineCac) : null };
  });
  return { phases, projection, lines, deciders, verdict, levers, baseline: { contracts: baselineContracts, cacCents: baselineCac === null ? null : Math.round(baselineCac) } };
}
