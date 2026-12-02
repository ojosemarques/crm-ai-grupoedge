"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { meetingAgendaHref, type LeadMeetingsScreen } from "@/modules/meetings/domain/meeting-contracts";
import { workspaceDateAt } from "@/shared/core/time/workspace-time";
import { MeetingActions } from "@/modules/meetings/ui/meeting-actions";
import { MeetingQualificationBadge, MeetingSalesCallBadges } from "@/modules/meetings/ui/meeting-qualification-badge";
import { MeetingParticipantField } from "@/modules/meetings/ui/meeting-participant-field";
import { participantEmailsFromForm } from "@/modules/meetings/domain/meeting-participants";

const inputClass = "mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm";
const statusLabels = {
  SCHEDULED: "Agendada",
  CONFIRMED: "Confirmada",
  COMPLETED: "Realizada",
  CANCELLED: "Cancelada",
  NO_SHOW: "No-show",
  PENDING_STATUS: "Resultado pendente",
} as const;
const historyLabels = {
  SCHEDULED: "Agendada",
  CONFIRMED: "Confirmada",
  RESCHEDULED: "Remarcada",
  CANCELLED: "Cancelada",
  ATTENDED: "Comparecimento",
  NO_SHOW: "No-show",
} as const;

function formatDate(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone, dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

async function readResponse(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body && body.error && typeof body.error === "object" && "message" in body.error
      ? String(body.error.message)
      : "Não foi possível concluir a operação.";
    throw new Error(message);
  }
  return body;
}

export function LeadMeetingsWorkspace({
  screen,
  onCommitted,
}: Readonly<{ screen: LeadMeetingsScreen; onCommitted: () => Promise<void> }>) {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [agendaHref, setAgendaHref] = useState<string | null>(null);

  async function schedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setNotice(null);
    setAgendaHref(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadId: screen.leadId,
          opportunityId: data.get("opportunityId") || null,
          closerId: data.get("closerId"),
          title: data.get("title"),
          startsAtLocal: data.get("startsAtLocal"),
          durationMinutes: Number(data.get("durationMinutes")),
          observation: data.get("observation") || null,
          participantEmails: participantEmailsFromForm(data),
        }),
      });
      const body = await readResponse(response) as { result: { meetingId: string } };
      setAgendaHref(meetingAgendaHref(String(data.get("startsAtLocal")).slice(0, 10), body.result.meetingId));
      form.reset();
      setNotice(participantEmailsFromForm(data).length
        ? "Reunião agendada. Convite e lembretes do participante foram enfileirados."
        : "Reunião agendada e contexto encaminhado ao closer.");
      await onCommitted().catch(() => setNotice((message) => `${message} Consulte o evento na Agenda.`));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha inesperada.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div aria-labelledby="tab-meetings" className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]" id="panel-meetings" role="tabpanel">
      <section className="surface-panel p-5">
        <h2 className="text-lg font-semibold">Agendar reunião</h2>
        {screen.canSchedule ? (
          <form className="mt-4 grid gap-4" onSubmit={schedule}>
            <label className="text-sm">Closer<select className={inputClass} name="closerId" required><option value="">Selecione</option>{screen.closerOptions.map((closer) => <option key={closer.id} value={closer.id}>{closer.name}</option>)}</select></label>
            <label className="text-sm">Oportunidade<select className={inputClass} defaultValue={screen.opportunityOptions.length === 1 ? screen.opportunityOptions[0]!.id : ""} name="opportunityId"><option value="">Sem vínculo explícito</option>{screen.opportunityOptions.map((opportunity) => <option key={opportunity.id} value={opportunity.id}>{opportunity.name}</option>)}</select></label>
            <label className="text-sm">Título<input className={inputClass} name="title" required /></label>
            <label className="text-sm">Data e horário<input className={inputClass} name="startsAtLocal" required type="datetime-local" /></label>
            <label className="text-sm">Duração<select className={inputClass} defaultValue={screen.defaultDurationMinutes} name="durationMinutes"><option value="30">30 minutos</option><option value="40">40 minutos</option><option value="60">1 hora (60 minutos)</option></select></label>
            <MeetingParticipantField className="text-sm" inputClassName={inputClass} />
            <label className="text-sm">Observação<textarea className={inputClass} name="observation" /></label>
            <Button disabled={pending} type="submit">{pending ? "Agendando…" : "Agendar reunião"}</Button>
          </form>
        ) : <p className="mt-3 rounded-md border border-dashed p-4 text-sm text-muted-foreground">Para agendar, o lead precisa estar sem reunião ativa, deve existir um closer disponível e seu perfil deve ter permissão.</p>}
        {notice ? <p className="mt-3 text-sm" role="status">{notice}{agendaHref ? <> <a className="underline" href={agendaHref}>Abrir na agenda</a></> : null}</p> : null}
      </section>

      <section className="surface-panel bg-[var(--surface-subtle)] p-5">
        <h2 className="text-lg font-semibold">Histórico de reuniões</h2>
        {screen.meetings.length === 0 ? (
          <p className="mt-4 rounded-md border border-dashed p-6 text-sm text-muted-foreground">Nenhuma reunião registrada para este lead.</p>
        ) : (
          <ol className="mt-4 space-y-4">
            {screen.meetings.map((meeting) => (
              <li className="rounded-md border p-4" key={meeting.id}>
                <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold">{meeting.title}</p><p className="mt-1 text-sm">{meeting.closerName} · {formatDate(meeting.startsAt, screen.timeZone)} · {meeting.durationMinutes} min</p><p className="mt-1 text-xs text-muted-foreground">Calendário: {meeting.calendarSync.state === "NOT_LINKED" ? "não ligado" : meeting.calendarSync.state.toLowerCase().replaceAll("_", " ")}</p></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border px-2.5 py-1 text-xs">{statusLabels[meeting.operationalStatus]}</span>
                    {meeting.qualification ? <MeetingQualificationBadge qualification={meeting.qualification} /> : null}
                    <MeetingSalesCallBadges meeting={meeting} />
                  </div>
                </div>
                {meeting.observation ? <p className="mt-3 whitespace-pre-wrap text-sm">{meeting.observation}</p> : null}
                {meeting.participants.map((guest) => <p className="mt-3 text-sm" key={guest.email}>Participante: {guest.email}</p>)}
                {meeting.outcome ? <p className="mt-3 text-sm"><strong>Resultado:</strong> {meeting.outcome}</p> : null}
                <div className="mt-3 flex flex-wrap gap-3 text-sm font-medium"><Link className="underline" href={`/agenda/reunioes/${meeting.id}`}>Ver detalhes e briefing</Link><a className="underline" href={meetingAgendaHref(workspaceDateAt(new Date(meeting.startsAt), screen.timeZone), meeting.id)}>Abrir na agenda</a>{meeting.opportunityId ? <Link className="underline" href={`/oportunidades?opportunityId=${meeting.opportunityId}`}>Abrir oportunidade</Link> : null}</div>
                <MeetingActions meeting={meeting} onCommitted={onCommitted} />
                <details className="mt-4"><summary className="cursor-pointer text-sm font-medium">Ver histórico ({meeting.history.length})</summary><ol className="mt-3 space-y-2">{meeting.history.map((item) => <li className="border-l-2 pl-3 text-sm" key={item.id}><p>{historyLabels[item.action]} · {formatDate(item.occurredAt, screen.timeZone)}</p><p className="text-xs text-muted-foreground">{item.actorName}{item.reason ? ` · ${item.reason}` : ""}</p>{item.previousStartsAt && item.previousStartsAt !== item.newStartsAt ? <p className="text-xs text-muted-foreground">De {formatDate(item.previousStartsAt, screen.timeZone)} para {formatDate(item.newStartsAt, screen.timeZone)}</p> : null}</li>)}</ol></details>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
