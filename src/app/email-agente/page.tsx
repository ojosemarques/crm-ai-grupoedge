import { redirect } from "next/navigation";
import { CommercialHistory } from "@/components/leads/commercial-history";
import { RouteAutoRefresh } from "@/components/layout/route-auto-refresh";

import {
  ProspectingActivities,
  ProspectingMetrics,
  ProspectingNav,
  ProspectingStock,
  prospectingViews,
  type ProspectingView,
} from "@/app/email-agente/prospecting-workspace";
import { PreSalesPipelineWorkspace } from "@/app/pipeline/pre-sales-pipeline-workspace";
import { NegotiationWorkspace } from "@/app/pipeline/negotiation-workspace";
import { getNegotiationWorkspaceService, type NegotiationScreen } from "@/modules/pipelines/application/negotiation-workspace-service";
import { PageHeader } from "@/components/layout/page-header";
import { requirePageAuthentication } from "@/modules/auth/http/authentication-guards";
import { ACTIVE_PROSPECTING_PIPELINE_NAME } from "@/modules/pipelines/application/business-pipeline-navigation";
import { getPreSalesPipelineService } from "@/modules/pipelines/application/pre-sales-pipeline-service";
import { getProspectingWorkspaceService } from "@/modules/prospecting/application/prospecting-workspace-service";
import { ensureActiveProspectingPipeline } from "@/modules/settings/application/production-foundation-service";
import { AccessDeniedError } from "@/modules/users/permissions/authorization-errors";
import { getDatabaseClient } from "@/shared/core/database/client";
import { ApplicationError } from "@/shared/core/errors/application-error";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ActiveProspectingPage({ searchParams }: Readonly<{ searchParams: SearchParams }>) {
  const context = await requirePageAuthentication();
  const params = await searchParams;
  const requestedView = first(params.view);
  const view: ProspectingView = prospectingViews.includes(requestedView as ProspectingView) ? requestedView as ProspectingView : "pipeline";
  let pipelineScreen = null;
  let workspaceScreen = null;
  let negotiationScreen: NegotiationScreen | null = null;
  try {
    if (view === "negotiation") {
      const activeProspecting = await getDatabaseClient().pipeline.findFirst({
        where: { workspaceId: context.workspaceId, entityType: "LEAD", name: ACTIVE_PROSPECTING_PIPELINE_NAME, deletedAt: null },
        select: { id: true },
      });
      if (activeProspecting) {
        negotiationScreen = await getNegotiationWorkspaceService().getScreen(context, {
          pipelineId: activeProspecting.id,
          ...(first(params.month) ? { month: first(params.month) } : {}),
          ...(first(params.owner) ? { owner: first(params.owner) } : {}),
        });
      }
    } else if (view === "pipeline") {
      const database = getDatabaseClient();
      let activeProspecting = await database.pipeline.findFirst({
        where: { workspaceId: context.workspaceId, entityType: "LEAD", name: ACTIVE_PROSPECTING_PIPELINE_NAME, deletedAt: null },
        select: { id: true },
      });
      if (!activeProspecting) {
        await ensureActiveProspectingPipeline(database, context.workspaceId, context.actorId);
        activeProspecting = await database.pipeline.findFirstOrThrow({
          where: { workspaceId: context.workspaceId, entityType: "LEAD", name: ACTIVE_PROSPECTING_PIPELINE_NAME, deletedAt: null },
          select: { id: true },
        });
      }
      pipelineScreen = await getPreSalesPipelineService().getScreen(context, {
        pipelineId: activeProspecting.id,
        q: first(params.q), responsible: first(params.responsible), priority: first(params.priority), stageCode: first(params.stageCode), phoneType: first(params.phoneType), gender: first(params.gender), stateCode: first(params.stateCode),
      });
    } else {
      workspaceScreen = await getProspectingWorkspaceService().getScreen(context, {
        ...(first(params.status) ? { status: first(params.status) } : {}),
        ...(first(params.role) ? { role: first(params.role) } : {}),
        ...(first(params.stateCode) ? { stateCode: first(params.stateCode)?.toUpperCase() } : {}),
        ...(first(params.page) ? { page: first(params.page) } : {}),
        ...(first(params.activityPage) ? { activityPage: first(params.activityPage) } : {}),
        ...(first(params.emailPage) ? { emailPage: first(params.emailPage) } : {}),
        ...(first(params.metricsPreset) ? { metricsPreset: first(params.metricsPreset) } : {}),
        ...(first(params.metricsFrom) ? { metricsFrom: first(params.metricsFrom) } : {}),
        ...(first(params.metricsTo) ? { metricsTo: first(params.metricsTo) } : {}),
      });
    }
  } catch (error) {
    if (error instanceof AccessDeniedError) redirect("/acesso-negado");
    if (error instanceof ApplicationError && error.code === "INVALID_INPUT" && view === "metrics") redirect("/email-agente?view=metrics&metricsPreset=LAST_30_DAYS");
    if (error instanceof ApplicationError && error.code === "INVALID_INPUT" && view === "negotiation") redirect("/email-agente?view=negotiation");
    throw error;
  }

  return (
    <main className="page-canvas">
      <RouteAutoRefresh />
      <PageHeader
        description="Pipeline comercial integrado aos leads, ao Meu Dia, às atividades e aos indicadores do CRM."
        eyebrow="Negócios"
        title={ACTIVE_PROSPECTING_PIPELINE_NAME}
      />
      <ProspectingNav active={view} />
      {view === "pipeline" && pipelineScreen ? <PreSalesPipelineWorkspace basePath="/email-agente?view=pipeline" fixedQuery={{ view: "pipeline" }} initialView="board" key={pipelineScreen.pipelineId} screen={pipelineScreen} showGenderFilter showPhoneTypeFilter showStateFilter /> : null}
      {view === "negotiation" && negotiationScreen ? <NegotiationWorkspace basePath="/email-agente" screen={negotiationScreen} /> : null}
      {view === "stock" && workspaceScreen ? <ProspectingStock screen={workspaceScreen} /> : null}
      {view === "activities" && workspaceScreen ? <ProspectingActivities screen={workspaceScreen} /> : null}
      {view === "activities" ? <CommercialHistory basePath="/email-agente" context={context} params={params} pipelineName="Prospecção Ativa" /> : null}
      {view === "metrics" && workspaceScreen ? <ProspectingMetrics screen={workspaceScreen} /> : null}
    </main>
  );
}
