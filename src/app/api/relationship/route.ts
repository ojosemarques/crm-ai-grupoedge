import { NextRequest, NextResponse } from "next/server";

import { requireApiAuthentication } from "@/modules/auth/http/authentication-guards";
import { assertSameOrigin } from "@/modules/auth/http/request-security";
import { getRelationshipService } from "@/modules/relationship/application/relationship-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";
import { readLimitedJson } from "@/shared/core/http/request-hardening";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const jsonSafe = <T,>(value: T): T => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? Number(item) : item)) as T;

/** Relacionamento Clientes: quadro, atividades, histórico e relatórios (respeita o escopo do perfil). */
export async function GET(request: NextRequest) {
  try {
    const context = await requireApiAuthentication(request);
    const query = Object.fromEntries(request.nextUrl.searchParams.entries());
    return NextResponse.json({ result: jsonSafe(await getRelationshipService().screen(context, query)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleRouteError(error, request); }
}

/** Comandos do Relacionamento (ver relationship-contracts.ts). */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const context = await requireApiAuthentication(request);
    const result = await getRelationshipService().command(context, await readLimitedJson(request, 256 * 1024));
    return NextResponse.json({ result: jsonSafe(result) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleRouteError(error, request); }
}
