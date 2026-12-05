/** Formatação da aba Metas e Forecasting: totais em reais sem centavos (`R$ 71.204`). */
export type MetricView = Readonly<{ state: string; value: number | null; note?: string | undefined; manual?: boolean | undefined; href?: string | undefined }>;
export type Format = "COUNT" | "CENTS" | "BPS" | "DECIMAL" | "UNIT_CENTS";

const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const unit = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function money(cents: number) {
  const reais = Math.round(cents / 100);
  return `${reais < 0 ? "−" : ""}R$ ${integer.format(Math.abs(reais))}`;
}
/** Custos unitários pequenos mantêm centavos (R$ 30,77); a partir de R$ 1.000 seguem o padrão dos totais (R$ 1.251). */
export function unitMoney(cents: number) {
  return Math.abs(cents) >= 100_000 ? money(cents) : `${cents < 0 ? "−" : ""}R$ ${unit.format(Math.abs(cents) / 100)}`;
}
export function percent(bps: number) {
  const value = bps / 100;
  return `${Number.isInteger(value) ? integer.format(value) : decimal.format(value)}%`;
}
export function formatValue(format: string, value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  switch (format) {
    case "CENTS": return money(value);
    case "UNIT_CENTS": return unitMoney(value);
    case "BPS": return percent(value);
    case "DECIMAL": return decimal.format(value);
    default: return integer.format(Math.round(value));
  }
}
export function stateLabel(state: string) {
  return ({ NOT_AVAILABLE: "Indisponível", NO_DENOMINATOR: "Sem base", NOT_APPLICABLE: "—", PARTIAL: "parcial" } as Record<string, string>)[state] ?? "";
}
export function formatMetric(format: string, metric: MetricView | null | undefined) {
  if (!metric) return "—";
  if (metric.value === null) return stateLabel(metric.state) || "—";
  return formatValue(format, metric.value);
}
export function toneLabel(tone: string | undefined) {
  return ({ GREEN: "No ritmo", YELLOW: "Atenção", RED: "Abaixo" } as Record<string, string>)[tone ?? ""] ?? "Sem comparação";
}
export function badgeTone(tone: string | undefined): "success" | "warning" | "danger" | "neutral" {
  return tone === "GREEN" ? "success" : tone === "YELLOW" ? "warning" : tone === "RED" ? "danger" : "neutral";
}
export const monthLabels = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export function monthLabel(month: string) {
  const [year, value] = month.split("-").map(Number) as [number, number];
  return `${monthLabels[value - 1]}/${String(year).slice(2)}`;
}
export function dateLabel(date: string | null | undefined) {
  return date ? date.slice(0, 10).split("-").reverse().join("/") : "—";
}
