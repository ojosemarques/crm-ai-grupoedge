import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { createLeadIntakeService } from "@/modules/leads/application/lead-intake-service";
import { loadAcquisitionFunnel } from "@/modules/marketing/application/acquisition-funnel-service";
import { createLeadAdAttributionService } from "@/modules/marketing/application/lead-ad-attribution-service";
import { ADVERTISING_PIPELINE_NAME } from "@/modules/pipelines/domain/prospecting-pipeline-profile";
import { seedDemoDatabase } from "@/modules/settings/application/demo-seed-service";
import { ensureAdvertisingPipeline } from "@/modules/settings/application/production-foundation-service";
import { createAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { createPostgresAdapter } from "@/shared/core/database/postgres-adapter";

if (!/^politizai_test_/.test(process.env.PRISMA_TEST_SCHEMA ?? "")) throw new Error("Ephemeral schema required.");

const database = new PrismaClient({ adapter: createPostgresAdapter(process.env.DATABASE_URL!, { max: 8 }) });
vi.mock("@/shared/core/database/client", () => ({ getDatabaseClient: () => database }));
const { readMediaFunnel } = await import("@/modules/crm-mcp/application/crm-mcp-media");

const now = new Date("2026-11-20T15:00:00.000Z");
let context: AuthenticatedContext;
let workspaceId: string;

beforeAll(async () => {
  workspaceId = (await seedDemoDatabase(database, { DATABASE_URL: process.env.DATABASE_URL!, NODE_ENV: "test" })).workspaceId;
  const member = await database.workspaceMember.findFirstOrThrow({ where: { workspaceId, user: { normalizedEmail: "admin@demo.politizai.local" } }, include: { user: true, role: true } });
  const actor = await database.actor.findFirstOrThrow({ where: { workspaceId, userId: member.userId, type: "HUMAN" } });
  context = { workspaceId, workspaceSlug: "politizai", sessionId: randomUUID(), userId: member.userId, memberId: member.id, actorId: actor.id, roleId: member.roleId, roleKey: member.role.key, roleName: member.role.name, displayName: member.user.displayName };
});

afterAll(async () => { await database.$disconnect(); });

describe("origem de anúncio do lead até a venda", () => {
  it("liga lead nativo e lead de site ao anúncio Meta e herda a origem até a venda", async () => {
    await ensureAdvertisingPipeline(database, workspaceId, context.actorId);
    const pipeline = await database.pipeline.findFirstOrThrow({ where: { workspaceId, name: ADVERTISING_PIPELINE_NAME, entityType: "LEAD", deletedAt: null } });
    const actorData = { createdByActorId: context.actorId, updatedByActorId: context.actorId };
    const channel = await database.marketingChannel.create({ data: { workspaceId, key: `meta-${randomUUID()}`, name: "Meta", ...actorData } });
    const account = await database.marketingAdAccount.create({ data: { workspaceId, channelId: channel.id, key: "act_555", name: "Conta 555", ...actorData } });
    const campaign = await database.marketingCampaign.create({ data: { workspaceId, channelId: channel.id, adAccountId: account.id, key: "120000000000000001", name: "Campanha Mandato", ...actorData } });
    const adGroup = await database.marketingAdGroup.create({ data: { workspaceId, campaignId: campaign.id, key: "120000000000000002", name: "Conjunto Vereadores", ...actorData } });
    const ad = await database.marketingAd.create({ data: { workspaceId, adGroupId: adGroup.id, key: "120000000000000003", name: "Vídeo depoimento", ...actorData } });
    const fact = (revision: number, spendCents: bigint) => database.marketingPerformanceFact.create({ data: {
      workspaceId, channelId: channel.id, adAccountId: account.id, campaignId: campaign.id, adGroupId: adGroup.id, adId: ad.id, granularity: "DAILY",
      grainKey: "META|555|ad|2026-11-20", revision, periodStart: new Date("2026-11-20T03:00:00Z"), periodEnd: new Date("2026-11-21T03:00:00Z"),
      timeZone: "America/Sao_Paulo", currency: "BRL", spendCents, impressions: 1000n, reach: 800n, clicks: 50n, linkClicks: 40n, landingPageViews: 30n,
      reportedLeads: 2n, reportedPurchases: 0n, reportedRevenueCents: 0n, sourceRowNumber: revision, sourceProvider: "META_ADS", sourceEvidence: {}, createdByActorId: context.actorId,
    } });
    await fact(1, 10_000n);
    await fact(2, 20_000n);

    const system = await database.actor.findFirstOrThrow({ where: { workspaceId, type: "SYSTEM", key: "system" } });
    const intake = createLeadIntakeService({ database, authorization: createAuthorizationService({ database }), now: () => now });
    const create = async (name: string, phone: string, rawPayload: Record<string, unknown>, formIdentifier?: string) => {
      const result = await intake.intake({ channel: formIdentifier ? "AD" : "MANUAL", idempotencyKey: randomUUID(), fullName: name, phone, sourceKey: "manual", pipelineId: pipeline.id, priorityBandCode: "P3", rawPayload, ...(formIdentifier ? { formIdentifier } : {}) }, { workspaceId, actorId: system.id, actorKey: system.key, actorType: "SYSTEM" });
      if (result.outcome === "REJECTED") throw new Error(result.code);
      return result.leadId;
    };
    const nativeLead = await create("Lead nativo", "+5511988880001", { provider: "META_LEAD_ADS", eventId: "777000000000001", formId: "888000000000001", pageId: "999000000000001", nativeResponse: { formName: "F", answers: [] }, adId: ad.key }, "meta-native:888000000000001");
    const siteLead = await create("Lead do site", "+5511988880002", { test: true });
    await database.marketingTouchpoint.create({ data: { workspaceId, leadId: siteLead, kind: "FORM_SUBMIT", evidenceClass: "DIRECT", occurredAt: now, utmSource: "ig", utmMedium: "paid", utmCampaign: campaign.key, utmTerm: adGroup.key, utmContent: ad.key, idempotencyKey: randomUUID(), correlationId: randomUUID(), createdByActorId: context.actorId } });
    // A later visit with another ad must not overwrite the first touch.
    await database.marketingTouchpoint.create({ data: { workspaceId, leadId: siteLead, kind: "FORM_SUBMIT", evidenceClass: "DIRECT", occurredAt: new Date(now.getTime() + 3_600_000), utmContent: "129999999999999999", idempotencyKey: randomUUID(), correlationId: randomUUID(), createdByActorId: context.actorId } });

    await database.lead.updateMany({ where: { workspaceId, id: { in: [nativeLead, siteLead] } }, data: { createdAt: now } });
    await database.leadFormSubmission.updateMany({ where: { workspaceId, leadId: { in: [nativeLead, siteLead] } }, data: { submittedAt: now } });
    const service = createLeadAdAttributionService({ database, secrets: { resolve: async () => null }, fetcher: vi.fn() as unknown as typeof fetch, now: () => now });
    expect(await service.discoverMetaLeads()).toBeGreaterThanOrEqual(1);
    expect(await service.discoverUtmLeads()).toBeGreaterThanOrEqual(1);
    await expect(database.leadAdAttribution.findUniqueOrThrow({ where: { workspaceId_leadId: { workspaceId, leadId: nativeLead } } })).resolves.toMatchObject({ status: "RESOLVED", evidence: "META_LEADGEN", adKey: ad.key, leadgenId: "777000000000001", formKey: "888000000000001" });
    await expect(database.leadAdAttribution.findUniqueOrThrow({ where: { workspaceId_leadId: { workspaceId, leadId: siteLead } } })).resolves.toMatchObject({ status: "RESOLVED", evidence: "UTM", adKey: ad.key, adSetKey: adGroup.key, campaignKey: campaign.key, platform: "ig" });

    const closer = await database.workspaceMember.findFirstOrThrow({ where: { workspaceId, teamMemberships: { some: { function: "CLOSER", deletedAt: null } } } });
    await database.meeting.create({ data: { workspaceId, leadId: nativeLead, ownerMemberId: closer.id, title: "Reunião", status: "COMPLETED", startsAt: now, endsAt: new Date(now.getTime() + 1_800_000), durationMinutes: 30, timeZone: "America/Sao_Paulo", completedAt: now, createdAt: now, ...actorData } });
    const salesPipeline = await database.pipeline.findFirstOrThrow({ where: { workspaceId, entityType: "OPPORTUNITY", isDefault: true, deletedAt: null }, include: { stages: { where: { deletedAt: null }, orderBy: { position: "asc" }, take: 1 } } });
    // Sale registered by hand later: it inherits the ad through its lead.
    const product = await database.product.findFirstOrThrow({ where: { workspaceId } });
    await database.opportunity.create({ data: { workspaceId, leadId: siteLead, pipelineId: salesPipeline.id, currentStageId: salesPipeline.stages[0]!.id, ownerMemberId: closer.id, productId: product.id, name: "Venda manual", amountCents: 1_800_000n, tcvCents: 1_800_000n, probabilityBps: 10_000, status: "WON", closedAt: now, ...actorData } });

    const start = new Date("2026-11-20T03:00:00Z");
    const end = new Date("2026-11-21T03:00:00Z");
    const byAd = await readMediaFunnel(context, { start, end, level: "ad", adId: ad.key, limit: 10, resumo: false });
    expect(byAd.rows).toEqual([expect.objectContaining({
      metaId: ad.key, name: "Vídeo depoimento", adsetId: adGroup.key, campaignId: campaign.key,
      spendCents: 20_000, leads: 2, meetingsScheduled: 1, meetingsCompleted: 1, sales: 1, contractedRevenueCents: 1_800_000,
      costPerLeadCents: 10_000, costPerCompletedMeetingCents: 20_000, costPerSaleCents: 20_000, roasContractedBps: 900_000,
    })]);
    expect(byAd.coverage).toMatchObject({ withAd: 2 });

    // Native lead returned by Meta without the ad: the instant form used by a single ad identifies it.
    const formAd = await database.marketingAd.create({ data: { workspaceId, adGroupId: adGroup.id, key: "120000000000000004", name: "Carrossel formulário", details: { format: "carousel", leadFormId: "888000000000002" }, detailsSyncedAt: now, ...actorData } });
    const formLead = await create("Lead nativo sem anúncio", "+5511988880003", { provider: "META_LEAD_ADS", eventId: "777000000000002", formId: "888000000000002", pageId: "999000000000001", nativeResponse: { formName: "F2", answers: [] } }, "meta-native:888000000000002");
    await database.leadFormSubmission.updateMany({ where: { workspaceId, leadId: formLead }, data: { submittedAt: now } });
    await service.discoverMetaLeads();
    await service.resolvePending();
    await expect(database.leadAdAttribution.findUniqueOrThrow({ where: { workspaceId_leadId: { workspaceId, leadId: formLead } } })).resolves.toMatchObject({ status: "NOT_AVAILABLE", lastErrorCode: "NO_CREDENTIAL" });
    await expect(service.inferFromForm()).resolves.toBe(1);
    await expect(database.leadAdAttribution.findUniqueOrThrow({ where: { workspaceId_leadId: { workspaceId, leadId: formLead } } })).resolves.toMatchObject({ status: "RESOLVED", evidence: "META_FORM", adKey: formAd.key, adSetKey: adGroup.key, campaignKey: campaign.key });

    const funnel = await loadAcquisitionFunnel(database, workspaceId, start, end, ADVERTISING_PIPELINE_NAME);
    expect(funnel.byDimension.creative).toEqual(expect.arrayContaining([expect.objectContaining({ key: ad.id, label: "Vídeo depoimento" })]));
  });
});
