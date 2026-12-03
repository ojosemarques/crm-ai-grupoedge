import { redirect } from "next/navigation";

import { AgendaWorkspace } from "@/app/agenda/agenda-workspace";
import { LeadHistoryContent } from "@/app/leads/[leadId]/historico/lead-history-content";
import { LeadHistoryModal } from "@/app/pipeline/lead-history-modal";
import { PageHeader } from "@/components/layout/page-header";
import { requirePageAuthentication } from "@/modules/auth/http/authentication-guards";
import { getMeetingService } from "@/modules/meetings/application/meeting-service";
import { AccessDeniedError } from "@/modules/users/permissions/authorization-errors";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
function first(value: string | string[] | undefined) { return Array.isArray(value) ? value[0] : value; }
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function agendaHrefWithout(params: Record<string, string | string[] | undefined>, key: string) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    const item = first(value);
    if (name !== key && item !== undefined) query.set(name, item);
  }
  const search = query.toString();
  return search ? `/agenda?${search}` : "/agenda";
}

export default async function AgendaPage({ searchParams }: Readonly<{ searchParams: SearchParams }>) {
  const context = await requirePageAuthentication();
  const params = await searchParams;
  const meetingService = getMeetingService();
  const meetingId = first(params.meetingId);
  let screen;
  let selectedLead;
  try {
    [screen, selectedLead] = await Promise.all([
      meetingService.getAgenda(context, {
        view: first(params.view),
        date: first(params.date),
        closerId: first(params.closerId),
        ...(meetingId ? { meetingId } : {}),
      }),
      meetingService.getScheduleLeadOption(context, first(params.leadId)),
    ]);
  } catch (error) {
    if (error instanceof AccessDeniedError) redirect("/acesso-negado");
    throw error;
  }
  const selectedMeeting = screen.meetings.find((meeting) => meeting.id === meetingId);
  const leadFileId = first(params.ficha);
  return (
    <main className="page-canvas">
      <PageHeader
        description="Suas reuniões e atividades, em um só calendário."
        eyebrow="Agenda do closer"
        meta={`Dados exibidos em ${screen.timeZone}`}
        title="Agenda"
      />
      <AgendaWorkspace
        initialLead={selectedLead}
        initialMeetingId={selectedMeeting?.id}
        initialScreen={screen}
        key={`${selectedLead?.id ?? ""}:${selectedMeeting?.id ?? ""}`}
      />
      {leadFileId && uuidPattern.test(leadFileId) ? (
        <LeadHistoryModal closeHref={agendaHrefWithout(params, "ficha")} closeLabel="Fechar ficha e voltar à agenda" compact key={leadFileId}>
          <LeadHistoryContent autoOpenActivityPanel={false} embedded leadId={leadFileId} />
        </LeadHistoryModal>
      ) : null}
    </main>
  );
}
