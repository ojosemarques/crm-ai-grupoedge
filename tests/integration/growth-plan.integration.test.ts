import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { createFinanceService } from "@/modules/finance/application/finance-service";
import { createGrowthPlanActualsLoader } from "@/modules/growth-plan/application/growth-plan-actuals";
import { buildGrowthPlanSeedSql } from "@/modules/growth-plan/application/growth-plan-seed";
import { createGrowthPlanService } from "@/modules/growth-plan/application/growth-plan-service";
import { MAPA_S1_2027, mapaMonths } from "@/modules/growth-plan/domain/mapa-s1-2027";
import { seedDemoDatabase } from "@/modules/settings/application/demo-seed-service";
import { createAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { createPostgresAdapter } from "@/shared/core/database/postgres-adapter";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required for growth plan tests.");
if (!/^politizai_test_[a-z0-9_]+$/.test(process.env.PRISMA_TEST_SCHEMA ?? "")) throw new Error("Growth plan tests require an ephemeral politizai_test_* schema.");

const database = new PrismaClient({ adapter: createPostgresAdapter(connectionString, { max: 8 }) });
const authorization = createAuthorizationService({ database });
const clock = new Date("2027-02-15T15:00:00.000Z");
const service = createGrowthPlanService({ database, authorization, now: () => clock });
let workspaceId: string;
let admin: AuthenticatedContext; let manager: AuthenticatedContext; let viewer: AuthenticatedContext; let sdr: AuthenticatedContext; let closer: AuthenticatedContext;

async function context(email: string) {
  const member = await database.workspaceMember.findFirstOrThrow({ where: { workspaceId, user: { normalizedEmail: email } }, include: { role: true, user: true } });
  const actor = await database.actor.findFirstOrThrow({ where: { workspaceId, userId: member.userId, type: "HUMAN" } });
  return { sessionId: randomUUID(), workspaceId, workspaceSlug: "politizai", userId: member.userId, memberId: member.id, actorId: actor.id, roleId: member.roleId, roleKey: member.role.key, roleName: member.role.name, displayName: member.user.displayName } satisfies AuthenticatedContext;
}

async function publishedPlan() {
  return database.growthPlan.findFirstOrThrow({ where: { workspaceId, key: MAPA_S1_2027.key, status: "PUBLISHED" } });
}

beforeAll(async () => {
  workspaceId = (await seedDemoDatabase(database, { DATABASE_URL: connectionString, NODE_ENV: "test" })).workspaceId;
  [admin, manager, viewer, sdr, closer] = await Promise.all([context("admin@demo.politizai.local"), context("gestor@demo.politizai.local"), context("viewer@demo.politizai.local"), context("sdr1@demo.politizai.local"), context("closer1@demo.politizai.local")]);
});
afterAll(async () => database.$disconnect());

describe("metas e forecasting do plano de crescimento", () => {
  it("roda o seed MAPA S1 2027 de forma idempotente e publicado", async () => {
    await database.$executeRawUnsafe(buildGrowthPlanSeedSql());
    await database.$executeRawUnsafe(buildGrowthPlanSeedSql());
    const plans = await database.growthPlan.findMany({ where: { workspaceId, key: MAPA_S1_2027.key }, include: { months: true, assumptions: true } });
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ version: 1, status: "PUBLISHED", idempotencyKey: "mapa-s1-2027:v1" });
    expect(plans[0]!.months).toHaveLength(6);
    const january = plans[0]!.months.find((row) => row.month === "2027-01")!;
    expect(Number(january.cashEndCents)).toBe(mapaMonths[0]!.cashEndCents);
    expect(january.holidays).toEqual(["2027-01-01"]);
    expect(await database.growthPlanEvent.count({ where: { workspaceId, planId: plans[0]!.id } })).toBe(2);
  });

  it("aplica as permissões: admin publica, gestor gerencia, visualizador lê, SDR e closer não veem", async () => {
    const adminScreen = await service.screen(admin, {});
    expect(adminScreen.permissions).toMatchObject({ manage: true, publish: true });
    const managerScreen = await service.screen(manager, {});
    expect(managerScreen.permissions).toMatchObject({ manage: true, publish: false });
    const viewerScreen = await service.screen(viewer, {});
    expect(viewerScreen.permissions).toMatchObject({ manage: false, publish: false });
    await expect(service.screen(sdr, {})).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    await expect(service.screen(closer, {})).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    await expect(service.forecast(sdr, {})).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    const plan = await publishedPlan();
    await expect(service.command(viewer, { action: "FREEZE_FORECAST", planId: plan.id, idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    await expect(service.command(manager, { action: "NEW_VERSION", planId: plan.id, expectedRevision: plan.revision, reason: "Gestor tentando versionar.", idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    await expect(service.screen({ ...admin, workspaceId: randomUUID() }, {})).rejects.toMatchObject({ code: "ACCESS_DENIED" });
  });

  it("mantém o plano publicado imutável no banco", async () => {
    const plan = await publishedPlan();
    const month = await database.growthPlanMonth.findFirstOrThrow({ where: { workspaceId, planId: plan.id } });
    await expect(database.growthPlanMonth.update({ where: { id: month.id }, data: { leads: 1 } })).rejects.toThrow();
    await expect(database.growthPlanAssumption.deleteMany({ where: { workspaceId, planId: plan.id } })).rejects.toThrow();
    await expect(database.growthPlan.update({ where: { id: plan.id }, data: { name: "Outro nome" } })).rejects.toThrow();
    const event = await database.growthPlanEvent.findFirstOrThrow({ where: { workspaceId, planId: plan.id } });
    await expect(database.growthPlanEvent.update({ where: { id: event.id }, data: { reason: "editado" } })).rejects.toThrow();
  });

  it("versiona: nova versão em rascunho, conflito de revisão, replay idempotente e publicação aposenta a anterior", async () => {
    const v1 = await publishedPlan();
    const key = randomUUID();
    const draft = await service.command(admin, { action: "NEW_VERSION", planId: v1.id, expectedRevision: v1.revision, reason: "Revisão de premissas.", idempotencyKey: key }) as { id: string; version: number; status: string; revision: number };
    const replay = await service.command(admin, { action: "NEW_VERSION", planId: v1.id, expectedRevision: v1.revision, reason: "Revisão de premissas.", idempotencyKey: key }) as { id: string };
    expect(replay.id).toBe(draft.id);
    expect(draft).toMatchObject({ version: 2, status: "DRAFT" });
    expect((await database.growthPlan.findUniqueOrThrow({ where: { id: v1.id } })).status).toBe("PUBLISHED");

    await expect(service.command(manager, { action: "UPDATE_DRAFT", planId: draft.id, expectedRevision: draft.revision + 5, assumptions: [{ key: "heldToContractBps", value: "1300" }], idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "GROWTH_PLAN_CONFLICT" });
    const updated = await service.command(manager, { action: "UPDATE_DRAFT", planId: draft.id, expectedRevision: draft.revision, assumptions: [{ key: "heldToContractBps", value: "1300" }], idempotencyKey: randomUUID() }) as { revision: number };
    const recalculated = await service.command(manager, { action: "RECALCULATE_TARGETS", planId: draft.id, expectedRevision: updated.revision, idempotencyKey: randomUUID() }) as { revision: number };
    const v2Months = await database.growthPlanMonth.findMany({ where: { workspaceId, planId: draft.id }, orderBy: { month: "asc" } });
    expect(v2Months.reduce((sum, row) => sum + row.newContracts, 0)).toBeGreaterThan(mapaMonths.reduce((sum, row) => sum + row.newContracts, 0));

    await expect(service.command(manager, { action: "PUBLISH", planId: draft.id, expectedRevision: recalculated.revision, reason: "Gestor sem permissão.", idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "ACCESS_DENIED" });
    const published = await service.command(admin, { action: "PUBLISH", planId: draft.id, expectedRevision: recalculated.revision, reason: "Nova versão aprovada.", idempotencyKey: randomUUID() }) as { status: string };
    expect(published.status).toBe("PUBLISHED");
    expect((await database.growthPlan.findUniqueOrThrow({ where: { id: v1.id } })).status).toBe("RETIRED");
    expect(await database.growthPlan.count({ where: { workspaceId, key: MAPA_S1_2027.key, status: "PUBLISHED" } })).toBe(1);
    expect(await database.auditLog.count({ where: { workspaceId, entityType: "GrowthPlan", action: "growthplan.plan.publish", entityId: draft.id } })).toBe(1);
  });

  it("calcula realizado igual às telas de origem (Financeiro › Fluxo de Caixa)", async () => {
    const loader = createGrowthPlanActualsLoader({ database, authorization, now: () => clock });
    const finance = createFinanceService({ database, authorization, now: () => clock });
    const actuals = await loader.month(admin, "2027-01", "America/Sao_Paulo", null);
    const source = await finance.screen(admin, { from: actuals.window.start, to: actuals.window.to }, { section: "dashboard", dashboard: true, accountId: undefined });
    expect(actuals.values.cashInCents?.value).toBe(Number(source.cashFlowReport?.totals.incomeCents ?? 0));
    expect(actuals.values.cashEndCents?.value).toBe(Number(source.cashFlowReport?.closingCents ?? 0));
    expect(actuals.links.cashFlow).toContain("section=fluxo-caixa");
    const future = await loader.month(admin, "2027-06", "America/Sao_Paulo", null);
    expect(future.values).toEqual({});
  });

  it("antes do 1º mês do plano o forecast é o próprio plano e não congela snapshot", async () => {
    const before = createGrowthPlanService({ database, authorization, now: () => new Date("2026-12-07T15:00:00.000Z") });
    const forecast = await before.forecast(admin, {});
    expect(forecast.forecast).toMatchObject({ started: false, startMonth: "2027-01", rateMonths: [], realRates: {}, realClosers: null, receivablesSource: "PLAN" });
    expect(forecast.forecast?.lines.every((line) => line.actual.every((value) => value === null))).toBe(true);
    expect(forecast.forecast?.verdict).toBe("ON_PLAN");
    expect((await before.processMonthlySnapshot()).status).toBe("IDLE");
  });

  it("monta tela e forecast, registra ajuste manual e congela snapshot idempotente e imutável", async () => {
    const plan = await publishedPlan();
    const screen = await service.screen(admin, { month: "2027-01" });
    if (!("semester" in screen)) throw new Error("Plano publicado não encontrado.");
    expect(screen.month?.phase).toBe("CLOSED");
    expect(screen.semester?.rows.length).toBeGreaterThan(10);
    const override = await service.command(manager, { action: "SET_ACTUAL_OVERRIDE", planId: plan.id, month: "2027-01", metric: "closers", value: 4, reason: "Contagem conferida pelo gestor.", idempotencyKey: randomUUID() });
    expect(override).toMatchObject({ value: 4 });
    const after = await service.screen(admin, { month: "2027-01" });
    if (!("month" in after)) throw new Error("Plano publicado não encontrado.");
    expect(after.month?.lines.find((line) => line.key === "closers")?.actual).toMatchObject({ value: 4, manual: true });

    const forecast = await service.forecast(admin, {});
    expect(forecast.forecast?.deciders.map((item) => item.key)).toEqual(["newContracts", "cashInCents", "cashEndCents"]);
    expect(["ON_PLAN", "ATTENTION", "OFF_PLAN"]).toContain(forecast.forecast?.verdict);
    expect(forecast.forecast).toMatchObject({ started: true, startMonth: "2027-01", rateMonths: ["2027-01"] });
    const key = randomUUID();
    const [first, second] = await Promise.all([
      service.command(manager, { action: "FREEZE_FORECAST", planId: plan.id, idempotencyKey: key }),
      service.command(manager, { action: "FREEZE_FORECAST", planId: plan.id, idempotencyKey: key }),
    ]) as [{ id: string }, { id: string }];
    expect(second.id).toBe(first.id);
    await expect(database.growthForecastSnapshot.update({ where: { id: first.id }, data: { note: "alterado" } })).rejects.toThrow();

    const automatic = await service.processMonthlySnapshot();
    expect(automatic.status).toBe("SUCCEEDED");
    expect((await service.processMonthlySnapshot()).status).toBe("IDLE");
    expect(await database.growthForecastSnapshot.count({ where: { workspaceId, planId: plan.id, trigger: "AUTOMATIC" } })).toBe(1);
  });
});
