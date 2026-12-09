import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { createLeadIntakeService } from "@/modules/leads/application/lead-intake-service";
import { createNegotiationWorkspaceService } from "@/modules/pipelines/application/negotiation-workspace-service";
import {
  createPreSalesPipelineService,
  syncActiveProspectingCommercialStageInTransaction,
} from "@/modules/pipelines/application/pre-sales-pipeline-service";
import { seedDemoDatabase } from "@/modules/settings/application/demo-seed-service";
import { ensureActiveProspectingPipeline, ensureAdvertisingPipeline } from "@/modules/settings/application/production-foundation-service";
import { createAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { createPostgresAdapter } from "@/shared/core/database/postgres-adapter";
import { ApplicationError } from "@/shared/core/errors/application-error";

if (!/^politizai_test_/.test(process.env.PRISMA_TEST_SCHEMA ?? "")) throw new Error("Ephemeral schema required");
const db = new PrismaClient({ adapter: createPostgresAdapter(process.env.DATABASE_URL!, { max: 8 }) });
const authorization = createAuthorizationService({ database: db });
// 09/12/2026 12:00 em São Paulo.
let clock = new Date("2026-12-09T15:00:00Z");
let context: AuthenticatedContext;
let closerId: string;
let advertisingPipelineId: string;
let prospectingPipelineId: string;
let sequence = 81000000;
const advertisingStages = new Map<string, string>();
const prospectingStages = new Map<string, string>();

const pipelineService = () => createPreSalesPipelineService({ database: db, authorization, now: () => clock });
const negotiationService = () => createNegotiationWorkspaceService({ database: db, authorization, now: () => clock });

function tick(ms = 1000) {
  clock = new Date(clock.getTime() + ms);
}

async function newLead(pipelineId: string) {
  const result = await createLeadIntakeService({ database: db, authorization, now: () => clock }).intake({
    channel: "MANUAL",
    idempotencyKey: randomUUID(),
    fullName: `Negociação ${++sequence}`,
    phone: `+55119${sequence}`,
    sourceKey: "manual",
    pipelineId,
    priorityBandCode: "P3",
    rawPayload: { test: "negotiation-stage" },
  }, context);
  if (result.outcome === "REJECTED") throw new Error(result.code);
  await db.lead.update({ where: { id: result.leadId }, data: { ownerMemberId: closerId, queueId: null } });
  return result.leadId;
}

async function move(leadId: string, stageId: string, extra: Record<string, unknown> = {}) {
  tick();
  const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
  return pipelineService().transition(context, {
    leadId,
    targetStageId: stageId,
    expectedUpdatedAt: lead.updatedAt.toISOString(),
    origin: "PIPELINE_BOARD",
    reason: "Teste de negociação",
    ...extra,
  });
}

async function expectError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(() => null, (cause: unknown) => cause);
  expect(error).toBeInstanceOf(ApplicationError);
  expect((error as ApplicationError).code).toBe(code);
}

beforeAll(async () => {
  const { workspaceId } = await seedDemoDatabase(db, { DATABASE_URL: process.env.DATABASE_URL!, NODE_ENV: "test" });
  const member = await db.workspaceMember.findFirstOrThrow({ where: { workspaceId, role: { key: "administrator" } }, include: { user: true, role: true } });
  const actor = await db.actor.findFirstOrThrow({ where: { workspaceId, userId: member.userId } });
  context = { workspaceId, workspaceSlug: "politizai", userId: member.userId, memberId: member.id, actorId: actor.id, sessionId: randomUUID(), roleId: member.roleId, roleKey: member.role.key, roleName: member.role.name, displayName: member.user.displayName };
  closerId = (await db.workspaceMember.findFirstOrThrow({ where: { workspaceId, role: { key: "closer" } } })).id;
  await db.workspace.update({ where: { id: workspaceId }, data: { timeZone: "America/Sao_Paulo" } });
  await ensureAdvertisingPipeline(db, workspaceId, actor.id);
  await ensureActiveProspectingPipeline(db, workspaceId, actor.id);
  const advertising = await db.pipeline.findFirstOrThrow({ where: { workspaceId, name: "Anúncios" }, include: { stages: { where: { deletedAt: null } } } });
  const prospecting = await db.pipeline.findFirstOrThrow({ where: { workspaceId, name: "Prospecção Ativa" }, include: { stages: { where: { deletedAt: null } } } });
  advertisingPipelineId = advertising.id;
  prospectingPipelineId = prospecting.id;
  for (const stage of advertising.stages) if (stage.leadStageCode) advertisingStages.set(stage.leadStageCode, stage.id);
  for (const stage of prospecting.stages) if (stage.leadStageCode) prospectingStages.set(stage.leadStageCode, stage.id);
});
afterAll(() => db.$disconnect());

describe("etapa Em negociação", () => {
  it("existe entre Proposta e Cliente nos dois pipelines operacionais", async () => {
    for (const pipelineId of [advertisingPipelineId, prospectingPipelineId]) {
      const stages = await db.pipelineStage.findMany({ where: { pipelineId, deletedAt: null }, orderBy: { position: "asc" }, select: { name: true, leadStageCode: true, position: true, type: true } });
      const codes = stages.map((stage) => stage.leadStageCode);
      expect(codes.indexOf("NEGOTIATION")).toBe(codes.indexOf("PROPOSAL") + 1);
      expect(codes.indexOf("CLIENT")).toBe(codes.indexOf("NEGOTIATION") + 1);
      expect(stages.find((stage) => stage.leadStageCode === "NEGOTIATION")).toMatchObject({ name: "Em negociação", type: "OPEN", position: 8 });
      expect(new Set(stages.map((stage) => stage.position)).size).toBe(stages.length);
    }
    const state = await pipelineService().getLeadState(context, { leadId: await newLead(advertisingPipelineId) });
    const negotiation = state.transitions.find((option) => option.code === "NEGOTIATION");
    expect(negotiation).toMatchObject({ allowed: true, requiresDealDetails: true });
    expect(state.transitions.find((option) => option.code === "PROPOSAL")).toMatchObject({ allowed: true, requiresDealDetails: true });
    expect(state.transitions.find((option) => option.code === "MEETING_COMPLETED")?.requiresDealDetails).toBe(false);
  });

  it("bloqueia arrastar para Proposta ou Em negociação sem data de retorno, valor e resumo", async () => {
    const leadId = await newLead(advertisingPipelineId);
    await expectError(move(leadId, advertisingStages.get("NEGOTIATION")!), "DEAL_DETAILS_REQUIRED");
    await expectError(move(leadId, advertisingStages.get("PROPOSAL")!), "DEAL_DETAILS_REQUIRED");
    await expectError(move(leadId, advertisingStages.get("NEGOTIATION")!, { deal: { returnAt: "2026-12-10T10:00", valueCents: 0, summary: "Sem valor" } }), "INVALID_INPUT");
    await expectError(move(leadId, advertisingStages.get("NEGOTIATION")!, { deal: { returnAt: "2026-12-01T10:00", valueCents: 100_00, summary: "Retorno no passado" } }), "INVALID_INPUT");
    await expectError(move(leadId, advertisingStages.get("MEETING_COMPLETED")!, { deal: { returnAt: "2026-12-10T10:00", valueCents: 100_00, summary: "Etapa errada" } }), "INVALID_INPUT");
    const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId }, include: { currentStage: true } });
    expect(lead.currentStage.leadStageCode).toBe("NEW");
    expect(lead.dealValueCents).toBeNull();
  });

  it("ao entrar em negociação grava valor, previsão, resumo e agenda o retorno como próxima ação", async () => {
    const leadId = await newLead(advertisingPipelineId);
    const result = await move(leadId, advertisingStages.get("NEGOTIATION")!, {
      deal: { returnAt: "2026-12-10T10:00", valueCents: 6_500_00, expectedCloseDate: "2026-12-20", summary: "Cliente pediu desconto à vista; aguardando aprovação do sócio." },
    });
    expect(result.toStageCode).toBe("NEGOTIATION");
    expect(result.status).toBe("QUALIFIED");
    expect(result.deal).toMatchObject({ valueCents: "650000", returnAt: "2026-12-10T13:00:00.000Z" });
    const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead.dealValueCents).toBe(BigInt(650000));
    expect(lead.dealSummary).toContain("desconto à vista");
    expect(lead.dealExpectedCloseAt?.toISOString()).toBe("2026-12-20T15:00:00.000Z");
    const returnTask = await db.task.findFirstOrThrow({ where: { leadId, sourceKey: { startsWith: `lead-deal-return:${leadId}:` } } });
    expect(returnTask).toMatchObject({ status: "OPEN", kind: "FOLLOW_UP", title: "Retorno da negociação", assigneeMemberId: closerId });
    expect(returnTask.dueAt.toISOString()).toBe("2026-12-10T13:00:00.000Z");
    // A primeira tarefa aberta (ligação imediata da entrada) ainda é a próxima ação; o retorno também fica agendado.
    expect(lead.nextActionAt).not.toBeNull();
    expect(lead.updatedAt.toISOString()).toBe(result.updatedAt);
    expect(await db.auditLog.count({ where: { entityId: leadId, action: "lead.deal.updated" } })).toBe(1);
    expect(await db.commercialMetricFact.count({ where: { leadId, eventType: "TASK_CREATED", taskId: returnTask.id } })).toBe(1);

    const state = await pipelineService().getLeadState(context, { leadId });
    expect(state.deal).toMatchObject({ valueCents: "650000", returnAt: "2026-12-10T13:00:00.000Z", summary: lead.dealSummary });
    expect(state.currentStageCode).toBe("NEGOTIATION");
  });

  it("atualizar a negociação substitui o retorno anterior e mantém o histórico", async () => {
    const leadId = await newLead(advertisingPipelineId);
    await db.task.updateMany({ where: { leadId }, data: { status: "COMPLETED", completedAt: clock } });
    await move(leadId, advertisingStages.get("PROPOSAL")!, { deal: { returnAt: "2026-12-11T09:30", valueCents: 3_000_00, summary: "Proposta enviada por WhatsApp" } });
    tick();
    const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    const updated = await pipelineService().updateDeal(context, { leadId, expectedUpdatedAt: lead.updatedAt.toISOString(), deal: { returnAt: "2026-12-15T14:00", valueCents: 3_500_00, summary: "Pediu mais um módulo", expectedCloseDate: "2027-01-05" } });
    expect(updated).toMatchObject({ valueCents: "350000", returnAt: "2026-12-15T17:00:00.000Z" });
    const tasks = await db.task.findMany({ where: { leadId, sourceKey: { startsWith: `lead-deal-return:${leadId}:` } }, orderBy: { createdAt: "asc" } });
    expect(tasks.map((task) => task.status)).toEqual(["CANCELLED", "OPEN"]);
    const after = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(after.nextActionAt?.toISOString()).toBe("2026-12-15T17:00:00.000Z");
    expect(after.nextActionDescription).toBe("Retorno da proposta");
    expect(after.dealValueCents).toBe(BigInt(350000));
    await expectError(pipelineService().updateDeal(context, { leadId, expectedUpdatedAt: lead.updatedAt.toISOString(), deal: { returnAt: "2026-12-15T14:00", valueCents: 1, summary: "Conflito" } }), "LEAD_VERSION_CONFLICT");
  });

  it("só atualiza negociação de leads em Proposta ou Em negociação", async () => {
    const leadId = await newLead(advertisingPipelineId);
    await expectError(pipelineService().updateDeal(context, { leadId, deal: { returnAt: "2026-12-15T14:00", valueCents: 100, summary: "Fora da etapa" } }), "DEAL_STAGE_REQUIRED");
  });

  it("Prospecção Ativa: nova proposta registrada não tira o lead de Em negociação", async () => {
    const leadId = await newLead(prospectingPipelineId);
    await move(leadId, prospectingStages.get("NEGOTIATION")!, { deal: { returnAt: "2026-12-12T11:00", valueCents: 9_000_00, summary: "Negociando contrato anual" } });
    const synced = await db.$transaction((transaction) => syncActiveProspectingCommercialStageInTransaction(transaction, context, { leadId, targetCode: "PROPOSAL", reason: "Proposta registrada", commercialEvent: "PROPOSAL_REGISTERED" }, clock));
    expect(synced.synced).toBe(false);
    expect((await db.lead.findUniqueOrThrow({ where: { id: leadId }, include: { currentStage: true } })).currentStage.leadStageCode).toBe("NEGOTIATION");
    // Proposta manual segue exigindo o registro da proposta no negócio vinculado.
    const other = await newLead(prospectingPipelineId);
    await expectError(move(other, prospectingStages.get("PROPOSAL")!, { deal: { returnAt: "2026-12-12T11:00", valueCents: 100, summary: "Sem proposta" } }), "PROPOSAL_FORM_REQUIRED");
  });

  it("visão Em negociação soma em aberto, ordena por retorno e conta fechados do mês", async () => {
    const pipelineId = advertisingPipelineId;
    const before = await negotiationService().getScreen(context, { pipelineId });
    const late = await newLead(pipelineId);
    await move(late, advertisingStages.get("NEGOTIATION")!, { deal: { returnAt: "2026-12-09T13:00", valueCents: 2_000_00, summary: "Atrasado", expectedCloseDate: "2026-12-30" } });
    const won = await newLead(pipelineId);
    await move(won, advertisingStages.get("NEGOTIATION")!, { deal: { returnAt: "2026-12-20T13:00", valueCents: 4_000_00, summary: "Vai fechar" } });
    tick();
    // Fechamento via fluxo integrado de venda.
    await db.$transaction(async (transaction) => {
      const { transitionLeadStageInTransaction } = await import("@/modules/pipelines/application/pre-sales-pipeline-service");
      await transitionLeadStageInTransaction(transaction, context, { leadId: won, targetStageId: advertisingStages.get("CLIENT")!, reason: "Venda", origin: "OPPORTUNITY_CARD", managerCorrection: false, confirmed: true, commercialEvent: "SALE_WON" }, clock);
    });
    const lost = await newLead(pipelineId);
    await move(lost, advertisingStages.get("PROPOSAL")!, { deal: { returnAt: "2026-12-21T13:00", valueCents: 1_000_00, summary: "Pode perder" } });
    await move(lost, advertisingStages.get("DISQUALIFIED")!);

    tick(4 * 3_600_000); // 16h em São Paulo: o retorno das 13h já passou.
    const screen = await negotiationService().getScreen(context, { pipelineId, month: "2026-12" });
    expect(screen.dealStagesConfigured).toBe(true);
    expect(screen.canWrite).toBe(true);
    expect(screen.summary.queue.some((item) => item.leadId === won || item.leadId === lost)).toBe(false);
    const lateItem = screen.summary.queue.find((item) => item.leadId === late);
    expect(lateItem).toMatchObject({ returnStatus: "OVERDUE", valueCents: "200000", stageName: "Em negociação", returnIsDealTask: true });
    expect(BigInt(screen.summary.negotiation.valueCents) - BigInt(before.summary.negotiation.valueCents)).toBeGreaterThanOrEqual(BigInt(200000));
    expect(screen.summary.won.count - before.summary.won.count).toBe(1);
    expect(screen.summary.wonDeals.find((deal) => deal.leadId === won)?.valueCents).toBe("400000");
    expect(screen.summary.lost.count - before.summary.lost.count).toBe(1);
    expect(screen.summary.forecastByMonth.find((row) => row.month === "2026-12")?.count).toBeGreaterThanOrEqual(1);
    const returns = screen.summary.queue.filter((item) => item.returnAt).map((item) => item.returnAt!);
    expect([...returns].sort()).toEqual(returns);
    // Responsável filtrado.
    const filtered = await negotiationService().getScreen(context, { pipelineId, owner: closerId });
    expect(filtered.summary.queue.every((item) => item.ownerName === lateItem!.ownerName)).toBe(true);
  });
});
