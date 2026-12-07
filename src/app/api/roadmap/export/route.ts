import { NextRequest, NextResponse } from "next/server";

import { requireApiAuthentication } from "@/modules/auth/http/authentication-guards";
import { getRoadmapService } from "@/modules/roadmap/application/roadmap-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** JSON do roadmap inteiro no formato do Anexo A (o mesmo que a importação aceita). */
export async function GET(request: NextRequest) {
  try {
    const context = await requireApiAuthentication(request);
    const params = request.nextUrl.searchParams;
    const query = Object.fromEntries(["key", "version", "roadmapId"].flatMap((key) => params.get(key) ? [[key, params.get(key)!]] : []));
    const document = await getRoadmapService().exportDocument(context, query);
    return new NextResponse(JSON.stringify(document, null, 1), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${document.key}-v${document.version ?? 1}.json"`, "Cache-Control": "no-store" },
    });
  } catch (error) { return handleRouteError(error); }
}
