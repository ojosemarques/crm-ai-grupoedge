import { NextRequest, NextResponse } from "next/server";

import { getRelationshipService } from "@/modules/relationship/application/relationship-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";
import { enforceRateLimit, readLimitedJson, requestClientKey } from "@/shared/core/http/request-hardening";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;

/** Resposta do formulário de onboarding enviada pelo cliente (link com token, sem login). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    await enforceRateLimit("relationship-form-submit", `${requestClientKey(request)}`, { limit: 10, windowMs: 60_000 });
    const result = await getRelationshipService().submitPublicForm(token, await readLimitedJson(request, 128 * 1_024));
    return NextResponse.json({ result }, { status: 201, headers });
  } catch (error) {
    return handleRouteError(error, request);
  }
}
