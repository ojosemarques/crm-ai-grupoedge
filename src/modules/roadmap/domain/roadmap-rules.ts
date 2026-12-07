import type { MetricState } from "@/modules/growth-plan/domain/growth-plan-status";

import type { HorizonCode, InitiativeStatus, KpiDirection, KpiUnit } from "./roadmap-contracts";

/**
 * Regras puras do roadmap: avaliação de KPI, saúde e progresso das iniciativas, foco da semana e burn-up.
 * Dado ausente nunca vira zero; cada número carrega o estado do growth-plan (VALUE, ZERO, NO_DENOMINATOR,
 * PARTIAL, NOT_AVAILABLE). Datas são strings AAAA-MM-DD no fuso do workspace.
 */
export type Tone = "GREEN" | "YELLOW" | "RED" | "NEUTRAL";
export type Health = "RED" | "YELLOW" | "GREEN" | "NO_DATE" | "DONE";
export const healthLabels: Readonly<Record<Health, string>> = { RED: "Correr atrás", YELLOW: "Atenção", GREEN: "No caminho", NO_DATE: "Sem prazo", DONE: "Encerrada" };
export const healthEmoji: Readonly<Record<Health, string>> = { RED: "🔴", YELLOW: "🟡", GREEN: "🟢", NO_DATE: "⚪", DONE: "✔" };

const DAY = 86_400_000;
const toTime = (date: string) => Date.parse(`${date}T12:00:00Z`);
export function daysBetween(from: string, to: string) { return Math.round((toTime(to) - toTime(from)) / DAY); }
export function addDays(date: string, days: number) { return new Date(toTime(date) + days * DAY).toISOString().slice(0, 10); }
export function lastDayOfMonth(month: string) {
  const [year, value] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, value, 0)).toISOString().slice(0, 10);
}
export function monthsBetween(start: string, end: string) {
  const months: string[] = [];
  let [year, month] = start.slice(0, 7).split("-").map(Number) as [number, number];
  const last = end.slice(0, 7);
  for (let guard = 0; guard < 240; guard += 1) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (key > last) break;
    months.push(key);
    month += 1; if (month > 12) { month = 1; year += 1; }
  }
  return months;
}

// ---------------------------------------------------------------------------------------------------------
// KPI
// ---------------------------------------------------------------------------------------------------------
export type KpiDefinition = Readonly<{
  unit: KpiUnit; direction: KpiDirection;
  baselineValue: number | null; baselineDate: string | null;
  targetValue: number | null; targetDate: string | null;
}>;
export type KpiCurrent = Readonly<{ state: MetricState; value: number | null; note?: string | undefined }>;
export type KpiEvaluation = Readonly<{
  tone: Tone;
  /** Meta proporcional ao tempo decorrido (entre a linha de base e a meta). */
  expected: number | null;
  /** Atual ÷ esperado (UP) ou esperado ÷ atual (DOWN), em bps. */
  attainmentBps: number | null;
  /** Quanto do caminho até a meta final já foi feito (para as mini barras), em bps de 0 a 10000. */
  progressBps: number | null;
  /** Meta final atingida? null quando não há valor. */
  met: boolean | null;
}>;

export const hasKpiValue = (current: KpiCurrent | null | undefined): current is KpiCurrent & { value: number } =>
  Boolean(current) && current!.value !== null && (current!.state === "VALUE" || current!.state === "ZERO" || current!.state === "PARTIAL");

/** Meta esperada hoje: proporcional ao tempo entre a linha de base e a data da meta. */
export function expectedKpiValue(kpi: KpiDefinition, today: string, periodStart: string): number | null {
  const target = kpi.targetValue;
  if (target === null) return null;
  if (!kpi.targetDate || today >= kpi.targetDate) return target;
  const base = kpi.baselineValue ?? (kpi.direction === "UP" ? 0 : null);
  if (base === null) return target;
  // Só interpola quando a meta pede melhora; se a base já está do lado bom, vale a meta cheia.
  const improving = kpi.direction === "UP" ? target > base : target < base;
  if (!improving) return target;
  const start = kpi.baselineDate ?? periodStart;
  const span = daysBetween(start, kpi.targetDate);
  if (span <= 0) return target;
  const fraction = Math.min(1, Math.max(0, daysBetween(start, today) / span));
  const value = base + (target - base) * fraction;
  return kpi.unit === "COUNT" ? (kpi.direction === "UP" ? Math.floor(value) : Math.ceil(value)) : value;
}

export function toneForRatio(ratio: number): Tone {
  return ratio >= 1 ? "GREEN" : ratio >= 0.8 ? "YELLOW" : "RED";
}

export function evaluateKpi(kpi: KpiDefinition, current: KpiCurrent | null | undefined, today: string, periodStart: string): KpiEvaluation {
  const expected = expectedKpiValue(kpi, today, periodStart);
  if (!hasKpiValue(current)) return { tone: "NEUTRAL", expected, attainmentBps: null, progressBps: null, met: null };
  const actual = current.value;
  const target = kpi.targetValue;
  if (kpi.unit === "BOOLEAN") {
    const met = kpi.direction === "UP" ? actual >= 1 : actual <= 0;
    const late = kpi.targetDate !== null && today > kpi.targetDate;
    return { tone: met ? "GREEN" : late ? "RED" : "NEUTRAL", expected, attainmentBps: null, progressBps: met ? 10_000 : 0, met };
  }
  const met = target === null ? null : kpi.direction === "UP" ? actual >= target : actual <= target;
  const progress = target === null ? null : kpi.direction === "UP"
    ? (target > 0 ? actual / target : 1)
    : (actual > 0 ? target / actual : 1);
  const progressBps = progress === null ? null : Math.round(Math.max(0, Math.min(1, progress)) * 10_000);
  if (expected === null) return { tone: "NEUTRAL", expected, attainmentBps: null, progressBps, met };
  const ratio = kpi.direction === "UP"
    ? (expected <= 0 ? 1 : actual / expected)
    : (actual <= 0 ? 1 : expected / actual);
  return { tone: toneForRatio(ratio), expected, attainmentBps: Math.round(ratio * 10_000), progressBps, met };
}

// ---------------------------------------------------------------------------------------------------------
// Iniciativas
// ---------------------------------------------------------------------------------------------------------
const finished: readonly InitiativeStatus[] = ["CONCLUIDO", "DESCARTADO"];
/** Já entregue ou funcionando: conta como feito no progresso e no burn-up. */
export const deliveredStatuses: readonly InitiativeStatus[] = ["CONCLUIDO", "RODANDO"];

export function effectiveProgressBps(item: Readonly<{ status: InitiativeStatus; progressBps: number; tasksTotal: number; tasksDone: number }>) {
  if (deliveredStatuses.includes(item.status)) return 10_000;
  if (item.tasksTotal > 0) return Math.round(item.tasksDone / item.tasksTotal * 10_000);
  return item.progressBps;
}

export type HealthInput = Readonly<{
  status: InitiativeStatus;
  horizon: HorizonCode;
  startDate: string | null;
  endDate: string | null;
  ownerLabel: string | null;
  ownerUserId: string | null;
  progressBps: number;
  blocker: string | null;
  /** Último check-in; sem check-in vale a data de criação da iniciativa. */
  lastTouchedAt: string;
  kpis: readonly Readonly<{ code: string; tone: Tone }>[];
  dependencies: readonly Readonly<{ code: string; status: InitiativeStatus }>[];
}>;
export type HealthResult = Readonly<{ health: Health; reasons: readonly string[] }>;

export const STALE_CHECKIN_DAYS = 14;

export function initiativeHealth(item: HealthInput, today: string): HealthResult {
  if (item.status === "CONCLUIDO") return { health: "DONE", reasons: ["Concluída."] };
  if (item.status === "DESCARTADO") return { health: "DONE", reasons: ["Descartada: fora das contas de progresso."] };
  if (item.status === "PAUSADO") return { health: "GREEN", reasons: ["Pausada de propósito."] };
  const red: string[] = [];
  const yellow: string[] = [];
  if (item.status === "BLOQUEADO") red.push(`Bloqueada: ${item.blocker?.trim() || "sem motivo registrado"}`);
  if (item.status === "RODANDO_SEM_RESULTADO") red.push("Rodando sem resultado: corrigir ou cortar.");
  if (item.endDate && item.endDate < today && item.status !== "RODANDO") red.push(`Prazo vencido em ${formatDay(item.endDate)}.`);
  for (const kpi of item.kpis) if (kpi.tone === "RED") red.push(`Meta ${kpi.code} no vermelho.`);
  const started = !item.startDate || item.startDate <= today;
  if (item.horizon === "AGORA" && !item.ownerLabel?.trim() && !item.ownerUserId) red.push("Está em Agora sem dono.");
  if (item.horizon === "AGORA" && started && daysBetween(item.lastTouchedAt, today) > STALE_CHECKIN_DAYS) red.push(`Em Agora sem avanço registrado há mais de ${STALE_CHECKIN_DAYS} dias.`);
  if (item.endDate && item.endDate >= today && daysBetween(today, item.endDate) <= 14 && item.progressBps < 7_000) yellow.push(`Termina em ${daysBetween(today, item.endDate)} dia(s) com ${Math.round(item.progressBps / 100)}% feito.`);
  if (item.status === "A_CONFIRMAR") yellow.push("Status atual a confirmar.");
  for (const kpi of item.kpis) if (kpi.tone === "YELLOW") yellow.push(`Meta ${kpi.code} em atenção.`);
  for (const dependency of item.dependencies) if (!deliveredStatuses.includes(dependency.status)) yellow.push(`Depende de ${dependency.code}, ainda não entregue.`);
  if (item.status !== "BLOQUEADO" && item.blocker?.trim()) yellow.push(`Bloqueio anotado: ${item.blocker.trim()}`);
  if (red.length) return { health: "RED", reasons: [...red, ...yellow] };
  if (yellow.length) return { health: "YELLOW", reasons: yellow };
  if (item.horizon === "DEPOIS" && !item.startDate && !item.endDate) return { health: "NO_DATE", reasons: ["Depois, ainda sem datas."] };
  return { health: "GREEN", reasons: ["No caminho."] };
}

function formatDay(date: string) { return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(2, 4)}`; }

/** Progresso do objetivo: média das iniciativas ponderada pela prioridade (1 pesa 5, 5 pesa 1), sem as descartadas. */
export function objectiveProgressBps(items: readonly Readonly<{ status: InitiativeStatus; priority: number; progressBps: number }>[]) {
  const counted = items.filter((item) => item.status !== "DESCARTADO");
  if (!counted.length) return null;
  const weight = (priority: number) => Math.max(1, 6 - priority);
  const total = counted.reduce((sum, item) => sum + weight(item.priority), 0);
  return Math.round(counted.reduce((sum, item) => sum + item.progressBps * weight(item.priority), 0) / total);
}

export type FocusCandidate = Readonly<{ id: string; status: InitiativeStatus; horizon: HorizonCode; critical: boolean; priority: number; endDate: string | null; sortOrder: number }>;

/** Foco da semana: até 7 iniciativas de Agora não concluídas, por crítico, prioridade e prazo. */
export function weeklyFocus<T extends FocusCandidate>(items: readonly T[], limit = 7): T[] {
  return items
    .filter((item) => item.horizon === "AGORA" && !finished.includes(item.status) && item.status !== "PAUSADO")
    .sort((left, right) => Number(right.critical) - Number(left.critical) || left.priority - right.priority || (left.endDate ?? "9999").localeCompare(right.endDate ?? "9999") || left.sortOrder - right.sortOrder)
    .slice(0, limit);
}

// ---------------------------------------------------------------------------------------------------------
// Burn-up
// ---------------------------------------------------------------------------------------------------------
export type StatusChange = Readonly<{ at: string; from: InitiativeStatus; to: InitiativeStatus }>;

/** Status numa data, reconstruído pelos eventos: a primeira mudança depois da data diz de onde ele veio. */
export function statusAt(current: InitiativeStatus, changes: readonly StatusChange[], date: string): InitiativeStatus {
  const sorted = [...changes].sort((left, right) => left.at.localeCompare(right.at));
  const next = sorted.find((change) => change.at > date);
  return next ? next.from : current;
}

export function buildBurnup(input: Readonly<{
  periodStart: string; periodEnd: string; today: string; historyStart: string;
  initiatives: readonly Readonly<{ status: InitiativeStatus; endDate: string | null; changes: readonly StatusChange[] }>[];
}>) {
  const months = monthsBetween(input.periodStart, input.periodEnd);
  const counted = input.initiatives.filter((item) => item.status !== "DESCARTADO");
  const planned = months.map((month) => counted.filter((item) => item.endDate !== null && item.endDate <= lastDayOfMonth(month)).length);
  const actual = months.map((month) => {
    const last = lastDayOfMonth(month);
    if (`${month}-01` > input.today) return null;
    if (last < input.historyStart) return null;
    const at = last < input.today ? last : input.today;
    return counted.filter((item) => deliveredStatuses.includes(statusAt(item.status, item.changes, at))).length;
  });
  return { months, planned, actual, total: counted.length };
}

// ---------------------------------------------------------------------------------------------------------
// Marcos
// ---------------------------------------------------------------------------------------------------------
/** Critério ligado a KPI é avaliado sozinho quando o KPI tem valor; senão vale a marcação manual. */
export function criterionResult(criterion: Readonly<{ met: boolean | null; kpiId: string | null }>, kpi: KpiEvaluation | undefined) {
  if (criterion.kpiId && kpi && kpi.met !== null) return { met: kpi.met, auto: true };
  return { met: criterion.met, auto: false };
}
