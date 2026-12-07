import type { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { createGrowthPlanActualsLoader, type MonthActualsResult } from "@/modules/growth-plan/application/growth-plan-actuals";
import { hasValue, metric, ratio, sumMetrics, type MetricValue } from "@/modules/growth-plan/domain/growth-plan-status";
import { getMetricsService } from "@/modules/metrics/application/metrics-service";
import { integratedMetricRegistry } from "@/modules/metrics/domain/integrated-metric-registry";
import type { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { workspaceDayRange } from "@/shared/core/time/workspace-time";

import type { KpiSource, KpiSourcePeriod, KpiUnit } from "../domain/roadmap-contracts";
import { monthsBetween } from "../domain/roadmap-rules";

/**
 * Valor atual de cada KPI do roadmap. Os KPIs ligados ao MAPA reusam o realizado do growth-plan
 * (createGrowthPlanActualsLoader), sem recalcular nada por fora. Manuais usam a última leitura lançada.
 * Dado ausente nunca vira zero: o estado (Indisponível, Sem base, parcial) segue até a tela.
 */
type Options = Readonly<{ database: PrismaClient; authorization: ReturnType<typeof getAuthorizationService>; now: () => Date }>;

export type KpiSourceInput = Readonly<{ id: string; unit: KpiUnit; source: KpiSource; sourceRef: string | null; sourcePeriod: KpiSourcePeriod }>;
export type KpiReadingInput = Readonly<{ kpiId: string; value: number; measuredAt: string; periodLabel: string | null; source: string | null; note: string | null; evidenceUrl: string | null; createdAt: Date }>;
export type KpiCurrentValue = MetricValue & Readonly<{ periodLabel: string | null; measuredAt: string | null; sourceLabel: string }>;
export type KpiValueResult = Readonly<{ current: KpiCurrentValue; history: readonly Readonly<{ label: string; value: number | null }>[] }>;
export type GrowthPlanRef = Readonly<{ id: string; name: string; months: readonly Readonly<{ month: string; leads: number; meetingsScheduled: number; meetingsHeld: number; newContracts: number }>[] }>;

const monthNames = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const shortMonth = (month: string) => `${monthNames[Number(month.slice(5, 7)) - 1]}/${month.slice(2, 4)}`;

/** Escala da razão: BPS em pontos-base; centavos e contagens ficam na unidade do numerador. */
function scaleRatio(value: MetricValue, unit: KpiUnit): MetricValue {
  if (value.value === null) return value;
  return { ...value, value: unit === "BPS" ? Math.round(value.value * 10_000) : Math.round(value.value) };
}

function parseRef(ref: string | null) {
  const clean = (ref ?? "").trim();
  const [numerator, denominator] = clean.split("/").map((item) => item.trim());
  return { numerator: numerator || null, denominator: denominator || null };
}

export function createRoadmapKpiValues(options: Options) {
  const loader = createGrowthPlanActualsLoader(options);

  async function monthValues(context: AuthenticatedContext, month: string, timeZone: string, planId: string): Promise<Record<string, MetricValue> | Error> {
    try {
      const result: MonthActualsResult = await loader.month(context, month, timeZone, planId);
      return result.values as Record<string, MetricValue>;
    } catch (error) {
      return error instanceof Error ? error : new Error("Falha ao ler o realizado.");
    }
  }

  function fromValues(values: Record<string, MetricValue> | Error, kpi: KpiSourceInput): MetricValue {
    if (values instanceof Error) return metric.unavailable("Não foi possível ler o realizado do CRM agora.");
    const { numerator, denominator } = parseRef(kpi.sourceRef);
    if (!numerator) return metric.unavailable("KPI sem a linha do MAPA configurada.");
    if (kpi.source === "GROWTH_PLAN_LINE") return values[numerator] ?? metric.unavailable(`Linha ${numerator} sem dado no período.`);
    if (!denominator) return metric.unavailable("Razão sem denominador configurado (use a/b).");
    return scaleRatio(ratio(values[numerator], values[denominator], `${numerator} ÷ ${denominator}.`), kpi.unit);
  }

  function sumValues(list: readonly (Record<string, MetricValue> | Error)[], kpi: KpiSourceInput): MetricValue {
    if (list.some((item) => item instanceof Error)) return metric.unavailable("Não foi possível ler o realizado do CRM agora.");
    const values = list as Record<string, MetricValue>[];
    const { numerator, denominator } = parseRef(kpi.sourceRef);
    if (!numerator) return metric.unavailable("KPI sem a linha do MAPA configurada.");
    const sum = (key: string) => sumMetrics(values.map((item) => item[key]), `Soma de ${key} desde o início do MAPA.`);
    if (kpi.source === "GROWTH_PLAN_LINE") return sum(numerator);
    if (!denominator) return metric.unavailable("Razão sem denominador configurado (use a/b).");
    return scaleRatio(ratio(sum(numerator), sum(denominator), `${numerator} ÷ ${denominator} somados desde o início do MAPA.`), kpi.unit);
  }

  async function integrated(context: AuthenticatedContext, kpi: KpiSourceInput, month: string, timeZone: string): Promise<MetricValue> {
    const definition = integratedMetricRegistry.find((item) => item.id === kpi.sourceRef);
    if (!definition) return metric.unavailable("Indicador integrado não encontrado no catálogo.");
    try {
      const from = workspaceDayRange(`${month}-01`, timeZone).start;
      const overview = await getMetricsService().getIntegratedOverview(context, { from: from.toISOString(), to: options.now().toISOString() });
      const found = overview.values.find((item) => item.metricId === definition.id);
      const value = found?.value;
      if (value === null || value === undefined || typeof value !== "number") return metric.unavailable(`${definition.label}: sem dado no período. ${definition.description}`);
      return metric.of(value, `${definition.label}: ${definition.description}`);
    } catch {
      return metric.unavailable(`${definition.label}: indisponível para o seu acesso ou no período.`);
    }
  }

  /**
   * Calcula o valor atual e o histórico mensal (sparkline) de cada KPI.
   * `historyMonths` são os meses do roadmap até o mês corrente (no máximo os 6 últimos).
   */
  async function load(input: Readonly<{
    context: AuthenticatedContext; timeZone: string; today: string; roadmapStart: string;
    kpis: readonly KpiSourceInput[]; readings: readonly KpiReadingInput[]; plan: GrowthPlanRef | null;
  }>): Promise<Map<string, KpiValueResult>> {
    const { context, timeZone, today, kpis, plan } = input;
    const current = today.slice(0, 7);
    const historyMonths = monthsBetween(input.roadmapStart, today).slice(-6);
    const planMonths = plan ? plan.months.map((row) => row.month).filter((month) => month <= current) : [];
    const needsPlan = kpis.some((kpi) => kpi.source === "GROWTH_PLAN_LINE" || kpi.source === "GROWTH_PLAN_RATIO");
    const months = new Set<string>(needsPlan && plan ? [...historyMonths, ...planMonths] : []);
    const cache = new Map<string, Record<string, MetricValue> | Error>();
    if (plan) await Promise.all([...months].map(async (month) => cache.set(month, await monthValues(context, month, timeZone, plan.id))));
    const result = new Map<string, KpiValueResult>();

    for (const kpi of kpis) {
      if (kpi.source === "MANUAL") {
        const readings = input.readings.filter((item) => item.kpiId === kpi.id).sort((left, right) => left.measuredAt.localeCompare(right.measuredAt) || left.createdAt.getTime() - right.createdAt.getTime());
        const last = readings.at(-1);
        const current: KpiCurrentValue = last
          ? { ...metric.of(last.value, [last.note, last.source ? `Fonte: ${last.source}` : null].filter(Boolean).join(" · ") || "Leitura manual.", last.evidenceUrl ?? undefined), manual: true, periodLabel: last.periodLabel, measuredAt: last.measuredAt, sourceLabel: last.source ?? "Leitura manual" }
          : { ...metric.unavailable("Sem leitura lançada. Use \"Lançar leitura\"."), periodLabel: null, measuredAt: null, sourceLabel: "Leitura manual" };
        result.set(kpi.id, { current, history: readings.slice(-12).map((item) => ({ label: item.periodLabel ?? item.measuredAt, value: item.value })) });
        continue;
      }
      if (kpi.source === "INTEGRATED_METRIC") {
        const value = await integrated(context, kpi, current, timeZone);
        result.set(kpi.id, { current: { ...value, periodLabel: `${shortMonth(current)} até hoje`, measuredAt: today, sourceLabel: "Indicador integrado do CRM" }, history: [] });
        continue;
      }
      if (!plan) {
        result.set(kpi.id, { current: { ...metric.unavailable("Sem plano (MAPA) publicado para ler o realizado."), periodLabel: null, measuredAt: null, sourceLabel: "Realizado do CRM (MAPA)" }, history: [] });
        continue;
      }
      if (kpi.sourcePeriod === "PLAN_TO_DATE") {
        const first = plan.months[0]?.month;
        const value = planMonths.length
          ? sumValues(planMonths.map((month) => cache.get(month)!), kpi)
          : metric.notApplicable(first ? `O ${plan.name} começa em ${shortMonth(first)}: a soma do período começa nesse mês.` : "Plano sem meses.");
        const history = planMonths.map((month, index) => ({ label: shortMonth(month), value: sumValues(planMonths.slice(0, index + 1).map((item) => cache.get(item)!), kpi).value }));
        result.set(kpi.id, { current: { ...value, periodLabel: planMonths.length ? `${shortMonth(planMonths[0]!)} a ${shortMonth(current)}` : null, measuredAt: today, sourceLabel: `Realizado do CRM (${plan.name})` }, history });
        continue;
      }
      const value = fromValues(cache.get(current) ?? new Error("sem mês"), kpi);
      const history = historyMonths.map((month) => {
        const values = cache.get(month);
        const item = values ? fromValues(values, kpi) : null;
        return { label: shortMonth(month), value: item && hasValue(item) ? item.value : null };
      });
      result.set(kpi.id, { current: { ...value, periodLabel: `${shortMonth(current)} até hoje`, measuredAt: today, sourceLabel: `Realizado do CRM (${plan.name})` }, history });
    }
    return result;
  }

  /** Funil do mês corrente × MAPA (leads, agendados, realizados, contratos). */
  async function funnel(context: AuthenticatedContext, timeZone: string, today: string, plan: GrowthPlanRef | null) {
    if (!plan) return null;
    const month = today.slice(0, 7);
    const values = await monthValues(context, month, timeZone, plan.id);
    const target = plan.months.find((row) => row.month === month) ?? null;
    const keys = [["leads", "Leads"], ["meetingsScheduled", "Agendados"], ["meetingsHeld", "Realizados"], ["newContracts", "Contratos"]] as const;
    return {
      month, monthLabel: shortMonth(month), planName: plan.name, planStarts: plan.months[0]?.month ?? null,
      rows: keys.map(([key, label]) => {
        const actual = values instanceof Error ? metric.unavailable("Não foi possível ler o realizado do CRM agora.") : values[key] ?? metric.unavailable("Sem dado no mês.");
        return { key, label, actual, target: target ? target[key] : null };
      }),
    };
  }

  return Object.freeze({ load, funnel });
}
