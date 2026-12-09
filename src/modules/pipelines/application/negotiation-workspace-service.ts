import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import {
  leadVisibilityWhere,
  resolveLeadVisibilityScope,
} from "@/modules/leads/application/lead-list-service";
import { DEAL_RETURN_TASK_SOURCE_PREFIX, dealStageCodes, isDealStageCode } from "@/modules/pipelines/domain/lead-deal";
import { buildNegotiationSummary, type NegotiationSummary } from "@/modules/pipelines/domain/negotiation-summary";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";
import {
  parseWorkspaceLocalDateTime,
  workspaceDateAt,
  workspaceDayRange,
} from "@/shared/core/time/workspace-time";
import { z } from "zod";

type AuthorizationPort = Parameters<typeof resolveLeadVisibilityScope>[1]
  & Pick<ReturnType<typeof getAuthorizationService>, "authorize">;

type NegotiationWorkspaceOptions = Readonly<{
  database: PrismaClient;
  authorization: AuthorizationPort;
  now: () => Date;
}>;

const querySchema = z.object({
  pipelineId: z.string().uuid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  owner: z.union([z.literal(""), z.string().uuid()]).optional().default(""),
}).strict();

export type NegotiationScreen = Readonly<{
  generatedAt: string;
  timeZone: string;
  pipelineId: string;
  pipelineName: string;
  month: string;
  monthOptions: readonly string[];
  owner: string;
  ownerOptions: readonly Readonly<{ value: string; label: string }>[];
  dealStagesConfigured: boolean;
  canWrite: boolean;
  summary: NegotiationSummary;
}>;

function nextMonth(month: string): string {
  const [year, value] = month.split("-").map(Number) as [number, number];
  return value === 12 ? `${year + 1}-01` : `${year}-${String(value + 1).padStart(2, "0")}`;
}

function previousMonth(month: string): string {
  const [year, value] = month.split("-").map(Number) as [number, number];
  return value === 1 ? `${year - 1}-12` : `${year}-${String(value - 1).padStart(2, "0")}`;
}

export function createNegotiationWorkspaceService(options: NegotiationWorkspaceOptions) {
  async function getScreen(context: AuthenticatedContext, payload: unknown): Promise<NegotiationScreen> {
    const parsed = querySchema.safeParse(payload);
    if (!parsed.success) {
      throw new ApplicationError("Filtro inválido.", { code: "INVALID_INPUT", statusCode: 400, expose: true });
    }
    const [scope, pipeline, workspace, write] = await Promise.all([
      resolveLeadVisibilityScope(options.database, options.authorization, context, PermissionKeys.LEADS_READ),
      options.database.pipeline.findFirst({
        where: { id: parsed.data.pipelineId, workspaceId: context.workspaceId, entityType: "LEAD", deletedAt: null },
        select: { id: true, name: true, stages: { where: { deletedAt: null }, select: { id: true, name: true, type: true, leadStageCode: true } } },
      }),
      options.database.workspace.findUniqueOrThrow({ where: { id: context.workspaceId }, select: { timeZone: true } }),
      options.authorization.authorize(context, PermissionKeys.LEADS_WRITE, {
        workspaceId: context.workspaceId,
        resourceType: "LeadPipeline",
        memberId: context.memberId,
      }),
    ]);
    if (!pipeline) throw new ApplicationError("Pipeline não encontrado.", { code: "NOT_FOUND", statusCode: 404, expose: true });
    const timeZone = workspace.timeZone;
    const now = options.now();
    const currentMonth = workspaceDateAt(now, timeZone).slice(0, 7);
    const month = parsed.data.month ?? currentMonth;
    const monthStart = parseWorkspaceLocalDateTime(`${month}-01T00:00`, timeZone);
    const monthEnd = parseWorkspaceLocalDateTime(`${nextMonth(month)}-01T00:00`, timeZone);
    const monthOptions = Array.from({ length: 12 }).reduce<string[]>((months) => {
      months.push(months.length === 0 ? currentMonth : previousMonth(months[months.length - 1]!));
      return months;
    }, []);
    const visibility = leadVisibilityWhere(context, scope);
    const ownerFilter: Prisma.LeadWhereInput = parsed.data.owner ? { ownerMemberId: parsed.data.owner } : {};
    const leadScope: Prisma.LeadWhereInput = {
      workspaceId: context.workspaceId,
      pipelineId: pipeline.id,
      deletedAt: null,
      AND: [visibility, ownerFilter],
    };
    const dealStageIds = pipeline.stages.filter((stage) => isDealStageCode(stage.leadStageCode)).map((stage) => stage.id);
    const clientStageIds = pipeline.stages.filter((stage) => stage.leadStageCode === "CLIENT").map((stage) => stage.id);
    const lostStageIds = pipeline.stages.filter((stage) => stage.type === "LOST").map((stage) => stage.id);

    const [openLeads, wonEntries, lostEntries, owners] = await Promise.all([
      options.database.lead.findMany({
        where: { ...leadScope, currentStageId: { in: dealStageIds } },
        select: {
          id: true,
          fullName: true,
          organizationName: true,
          dealValueCents: true,
          dealExpectedCloseAt: true,
          dealSummary: true,
          nextActionAt: true,
          createdAt: true,
          currentStage: { select: { name: true, leadStageCode: true } },
          owner: { select: { user: { select: { displayName: true } } } },
          queue: { select: { name: true } },
          stageHistory: { where: { exitedAt: null }, orderBy: [{ enteredAt: "desc" }, { id: "desc" }], take: 1, select: { enteredAt: true } },
          tasks: {
            where: { status: { in: ["OPEN", "IN_PROGRESS"] }, deletedAt: null, sourceKey: { startsWith: `${DEAL_RETURN_TASK_SOURCE_PREFIX}:` } },
            orderBy: [{ dueAt: "asc" }, { id: "asc" }],
            take: 1,
            select: { dueAt: true },
          },
        },
        take: 1_000,
      }),
      options.database.stageHistory.findMany({
        where: {
          workspaceId: context.workspaceId,
          pipelineId: pipeline.id,
          stageId: { in: clientStageIds },
          enteredAt: { gte: monthStart, lt: monthEnd },
          lead: { is: leadScope },
        },
        orderBy: [{ enteredAt: "asc" }, { id: "asc" }],
        select: {
          enteredAt: true,
          lead: {
            select: {
              id: true,
              fullName: true,
              dealValueCents: true,
              owner: { select: { user: { select: { displayName: true } } } },
              queue: { select: { name: true } },
              opportunities: {
                where: { status: "WON", deletedAt: null },
                orderBy: [{ closedAt: "desc" }, { id: "desc" }],
                take: 1,
                select: { amountCents: true },
              },
            },
          },
        },
      }),
      options.database.stageHistory.findMany({
        where: {
          workspaceId: context.workspaceId,
          pipelineId: pipeline.id,
          stageId: { in: lostStageIds },
          enteredAt: { gte: monthStart, lt: monthEnd },
          lead: { is: leadScope },
        },
        select: { leadId: true, enteredAt: true },
      }),
      options.database.lead.findMany({
        where: { workspaceId: context.workspaceId, pipelineId: pipeline.id, deletedAt: null, AND: [visibility], currentStageId: { in: dealStageIds }, ownerMemberId: { not: null } },
        distinct: ["ownerMemberId"],
        select: { ownerMemberId: true, owner: { select: { user: { select: { displayName: true } } } } },
      }),
    ]);

    // Perdas contam só quando o lead saiu de Proposta ou Em negociação.
    const lostLeadIds = [...new Set(lostEntries.flatMap((entry) => entry.leadId ? [entry.leadId] : []))];
    const previousDealExits = lostLeadIds.length === 0 || dealStageIds.length === 0
      ? []
      : await options.database.stageHistory.findMany({
          where: {
            workspaceId: context.workspaceId,
            pipelineId: pipeline.id,
            leadId: { in: lostLeadIds },
            stageId: { in: dealStageIds },
            exitedAt: { in: lostEntries.map((entry) => entry.enteredAt) },
          },
          select: { leadId: true, exitedAt: true },
        });
    const lostFromDeal = new Set(lostEntries
      .filter((entry) => previousDealExits.some((exit) => exit.leadId === entry.leadId && exit.exitedAt?.getTime() === entry.enteredAt.getTime()))
      .map((entry) => entry.leadId));

    const wonByLead = new Map<string, (typeof wonEntries)[number]>();
    for (const entry of wonEntries) {
      if (entry.lead && !wonByLead.has(entry.lead.id)) wonByLead.set(entry.lead.id, entry);
    }

    const summary = buildNegotiationSummary({
      openDeals: openLeads.flatMap((lead) => {
        const stageCode = lead.currentStage.leadStageCode;
        if (!isDealStageCode(stageCode)) return [];
        const dealTask = lead.tasks[0] ?? null;
        return [{
          leadId: lead.id,
          fullName: lead.fullName,
          organizationName: lead.organizationName,
          stageCode,
          stageName: lead.currentStage.name,
          ownerName: lead.owner?.user.displayName ?? lead.queue?.name ?? "Sem responsável",
          enteredAt: lead.stageHistory[0]?.enteredAt ?? lead.createdAt,
          returnAt: dealTask?.dueAt ?? lead.nextActionAt,
          returnIsDealTask: dealTask !== null,
          valueCents: lead.dealValueCents,
          expectedCloseAt: lead.dealExpectedCloseAt,
          summary: lead.dealSummary,
        }];
      }),
      wonDeals: [...wonByLead.values()].map((entry) => {
        const opportunityAmount = entry.lead!.opportunities[0]?.amountCents ?? null;
        return {
          leadId: entry.lead!.id,
          fullName: entry.lead!.fullName,
          closedAt: entry.enteredAt,
          valueCents: opportunityAmount && opportunityAmount > BigInt(0) ? opportunityAmount : entry.lead!.dealValueCents,
          ownerName: entry.lead!.owner?.user.displayName ?? entry.lead!.queue?.name ?? "Sem responsável",
        };
      }),
      lostCount: lostFromDeal.size,
      now,
      todayRange: workspaceDayRange(workspaceDateAt(now, timeZone), timeZone),
      monthKey: (instant) => workspaceDateAt(instant, timeZone).slice(0, 7),
    });

    return Object.freeze({
      generatedAt: now.toISOString(),
      timeZone,
      pipelineId: pipeline.id,
      pipelineName: pipeline.name,
      month,
      monthOptions,
      owner: parsed.data.owner,
      ownerOptions: owners
        .flatMap((row) => row.ownerMemberId ? [{ value: row.ownerMemberId, label: row.owner?.user.displayName ?? "Sem nome" }] : [])
        .sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
      canWrite: write.allowed,
      dealStagesConfigured: dealStageCodes.every((code) => pipeline.stages.some((stage) => stage.leadStageCode === code)),
      summary,
    });
  }

  return Object.freeze({ getScreen });
}

let service: ReturnType<typeof createNegotiationWorkspaceService> | undefined;

export function getNegotiationWorkspaceService() {
  service ??= createNegotiationWorkspaceService({
    database: getDatabaseClient(),
    authorization: getAuthorizationService(),
    now: () => new Date(),
  });
  return service;
}
