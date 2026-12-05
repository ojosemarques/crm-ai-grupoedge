import { describe, expect, it } from "vitest";

import { mapaHolidays, mapaMonths } from "./mapa-s1-2027";
import { attainment, businessDaysInMonth, elapsedBusinessDays, metric, monthPhase, paceRatio, ratio, semesterVerdict, sumMetrics, toneFor, verdictFor } from "./growth-plan-status";

describe("growth plan status rules", () => {
  it("counts the planned business days with national holidays", () => {
    for (const row of mapaMonths) expect(businessDaysInMonth(row.month, mapaHolidays[row.month] ?? [])).toBe(row.businessDays);
  });

  it("measures the pace of the current month by business days", () => {
    expect(elapsedBusinessDays("2027-01", mapaHolidays["2027-01"]!, "2027-01-01")).toBe(0);
    expect(elapsedBusinessDays("2027-01", mapaHolidays["2027-01"]!, "2027-01-08")).toBe(5);
    expect(elapsedBusinessDays("2027-01", mapaHolidays["2027-01"]!, "2027-02-10")).toBe(20);
    expect(elapsedBusinessDays("2027-01", mapaHolidays["2027-01"]!, "2026-12-31")).toBe(0);
    expect(monthPhase("2027-01", "2027-01-15")).toBe("CURRENT");
    expect(monthPhase("2027-01", "2027-02-01")).toBe("CLOSED");
    expect(monthPhase("2027-02", "2027-01-31")).toBe("FUTURE");
    expect(paceRatio("CURRENT", 5, 20)).toBe(0.25);
    expect(paceRatio("CLOSED", 5, 20)).toBe(1);
  });

  it("colors volume lines against the prorated target", () => {
    expect(attainment(metric.of(25), 100, "VOLUME", 0.25).tone).toBe("GREEN");
    expect(attainment(metric.of(20), 100, "VOLUME", 0.25).tone).toBe("YELLOW");
    expect(attainment(metric.of(19), 100, "VOLUME", 0.25).tone).toBe("RED");
    expect(attainment(metric.of(100), 100, "VOLUME", 1).attainmentBps).toBe(10_000);
  });

  it("inverts the colors for cost lines", () => {
    expect(toneFor(10_000, "COST")).toBe("GREEN");
    expect(toneFor(12_000, "COST")).toBe("YELLOW");
    expect(toneFor(12_001, "COST")).toBe("RED");
    expect(attainment(metric.of(3500), 3077, "COST", 0.5, false).tone).toBe("YELLOW");
  });

  it("never turns missing data into zero", () => {
    expect(attainment(metric.unavailable("sem fonte"), 100, "VOLUME", 1)).toMatchObject({ state: "NOT_AVAILABLE", tone: "NEUTRAL", attainmentBps: null });
    expect(metric.of(0).state).toBe("ZERO");
    expect(ratio(metric.of(10), metric.of(0)).state).toBe("NO_DENOMINATOR");
    expect(ratio(metric.of(10), metric.unavailable("x")).state).toBe("NOT_AVAILABLE");
    expect(ratio(metric.of(10), metric.of(40)).value).toBe(0.25);
    expect(sumMetrics([metric.of(1), metric.unavailable("x")]).state).toBe("PARTIAL");
    expect(sumMetrics([metric.unavailable("x")]).state).toBe("NOT_AVAILABLE");
    expect(attainment(metric.of(5), 0, "VOLUME", 1).state).toBe("NO_DENOMINATOR");
    expect(attainment(metric.of(5), 10, "VOLUME", 0).state).toBe("NOT_APPLICABLE");
  });

  it("decides the semester verdict by the worst decider", () => {
    expect(verdictFor(100, 100)).toBe("ON_PLAN");
    expect(verdictFor(90, 100)).toBe("ATTENTION");
    expect(verdictFor(89, 100)).toBe("OFF_PLAN");
    expect(semesterVerdict(["ON_PLAN", "ATTENTION", "ON_PLAN"])).toBe("ATTENTION");
    expect(semesterVerdict(["ON_PLAN", "OFF_PLAN"])).toBe("OFF_PLAN");
    expect(semesterVerdict(["UNAVAILABLE"])).toBe("UNAVAILABLE");
  });
});
