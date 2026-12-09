import { z } from "zod";

import type { LeadStageCode } from "@/modules/pipelines/domain/pre-sales-pipeline-contracts";

/** Etapas que representam negócio em aberto perto do fechamento. */
export const dealStageCodes = ["PROPOSAL", "NEGOTIATION"] as const satisfies readonly LeadStageCode[];
export type DealStageCode = (typeof dealStageCodes)[number];

/** Origens manuais: quem arrasta ou move o card precisa informar os dados da negociação. */
export const manualStageOrigins = ["PIPELINE_BOARD", "PIPELINE_LIST", "LEAD_CARD"] as const;

export const DEAL_RETURN_TASK_SOURCE_PREFIX = "lead-deal-return";
export const DEAL_VALUE_MAX_CENTS = 100_000_000_00; // R$ 100 milhões
export const DEAL_RETURN_MAX_DAYS_AHEAD = 365;

export function isDealStageCode(code: string | null | undefined): code is DealStageCode {
  return code === "PROPOSAL" || code === "NEGOTIATION";
}

export function stageRequiresDealDetails(
  target: string | null | undefined,
  origin: string,
  commercialEvent?: string | null,
): boolean {
  if (!isDealStageCode(target)) return false;
  if (commercialEvent) return false;
  return (manualStageOrigins as readonly string[]).includes(origin);
}

export function dealReturnTaskSourceKey(leadId: string, uniqueId: string): string {
  return `${DEAL_RETURN_TASK_SOURCE_PREFIX}:${leadId}:${uniqueId}`;
}

export function dealReturnTaskSourcePrefix(leadId: string): string {
  return `${DEAL_RETURN_TASK_SOURCE_PREFIX}:${leadId}:`;
}

export function dealReturnTaskTitle(stageCode: DealStageCode): string {
  return stageCode === "PROPOSAL" ? "Retorno da proposta" : "Retorno da negociação";
}

const localDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const localDate = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Dados informados ao entrar (ou atualizar) uma etapa de negociação.
 * Datas chegam no horário local do workspace ("AAAA-MM-DDTHH:mm" e "AAAA-MM-DD").
 */
export const leadDealInputSchema = z.object({
  returnAt: z.string({ error: "Informe a data de retorno." })
    .trim()
    .regex(localDateTime, "Informe a data e o horário de retorno."),
  valueCents: z.coerce.number({ error: "Informe o valor previsto." })
    .int("Informe o valor previsto em reais.")
    .positive("Informe um valor previsto maior que zero.")
    .max(DEAL_VALUE_MAX_CENTS, "Valor previsto acima do limite permitido."),
  expectedCloseDate: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim()
      .regex(localDate, "Informe a previsão de fechamento no formato de data.")
      .nullable()
      .optional(),
  ),
  summary: z.string({ error: "Informe o resumo da negociação." })
    .trim()
    .min(3, "Descreva o resumo da negociação (mínimo de 3 caracteres).")
    .max(2_000, "O resumo da negociação aceita até 2.000 caracteres."),
}).strict();

export type LeadDealInput = z.infer<typeof leadDealInputSchema>;

export function formatDealMoney(cents: bigint | number | string | null): string {
  if (cents === null) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
}

/** Classificação do retorno agendado para a visão de gestão. */
export type DealReturnStatus = "MISSING" | "OVERDUE" | "TODAY" | "UPCOMING";

export function dealReturnStatus(
  returnAt: Date | null,
  now: Date,
  todayRange: Readonly<{ start: Date; end: Date }>,
): DealReturnStatus {
  if (!returnAt) return "MISSING";
  if (returnAt < now) return "OVERDUE";
  if (returnAt < todayRange.end) return "TODAY";
  return "UPCOMING";
}

/** Ordena a fila de negociação: sem retorno e atrasados primeiro, depois pela data de retorno. */
export function compareDealQueue(
  a: Readonly<{ returnAt: Date | null; enteredAt: Date }>,
  b: Readonly<{ returnAt: Date | null; enteredAt: Date }>,
): number {
  if (!a.returnAt && !b.returnAt) return a.enteredAt.getTime() - b.enteredAt.getTime();
  if (!a.returnAt) return -1;
  if (!b.returnAt) return 1;
  return a.returnAt.getTime() - b.returnAt.getTime();
}
