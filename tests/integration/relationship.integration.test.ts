import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import type { AppUsageSource } from "@/modules/relationship/application/app-usage-source";
import { createRelationshipService } from "@/modules/relationship/application/relationship-service";
import { seedDemoDatabase } from "@/modules/settings/application/demo-seed-service";
import { createAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { createPostgresAdapter } from "@/shared/core/database/postgres-adapter";
import { ApplicationError } from "@/shared/core/errors/application-error";

if (!/^politizai_test_/.test(process.env.PRISMA_TEST_SCHEMA ?? "")) throw new Error("Ephemeral schema required");
const db = new PrismaClient({ adapter: createPostgresAdapter(process.env.DATABASE_URL!, { max: 8 }) });
const authorization = createAuthorizationService({ database: db });
// Segunda, 14/12/2026 10:00 em São Paulo.
let clock = new Date("2026-12-14T13:00:00Z");
let admin: AuthenticatedContext;
let closer: AuthenticatedContext;
const accountIds: string[] = [];

const usageSource: AppUsageSource = {
  configured: true,
  async fetch(refs) {
    return new Map(refs.map((ref) => [ref, {
      lastAccessAt: new Date(clock.getTime() - 3_600_000), activePeople7: 4, activePeople30: 6, activeDays7: 5, totalPeople: 8,
      modules: { demandas: 30, agenda: 12 }, week: { aiActions: 120, citizenMessages: 340, demandsCreated: 18, demandsResolved: 11 }, last30: { aiActions: 400 },
      people: [{ name: "Assessora", role: "admin", lastAccessAt: clock.toISOString() }],
    }]));
  },
  async tenants() { return [{ id: "tenant-1", name: "Gabinete Teste", status: "active", lastAccessAt: null }]; },
};
const service = () => createRelationshipService({ database: db, authorization, now: () => clock, usageSource, slack: null, publicBaseUrl: "https://crm.test" });

async function contextFor(workspaceId: string, roleKey: string): Promise<AuthenticatedContext> {
  const member = await db.workspaceMember.findFirstOrThrow({ where: { workspaceId, role: { key: roleKey }, status: "ACTIVE" }, include: { user: true, role: true } });
  const actor = await db.actor.findFirstOrThrow({ where: { workspaceId, userId: member.userId } });
  return { workspaceId, workspaceSlug: "politizai", userId: member.userId, memberId: member.id, actorId: actor.id, sessionId: randomUUID(), roleId: member.roleId, roleKey: member.role.key, roleName: member.role.name, displayName: member.user.displayName };
}

async function expectError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(() => null, (cause: unknown) => cause);
  expect(error).toBeInstanceOf(ApplicationError);
  expect((error as ApplicationError).code).toBe(code);
}

beforeAll(async () => {
  const { workspaceId } = await seedDemoDatabase(db, { DATABASE_URL: process.env.DATABASE_URL!, NODE_ENV: "test" });
  await db.workspace.update({ where: { id: workspaceId }, data: { timeZone: "America/Sao_Paulo" } });
  admin = await contextFor(workspaceId, "administrator");
  closer = await contextFor(workspaceId, "closer");
  for (const name of ["Gabinete Relacionamento A", "Gabinete Relacionamento B"]) {
    const account = await db.account.create({ data: { workspaceId, name, normalizedName: name.toLowerCase(), origin: "MANUAL", createdByActorId: admin.actorId, updatedByActorId: admin.actorId } });
    accountIds.push(account.id);
  }
});

afterAll(async () => { await db.$disconnect(); });

describe("Relacionamento Clientes", () => {
  let clientId: string;

  it("cria as configurações e o template na primeira abertura", async () => {
    const screen = await service().screen(admin, {});
    expect(screen.templates.length).toBeGreaterThan(20);
    expect(screen.settings.formQuestions.length).toBeGreaterThan(3);
    expect(screen.permissions.manage).toBe(true);
  });

  it("adiciona um cliente em Boas-vindas com as atividades da fase e o próximo passo", async () => {
    const result = await service().command(admin, { action: "CREATE_RELATIONSHIP", accountId: accountIds[0], ownerMemberId: admin.memberId }) as { relationshipId: string; created: boolean };
    expect(result.created).toBe(true);
    clientId = result.relationshipId;
    const again = await service().command(admin, { action: "CREATE_RELATIONSHIP", accountId: accountIds[0] }) as { created: boolean };
    expect(again.created).toBe(false);
    const screen = await service().screen(admin, { cliente: clientId });
    const client = screen.clients.find((row) => row.id === clientId)!;
    expect(client.phase).toBe("WELCOME");
    expect(client.nextItemTitle).toBeTruthy();
    const items = screen.items.filter((item) => item.relationshipId === clientId);
    expect(items.some((item) => item.templateItemKey === "welcome-form-answer" && item.kind === "ASK_CLIENT")).toBe(true);
    expect(screen.detail?.updates.length).toBeGreaterThan(0);
  });

  it("formulário público: link, resposta e conclusão automática das tarefas", async () => {
    const link = await service().command(admin, { action: "GENERATE_FORM_LINK", relationshipId: clientId }) as { url: string };
    const token = link.url.split("/").pop()!;
    const form = await service().publicForm(token);
    expect(form?.questions.length).toBeGreaterThan(0);
    const answers = Object.fromEntries(form!.questions.map((question) => [question.id, question.type === "DATE" ? "2026-12-20" : question.options?.[0] ?? "Resposta"]));
    await service().submitPublicForm(token, { answers });
    const screen = await service().screen(admin, { cliente: clientId });
    expect(screen.clients.find((row) => row.id === clientId)?.formSubmittedAt).toBeTruthy();
    expect(screen.items.find((item) => item.relationshipId === clientId && item.templateItemKey === "welcome-form-answer")?.status).toBe("DONE");
    expect(screen.detail?.updates.some((update) => update.kind === "FORM_RESPONSE")).toBe(true);
    expect(await service().publicForm("x".repeat(30))).toBeNull();
  });

  it("marca o D0, conclui a integração e entra em Adoção com prazos contados do D0", async () => {
    await service().command(admin, { action: "SET_INTEGRATION", relationshipId: clientId, integrationAt: "2026-12-16T14:00" });
    let screen = await service().screen(admin, {});
    const firstAccess = screen.items.find((item) => item.relationshipId === clientId && item.templateItemKey === "adoption-first-access");
    expect(firstAccess?.dueAt?.slice(0, 10)).toBe("2026-12-18");
    clock = new Date("2026-12-16T18:00:00Z");
    await service().command(admin, { action: "MARK_INTEGRATED", relationshipId: clientId });
    screen = await service().screen(admin, {});
    const client = screen.clients.find((row) => row.id === clientId)!;
    expect(client.phase).toBe("ADOPTION");
    expect(client.integratedAt).toBeTruthy();
    expect(screen.items.filter((item) => item.relationshipId === clientId && item.phase === "WELCOME" && ["OPEN", "IN_PROGRESS", "WAITING_CLIENT"].includes(item.status))).toHaveLength(0);
  });

  it("demanda do cliente com prazo pela prioridade e conclusão com resultado", async () => {
    const created = await service().command(admin, { action: "ADD_ITEM", relationshipId: clientId, kind: "DEMAND", title: "Ajustar a agenda do gabinete", priority: "HIGH", category: "ADJUSTMENT", channel: "WHATSAPP" }) as { relationshipId: string };
    expect(created.relationshipId).toBe(clientId);
    let screen = await service().screen(admin, {});
    const demand = screen.items.find((item) => item.relationshipId === clientId && item.kind === "DEMAND")!;
    expect(demand.dueAt).toBeTruthy();
    expect(screen.clients.find((row) => row.id === clientId)?.openDemandCount).toBe(1);
    await service().command(admin, { action: "COMPLETE_ITEM", itemId: demand.id, result: "Agenda ajustada." });
    screen = await service().screen(admin, {});
    expect(screen.clients.find((row) => row.id === clientId)?.openDemandCount).toBe(0);
  });

  it("varredura lê o uso do app e gera o rascunho do relatório de sexta sem inventar números", async () => {
    await service().command(admin, { action: "UPDATE_RELATIONSHIP", relationshipId: clientId, appAccountRef: "tenant-1", plan30: "Equipe toda usando" });
    // Sexta, 18/12/2026 09:00 em São Paulo.
    clock = new Date("2026-12-18T12:00:00Z");
    await db.relationshipSettings.update({ where: { workspaceId: admin.workspaceId }, data: { lastSweepAt: null } });
    expect((await service().processNext()).status).toBe("SWEPT");
    const screen = await service().screen(admin, { cliente: clientId });
    const client = screen.clients.find((row) => row.id === clientId)!;
    expect(client.usage?.activePeople7).toBe(4);
    const report = screen.reports.find((row) => row.relationshipId === clientId && row.weekStart === screen.weekStart);
    expect(report?.status).toBe("DRAFT");
    expect(report?.body).toContain("340 mensagens de WhatsApp tratadas pela plataforma");
    expect(report?.body).toContain("Ajustar a agenda do gabinete");
    const sent = await service().command(admin, { action: "MARK_REPORT_SENT", reportId: report!.id, body: report!.body }) as { reportId: string };
    expect(sent.reportId).toBe(report!.id);
    const link = await service().command(admin, { action: "REPORT_PUBLIC_LINK", reportId: report!.id }) as { url: string };
    const pub = await service().publicReport(link.url.split("/").pop()!);
    expect(pub?.body).toContain("Relatório da semana");
    const after = await service().screen(admin, {});
    expect(after.reports.find((row) => row.id === report!.id)?.viewCount).toBe(1);
  });

  it("mudar para Encerrado exige motivo e cancela as recorrências", async () => {
    await expectError(service().command(admin, { action: "CHANGE_PHASE", relationshipId: clientId, phase: "ENDED", reason: "teste" }), "RELATIONSHIP_INVALID");
    await service().command(admin, { action: "CHANGE_PHASE", relationshipId: clientId, phase: "PAUSED", reason: "Recesso do gabinete" });
    const screen = await service().screen(admin, {});
    expect(screen.clients.find((row) => row.id === clientId)?.phase).toBe("PAUSED");
    expect(screen.items.filter((item) => item.relationshipId === clientId && item.recurrence !== "NONE" && ["OPEN", "IN_PROGRESS", "WAITING_CLIENT"].includes(item.status))).toHaveLength(0);
    await service().command(admin, { action: "CHANGE_PHASE", relationshipId: clientId, phase: "ONGOING", reason: "Voltou" });
  });

  it("importa clientes antigos numa fase sem criar atividades das fases anteriores", async () => {
    await service().command(admin, { action: "IMPORT_CLIENTS", entries: [{ accountId: accountIds[1], phase: "ONGOING", ownerMemberId: admin.memberId, integrationAt: "2026-10-01" }] });
    const screen = await service().screen(admin, {});
    const imported = screen.clients.find((row) => row.accountId === accountIds[1])!;
    expect(imported.phase).toBe("ONGOING");
    const open = (item: { status: string }) => ["OPEN", "IN_PROGRESS", "WAITING_CLIENT"].includes(item.status);
    expect(screen.items.filter((item) => item.relationshipId === imported.id && item.phase !== "ONGOING" && item.phase !== "RENEWAL" && item.recurrence === "NONE" && open(item))).toHaveLength(0);
    expect(screen.items.filter((item) => item.relationshipId === imported.id && open(item) && item.dueAt && Date.parse(item.dueAt) < clock.getTime() - 86_400_000)).toHaveLength(0);
    expect(imported.overdueCount).toBe(0);
  });

  it("closer vê só os clientes dele e não altera", async () => {
    const screen = await service().screen(closer, {});
    expect(screen.clients.every((row) => row.ownerMemberId === closer.memberId || row.sellerMemberId === closer.memberId)).toBe(true);
    expect(screen.permissions.manage).toBe(false);
    await expect(service().command(closer, { action: "ADD_UPDATE", relationshipId: clientId, kind: "COMMENT", body: "oi" })).rejects.toBeInstanceOf(ApplicationError);
  });

  it("MCP do CRM lê o relacionamento respeitando o escopo", async () => {
    const mcp = await import("@/modules/crm-mcp/application/crm-mcp-relationship");
    const list = await mcp.listRelationships(admin, {});
    expect(list.clientes.length).toBeGreaterThanOrEqual(2);
    const detail = await mcp.relationshipDetail(admin, { nome: "relacionamento a" });
    expect(detail.cliente.cliente).toBe("Gabinete Relacionamento A");
    expect(detail.historico.length).toBeGreaterThan(0);
    const agenda = await mcp.relationshipAgenda(admin, { dias: 14 });
    expect(Array.isArray(agenda.proximas)).toBe(true);
    const reports = await mcp.relationshipWeeklyReports(admin, { nome: "Gabinete Relacionamento A" });
    expect("relatorios" in reports && reports.relatorios.length).toBeGreaterThan(0);
    expect((await mcp.listRelationships(closer, {})).clientes).toHaveLength(0);
  });

  it("MCP do CRM escreve no relacionamento (atividade, demanda, conclusão e comentário) só com permissão", async () => {
    const mcp = await import("@/modules/crm-mcp/application/crm-mcp-relationship");
    const activity = await mcp.createRelationshipActivity(admin, { nome: "Gabinete Relacionamento A", tipo: "ASK_CLIENT", titulo: "Pedir a lista de assessores via MCP", prazo: "2026-12-18" });
    expect(activity.atividade).toMatchObject({ titulo: "Pedir a lista de assessores via MCP", tipo: "ASK_CLIENT", status: "OPEN" });
    const demand = await mcp.registerClientDemand(admin, { nome: "Gabinete Relacionamento A", titulo: "Ajustar o relatório de demandas", categoria: "ADJUSTMENT", prioridade: "HIGH", canal: "WHATSAPP", pedidoPor: "Chefe de gabinete" });
    expect(demand.demanda).toMatchObject({ tipo: "DEMAND", prioridade: "HIGH", categoria: "ADJUSTMENT" });
    expect((demand.demanda as unknown as { prazo: string | null }).prazo).not.toBeNull();
    const done = await mcp.completeRelationshipActivity(admin, { atividadeId: (activity.atividade as { id: string }).id, resultado: "Lista recebida no grupo." });
    expect(done.atividade).toMatchObject({ status: "DONE", resultado: "Lista recebida no grupo." });
    const comment = await mcp.commentRelationship(admin, { nome: "Gabinete Relacionamento A", tipo: "WHATSAPP_SUMMARY", texto: "Cliente pediu ajuda com a agenda." });
    expect(comment.atualizacaoId).toEqual(expect.any(String));
    const actions = (await db.auditLog.findMany({ where: { workspaceId: admin.workspaceId, actorId: admin.actorId, action: { in: ["relationship.add_item", "relationship.complete_item", "relationship.add_update"] } }, select: { action: true } })).map((row) => row.action);
    expect(actions.length).toBeGreaterThan(0);
    await expect(mcp.commentRelationship(closer, { nome: "Gabinete Relacionamento A", tipo: "COMMENT", texto: "Sem acesso" })).rejects.toBeInstanceOf(ApplicationError);
    await expect(mcp.completeRelationshipActivity(closer, { atividadeId: (demand.demanda as { id: string }).id })).rejects.toBeInstanceOf(ApplicationError);
    const health = await mcp.relationshipPortfolioHealth(admin, {});
    expect(health.clientesAtivos).toBeGreaterThanOrEqual(1);
    expect(Object.keys(health.saudeAvaliada)).toEqual(expect.arrayContaining(["HEALTHY", "ATTENTION", "RISK", "UNKNOWN"]));
  });

  it("histórico é append-only", async () => {
    const update = await db.relationshipUpdate.findFirstOrThrow({ where: { relationshipId: clientId } });
    await expect(db.relationshipUpdate.update({ where: { id: update.id }, data: { body: "alterado" } })).rejects.toThrow();
  });
});
