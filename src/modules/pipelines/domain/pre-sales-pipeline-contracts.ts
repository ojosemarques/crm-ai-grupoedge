import type { FormBudgetTag } from "@/modules/marketing-forms/domain/form-budget-response";
import type { FormCompletionTag } from "@/modules/marketing-forms/domain/form-completion-status";
import type { MarketingFormResponseSummary } from "@/modules/marketing-forms/domain/marketing-form-response-summary";
export const defaultLeadStageCodes = [
  "NEW",
  "TRYING_CONTACT",
  "CONNECTED",
  "IN_QUALIFICATION",
  "QUALIFIED",
  "MEETING_SCHEDULED",
  "NURTURING",
  "DISQUALIFIED",
] as const;

export const leadStageCodes = [
  ...defaultLeadStageCodes,
  "MEETING_NO_SHOW",
  "MEETING_COMPLETED",
  "PROPOSAL",
  "NEGOTIATION",
  "CLIENT",
] as const;

export type LeadStageCode = (typeof leadStageCodes)[number];

export const leadStageLabels: Readonly<Record<LeadStageCode, string>> = {
  NEW: "Novo",
  TRYING_CONTACT: "Tentando contato",
  CONNECTED: "Conectado",
  IN_QUALIFICATION: "Em qualificação",
  QUALIFIED: "Qualificado",
  MEETING_SCHEDULED: "Reunião agendada",
  MEETING_NO_SHOW: "Noshow",
  MEETING_COMPLETED: "Reunião feita",
  PROPOSAL: "Proposta",
  NEGOTIATION: "Em negociação",
  CLIENT: "Cliente",
  NURTURING: "Nutrição",
  DISQUALIFIED: "Desqualificado",
};

export const pipelinePhoneTypes = ["ALL", "FIXED", "WHATSAPP"] as const;
export type PipelinePhoneType = (typeof pipelinePhoneTypes)[number];

export const pipelineGenders = ["ALL", "MALE", "FEMALE"] as const;
export type PipelineGender = (typeof pipelineGenders)[number];

export type StageTransitionOption = Readonly<{
  stageId: string;
  code: LeadStageCode;
  name: string;
  allowed: boolean;
  correctionAllowed: boolean;
  blockReason: string | null;
  correctionBlockReason: string | null;
  requiresConfirmation: boolean;
  requiresDisqualificationReason: boolean;
  requiresDealDetails: boolean;
}>;

export type LeadPipelineCard = Readonly<{
  id: string;
  fullName: string;
  phone: string | null;
  jobTitle: string | null;
  formResponses: readonly MarketingFormResponseSummary[];
  formCompletionTag: FormCompletionTag | null;
  formBudgetTag: FormBudgetTag | null;
  priorityCode: "P1" | "P2" | "P3" | null;
  score: number | null;
  responsibleName: string;
  currentStageName: string;
  nextActionAt: string | null;
  nextActionDescription: string | null;
  pactoReady: boolean;
  dealValueCents: string | null;
}>;

export type LeadPipelineStageColumn = Readonly<{
  id: string;
  code: LeadStageCode;
  name: string;
  position: number;
  count: number;
  displayedCount: number;
  health: Readonly<{
    stalled: number;
    averageHoursInStage: number;
    conversionToNextPercent: number | null;
    withoutTask: number;
    withoutRecentContact: number;
    aboveExpectedLimit: number;
    actionDueToday: number;
    expectedLimitHours: number | null;
    conversionPeriodDays: number;
  }>;
  leads: readonly LeadPipelineCard[];
}>;

export type LeadPipelineStagePage = Readonly<{
  stageId: string;
  offset: number;
  limit: number;
  total: number;
  hasMore: boolean;
  leads: readonly LeadPipelineCard[];
}>;

export type LeadDealSnapshot = Readonly<{
  valueCents: string | null;
  expectedCloseAt: string | null;
  summary: string | null;
  returnAt: string | null;
  updatedAt: string | null;
}>;

export type LeadPipelineState = Readonly<{
  leadId: string;
  pipelineName: string;
  formResponses: LeadPipelineCard["formResponses"];
  formCompletionTag: FormCompletionTag | null;
  formBudgetTag: FormBudgetTag | null;
  currentStageId: string;
  currentStageCode: LeadStageCode;
  currentStageName: string;
  stageEnteredAt: string;
  updatedAt: string;
  hasNextAction: boolean;
  pactoReady: boolean;
  deal: LeadDealSnapshot;
  canWrite: boolean;
  canCorrect: boolean;
  disqualificationReasons: readonly Readonly<{ id: string; name: string }>[];
  transitions: readonly StageTransitionOption[];
}>;

export type PreSalesPipelineScreen = Readonly<{
  generatedAt: string;
  timeZone: string;
  pipelineId: string;
  pipelineName: string;
  cardLimitPerStage: number;
  filters: Readonly<{
    pipelineId: string;
    q: string;
    responsible: string;
    priority: "ALL" | "P1" | "P2" | "P3";
    stageCode: "ALL" | LeadStageCode;
    phoneType: PipelinePhoneType;
    gender: PipelineGender;
    stateCode: string;
    quizId?: "ALL" | "chatmandato" | "quizmandato";
    arrivalPreset: "ALL" | "TODAY" | "WEEK" | "CUSTOM";
    arrivalFrom: string;
    arrivalTo: string;
  }>;
  responsibleOptions: readonly Readonly<{ value: string; label: string }>[];
  stateOptions: readonly string[];
  stages: readonly LeadPipelineStageColumn[];
  canWrite: boolean;
  canCorrect: boolean;
}>;
