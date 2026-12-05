import { NextRequest, NextResponse } from "next/server";

import { requireApiAuthentication } from "@/modules/auth/http/authentication-guards";
import { assertSameOrigin } from "@/modules/auth/http/request-security";
import { getGrowthPlanService } from "@/modules/growth-plan/application/growth-plan-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";
import { readLimitedJson } from "@/shared/core/http/request-hardening";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function jsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as T;
}

/** Plano, premissas, metas, realizado do mês e status de cada linha. */
export async function GET(request: NextRequest) {
  try {
    const context = await requireApiAuthentication(request);
    const params = request.nextUrl.searchParams;
    const query = Object.fromEntries(["plan", "month", "version"].flatMap((key) => params.get(key) ? [[key, params.get(key)!]] : []));
    return NextResponse.json({ result: jsonSafe(await getGrowthPlanService().screen(context, query)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleRouteError(error); }
}

/** Ações: CREATE_DRAFT, UPDATE_DRAFT, RECALCULATE_TARGETS, PUBLISH, NEW_VERSION, RETIRE, UPDATE_COST_MAPPING, SET_ACTUAL_OVERRIDE, FREEZE_FORECAST. */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const context = await requireApiAuthentication(request);
    const result = await getGrowthPlanService().command(context, await readLimitedJson(request, 256 * 1024));
    return NextResponse.json({ result: jsonSafe(result) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleRouteError(error); }
}
