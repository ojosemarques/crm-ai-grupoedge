import { randomUUID } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { recordCommercialMetricFactInTransaction } from "@/modules/metrics/application/commercial-metric-fact-writer";
import {
  DEAL_RETURN_MAX_DAYS_AHEAD,
  dealReturnTaskSourceKey,
  dealReturnTaskSourcePrefix,
  dealReturnTaskTitle,
  formatDealMoney,
  leadDealInputSchema,
  type DealStageCode,
  type LeadDealInput,
} from "@/modules/pipelines/domain/lead-deal";
import { ApplicationError } from "@/shared/core/errors/application-error";
import {
  parseWorkspaceLocalDateTime,
  workspaceDateAt,
  workspaceDayRange,
} from "@/shared/core/time/workspace-time";

function invalidInput(message: string): never {
  throw new ApplicationError(message, { code: "INVALID_INPUT", statusCode: 400, expose: true });
}

export function parseLeadDealInput(payload: unknown): LeadDealInput {
  const parsed = leadDealInputSchema.safeParse(payload);
  if (!parsed.success) invalidInput(parsed.error.issues.map((issue) => issue.message).join(" "));
  return parsed.data;
}

function parseLocal(value: string, timeZone: string, message: string): Date {
  try {
    return parseWorkspaceLocalDateTime(value, timeZone);
  } catch {
    invalidInput(message);
  }
}

/** Converte e valida as datas informadas no horário do workspace. */
export function resolveLeadDealDates(
  deal: LeadDealInput,
  timeZone: string,
  now: Date,
): Readonly<{ returnAt: Date; expectedCloseAt: Date | null }> {
  const today = workspaceDayRange(workspaceDateAt(now, timeZone), timeZone);
  const returnAt = parseLocal(deal.returnAt, timeZone, "Data de retorno inválida.");
  if (returnAt < today.start) invalidInput("A data de retorno não pode estar no passado.");
  if (returnAt.getTime() > now.getTime() + DEAL_RETURN_MAX_DAYS_AHEAD * 86_400_000) {
    invalidInput("A data de retorno precisa estar dentro dos próximos 12 meses.");
  }
  const expectedCloseAt = deal.expectedCloseDate
    ? parseLocal(`${deal.expectedCloseDate}T12:00`, timeZone, "Previsão de fechamento inválida.")
    : null;
  if (expectedCloseAt && expectedCloseAt < today.start) {
    invalidInput("A previsão de fechamento não pode estar no passado.");
  }
  return { returnAt, expectedCloseAt };
}

/**
 * Registra os dados da negociação do lead: valor previsto, previsão de fechamento, resumo
 * e a data de retorno como tarefa de follow-up (que alimenta a próxima ação do lead).
 * Retornos anteriores agendados por este fluxo são substituídos pelo novo.
 */
export async function applyLeadDealInTransaction(
  transaction: Prisma.TransactionClient,
  context: Pick<AuthenticatedContext, "workspaceId" | "actorId">,
  input: Readonly<{
    leadId: string;
    stageCode: DealStageCode;
    stageName: string;
    deal: LeadDealInput;
    timeZone: string;
    occurredAt: Date;
    performedByMemberId: string | null;
  }>,
) {
  const { returnAt, expectedCloseAt } = resolveLeadDealDates(input.deal, input.timeZone, input.occurredAt);
  const lead = await transaction.lead.findFirstOrThrow({
    where: { id: input.leadId, workspaceId: context.workspaceId, deletedAt: null },
    select: {
      id: true,
      ownerMemberId: true,
      queueId: true,
      lastActivityAt: true,
      dealValueCents: true,
      dealExpectedCloseAt: true,
      dealSummary: true,
    },
  });
  const executionMode = "MANUAL" as const;
  const previousReturnTasks = await transaction.task.findMany({
    where: {
      workspaceId: context.workspaceId,
      leadId: lead.id,
      status: { in: ["OPEN", "IN_PROGRESS"] },
      deletedAt: null,
      sourceKey: { startsWith: dealReturnTaskSourcePrefix(lead.id) },
    },
    select: { id: true, kind: true, assigneeMemberId: true },
  });
  if (previousReturnTasks.length > 0) {
    await transaction.task.updateMany({
      where: { id: { in: previousReturnTasks.map((task) => task.id) }, workspaceId: context.workspaceId },
      data: {
        status: "CANCELLED",
        result: "Substituída por um novo retorno da negociação.",
        updatedByActorId: context.actorId,
        updatedAt: input.occurredAt,
      },
    });
  }
  const valueLabel = formatDealMoney(input.deal.valueCents);
  const task = await transaction.task.create({
    data: {
      workspaceId: context.workspaceId,
      leadId: lead.id,
      assigneeMemberId: lead.ownerMemberId,
      queueId: lead.queueId,
      title: dealReturnTaskTitle(input.stageCode),
      description: `${input.deal.summary}\nValor previsto: ${valueLabel}`,
      kind: "FOLLOW_UP",
      sourceKey: dealReturnTaskSourceKey(lead.id, randomUUID()),
      status: "OPEN",
      priority: "HIGH",
      dueAt: returnAt,
      createdByActorId: context.actorId,
      updatedByActorId: context.actorId,
      createdAt: input.occurredAt,
      updatedAt: input.occurredAt,
    },
    select: { id: true, title: true, dueAt: true },
  });
  const nextTask = await transaction.task.findFirst({
    where: { workspaceId: context.workspaceId, leadId: lead.id, status: { in: ["OPEN", "IN_PROGRESS"] }, deletedAt: null },
    orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { id: true, title: true, dueAt: true },
  });
  const updated = await transaction.lead.update({
    where: { id: lead.id },
    data: {
      dealValueCents: BigInt(input.deal.valueCents),
      dealExpectedCloseAt: expectedCloseAt,
      dealSummary: input.deal.summary,
      dealUpdatedAt: input.occurredAt,
      nextActionTaskId: nextTask?.id ?? null,
      nextActionAt: nextTask?.dueAt ?? null,
      nextActionDescription: nextTask?.title ?? null,
      lastActivityAt: input.occurredAt > lead.lastActivityAt ? input.occurredAt : lead.lastActivityAt,
      updatedByActorId: context.actorId,
      updatedAt: input.occurredAt,
    },
    select: { updatedAt: true },
  });
  const returnLabel = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: input.timeZone }).format(returnAt);
  const closeLabel = expectedCloseAt
    ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: input.timeZone }).format(expectedCloseAt)
    : "não informada";
  const activity = await transaction.activity.create({
    data: {
      workspaceId: context.workspaceId,
      leadId: lead.id,
      type: "NOTE",
      direction: "INTERNAL",
      result: "INFORMATION",
      subject: `${input.stageName}: retorno ${returnLabel} · ${valueLabel}`,
      description: `Resumo: ${input.deal.summary}\nValor previsto: ${valueLabel}\nPrevisão de fechamento: ${closeLabel}\nData de retorno: ${returnLabel}`,
      occurredAt: input.occurredAt,
      nextActionAt: nextTask?.dueAt ?? null,
      nextActionDescription: nextTask?.title ?? null,
      previousValues: {
        dealValueCents: lead.dealValueCents?.toString() ?? null,
        dealExpectedCloseAt: lead.dealExpectedCloseAt?.toISOString() ?? null,
        dealSummary: lead.dealSummary,
      },
      newValues: {
        dealValueCents: String(input.deal.valueCents),
        dealExpectedCloseAt: expectedCloseAt?.toISOString() ?? null,
        dealSummary: input.deal.summary,
        returnAt: returnAt.toISOString(),
        returnTaskId: task.id,
        stageCode: input.stageCode,
      },
      createdByActorId: context.actorId,
      updatedByActorId: context.actorId,
      createdAt: input.occurredAt,
      updatedAt: input.occurredAt,
    },
    select: { id: true },
  });
  for (const previous of previousReturnTasks) {
    await recordCommercialMetricFactInTransaction(transaction, {
      workspaceId: context.workspaceId,
      eventKey: `task:${previous.id}:cancelled:deal-return:${task.id}:v1`,
      eventType: "TASK_CANCELLED",
      occurredAt: input.occurredAt,
      sourceEntityType: "Task",
      sourceEntityId: previous.id,
      leadId: lead.id,
      taskId: previous.id,
      activityId: activity.id,
      creditedMemberId: previous.assigneeMemberId,
      performedByMemberId: input.performedByMemberId,
      leadOwnerMemberIdAtEvent: lead.ownerMemberId,
      taskKind: previous.kind,
      result: "DEAL_RETURN_REPLACED",
      executionMode,
    });
  }
  await recordCommercialMetricFactInTransaction(transaction, {
    workspaceId: context.workspaceId,
    eventKey: `task:${task.id}:created:v1`,
    eventType: "TASK_CREATED",
    occurredAt: input.occurredAt,
    sourceEntityType: "Task",
    sourceEntityId: task.id,
    leadId: lead.id,
    taskId: task.id,
    activityId: activity.id,
    creditedMemberId: lead.ownerMemberId,
    performedByMemberId: input.performedByMemberId,
    leadOwnerMemberIdAtEvent: lead.ownerMemberId,
    taskKind: "FOLLOW_UP",
    executionMode,
  });
  await transaction.auditLog.create({
    data: {
      workspaceId: context.workspaceId,
      actorId: context.actorId,
      action: "lead.deal.updated",
      entityType: "Lead",
      entityId: lead.id,
      occurredAt: input.occurredAt,
      changes: {
        stageCode: input.stageCode,
        dealValueCents: String(input.deal.valueCents),
        dealExpectedCloseAt: expectedCloseAt?.toISOString() ?? null,
        returnAt: returnAt.toISOString(),
        returnTaskId: task.id,
        replacedReturnTaskIds: previousReturnTasks.map((item) => item.id),
        activityId: activity.id,
      },
    },
  });
  return Object.freeze({
    returnTaskId: task.id,
    returnAt: returnAt.toISOString(),
    valueCents: String(input.deal.valueCents),
    expectedCloseAt: expectedCloseAt?.toISOString() ?? null,
    summary: input.deal.summary,
    updatedAt: updated.updatedAt.toISOString(),
  });
}
