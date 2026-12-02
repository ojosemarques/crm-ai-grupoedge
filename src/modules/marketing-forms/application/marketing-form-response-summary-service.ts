import type { PrismaClient } from "@/generated/prisma/client";
import { EXTERNAL_QUIZ_IDS, readExternalQuizResponse } from "@/modules/acquisition-api/domain/external-quiz-contracts";
import { metaNativeResponseSchema, readableMetaNativeValue } from "@/modules/acquisition-api/domain/meta-native-answers";
import {
  summarizeMarketingFormAnswers,
  type MarketingFormResponseSummary,
} from "@/modules/marketing-forms/domain/marketing-form-response-summary";

const PARTIAL_LEAD_KEY = "marketing-form-partial-lead:";

export async function responsesByLead(
  database: PrismaClient,
  workspaceId: string,
  leadIds: readonly string[],
): Promise<ReadonlyMap<string, readonly MarketingFormResponseSummary[]>> {
  const uniqueLeadIds = [...new Set(leadIds)];
  if (uniqueLeadIds.length === 0) return new Map();
  const submissions = await database.leadFormSubmission.findMany({
    where: {
      workspaceId,
      leadId: { in: uniqueLeadIds },
      OR: [
        ...EXTERNAL_QUIZ_IDS.map((id) => ({ channel: "FORM" as const, rawPayload: { path: ["quizResponse", "quiz", "id"], equals: id } })),
        { marketingFormId: { not: null }, marketingFormVersionId: { not: null }, marketingFormReceiptId: { not: null } },
        { marketingFormId: { not: null }, marketingFormReceiptId: null, idempotencyKey: { startsWith: PARTIAL_LEAD_KEY } },
        { channel: "AD", formIdentifier: { startsWith: "meta-native:" }, rawPayload: { path: ["provider"], equals: "META_LEAD_ADS" } },
      ],
    },
    orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
    select: {
      leadId: true,
      marketingFormId: true,
      marketingFormVersionId: true,
      marketingFormReceiptId: true,
      submittedPhone: true,
      id: true,
      submittedAt: true,
      rawPayload: true,
      idempotencyKey: true,
    },
  });
  const receiptIds = submissions.flatMap((submission) => submission.marketingFormReceiptId ? [submission.marketingFormReceiptId] : []);
  // Leads created from an unfinished CRM form keep their answers in the partial response.
  const partialIds = submissions.flatMap((submission) => !submission.marketingFormReceiptId && submission.idempotencyKey.startsWith(PARTIAL_LEAD_KEY)
    ? [submission.idempotencyKey.slice(PARTIAL_LEAD_KEY.length)] : []);
  const partials = partialIds.length ? await database.marketingFormPartialResponse.findMany({
    where: { workspaceId, id: { in: partialIds }, deletedAt: null },
    select: { id: true, marketingFormId: true, marketingFormVersionId: true, lastAnsweredAt: true, answers: true },
  }) : [];
  const needsDefinitions = receiptIds.length > 0 || partials.length > 0;
  const [receipts, forms, versions] = await Promise.all([
    receiptIds.length ? database.marketingFormReceipt.findMany({
      where: { workspaceId, id: { in: receiptIds }, status: "ACCEPTED", deletedAt: null },
      select: { id: true, marketingFormId: true, marketingFormVersionId: true, submittedAt: true, answers: true },
    }) : [],
    needsDefinitions ? database.marketingForm.findMany({
      where: { workspaceId, id: { in: submissions.flatMap((submission) => submission.marketingFormId ? [submission.marketingFormId] : []) } },
      select: { id: true, name: true },
    }) : [],
    needsDefinitions ? database.marketingFormVersion.findMany({
      where: { workspaceId, id: { in: [...submissions.flatMap((submission) => submission.marketingFormVersionId ? [submission.marketingFormVersionId] : []), ...partials.map((partial) => partial.marketingFormVersionId)] } },
      select: { id: true, definition: true },
    }) : [],
  ]);
  const receiptById = new Map(receipts.map((receipt) => [receipt.id, receipt]));
  const formNameById = new Map(forms.map((form) => [form.id, form.name]));
  const definitionById = new Map(versions.map((version) => [version.id, version.definition]));
  const partialById = new Map(partials.map((partial) => [partial.id, partial]));
  const completedForms = new Set(submissions.flatMap((submission) => submission.leadId && submission.marketingFormReceiptId && receiptById.has(submission.marketingFormReceiptId)
    ? [`${submission.leadId}:${submission.marketingFormId}`] : []));
  const result = new Map<string, MarketingFormResponseSummary[]>();
  for (const submission of submissions) {
    const raw = submission.rawPayload as Record<string, unknown> | null;
    const quiz = readExternalQuizResponse(raw);
    if (submission.leadId && quiz) {
      const current = result.get(submission.leadId) ?? [];
      current.push({
        receiptId: submission.id, responseKind: "EXTERNAL_QUIZ", quizId: quiz.quiz.id,
        completionStatus: quiz.completionStatus, formName: `Quiz · ${quiz.quiz.name}`,
        submittedAt: submission.submittedAt.toISOString(), phone: submission.submittedPhone,
        answers: quiz.answers,
        ...(typeof raw?.interestSummary === "string" ? { summary: raw.interestSummary } : {}),
        ...(quiz.result ? { result: quiz.result } : {}),
      });
      result.set(submission.leadId, current);
      continue;
    }
    if (submission.leadId && raw?.provider === "META_LEAD_ADS") {
      const native = metaNativeResponseSchema.safeParse(raw.nativeResponse);
      if (native.success) {
        const current = result.get(submission.leadId) ?? [];
        current.push({
          receiptId: submission.id, formName: `${native.data.formName} · Forms Nativo`, submittedAt: submission.submittedAt.toISOString(), phone: submission.submittedPhone,
          answers: native.data.answers.map((answer) => ({ ...answer, displayValue: readableMetaNativeValue(answer.displayValue) })),
        });
        result.set(submission.leadId, current);
      }
      continue;
    }
    if (submission.leadId && submission.marketingFormId && !submission.marketingFormReceiptId) {
      const partial = partialById.get(submission.idempotencyKey.slice(PARTIAL_LEAD_KEY.length));
      // A later completed submission of the same form supersedes the partial one.
      if (!partial || partial.marketingFormId !== submission.marketingFormId || completedForms.has(`${submission.leadId}:${submission.marketingFormId}`)) continue;
      const answers = summarizeMarketingFormAnswers(definitionById.get(partial.marketingFormVersionId), partial.answers);
      if (!answers.length) continue;
      const current = result.get(submission.leadId) ?? [];
      current.push({
        receiptId: submission.id, completionStatus: "PARTIAL",
        formName: `${formNameById.get(submission.marketingFormId) ?? "Formulário"} · Incompleto`,
        submittedAt: partial.lastAnsweredAt.toISOString(), phone: submission.submittedPhone, answers,
      });
      result.set(submission.leadId, current);
      continue;
    }
    if (!submission.leadId || !submission.marketingFormReceiptId || !submission.marketingFormId || !submission.marketingFormVersionId) continue;
    const receipt = receiptById.get(submission.marketingFormReceiptId);
    const definition = definitionById.get(submission.marketingFormVersionId);
    if (!receipt || !definition || receipt.marketingFormId !== submission.marketingFormId || receipt.marketingFormVersionId !== submission.marketingFormVersionId) continue;
    const response: MarketingFormResponseSummary = {
      receiptId: receipt.id,
      formName: formNameById.get(submission.marketingFormId) ?? "Formulário",
      submittedAt: receipt.submittedAt.toISOString(),
      phone: submission.submittedPhone,
      answers: summarizeMarketingFormAnswers(definition, receipt.answers),
    };
    const current = result.get(submission.leadId) ?? [];
    current.push(response);
    result.set(submission.leadId, current);
  }
  return result;
}
