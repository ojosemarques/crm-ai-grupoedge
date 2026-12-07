import { redirect } from "next/navigation";

import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { requirePageAuthentication } from "@/modules/auth/http/authentication-guards";
import { getRoadmapService } from "@/modules/roadmap/application/roadmap-service";
import { AccessDeniedError } from "@/modules/users/permissions/authorization-errors";
import { getAuthorizationService } from "@/modules/users/permissions/authorization-service";
import { PermissionKeys } from "@/modules/users/permissions/permission-keys";

import type { RoadmapData } from "./roadmap-ui";
import { RoadmapWorkspace, type RoadmapView } from "./roadmap-workspace";

export type RoadmapQuery = Readonly<{ item?: string; view?: string; key?: string; version?: string }>;

/** Financeiro › Estratégia: o mapa vivo da estratégia (roadmap), com cinco visões sobre os mesmos dados. */
export async function RoadmapPage({ view, searchParams }: Readonly<{ view: RoadmapView; searchParams: Promise<RoadmapQuery> }>) {
  const context = await requirePageAuthentication();
  const query = await searchParams;
  const allowed = (await getAuthorizationService().authorize(context, PermissionKeys.ROADMAP_READ, { workspaceId: context.workspaceId, resourceType: "Roadmap" })).allowed;
  if (!allowed) redirect("/acesso-negado");
  const version = Number(query.version);
  const filter = { ...(query.key && /^[a-z0-9][a-z0-9_-]{2,79}$/.test(query.key) ? { key: query.key } : {}), ...(query.key && Number.isInteger(version) && version > 0 ? { version } : {}) };
  let data;
  try {
    data = await getRoadmapService().screen(context, filter);
  } catch (error) {
    if (error instanceof AccessDeniedError) redirect("/acesso-negado");
    throw error;
  }
  const header = <PageHeader eyebrow="Financeiro" title="Estratégia" description="O mapa da estratégia: objetivos, metas, iniciativas, marcos, decisões e riscos num só lugar." />;
  if (data.empty) {
    return <main className="page-canvas page-canvas-wide">
      {header}
      <EmptyState title="Nenhum roadmap carregado" description="Rode `pnpm roadmap:seed` (ou aplique a migração do seed) para criar o Roadmap 2027 em rascunho." />
    </main>;
  }
  const serializable = JSON.parse(JSON.stringify(data, (_key, item) => typeof item === "bigint" ? Number(item) : item)) as RoadmapData;
  const item = typeof query.item === "string" && /^[A-Za-z0-9-]{1,20}$/.test(query.item) ? query.item : null;
  return <main className="page-canvas page-canvas-wide">
    {header}
    <RoadmapWorkspace data={serializable} initialItem={item} initialSubview={query.view ?? null} view={view} />
  </main>;
}
