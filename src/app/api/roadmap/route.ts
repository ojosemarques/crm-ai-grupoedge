import { NextRequest, NextResponse } from "next/server";

import { requireApiAuthentication } from "@/modules/auth/http/authentication-guards";
import { assertSameOrigin } from "@/modules/auth/http/request-security";
import { getRoadmapService } from "@/modules/roadmap/application/roadmap-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";
import { readLimitedJson } from "@/shared/core/http/request-hardening";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const jsonSafe = <T,>(value: T): T => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? Number(item) : item)) as T;

/** Roadmap ativo (ou ?key=&version=) com objetivos, KPIs, iniciativas, marcos, decisões, riscos, gatilhos e gráficos. */
export async function GET(request: NextRequest) {
  try {
    const context = await requireApiAuthentication(request);
    const params = request.nextUrl.searchParams;
    const query = Object.fromEntries(["key", "version"].flatMap((key) => params.get(key) ? [[key, params.get(key)!]] : []));
    return NextResponse.json({ result: jsonSafe(await getRoadmapService().screen(context, query)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleRouteError(error); }
}

/** Ações: UPDATE, CREATE, ARCHIVE, SET_LINKS, REORDER_TASKS, CHECKIN, ADD_READING, REVIEW_MILESTONE, DECIDE, SET_TRIGGER_STATE, APPROVE, SNAPSHOT, IMPORT. */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const context = await requireApiAuthentication(request);
    const result = await getRoadmapService().command(context, await readLimitedJson(request, 1024 * 1024));
    return NextResponse.json({ result: jsonSafe(result) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleRouteError(error); }
}
