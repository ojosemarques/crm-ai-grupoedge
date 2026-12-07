import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { getFathomService } from "@/modules/fathom/application/fathom-service";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";
import { enforceRateLimit, readLimitedBuffer, requestClientKey } from "@/shared/core/http/request-hardening";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type FathomWebhookRouteContext = Readonly<{ params: Promise<{ seller: string }> }>;

/** Webhook "new meeting content ready" do Fathom — um endereço por vendedor, cada um com o próprio segredo. */
export async function POST(request: NextRequest, routeContext: FathomWebhookRouteContext) {
  try {
    await enforceRateLimit("fathom-webhook", requestClientKey(request), { limit: 120, windowMs: 60_000 });
    const { seller } = await routeContext.params;
    const rawBody = (await readLimitedBuffer(request, 8 * 1024 * 1024)).toString("utf8");
    const result = await getFathomService().ingestWebhook(seller, {
      id: request.headers.get("webhook-id") ?? request.headers.get("svix-id"),
      timestamp: request.headers.get("webhook-timestamp") ?? request.headers.get("svix-timestamp"),
      signature: request.headers.get("webhook-signature") ?? request.headers.get("svix-signature"),
    }, rawBody);
    return NextResponse.json(result, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleRouteError(error, request);
  }
}
