import type { GrowthPlanAssumptions, GrowthPlanHeadcountRow, GrowthPlanMetricKey, GrowthPlanMonthRow, GrowthPlanSalaryRow } from "./growth-plan-contracts";

/**
 * Motor puro do MAPA (seção 6.2). Calcula em ponto flutuante e arredonda cada
 * linha para centavos/inteiros apenas na saída; totais usam as linhas já
 * arredondadas para que a tela sempre some corretamente.
 */
export type GrowthPlanEngineMonth = Readonly<{ month: string; businessDays: number }>;
export type GrowthPlanEngineActuals = Readonly<Partial<Record<GrowthPlanMetricKey, number>>>;
export type GrowthPlanEngineTeam = Readonly<{ readyClosers: number; newClosers: number; sdrs?: number }>;

export type GrowthPlanEngineInput = Readonly<{
  months: readonly GrowthPlanEngineMonth[];
  assumptions: GrowthPlanAssumptions;
  headcount: readonly GrowthPlanHeadcountRow[];
  salaryTable: readonly GrowthPlanSalaryRow[];
  /** Valores observados que substituem o cálculo daquele mês e alimentam os meses seguintes (projeção). */
  actuals?: Readonly<Record<string, GrowthPlanEngineActuals>>;
  /** Time efetivo por mês, quando diferente do headcount planejado (projeção com time realizado). */
  team?: Readonly<Record<string, GrowthPlanEngineTeam>>;
  /** Parcelas a receber da base atual por mês; padrão: premissa `receivablesBaseCents` na ordem dos meses. */
  receivablesBaseByMonth?: Readonly<Record<string, number>>;
}>;

export function monthlyChurnRate(annualChurnBps: number) {
  return 1 - (1 - annualChurnBps / 10_000) ** (1 / 12);
}

export function derivedCacCents(assumptions: Pick<GrowthPlanAssumptions, "costPerLeadCents" | "leadToScheduledBps" | "scheduledToHeldBps" | "heldToContractBps">) {
  const conversion = (assumptions.leadToScheduledBps / 10_000) * (assumptions.scheduledToHeldBps / 10_000) * (assumptions.heldToContractBps / 10_000);
  return conversion > 0 ? assumptions.costPerLeadCents / conversion : Number.NaN;
}

export function customerSuccessHeadcount(activeCustomers: number, partnerOwnedCustomers: number, customersPerCs: number) {
  if (activeCustomers <= partnerOwnedCustomers || customersPerCs <= 0) return 0;
  return Math.ceil((activeCustomers - partnerOwnedCustomers) / customersPerCs);
}

function monthOf(date: string) { return date.slice(0, 7); }

export function plannedTeam(headcount: readonly GrowthPlanHeadcountRow[], month: string): Required<GrowthPlanEngineTeam> & { dev: number; customerSuccess: number } {
  const rows = headcount.filter((row) => row.month === month);
  const sum = (role: GrowthPlanHeadcountRow["role"], predicate: (row: GrowthPlanHeadcountRow) => boolean = () => true) => rows.filter((row) => row.role === role && predicate(row)).reduce((total, row) => total + row.count, 0);
  const newClosers = sum("CLOSER", (row) => monthOf(row.startsOn) === month);
  return { readyClosers: sum("CLOSER") - newClosers, newClosers, sdrs: sum("SDR"), dev: sum("DEV"), customerSuccess: sum("CUSTOMER_SUCCESS") };
}

function payrollCost(headcount: readonly GrowthPlanHeadcountRow[], salaryTable: readonly GrowthPlanSalaryRow[], month: string, customerSuccess: number) {
  const fixed = headcount.filter((row) => row.month === month && row.role !== "CUSTOMER_SUCCESS").reduce((total, row) => total + row.count * (row.monthlySalaryCents + row.monthlyBonusCents), 0);
  const csRow = salaryTable.find((row) => row.role === "CUSTOMER_SUCCESS" && row.level === "JUNIOR") ?? salaryTable.find((row) => row.role === "CUSTOMER_SUCCESS");
  return fixed + customerSuccess * ((csRow?.monthlySalaryCents ?? 0) + (csRow?.monthlyBonusCents ?? 0));
}

export function runGrowthPlanEngine(input: GrowthPlanEngineInput): GrowthPlanMonthRow[] {
  const a = input.assumptions;
  const churn = monthlyChurnRate(a.annualChurnBps);
  const keep = 1 - churn;
  const h2c = a.heldToContractBps / 10_000;
  const s2h = a.scheduledToHeldBps / 10_000;
  const l2s = a.leadToScheduledBps / 10_000;
  const upfrontShare = a.upfrontShareBps / 10_000;
  const commission = a.commissionAvgBps / 10_000;
  const schedule = a.commissionScheduleBps.map((value) => value / 10_000);
  const installments = Math.max(1, a.installmentsAfterUpfront);
  const sold: number[] = [];
  const upfronts: number[] = [];
  const payrollByMonth: number[] = [];
  const rows: GrowthPlanMonthRow[] = [];
  let active = a.openingActiveCustomers;
  let cash = a.openingCashCents;

  input.months.forEach(({ month, businessDays }, i) => {
    const actual = input.actuals?.[month] ?? {};
    const pick = (key: GrowthPlanMetricKey, computed: number) => actual[key] ?? computed;
    const planned = plannedTeam(input.headcount, month);
    const team = input.team?.[month] ?? planned;
    const sdrs = team.sdrs ?? planned.sdrs;
    const closers = team.readyClosers + team.newClosers;

    const computedContracts = team.readyClosers * a.meetingsPerCloserPerDay * businessDays * h2c + team.newClosers * a.newCloserFirstMonthContracts;
    const contracts = actual.newContracts ?? computedContracts;
    const held = actual.meetingsHeld ?? (h2c > 0 ? contracts / h2c : 0);
    const scheduled = actual.meetingsScheduled ?? (s2h > 0 ? held / s2h : 0);
    const leads = actual.leads ?? (l2s > 0 ? scheduled / l2s : 0);
    const soldAcv = pick("soldAcvCents", contracts * a.averageAcvCents);
    const upfront = pick("upfrontCents", soldAcv * upfrontShare);
    sold.push(soldAcv);
    upfronts.push(upfront);

    const base = input.receivablesBaseByMonth ? input.receivablesBaseByMonth[month] ?? 0 : a.receivablesBaseCents[i] ?? 0;
    let installmentsDue = base + (i + 1 <= installments ? (a.priorMonthSoldAcvCents - a.priorMonthUpfrontCents) / installments : 0);
    for (let k = 0; k < i; k += 1) {
      if (i - k <= installments) installmentsDue += (sold[k]! - upfronts[k]!) / installments * keep ** (i - k);
    }
    const installmentsCents = pick("installmentsCents", installmentsDue);
    const cashIn = pick("cashInCents", upfront + installmentsCents);

    active = actual.activeCustomers ?? active * keep + contracts;
    const customerSuccess = customerSuccessHeadcount(Math.round(active), a.partnerOwnedCustomers, a.customersPerCsAfterFirst40);
    payrollByMonth.push(payrollCost(input.headcount, input.salaryTable, month, customerSuccess));

    const adSpend = pick("adSpendCents", leads * a.costPerLeadCents);
    const payroll = pick("payrollCents", a.payrollPaidNextMonth ? (i === 0 ? a.priorMonthPayrollCents : payrollByMonth[i - 1]!) : payrollByMonth[i]!);
    let commissions = (a.commissionsAlreadyDueCents[i] ?? 0) + (schedule[i] !== undefined ? a.priorMonthSoldAcvCents * commission * schedule[i]! : 0);
    for (let k = 0; k < i; k += 1) {
      const slot = i - k - 1;
      if (schedule[slot] !== undefined) commissions += sold[k]! * commission * schedule[slot]!;
    }
    const lines = {
      adSpendCents: Math.round(adSpend),
      payrollCents: Math.round(payroll),
      commissionsCents: Math.round(pick("commissionsCents", commissions)),
      officeCents: Math.round(pick("officeCents", a.officeMonthlyCents)),
      infraCents: Math.round(pick("infraCents", a.infraMonthlyCents)),
      aiCents: Math.round(pick("aiCents", active * a.aiCostPerCustomerCents)),
      taxCents: Math.round(pick("taxCents", cashIn * a.taxOnCashInBps / 10_000)),
    };
    const totalCostCents = actual.totalCostCents ?? Object.values(lines).reduce((total, value) => total + value, 0);
    const cashInCents = Math.round(cashIn);
    const profitCents = actual.profitCents ?? cashInCents - totalCostCents;
    const proLaboreCents = actual.proLaboreCents ?? (profitCents >= a.proLaboreProfitThresholdCents ? a.proLaboreCents : 0);
    cash = actual.cashEndCents ?? cash + profitCents - proLaboreCents;
    let mrr = a.openingMrrBaseCents + a.priorMonthSoldAcvCents / 12;
    for (let k = 0; k <= i; k += 1) mrr += sold[k]! / 12 * keep ** (i - k);

    rows.push(Object.freeze({
      month, businessDays, closers, sdrs, customerSuccess: actual.customerSuccess ?? customerSuccess,
      leads: Math.round(leads), meetingsScheduled: Math.round(scheduled), meetingsHeld: Math.round(held), newContracts: Math.round(contracts),
      soldAcvCents: Math.round(soldAcv), upfrontCents: Math.round(upfront), installmentsCents: Math.round(installmentsCents), cashInCents,
      ...lines, totalCostCents, profitCents, proLaboreCents, cashEndCents: Math.round(cash),
      activeCustomers: Math.round(active), mrrCents: Math.round(pick("mrrCents", mrr)),
    }));
  });
  return rows;
}
