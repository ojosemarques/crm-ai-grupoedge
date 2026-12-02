import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { createLeadAdAttributionService, readLeadgenFields, utmAttribution } from "./lead-ad-attribution-service";
import { loadLeadAdOrigins } from "./lead-ad-origin";

const utm = (values: Partial<Record<"utmSource" | "utmMedium" | "utmCampaign" | "utmContent" | "utmTerm", string>>) => ({ utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null, utmTerm: null, ...values });

describe("origem de anúncio do lead", () => {
  it("casa IDs Meta das UTMs e nunca usa nomes", () => {
    expect(utmAttribution(utm({ utmSource: "ig", utmCampaign: "120251846895610124", utmTerm: "120251846895600124", utmContent: "120251846895500124" })))
      .toEqual({ adKey: "120251846895500124", adSetKey: "120251846895600124", campaignKey: "120251846895610124", platform: "ig", status: "RESOLVED" });
    expect(utmAttribution(utm({ utmSource: "facebook", utmCampaign: "Black Friday", utmContent: "Clique em saiba mais" })))
      .toMatchObject({ adKey: null, campaignKey: null, platform: "fb", status: "NOT_AVAILABLE" });
  });

  it("lê os campos de anúncio do lead da Graph API", () => {
    expect(readLeadgenFields({ id: "1", ad_id: "120251846895500124", adset_id: "120251846895600124", campaign_id: "120251846895610124", form_id: "2676825646099448", platform: "IG", is_organic: false }))
      .toEqual({ adKey: "120251846895500124", adSetKey: "120251846895600124", campaignKey: "120251846895610124", formKey: "2676825646099448", platform: "ig", organic: false });
    expect(readLeadgenFields({ id: "1", is_organic: true })).toMatchObject({ adKey: null, organic: true });
  });

  it("tenta o próximo token quando a Meta devolve o lead sem anúncio e registra o diagnóstico", async () => {
    const update = vi.fn().mockResolvedValue({});
    const database = {
      leadAdAttribution: { findMany: vi.fn().mockResolvedValue([{ id: "row", workspaceId: "ws", leadgenId: "111111", attempts: 0, formKey: "2676825646099448" }]), update },
      integrationConnection: { findMany: vi.fn().mockResolvedValue([
        { providerKey: "META_LEAD_ADS", secrets: [{ alias: "lead-enrichment-token", referenceKey: "NATIVE_TOKEN" }, { alias: "webhook-hmac", referenceKey: "NATIVE_SECRET" }] },
        { providerKey: "META_ADS", secrets: [{ alias: "access-token", referenceKey: "META_ADS_ACCESS_TOKEN" }, { alias: "app-secret", referenceKey: "META_ADS_APP_SECRET" }] },
      ]) },
    } as unknown as PrismaClient;
    const tokens: string[] = [];
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const token = String((init?.headers as Record<string, string>).Authorization);
      tokens.push(token);
      const body = token.endsWith("native-token") ? { id: "111111", form_id: "2676825646099448" } : { id: "111111", ad_id: "120251846895500124", adset_id: "120251846895600124", campaign_id: "120251846895610124", platform: "fb" };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const secrets = { resolve: vi.fn(async (key: string) => ({ NATIVE_TOKEN: "native-token", NATIVE_SECRET: "native-secret", META_ADS_ACCESS_TOKEN: "ads-token", META_ADS_APP_SECRET: "ads-secret" } as Record<string, string>)[key] ?? null) };
    const service = createLeadAdAttributionService({ database, secrets, fetcher: fetcher as unknown as typeof fetch, now: () => new Date("2026-12-02T12:00:00Z") });
    await expect(service.resolvePending()).resolves.toEqual({ checked: 1, resolved: 1 });
    expect(tokens).toEqual(["Bearer native-token", "Bearer ads-token"]);
    expect(String(fetcher.mock.calls[0]![0])).not.toContain("native-token");
    expect(update).toHaveBeenCalledWith({ where: { id: "row" }, data: expect.objectContaining({ status: "RESOLVED", adKey: "120251846895500124", adSetKey: "120251846895600124", campaignKey: "120251846895610124", platform: "fb", attempts: 1, lastErrorCode: null }) });
  });

  it("encerra como indisponível quando nenhum token traz o anúncio", async () => {
    const update = vi.fn().mockResolvedValue({});
    const database = {
      leadAdAttribution: { findMany: vi.fn().mockResolvedValue([{ id: "row", workspaceId: "ws", leadgenId: "111111", attempts: 0, formKey: null }]), update },
      integrationConnection: { findMany: vi.fn().mockResolvedValue([{ providerKey: "META_LEAD_ADS", secrets: [{ alias: "lead-enrichment-token", referenceKey: "NATIVE_TOKEN" }] }]) },
    } as unknown as PrismaClient;
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ id: "111111" }), { status: 200 }));
    const service = createLeadAdAttributionService({ database, secrets: { resolve: async () => "token" }, fetcher: fetcher as unknown as typeof fetch, now: () => new Date("2026-12-02T12:00:00Z") });
    await service.resolvePending();
    expect(update).toHaveBeenCalledWith({ where: { id: "row" }, data: expect.objectContaining({ status: "NOT_AVAILABLE", lastErrorCode: "NATIVE_NO_AD_ID" }) });
  });

  it("liga o lead ao anúncio, conjunto e campanha sincronizados pelo ID Meta", async () => {
    const database = {
      leadAdAttribution: { findMany: vi.fn().mockResolvedValue([{ leadId: "lead", status: "RESOLVED", evidence: "META_LEADGEN", platform: "ig", formKey: "f", campaignKey: "c1", adSetKey: "s1", adKey: "a1" }]) },
      marketingAd: { findMany: vi.fn().mockResolvedValue([{ id: "ad-uuid", key: "a1", name: "Anúncio 1", adGroupId: "group-uuid" }]) },
      marketingAdGroup: { findMany: vi.fn().mockResolvedValue([{ id: "group-uuid", key: "s1", name: "Conjunto 1", campaignId: "campaign-uuid" }]) },
      marketingCampaign: { findMany: vi.fn().mockResolvedValue([{ id: "campaign-uuid", key: "c1", name: "Campanha 1", adAccountId: "account-uuid" }]) },
    } as unknown as PrismaClient;
    const origins = await loadLeadAdOrigins(database, "ws", ["lead"]);
    expect(origins.get("lead")).toMatchObject({ ad: { id: "ad-uuid", name: "Anúncio 1" }, adGroup: { id: "group-uuid" }, campaign: { id: "campaign-uuid", name: "Campanha 1" }, accountId: "account-uuid", platform: "ig" });
  });
});

describe("inferência pelo formulário instantâneo", () => {
  const row = { id: "row", workspaceId: "ws", formKey: "2676825646099448", occurredAt: new Date("2026-11-30T15:00:00Z"), lastErrorCode: "NATIVE_NO_AD_ID" };
  function database(ads: { id: string; key: string; adGroupId: string }[], groups: { id: string; key: string; campaignId: string }[], delivering: string[] = []) {
    const update = vi.fn().mockResolvedValue({});
    return {
      update,
      database: {
        leadAdAttribution: { findMany: vi.fn().mockResolvedValue([row]), update },
        marketingAd: { findMany: vi.fn().mockResolvedValue(ads) },
        marketingAdGroup: { findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => groups.filter((group) => where.id.in.includes(group.id))) },
        marketingCampaign: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({ key: `key-${where.id}` })) },
        marketingPerformanceFact: { findMany: vi.fn().mockResolvedValue(delivering.map((adId) => ({ adId }))) },
        workspace: { findUniqueOrThrow: vi.fn().mockResolvedValue({ timeZone: "America/Sao_Paulo" }) },
      } as unknown as PrismaClient,
    };
  }
  const service = (db: PrismaClient) => createLeadAdAttributionService({ database: db, secrets: { resolve: async () => null }, fetcher: vi.fn() as unknown as typeof fetch, now: () => new Date("2026-12-02T12:00:00Z") });

  it("liga ao anúncio exato quando só um anúncio usa o formulário", async () => {
    const { database: db, update } = database([{ id: "ad", key: "120000000000000003", adGroupId: "g" }], [{ id: "g", key: "120000000000000002", campaignId: "c" }]);
    await expect(service(db).inferFromForm()).resolves.toBe(1);
    expect(update).toHaveBeenCalledWith({ where: { id: "row" }, data: expect.objectContaining({ status: "RESOLVED", evidence: "META_FORM", adKey: "120000000000000003", adSetKey: "120000000000000002", campaignKey: "key-c" }) });
  });

  it("desempata pelos leads reportados pela Meta no dia do lead", async () => {
    const { database: db, update } = database([{ id: "a1", key: "1001", adGroupId: "g1" }, { id: "a2", key: "1002", adGroupId: "g2" }], [{ id: "g1", key: "2001", campaignId: "c" }, { id: "g2", key: "2002", campaignId: "c" }], ["a2"]);
    await service(db).inferFromForm();
    expect(update).toHaveBeenCalledWith({ where: { id: "row" }, data: expect.objectContaining({ adKey: "1002", adSetKey: "2002", campaignKey: "key-c" }) });
  });

  it("fica só na campanha comum quando vários anúncios entregaram leads", async () => {
    const { database: db, update } = database([{ id: "a1", key: "1001", adGroupId: "g1" }, { id: "a2", key: "1002", adGroupId: "g2" }], [{ id: "g1", key: "2001", campaignId: "c" }, { id: "g2", key: "2002", campaignId: "c" }]);
    await service(db).inferFromForm();
    expect(update).toHaveBeenCalledWith({ where: { id: "row" }, data: expect.objectContaining({ status: "RESOLVED", adKey: null, adSetKey: null, campaignKey: "key-c" }) });
  });

  it("não chuta quando o formulário aparece em campanhas diferentes", async () => {
    const { database: db, update } = database([{ id: "a1", key: "1001", adGroupId: "g1" }, { id: "a2", key: "1002", adGroupId: "g2" }], [{ id: "g1", key: "2001", campaignId: "c1" }, { id: "g2", key: "2002", campaignId: "c2" }]);
    await expect(service(db).inferFromForm()).resolves.toBe(0);
    expect(update).toHaveBeenCalledWith({ where: { id: "row" }, data: { lastErrorCode: "FORM_AMBIGUOUS_2|NATIVE_NO_AD_ID" } });
  });
});
