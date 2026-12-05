import type { GrowthPlanAssumptionKey, GrowthPlanCostLine, GrowthPlanHeadcountRow, GrowthPlanMonthRow, GrowthPlanSalaryRow, StoredAssumption } from "./growth-plan-contracts";
import { growthPlanAssumptionCatalog } from "./growth-plan-contracts";
import fixture from "./fixtures/mapa-s1-2027.json";

/** Plano "MAPA S1 2027" (seção 7), versão 1, publicado pelo seed idempotente. */
export const MAPA_S1_2027 = Object.freeze({
  key: "mapa-s1-2027",
  version: 1,
  name: "MAPA S1 2027",
  description: "Metas e forecasting do 1º semestre de 2027 (jan a jun), aprovadas pelo CEO.",
  idempotencyKey: "mapa-s1-2027:v1",
  firstMonth: "2027-01",
  monthCount: 6,
  workspaceSlug: "politizai",
});

const assumptionValues: Readonly<Record<GrowthPlanAssumptionKey, readonly [string, string?]>> = {
  costPerLeadCents: ["3077", "R$ 30,77"],
  leadToScheduledBps: ["4000", "40%"],
  scheduledToHeldBps: ["5000", "50%"],
  heldToContractBps: ["1230", "12,3%"],
  cacCents: ["125081", "R$ 1.250,81 (mostrar R$ 1.251)"],
  averageAcvCents: ["1477440", "R$ 14.774,40 por ano"],
  upfrontShareBps: ["3000", "30% do vendido entra no mês"],
  installmentsAfterUpfront: ["11"],
  annualChurnBps: ["800", "8% ao ano"],
  commissionAvgBps: ["650", "6,5%"],
  commissionScheduleBps: ["3500,3000,3500", "folhas S+1, S+2, S+3"],
  taxOnCashInBps: ["600", "6%"],
  aiCostPerCustomerCents: ["3700", "R$ 37 por cliente ativo por mês"],
  officeMonthlyCents: ["435974", "R$ 4.359,74"],
  infraMonthlyCents: ["195000", "R$ 1.950"],
  proLaboreCents: ["1500000", "R$ 15.000 por mês"],
  proLaboreProfitThresholdCents: ["3000000", "paga quando o lucro do mês for de R$ 30.000 ou mais"],
  meetingsPerCloserPerDay: ["4.5", "mínimo 4, máximo 7"],
  newCloserFirstMonthContracts: ["5"],
  closerMinMaxContracts: ["5-13"],
  closersPerSdr: ["2"],
  customersPerCsAfterFirst40: ["60", "os primeiros 40 clientes ficam com o sócio"],
  payrollPaidNextMonth: ["1", "a folha do mês é paga no mês seguinte"],
  openingCashCents: ["18388780", "R$ 183.887,80"],
  openingActiveCustomers: ["21", "clientes ativos em dez/2026"],
  openingMrrBaseCents: ["1126973", "R$ 11.269,73 da base atual"],
  priorMonthSoldAcvCents: ["15000000", "vendas de dez/2026: R$ 150.000"],
  priorMonthUpfrontCents: ["4000000", "entrada das vendas de dez/2026: R$ 40.000"],
  priorMonthPayrollCents: ["960000", "folha de dez/2026 paga em jan/2027"],
  commissionsAlreadyDueCents: ["245605,158980,158978", "jan R$ 2.456,05; fev R$ 1.589,80; mar R$ 1.589,78"],
  receivablesBaseCents: ["1011808,1027800,1042800,1158900,1173900,1189900", "parcelas dos clientes atuais consultadas no CRM em 04/12/2026"],
  partnerOwnedCustomers: ["40", "os primeiros 40 clientes ficam com o sócio"],
};

export const mapaAssumptions: readonly StoredAssumption[] = Object.entries(assumptionValues).map(([key, [value, note]]) => ({
  key, valueKind: growthPlanAssumptionCatalog[key as GrowthPlanAssumptionKey].kind, value, note: note ?? null,
}));

export const mapaMonths: readonly GrowthPlanMonthRow[] = fixture as GrowthPlanMonthRow[];

export const mapaHolidays: Readonly<Record<string, readonly string[]>> = {
  "2027-01": ["2027-01-01"],
  "2027-02": ["2027-02-08", "2027-02-09"],
  "2027-03": ["2027-03-26"],
  "2027-04": ["2027-04-21"],
  "2027-05": ["2027-05-27"],
  "2027-06": [],
};

export const mapaSalaryTable: readonly GrowthPlanSalaryRow[] = [
  { role: "CLOSER", level: "JUNIOR", monthlySalaryCents: 250000, monthlyBonusCents: 0, note: "Vendedor júnior" },
  { role: "CLOSER", level: "PLENO", monthlySalaryCents: 350000, monthlyBonusCents: 0, note: "Vendedor pleno" },
  { role: "CLOSER", level: "SENIOR", monthlySalaryCents: 400000, monthlyBonusCents: 0, note: "Vendedor sênior" },
  { role: "SDR", level: "JUNIOR", monthlySalaryCents: 150000, monthlyBonusCents: 70000, note: "Pré-vendas júnior: R$ 1.500 + bônus (~R$ 700)" },
  { role: "SDR", level: "PLENO", monthlySalaryCents: 220000, monthlyBonusCents: 0, note: "Pré-vendas pleno" },
  { role: "SDR", level: "SENIOR", monthlySalaryCents: 270000, monthlyBonusCents: 0, note: "Pré-vendas sênior" },
  { role: "CUSTOMER_SUCCESS", level: "JUNIOR", monthlySalaryCents: 250000, monthlyBonusCents: 0, note: "Atendimento (padrão)" },
  { role: "DEV", level: "CURRENT", monthlySalaryCents: 400000, monthlyBonusCents: 0, note: "Dev: R$ 2.500 em jan e fev; R$ 4.000 a partir de mar" },
];

function headcountFor(month: string): GrowthPlanHeadcountRow[] {
  const index = Number(month.slice(5, 7));
  const rows: GrowthPlanHeadcountRow[] = [
    { month, role: "CLOSER", level: "CURRENT", count: 1, monthlySalaryCents: 370000, monthlyBonusCents: 120000, startsOn: "2026-01-01", note: "Jhon (time atual)" },
    { month, role: "CLOSER", level: "CURRENT", count: 1, monthlySalaryCents: 250000, monthlyBonusCents: 0, startsOn: "2026-01-02", note: "Ede (time atual)" },
    { month, role: "CLOSER", level: "JUNIOR", count: 2, monthlySalaryCents: 250000, monthlyBonusCents: 0, startsOn: "2027-01-04", note: "+2 vendedores júnior em jan" },
    { month, role: "SDR", level: "CURRENT", count: 1, monthlySalaryCents: 150000, monthlyBonusCents: 70000, startsOn: "2026-01-01", note: "Carlos (time atual)" },
    { month, role: "SDR", level: "JUNIOR", count: 1, monthlySalaryCents: 150000, monthlyBonusCents: 70000, startsOn: "2027-01-04", note: "+1 pré-vendas júnior em jan" },
    { month, role: "DEV", level: "CURRENT", count: 1, monthlySalaryCents: index >= 3 ? 400000 : 250000, monthlyBonusCents: 0, startsOn: "2027-01-04", note: "Dev" },
  ];
  if (index >= 3) rows.push(
    { month, role: "CLOSER", level: "JUNIOR", count: 2, monthlySalaryCents: 250000, monthlyBonusCents: 0, startsOn: "2027-03-01", note: "+2 vendedores em mar" },
    { month, role: "SDR", level: "JUNIOR", count: 1, monthlySalaryCents: 150000, monthlyBonusCents: 70000, startsOn: "2027-03-01", note: "+1 pré-vendas em mar" },
  );
  if (index >= 5) rows.push(
    { month, role: "CLOSER", level: "JUNIOR", count: 2, monthlySalaryCents: 250000, monthlyBonusCents: 0, startsOn: "2027-05-03", note: "+2 vendedores em mai" },
    { month, role: "SDR", level: "JUNIOR", count: 1, monthlySalaryCents: 150000, monthlyBonusCents: 70000, startsOn: "2027-05-03", note: "+1 pré-vendas em mai" },
  );
  const cs = mapaMonths.find((row) => row.month === month)?.customerSuccess ?? 0;
  if (cs > 0) rows.push({ month, role: "CUSTOMER_SUCCESS", level: "JUNIOR", count: cs, monthlySalaryCents: 250000, monthlyBonusCents: 0, startsOn: "2027-01-04", note: "Atendimento (1 a cada 60 clientes após os 40 do sócio)" });
  return rows;
}

export const mapaHeadcount: readonly GrowthPlanHeadcountRow[] = mapaMonths.flatMap((row) => headcountFor(row.month));

/** Sugestão de mapeamento por chave da categoria financeira; o usuário confirma na tela. */
export const suggestedCostMapping: Readonly<Record<string, GrowthPlanCostLine>> = {
  midias_pagas: "adSpend",
  estorno_despesa_midia: "adSpend",
  aluguel: "office",
  condominio: "office",
  energia: "office",
  internet: "office",
  ferramentas: "infra",
  iof_ferramentas: "infra",
  tributos: "tax",
};

/** Mesma sugestão pelo nome exibido, para workspaces com outras chaves. */
export const suggestedCostMappingByName: Readonly<Record<string, GrowthPlanCostLine>> = {
  "Mídia paga": "adSpend",
  "Estornos de mídia paga": "adSpend",
  "Aluguel": "office",
  "Condomínio": "office",
  "Energia elétrica": "office",
  "Internet e telecomunicações": "office",
  "Software, ferramentas e infraestrutura digital": "infra",
  "IOF sobre compras internacionais": "infra",
  "Tributos federais": "tax",
};
