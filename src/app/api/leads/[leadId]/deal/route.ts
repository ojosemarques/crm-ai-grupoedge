import { NextRequest, NextResponse } from "next/server";

import { requireApiAuthentication } from "@/modules/auth/http/authentication-guards";
import { assertSameOrigin } from "@/modules/auth/http/request-security";
import { getPreSalesPipelineService } from "@/modules/pipelines/application/pre-sales-pipeline-service";
import { ApplicationError } from "@/shared/core/errors/application-error";
import { handleRouteError } from "@/shared/core/errors/route-error-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type DealRouteContext = Readonly<{
  params: Promise<{ leadId: string }>;
}>;

/** Atualiza data de retorno, valor previsto, previsão de fechamento e resumo da negociação. */
export async function POST(request: NextRequest, routeContext: DealRouteContext) {
  try {
    assertSameOrigin(request);
    const context = await requireApiAuthentication(request);
    const { leadId } = await routeContext.params;
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ApplicationError("Informe os dados da negociação.", {
        code: "INVALID_INPUT",
        statusCode: 400,
        expose: true,
      });
    }
    const result = await getPreSalesPipelineService().updateDeal(context, { ...body, leadId });
    return NextResponse.json(
      { result },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
