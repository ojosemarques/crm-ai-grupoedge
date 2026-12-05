import { describe, expect, it } from "vitest";

import { growthPlanMetricKeys, parseAssumptions } from "./growth-plan-contracts";
import { customerSuccessHeadcount, derivedCacCents, monthlyChurnRate, runGrowthPlanEngine } from "./growth-plan-engine";
import { mapaAssumptions, mapaHeadcount, mapaMonths, mapaSalaryTable } from "./mapa-s1-2027";

const assumptions = parseAssumptions(mapaAssumptions);
const run = (extra: Partial<Parameters<typeof runGrowthPlanEngine>[0]> = {}) => runGrowthPlanEngine({
  months: mapaMonths.map(({ month, businessDays }) => ({ month, businessDays })), assumptions, headcount: mapaHeadcount, salaryTable: mapaSalaryTable, ...extra,
});

describe("growth plan engine", () => {
  it("reproduces the MAPA S1 2027 fixture within R$ 1 per line per month", () => {
    const rows = run();
    expect(rows).toHaveLength(6);
    for (const [index, expected] of mapaMonths.entries()) {
      for (const key of growthPlanMetricKeys) {
        const diff = Math.abs(rows[index]![key] - expected[key]);
        expect(diff, `${expected.month} ${key}: ${rows[index]![key]} vs ${expected[key]}`).toBeLessThanOrEqual(100);
      }
    }
  });

  it("matches the semester totals of section 7.1", () => {
    const rows = run();
    const sum = (key: (typeof growthPlanMetricKeys)[number]) => rows.reduce((total, row) => total + row[key], 0);
    expect(sum("newContracts")).toBe(374);
    expect(Math.round(sum("soldAcvCents") / 100)).toBeCloseTo(5_529_718, -1);
    expect(Math.abs(sum("cashInCents") - 244_468_200)).toBeLessThan(600);
    expect(Math.abs(sum("adSpendCents") - 46_815_100)).toBeLessThan(600);
    expect(Math.abs(sum("profitCents") - 136_811_000)).toBeLessThan(600);
    expect(sum("proLaboreCents")).toBe(9_000_000);
  });

  it("derives CAC, churn and customer success headcount", () => {
    expect(Math.round(derivedCacCents(assumptions))).toBe(125081);
    expect(monthlyChurnRate(800)).toBeCloseTo(0.006924, 5);
    expect(customerSuccessHeadcount(40, 40, 60)).toBe(0);
    expect(customerSuccessHeadcount(41, 40, 60)).toBe(1);
    expect(customerSuccessHeadcount(390, 40, 60)).toBe(6);
  });

  it("anchors observed months and carries them into the following months", () => {
    const rows = run({ actuals: { "2027-01": { newContracts: 10, soldAcvCents: 10 * 1_477_440, upfrontCents: 3 * 1_477_440, cashEndCents: 20_000_000 } } });
    expect(rows[0]!.newContracts).toBe(10);
    expect(rows[0]!.cashEndCents).toBe(20_000_000);
    expect(rows[1]!.installmentsCents).toBeLessThan(mapaMonths[1]!.installmentsCents);
    expect(rows[1]!.cashEndCents).toBe(20_000_000 + rows[1]!.profitCents - rows[1]!.proLaboreCents);
  });

  it("skips pró-labore when profit is below the threshold", () => {
    const rows = run({ actuals: { "2027-01": { cashInCents: 1_000_000 } } });
    expect(rows[0]!.proLaboreCents).toBe(0);
  });
});
