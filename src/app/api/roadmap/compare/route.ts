import { NextRequest, NextResponse } from "next/server";

import { requireApiAuthentication } from "@/modules/auth/http/authentication-guards";
import { getRoadmapService } from "@/modules/roadmap/application/roadmap-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** O que mudou no roadmap desde um snapshot (aprovação, manual ou automático). */
export async function GET(request: NextRequest) {
  try {
    const context = await requireApiAuthentication(request);
    const params = request.nextUrl.searchParams;
    const result = await getRoadmapService().compare(context, { roadmapId: params.get("roadmapId"), snapshotId: params.get("snapshotId") });
    return NextResponse.json({ result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleRouteError(error); }
}
