import { z } from "zod";

import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { createFathomApiClient, type FathomFetch } from "@/modules/fathom/application/fathom-api-client";
import { readFathomSellerAccounts, requireFathomSellerAccount, type FathomSellerAccount } from "@/modules/fathom/application/fathom-config";
import { verifyFathomWebhook, type FathomWebhookHeaders } from "@/modules/fathom/application/fathom-signature";
import {
  hasClientVoice,
  distinctSpeakers,
  parseFathomMeeting,
  type FathomActionItem,
  type FathomInvitee,
  type FathomMatchMethod,
  type FathomMatchStatus,
  type FathomMeeting,
  type FathomTranscriptLine,
} from "@/modules/fathom/domain/fathom-contracts";
import { decideFathomMatch, type FathomMatchDecision } from "@/modules/fathom/domain/fathom-matching";
import { AccessRoleKeys } from "@/modules/users/permissions/permission-keys";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";

type Database = ReturnType<typeof getDatabaseClient>;
type Environment = Readonly<Record<string, string | undefined>>;

const DAY_MS = 86_400_000;
const BACKFILL_DAYS = 7;
const SYNC_INTERVAL_MS = 60 * 60_000;
const RETENTION_DAYS = 365;
const IGNORED_RETENTION_DAYS = 30;
const PURGE_STATE_KEY = "_retention";

export type FathomRecordingView = Readonly<{
  id: string;
  recordingId: string;
  title: string;
  sellerName: string | null;
  ownerMemberId: string;
  meetingId: string | null;
  leadId: string | null;
  leadName: string | null;
  matchStatus: FathomMatchStatus;
  matchMethod: FathomMatchMethod | null;
  ignoredReason: string | null;
  meetingUrl: string | null;
  fathomUrl: string | null;
  shareUrl: string | null;
  scheduledStartAt: string | null;
  recordingStartAt: string | null;
  recordingEndAt: string | null;
  durationMinutes: number | null;
  language: string | null;
  speakers: readonly Readonly<{ name: string; role: "SELLER" | "CLIENT"; lines: number; seconds: number; share: number }>[];
  transcript: readonly FathomTranscriptLine[];
  summaryMarkdown: string | null;
  actionItems: readonly FathomActionItem[];
  invitees: readonly FathomInvitee[];
  createdAt: string;
}>;

export type FathomLeadTranscripts = Readonly<{
  leadId: string;
  canSeeAll: boolean;
  recordings: readonly FathomRecordingView[];
}>;

function fail(message: string, code: string, statusCode: number): never {
  throw new ApplicationError(message, { code, statusCode, expose: true });
}

export function canSeeAllFathomRecordings(context: Pick<AuthenticatedContext, "roleKey">): boolean {
  return context.roleKey === AccessRoleKeys.ADMINISTRATOR || context.roleKey === AccessRoleKeys.COMMERCIAL_MANAGER;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

/** Tempo de fala aproximado de cada pessoa: da fala dela até a próxima fala. */
export function speakerBreakdown(lines: readonly FathomTranscriptLine[], endSeconds: number | null) {
  const totals = new Map<string, { name: string; role: "SELLER" | "CLIENT"; lines: number; seconds: number }>();
  lines.forEach((line, index) => {
    const next = lines[index + 1]?.seconds ?? endSeconds ?? line.seconds + Math.max(5, Math.round(line.text.length / 15));
    const key = line.speaker.toLocaleLowerCase("pt-BR");
    const current = totals.get(key) ?? { name: line.speaker, role: line.role, lines: 0, seconds: 0 };
    current.lines += 1;
    current.seconds += Math.max(0, Math.min(next - line.seconds, 600));
    if (line.role === "SELLER") current.role = "SELLER";
    totals.set(key, current);
  });
  const total = [...totals.values()].reduce((sum, item) => sum + item.seconds, 0) || 1;
  return [...totals.values()]
    .map((item) => ({ ...item, share: Math.round((item.seconds / total) * 1000) / 10 }))
    .sort((left, right) => (left.role === right.role ? right.seconds - left.seconds : left.role === "SELLER" ? -1 : 1));
}

type RecordingRow = Awaited<ReturnType<Database["fathomRecording"]["findFirstOrThrow"]>> & {
  lead?: { fullName: string } | null;
};

function toView(row: RecordingRow, sellerNames: ReadonlyMap<string, string>): FathomRecordingView {
  const transcript = asArray<FathomTranscriptLine>(row.transcript);
  const durationSeconds = row.recordingStartAt && row.recordingEndAt
    ? Math.max(0, Math.round((row.recordingEndAt.getTime() - row.recordingStartAt.getTime()) / 1000))
    : null;
  return {
    id: row.id,
    recordingId: row.recordingId.toString(),
    title: row.title,
    sellerName: sellerNames.get(row.ownerMemberId) ?? null,
    ownerMemberId: row.ownerMemberId,
    meetingId: row.meetingId,
    leadId: row.leadId,
    leadName: row.lead?.fullName ?? null,
    matchStatus: row.matchStatus as FathomMatchStatus,
    matchMethod: row.matchMethod as FathomMatchMethod | null,
    ignoredReason: row.ignoredReason,
    meetingUrl: row.meetingUrl,
    fathomUrl: row.fathomUrl,
    shareUrl: row.shareUrl,
    scheduledStartAt: row.scheduledStartAt?.toISOString() ?? null,
    recordingStartAt: row.recordingStartAt?.toISOString() ?? null,
    recordingEndAt: row.recordingEndAt?.toISOString() ?? null,
    durationMinutes: durationSeconds === null ? null : Math.round(durationSeconds / 60),
    language: row.language,
    speakers: speakerBreakdown(transcript, durationSeconds),
    transcript,
    summaryMarkdown: row.summaryMarkdown,
    actionItems: asArray<FathomActionItem>(row.actionItems),
    invitees: asArray<FathomInvitee>(row.invitees),
    createdAt: row.createdAt.toISOString(),
  };
}

const manualLinkSchema = z.object({
  action: z.literal("LINK"),
  recordingId: z.string().uuid(),
  leadId: z.string().uuid(),
  meetingId: z.string().uuid().nullish(),
});
const ignoreSchema = z.object({ action: z.literal("IGNORE"), recordingId: z.string().uuid() });
const syncSchema = z.object({ action: z.literal("SYNC") });
export const fathomCommandSchema = z.discriminatedUnion("action", [manualLinkSchema, ignoreSchema, syncSchema]);

export function createFathomService(options: Readonly<{
  database: Database;
  environment?: Environment;
  fetcher?: FathomFetch;
  now?: () => Date;
}>) {
  const database = options.database;
  const environment = options.environment ?? process.env;
  const now = options.now ?? (() => new Date());

  async function sellerNames(workspaceId: string, memberIds: readonly string[]): Promise<Map<string, string>> {
    if (memberIds.length === 0) return new Map();
    const members = await database.workspaceMember.findMany({
      where: { workspaceId, id: { in: [...new Set(memberIds)] } },
      select: { id: true, user: { select: { displayName: true } } },
    });
    return new Map(members.map((member) => [member.id, member.user.displayName]));
  }

  async function decide(account: FathomSellerAccount, meeting: Pick<FathomMeeting, "meetingUrl" | "scheduledStartAt" | "recordingStartAt" | "createdAt" | "title">, transcript: readonly FathomTranscriptLine[]): Promise<FathomMatchDecision> {
    const referenceAt = meeting.scheduledStartAt ?? meeting.recordingStartAt ?? meeting.createdAt ?? now();
    const meetings = await database.meeting.findMany({
      where: {
        workspaceId: account.workspaceId,
        deletedAt: null,
        startsAt: { gte: new Date(referenceAt.getTime() - 2 * DAY_MS), lte: new Date(referenceAt.getTime() + 2 * DAY_MS) },
      },
      select: {
        id: true,
        leadId: true,
        ownerMemberId: true,
        status: true,
        startsAt: true,
        location: true,
        lead: { select: { fullName: true } },
        googleCalendarLink: { select: { conferenceUrl: true } },
      },
      take: 1_000,
    });
    const clientNames = [...new Set(transcript.filter((line) => line.role === "CLIENT").map((line) => line.speaker))];
    const nameHints = [meeting.title, ...clientNames];
    const candidates = meetings.map((row) => ({
      id: row.id,
      leadId: row.leadId,
      leadName: row.lead.fullName,
      ownerMemberId: row.ownerMemberId,
      status: row.status,
      startsAt: row.startsAt,
      conferenceUrls: [row.googleCalendarLink?.conferenceUrl, row.location].filter((value): value is string => Boolean(value)),
    }));
    const firstPass = decideFathomMatch({ sellerMemberId: account.memberId, meetingUrl: meeting.meetingUrl, referenceAt, nameHints }, candidates, []);
    if (firstPass.kind !== "NONE") return firstPass;
    const leads = await database.lead.findMany({
      where: { workspaceId: account.workspaceId, ownerMemberId: account.memberId, deletedAt: null, lastActivityAt: { gte: new Date(referenceAt.getTime() - 120 * DAY_MS) } },
      select: { id: true, fullName: true },
      take: 5_000,
    });
    return decideFathomMatch({ sellerMemberId: account.memberId, meetingUrl: meeting.meetingUrl, referenceAt, nameHints }, candidates, leads);
  }

  function resolution(decision: FathomMatchDecision, transcript: readonly FathomTranscriptLine[]) {
    if (!hasClientVoice(transcript)) {
      return { matchStatus: "IGNORED", matchMethod: null, ignoredReason: "NO_CLIENT_VOICE", leadId: null, meetingId: null };
    }
    if (decision.kind === "MEETING") {
      if (decision.meeting.status === "NO_SHOW") {
        return { matchStatus: "IGNORED", matchMethod: decision.method, ignoredReason: "MEETING_NO_SHOW", leadId: decision.meeting.leadId, meetingId: decision.meeting.id };
      }
      return { matchStatus: "MATCHED", matchMethod: decision.method, ignoredReason: null, leadId: decision.meeting.leadId, meetingId: decision.meeting.id };
    }
    if (decision.kind === "LEAD") {
      return { matchStatus: "MATCHED", matchMethod: decision.method, ignoredReason: null, leadId: decision.leadId, meetingId: null };
    }
    return { matchStatus: "UNMATCHED", matchMethod: null, ignoredReason: decision.reason, leadId: null, meetingId: null };
  }

  /** Grava (ou atualiza) a call e decide o vínculo. Vínculos manuais nunca são sobrescritos. */
  async function ingestMeeting(account: FathomSellerAccount, input: FathomMeeting, receivedVia: "WEBHOOK" | "SYNC") {
    let meeting = input;
    if ((!meeting.transcript || !meeting.summaryMarkdown) && account.apiKey) {
      meeting = await createFathomApiClient(account.apiKey, options.fetcher).fillContent(meeting).catch(() => meeting);
    }
    const transcript = meeting.transcript ?? [];
    const existing = await database.fathomRecording.findUnique({
      where: { workspaceId_recordingId: { workspaceId: account.workspaceId, recordingId: BigInt(meeting.recordingId) } },
      select: { id: true, matchMethod: true, matchStatus: true },
    });
    const keepManual = existing?.matchMethod === "MANUAL";
    const match = keepManual ? null : resolution(await decide(account, meeting, transcript), transcript);
    const content = {
      sellerKey: account.key,
      ownerMemberId: account.memberId,
      title: meeting.title,
      meetingUrl: meeting.meetingUrl,
      fathomUrl: meeting.fathomUrl,
      shareUrl: meeting.shareUrl,
      recordedByEmail: meeting.recordedByEmail,
      language: meeting.language,
      scheduledStartAt: meeting.scheduledStartAt,
      scheduledEndAt: meeting.scheduledEndAt,
      recordingStartAt: meeting.recordingStartAt,
      recordingEndAt: meeting.recordingEndAt,
      invitees: meeting.invitees,
      transcript,
      summaryMarkdown: meeting.summaryMarkdown,
      actionItems: meeting.actionItems ?? [],
      speakerCount: distinctSpeakers(transcript),
    };
    const matchFields = match ? { ...match, matchedAt: match.matchStatus === "MATCHED" ? now() : null, matchedByActorId: null } : {};
    const row = await database.fathomRecording.upsert({
      where: { workspaceId_recordingId: { workspaceId: account.workspaceId, recordingId: BigInt(meeting.recordingId) } },
      create: { workspaceId: account.workspaceId, recordingId: BigInt(meeting.recordingId), receivedVia, ...content, ...matchFields },
      update: { ...content, ...matchFields },
      select: { id: true, matchStatus: true, matchMethod: true, leadId: true, meetingId: true, ignoredReason: true },
    });
    return row;
  }

  async function syncAccount(account: FathomSellerAccount, since: Date) {
    if (!account.apiKey) return { fetched: 0, matched: 0, unmatched: 0, ignored: 0 };
    const meetings = await createFathomApiClient(account.apiKey, options.fetcher).listMeetingsSince(since);
    const counts = { fetched: meetings.length, matched: 0, unmatched: 0, ignored: 0 };
    for (const meeting of meetings) {
      const row = await ingestMeeting(account, meeting, "SYNC");
      if (row.matchStatus === "MATCHED") counts.matched += 1;
      else if (row.matchStatus === "UNMATCHED") counts.unmatched += 1;
      else counts.ignored += 1;
    }
    return counts;
  }

  /** Reavalia calls sem vínculo recentes (a reunião pode ter sido criada no CRM depois da call). */
  async function rematchPending(account: FathomSellerAccount) {
    const pending = await database.fathomRecording.findMany({
      where: { workspaceId: account.workspaceId, sellerKey: account.key, matchStatus: "UNMATCHED", createdAt: { gte: new Date(now().getTime() - 3 * DAY_MS) } },
      take: 50,
    });
    for (const row of pending) {
      const transcript = asArray<FathomTranscriptLine>(row.transcript);
      const match = resolution(await decide(account, { meetingUrl: row.meetingUrl, scheduledStartAt: row.scheduledStartAt, recordingStartAt: row.recordingStartAt, createdAt: row.createdAt, title: row.title }, transcript), transcript);
      if (match.matchStatus === "UNMATCHED") continue;
      await database.fathomRecording.update({ where: { id: row.id }, data: { ...match, matchedAt: match.matchStatus === "MATCHED" ? now() : null } });
    }
  }

  /** Retenção: calls de leads vendidos ficam para sempre; as demais, 1 ano; ignoradas, 30 dias. */
  async function purgeExpired(workspaceId: string) {
    const current = now();
    const notSold = { OR: [{ leadId: null }, { lead: { is: { status: { not: "CONVERTED" as const }, opportunities: { none: { status: "WON" as const } } } } }] };
    const expired = await database.fathomRecording.deleteMany({
      where: { workspaceId, createdAt: { lt: new Date(current.getTime() - RETENTION_DAYS * DAY_MS) }, ...notSold },
    });
    const ignored = await database.fathomRecording.deleteMany({
      where: { workspaceId, matchStatus: "IGNORED", createdAt: { lt: new Date(current.getTime() - IGNORED_RETENTION_DAYS * DAY_MS) } },
    });
    return expired.count + ignored.count;
  }

  return Object.freeze({
    async ingestWebhook(sellerKey: string, headers: FathomWebhookHeaders, rawBody: string) {
      const account = requireFathomSellerAccount(sellerKey, environment);
      verifyFathomWebhook(account.webhookSecret, headers, rawBody, now());
      let body: unknown;
      try {
        body = JSON.parse(rawBody);
      } catch {
        fail("JSON do webhook inválido.", "FATHOM_WEBHOOK_JSON_INVALID", 400);
      }
      const parsed = (() => {
        try {
          return parseFathomMeeting(body);
        } catch {
          return null;
        }
      })();
      if (!parsed) return { accepted: true, stored: false, reason: "PAYLOAD_WITHOUT_RECORDING" };
      const row = await ingestMeeting(account, parsed, "WEBHOOK");
      return { accepted: true, stored: true, matchStatus: row.matchStatus, matchMethod: row.matchMethod };
    },

    /** Job do cron: sincroniza uma conta por vez, no máximo a cada hora; na 1ª vez traz os últimos 7 dias. */
    async processNext() {
      const accounts = readFathomSellerAccounts(environment).filter((account) => account.apiKey);
      const current = now();
      for (const account of accounts) {
        const state = await database.fathomSyncState.findUnique({ where: { workspaceId_sellerKey: { workspaceId: account.workspaceId, sellerKey: account.key } } });
        if (state?.lastAttemptAt && current.getTime() - state.lastAttemptAt.getTime() < SYNC_INTERVAL_MS) continue;
        await database.fathomSyncState.upsert({
          where: { workspaceId_sellerKey: { workspaceId: account.workspaceId, sellerKey: account.key } },
          create: { workspaceId: account.workspaceId, sellerKey: account.key, lastAttemptAt: current },
          update: { lastAttemptAt: current },
        });
        const floor = current.getTime() - BACKFILL_DAYS * DAY_MS;
        const since = new Date(Math.max(floor, state?.lastSuccessAt ? state.lastSuccessAt.getTime() - 3 * 60 * 60_000 : floor));
        try {
          await syncAccount(account, since);
          await rematchPending(account);
          await database.fathomSyncState.update({
            where: { workspaceId_sellerKey: { workspaceId: account.workspaceId, sellerKey: account.key } },
            data: { lastSuccessAt: current, lastError: null },
          });
        } catch (error) {
          await database.fathomSyncState.update({
            where: { workspaceId_sellerKey: { workspaceId: account.workspaceId, sellerKey: account.key } },
            data: { lastError: error instanceof Error ? error.message.slice(0, 500) : "Falha desconhecida" },
          });
          return { status: "FAILED" as const };
        }
        return { status: "SUCCEEDED" as const };
      }
      const workspaceId = accounts[0]?.workspaceId;
      if (workspaceId) {
        const purge = await database.fathomSyncState.findUnique({ where: { workspaceId_sellerKey: { workspaceId, sellerKey: PURGE_STATE_KEY } } });
        if (!purge?.lastPurgeAt || current.getTime() - purge.lastPurgeAt.getTime() >= DAY_MS) {
          await database.fathomSyncState.upsert({
            where: { workspaceId_sellerKey: { workspaceId, sellerKey: PURGE_STATE_KEY } },
            create: { workspaceId, sellerKey: PURGE_STATE_KEY, lastPurgeAt: current },
            update: { lastPurgeAt: current },
          });
          await purgeExpired(workspaceId);
          return { status: "SUCCEEDED" as const };
        }
      }
      return { status: "IDLE" as const };
    },

    async getLeadTranscripts(context: AuthenticatedContext, leadId: string): Promise<FathomLeadTranscripts> {
      const lead = await database.lead.findFirst({ where: { id: leadId, workspaceId: context.workspaceId, deletedAt: null }, select: { id: true } });
      if (!lead) fail("Lead não encontrado.", "NOT_FOUND", 404);
      const canSeeAll = canSeeAllFathomRecordings(context);
      const rows = await database.fathomRecording.findMany({
        where: {
          workspaceId: context.workspaceId,
          leadId,
          matchStatus: "MATCHED",
          ...(canSeeAll ? {} : { ownerMemberId: context.memberId }),
          OR: [{ meetingId: null }, { meeting: { is: { status: { not: "NO_SHOW" } } } }],
        },
        include: { lead: { select: { fullName: true } } },
        orderBy: [{ recordingStartAt: "desc" }, { createdAt: "desc" }],
        take: 50,
      });
      const names = await sellerNames(context.workspaceId, rows.map((row) => row.ownerMemberId));
      return { leadId, canSeeAll, recordings: rows.map((row) => toView(row, names)) };
    },

    /** Leitura para agentes de IA (MCP): calls por período/lead/vendedor, sem a transcrição completa. */
    async listRecordings(context: AuthenticatedContext, input: Readonly<{
      from?: string | undefined; to?: string | undefined; leadId?: string | undefined; ownerMemberId?: string | undefined;
      status?: FathomMatchStatus | undefined; page: number; pageSize: number;
    }>) {
      const canSeeAll = canSeeAllFathomRecordings(context);
      const createdAt = input.from || input.to ? { ...(input.from ? { gte: new Date(input.from) } : {}), ...(input.to ? { lt: new Date(input.to) } : {}) } : undefined;
      const where = {
        workspaceId: context.workspaceId,
        matchStatus: input.status ?? "MATCHED",
        ...(input.leadId ? { leadId: input.leadId } : {}),
        ...(canSeeAll ? (input.ownerMemberId ? { ownerMemberId: input.ownerMemberId } : {}) : { ownerMemberId: context.memberId }),
        ...(createdAt ? { recordingStartAt: createdAt } : {}),
      };
      const [total, rows] = await Promise.all([
        database.fathomRecording.count({ where }),
        database.fathomRecording.findMany({
          where,
          include: { lead: { select: { fullName: true } }, meeting: { select: { status: true, startsAt: true } } },
          orderBy: [{ recordingStartAt: "desc" }, { createdAt: "desc" }],
          skip: (input.page - 1) * input.pageSize,
          take: input.pageSize,
        }),
      ]);
      const names = await sellerNames(context.workspaceId, rows.map((row) => row.ownerMemberId));
      return {
        visibility: canSeeAll ? "WORKSPACE" : "OWN",
        page: input.page,
        pageSize: input.pageSize,
        total,
        hasMore: input.page * input.pageSize < total,
        recordings: rows.map((row) => {
          const { transcript, ...view } = toView(row, names);
          return {
            ...view,
            invitees: undefined,
            meetingStatus: row.meeting?.status ?? null,
            meetingStartsAt: row.meeting?.startsAt.toISOString() ?? null,
            transcriptLines: transcript.length,
          };
        }),
      };
    },

    /** Transcrição completa de uma call (quem falou, papel vendedor/cliente, minuto e texto). */
    async getRecording(context: AuthenticatedContext, recordingId: string) {
      const row = await database.fathomRecording.findFirst({
        where: { id: recordingId, workspaceId: context.workspaceId, ...(canSeeAllFathomRecordings(context) ? {} : { ownerMemberId: context.memberId }) },
        include: { lead: { select: { fullName: true } }, meeting: { select: { status: true, startsAt: true } } },
      });
      if (!row) fail("Transcrição não encontrada ou fora da sua visibilidade.", "NOT_FOUND", 404);
      const names = await sellerNames(context.workspaceId, [row.ownerMemberId]);
      return { ...toView(row, names), meetingStatus: row.meeting?.status ?? null, meetingStartsAt: row.meeting?.startsAt.toISOString() ?? null };
    },

    /** Fila de calls sem lead identificado, para vínculo manual. */
    async listUnmatched(context: AuthenticatedContext) {
      const canSeeAll = canSeeAllFathomRecordings(context);
      const rows = await database.fathomRecording.findMany({
        where: { workspaceId: context.workspaceId, matchStatus: "UNMATCHED", ...(canSeeAll ? {} : { ownerMemberId: context.memberId }) },
        include: { lead: { select: { fullName: true } } },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      const names = await sellerNames(context.workspaceId, rows.map((row) => row.ownerMemberId));
      const states = canSeeAll
        ? await database.fathomSyncState.findMany({ where: { workspaceId: context.workspaceId, sellerKey: { not: PURGE_STATE_KEY } } })
        : [];
      return {
        canSeeAll,
        accounts: readFathomSellerAccounts(environment).filter((account) => account.workspaceId === context.workspaceId).map((account) => ({ key: account.key, memberId: account.memberId, apiConfigured: Boolean(account.apiKey), webhookConfigured: Boolean(account.webhookSecret) })),
        syncStates: states.map((state) => ({ sellerKey: state.sellerKey, lastSuccessAt: state.lastSuccessAt?.toISOString() ?? null, lastError: state.lastError })),
        recordings: rows.map((row) => {
          const view = toView(row, names);
          return { ...view, transcript: view.transcript.slice(0, 6) };
        }),
      };
    },

    async command(context: AuthenticatedContext, input: unknown) {
      const command = fathomCommandSchema.parse(input);
      const canSeeAll = canSeeAllFathomRecordings(context);
      if (command.action === "SYNC") {
        if (!canSeeAll) fail("Apenas administradores podem sincronizar o Fathom.", "FORBIDDEN", 403);
        const totals = { fetched: 0, matched: 0, unmatched: 0, ignored: 0 };
        for (const account of readFathomSellerAccounts(environment).filter((item) => item.workspaceId === context.workspaceId)) {
          const counts = await syncAccount(account, new Date(now().getTime() - BACKFILL_DAYS * DAY_MS));
          totals.fetched += counts.fetched;
          totals.matched += counts.matched;
          totals.unmatched += counts.unmatched;
          totals.ignored += counts.ignored;
        }
        return totals;
      }
      const row = await database.fathomRecording.findFirst({ where: { id: command.recordingId, workspaceId: context.workspaceId }, select: { id: true, ownerMemberId: true } });
      if (!row) fail("Transcrição não encontrada.", "NOT_FOUND", 404);
      if (!canSeeAll && row.ownerMemberId !== context.memberId) fail("Você só pode vincular as suas próprias calls.", "FORBIDDEN", 403);
      if (command.action === "IGNORE") {
        await database.fathomRecording.update({ where: { id: row.id }, data: { matchStatus: "IGNORED", matchMethod: "MANUAL", ignoredReason: "MANUAL", leadId: null, meetingId: null, matchedByActorId: context.actorId, matchedAt: now() } });
        return { id: row.id, matchStatus: "IGNORED" };
      }
      const lead = await database.lead.findFirst({ where: { id: command.leadId, workspaceId: context.workspaceId, deletedAt: null }, select: { id: true } });
      if (!lead) fail("Lead não encontrado.", "NOT_FOUND", 404);
      if (command.meetingId) {
        const meeting = await database.meeting.findFirst({ where: { id: command.meetingId, workspaceId: context.workspaceId, leadId: lead.id, deletedAt: null }, select: { id: true } });
        if (!meeting) fail("Reunião não encontrada para este lead.", "NOT_FOUND", 404);
      }
      await database.fathomRecording.update({
        where: { id: row.id },
        data: { matchStatus: "MATCHED", matchMethod: "MANUAL", ignoredReason: null, leadId: lead.id, meetingId: command.meetingId ?? null, matchedByActorId: context.actorId, matchedAt: now() },
      });
      return { id: row.id, matchStatus: "MATCHED", leadId: lead.id };
    },
  });
}

let singleton: ReturnType<typeof createFathomService> | undefined;
export function getFathomService() {
  singleton ??= createFathomService({ database: getDatabaseClient() });
  return singleton;
}
