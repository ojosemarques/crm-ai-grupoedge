import type { GrowthPlanMetricKey, GrowthPlanMonthRow } from "./growth-plan-contracts";
import type { LineKind } from "./growth-plan-status";

export type LineFormat = "COUNT" | "CENTS" | "BPS" | "DECIMAL";
export type LineSection = "FUNNEL" | "REVENUE" | "COSTS" | "RESULT" | "TEAM";
export type GrowthPlanLineKey = GrowthPlanMetricKey | "reinvestedCents" | "upfrontShareBps" | "heldPerCloserPerDay" | "contractsPerCloser" | "leadsPerSdr";

export type GrowthPlanLine = Readonly<{
  key: GrowthPlanLineKey;
  label: string;
  section: LineSection;
  kind: LineKind;
  format: LineFormat;
  /** Compara com a meta proporcional ao ritmo no mês corrente. */
  prorate: boolean;
  /** Linha produzida pelo motor (participa do forecast). */
  engine: boolean;
  /** Soma no semestre; falso para estoques e razões. */
  additive: boolean;
}>;

const line = (key: GrowthPlanLineKey, label: string, section: LineSection, kind: LineKind, format: LineFormat, options: Partial<Pick<GrowthPlanLine, "prorate" | "engine" | "additive">> = {}): GrowthPlanLine =>
  Object.freeze({ key, label, section, kind, format, prorate: options.prorate ?? kind !== "STOCK", engine: options.engine ?? true, additive: options.additive ?? kind !== "STOCK" });

export const growthPlanLines: readonly GrowthPlanLine[] = [
  line("leads", "Leads", "FUNNEL", "VOLUME", "COUNT"),
  line("meetingsScheduled", "Agendaram (MQL)", "FUNNEL", "VOLUME", "COUNT"),
  line("meetingsHeld", "Compareceram", "FUNNEL", "VOLUME", "COUNT"),
  line("newContracts", "Contratos novos", "FUNNEL", "VOLUME", "COUNT"),
  line("soldAcvCents", "Valor vendido no mês (ACV)", "REVENUE", "VOLUME", "CENTS"),
  line("upfrontCents", "Entrada das vendas do mês", "REVENUE", "VOLUME", "CENTS"),
  line("upfrontShareBps", "% coletado no mês", "REVENUE", "STOCK", "BPS", { engine: false, additive: false, prorate: false }),
  line("installmentsCents", "Parcelas recebidas", "REVENUE", "VOLUME", "CENTS"),
  line("cashInCents", "Total que entra no caixa", "REVENUE", "VOLUME", "CENTS"),
  line("mrrCents", "MRR no fim do mês", "REVENUE", "STOCK", "CENTS"),
  line("activeCustomers", "Clientes ativos", "REVENUE", "STOCK", "COUNT"),
  line("adSpendCents", "Anúncios", "COSTS", "COST", "CENTS"),
  line("payrollCents", "Time (folha do mês anterior)", "COSTS", "COST", "CENTS"),
  line("commissionsCents", "Comissões (antigas e novas)", "COSTS", "COST", "CENTS"),
  line("officeCents", "Escritório", "COSTS", "COST", "CENTS"),
  line("infraCents", "Infra", "COSTS", "COST", "CENTS"),
  line("aiCents", "IA por cliente", "COSTS", "COST", "CENTS"),
  line("taxCents", "Imposto", "COSTS", "COST", "CENTS"),
  line("totalCostCents", "Total de custos", "COSTS", "COST", "CENTS"),
  line("profitCents", "Lucro do mês", "RESULT", "VOLUME", "CENTS"),
  line("proLaboreCents", "Pró-labore", "RESULT", "NEUTRAL", "CENTS"),
  line("reinvestedCents", "Reinvestido", "RESULT", "VOLUME", "CENTS", { engine: false }),
  line("cashEndCents", "Caixa no fim do mês", "RESULT", "STOCK", "CENTS"),
  line("closers", "Vendedores", "TEAM", "STOCK", "COUNT"),
  line("sdrs", "Pré-vendas", "TEAM", "STOCK", "COUNT"),
  line("customerSuccess", "Atendimento", "TEAM", "STOCK", "COUNT"),
  line("heldPerCloserPerDay", "Reuniões realizadas por vendedor por dia útil", "TEAM", "STOCK", "DECIMAL", { engine: false, additive: false }),
  line("contractsPerCloser", "Contratos por vendedor", "TEAM", "VOLUME", "DECIMAL", { engine: false, additive: false }),
  line("leadsPerSdr", "Leads por pré-vendas", "TEAM", "VOLUME", "DECIMAL", { engine: false, additive: false }),
];

export const growthPlanLineByKey = new Map(growthPlanLines.map((item) => [item.key, item]));

/** Meta de uma linha num mês, incluindo as linhas derivadas das metas do plano. */
export function targetFor(row: GrowthPlanMonthRow, key: GrowthPlanLineKey, meetingsPerCloserPerDay: number): number | null {
  switch (key) {
    case "reinvestedCents": return row.profitCents - row.proLaboreCents;
    case "upfrontShareBps": return row.soldAcvCents > 0 ? Math.round(row.upfrontCents / row.soldAcvCents * 10_000) : null;
    case "heldPerCloserPerDay": return meetingsPerCloserPerDay;
    case "contractsPerCloser": return row.closers > 0 ? row.newContracts / row.closers : null;
    case "leadsPerSdr": return row.sdrs > 0 ? row.leads / row.sdrs : null;
    default: return row[key];
  }
}
