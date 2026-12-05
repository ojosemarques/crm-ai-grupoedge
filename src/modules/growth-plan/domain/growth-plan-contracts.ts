import { z } from "zod";

/**
 * Contratos do plano de crescimento (MAPA). Dinheiro em centavos inteiros,
 * percentuais em basis points (0 a 10.000) e mês civil `YYYY-MM` no fuso do workspace.
 */

export const growthPlanMonthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
export const growthPlanMonthSchema = z.string().regex(growthPlanMonthPattern, "Use o mês no formato AAAA-MM.");
export const growthPlanKeySchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{2,79}$/, "Use letras minúsculas, números, hífen ou sublinhado.");
const idempotencyKeySchema = z.string().trim().min(8).max(160);
const reasonSchema = z.string().trim().min(3, "Informe o motivo.").max(500);

export const growthPlanRoles = ["CLOSER", "SDR", "CUSTOMER_SUCCESS", "DEV"] as const;
export const growthPlanLevels = ["JUNIOR", "PLENO", "SENIOR", "CURRENT"] as const;
export const growthPlanAssumptionKinds = ["BPS", "CENTS", "INTEGER", "DECIMAL_STRING"] as const;
export const growthPlanCostLines = ["adSpend", "payroll", "commissions", "office", "infra", "ai", "tax", "proLabore", "excluded"] as const;
export type GrowthPlanRole = (typeof growthPlanRoles)[number];
export type GrowthPlanLevel = (typeof growthPlanLevels)[number];
export type GrowthPlanAssumptionKind = (typeof growthPlanAssumptionKinds)[number];
export type GrowthPlanCostLine = (typeof growthPlanCostLines)[number];

export const growthPlanCostLineLabels: Readonly<Record<GrowthPlanCostLine, string>> = {
  adSpend: "Anúncios", payroll: "Time (folha)", commissions: "Comissões", office: "Escritório", infra: "Infra",
  ai: "IA por cliente", tax: "Imposto", proLabore: "Pró-labore", excluded: "Fora do plano (visível)",
};

/** Métricas mensais do plano. Contagens são inteiras; valores `*Cents` são centavos. */
export const growthPlanCountKeys = ["businessDays", "closers", "sdrs", "customerSuccess", "leads", "meetingsScheduled", "meetingsHeld", "newContracts", "activeCustomers"] as const;
export const growthPlanCentsKeys = ["soldAcvCents", "upfrontCents", "installmentsCents", "cashInCents", "adSpendCents", "payrollCents", "commissionsCents", "officeCents", "infraCents", "aiCents", "taxCents", "totalCostCents", "profitCents", "proLaboreCents", "cashEndCents", "mrrCents"] as const;
export type GrowthPlanCountKey = (typeof growthPlanCountKeys)[number];
export type GrowthPlanCentsKey = (typeof growthPlanCentsKeys)[number];
export type GrowthPlanMetricKey = GrowthPlanCountKey | GrowthPlanCentsKey;
export const growthPlanMetricKeys = [...growthPlanCountKeys, ...growthPlanCentsKeys] as const;

export type GrowthPlanMonthValues = Readonly<Record<GrowthPlanMetricKey, number>>;
export type GrowthPlanMonthRow = GrowthPlanMonthValues & Readonly<{ month: string }>;

/** Premissas obrigatórias (seção 3.2) e estado de abertura usado pelo motor. */
export const growthPlanAssumptionCatalog = {
  costPerLeadCents: { kind: "CENTS", label: "Custo por lead (CPL)" },
  leadToScheduledBps: { kind: "BPS", label: "Lead → agendamento" },
  scheduledToHeldBps: { kind: "BPS", label: "Agendamento → comparecimento" },
  heldToContractBps: { kind: "BPS", label: "Comparecimento → contrato" },
  cacCents: { kind: "CENTS", label: "CAC (derivado do CPL e das taxas)" },
  averageAcvCents: { kind: "CENTS", label: "ACV médio por contrato" },
  upfrontShareBps: { kind: "BPS", label: "Entrada no mês da venda" },
  installmentsAfterUpfront: { kind: "INTEGER", label: "Parcelas após a entrada" },
  annualChurnBps: { kind: "BPS", label: "Churn anual" },
  commissionAvgBps: { kind: "BPS", label: "Comissão média" },
  commissionScheduleBps: { kind: "DECIMAL_STRING", label: "Liberação da comissão (S+1, S+2, S+3)" },
  taxOnCashInBps: { kind: "BPS", label: "Imposto sobre entradas" },
  aiCostPerCustomerCents: { kind: "CENTS", label: "IA por cliente ativo por mês" },
  officeMonthlyCents: { kind: "CENTS", label: "Escritório por mês" },
  infraMonthlyCents: { kind: "CENTS", label: "Infra por mês" },
  proLaboreCents: { kind: "CENTS", label: "Pró-labore por mês" },
  proLaboreProfitThresholdCents: { kind: "CENTS", label: "Lucro mínimo para pagar pró-labore" },
  meetingsPerCloserPerDay: { kind: "DECIMAL_STRING", label: "Reuniões realizadas por vendedor por dia útil" },
  newCloserFirstMonthContracts: { kind: "INTEGER", label: "Contratos do vendedor no 1º mês" },
  closerMinMaxContracts: { kind: "DECIMAL_STRING", label: "Contratos por vendedor (mín-máx)" },
  closersPerSdr: { kind: "INTEGER", label: "Vendedores por pré-vendas" },
  customersPerCsAfterFirst40: { kind: "INTEGER", label: "Clientes por atendimento após os 40 primeiros" },
  payrollPaidNextMonth: { kind: "INTEGER", label: "Folha paga no mês seguinte (1 = sim)" },
  openingCashCents: { kind: "CENTS", label: "Caixa de abertura" },
  // Estado de abertura (fim do mês anterior ao plano), necessário para reproduzir o MAPA.
  openingActiveCustomers: { kind: "INTEGER", label: "Clientes ativos na abertura" },
  openingMrrBaseCents: { kind: "CENTS", label: "MRR da base atual (sem churn no plano)" },
  priorMonthSoldAcvCents: { kind: "CENTS", label: "Vendido no mês anterior ao plano" },
  priorMonthUpfrontCents: { kind: "CENTS", label: "Entrada do mês anterior ao plano" },
  priorMonthPayrollCents: { kind: "CENTS", label: "Folha do mês anterior (paga no 1º mês)" },
  commissionsAlreadyDueCents: { kind: "DECIMAL_STRING", label: "Comissões já devidas (1º, 2º e 3º mês)" },
  receivablesBaseCents: { kind: "DECIMAL_STRING", label: "Parcelas a receber da base atual, por mês" },
  partnerOwnedCustomers: { kind: "INTEGER", label: "Clientes atendidos pelo sócio" },
} as const satisfies Record<string, { kind: GrowthPlanAssumptionKind; label: string }>;
export type GrowthPlanAssumptionKey = keyof typeof growthPlanAssumptionCatalog;
export const growthPlanAssumptionKeys = Object.keys(growthPlanAssumptionCatalog) as GrowthPlanAssumptionKey[];
export const requiredAssumptionKeys = growthPlanAssumptionKeys;

export type StoredAssumption = Readonly<{ key: string; valueKind: GrowthPlanAssumptionKind; value: string; note?: string | null }>;

const integerString = /^-?\d+$/;
const decimalString = /^-?\d+(\.\d+)?$/;

function list(value: string, field: string) {
  const parts = value.split(",").map((item) => item.trim());
  if (!parts.length || parts.some((item) => !integerString.test(item))) throw new Error(`Premissa ${field} deve ser uma lista de inteiros separada por vírgula.`);
  return parts.map(Number);
}

export function validateAssumptionValue(key: GrowthPlanAssumptionKey, value: string) {
  const kind = growthPlanAssumptionCatalog[key].kind;
  if (kind === "BPS") { if (!integerString.test(value) || Number(value) < 0 || Number(value) > 10_000) throw new Error(`${growthPlanAssumptionCatalog[key].label}: use basis points de 0 a 10.000.`); return; }
  if (kind === "CENTS" || kind === "INTEGER") { if (!integerString.test(value) || Number(value) < 0) throw new Error(`${growthPlanAssumptionCatalog[key].label}: use um inteiro não negativo.`); return; }
  if (key === "closerMinMaxContracts") { if (!/^\d+-\d+$/.test(value)) throw new Error("Contratos por vendedor: use o formato mín-máx."); return; }
  if (key === "meetingsPerCloserPerDay") { if (!decimalString.test(value) || Number(value) <= 0) throw new Error("Reuniões por vendedor por dia: use um decimal positivo."); return; }
  list(value, key);
}

export type GrowthPlanAssumptions = Readonly<{
  costPerLeadCents: number; leadToScheduledBps: number; scheduledToHeldBps: number; heldToContractBps: number; cacCents: number;
  averageAcvCents: number; upfrontShareBps: number; installmentsAfterUpfront: number; annualChurnBps: number; commissionAvgBps: number;
  commissionScheduleBps: readonly number[]; taxOnCashInBps: number; aiCostPerCustomerCents: number; officeMonthlyCents: number;
  infraMonthlyCents: number; proLaboreCents: number; proLaboreProfitThresholdCents: number; meetingsPerCloserPerDay: number;
  newCloserFirstMonthContracts: number; closerMinContracts: number; closerMaxContracts: number; closersPerSdr: number;
  customersPerCsAfterFirst40: number; payrollPaidNextMonth: boolean; openingCashCents: number; openingActiveCustomers: number;
  openingMrrBaseCents: number; priorMonthSoldAcvCents: number; priorMonthUpfrontCents: number; priorMonthPayrollCents: number;
  commissionsAlreadyDueCents: readonly number[]; receivablesBaseCents: readonly number[]; partnerOwnedCustomers: number;
}>;

export function parseAssumptions(rows: readonly StoredAssumption[]): GrowthPlanAssumptions {
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  const missing = requiredAssumptionKeys.filter((key) => !byKey.has(key));
  if (missing.length) throw new Error(`Premissas ausentes: ${missing.join(", ")}.`);
  for (const key of requiredAssumptionKeys) validateAssumptionValue(key, byKey.get(key)!);
  const n = (key: GrowthPlanAssumptionKey) => Number(byKey.get(key));
  const [closerMinContracts, closerMaxContracts] = byKey.get("closerMinMaxContracts")!.split("-").map(Number) as [number, number];
  return Object.freeze({
    costPerLeadCents: n("costPerLeadCents"), leadToScheduledBps: n("leadToScheduledBps"), scheduledToHeldBps: n("scheduledToHeldBps"),
    heldToContractBps: n("heldToContractBps"), cacCents: n("cacCents"), averageAcvCents: n("averageAcvCents"), upfrontShareBps: n("upfrontShareBps"),
    installmentsAfterUpfront: n("installmentsAfterUpfront"), annualChurnBps: n("annualChurnBps"), commissionAvgBps: n("commissionAvgBps"),
    commissionScheduleBps: list(byKey.get("commissionScheduleBps")!, "commissionScheduleBps"), taxOnCashInBps: n("taxOnCashInBps"),
    aiCostPerCustomerCents: n("aiCostPerCustomerCents"), officeMonthlyCents: n("officeMonthlyCents"), infraMonthlyCents: n("infraMonthlyCents"),
    proLaboreCents: n("proLaboreCents"), proLaboreProfitThresholdCents: n("proLaboreProfitThresholdCents"),
    meetingsPerCloserPerDay: n("meetingsPerCloserPerDay"), newCloserFirstMonthContracts: n("newCloserFirstMonthContracts"),
    closerMinContracts, closerMaxContracts, closersPerSdr: n("closersPerSdr"), customersPerCsAfterFirst40: n("customersPerCsAfterFirst40"),
    payrollPaidNextMonth: n("payrollPaidNextMonth") === 1, openingCashCents: n("openingCashCents"), openingActiveCustomers: n("openingActiveCustomers"),
    openingMrrBaseCents: n("openingMrrBaseCents"), priorMonthSoldAcvCents: n("priorMonthSoldAcvCents"), priorMonthUpfrontCents: n("priorMonthUpfrontCents"),
    priorMonthPayrollCents: n("priorMonthPayrollCents"), commissionsAlreadyDueCents: list(byKey.get("commissionsAlreadyDueCents")!, "commissionsAlreadyDueCents"),
    receivablesBaseCents: list(byKey.get("receivablesBaseCents")!, "receivablesBaseCents"), partnerOwnedCustomers: n("partnerOwnedCustomers"),
  });
}

export type GrowthPlanHeadcountRow = Readonly<{
  month: string; role: GrowthPlanRole; level: GrowthPlanLevel; count: number; monthlySalaryCents: number; monthlyBonusCents: number;
  startsOn: string; note?: string | null;
}>;
export type GrowthPlanSalaryRow = Readonly<{ role: GrowthPlanRole; level: GrowthPlanLevel; monthlySalaryCents: number; monthlyBonusCents: number; note?: string | null }>;

const centsInput = z.union([z.string().regex(integerString), z.number().int()]).transform((value) => Number(value)).pipe(z.number().int().min(0).max(Number.MAX_SAFE_INTEGER));
const countInput = z.number().int().min(0).max(10_000_000);

export const growthPlanMonthInputSchema = z.object({
  month: growthPlanMonthSchema,
  holidays: z.array(z.iso.date()).max(31).default([]),
  ...Object.fromEntries(growthPlanCountKeys.map((key) => [key, countInput])) as Record<GrowthPlanCountKey, typeof countInput>,
  ...Object.fromEntries(growthPlanCentsKeys.map((key) => [key, key === "profitCents" || key === "cashEndCents" ? z.union([z.string().regex(integerString), z.number().int()]).transform((value) => Number(value)) : centsInput])) as Record<GrowthPlanCentsKey, typeof centsInput>,
}).strict();

export const growthPlanHeadcountInputSchema = z.object({
  month: growthPlanMonthSchema, role: z.enum(growthPlanRoles), level: z.enum(growthPlanLevels), count: z.number().int().min(0).max(1_000),
  monthlySalaryCents: centsInput, monthlyBonusCents: centsInput.default(0), startsOn: z.iso.date(), note: z.string().trim().max(200).nullish(),
}).strict();

export const growthPlanAssumptionInputSchema = z.object({
  key: z.enum(growthPlanAssumptionKeys as [GrowthPlanAssumptionKey, ...GrowthPlanAssumptionKey[]]), value: z.string().trim().min(1).max(500), note: z.string().trim().max(300).nullish(),
}).strict().superRefine((item, context) => {
  try { validateAssumptionValue(item.key, item.value); } catch (error) { context.addIssue({ code: "custom", message: error instanceof Error ? error.message : "Premissa inválida.", path: ["value"] }); }
});

const base = { idempotencyKey: idempotencyKeySchema };

export const growthPlanActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("CREATE_DRAFT"), ...base, key: growthPlanKeySchema, name: z.string().trim().min(3).max(120), description: z.string().trim().max(1_000).nullish(), firstMonth: growthPlanMonthSchema, monthCount: z.number().int().min(1).max(24), copyFromPlanId: z.string().uuid().nullish() }).strict(),
  z.object({ action: z.literal("UPDATE_DRAFT"), ...base, planId: z.string().uuid(), expectedRevision: z.number().int().positive(), name: z.string().trim().min(3).max(120).optional(), description: z.string().trim().max(1_000).nullish(), assumptions: z.array(growthPlanAssumptionInputSchema).max(60).optional(), months: z.array(growthPlanMonthInputSchema).max(24).optional(), headcount: z.array(growthPlanHeadcountInputSchema).max(400).optional() }).strict(),
  z.object({ action: z.literal("RECALCULATE_TARGETS"), ...base, planId: z.string().uuid(), expectedRevision: z.number().int().positive() }).strict(),
  z.object({ action: z.literal("PUBLISH"), ...base, planId: z.string().uuid(), expectedRevision: z.number().int().positive(), reason: reasonSchema }).strict(),
  z.object({ action: z.literal("NEW_VERSION"), ...base, planId: z.string().uuid(), expectedRevision: z.number().int().positive(), reason: reasonSchema }).strict(),
  z.object({ action: z.literal("RETIRE"), ...base, planId: z.string().uuid(), expectedRevision: z.number().int().positive(), reason: reasonSchema }).strict(),
  z.object({ action: z.literal("UPDATE_COST_MAPPING"), ...base, mappings: z.array(z.object({ categoryId: z.string().uuid(), line: z.enum(growthPlanCostLines).nullable() }).strict()).min(1).max(300) }).strict(),
  z.object({ action: z.literal("SET_ACTUAL_OVERRIDE"), ...base, planId: z.string().uuid(), month: growthPlanMonthSchema, metric: z.enum(["closers", "sdrs", "customerSuccess"]), value: z.number().int().min(0).max(10_000).nullable(), reason: reasonSchema }).strict(),
  z.object({ action: z.literal("FREEZE_FORECAST"), ...base, planId: z.string().uuid(), note: z.string().trim().max(300).nullish() }).strict(),
]);
export type GrowthPlanAction = z.infer<typeof growthPlanActionSchema>;

export const growthPlanQuerySchema = z.object({
  plan: growthPlanKeySchema.optional(),
  month: growthPlanMonthSchema.optional(),
  version: z.coerce.number().int().positive().optional(),
}).strict();

export function monthsBetween(firstMonth: string, count: number) {
  const [year, month] = firstMonth.split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 + index, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

export function shiftMonth(month: string, delta: number) { return monthsBetween(month, 1 + Math.max(0, delta)).at(-1)!; }
export function previousMonth(month: string) {
  const [year, value] = month.split("-").map(Number) as [number, number];
  const date = new Date(Date.UTC(year, value - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}
