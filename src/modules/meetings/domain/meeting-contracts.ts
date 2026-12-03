export const meetingStatuses = ["SCHEDULED", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;
export type MeetingStatusValue = (typeof meetingStatuses)[number];
export type MeetingParticipantResponseStatusValue = "NEEDS_ACTION" | "ACCEPTED" | "TENTATIVE" | "DECLINED" | "UNKNOWN";

export const meetingQualifications = ["TIER_A", "TIER_B", "TIER_C"] as const;
export type MeetingQualification = (typeof meetingQualifications)[number];

export const meetingQualificationLabels = {
  TIER_A: "Tier A · Bom",
  TIER_B: "Tier B · Médio",
  TIER_C: "Tier C · Ruim",
} as const satisfies Record<MeetingQualification, string>;

export const meetingLeadProfiles = ["DECISION_MAKER", "ADVISOR_OR_CHIEF", "OTHER"] as const;
export type MeetingLeadProfile = (typeof meetingLeadProfiles)[number];
export const meetingLeadProfileLabels = {
  DECISION_MAKER: "Decisor",
  ADVISOR_OR_CHIEF: "Assessor ou Chefe",
  OTHER: "Outro",
} as const satisfies Record<MeetingLeadProfile, string>;

export const meetingCloseChances = ["HIGH", "MEDIUM", "LOW"] as const;
export type MeetingCloseChance = (typeof meetingCloseChances)[number];
export const meetingCloseChanceLabels = {
  HIGH: "Alta",
  MEDIUM: "Média",
  LOW: "Baixa",
} as const satisfies Record<MeetingCloseChance, string>;

export type MeetingListItem = Readonly<{
  id: string;
  leadId: string;
  opportunityId: string | null;
  leadName: string;
  leadPhone: string | null;
  ownerMemberId: string;
  closerName: string;
  scheduledByName: string;
  title: string;
  status: MeetingStatusValue;
  operationalStatus: MeetingStatusValue | "PENDING_STATUS";
  startsAt: string;
  endsAt: string;
  durationMinutes: 30 | 40 | 60;
  timeZone: string;
  observation: string | null;
  outcome: string | null;
  qualification: MeetingQualification | null;
  leadProfile: MeetingLeadProfile | null;
  leadProfileOther: string | null;
  closeChance: MeetingCloseChance | null;
  participantEmail: string | null;
  participantResponseStatus: MeetingParticipantResponseStatusValue | null;
  participantResponseUpdatedAt: string | null;
  participants: readonly Readonly<{ email: string; responseStatus: MeetingParticipantResponseStatusValue; responseUpdatedAt: string | null }>[];
  revision: number;
  canWrite: boolean;
  bookingViewOnly?: boolean;
  canChooseLeadDestination?: boolean;
  calendarSync: Readonly<{
    state: "NOT_LINKED" | "PENDING_PUSH" | "PENDING_PULL" | "SYNCED" | "CONFLICT" | "FAILED" | "CANCELLED";
    externalEgress: boolean;
    conferenceUrl: string | null;
  }>;
}>;

export type MeetingHistoryItem = Readonly<{
  id: string;
  action: "SCHEDULED" | "CONFIRMED" | "RESCHEDULED" | "CANCELLED" | "ATTENDED" | "NO_SHOW";
  previousStatus: MeetingStatusValue | null;
  newStatus: MeetingStatusValue;
  previousStartsAt: string | null;
  newStartsAt: string;
  reason: string | null;
  outcome: string | null;
  occurredAt: string;
  actorName: string;
}>;

export type CloserOption = Readonly<{ id: string; name: string }>;
export type LeadOption = Readonly<{ id: string; name: string; phone: string | null; opportunities: readonly Readonly<{ id: string; name: string }>[] }>;

export function meetingAgendaHref(date: string, meetingId: string) {
  return `/agenda?${new URLSearchParams({ view: "day", date, meetingId })}`;
}

export type GoogleCalendarAgendaItem = Readonly<{
  id: string;
  ownerMemberId: string;
  ownerName: string;
  calendarEmail: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timeZone: string;
  location: string | null;
  externalStatus: string;
  eventType: string;
  scheduledByName: string;
  externalHtmlLink: string | null;
  conferenceUrl: string | null;
  private: boolean;
}>;

export type AgendaScreen = Readonly<{
  generatedAt: string;
  timeZone: string;
  defaultDurationMinutes: 30 | 40;
  view: "day" | "week";
  selectedDate: string;
  rangeLabel: string;
  closerId: string;
  canSchedule: boolean;
  canFilterCloser: boolean;
  closerOptions: readonly CloserOption[];
  schedulingCloserOptions: readonly CloserOption[];
  reassignmentCloserOptions: readonly CloserOption[];
  leadOptions: readonly LeadOption[];
  meetings: readonly MeetingListItem[];
  externalEvents: readonly GoogleCalendarAgendaItem[];
}>;

export type LeadMeetingsScreen = Readonly<{
  leadId: string;
  timeZone: string;
  defaultDurationMinutes: 30 | 40;
  canSchedule: boolean;
  closerOptions: readonly CloserOption[];
  opportunityOptions: readonly Readonly<{ id: string; name: string }>[];
  meetings: readonly (MeetingListItem & { history: readonly MeetingHistoryItem[] })[];
}>;

export type MeetingBriefing = Readonly<{
  meeting: MeetingListItem;
  summary: string;
  formAnswers: Readonly<{
    interestSummary: string | null;
    jobTitle: string | null;
    organizationName: string | null;
    city: string | null;
    stateCode: string | null;
    budgetCents: number | null;
  }>;
  pacto: readonly Readonly<{
    dimension: string;
    label: string;
    status: string;
    evidence: string | null;
  }>[];
  painInLeadWords: string | null;
  decisionMaker: string | null;
  capacity: string | null;
  urgency: string | null;
  unansweredQuestions: readonly string[];
  recentHistory: readonly Readonly<{ subject: string; description: string | null; occurredAt: string }>[];
  recommendedNextAction: string;
  businessContext: Readonly<{ opportunityId: string | null; opportunityName: string | null; nextAction: Readonly<{ taskId: string; title: string; dueAt: string }> | null }>;
  transcript: Readonly<{ status: "ABSENT" | "AVAILABLE" | "RESTRICTED" | "EXPIRED"; visible: boolean; canManage: boolean; version: number | null; transcriptText: string | null; summary: string | null; policyVersion: string | null; consentRecordedAt: string | null; retentionUntil: string | null }>;
}>;
