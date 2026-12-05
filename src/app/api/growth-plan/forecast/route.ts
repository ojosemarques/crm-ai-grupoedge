import { NextRequest, NextResponse } from "next/server";

import { requireApiAuthentication } from "@/modules/auth/http/authentication-guards";
import { getGrowthPlanService } from "@/modules/growth-plan/application/growth-plan-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Séries plano × realizado × projeção, desvio, veredito do semestre, alavancas e snapshots. */
export async function GET(request: NextRequest) {
  try {
    const context = await requireApiAuthentication(request);
    const params = request.nextUrl.searchParams;
    const query = Object.fromEntries(["plan", "version"].flatMap((key) => params.get(key) ? [[key, params.get(key)!]] : []));
    const result = await getGrowthPlanService().forecast(context, query);
    return NextResponse.json({ result: JSON.parse(JSON.stringify(result, (_key, item) => typeof item === "bigint" ? item.toString() : item)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleRouteError(error); }
}
