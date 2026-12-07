import type { FathomMatchMethod } from "@/modules/fathom/domain/fathom-contracts";

export type FathomMeetingCandidate = Readonly<{
  id: string;
  leadId: string;
  leadName: string;
  ownerMemberId: string;
  status: string;
  startsAt: Date;
  conferenceUrls: readonly string[];
}>;

export type FathomLeadCandidate = Readonly<{ id: string; fullName: string }>;

export type FathomMatchInput = Readonly<{
  sellerMemberId: string;
  meetingUrl: string | null;
  referenceAt: Date;
  nameHints: readonly string[];
}>;

export type FathomMatchDecision =
  | Readonly<{ kind: "MEETING"; meeting: FathomMeetingCandidate; method: FathomMatchMethod }>
  | Readonly<{ kind: "LEAD"; leadId: string; method: FathomMatchMethod }>
  | Readonly<{ kind: "NONE"; reason: string }>;

/** Janela máxima entre o horário agendado no CRM e o início da call no Fathom. */
export const SCHEDULE_TOLERANCE_MS = 40 * 60_000;

const STOPWORDS = new Set([
  "reuniao", "reunioes", "politizai", "politiza", "diagnostico", "call", "meet", "google", "com", "para", "pra",
  "de", "da", "do", "das", "dos", "e", "o", "a", "os", "as", "sr", "sra", "dr", "dra", "vereador", "vereadora",
  "prefeito", "prefeita", "deputado", "deputada", "edge", "grupo", "apresentacao", "demo", "demonstracao",
]);

/** Código do Google Meet (ex.: `abc-defg-hij`) em uma URL ou texto livre. */
export function meetCode(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i.exec(value);
  return match ? match[1]!.toLowerCase() : null;
}

export function nameTokens(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

/**
 * Quanto o nome do lead aparece nas pistas (título da reunião, nomes falados na call).
 * Exige o primeiro nome; cada sobrenome encontrado soma. 0 = não corresponde.
 */
export function nameMatchScore(leadName: string, hints: readonly string[]): number {
  const lead = nameTokens(leadName);
  if (lead.length === 0) return 0;
  const hintTokens = new Set(hints.flatMap(nameTokens));
  if (!hintTokens.has(lead[0]!)) return 0;
  const matched = lead.filter((token) => hintTokens.has(token)).length;
  return matched / lead.length + (matched >= 2 ? 1 : 0);
}

function byClosest(referenceAt: Date) {
  return (left: FathomMeetingCandidate, right: FathomMeetingCandidate) =>
    Math.abs(left.startsAt.getTime() - referenceAt.getTime()) - Math.abs(right.startsAt.getTime() - referenceAt.getTime());
}

/**
 * Decide a qual reunião/lead uma gravação pertence, do sinal mais forte ao mais fraco:
 * 1. mesmo link do Google Meet da reunião agendada no CRM;
 * 2. mesma agenda do vendedor no mesmo horário (±40 min), desempatando pelo nome do lead;
 * 3. nome do lead no título/nos falantes, entre os leads do vendedor (links externos sem agenda).
 */
export function decideFathomMatch(
  input: FathomMatchInput,
  meetings: readonly FathomMeetingCandidate[],
  leads: readonly FathomLeadCandidate[],
): FathomMatchDecision {
  const code = meetCode(input.meetingUrl);
  if (code) {
    const byUrl = meetings
      .filter((meeting) => meeting.conferenceUrls.some((url) => meetCode(url) === code))
      .sort((left, right) => {
        const cancelled = Number(left.status === "CANCELLED") - Number(right.status === "CANCELLED");
        return cancelled || byClosest(input.referenceAt)(left, right);
      });
    if (byUrl[0]) return { kind: "MEETING", meeting: byUrl[0], method: "MEET_URL" };
  }

  const scheduled = meetings
    .filter((meeting) => meeting.ownerMemberId === input.sellerMemberId && meeting.status !== "CANCELLED")
    .filter((meeting) => Math.abs(meeting.startsAt.getTime() - input.referenceAt.getTime()) <= SCHEDULE_TOLERANCE_MS)
    .map((meeting) => ({ meeting, score: nameMatchScore(meeting.leadName, input.nameHints) }))
    .sort((left, right) => right.score - left.score || byClosest(input.referenceAt)(left.meeting, right.meeting));
  if (scheduled.length === 1) return { kind: "MEETING", meeting: scheduled[0]!.meeting, method: "SCHEDULE" };
  if (scheduled.length > 1) {
    const [first, second] = scheduled;
    if (first!.score > second!.score) return { kind: "MEETING", meeting: first!.meeting, method: "SCHEDULE" };
    const firstDistance = Math.abs(first!.meeting.startsAt.getTime() - input.referenceAt.getTime());
    const secondDistance = Math.abs(second!.meeting.startsAt.getTime() - input.referenceAt.getTime());
    if (first!.meeting.leadId === second!.meeting.leadId || secondDistance - firstDistance >= 15 * 60_000) {
      return { kind: "MEETING", meeting: first!.meeting, method: "SCHEDULE" };
    }
    return { kind: "NONE", reason: "AMBIGUOUS_SCHEDULE" };
  }

  const named = leads
    .map((lead) => ({ lead, score: nameMatchScore(lead.fullName, input.nameHints) }))
    .filter((entry) => entry.score >= 1)
    .sort((left, right) => right.score - left.score);
  if (named[0] && (!named[1] || named[0].score > named[1].score)) {
    return { kind: "LEAD", leadId: named[0].lead.id, method: "LEAD_NAME" };
  }
  return { kind: "NONE", reason: named.length > 1 ? "AMBIGUOUS_LEAD_NAME" : "NO_CANDIDATE" };
}
