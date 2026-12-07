import { z } from "zod";

/** Papel de quem falou na call: o vendedor que gravou ou o cliente/lead. */
export type FathomSpeakerRole = "SELLER" | "CLIENT";

export type FathomTranscriptLine = Readonly<{
  speaker: string;
  role: FathomSpeakerRole;
  timestamp: string;
  seconds: number;
  text: string;
}>;

export type FathomActionItem = Readonly<{
  description: string;
  timestamp: string | null;
  playbackUrl: string | null;
  assignee: string | null;
  completed: boolean;
}>;

export type FathomInvitee = Readonly<{ name: string | null; email: string | null; isExternal: boolean }>;

export type FathomMatchStatus = "MATCHED" | "UNMATCHED" | "IGNORED";
export type FathomMatchMethod = "MEET_URL" | "SCHEDULE" | "LEAD_NAME" | "MANUAL";

/** Reunião normalizada recebida do Fathom (webhook ou API), já independente do formato bruto. */
export type FathomMeeting = Readonly<{
  recordingId: number;
  title: string;
  meetingUrl: string | null;
  fathomUrl: string | null;
  shareUrl: string | null;
  createdAt: Date | null;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
  recordingStartAt: Date | null;
  recordingEndAt: Date | null;
  recordedByName: string | null;
  recordedByEmail: string | null;
  language: string | null;
  invitees: readonly FathomInvitee[];
  transcript: readonly FathomTranscriptLine[] | null;
  summaryMarkdown: string | null;
  actionItems: readonly FathomActionItem[] | null;
}>;

const nullableString = z.string().nullish().transform((value) => value?.trim() || null);
const nullableDate = z.string().nullish().transform((value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
});

const speakerSchema = z.object({
  display_name: nullableString,
  matched_calendar_invitee_email: nullableString,
}).passthrough().nullish();

const transcriptItemSchema = z.object({
  speaker: speakerSchema,
  text: z.string().nullish(),
  timestamp: z.string().nullish(),
}).passthrough();

const actionItemSchema = z.object({
  description: z.string().nullish(),
  completed: z.boolean().nullish(),
  recording_timestamp: nullableString,
  recording_playback_url: nullableString,
  assignee: z.object({ name: nullableString, email: nullableString }).passthrough().nullish(),
}).passthrough();

export const fathomMeetingPayloadSchema = z.object({
  recording_id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/).transform(Number)]),
  title: nullableString,
  meeting_title: nullableString,
  url: nullableString,
  share_url: nullableString,
  meeting_url: nullableString,
  created_at: nullableDate,
  scheduled_start_time: nullableDate,
  scheduled_end_time: nullableDate,
  recording_start_time: nullableDate,
  recording_end_time: nullableDate,
  transcript_language: nullableString,
  recorded_by: z.object({ name: nullableString, email: nullableString }).passthrough().nullish(),
  calendar_invitees: z.array(z.object({
    name: nullableString,
    email: nullableString,
    is_external: z.boolean().nullish(),
  }).passthrough()).nullish(),
  transcript: z.array(transcriptItemSchema).nullish(),
  default_summary: z.object({ markdown_formatted: nullableString }).passthrough().nullish(),
  action_items: z.array(actionItemSchema).nullish(),
}).passthrough();

export function timestampSeconds(value: string): number {
  const parts = value.split(":").map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function sameText(left: string | null | undefined, right: string | null | undefined): boolean {
  return Boolean(left && right && left.trim().toLocaleLowerCase("pt-BR") === right.trim().toLocaleLowerCase("pt-BR"));
}

/**
 * Aceita o objeto Meeting do Fathom no topo do corpo ou envelopado (`meeting`, `data`, `payload`),
 * para tolerar variações do webhook "new meeting content ready".
 */
export function unwrapFathomPayload(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const record = body as Record<string, unknown>;
  if ("recording_id" in record) return record;
  for (const key of ["meeting", "data", "payload"]) {
    const nested = record[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested) && "recording_id" in nested) return nested;
  }
  return record;
}

export function parseFathomMeeting(body: unknown): FathomMeeting {
  const payload = fathomMeetingPayloadSchema.parse(unwrapFathomPayload(body));
  const recordedByName = payload.recorded_by?.name ?? null;
  const recordedByEmail = payload.recorded_by?.email?.toLowerCase() ?? null;
  const transcript = payload.transcript
    ? payload.transcript
        .filter((item) => (item.text ?? "").trim().length > 0)
        .map((item) => {
          const speaker = item.speaker?.display_name ?? "Participante";
          const email = item.speaker?.matched_calendar_invitee_email ?? null;
          const seller = sameText(email, recordedByEmail) || sameText(speaker, recordedByName);
          const timestamp = item.timestamp?.trim() || "00:00:00";
          return { speaker, role: seller ? "SELLER" as const : "CLIENT" as const, timestamp, seconds: timestampSeconds(timestamp), text: (item.text ?? "").trim() };
        })
    : null;
  return {
    recordingId: payload.recording_id,
    title: payload.title ?? payload.meeting_title ?? "Reunião sem título",
    meetingUrl: payload.meeting_url,
    fathomUrl: payload.url,
    shareUrl: payload.share_url,
    createdAt: payload.created_at,
    scheduledStartAt: payload.scheduled_start_time,
    scheduledEndAt: payload.scheduled_end_time,
    recordingStartAt: payload.recording_start_time,
    recordingEndAt: payload.recording_end_time,
    recordedByName,
    recordedByEmail,
    language: payload.transcript_language,
    invitees: (payload.calendar_invitees ?? []).map((invitee) => ({ name: invitee.name, email: invitee.email?.toLowerCase() ?? null, isExternal: invitee.is_external === true })),
    transcript,
    summaryMarkdown: payload.default_summary?.markdown_formatted ?? null,
    actionItems: payload.action_items
      ? payload.action_items
          .filter((item) => (item.description ?? "").trim().length > 0)
          .map((item) => ({
            description: (item.description ?? "").trim(),
            timestamp: item.recording_timestamp,
            playbackUrl: item.recording_playback_url,
            assignee: item.assignee?.name ?? item.assignee?.email ?? null,
            completed: item.completed === true,
          }))
      : null,
  };
}

/** Quantidade de vozes distintas na transcrição. */
export function distinctSpeakers(lines: readonly FathomTranscriptLine[]): number {
  return new Set(lines.map((line) => line.speaker.trim().toLocaleLowerCase("pt-BR"))).size;
}

/** Um único falante = ninguém do lado do cliente entrou (no-show ou call sem cliente). */
export function hasClientVoice(lines: readonly FathomTranscriptLine[]): boolean {
  return lines.some((line) => line.role === "CLIENT") && distinctSpeakers(lines) > 1;
}
