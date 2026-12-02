"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  meetingCloseChanceLabels, meetingCloseChances, meetingLeadProfileLabels, meetingLeadProfiles, meetingQualificationLabels, meetingQualifications,
  type CloserOption, type MeetingListItem,
} from "@/modules/meetings/domain/meeting-contracts";
import { participantEmailsFromForm } from "@/modules/meetings/domain/meeting-participants";
import { MeetingParticipantField } from "./meeting-participant-field";

type Action = "RESCHEDULE" | "CANCEL" | "ATTENDED" | "NO_SHOW" | "EDIT" | "REASSIGN";
type Notice = Readonly<{ kind: "success" | "error"; message: string }>;

const inputClass = "mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm";

function localDateTimeInput(value: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

async function readResponse(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body && typeof body.error === "object" && body.error && "message" in body.error
      ? String(body.error.message)
      : "Não foi possível alterar a reunião.";
    throw new Error(message);
  }
}

export function MeetingActions({
  meeting,
  onCommitted,
  onOpenLead,
  reassignmentCloserOptions,
}: Readonly<{ meeting: MeetingListItem; onCommitted: () => Promise<void>; onOpenLead?: () => void; reassignmentCloserOptions?: readonly CloserOption[] }>) {
  const [action, setAction] = useState<Action | null>(null);
  const [editStatus, setEditStatus] = useState(meeting.status);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [leadProfile, setLeadProfile] = useState("");
  const active = meeting.status === "SCHEDULED" || meeting.status === "CONFIRMED";
  const reassignmentTargets = reassignmentCloserOptions?.filter((closer) => closer.id !== meeting.ownerMemberId);
  const canReassign = meeting.canWrite && Boolean(reassignmentTargets?.length);

  async function post(payload: Record<string, unknown>) {
    setPending(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/meetings/${meeting.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, expectedRevision: meeting.revision }),
      });
      await readResponse(response);
      setAction(null);
      setNotice({ kind: "success", message: "Reunião atualizada com histórico preservado." });
      await onCommitted();
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Falha inesperada." });
    } finally {
      setPending(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    const data = new FormData(event.currentTarget);
    const common = { action };
    if (action === "REASSIGN") {
      await post({ ...common, closerId: data.get("closerId"), reason: data.get("reason") });
      return;
    }
    if (action === "EDIT") {
      await post({
        ...common,
        title: data.get("title"),
        startsAtLocal: data.get("startsAtLocal"),
        durationMinutes: Number(data.get("durationMinutes")),
        status: data.get("status"),
        observation: data.get("observation") || null,
        participantEmails: participantEmailsFromForm(data),
        outcome: data.get("outcome") || null,
        ...(editStatus === "COMPLETED" && meeting.canChooseLeadDestination ? { leadDestination: data.get("leadDestination") } : {}),
        reason: data.get("reason"),
      });
      return;
    }
    if (action === "RESCHEDULE") {
      await post({
        ...common,
        startsAtLocal: data.get("startsAtLocal"),
        durationMinutes: Number(data.get("durationMinutes")),
        reason: data.get("reason"),
      });
      return;
    }
    if (action === "ATTENDED") {
      await post({
        ...common,
        qualification: data.get("qualification"),
        leadProfile: data.get("leadProfile"),
        ...(data.get("leadProfile") === "OTHER" ? { leadProfileOther: data.get("leadProfileOther") } : {}),
        closeChance: data.get("closeChance"),
        outcome: data.get("outcome"),
        ...(meeting.canChooseLeadDestination ? { leadDestination: data.get("leadDestination") } : {}),
      });
      return;
    }
    await post({
      ...common,
      reason: data.get("reason"),
      nextAction: {
        title: data.get("nextActionTitle"),
        dueAtLocal: data.get("nextActionDueAtLocal"),
      },
    });
  }

  if (!meeting.canWrite && !onOpenLead) return null;

  return (
    <div className="mt-3 border-t pt-3">
      <div className="flex flex-wrap gap-2">
        {meeting.canWrite ? <>
        {active && meeting.status === "SCHEDULED" ? (
          <Button disabled={pending} onClick={() => void post({ action: "CONFIRM" })} size="sm" type="button">
            Confirmar
          </Button>
        ) : null}
        {active ? <>
          <Button disabled={pending} onClick={() => setAction("RESCHEDULE")} size="sm" type="button" variant="secondary">Remarcar</Button>
          <Button disabled={pending} onClick={() => setAction("CANCEL")} size="sm" type="button" variant="secondary">Cancelar</Button>
          <Button disabled={pending} onClick={() => setAction("ATTENDED")} size="sm" type="button" variant="secondary">Compareceu</Button>
          <Button disabled={pending} onClick={() => setAction("NO_SHOW")} size="sm" type="button" variant="secondary">No-show</Button>
        </> : null}
        <Button disabled={pending} onClick={() => { setEditStatus(meeting.status); setAction("EDIT"); }} size="sm" type="button" variant="secondary">Editar reunião</Button>
        </> : null}
        {reassignmentTargets ? (
          <Button aria-describedby={!canReassign ? `reassign-help-${meeting.id}` : undefined} disabled={pending || !canReassign} onClick={() => setAction("REASSIGN")} size="sm" type="button" variant="secondary">Alterar vendedor</Button>
        ) : null}
        {onOpenLead ? <Button disabled={pending} onClick={onOpenLead} size="sm" type="button" variant="secondary">Ir ao lead</Button> : null}
      </div>
      {reassignmentTargets && !canReassign ? (
        <p className="mt-2 text-xs text-muted-foreground" id={`reassign-help-${meeting.id}`}>Para alterar o vendedor, é preciso ter acesso de gestão à reunião e outro vendedor ativo no seu escopo.</p>
      ) : null}
      {action ? (
        <form className="mt-3 grid gap-3 rounded-md border bg-muted/40 p-3 sm:grid-cols-2" onSubmit={submit}>
          {action === "EDIT" ? (
            <>
              <label className="text-sm sm:col-span-2">Título<input className={inputClass} defaultValue={meeting.title} name="title" required /></label>
              <label className="text-sm">Status{active ? <input name="status" type="hidden" value={editStatus} /> : null}<select className={inputClass} disabled={active} name={active ? undefined : "status"} onChange={(event) => setEditStatus(event.target.value as typeof meeting.status)} value={editStatus}><option value="SCHEDULED">Agendada</option><option value="CONFIRMED">Confirmada</option><option value="COMPLETED">Realizada</option><option value="CANCELLED">Cancelada</option><option value="NO_SHOW">No-show</option></select></label>
              <label className="text-sm">Data e hora<input className={inputClass} defaultValue={localDateTimeInput(meeting.startsAt, meeting.timeZone)} name="startsAtLocal" required type="datetime-local" /></label>
              <label className="text-sm">Duração<select className={inputClass} defaultValue={meeting.durationMinutes} name="durationMinutes"><option value="30">30 minutos</option><option value="40">40 minutos</option><option value="60">1 hora (60 minutos)</option></select></label>
              <MeetingParticipantField className="text-sm sm:col-span-2" defaultEmails={meeting.participants.map((guest) => guest.email)} inputClassName={inputClass} />
              <label className="text-sm">Resultado ou motivo final<textarea className={inputClass} defaultValue={meeting.outcome ?? ""} minLength={3} name="outcome" required={editStatus === "COMPLETED" || editStatus === "NO_SHOW"} /></label>
              {editStatus === "COMPLETED" && meeting.canChooseLeadDestination ? <LeadDestinationField /> : null}
              <label className="text-sm sm:col-span-2">Observação<textarea className={inputClass} defaultValue={meeting.observation ?? ""} name="observation" /></label>
              <label className="text-sm sm:col-span-2">Motivo da correção<textarea className={inputClass} minLength={3} name="reason" required /></label>
              <p className="text-xs text-muted-foreground sm:col-span-2">A alteração gera uma nova revisão e preserva o registro anterior no histórico.</p>
            </>
          ) : action === "REASSIGN" ? (
            <>
              <label className="text-sm sm:col-span-2">Novo vendedor<select className={inputClass} defaultValue="" name="closerId" required><option value="" disabled>Selecione o vendedor</option>{reassignmentTargets?.map((closer) => <option key={closer.id} value={closer.id}>{closer.name}</option>)}</select></label>
              <label className="text-sm sm:col-span-2">Motivo da alteração<textarea className={inputClass} minLength={3} maxLength={2000} name="reason" required /></label>
            </>
          ) : action === "RESCHEDULE" ? (
            <>
              <label className="text-sm">Nova data e hora<input className={inputClass} name="startsAtLocal" required type="datetime-local" /></label>
              <label className="text-sm">Duração<select className={inputClass} defaultValue={meeting.durationMinutes === 60 ? 60 : 30} name="durationMinutes"><option value="30">30 minutos</option><option value="40">40 minutos</option><option value="60">1 hora (60 minutos)</option></select></label>
              <label className="text-sm sm:col-span-2">Motivo<textarea className={inputClass} name="reason" required /></label>
            </>
          ) : (
            <>
              {action === "ATTENDED" ? (
                <label className="text-sm sm:col-span-2">
                  Qualificação
                  <select className={inputClass} defaultValue="" name="qualification" required>
                    <option disabled value="">Selecione a qualificação</option>
                    {meetingQualifications.map((tier) => <option key={tier} value={tier}>{meetingQualificationLabels[tier]}</option>)}
                  </select>
                </label>
              ) : null}
              {action === "ATTENDED" ? (
                <>
                  <label className="text-sm">
                    Perfil do lead
                    <select className={inputClass} name="leadProfile" onChange={(event) => setLeadProfile(event.target.value)} required value={leadProfile}>
                      <option disabled value="">Selecione o perfil</option>
                      {meetingLeadProfiles.map((profile) => <option key={profile} value={profile}>{meetingLeadProfileLabels[profile]}</option>)}
                    </select>
                  </label>
                  <label className="text-sm">
                    Chance de fechamento
                    <select className={inputClass} defaultValue="" name="closeChance" required>
                      <option disabled value="">Selecione a chance</option>
                      {meetingCloseChances.map((chance) => <option key={chance} value={chance}>{meetingCloseChanceLabels[chance]}</option>)}
                    </select>
                  </label>
                  {leadProfile === "OTHER" ? (
                    <label className="text-sm sm:col-span-2">Qual perfil?<input className={inputClass} maxLength={200} minLength={2} name="leadProfileOther" placeholder="Ex.: Marqueteiro, consultor, esposo do vereador" required /></label>
                  ) : null}
                </>
              ) : null}
              <label className="text-sm sm:col-span-2">{action === "ATTENDED" ? "Resumo da reunião" : "Motivo"}<textarea className={inputClass} minLength={3} name={action === "ATTENDED" ? "outcome" : "reason"} required /></label>
              {action === "ATTENDED" && meeting.canChooseLeadDestination ? <LeadDestinationField /> : null}
              {action !== "ATTENDED" ? <>
                <label className="text-sm">Próxima ação<input className={inputClass} name="nextActionTitle" required /></label>
                <label className="text-sm">Prazo da próxima ação<input className={inputClass} name="nextActionDueAtLocal" required type="datetime-local" /></label>
                <p className="text-xs text-muted-foreground sm:col-span-2">A próxima ação é explícita para que o lead não fique sem acompanhamento.</p>
              </> : null}
            </>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <Button disabled={pending} size="sm" type="submit">{pending ? "Salvando…" : action === "EDIT" || action === "REASSIGN" ? "Salvar alterações" : "Confirmar ação"}</Button>
            <Button onClick={() => setAction(null)} size="sm" type="button" variant="secondary">Voltar</Button>
          </div>
        </form>
      ) : null}
      {notice ? <p className={`mt-2 text-sm ${notice.kind === "error" ? "text-red-700" : "text-emerald-700"}`} role={notice.kind === "error" ? "alert" : "status"}>{notice.message}</p> : null}
    </div>
  );
}

function LeadDestinationField() {
  return <label className="text-sm sm:col-span-2">Para onde mover o lead?<select className={inputClass} defaultValue="" name="leadDestination" required><option value="" disabled>Selecione a etapa após a reunião</option><option value="MEETING_COMPLETED">Reunião feita</option><option value="PROPOSAL">Proposta</option></select></label>;
}
