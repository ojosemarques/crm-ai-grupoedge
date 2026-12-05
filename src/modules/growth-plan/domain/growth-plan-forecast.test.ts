import { describe, expect, it } from "vitest";

import { parseAssumptions } from "./growth-plan-contracts";
import { buildForecast } from "./growth-plan-forecast";
import { metric } from "./growth-plan-status";
import { mapaAssumptions, mapaHeadcount, mapaMonths, mapaSalaryTable } from "./mapa-s1-2027";

const base = { plan: mapaMonths, assumptions: parseAssumptions(mapaAssumptions), headcount: mapaHeadcount, salaryTable: mapaSalaryTable };

describe("semester forecast", () => {
  it("equals the plan before the semester starts with plan rates", () => {
    const forecast = buildForecast({ ...base, today: "2026-12-05", elapsedBusinessDays: {}, actuals: {}, realRates: {} });
    const contracts = forecast.lines.find((line) => line.key === "newContracts")!;
    expect(contracts.semester.plan).toBe(374);
    expect(contracts.semester.projected).toBe(374);
    expect(forecast.verdict).toBe("ON_PLAN");
    expect(forecast.levers.every((lever) => lever.real === null)).toBe(true);
  });

  it("uses closed actuals, prorates the current month and projects with real rates", () => {
    const forecast = buildForecast({
      ...base, today: "2027-02-12", elapsedBusinessDays: { "2027-02": 7 },
      actuals: {
        "2027-01": { newContracts: metric.of(20), soldAcvCents: metric.of(20 * 1_477_440), cashEndCents: metric.of(22_000_000), leads: metric.of(1500) },
        "2027-02": { newContracts: metric.of(7) },
      },
      realRates: { heldToContractBps: 900, costPerLeadCents: 3500 },
    });
    expect(forecast.projection[0]!.newContracts).toBe(20);
    expect(forecast.projection[0]!.cashEndCents).toBe(22_000_000);
    expect(forecast.projection[1]!.newContracts).toBe(18);
    expect(forecast.projection[2]!.newContracts).toBeLessThan(mapaMonths[2]!.newContracts);
    expect(forecast.verdict).toBe("OFF_PLAN");
    const closing = forecast.levers.find((lever) => lever.key === "heldToContractBps")!;
    expect(closing.real).toBe(900);
    expect(closing.contractsEffect).toBeGreaterThan(0);
    const cpl = forecast.levers.find((lever) => lever.key === "costPerLeadCents")!;
    expect(cpl.cacEffectCents).toBeLessThan(0);
    expect(cpl.contractsEffect).toBe(0);
  });

  it("projects future months with the realized sales team plus planned hires", () => {
    const forecast = buildForecast({ ...base, today: "2027-02-01", elapsedBusinessDays: {}, actuals: {}, realRates: {}, realClosers: { month: "2027-01", count: 2 } });
    expect(forecast.projection[1]!.closers).toBe(2);
    expect(forecast.projection[2]!.closers).toBe(4);
  });
});

describe("forecast before the plan starts", () => {
  it("replaces the planned ready closers with the current team and keeps planned hires", () => {
    const forecast = buildForecast({ ...base, today: "2026-12-05", elapsedBusinessDays: {}, actuals: {}, realRates: {}, realClosers: { month: "2026-12", count: 3 } });
    expect(forecast.projection[0]!.closers).toBe(5);
    expect(forecast.projection[2]!.closers).toBe(7);
  });
});
