import { redirect } from "next/navigation";

import { GrowthPlanPanel } from "@/app/financeiro/growth-plan-panel";
import { PageHeader } from "@/components/layout/page-header";
import { requirePageAuthentication } from "@/modules/auth/http/authentication-guards";
import { getGrowthPlanService } from "@/modules/growth-plan/application/growth-plan-service";
import { AccessDeniedError } from "@/modules/users/permissions/authorization-errors";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys } from "@/modules/users/permissions/permission-keys";

export type GrowthPlanQuery = Readonly<{ month?: string; year?: string; plan?: string; version?: string }>;

const headers = {
  metas: { title: "Metas", description: "Plano de crescimento aprovado × realizado do CRM, mês a mês." },
  forecasting: { title: "Forecasting", description: "Projeção do semestre a partir do 1º mês do plano: veredito, gráficos e onde mexer." },
} as const;

/** Tela própria de Metas ou Forecasting (fora das abas do Financeiro). */
export async function GrowthPlanPage({ view, searchParams }: Readonly<{ view: "metas" | "forecasting"; searchParams: Promise<GrowthPlanQuery> }>) {
  const context = await requirePageAuthentication();
  const query = await searchParams;
  const allowed = (await getAuthorizationService().authorize(context, PermissionKeys.GROWTH_PLAN_READ, { workspaceId: context.workspaceId, resourceType: "GrowthPlan" })).allowed;
  if (!allowed) redirect("/acesso-negado");
  const base = { ...(query.plan ? { plan: query.plan } : {}), ...(query.version ? { version: query.version } : {}) };
  const month = Number(query.month), year = Number(query.year);
  const selected = Number.isInteger(month) && month >= 1 && month <= 12 && Number.isInteger(year) && year >= 2000 && year <= 2200 ? `${year}-${String(month).padStart(2, "0")}` : null;
  let data;
  try {
    data = view === "forecasting"
      ? await getGrowthPlanService().forecast(context, base)
      : await getGrowthPlanService().screen(context, { ...base, ...(selected ? { month: selected } : {}) });
  } catch (error) {
    if (error instanceof AccessDeniedError) redirect("/acesso-negado");
    throw error;
  }
  const serializable = JSON.parse(JSON.stringify(data, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as typeof data;
  return <main className="page-canvas page-canvas-wide">
    <PageHeader eyebrow="Plano de crescimento" title={headers[view].title} description={headers[view].description} />
    <GrowthPlanPanel data={serializable} view={view} />
  </main>;
}
