import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { buildGrowthPlanSeedSql } from "@/modules/growth-plan/application/growth-plan-seed";
import { buildRoadmapSeedSql } from "@/modules/roadmap/application/roadmap-seed";
import { createRoadmapService } from "@/modules/roadmap/application/roadmap-service";
import { ROADMAP_2027 } from "@/modules/roadmap/domain/roadmap-2027";
import { seedDemoDatabase } from "@/modules/settings/application/demo-seed-service";
import { createAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { createPostgresAdapter } from "@/shared/core/database/postgres-adapter";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required for roadmap tests.");
if (!/^politizai_test_[a-z0-9_]+$/.test(process.env.PRISMA_TEST_SCHEMA ?? "")) throw new Error("Roadmap tests require an ephemeral politizai_test_* schema.");

const database = new PrismaClient({ adapter: createPostgresAdapter(connectionString, { max: 8 }) });
const authorization = createAuthorizationService({ database });
let clock = new Date("2026-12-09T15:00:00.000Z");
const service = createRoadmapService({ database, authorization, now: () => clock });
let workspaceId: string;
let admin: AuthenticatedContext; let manager: AuthenticatedContext; let viewer: AuthenticatedContext; let sdr: AuthenticatedContext; let closer: AuthenticatedContext;

async function context(email: string) {
  const member = await database.workspaceMember.findFirstOrThrow({ where: { workspaceId, user: { normalizedEmail: email } }, include: { role: true, user: true } });
  const actor = await database.actor.findFirstOrThrow({ where: { workspaceId, userId: member.userId, type: "HUMAN" } });
  return { sessionId: randomUUID(), workspaceId, workspaceSlug: "politizai", userId: member.userId, memberId: member.id, actorId: actor.id, roleId: member.roleId, roleKey: member.role.key, roleName: member.role.name, displayName: member.user.displayName } satisfies AuthenticatedContext;
}

async function screen(as: AuthenticatedContext = admin) {
  const data = await service.screen(as, {});
  if (data.empty) throw new Error("roadmap vazio");
  return data;
}
const byCode = <T extends { code: string }>(list: readonly T[], code: string) => list.find((item) => item.code === code)!;

beforeAll(async () => {
  workspaceId = (await seedDemoDatabase(database, { DATABASE_URL: connectionString, NODE_ENV: "test" })).workspaceId;
  [admin, manager, viewer, sdr, closer] = await Promise.all([context("admin@demo.politizai.local"), context("gestor@demo.politizai.local"), context("viewer@demo.politizai.local"), context("sdr1@demo.politizai.local"), context("closer1@demo.politizai.local")]);
  await database.$executeRawUnsafe(buildGrowthPlanSeedSql());
});
afterAll(async () => database.$disconnect());

describe("roadmap estratégico", () => {
  it("roda o seed roadmap-2027:v1 de forma idempotente, em rascunho e com o Anexo A completo", async () => {
    await database.$executeRawUnsafe(buildRoadmapSeedSql());
    await database.$executeRawUnsafe(buildRoadmapSeedSql());
    const roadmaps = await database.roadmap.findMany({ where: { workspaceId, key: ROADMAP_2027.key } });
    expect(roadmaps).toHaveLength(1);
    expect(roadmaps[0]).toMatchObject({ version: 1, status: "DRAFT", idempotencyKey: "roadmap-2027:v1" });
    expect(roadmaps[0]!.growthPlanId).not.toBeNull();
    const where = { workspaceId, roadmapId: roadmaps[0]!.id };
    expect(await database.roadmapObjective.count({ where })).toBe(6);
    expect(await database.roadmapKpi.count({ where })).toBe(16);
    expect(await database.roadmapInitiative.count({ where })).toBe(51);
    expect(await database.roadmapMilestone.count({ where })).toBe(6);
    expect(await database.roadmapDecision.count({ where })).toBe(8);
    expect(await database.roadmapRisk.count({ where })).toBe(7);
    expect(await database.roadmapTrigger.count({ where })).toBe(6);
    expect(await database.roadmapHorizon.count({ where })).toBe(3);
    expect(await database.roadmapKpi.count({ where: { ...where, featured: true } })).toBe(6);
    const k04 = await database.roadmapKpi.findFirstOrThrow({ where: { ...where, code: "K04" } });
    expect(k04.baselineValue).toBeNull();
    const blocked = await database.roadmapInitiative.findMany({ where: { ...where, code: { in: ["T41", "T42", "T43", "T44"] } } });
    expect(blocked.every((item) => item.status === "BLOQUEADO" && item.blocker)).toBe(true);
    expect(await database.roadmapEvent.count({ where })).toBe(1);
  });

  it("aplica as permissões: admin aprova, gestor edita, visualizador, closer e SDR só leem", async () => {
    expect((await screen(admin)).permissions).toEqual({ manage: true, approve: true });
    expect((await screen(manager)).permissions).toEqual({ manage: true, approve: false });
    for (const reader of [viewer, sdr, closer]) expect((await screen(reader)).permissions).toEqual({ manage: false, approve: false });
    const data = await screen();
    const t03 = byCode(data.initiatives, "T03");
    const update = (as: AuthenticatedContext) => service.command(as, { action: "UPDATE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, entityType: "INITIATIVE", id: t03.id, patch: { priority: 2 }, idempotencyKey: randomUUID() });
    for (const reader of [viewer, sdr, closer]) await expect(update(reader)).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    await expect(service.command(manager, { action: "APPROVE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    await expect(service.screen({ ...admin, workspaceId: randomUUID() }, {})).rejects.toMatchObject({ code: "ACCESS_DENIED" });
  });

  it("mostra a tela com saúde, KPIs manuais indisponíveis e bloqueios", async () => {
    const data = await screen();
    expect(data.objectives).toHaveLength(6);
    for (const code of ["T41", "T42", "T43", "T44"]) {
      const item = byCode(data.initiatives, code);
      expect(item.health).toBe("RED");
      expect(item.healthReasons[0]).toContain("Bloqueada");
    }
    const k09 = byCode(data.kpis, "K09");
    expect(k09.current).toMatchObject({ state: "NOT_AVAILABLE", value: null });
    expect(byCode(data.initiatives, "T50").proposedBy).toBeTruthy();
    expect(data.focus.length).toBeLessThanOrEqual(7);
    expect(data.charts.burnup.months[0]).toBe("2026-12");
    expect(data.nextMilestoneId).toBe(byCode(data.milestones, "M1").id);
  });

  it("edita com trava otimista: a segunda edição concorrente recebe conflito", async () => {
    const data = await screen();
    const t03 = byCode(data.initiatives, "T03");
    const first = await service.command(manager, { action: "UPDATE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, entityType: "INITIATIVE", id: t03.id, patch: { horizon: "PROXIMO" }, idempotencyKey: randomUUID() });
    expect(first).toMatchObject({ changed: true, revision: data.roadmap.revision + 1 });
    await expect(service.command(admin, { action: "UPDATE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, entityType: "INITIATIVE", id: t03.id, patch: { ownerLabel: "outra pessoa" }, idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "ROADMAP_REVISION_CONFLICT", statusCode: 409 });
    const event = await database.roadmapEvent.findFirstOrThrow({ where: { workspaceId, entityId: t03.id }, orderBy: { sequence: "desc" } });
    expect(event).toMatchObject({ entityCode: "T03", action: "UPDATED", afterApproval: false });
    expect(event.diff).toEqual({ horizon: { before: "AGORA", after: "PROXIMO" } });
  });

  it("repete o mesmo comando sem duplicar (idempotência)", async () => {
    const data = await screen();
    const key = randomUUID();
    const t17 = byCode(data.initiatives, "T17");
    const input = { action: "CHECKIN", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, initiativeId: t17.id, note: "Duas prefeituras com termo de referência pronto.", progressTo: 3000, idempotencyKey: key };
    await service.command(admin, input);
    expect(await service.command(admin, input)).toMatchObject({ replayed: true });
    expect(await database.roadmapCheckin.count({ where: { workspaceId, entityId: t17.id } })).toBe(1);
    const after = byCode((await screen()).initiatives, "T17");
    expect(after.lastCheckinAt).not.toBeNull();
    expect(after.manualProgressBps).toBe(3000);
  });

  it("exige motivo para bloquear", async () => {
    const data = await screen();
    const t05 = byCode(data.initiatives, "T05");
    await expect(service.command(admin, { action: "UPDATE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, entityType: "INITIATIVE", id: t05.id, patch: { status: "BLOQUEADO" }, idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "ROADMAP_BLOCKER_REQUIRED" });
  });

  it("lança leitura manual (K09), revisa marco (M1), decide (D-02) e cria tarefa", async () => {
    let data = await screen();
    const k09 = byCode(data.kpis, "K09");
    await service.command(manager, { action: "ADD_READING", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, kpiId: k09.id, value: 1, measuredAt: "2026-12-09", source: "José", note: "Primeira assinada", idempotencyKey: randomUUID() });
    data = await screen();
    expect(byCode(data.kpis, "K09").current).toMatchObject({ state: "VALUE", value: 1, manual: true });

    const m1 = byCode(data.milestones, "M1");
    await service.command(manager, { action: "REVIEW_MILESTONE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, milestoneId: m1.id, status: "PARCIAL", reviewNote: "Confirmação com bônus rodando; 1ª resposta ainda sem medição.", criteria: [{ id: m1.criteria[1]!.id, met: true }], idempotencyKey: randomUUID() });
    data = await screen();
    expect(byCode(data.milestones, "M1")).toMatchObject({ status: "PARCIAL" });
    expect(byCode(data.milestones, "M1").criteria[1]!.met).toBe(true);

    const d02 = byCode(data.decisions, "D-02");
    const t45 = byCode(data.initiatives, "T45");
    await service.command(admin, { action: "DECIDE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, decisionId: d02.id, status: "DECIDIDA", outcome: "Envio assistido pelo app (T50) + e-mail e convite de agenda.", effects: [{ initiativeId: t45.id, status: "PRECISA_CONSTRUIR" }], idempotencyKey: randomUUID() });
    data = await screen();
    expect(byCode(data.decisions, "D-02").status).toBe("DECIDIDA");
    expect(byCode(data.initiatives, "T45").status).toBe("PRECISA_CONSTRUIR");
    expect(await database.roadmapEvent.count({ where: { workspaceId, entityId: t45.id, action: "DECISION_EFFECT:D-02" } })).toBe(1);

    const t50 = byCode(data.initiatives, "T50");
    const created = await service.command(manager, { action: "CREATE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, entityType: "TASK", data: { initiativeId: t50.id, title: "Modelo de mensagem com link wa.me" }, idempotencyKey: randomUUID() });
    data = await screen();
    expect(byCode(data.initiatives, "T50").tasksTotal).toBe(1);
    expect(created).toMatchObject({ changed: true });
    const newInitiative = await service.command(manager, { action: "CREATE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, entityType: "INITIATIVE", data: { title: "Teste de iniciativa nova", objectiveId: data.objectives[0]!.id, area: "AQUISICAO", status: "DO_ZERO", horizon: "DEPOIS" }, idempotencyKey: randomUUID() });
    expect(newInitiative).toMatchObject({ code: "T52" });
  });

  it("aprova, conta mudanças depois da aprovação e compara com o snapshot", async () => {
    let data = await screen();
    const approved = await service.command(admin, { action: "APPROVE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, idempotencyKey: randomUUID() });
    expect(approved).toMatchObject({ changed: true });
    clock = new Date("2026-12-10T15:00:00.000Z");
    data = await screen();
    expect(data.roadmap.status).toBe("APPROVED");
    expect(data.roadmap.changesSinceApproval).toBe(0);
    const t10 = byCode(data.initiatives, "T10");
    await service.command(manager, { action: "UPDATE", roadmapId: data.roadmap.id, expectedRevision: data.roadmap.revision, entityType: "INITIATIVE", id: t10.id, patch: { nextStep: "Publicar o ICP no Notion da equipe" }, idempotencyKey: randomUUID() });
    data = await screen();
    expect(data.roadmap.changesSinceApproval).toBe(1);
    const event = await database.roadmapEvent.findFirstOrThrow({ where: { workspaceId, entityId: t10.id }, orderBy: { sequence: "desc" } });
    expect(event.afterApproval).toBe(true);
    const snapshot = data.snapshots.find((item) => item.kind === "APROVACAO")!;
    const comparison = await service.compare(viewer, { roadmapId: data.roadmap.id, snapshotId: snapshot.id });
    expect(comparison.changes).toEqual([expect.objectContaining({ collection: "initiatives", code: "T10", change: "CHANGED" })]);
  });

  it("mantém eventos, check-ins, leituras e snapshots append-only no banco", async () => {
    const event = await database.roadmapEvent.findFirstOrThrow({ where: { workspaceId } });
    await expect(database.roadmapEvent.update({ where: { id: event.id }, data: { action: "editado" } })).rejects.toThrow();
    await expect(database.roadmapEvent.delete({ where: { id: event.id } })).rejects.toThrow();
    const checkin = await database.roadmapCheckin.findFirstOrThrow({ where: { workspaceId } });
    await expect(database.roadmapCheckin.update({ where: { id: checkin.id }, data: { note: "outra" } })).rejects.toThrow();
    const reading = await database.roadmapKpiReading.findFirstOrThrow({ where: { workspaceId } });
    await expect(database.roadmapKpiReading.delete({ where: { id: reading.id } })).rejects.toThrow();
    const snapshot = await database.roadmapSnapshot.findFirstOrThrow({ where: { workspaceId } });
    await expect(database.roadmapSnapshot.update({ where: { id: snapshot.id }, data: { label: "x" } })).rejects.toThrow();
    const initiative = await database.roadmapInitiative.findFirstOrThrow({ where: { workspaceId } });
    await expect(database.roadmapInitiative.delete({ where: { id: initiative.id } })).rejects.toThrow();
  });

  it("exporta no formato do Anexo A e importa como nova versão em rascunho", async () => {
    const document = await service.exportDocument(viewer, {});
    expect(document.initiatives).toHaveLength(52);
    expect(document.kpis).toHaveLength(16);
    await expect(service.command(manager, { action: "IMPORT", document, idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    const key = randomUUID();
    const imported = await service.command(admin, { action: "IMPORT", document, idempotencyKey: key });
    expect(imported).toMatchObject({ replayed: false, version: 2 });
    expect(await service.command(admin, { action: "IMPORT", document, idempotencyKey: key })).toMatchObject({ replayed: true, version: 2 });
    const versions = await database.roadmap.findMany({ where: { workspaceId, key: ROADMAP_2027.key }, orderBy: { version: "asc" } });
    expect(versions.map((item) => [item.version, item.status])).toEqual([[1, "APPROVED"], [2, "DRAFT"]]);
    expect((await screen()).roadmap.version).toBe(1);
  });

  it("congela o snapshot automático uma vez por mês", async () => {
    clock = new Date("2027-01-04T15:00:00.000Z");
    expect(await service.processMonthlySnapshot()).toEqual({ status: "SUCCEEDED" });
    const before = await database.roadmapSnapshot.count({ where: { workspaceId, kind: "AUTO_MENSAL" } });
    for (let index = 0; index < 3; index += 1) await service.processMonthlySnapshot();
    expect(await database.roadmapSnapshot.count({ where: { workspaceId, kind: "AUTO_MENSAL" } })).toBe(before + 1);
  });

  it("MCP devolve o resumo, a lista, o detalhe e os marcos", async () => {
    const summary = await service.mcpSummary(sdr);
    expect(summary.objectives).toHaveLength(6);
    expect(summary.kpis).toHaveLength(16);
    const list = await service.mcpInitiatives(viewer, { status: "BLOQUEADO", page: 1, pageSize: 20 });
    expect(list.items.map((item) => item.code)).toEqual(["T41", "T42", "T43", "T44"]);
    const detail = await service.mcpInitiative(viewer, "T17");
    expect(detail.checkins).toHaveLength(1);
    expect((await service.mcpMilestones(closer)).milestones).toHaveLength(6);
  });
});
