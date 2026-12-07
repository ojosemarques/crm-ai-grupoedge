import { parseFathomMeeting, type FathomMeeting } from "@/modules/fathom/domain/fathom-contracts";

const BASE_URL = "https://api.fathom.ai/external/v1";

export type FathomFetch = (input: string, init?: RequestInit) => Promise<Response>;

export class FathomApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "FathomApiError";
  }
}

async function getJson(fetcher: FathomFetch, apiKey: string, path: string): Promise<unknown> {
  const response = await fetcher(`${BASE_URL}${path}`, { headers: { "X-Api-Key": apiKey, Accept: "application/json" } });
  if (!response.ok) {
    await response.body?.cancel();
    throw new FathomApiError(`Fathom respondeu HTTP ${response.status} em ${path.split("?")[0]}.`, response.status);
  }
  return response.json();
}

export function createFathomApiClient(apiKey: string, fetcher: FathomFetch = (input, init) => fetch(input, init)) {
  return Object.freeze({
    /** Reuniões gravadas pela conta desde `createdAfter`, com transcrição, resumo e próximos passos. */
    async listMeetingsSince(createdAfter: Date, maxPages = 10): Promise<FathomMeeting[]> {
      const meetings: FathomMeeting[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < maxPages; page += 1) {
        const query = new URLSearchParams({
          created_after: createdAfter.toISOString(),
          include_transcript: "true",
          include_summary: "true",
          include_action_items: "true",
        });
        if (cursor) query.set("cursor", cursor);
        const body = await getJson(fetcher, apiKey, `/meetings?${query.toString()}`) as { items?: unknown[]; next_cursor?: string | null };
        for (const item of body.items ?? []) meetings.push(parseFathomMeeting(item));
        cursor = body.next_cursor?.trim() || null;
        if (!cursor) break;
      }
      return meetings;
    },

    /** Completa uma reunião recebida sem transcrição/resumo (webhook configurado sem esses campos). */
    async fillContent(meeting: FathomMeeting): Promise<FathomMeeting> {
      const [transcriptBody, summaryBody] = await Promise.all([
        meeting.transcript ? null : getJson(fetcher, apiKey, `/recordings/${meeting.recordingId}/transcript`),
        meeting.summaryMarkdown ? null : getJson(fetcher, apiKey, `/recordings/${meeting.recordingId}/summary`).catch(() => null),
      ]);
      const filled = parseFathomMeeting({
        recording_id: meeting.recordingId,
        recorded_by: { name: meeting.recordedByName, email: meeting.recordedByEmail },
        transcript: (transcriptBody as { transcript?: unknown } | null)?.transcript ?? [],
        default_summary: (summaryBody as { summary?: unknown } | null)?.summary ?? null,
      });
      return {
        ...meeting,
        transcript: meeting.transcript ?? filled.transcript,
        summaryMarkdown: meeting.summaryMarkdown ?? filled.summaryMarkdown,
      };
    },
  });
}
