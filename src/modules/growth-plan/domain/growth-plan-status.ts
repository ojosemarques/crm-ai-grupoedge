/**
 * Regras puras de estado, ritmo e cor da aba Metas e Forecasting.
 * Dado ausente nunca vira zero: cada valor carrega o seu estado.
 */
export const metricStates = ["VALUE", "ZERO", "NO_DENOMINATOR", "PARTIAL", "NOT_APPLICABLE", "NOT_AVAILABLE"] as const;
export type MetricState = (typeof metricStates)[number];
export type MetricValue = Readonly<{
  state: MetricState;
  value: number | null;
  /** Explica a origem ou a indisponibilidade (tooltip "como calculamos"). */
  note?: string | undefined;
  manual?: boolean | undefined;
  href?: string | undefined;
}>;

export const metric = {
  of(value: number, note?: string, href?: string): MetricValue { return Object.freeze({ state: value === 0 ? "ZERO" : "VALUE", value, note, href }); },
  partial(value: number, note: string, href?: string): MetricValue { return Object.freeze({ state: "PARTIAL", value, note, href }); },
  unavailable(note: string): MetricValue { return Object.freeze({ state: "NOT_AVAILABLE", value: null, note }); },
  notApplicable(note: string): MetricValue { return Object.freeze({ state: "NOT_APPLICABLE", value: null, note }); },
  noDenominator(note: string): MetricValue { return Object.freeze({ state: "NO_DENOMINATOR", value: null, note }); },
};

export function hasValue(item: MetricValue | undefined): item is MetricValue & { value: number } {
  return Boolean(item) && item!.value !== null && (item!.state === "VALUE" || item!.state === "ZERO" || item!.state === "PARTIAL");
}

/** Divide dois valores observados; sem denominador o resultado é NO_DENOMINATOR, nunca zero. */
export function ratio(numerator: MetricValue | undefined, denominator: MetricValue | undefined, note?: string): MetricValue {
  if (!hasValue(numerator) || !hasValue(denominator)) return metric.unavailable(note ?? "Uma das bases do cálculo está indisponível.");
  if (denominator.value === 0) return metric.noDenominator(note ?? "Sem base no período.");
  const value = numerator.value / denominator.value;
  return numerator.state === "PARTIAL" || denominator.state === "PARTIAL" ? metric.partial(value, note ?? "Base parcial.") : metric.of(value, note);
}

export function sumMetrics(items: readonly (MetricValue | undefined)[], note?: string): MetricValue {
  const available = items.filter(hasValue);
  if (!available.length) return metric.unavailable(note ?? "Nenhuma das linhas tem dado.");
  const value = available.reduce((total, item) => total + item.value, 0);
  return available.length < items.length || available.some((item) => item.state === "PARTIAL") ? metric.partial(value, note ?? "Soma parcial: há linhas indisponíveis.") : metric.of(value, note);
}

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
function daysOf(month: string) {
  const [year, value] = month.split("-").map(Number) as [number, number];
  const total = new Date(Date.UTC(year, value, 0)).getUTCDate();
  return Array.from({ length: total }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);
}

export function businessDaysInMonth(month: string, holidays: readonly string[]) {
  const blocked = new Set(holidays);
  return daysOf(month).filter((day) => ![0, 6].includes(weekday(day)) && !blocked.has(day)).length;
}

/** Dias úteis já iniciados até `today` (inclusive), limitados ao total planejado do mês. */
export function elapsedBusinessDays(month: string, holidays: readonly string[], today: string, plannedBusinessDays?: number) {
  const total = plannedBusinessDays ?? businessDaysInMonth(month, holidays);
  if (today < `${month}-01`) return 0;
  if (today.slice(0, 7) > month) return total;
  const blocked = new Set(holidays);
  const elapsed = daysOf(month).filter((day) => day <= today && ![0, 6].includes(weekday(day)) && !blocked.has(day)).length;
  return Math.min(elapsed, total);
}

export type MonthPhase = "FUTURE" | "CURRENT" | "CLOSED";
export function monthPhase(month: string, today: string): MonthPhase {
  const current = today.slice(0, 7);
  return month > current ? "FUTURE" : month === current ? "CURRENT" : "CLOSED";
}

/** Fração da meta esperada até hoje: 1 para meses fechados, dias úteis decorridos ÷ dias úteis do mês no corrente. */
export function paceRatio(phase: MonthPhase, elapsed: number, total: number) {
  if (phase === "CLOSED") return 1;
  if (phase === "FUTURE") return 0;
  return total > 0 ? Math.min(1, elapsed / total) : 0;
}

export type LineKind = "VOLUME" | "COST" | "STOCK" | "NEUTRAL";
export type Tone = "GREEN" | "YELLOW" | "RED" | "NEUTRAL";

export type Attainment = Readonly<{ attainmentBps: number | null; expected: number | null; tone: Tone; state: MetricState }>;

/**
 * Atingimento contra a meta proporcional ao ritmo.
 * - Volume/receita: verde ≥ 100%, amarelo 80–99%, vermelho < 80%.
 * - Custo: verde ≤ 100%, amarelo 101–120%, vermelho > 120%.
 * - Estoque (caixa, MRR, ativos) e custos unitários comparam com a meta cheia.
 */
export function attainment(actual: MetricValue | undefined, target: number | null | undefined, kind: LineKind, pace: number, prorate = true): Attainment {
  if (target === null || target === undefined) return { attainmentBps: null, expected: null, tone: "NEUTRAL", state: "NOT_APPLICABLE" };
  if (!hasValue(actual)) return { attainmentBps: null, expected: null, tone: "NEUTRAL", state: actual?.state ?? "NOT_AVAILABLE" };
  const expected = prorate && kind !== "STOCK" ? target * pace : target;
  if (pace === 0 && prorate && kind !== "STOCK") return { attainmentBps: null, expected: 0, tone: "NEUTRAL", state: "NOT_APPLICABLE" };
  if (expected === 0) return { attainmentBps: null, expected, tone: "NEUTRAL", state: "NO_DENOMINATOR" };
  const bps = Math.round(actual.value / expected * 10_000);
  return { attainmentBps: bps, expected, tone: toneFor(bps, kind), state: actual.state };
}

export function toneFor(attainmentBps: number, kind: LineKind): Tone {
  if (kind === "NEUTRAL") return "NEUTRAL";
  if (kind === "COST") return attainmentBps <= 10_000 ? "GREEN" : attainmentBps <= 12_000 ? "YELLOW" : "RED";
  return attainmentBps >= 10_000 ? "GREEN" : attainmentBps >= 8_000 ? "YELLOW" : "RED";
}

export type SemesterVerdict = "ON_PLAN" | "ATTENTION" | "OFF_PLAN" | "UNAVAILABLE";
export const semesterVerdictLabels: Readonly<Record<SemesterVerdict, string>> = { ON_PLAN: "Dentro do plano", ATTENTION: "Atenção", OFF_PLAN: "Fora do plano", UNAVAILABLE: "Sem base" };

export function verdictFor(projected: number | null, planned: number): SemesterVerdict {
  if (projected === null || !Number.isFinite(projected) || planned <= 0) return "UNAVAILABLE";
  const bps = Math.round(projected / planned * 10_000);
  return bps >= 10_000 ? "ON_PLAN" : bps >= 9_000 ? "ATTENTION" : "OFF_PLAN";
}

/** Pior veredito entre as linhas que decidem o semestre (contratos, caixa que entra e caixa no fim). */
export function semesterVerdict(verdicts: readonly SemesterVerdict[]): SemesterVerdict {
  const order: SemesterVerdict[] = ["UNAVAILABLE", "OFF_PLAN", "ATTENTION", "ON_PLAN"];
  if (!verdicts.length) return "UNAVAILABLE";
  if (verdicts.every((item) => item === "UNAVAILABLE")) return "UNAVAILABLE";
  return verdicts.filter((item) => item !== "UNAVAILABLE").sort((left, right) => order.indexOf(left) - order.indexOf(right))[0]!;
}
