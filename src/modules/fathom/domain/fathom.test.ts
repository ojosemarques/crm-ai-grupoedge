import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { readFathomSellerAccounts } from "@/modules/fathom/application/fathom-config";
import { speakerBreakdown } from "@/modules/fathom/application/fathom-service";
import { verifyFathomWebhook } from "@/modules/fathom/application/fathom-signature";
import { hasClientVoice, parseFathomMeeting } from "@/modules/fathom/domain/fathom-contracts";
import { decideFathomMatch, meetCode, nameMatchScore, type FathomMeetingCandidate } from "@/modules/fathom/domain/fathom-matching";

const SELLER = "2dae1348-a2c9-47b1-aa6b-448d2a52b772";
const OTHER = "77ab66e3-bd01-42ff-a297-e307d0750ff7";

const payload = {
  title: "Reuniao Politizai + Wesley Cláudio",
  url: "https://fathom.video/calls/1",
  meeting_url: "https://meet.google.com/uxy-ipib-epx",
  share_url: "https://fathom.video/share/x",
  created_at: "2026-12-07T18:34:30Z",
  scheduled_start_time: "2026-12-07T18:00:00Z",
  scheduled_end_time: "2026-12-07T18:30:00Z",
  recording_id: 210336475,
  recording_start_time: "2026-12-07T18:02:09Z",
  recording_end_time: "2026-12-07T18:34:23Z",
  transcript_language: "pt",
  calendar_invitees: [{ name: "Vendedor Teste", email: "Vendedor@gmail.com", email_domain: "gmail.com", is_external: false }],
  recorded_by: { name: "Vendedor Teste", email: "vendedor@gmail.com", email_domain: "gmail.com", team: null },
  transcript: [
    { speaker: { display_name: "Vendedor Teste", matched_calendar_invitee_email: "vendedor@gmail.com" }, text: "Fala Wesley, tudo bem?", timestamp: "00:00:18" },
    { speaker: { display_name: "wesley ferreira claudio", matched_calendar_invitee_email: null }, text: "Tudo ótimo.", timestamp: "00:00:25" },
    { speaker: { display_name: "Vendedor Teste", matched_calendar_invitee_email: "vendedor@gmail.com" }, text: "Vamos lá.", timestamp: "00:01:05" },
  ],
  default_summary: { template_name: "general", markdown_formatted: "## Objetivo\n\n- [Item](https://fathom.video/calls/1?timestamp=10)" },
  action_items: [{ description: "Enviar proposta", user_generated: false, completed: false, recording_timestamp: "00:17:20", recording_playback_url: "https://fathom.video/calls/1?timestamp=1040", assignee: { name: "Vendedor Teste", email: "vendedor@gmail.com", team: null } }],
};

function candidate(overrides: Partial<FathomMeetingCandidate>): FathomMeetingCandidate {
  return { id: "m1", leadId: "l1", leadName: "WESLEY CLÁUDIO", ownerMemberId: SELLER, status: "SCHEDULED", startsAt: new Date("2026-12-07T18:00:00Z"), conferenceUrls: [], ...overrides };
}

describe("parseFathomMeeting", () => {
  it("normaliza a reunião e separa vendedor de cliente", () => {
    const meeting = parseFathomMeeting(payload);
    expect(meeting.recordingId).toBe(210336475);
    expect(meeting.recordedByEmail).toBe("vendedor@gmail.com");
    expect(meeting.transcript?.map((line) => line.role)).toEqual(["SELLER", "CLIENT", "SELLER"]);
    expect(meeting.transcript?.[2]?.seconds).toBe(65);
    expect(meeting.actionItems?.[0]?.description).toBe("Enviar proposta");
    expect(hasClientVoice(meeting.transcript ?? [])).toBe(true);
  });

  it("aceita o payload envelopado e transcrição ausente", () => {
    const meeting = parseFathomMeeting({ meeting: { ...payload, transcript: null } });
    expect(meeting.transcript).toBeNull();
  });

  it("call só com o vendedor não tem voz do cliente", () => {
    const meeting = parseFathomMeeting({ ...payload, transcript: [payload.transcript[0]] });
    expect(hasClientVoice(meeting.transcript ?? [])).toBe(false);
  });
});

describe("decideFathomMatch", () => {
  const base = { sellerMemberId: SELLER, meetingUrl: payload.meeting_url, referenceAt: new Date("2026-12-07T18:00:00Z"), nameHints: [payload.title, "wesley ferreira claudio"] };

  it("prioriza o mesmo link do Google Meet", () => {
    const decision = decideFathomMatch(base, [
      candidate({ id: "same-time", leadId: "other", leadName: "Almiro Santos" }),
      candidate({ id: "by-url", ownerMemberId: OTHER, startsAt: new Date("2026-12-07T19:00:00Z"), conferenceUrls: ["https://meet.google.com/uxy-ipib-epx"] }),
    ], []);
    expect(decision).toMatchObject({ kind: "MEETING", method: "MEET_URL", meeting: { id: "by-url" } });
  });

  it("usa o horário da agenda do vendedor e desempata pelo nome do lead", () => {
    const decision = decideFathomMatch({ ...base, meetingUrl: "https://meet.google.com/aaa-bbbb-ccc" }, [
      candidate({ id: "a", leadId: "la", leadName: "Paulo Cleffs" }),
      candidate({ id: "b", leadId: "lb", leadName: "Wesley Cláudio" }),
      candidate({ id: "c", leadId: "lc", leadName: "Wesley Cláudio", ownerMemberId: OTHER }),
    ], []);
    expect(decision).toMatchObject({ kind: "MEETING", method: "SCHEDULE", meeting: { id: "b" } });
  });

  it("ignora reuniões canceladas e fora da janela", () => {
    const decision = decideFathomMatch({ ...base, meetingUrl: null }, [
      candidate({ id: "cancelled", status: "CANCELLED" }),
      candidate({ id: "late", startsAt: new Date("2026-12-07T19:30:00Z") }),
    ], []);
    expect(decision).toEqual({ kind: "NONE", reason: "NO_CANDIDATE" });
  });

  it("empate real de horário sem pista de nome vai para a fila manual", () => {
    const decision = decideFathomMatch({ ...base, meetingUrl: null, nameHints: ["Reunião de diagnóstico"] }, [
      candidate({ id: "a", leadId: "la", leadName: "Paulo Cleffs" }),
      candidate({ id: "b", leadId: "lb", leadName: "Almiro Santos" }),
    ], []);
    expect(decision).toEqual({ kind: "NONE", reason: "AMBIGUOUS_SCHEDULE" });
  });

  it("link externo sem agenda: casa pelo nome do lead do vendedor", () => {
    const decision = decideFathomMatch({ ...base, meetingUrl: null }, [], [
      { id: "l-wesley", fullName: "Wesley Cláudio" },
      { id: "l-other", fullName: "Weslen Aquino" },
    ]);
    expect(decision).toEqual({ kind: "LEAD", leadId: "l-wesley", method: "LEAD_NAME" });
  });

  it("não chuta quando dois leads têm o mesmo nome", () => {
    const decision = decideFathomMatch({ ...base, meetingUrl: null }, [], [
      { id: "1", fullName: "Wesley Cláudio" },
      { id: "2", fullName: "Wesley Cláudio" },
    ]);
    expect(decision).toEqual({ kind: "NONE", reason: "AMBIGUOUS_LEAD_NAME" });
  });
});

describe("helpers", () => {
  it("extrai o código do Meet", () => {
    expect(meetCode("https://meet.google.com/UXY-IPIB-EPX?authuser=0")).toBe("uxy-ipib-epx");
    expect(meetCode("https://zoom.us/j/1")).toBeNull();
  });

  it("exige o primeiro nome do lead", () => {
    expect(nameMatchScore("Matheus de Castro Siqueira", ["Matheus de Castro Siqueira"])).toBeGreaterThan(1);
    expect(nameMatchScore("Matheus de Castro", ["Castro"])).toBe(0);
  });

  it("calcula o tempo de fala por pessoa", () => {
    const meeting = parseFathomMeeting(payload);
    const speakers = speakerBreakdown(meeting.transcript ?? [], 125);
    expect(speakers[0]).toMatchObject({ role: "SELLER", lines: 2, seconds: 7 + 60 });
    expect(speakers[1]).toMatchObject({ role: "CLIENT", lines: 1, seconds: 40 });
  });

  it("lê as contas de vendedor do ambiente", () => {
    const accounts = readFathomSellerAccounts({
      FATHOM_WORKSPACE_ID: "f99613d9-f4a1-449e-a19f-ed9ec3d46105",
      FATHOM_SELLERS: `ede=${SELLER}, jhon=${OTHER}, ruim=nao-uuid`,
      FATHOM_EDE_API_KEY: "k1",
      FATHOM_EDE_WEBHOOK_SECRET: "whsec_x",
    });
    expect(accounts.map((account) => [account.key, Boolean(account.apiKey), Boolean(account.webhookSecret)])).toEqual([["ede", true, true], ["jhon", false, false]]);
  });
});

describe("verifyFathomWebhook", () => {
  const key = Buffer.from("0123456789abcdef0123456789abcdef");
  const secret = `whsec_${key.toString("base64")}`;
  const now = new Date("2026-12-07T18:40:00Z");
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const body = JSON.stringify(payload);
  const signature = `v1,${createHmac("sha256", key).update(`msg_1.${timestamp}.${body}`).digest("base64")}`;

  it("aceita a assinatura válida", () => {
    expect(() => verifyFathomWebhook(secret, { id: "msg_1", timestamp, signature: `v1,invalido ${signature}` }, body, now)).not.toThrow();
  });

  it("recusa corpo adulterado, segredo errado e timestamp velho", () => {
    expect(() => verifyFathomWebhook(secret, { id: "msg_1", timestamp, signature }, `${body} `, now)).toThrow(/Assinatura/);
    expect(() => verifyFathomWebhook(`whsec_${Buffer.from("x".repeat(32)).toString("base64")}`, { id: "msg_1", timestamp, signature }, body, now)).toThrow(/Assinatura/);
    expect(() => verifyFathomWebhook(secret, { id: "msg_1", timestamp, signature }, body, new Date(now.getTime() + 10 * 60_000))).toThrow(/janela/);
    expect(() => verifyFathomWebhook(null, { id: "msg_1", timestamp, signature }, body, now)).toThrow(/configurado/);
  });
});
