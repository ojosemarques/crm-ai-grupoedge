import { NextRequest, NextResponse } from "next/server";

import { requireApiAuthentication } from "@/modules/auth/http/authentication-guards";
import { getRoadmapService } from "@/modules/roadmap/application/roadmap-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Check-ins e histórico (eventos com diff, quem e quando) de uma entidade do roadmap. */
export async function GET(request: NextRequest) {
  try {
    const context = await requireApiAuthentication(request);
    const params = request.nextUrl.searchParams;
    const result = await getRoadmapService().item(context, { roadmapId: params.get("roadmapId"), entityType: params.get("type"), id: params.get("id") });
    return NextResponse.json({ result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleRouteError(error); }
}
