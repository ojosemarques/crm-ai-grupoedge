import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { leadVisibilityWhere, resolveLeadVisibilityScope } from "@/modules/leads/application/lead-list-service";
import { getPreSalesPipelineService } from "@/modules/pipelines/application/pre-sales-pipeline-service";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";

async function visibleLeadWhere(context: AuthenticatedContext, pipelineId: string | undefined): Promise<Prisma.LeadWhereInput> {
  const visibility = await resolveLeadVisibilityScope(getDatabaseClient(), getAuthorizationService(), context, PermissionKeys.LEADS_READ);
  return {
    workspaceId: context.workspaceId,
    deletedAt: null,
    ...(pipelineId ? { pipelineId } : {}),
    AND: [leadVisibilityWhere(context, visibility)],
  };
}

const activeTag = { removedAt: null, tag: { deletedAt: null } } satisfies Prisma.LeadTagWhereInput;

export async function readCrmMcpTags(context: AuthenticatedContext, { pipelineId }: { pipelineId?: string | undefined }) {
  const database = getDatabaseClient();
  const groups = await database.leadTag.groupBy({
    by: ["tagId"],
    where: { workspaceId: context.workspaceId, ...activeTag, lead: await visibleLeadWhere(context, pipelineId) },
    _count: { _all: true },
  });
  const tags = await database.tag.findMany({
    where: { workspaceId: context.workspaceId, id: { in: groups.map((group) => group.tagId) } },
    select: { id: true, name: true, color: true },
  });
  const counts = new Map(groups.map((group) => [group.tagId, group._count._all]));
  return {
    pipelineId: pipelineId ?? null,
    items: tags
      .map((tag) => ({ ...tag, leads: counts.get(tag.id) ?? 0 }))
      .sort((left, right) => right.leads - left.leads || left.name.localeCompare(right.name, "pt-BR")),
  };
}

export async function readCrmMcpLeadsByTag(
  context: AuthenticatedContext,
  { tag, pipelineId, page, pageSize }: { tag: string; pipelineId?: string | undefined; page: number; pageSize: number },
) {
  const database = getDatabaseClient();
  const where: Prisma.LeadWhereInput = {
    ...await visibleLeadWhere(context, pipelineId),
    tags: { some: { ...activeTag, tag: { deletedAt: null, name: { equals: tag, mode: "insensitive" } } } },
  };
  const [rows, total] = await Promise.all([
    database.lead.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true, fullName: true, jobTitle: true, organizationName: true, stateCode: true, status: true, createdAt: true,
        pipeline: { select: { id: true, name: true } },
        currentStage: { select: { name: true } },
        owner: { select: { id: true, user: { select: { displayName: true } } } },
        tags: { where: activeTag, select: { tag: { select: { name: true } } } },
      },
    }),
    database.lead.count({ where }),
  ]);
  return {
    tag, pipelineId: pipelineId ?? null, page, pageSize, total, hasMore: page * pageSize < total,
    items: rows.map(({ currentStage, owner, tags, ...lead }) => ({
      ...lead,
      stage: currentStage.name,
      owner: owner ? { id: owner.id, name: owner.user.displayName } : null,
      tags: tags.map((item) => item.tag.name),
    })),
  };
}

export async function readCrmMcpPipelines(context: AuthenticatedContext, { pipelineId }: { pipelineId?: string | undefined }) {
  const pipelines = await getDatabaseClient().pipeline.findMany({
    where: { workspaceId: context.workspaceId, entityType: "LEAD", deletedAt: null, ...(pipelineId ? { id: pipelineId } : {}) },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  if (pipelineId && !pipelines.length) {
    throw new ApplicationError("Pipeline de leads não encontrado.", { code: "CRM_MCP_PIPELINE_NOT_FOUND", statusCode: 404, expose: true });
  }
  const screens = await Promise.all(pipelines.map(({ id }) => getPreSalesPipelineService().getScreen(context, { pipelineId: id })));
  return {
    items: screens.map((screen) => ({
      pipelineId: screen.pipelineId,
      pipelineName: screen.pipelineName,
      total: screen.stages.reduce((sum, stage) => sum + stage.count, 0),
      stages: screen.stages.map(({ id, code, name, position, count, health }) => ({ id, code, name, position, count, health })),
    })),
  };
}

export async function readCrmMcpTeam(context: AuthenticatedContext) {
  const members = await getDatabaseClient().workspaceMember.findMany({
    where: { workspaceId: context.workspaceId, deletedAt: null },
    orderBy: [{ user: { displayName: "asc" } }, { id: "asc" }],
    select: {
      id: true, status: true, joinedAt: true, leadReceivingPausedAt: true,
      user: { select: { displayName: true, status: true } },
      role: { select: { key: true, name: true } },
      teamMemberships: { where: { deletedAt: null, team: { deletedAt: null } }, select: { function: true, team: { select: { id: true, name: true } } } },
    },
  });
  return {
    items: members.map(({ user, role, teamMemberships, leadReceivingPausedAt, ...member }) => ({
      ...member,
      name: user.displayName,
      userStatus: user.status,
      role: role.name,
      roleKey: role.key,
      receivingLeads: leadReceivingPausedAt === null,
      teams: teamMemberships.map(({ function: teamFunction, team }) => ({ teamId: team.id, team: team.name, function: teamFunction })),
    })),
  };
}
