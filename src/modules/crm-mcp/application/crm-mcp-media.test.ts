import { describe, expect, it } from "vitest";

import { assertMediaPeriod, shapeAcquisitionScreen, withUnitEconomics } from "./crm-mcp-media";

const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ key: `row-${index}`, spendCents: count - index }));
const screen = () => ({
  totals: { spendCents: 100 },
  campaigns: rows(669),
  channels: rows(3),
  runs: rows(10),
  mediaBreakdown: { channel: rows(2), campaign: rows(130), creative: rows(250) },
  advertisingFunnel: { byDimension: { source: rows(5), campaign: rows(40), creative: rows(45), utmCampaign: rows(3), utmContent: rows(3) } },
  pageAnalytics: { truncated: false, rows: [] },
  missingInformation: [],
});

describe("MCP de mídia", () => {
  it("resume a aquisição com as N maiores linhas e explica o pageAnalytics vazio", () => {
    const shaped = shapeAcquisitionScreen(screen(), { modo: "resumo", limit: 10 }) as ReturnType<typeof screen> & { paging: { nextCursor: string | null; totalRows: Record<string, number> } };
    expect(shaped.mediaBreakdown.creative).toHaveLength(10);
    expect(shaped.campaigns).toHaveLength(10);
    expect(shaped).not.toHaveProperty("channels");
    expect(shaped.paging.totalRows["mediaBreakdown.creative"]).toBe(250);
    expect(shaped.paging.nextCursor).toBeNull();
    expect(shaped.missingInformation.join(" ")).toContain("pageAnalytics vazio");
    expect(JSON.stringify(shaped).length).toBeLessThan(50_000);
  });

  it("pagina o modo completo sem perder linhas", () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const shaped = shapeAcquisitionScreen(screen(), { modo: "completo", limit: 100, ...(cursor ? { cursor } : {}) }) as ReturnType<typeof screen> & { paging: { nextCursor: string | null } };
      seen.push(...shaped.mediaBreakdown.creative.map((row) => row.key));
      if (!shaped.paging.nextCursor) break;
      cursor = shaped.paging.nextCursor;
    }
    expect(seen).toEqual(rows(250).map((row) => row.key));
  });

  it("calcula custo por etapa e ROAS em centavos e pontos-base", () => {
    expect(withUnitEconomics({ spendCents: 100_000, impressions: 0, clicks: 0, reportedLeads: 0, landingPageViews: 0, leads: 40, meetingsScheduled: 10, meetingsCompleted: 5, noShows: 3, proposals: 2, sales: 1, contractedRevenueCents: 1_800_000, receivedNetCents: 150_000 })).toMatchObject({
      costPerLeadCents: 2_500, costPerCompletedMeetingCents: 20_000, costPerSaleCents: 100_000,
      leadToCompletedMeetingBps: 1_250, completedMeetingToSaleBps: 2_000, roasContractedBps: 180_000, roasReceivedBps: 15_000,
    });
    expect(withUnitEconomics({ spendCents: 0, impressions: 0, clicks: 0, reportedLeads: 0, landingPageViews: 0, leads: 0, meetingsScheduled: 0, meetingsCompleted: 0, noShows: 0, proposals: 0, sales: 0, contractedRevenueCents: 0, receivedNetCents: 0 })).toMatchObject({ costPerLeadCents: null, roasContractedBps: null });
  });

  it("recusa períodos acima de 93 dias", () => {
    expect(() => assertMediaPeriod(new Date("2026-01-01"), new Date("2026-06-01"))).toThrow("93 dias");
  });
});

describe("MCP Meta: desempenho e origem", () => {
  it("calcula CTR, CPC, CPM e custo por lead da Meta", async () => {
    const { withMediaRates } = await import("./crm-mcp-meta");
    expect(withMediaRates({ spendCents: 10_000, impressions: 5_000, reachSum: 4_000, clicks: 100, linkClicks: 50, landingPageViews: 40, reportedLeads: 20 })).toMatchObject({
      ctrBps: 200, linkCtrBps: 100, cpcCents: 100, cpmCents: 2_000, costPerReportedLeadCents: 500,
    });
    expect(withMediaRates({ spendCents: 0, impressions: 0, reachSum: 0, clicks: 0, linkClicks: 0, landingPageViews: 0, reportedLeads: 0 })).toMatchObject({ ctrBps: null, cpcCents: null, cpmCents: null, costPerReportedLeadCents: null });
  });

  it("aceita até 93 dias inclusivos", async () => {
    const { assertDayPeriod } = await import("./crm-mcp-meta");
    expect(() => assertDayPeriod("2026-10-01", "2026-12-31")).not.toThrow();
    expect(() => assertDayPeriod("2026-10-01", "2027-01-02")).toThrow("93 dias");
    expect(() => assertDayPeriod("2026-12-09", "2026-12-08")).toThrow();
  });
});
