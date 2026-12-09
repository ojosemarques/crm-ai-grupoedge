import { resolveLeadFormBudgetTag } from "@/modules/leads/application/lead-form-budget-tag";
import { formBudgetTags } from "@/modules/marketing-forms/domain/form-budget-response";
import { formCompletionTagSelection, resolveLeadFormCompletionTag } from "@/modules/leads/application/lead-form-completion-tag";
import { queueAdvertisingStageMetaConversion } from "@/modules/conversion-feedback/application/conversion-feedback-service";
import { pipelineArrivalFields, pipelineArrivalWhere } from "./pipeline-arrival-filter";
import { assertAdvertisingSchedulingAccess } from "@/modules/meetings/application/advertising-scheduling-access";
import {
  Prisma,
  type LeadPipelineStageCode,
  type PipelineStage,
  type PrismaClient,
  type StageTransitionOrigin,
} from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { getAutomationEngineService } from "@/modules/automations/application/automation-engine-service";
import {
  publishLeadQualifiedInTransaction,
  type TransactionalAutomationPublisher,
} from "@/modules/automations/application/lifecycle-automation-scheduler";
import {
  leadVisibilityWhere,
  resolveLeadVisibilityScope,
} from "@/modules/leads/application/lead-list-service";
import { responsesByLead } from "@/modules/marketing-forms/application/marketing-form-response-summary-service";
import {
  statusForLeadStage,
} from "@/modules/pipelines/domain/lead-stage-transition-policy";
import { recordCommercialMetricFactInTransaction } from "@/modules/metrics/application/commercial-metric-fact-writer";
import { findLeadMeetingCycle, recordStageMeetingOutcomeInTransaction } from "@/modules/metrics/application/stage-meeting-outcome";
import {
  defaultLeadStageCodes,
  leadStageCodes,
  pipelineGenders,
  pipelinePhoneTypes,
  type LeadPipelineCard,
  type LeadPipelineStagePage,
  type LeadPipelineState,
  type LeadStageCode,
  type PreSalesPipelineScreen,
  type StageTransitionOption,
} from "@/modules/pipelines/domain/pre-sales-pipeline-contracts";
import { ADVERTISING_PIPELINE_NAME, isProspectingOperationPipelineName } from "@/modules/pipelines/domain/prospecting-pipeline-profile";
import {
  dealReturnTaskSourcePrefix,
  isDealStageCode,
  stageRequiresDealDetails,
  type LeadDealInput,
} from "@/modules/pipelines/domain/lead-deal";
import {
  applyLeadDealInTransaction,
  parseLeadDealInput,
  resolveLeadDealDates,
} from "@/modules/pipelines/application/lead-deal-service";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import type { ResourceScope } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";
import { workspaceDateAt, workspaceDayRange } from "@/shared/core/time/workspace-time";
import { z } from "zod";

type AuthorizationPort = Readonly<{
  authorize: ReturnType<typeof getAuthorizationService>["authorize"];
  assertAuthorized: ReturnType<typeof getAuthorizationService>["assertAuthorized"];
}>;

type PreSalesPipelineServiceOptions = Readonly<{
  database: PrismaClient;
  authorization: AuthorizationPort;
  now: () => Date;
  automationPublisher?: TransactionalAutomationPublisher;
  beforeCommit?: () => Promise<void>;
}>;

const screenQuerySchema = z.object({
  ...pipelineArrivalFields,
  pipelineId: z.union([z.literal(""), z.string().uuid()]).optional().default(""),
  quizId: z.enum(["ALL", "chatmandato", "quizmandato"]).optional().default("ALL"),
  q: z.string().trim().max(200).optional().default(""),
  responsible: z.string().trim().max(100).optional().default(""),
  priority: z.enum(["ALL", "P1", "P2", "P3"]).optional().default("ALL"),
  stageCode: z.enum(["ALL", ...leadStageCodes]).optional().default("ALL"),
  phoneType: z.enum(pipelinePhoneTypes).optional().default("ALL"),
  gender: z.enum(pipelineGenders).optional().default("ALL"),
  stateCode: z.string().trim().regex(/^(?:|[A-Za-z]{2})$/).optional().default("").transform((value) => value.toUpperCase()),
}).strict();

export const preSalesPipelineFilters = screenQuerySchema.omit({ pipelineId: true });

const leadStateSchema = z.object({ leadId: z.string().uuid() }).strict();

const stagePageSchema = screenQuerySchema.extend({
  stageId: z.string().uuid(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

const expectedStageHours: Readonly<Partial<Record<LeadStageCode, number>>> = Object.freeze({
  NEW: 24,
  TRYING_CONTACT: 72,
  CONNECTED: 48,
  IN_QUALIFICATION: 72,
  QUALIFIED: 72,
  MEETING_SCHEDULED: 168,
  NURTURING: 720,
});
const staleHours = 72;
const conversionPeriodDays = 90;
const whatsappMinDigits = 13;

const transitionSchema = z.object({
  leadId: z.string().uuid(),
  targetStageId: z.string().uuid(),
  expectedUpdatedAt: z.coerce.date(),
  reason: z.string().trim().max(1_000).optional().transform((value) => value || "Movido manualmente no pipeline."),
  origin: z.enum(["PIPELINE_BOARD", "PIPELINE_LIST", "LEAD_CARD"]),
  managerCorrection: z.boolean().optional().default(false),
  confirmed: z.boolean().optional().default(false),
  disqualificationReasonId: z.string().uuid().nullable().optional(),
  deal: z.unknown().optional(),
}).strict();

const updateDealSchema = z.object({
  leadId: z.string().uuid(),
  expectedUpdatedAt: z.coerce.date().optional(),
  deal: z.unknown(),
}).strict();

type PipelineStageRecord = Pick<
  PipelineStage,
  "id" | "name" | "position" | "type" | "leadStageCode"
>;
function invalidInput(error: z.ZodError | string): never {
  throw new ApplicationError(
    typeof error === "string" ? error : error.issues.map((issue) => issue.message).join(" "),
    { code: "INVALID_INPUT", statusCode: 400, expose: true },
  );
}

function notFound(message: string): never {
  throw new ApplicationError(message, { code: "NOT_FOUND", statusCode: 404, expose: true });
}

function conflict(code: string, message: string): never {
  throw new ApplicationError(message, { code, statusCode: 409, expose: true });
}

function isLeadStageCode(value: LeadPipelineStageCode | null): value is LeadStageCode {
  return value !== null && leadStageCodes.includes(value);
}

const activeProspectingStageCodes = [
  "NEW",
  "TRYING_CONTACT",
  "CONNECTED",
  "IN_QUALIFICATION",
  "MEETING_SCHEDULED",
  "MEETING_NO_SHOW",
  "MEETING_COMPLETED",
  "PROPOSAL",
  "CLIENT",
  "NURTURING",
  "DISQUALIFIED",
] as const satisfies readonly LeadStageCode[];

function assertCompleteLeadStages(pipelineName: string, stages: readonly PipelineStageRecord[]) {
  const configured = new Set(stages.flatMap((stage) => isLeadStageCode(stage.leadStageCode) ? [stage.leadStageCode] : []));
  const required = isProspectingOperationPipelineName(pipelineName) ? activeProspectingStageCodes : defaultLeadStageCodes;
  const missing = required.filter((code) => !configured.has(code));
  if (missing.length > 0) {
    conflict(
      "PIPELINE_CONFIGURATION_INVALID",
      `O pipeline ${pipelineName} está incompleto. Etapas ausentes: ${missing.join(", ")}.`,
    );
  }
}

function resourceForLead(
  workspaceId: string,
  lead: Readonly<{
    id: string;
    ownerMemberId: string | null;
    queueId: string | null;
    routingQueue: { teamId: string | null } | null;
    queue: { teamId: string | null } | null;
  }>,
): ResourceScope {
  return {
    workspaceId,
    resourceType: "LeadPipeline",
    resourceId: lead.id,
    ownerMemberId: lead.ownerMemberId,
    queueId: lead.queueId,
    teamId: lead.routingQueue?.teamId ?? lead.queue?.teamId ?? null,
  };
}

function transitionOptions(
  stages: readonly PipelineStageRecord[],
  currentCode: LeadStageCode,
  pipelineName: string,
): StageTransitionOption[] {
  return stages.flatMap((stage) => {
    if (!isLeadStageCode(stage.leadStageCode) || stage.leadStageCode === currentCode) return [];
    const target = stage.leadStageCode;
    const integratedOnly = (target === "PROPOSAL" && pipelineName !== ADVERTISING_PIPELINE_NAME) || target === "CLIENT";
    return [{
      stageId: stage.id,
      code: target,
      name: stage.name,
      allowed: !integratedOnly,
      correctionAllowed: !integratedOnly,
      blockReason: target === "PROPOSAL" && integratedOnly
        ? "Registre uma proposta no negócio vinculado."
        : target === "CLIENT"
          ? "Use Marcar vendido no card do negócio."
          : null,
      correctionBlockReason: null,
      requiresConfirmation: false,
      requiresDisqualificationReason: false,
      requiresDealDetails: isDealStageCode(target) && !integratedOnly,
    }];
  });
}

async function lockLead(
  transaction: Prisma.TransactionClient,
  workspaceId: string,
  leadId: string,
) {
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`lead-distribution:${workspaceId}:${leadId}`}, 0)
    )
  `;
}

function activeTaskWhere(workspaceId: string, leadId: string): Prisma.TaskWhereInput {
  return {
    workspaceId,
    leadId,
    status: { in: ["OPEN", "IN_PROGRESS"] },
    deletedAt: null,
  };
}

function pipelineLeadSearchFilter(query: string): Prisma.LeadWhereInput {
  if (!query) return {};
  const phoneDigits = query.replace(/\D/g, "");
  const phoneFilters: Prisma.LeadWhereInput[] = phoneDigits.length >= 4
    ? [
        { normalizedPhone: { contains: phoneDigits } },
        {
          contact: {
            is: {
              points: {
                some: {
                  type: { in: ["PHONE", "WHATSAPP"] },
                  normalizedValue: { contains: phoneDigits },
                  deletedAt: null,
                },
              },
            },
          },
        },
      ]
    : [];
  return {
    OR: [
      { fullName: { contains: query, mode: "insensitive" } },
      { jobTitle: { contains: query, mode: "insensitive" } },
      { organizationName: { contains: query, mode: "insensitive" } },
      ...phoneFilters,
    ],
  };
}

async function leadIdsByPhoneType(
  database: PrismaClient,
  input: Readonly<{
    workspaceId: string;
    pipelineId: string;
    phoneType: "FIXED" | "WHATSAPP";
  }>,
): Promise<string[]> {
  const lengthPredicate = input.phoneType === "FIXED"
    ? Prisma.sql`< ${whatsappMinDigits}`
    : Prisma.sql`>= ${whatsappMinDigits}`;
  const rows = await database.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT DISTINCT lead.id
    FROM "leads" lead
    WHERE lead."workspaceId" = ${input.workspaceId}
      AND lead."pipelineId" = ${input.pipelineId}
      AND lead."deletedAt" IS NULL
      AND (
        (
          NULLIF(BTRIM(lead."normalizedPhone"), '') IS NOT NULL
          AND LENGTH(REGEXP_REPLACE(lead."normalizedPhone", '[^0-9]', '', 'g')) ${lengthPredicate}
        )
        OR EXISTS (
          SELECT 1
          FROM "contact_points" phone_point
          WHERE phone_point."workspaceId" = lead."workspaceId"
            AND phone_point."contactId" = lead."contactId"
            AND phone_point."type"::text IN ('PHONE', 'WHATSAPP')
            AND phone_point."deletedAt" IS NULL
            AND NULLIF(BTRIM(phone_point."normalizedValue"), '') IS NOT NULL
            AND LENGTH(REGEXP_REPLACE(phone_point."normalizedValue", '[^0-9]', '', 'g')) ${lengthPredicate}
        )
      )
  `);
  return rows.map((row) => row.id);
}

async function leadIdsByGender(
  database: PrismaClient,
  input: Readonly<{
    workspaceId: string;
    gender: "MALE" | "FEMALE";
  }>,
): Promise<string[]> {
  const rows = await database.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT DISTINCT candidate."leadId" AS id
    FROM "prospecting_research_targets" target
    JOIN "prospect_candidates" candidate
      ON candidate."workspaceId" = target."workspaceId"
      AND candidate.id = target."candidateId"
    WHERE target."workspaceId" = ${input.workspaceId}
      AND target.gender = ${input.gender}::"ProspectingGender"
      AND candidate."leadId" IS NOT NULL
  `);
  return rows.map((row) => row.id);
}

const acquisitionTagSelection = {
  ...formCompletionTagSelection,
  where: {
    ...formCompletionTagSelection.where,
    tag: {
      ...formCompletionTagSelection.where.tag,
      name: { in: [...formCompletionTagSelection.where.tag.name.in, ...formBudgetTags], mode: "insensitive" },
    },
  },
} satisfies Prisma.LeadTagFindManyArgs;

const pipelineCardInclude = {
  tags: acquisitionTagSelection,
  owner: { select: { user: { select: { displayName: true } } } },
  queue: { select: { name: true } },
  currentScore: { select: { leadScore: { select: { score: true, priorityBandCode: true } } } },
  tasks: {
    where: { status: { in: ["OPEN", "IN_PROGRESS"] }, deletedAt: null },
    orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take: 1,
    select: { dueAt: true, title: true },
  },
  pactoRevisions: {
    where: { kind: "VALIDATED" },
    orderBy: [{ revisionNumber: "desc" }, { id: "desc" }],
    take: 1,
    select: { isQualificationReady: true },
  },
} satisfies Prisma.LeadInclude;

type PipelineCardRow = Prisma.LeadGetPayload<{ include: typeof pipelineCardInclude }>;

async function orderedStageCardRows(
  database: PrismaClient,
  input: Readonly<{
    workspaceId: string;
    pipelineId: string;
    stageId: string;
    leadWhere: Prisma.LeadWhereInput;
    skip?: number;
    take: number;
  }>,
): Promise<PipelineCardRow[]> {
  const histories = await database.stageHistory.findMany({
    where: {
      workspaceId: input.workspaceId,
      pipelineId: input.pipelineId,
      stageId: input.stageId,
      leadId: { not: null },
      exitedAt: null,
      lead: { is: input.leadWhere },
    },
    orderBy: [{ enteredAt: "desc" }, { id: "desc" }],
    ...(input.skip === undefined ? {} : { skip: input.skip }),
    take: input.take,
    select: { lead: { include: pipelineCardInclude } },
  });
  return histories.flatMap((history) => history.lead ? [history.lead] : []);
}

function toPipelineCard(
  lead: PipelineCardRow,
  stageName: string,
  formResponses: LeadPipelineCard["formResponses"] = [],
): LeadPipelineCard {
  const task = lead.tasks[0] ?? null;
  return {
    id: lead.id,
    fullName: lead.fullName,
    phone: formResponses[0]?.phone ?? lead.normalizedPhone,
    jobTitle: lead.jobTitle,
    formResponses,
    formCompletionTag: resolveLeadFormCompletionTag(lead.tags),
    formBudgetTag: resolveLeadFormBudgetTag(lead.tags),
    priorityCode: lead.currentScore?.leadScore.priorityBandCode ?? null,
    score: lead.currentScore?.leadScore.score ?? null,
    responsibleName: lead.owner?.user.displayName ?? lead.queue?.name ?? "Responsável não identificado",
    currentStageName: stageName,
    nextActionAt: task?.dueAt.toISOString() ?? null,
    nextActionDescription: task?.title ?? null,
    pactoReady: lead.pactoRevisions[0]?.isQualificationReady ?? false,
    dealValueCents: lead.dealValueCents?.toString() ?? null,
  };
}

export type TransactionalLeadStageTransitionInput = Readonly<{
  leadId: string;
  targetStageId: string;
  expectedUpdatedAt?: Date;
  reason: string;
  origin: StageTransitionOrigin;
  managerCorrection: boolean;
  confirmed: boolean;
  disqualificationReasonId?: string | null;
  commercialEvent?: "PROPOSAL_REGISTERED" | "SALE_WON" | "MEETING_COMPLETED";
  deal?: LeadDealInput;
}>;

export async function transitionLeadStageInTransaction(
  transaction: Prisma.TransactionClient,
  context: Pick<AuthenticatedContext, "workspaceId" | "actorId">,
  input: TransactionalLeadStageTransitionInput,
  requestedAt: Date,
) {
  await lockLead(transaction, context.workspaceId, input.leadId);
  const lead = await transaction.lead.findFirst({
    where: { id: input.leadId, workspaceId: context.workspaceId, deletedAt: null },
    include: {
      currentStage: true,
      pipeline: { select: { name: true } },
      stageHistory: {
        where: { exitedAt: null },
        orderBy: [{ enteredAt: "desc" }, { id: "desc" }],
        take: 1,
      },
      tasks: {
        where: activeTaskWhere(context.workspaceId, input.leadId),
        orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { id: true, title: true, dueAt: true },
      },
      pactoRevisions: {
        where: { kind: "VALIDATED" },
        orderBy: [{ revisionNumber: "desc" }, { id: "desc" }],
        take: 1,
        select: { isQualificationReady: true },
      },
    },
  });
  if (!lead) notFound("Lead não encontrado.");
  if (input.expectedUpdatedAt && lead.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) {
    conflict("LEAD_VERSION_CONFLICT", "Este lead mudou. Recarregue antes de alterar a etapa.");
  }
  if (!isLeadStageCode(lead.currentStage.leadStageCode)) {
    conflict("PIPELINE_CONFIGURATION_INVALID", "A etapa atual não possui código operacional de pré-vendas.");
  }
  const currentHistory = lead.stageHistory[0];
  if (!currentHistory || currentHistory.stageId !== lead.currentStageId) {
    conflict("STAGE_HISTORY_INCONSISTENT", "O histórico aberto não corresponde à etapa atual do lead.");
  }
  const target = await transaction.pipelineStage.findFirst({
    where: {
      id: input.targetStageId,
      workspaceId: context.workspaceId,
      pipelineId: lead.pipelineId,
      deletedAt: null,
      leadStageCode: { not: null },
    },
  });
  if (!target || !isLeadStageCode(target.leadStageCode)) notFound("Etapa de destino não encontrada.");
  if (target.id === lead.currentStageId) conflict("STAGE_UNCHANGED", "O lead já está nesta etapa.");
  const advertisingSchedulingPolicy = lead.pipeline.name === "Anúncios" && target.leadStageCode === "MEETING_SCHEDULED" && input.origin !== "MEETING"
    ? await assertAdvertisingSchedulingAccess(transaction, context) : null;
  const meetingProposal = input.commercialEvent === "MEETING_COMPLETED" && input.origin === "MEETING" && lead.pipeline.name === ADVERTISING_PIPELINE_NAME;
  if (target.leadStageCode === "PROPOSAL" && lead.pipeline.name !== ADVERTISING_PIPELINE_NAME && input.commercialEvent !== "PROPOSAL_REGISTERED" && !meetingProposal) {
    conflict("PROPOSAL_FORM_REQUIRED", "Registre uma proposta no negócio vinculado para avançar o lead.");
  }
  if (target.leadStageCode === "CLIENT" && input.commercialEvent !== "SALE_WON") {
    conflict("INTEGRATED_SALE_REQUIRED", "Use Marcar vendido no card do negócio para converter o lead em cliente.");
  }
  if (input.deal && !isDealStageCode(target.leadStageCode)) {
    invalidInput("Os dados da negociação só se aplicam às etapas Proposta e Em negociação.");
  }
  if (!input.deal && stageRequiresDealDetails(target.leadStageCode, input.origin, input.commercialEvent)) {
    conflict(
      "DEAL_DETAILS_REQUIRED",
      `Para mover para ${target.name}, informe a data de retorno, o valor previsto e o resumo da negociação.`,
    );
  }
  const dealTimeZone = input.deal
    ? (await transaction.workspace.findUniqueOrThrow({ where: { id: context.workspaceId }, select: { timeZone: true } })).timeZone
    : null;
  if (input.deal && dealTimeZone) resolveLeadDealDates(input.deal, dealTimeZone, requestedAt);
  let disqualificationReason: { id: string; name: string } | null = null;
  if (target.leadStageCode === "DISQUALIFIED" && input.disqualificationReasonId) {
    disqualificationReason = await transaction.disqualificationReason.findFirst({
      where: {
        id: input.disqualificationReasonId,
        workspaceId: context.workspaceId,
        active: true,
        deletedAt: null,
      },
      select: { id: true, name: true },
    });
    if (!disqualificationReason) notFound("Motivo de desqualificação não encontrado ou inativo.");
  }
  const occurredAt = requestedAt > currentHistory.enteredAt
    ? requestedAt
    : new Date(currentHistory.enteredAt.getTime() + 1);
  const closingLead = target.leadStageCode === "DISQUALIFIED" || target.leadStageCode === "CLIENT";
  const cancelledTaskIds = closingLead
    ? lead.tasks.map((task) => task.id)
    : [];
  await transaction.stageHistory.update({
    where: { id: currentHistory.id },
    data: { exitedAt: occurredAt, exitedByActorId: context.actorId },
  });
  const enteredHistory = await transaction.stageHistory.create({
    data: {
      workspaceId: context.workspaceId,
      pipelineId: lead.pipelineId,
      stageId: target.id,
      leadId: lead.id,
      enteredAt: occurredAt,
      enteredByActorId: context.actorId,
      transitionOrigin: input.origin,
      transitionReason: input.reason,
      managerCorrection: input.managerCorrection,
    },
  });
  if (cancelledTaskIds.length > 0) {
    await transaction.task.updateMany({
      where: { id: { in: cancelledTaskIds }, workspaceId: context.workspaceId, leadId: lead.id },
      data: {
        status: "CANCELLED",
        result: target.leadStageCode === "CLIENT" ? "Cancelada após a venda do lead." : "Cancelada pela desqualificação do lead.",
        updatedByActorId: context.actorId,
        updatedAt: occurredAt,
      },
    });
  }
  const nextTask = closingLead ? null : lead.tasks[0] ?? null;
  const status = statusForLeadStage(target.leadStageCode);
  const updated = await transaction.lead.update({
    where: { id: lead.id },
    data: {
      currentStageId: target.id,
      status,
      disqualificationReasonId: disqualificationReason?.id ?? null,
      nextActionTaskId: nextTask?.id ?? null,
      nextActionAt: nextTask?.dueAt ?? null,
      nextActionDescription: nextTask?.title ?? null,
      lastActivityAt: occurredAt > lead.lastActivityAt ? occurredAt : lead.lastActivityAt,
      updatedByActorId: context.actorId,
      updatedAt: occurredAt,
    },
    select: { updatedAt: true },
  });
  const activity = await transaction.activity.create({
    data: {
      workspaceId: context.workspaceId,
      leadId: lead.id,
      type: "STAGE_CHANGE",
      direction: "INTERNAL",
      result: "INFORMATION",
      subject: input.managerCorrection
        ? `Correção gerencial de etapa: ${target.name}`
        : `Etapa alterada: ${target.name}`,
      description: input.reason,
      occurredAt,
      nextActionAt: nextTask?.dueAt ?? null,
      nextActionDescription: nextTask?.title ?? null,
      previousValues: {
        stageId: lead.currentStage.id,
        stageCode: lead.currentStage.leadStageCode,
        stageName: lead.currentStage.name,
        status: lead.status,
      },
      newValues: {
        stageId: target.id,
        stageCode: target.leadStageCode,
        stageName: target.name,
        status,
        disqualificationReasonId: disqualificationReason?.id ?? null,
        managerCorrection: input.managerCorrection,
      },
      createdByActorId: context.actorId,
      updatedByActorId: context.actorId,
      createdAt: occurredAt,
      updatedAt: occurredAt,
    },
    select: { id: true },
  });
  const transitionActor = await transaction.actor.findFirst({
    where: { id: context.actorId, workspaceId: context.workspaceId },
    select: { userId: true },
  });
  const performedByMember = transitionActor?.userId
    ? await transaction.workspaceMember.findFirst({
        where: {
          workspaceId: context.workspaceId,
          userId: transitionActor.userId,
          deletedAt: null,
        },
        select: { id: true },
      })
    : null;
  const executionMode = input.origin === "AUTOMATION" || input.origin === "SYSTEM"
    ? "AUTOMATION" as const
    : "MANUAL" as const;
  await recordCommercialMetricFactInTransaction(transaction, {
    workspaceId: context.workspaceId,
    eventKey: `stage-history:${currentHistory.id}:exited:v1`,
    eventType: "STAGE_EXITED",
    occurredAt,
    sourceEntityType: "StageHistory",
    sourceEntityId: currentHistory.id,
    leadId: lead.id,
    activityId: activity.id,
    pipelineId: lead.pipelineId,
    stageId: lead.currentStage.id,
    fromStageId: lead.currentStage.id,
    toStageId: target.id,
    creditedMemberId: lead.ownerMemberId,
    performedByMemberId: performedByMember?.id ?? null,
    leadOwnerMemberIdAtEvent: lead.ownerMemberId,
    result: input.managerCorrection ? "MANAGER_CORRECTION" : "TRANSITION",
    executionMode,
  });
  await recordCommercialMetricFactInTransaction(transaction, {
    workspaceId: context.workspaceId,
    eventKey: `stage-history:${enteredHistory.id}:entered:v1`,
    eventType: "STAGE_ENTERED",
    occurredAt,
    sourceEntityType: "StageHistory",
    sourceEntityId: enteredHistory.id,
    leadId: lead.id,
    activityId: activity.id,
    pipelineId: lead.pipelineId,
    stageId: target.id,
    fromStageId: lead.currentStage.id,
    toStageId: target.id,
    creditedMemberId: lead.ownerMemberId,
    performedByMemberId: performedByMember?.id ?? null,
    leadOwnerMemberIdAtEvent: lead.ownerMemberId,
    result: input.managerCorrection ? "MANAGER_CORRECTION" : "TRANSITION",
    executionMode,
  });
  if (lead.pipeline.name === ADVERTISING_PIPELINE_NAME) {
    await queueAdvertisingStageMetaConversion(transaction, {
      workspaceId: context.workspaceId, actorId: context.actorId, leadId: lead.id,
      contactId: lead.contactId, stageCode: target.leadStageCode, stageHistoryId: enteredHistory.id, occurredAt,
    });
  }
  if (target.leadStageCode === "MEETING_SCHEDULED" && input.origin !== "MEETING") {
    const bookingMemberId = performedByMember?.id ?? (lead.pipeline.name === "Anúncios" ? null : lead.ownerMemberId);
    await recordCommercialMetricFactInTransaction(transaction, {
      workspaceId: context.workspaceId,
      eventKey: `stage-history:${enteredHistory.id}:meeting-scheduled:v1`,
      eventType: "MEETING_SCHEDULED",
      occurredAt,
      sourceEntityType: "StageHistory",
      sourceEntityId: enteredHistory.id,
      leadId: lead.id,
      activityId: activity.id,
      pipelineId: lead.pipelineId,
      stageId: target.id,
      fromStageId: lead.currentStage.id,
      toStageId: target.id,
      creditedMemberId: bookingMemberId,
      performedByMemberId: performedByMember?.id ?? null,
      bookedByMemberId: bookingMemberId,
      leadOwnerMemberIdAtEvent: lead.ownerMemberId,
      ...(lead.pipeline.name === ADVERTISING_PIPELINE_NAME ? { meetingOwnerMemberIdAtEvent: lead.ownerMemberId } : {}),
      result: input.managerCorrection ? "MANAGER_CORRECTION" : "STAGE_TRANSITION",
      executionMode,
      safeMetadata: { bookingBasis: "meeting_scheduled_stage_entry" },
    });
  }
  if (lead.pipeline.name === ADVERTISING_PIPELINE_NAME && ["PIPELINE_BOARD", "PIPELINE_LIST", "LEAD_CARD"].includes(input.origin)
    && (target.leadStageCode === "MEETING_COMPLETED" || target.leadStageCode === "MEETING_NO_SHOW")) {
    await recordStageMeetingOutcomeInTransaction(transaction, {
      workspaceId: context.workspaceId, leadId: lead.id, pipelineId: lead.pipelineId, stageId: target.id, stageHistoryId: enteredHistory.id,
      activityId: activity.id, occurredAt, eventType: target.leadStageCode, ownerMemberId: lead.ownerMemberId,
      performedByMemberId: performedByMember?.id ?? null, reason: input.reason,
    });
  }
  if (target.leadStageCode === "QUALIFIED" || target.leadStageCode === "DISQUALIFIED") {
    await recordCommercialMetricFactInTransaction(transaction, {
      workspaceId: context.workspaceId,
      eventKey: `stage-history:${enteredHistory.id}:${target.leadStageCode.toLowerCase()}:v1`,
      eventType: target.leadStageCode === "QUALIFIED" ? "LEAD_QUALIFIED" : "LEAD_DISQUALIFIED",
      occurredAt,
      sourceEntityType: "StageHistory",
      sourceEntityId: enteredHistory.id,
      leadId: lead.id,
      activityId: activity.id,
      pipelineId: lead.pipelineId,
      stageId: target.id,
      creditedMemberId: lead.ownerMemberId,
      leadOwnerMemberIdAtEvent: lead.ownerMemberId,
      executionMode: input.origin === "AUTOMATION" || input.origin === "SYSTEM" ? "AUTOMATION" : "MANUAL",
    });
  }
  for (const taskId of cancelledTaskIds) {
    await recordCommercialMetricFactInTransaction(transaction, {
      workspaceId: context.workspaceId,
      eventKey: `task:${taskId}:cancelled:stage:${enteredHistory.id}:v1`,
      eventType: "TASK_CANCELLED",
      occurredAt,
      sourceEntityType: "Task",
      sourceEntityId: taskId,
      leadId: lead.id,
      taskId,
      creditedMemberId: lead.ownerMemberId,
      leadOwnerMemberIdAtEvent: lead.ownerMemberId,
      result: target.leadStageCode === "CLIENT" ? "LEAD_CONVERTED" : "LEAD_DISQUALIFIED",
      executionMode: "SYSTEM",
    });
  }
  const dealResult = input.deal && dealTimeZone && isDealStageCode(target.leadStageCode)
    ? await applyLeadDealInTransaction(transaction, context, {
        leadId: lead.id,
        stageCode: target.leadStageCode,
        stageName: target.name,
        deal: input.deal,
        timeZone: dealTimeZone,
        occurredAt,
        performedByMemberId: performedByMember?.id ?? null,
      })
    : null;
  await transaction.auditLog.create({
    data: {
      workspaceId: context.workspaceId,
      actorId: context.actorId,
      action: input.managerCorrection ? "lead.stage.manager_corrected" : "lead.stage.transitioned",
      entityType: "Lead",
      entityId: lead.id,
      occurredAt,
      changes: {
        fromStageId: lead.currentStage.id,
        fromStageCode: lead.currentStage.leadStageCode,
        ...(advertisingSchedulingPolicy ? { schedulingPolicy: advertisingSchedulingPolicy } : {}),
        toStageId: target.id,
        toStageCode: target.leadStageCode,
        fromStatus: lead.status,
        toStatus: status,
        reason: input.reason,
        disqualificationReasonId: disqualificationReason?.id ?? null,
        cancelledTaskIds,
        activityId: activity.id,
        ...(dealResult ? { dealReturnTaskId: dealResult.returnTaskId } : {}),
      },
      metadata: {
        origin: input.origin,
        managerCorrection: input.managerCorrection,
      },
    },
  });
  return Object.freeze({
    leadId: lead.id,
    fromStageId: lead.currentStage.id,
    toStageId: target.id,
    toStageCode: target.leadStageCode,
    status,
    updatedAt: dealResult?.updatedAt ?? updated.updatedAt.toISOString(),
    occurredAt: occurredAt.toISOString(),
    cancelledTaskIds,
    deal: dealResult,
  });
}

export async function syncActiveProspectingCommercialStageInTransaction(
  transaction: Prisma.TransactionClient,
  context: Pick<AuthenticatedContext, "workspaceId" | "actorId">,
  input: Readonly<{
    leadId: string;
    targetCode: "PROPOSAL" | "CLIENT";
    reason: string;
    commercialEvent: "PROPOSAL_REGISTERED" | "SALE_WON";
  }>,
  occurredAt: Date,
) {
  const lead = await transaction.lead.findFirst({
    where: { id: input.leadId, workspaceId: context.workspaceId, deletedAt: null },
    select: { id: true, currentStageId: true, currentStage: { select: { leadStageCode: true } }, pipeline: { select: { id: true, name: true } } },
  });
  if (!lead || !isProspectingOperationPipelineName(lead.pipeline.name)) {
    return Object.freeze({ synced: false as const });
  }
  // Uma nova proposta registrada não deve tirar da negociação um lead que já avançou.
  if (input.targetCode === "PROPOSAL" && lead.currentStage.leadStageCode === "NEGOTIATION") {
    return Object.freeze({ synced: false as const });
  }
  const target = await transaction.pipelineStage.findFirst({
    where: {
      workspaceId: context.workspaceId,
      pipelineId: lead.pipeline.id,
      leadStageCode: input.targetCode,
      deletedAt: null,
    },
    select: { id: true },
  });
  if (!target) {
    conflict("PIPELINE_CONFIGURATION_INVALID", `A etapa ${input.targetCode} não está configurada no pipeline ${lead.pipeline.name}.`);
  }
  if (target.id === lead.currentStageId) return Object.freeze({ synced: false as const });
  const result = await transitionLeadStageInTransaction(transaction, context, {
    leadId: lead.id,
    targetStageId: target.id,
    reason: input.reason,
    origin: "OPPORTUNITY_CARD",
    managerCorrection: false,
    confirmed: true,
    commercialEvent: input.commercialEvent,
  }, occurredAt);
  return Object.freeze({ synced: true as const, result });
}

export function createPreSalesPipelineService(options: PreSalesPipelineServiceOptions) {
  async function getPipeline(workspaceId: string, pipelineId = "") {
    const pipeline = await options.database.pipeline.findFirst({
      where: {
        workspaceId,
        entityType: "LEAD",
        deletedAt: null,
        ...(pipelineId ? { id: pipelineId } : { isDefault: true }),
      },
      include: {
        stages: {
          where: { deletedAt: null },
          orderBy: [{ position: "asc" }, { id: "asc" }],
        },
      },
    });
    if (!pipeline) notFound(pipelineId ? "Pipeline de pré-vendas não encontrado." : "Pipeline padrão de pré-vendas não encontrado.");
    assertCompleteLeadStages(pipeline.name, pipeline.stages);
    return pipeline;
  }

  async function getLeadForAuthorization(workspaceId: string, leadId: string) {
    const lead = await options.database.lead.findFirst({
      where: { id: leadId, workspaceId, deletedAt: null },
      select: {
        id: true,
        pipelineId: true,
        ownerMemberId: true,
        queueId: true,
        routingQueue: { select: { teamId: true } },
        queue: { select: { teamId: true } },
      },
    });
    if (!lead) notFound("Lead não encontrado.");
    return lead;
  }

  async function capabilities(context: AuthenticatedContext, resource: ResourceScope) {
    const [write, correct] = await Promise.all([
      options.authorization.authorize(context, PermissionKeys.LEADS_WRITE, resource),
      options.authorization.authorize(context, PermissionKeys.LEADS_ASSIGN, resource),
    ]);
    return { canWrite: write.allowed, canCorrect: correct.allowed };
  }

  async function getLeadState(
    context: AuthenticatedContext,
    payload: unknown,
  ): Promise<LeadPipelineState> {
    const parsed = leadStateSchema.safeParse(payload);
    if (!parsed.success) invalidInput(parsed.error);
    const leadForAuth = await getLeadForAuthorization(context.workspaceId, parsed.data.leadId);
    const resource = resourceForLead(context.workspaceId, leadForAuth);
    await options.authorization.assertAuthorized(context, PermissionKeys.LEADS_READ, resource);
    const [pipeline, lead, permission, reasons] = await Promise.all([
      getPipeline(context.workspaceId, leadForAuth.pipelineId),
      options.database.lead.findUniqueOrThrow({
        where: { id: leadForAuth.id },
        include: {
          currentStage: true,
          tags: acquisitionTagSelection,
          tasks: {
            where: activeTaskWhere(context.workspaceId, leadForAuth.id),
            orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
            take: 1,
            select: { id: true },
          },
          pactoRevisions: {
            where: { kind: "VALIDATED" },
            orderBy: [{ revisionNumber: "desc" }, { id: "desc" }],
            take: 1,
            select: { isQualificationReady: true },
          },
          stageHistory: {
            where: { exitedAt: null },
            orderBy: [{ enteredAt: "desc" }, { id: "desc" }],
            take: 1,
            select: { enteredAt: true },
          },
        },
      }),
      capabilities(context, resource),
      options.database.disqualificationReason.findMany({
        where: { workspaceId: context.workspaceId, active: true, deletedAt: null },
        orderBy: [{ position: "asc" }, { name: "asc" }],
        select: { id: true, name: true },
      }),
    ]);
    if (!isLeadStageCode(lead.currentStage.leadStageCode)) {
      conflict("PIPELINE_CONFIGURATION_INVALID", "A etapa atual não possui código operacional de pré-vendas.");
    }
    const hasNextAction = lead.tasks.length > 0;
    const pactoReady = lead.pactoRevisions[0]?.isQualificationReady ?? false;
    const dealReturnTask = await options.database.task.findFirst({
      where: {
        ...activeTaskWhere(context.workspaceId, lead.id),
        sourceKey: { startsWith: dealReturnTaskSourcePrefix(lead.id) },
      },
      orderBy: [{ dueAt: "asc" }, { id: "asc" }],
      select: { dueAt: true },
    });
    const formResponses = pipeline.name === ADVERTISING_PIPELINE_NAME
      ? (await responsesByLead(options.database, context.workspaceId, [lead.id])).get(lead.id) ?? []
      : [];
    return Object.freeze({
      leadId: lead.id,
      pipelineName: pipeline.name,
      formResponses,
      formCompletionTag: resolveLeadFormCompletionTag(lead.tags),
      formBudgetTag: resolveLeadFormBudgetTag(lead.tags),
      currentStageId: lead.currentStage.id,
      currentStageCode: lead.currentStage.leadStageCode,
      currentStageName: lead.currentStage.name,
      stageEnteredAt: (lead.stageHistory[0]?.enteredAt ?? lead.createdAt).toISOString(),
      updatedAt: lead.updatedAt.toISOString(),
      hasNextAction,
      pactoReady,
      deal: {
        valueCents: lead.dealValueCents?.toString() ?? null,
        expectedCloseAt: lead.dealExpectedCloseAt?.toISOString() ?? null,
        summary: lead.dealSummary,
        returnAt: dealReturnTask?.dueAt.toISOString() ?? null,
        updatedAt: lead.dealUpdatedAt?.toISOString() ?? null,
      },
      ...permission,
      disqualificationReasons: reasons,
      transitions: transitionOptions(pipeline.stages, lead.currentStage.leadStageCode, pipeline.name),
    });
  }

  async function getScreen(
    context: AuthenticatedContext,
    payload: unknown,
  ): Promise<PreSalesPipelineScreen> {
    const parsed = screenQuerySchema.safeParse(payload);
    if (!parsed.success) invalidInput(parsed.error);
    if (parsed.data.responsible) {
      const [kind, id, extra] = parsed.data.responsible.split(":");
      if (extra || (kind !== "member" && kind !== "queue") || !z.string().uuid().safeParse(id).success) {
        invalidInput("Responsável inválido.");
      }
    }
    const [scope, pipeline, workspace] = await Promise.all([
      resolveLeadVisibilityScope(
        options.database,
        options.authorization,
        context,
        PermissionKeys.LEADS_READ,
      ),
      getPipeline(context.workspaceId, parsed.data.pipelineId),
      options.database.workspace.findUniqueOrThrow({ where: { id: context.workspaceId }, select: { timeZone: true } }),
    ]);
    const visibility = leadVisibilityWhere(context, scope);
    const phoneTypeLeadIds = parsed.data.phoneType === "ALL"
      ? null
      : await leadIdsByPhoneType(options.database, {
          workspaceId: context.workspaceId,
          pipelineId: pipeline.id,
          phoneType: parsed.data.phoneType,
        });
    const genderLeadIds = parsed.data.gender === "ALL"
      ? null
      : await leadIdsByGender(options.database, {
          workspaceId: context.workspaceId,
          gender: parsed.data.gender,
        });
    const responsibleFilter: Prisma.LeadWhereInput = parsed.data.responsible.startsWith("member:")
      ? { ownerMemberId: parsed.data.responsible.slice(7) }
      : parsed.data.responsible.startsWith("queue:")
        ? { queueId: parsed.data.responsible.slice(6) }
        : {};
    const searchFilter = pipelineLeadSearchFilter(parsed.data.q);
    const priorityFilter: Prisma.LeadWhereInput = parsed.data.priority === "ALL"
      ? {}
      : { currentScore: { leadScore: { priorityBandCode: parsed.data.priority } } };
    const phoneTypeFilter: Prisma.LeadWhereInput = phoneTypeLeadIds === null ? {} : { id: { in: phoneTypeLeadIds } };
    const genderFilter: Prisma.LeadWhereInput = genderLeadIds === null ? {} : { id: { in: genderLeadIds } };
    const quizFilter: Prisma.LeadWhereInput = parsed.data.quizId === "ALL" ? {} : { submissions: { some: { workspaceId: context.workspaceId, formIdentifier: `site-${parsed.data.quizId}`, rawPayload: { path: ["quizResponse", "quiz", "id"], equals: parsed.data.quizId } } } };
    const stateFilter: Prisma.LeadWhereInput = parsed.data.stateCode ? { stateCode: parsed.data.stateCode } : {};
    const arrivalFilter = await pipelineArrivalWhere(options.database, { workspaceId: context.workspaceId, pipelineId: pipeline.id, filters: parsed.data, now: options.now(), timeZone: workspace.timeZone });
    const baseWhere: Prisma.LeadWhereInput = {
      workspaceId: context.workspaceId,
      pipelineId: pipeline.id,
      deletedAt: null,
      AND: [visibility, responsibleFilter, searchFilter, priorityFilter, phoneTypeFilter, genderFilter, stateFilter, arrivalFilter, quizFilter],
    };
    const cardLimitPerStage = 12;
    const pipelineResource: ResourceScope = {
      workspaceId: context.workspaceId,
      resourceType: "LeadPipeline",
      memberId: context.memberId,
    };
    const now = options.now();
    const historySince = new Date(now.getTime() - conversionPeriodDays * 86_400_000);
    const [groupedCounts, write, correct, ownerRefs, queueRefs, stateRows, stageRows, healthRows, transitionRows] = await Promise.all([
      options.database.lead.groupBy({ by: ["currentStageId"], where: baseWhere, _count: { _all: true } }),
      options.authorization.authorize(context, PermissionKeys.LEADS_WRITE, pipelineResource),
      options.authorization.authorize(context, PermissionKeys.LEADS_ASSIGN, pipelineResource),
      options.database.lead.findMany({ where: { ...baseWhere, ownerMemberId: { not: null } }, distinct: ["ownerMemberId"], select: { ownerMemberId: true } }),
      options.database.lead.findMany({ where: { ...baseWhere, queueId: { not: null } }, distinct: ["queueId"], select: { queueId: true } }),
      options.database.lead.findMany({
        where: {
          workspaceId: context.workspaceId,
          pipelineId: pipeline.id,
          deletedAt: null,
          stateCode: { not: null },
          AND: [visibility],
        },
        distinct: ["stateCode"],
        orderBy: { stateCode: "asc" },
        select: { stateCode: true },
      }),
      Promise.all(pipeline.stages.map(async (stage) => {
        if (!isLeadStageCode(stage.leadStageCode)) return [];
        if (parsed.data.stageCode !== "ALL" && parsed.data.stageCode !== stage.leadStageCode) return [];
        return orderedStageCardRows(options.database, {
          workspaceId: context.workspaceId,
          pipelineId: pipeline.id,
          stageId: stage.id,
          leadWhere: { ...baseWhere, currentStageId: stage.id },
          take: cardLimitPerStage,
        });
      })),
      options.database.lead.findMany({
        where: baseWhere,
        select: {
          id: true,
          currentStageId: true,
          createdAt: true,
          lastActivityAt: true,
          stageHistory: { where: { exitedAt: null }, orderBy: { enteredAt: "desc" }, take: 1, select: { enteredAt: true } },
          tasks: { where: { status: { in: ["OPEN", "IN_PROGRESS"] }, deletedAt: null }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: 1, select: { dueAt: true } },
        },
      }),
      options.database.stageHistory.findMany({
        where: { workspaceId: context.workspaceId, pipelineId: pipeline.id, leadId: { not: null }, enteredAt: { gte: historySince }, lead: baseWhere },
        orderBy: [{ leadId: "asc" }, { enteredAt: "asc" }, { id: "asc" }],
        select: { leadId: true, stageId: true, enteredAt: true, exitedAt: true },
      }),
    ]);
    const cardRows = stageRows.flat();
    const [members, queues, formResponses] = await Promise.all([
      options.database.workspaceMember.findMany({
        where: { workspaceId: context.workspaceId, id: { in: ownerRefs.flatMap((item) => item.ownerMemberId ? [item.ownerMemberId] : []) }, deletedAt: null },
        orderBy: { user: { displayName: "asc" } },
        select: { id: true, user: { select: { displayName: true } } },
      }),
      options.database.queue.findMany({
        where: { workspaceId: context.workspaceId, id: { in: queueRefs.flatMap((item) => item.queueId ? [item.queueId] : []) }, deletedAt: null },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      pipeline.name === ADVERTISING_PIPELINE_NAME
        ? responsesByLead(options.database, context.workspaceId, cardRows.map((lead) => lead.id))
        : Promise.resolve(new Map()),
    ]);
    const counts = new Map(groupedCounts.map((item) => [item.currentStageId, item._count._all]));
    const rowsByStage = new Map(pipeline.stages.map((stage, index) => [stage.id, stageRows[index] ?? []]));
    const columns = pipeline.stages.flatMap((stage) => {
      if (!isLeadStageCode(stage.leadStageCode)) return [];
      const stageCode = stage.leadStageCode;
      const rows = rowsByStage.get(stage.id) ?? [];
      const leads: LeadPipelineCard[] = rows.map((lead) => toPipelineCard(lead, stage.name, formResponses.get(lead.id) ?? []));
      const stageHealthRows = healthRows.filter((lead) => lead.currentStageId === stage.id);
      const expectedLimit = expectedStageHours[stageCode] ?? null;
      const today = workspaceDayRange(workspaceDateAt(now, workspace.timeZone), workspace.timeZone);
      const durations = stageHealthRows.map((lead) => Math.max(0, now.getTime() - (lead.stageHistory[0]?.enteredAt ?? lead.createdAt).getTime()) / 3_600_000);
      const stageIndex = pipeline.stages.findIndex((candidate) => candidate.id === stage.id);
      const nextStageId = pipeline.stages[stageIndex + 1]?.id ?? null;
      const exits = transitionRows.filter((row) => row.stageId === stage.id && row.exitedAt !== null);
      const nextByEntry = new Map(transitionRows.map((row, index) => [`${row.leadId}:${row.enteredAt.toISOString()}`, transitionRows[index + 1] ?? null]));
      const converted = exits.filter((row) => {
        const next = nextByEntry.get(`${row.leadId}:${row.enteredAt.toISOString()}`);
        return Boolean(nextStageId && next?.leadId === row.leadId && next.stageId === nextStageId);
      }).length;
      return [{
        id: stage.id,
        code: stageCode,
        name: stage.name,
        position: stage.position,
        count: counts.get(stage.id) ?? 0,
        displayedCount: leads.length,
        health: {
          stalled: stageHealthRows.filter((lead) => Math.max(lead.lastActivityAt.getTime(), (lead.stageHistory[0]?.enteredAt ?? lead.createdAt).getTime()) < now.getTime() - staleHours * 3_600_000).length,
          averageHoursInStage: durations.length ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length) : 0,
          conversionToNextPercent: exits.length ? Math.round((converted / exits.length) * 1_000) / 10 : null,
          withoutTask: stageHealthRows.filter((lead) => lead.tasks.length === 0).length,
          withoutRecentContact: stageHealthRows.filter((lead) => lead.lastActivityAt.getTime() < now.getTime() - staleHours * 3_600_000).length,
          aboveExpectedLimit: expectedLimit === null ? 0 : durations.filter((hours) => hours > expectedLimit).length,
          actionDueToday: stageHealthRows.filter((lead) => lead.tasks[0] && lead.tasks[0].dueAt >= today.start && lead.tasks[0].dueAt < today.end).length,
          expectedLimitHours: expectedLimit,
          conversionPeriodDays,
        },
        leads,
      }];
    });
    return Object.freeze({
      generatedAt: options.now().toISOString(),
      timeZone: workspace.timeZone,
      pipelineId: pipeline.id,
      pipelineName: pipeline.name,
      cardLimitPerStage,
      filters: parsed.data,
      responsibleOptions: [
        ...members.map((member) => ({ value: `member:${member.id}`, label: member.user.displayName })),
        ...queues.map((queue) => ({ value: `queue:${queue.id}`, label: queue.name })),
      ],
      stateOptions: [...new Set(stateRows.flatMap((item) => item.stateCode ? [item.stateCode.toUpperCase()] : []))].sort(),
      stages: columns,
      canWrite: write.allowed,
      canCorrect: correct.allowed,
    });
  }

  async function getStagePage(
    context: AuthenticatedContext,
    payload: unknown,
  ): Promise<LeadPipelineStagePage> {
    const parsed = stagePageSchema.safeParse(payload);
    if (!parsed.success) invalidInput(parsed.error);
    if (parsed.data.responsible) {
      const [kind, id, extra] = parsed.data.responsible.split(":");
      if (extra || (kind !== "member" && kind !== "queue") || !z.string().uuid().safeParse(id).success) invalidInput("Responsável inválido.");
    }
    const [scope, pipeline, workspace] = await Promise.all([
      resolveLeadVisibilityScope(options.database, options.authorization, context, PermissionKeys.LEADS_READ),
      getPipeline(context.workspaceId, parsed.data.pipelineId),
      options.database.workspace.findUniqueOrThrow({ where: { id: context.workspaceId }, select: { timeZone: true } }),
    ]);
    const stage = pipeline.stages.find((item) => item.id === parsed.data.stageId && isLeadStageCode(item.leadStageCode));
    if (!stage) notFound("Etapa do pipeline não encontrada.");
    const responsibleFilter: Prisma.LeadWhereInput = parsed.data.responsible.startsWith("member:")
      ? { ownerMemberId: parsed.data.responsible.slice(7) }
      : parsed.data.responsible.startsWith("queue:")
        ? { queueId: parsed.data.responsible.slice(6) }
        : {};
    const searchFilter = pipelineLeadSearchFilter(parsed.data.q);
    const priorityFilter: Prisma.LeadWhereInput = parsed.data.priority === "ALL" ? {} : { currentScore: { leadScore: { priorityBandCode: parsed.data.priority } } };
    const phoneTypeLeadIds = parsed.data.phoneType === "ALL"
      ? null
      : await leadIdsByPhoneType(options.database, {
          workspaceId: context.workspaceId,
          pipelineId: pipeline.id,
          phoneType: parsed.data.phoneType,
        });
    const phoneTypeFilter: Prisma.LeadWhereInput = phoneTypeLeadIds === null ? {} : { id: { in: phoneTypeLeadIds } };
    const genderLeadIds = parsed.data.gender === "ALL"
      ? null
      : await leadIdsByGender(options.database, {
          workspaceId: context.workspaceId,
          gender: parsed.data.gender,
        });
    const genderFilter: Prisma.LeadWhereInput = genderLeadIds === null ? {} : { id: { in: genderLeadIds } };
    const quizFilter: Prisma.LeadWhereInput = parsed.data.quizId === "ALL" ? {} : { submissions: { some: { workspaceId: context.workspaceId, formIdentifier: `site-${parsed.data.quizId}`, rawPayload: { path: ["quizResponse", "quiz", "id"], equals: parsed.data.quizId } } } };
    const stateFilter: Prisma.LeadWhereInput = parsed.data.stateCode ? { stateCode: parsed.data.stateCode } : {};
    const arrivalFilter = await pipelineArrivalWhere(options.database, { workspaceId: context.workspaceId, pipelineId: pipeline.id, filters: parsed.data, now: options.now(), timeZone: workspace.timeZone });
    const where: Prisma.LeadWhereInput = {
      workspaceId: context.workspaceId,
      pipelineId: pipeline.id,
      currentStageId: stage.id,
      deletedAt: null,
      AND: [leadVisibilityWhere(context, scope), responsibleFilter, searchFilter, priorityFilter, phoneTypeFilter, genderFilter, stateFilter, arrivalFilter, quizFilter],
    };
    const [total, rows] = await Promise.all([
      options.database.lead.count({ where }),
      orderedStageCardRows(options.database, {
        workspaceId: context.workspaceId,
        pipelineId: pipeline.id,
        stageId: stage.id,
        leadWhere: where,
        skip: parsed.data.offset,
        take: parsed.data.limit,
      }),
    ]);
    const formResponses = pipeline.name === ADVERTISING_PIPELINE_NAME
      ? await responsesByLead(options.database, context.workspaceId, rows.map((lead) => lead.id))
      : new Map();
    return Object.freeze({
      stageId: stage.id,
      offset: parsed.data.offset,
      limit: parsed.data.limit,
      total,
      hasMore: parsed.data.offset + rows.length < total,
      leads: rows.map((lead) => toPipelineCard(lead, stage.name, formResponses.get(lead.id) ?? [])),
    });
  }

  async function transition(context: AuthenticatedContext, payload: unknown) {
    const parsed = transitionSchema.safeParse(payload);
    if (!parsed.success) invalidInput(parsed.error);
    const leadForAuth = await getLeadForAuthorization(context.workspaceId, parsed.data.leadId);
    const resource = resourceForLead(context.workspaceId, leadForAuth);
    await options.authorization.assertAuthorized(context, PermissionKeys.LEADS_WRITE, resource);
    if (parsed.data.managerCorrection) {
      await options.authorization.assertAuthorized(context, PermissionKeys.LEADS_ASSIGN, resource);
    }

    const target = await options.database.pipelineStage.findFirst({ where: { workspaceId: context.workspaceId, id: parsed.data.targetStageId, pipeline: { name: ADVERTISING_PIPELINE_NAME }, leadStageCode: { in: ["MEETING_COMPLETED", "MEETING_NO_SHOW"] }, deletedAt: null } });
    if (target) {
      const { meeting } = await findLeadMeetingCycle(options.database, context.workspaceId, parsed.data.leadId, options.now());
      const desired = target.leadStageCode === "MEETING_COMPLETED" ? "COMPLETED" : "NO_SHOW";
      if (meeting && meeting.status !== desired) {
        const { createMeetingService } = await import("@/modules/meetings/application/meeting-service");
        return createMeetingService(options).recordPipelineOutcome(context, {
          meetingId: meeting.id, expectedRevision: meeting.revision, targetStageId: target.id, expectedLeadUpdatedAt: parsed.data.expectedUpdatedAt,
          status: desired, reason: parsed.data.reason, managerCorrection: parsed.data.managerCorrection,
        });
      }
    }

    const result = await options.database.$transaction(async (transaction) => {
      const result = await transitionLeadStageInTransaction(
        transaction,
        context,
        {
          leadId: parsed.data.leadId,
          targetStageId: parsed.data.targetStageId,
          expectedUpdatedAt: parsed.data.expectedUpdatedAt,
          reason: parsed.data.reason,
          origin: parsed.data.origin,
          managerCorrection: parsed.data.managerCorrection,
          confirmed: parsed.data.confirmed,
          ...(parsed.data.disqualificationReasonId !== undefined
            ? { disqualificationReasonId: parsed.data.disqualificationReasonId }
            : {}),
          ...(parsed.data.deal !== undefined && parsed.data.deal !== null
            ? { deal: parseLeadDealInput(parsed.data.deal) }
            : {}),
        },
        options.now(),
      );
      await options.beforeCommit?.();
      return result;
    });
    if (result.toStageCode === "QUALIFIED" && options.automationPublisher) {
      try {
        await options.database.$transaction((transaction) =>
          publishLeadQualifiedInTransaction(transaction, options.automationPublisher!, {
            workspaceId: context.workspaceId,
            leadId: result.leadId,
            occurredAt: new Date(result.occurredAt),
            actorId: context.actorId,
          }),
        );
      } catch {
        // A automação é opcional e nunca desfaz uma movimentação concluída.
      }
    }
    return result;
  }

  async function updateDeal(context: AuthenticatedContext, payload: unknown) {
    const parsed = updateDealSchema.safeParse(payload);
    if (!parsed.success) invalidInput(parsed.error);
    const deal = parseLeadDealInput(parsed.data.deal);
    const leadForAuth = await getLeadForAuthorization(context.workspaceId, parsed.data.leadId);
    const resource = resourceForLead(context.workspaceId, leadForAuth);
    await options.authorization.assertAuthorized(context, PermissionKeys.LEADS_WRITE, resource);
    return options.database.$transaction(async (transaction) => {
      await lockLead(transaction, context.workspaceId, leadForAuth.id);
      const lead = await transaction.lead.findFirstOrThrow({
        where: { id: leadForAuth.id, workspaceId: context.workspaceId, deletedAt: null },
        select: { id: true, updatedAt: true, currentStage: { select: { name: true, leadStageCode: true } } },
      });
      if (parsed.data.expectedUpdatedAt && lead.updatedAt.getTime() !== parsed.data.expectedUpdatedAt.getTime()) {
        conflict("LEAD_VERSION_CONFLICT", "Este lead mudou. Recarregue antes de atualizar a negociação.");
      }
      const stageCode = lead.currentStage.leadStageCode;
      if (!isDealStageCode(stageCode)) {
        conflict("DEAL_STAGE_REQUIRED", "Atualize a negociação apenas de leads em Proposta ou Em negociação.");
      }
      const workspace = await transaction.workspace.findUniqueOrThrow({ where: { id: context.workspaceId }, select: { timeZone: true } });
      const actor = await transaction.actor.findFirst({ where: { id: context.actorId, workspaceId: context.workspaceId }, select: { userId: true } });
      const member = actor?.userId
        ? await transaction.workspaceMember.findFirst({ where: { workspaceId: context.workspaceId, userId: actor.userId, deletedAt: null }, select: { id: true } })
        : null;
      const now = options.now();
      const result = await applyLeadDealInTransaction(transaction, context, {
        leadId: lead.id,
        stageCode,
        stageName: lead.currentStage.name,
        deal,
        timeZone: workspace.timeZone,
        occurredAt: now > lead.updatedAt ? now : new Date(lead.updatedAt.getTime() + 1),
        performedByMemberId: member?.id ?? null,
      });
      await options.beforeCommit?.();
      return result;
    });
  }

  return Object.freeze({ getScreen, getStagePage, getLeadState, transition, updateDeal });
}

let service: ReturnType<typeof createPreSalesPipelineService> | undefined;

export function getPreSalesPipelineService() {
  service ??= createPreSalesPipelineService({
    database: getDatabaseClient(),
    authorization: getAuthorizationService(),
    now: () => new Date(),
    automationPublisher: getAutomationEngineService(),
  });
  return service;
}
