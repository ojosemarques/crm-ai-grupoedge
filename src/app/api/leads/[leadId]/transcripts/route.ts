import { NextRequest, NextResponse } from "next/server";

import { requireApiAuthentication } from "@/modules/auth/http/authentication-guards";
import { getFathomService } from "@/modules/fathom/application/fathom-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type LeadTranscriptsRouteContext = Readonly<{ params: Promise<{ leadId: string }> }>;

/** Transcrições das calls de vendas (Fathom) vinculadas ao lead. */
export async function GET(request: NextRequest, routeContext: LeadTranscriptsRouteContext) {
  try {
    const context = await requireApiAuthentication(request);
    const { leadId } = await routeContext.params;
    const result = await getFathomService().getLeadTranscripts(context, leadId);
    return NextResponse.json({ result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error);
  }
}
