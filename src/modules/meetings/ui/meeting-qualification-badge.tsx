import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import {
  meetingCloseChanceLabels, meetingLeadProfileLabels, meetingQualificationLabels,
  type MeetingCloseChance, type MeetingListItem, type MeetingQualification,
} from "@/modules/meetings/domain/meeting-contracts";

const tones = { TIER_A: "success", TIER_B: "warning", TIER_C: "danger" } as const satisfies Record<MeetingQualification, StatusTone>;
const chanceTones = { HIGH: "success", MEDIUM: "warning", LOW: "danger" } as const satisfies Record<MeetingCloseChance, StatusTone>;

export function MeetingQualificationBadge({ qualification }: Readonly<{ qualification: MeetingQualification }>) {
  return <StatusBadge tone={tones[qualification]}>{meetingQualificationLabels[qualification]}</StatusBadge>;
}

export function MeetingSalesCallBadges({ meeting }: Readonly<{ meeting: Pick<MeetingListItem, "leadProfile" | "leadProfileOther" | "closeChance"> }>) {
  return <>
    {meeting.leadProfile ? <StatusBadge tone="info">Perfil: {meeting.leadProfile === "OTHER" && meeting.leadProfileOther ? meeting.leadProfileOther : meetingLeadProfileLabels[meeting.leadProfile]}</StatusBadge> : null}
    {meeting.closeChance ? <StatusBadge tone={chanceTones[meeting.closeChance]}>Chance {meetingCloseChanceLabels[meeting.closeChance]}</StatusBadge> : null}
  </>;
}
