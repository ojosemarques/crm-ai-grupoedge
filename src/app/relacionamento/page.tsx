import { redirect } from "next/navigation";

import { PageHeader } from "@/components/layout/page-header";
import { requirePageAuthentication } from "@/modules/auth/http/authentication-guards";
import { getRelationshipService } from "@/modules/relationship/application/relationship-service";
import { AccessDeniedError } from "@/modules/users/permissions/authorization-errors";
import { ApplicationError } from "@/shared/core/errors/application-error";

import { RelationshipWorkspace } from "./relationship-workspace";
import type { RelationshipScreen } from "./relationship-types";

export const dynamic = "force-dynamic";

/** Relacionamento Clientes: onboarding, atividades, pedidos ao cliente, demandas, saúde, relatório e renovação. */
export default async function RelationshipPage({ searchParams }: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  const context = await requirePageAuthentication();
  const params = await searchParams;
  const query = Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  let screen;
  try {
    screen = await getRelationshipService().screen(context, query);
  } catch (error) {
    if (error instanceof AccessDeniedError || (error instanceof ApplicationError && error.code === "ACCESS_DENIED")) redirect("/acesso-negado");
    throw error;
  }
  const data = JSON.parse(JSON.stringify(screen, (_key, item) => typeof item === "bigint" ? Number(item) : item)) as RelationshipScreen;
  return <main className="page-canvas page-canvas-wide">
    <PageHeader eyebrow="Clientes" title="Relacionamento Clientes" description="Onboarding, atividades, pedidos ao cliente, demandas, saúde e relatório semanal de cada cliente, num só lugar." />
    <RelationshipWorkspace data={data} />
  </main>;
}
