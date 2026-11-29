import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { EphemeralSecretResolver } from "@/modules/integrations/application/secret-resolver";

vi.mock("@/shared/core/database/client", () => ({ getDatabaseClient: () => ({}) }));
vi.mock("@/modules/users/permissions/authorization-service", () => ({ getAuthorizationService: () => ({}) }));

const { createMetaNativeService } = await import("./meta-native-service");

const workspaceId = "f99613d9-f4a1-449e-a19f-ed9ec3d46105";
const pageId = "931101203422256";
const now = new Date("2026-11-29T20:05:00.000Z");

function setup(knownIds: string[]) {
  const database = {
    integrationConnection: {
      findMany: vi.fn().mockResolvedValue([{
        id: "53d960c5-9974-4f71-8b74-d51829a9ad08",
        key: "meta-native-leads",
        workspaceId,
        workspace: { slug: "politizai" },
        configVersions: [{ config: { metaNative: {
          pageId, businessId: "1484709821933266", pipelineId: "8f4c2f8e-6b39-4d8a-9a32-0d0c1d1f7c11",
          initialStageId: "0b0d5b6e-2f5e-4f37-9a43-1f8a7a2f3d22", importFrom: "2026-10-28T03:00:00.000Z", forms: [],
        } } }],
        secrets: [
          { alias: "lead-enrichment-token", referenceKey: "META_ADS_NATIVE_ACCESS_TOKEN" },
          { alias: "webhook-hmac", referenceKey: "META_ADS_NATIVE_APP_SECRET" },
        ],
      }]),
    },
    webhookInbox: { findMany: vi.fn().mockResolvedValue(knownIds.map((providerEventId) => ({ providerEventId }))) },
  };
  const fetcher = vi.fn(async (input: URL | string) => {
    const url = new URL(String(input));
    const body = url.pathname.endsWith("/leadgen_forms")
      ? { data: [{ id: "1133517859459506", status: "ACTIVE", page_id: pageId }] }
      : { data: [
        { id: "2001", created_time: "2026-11-27T12:00:00+0000", form_id: "1133517859459506" },
        { id: "2002", created_time: "2026-11-28T12:00:00+0000", form_id: "1133517859459506" },
      ] };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  const receive = vi.fn().mockResolvedValue({ status: "PROCESSED" });
  const service = createMetaNativeService({
    database: database as unknown as PrismaClient,
    secrets: new EphemeralSecretResolver({
      META_ADS_NATIVE_WORKSPACE_ID: workspaceId,
      META_ADS_NATIVE_PAGE_ID: pageId,
      META_ADS_NATIVE_BUSINESS_ID: "1484709821933266",
      META_ADS_NATIVE_ACCESS_TOKEN: "token",
      META_ADS_NATIVE_APP_SECRET: "secret",
    }),
    fetcher: fetcher as unknown as typeof fetch,
    now: () => now,
    webhooks: { receive },
  });
  return { service, receive, fetcher };
}

describe("meta native lead polling", () => {
  it("imports only leads missing from the webhook inbox through the signed intake path", async () => {
    const { service, receive } = setup(["2001"]);

    await expect(service.pollRecentLeads()).resolves.toEqual({ status: "POLL_IMPORTED" });

    expect(receive).toHaveBeenCalledTimes(1);
    const call = receive.mock.calls[0]![0];
    expect(call).toMatchObject({ workspaceSlug: "politizai", connectionKey: "meta-native-leads" });
    expect(JSON.parse(call.rawBody).entry[0].changes[0].value).toMatchObject({ leadgen_id: "2002", form_id: "1133517859459506", page_id: pageId });
    expect(call.headers.signature).toMatch(/^sha256=[0-9a-f]{64}$/);
  });

  it("stays idle when every recent lead was already received", async () => {
    const { service, receive } = setup(["2001", "2002"]);

    await expect(service.pollRecentLeads()).resolves.toEqual({ status: "IDLE" });
    expect(receive).not.toHaveBeenCalled();
  });
});
