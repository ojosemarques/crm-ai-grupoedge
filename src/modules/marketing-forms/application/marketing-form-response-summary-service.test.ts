import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { responsesByLead } from "@/modules/marketing-forms/application/marketing-form-response-summary-service";
import { createEmptyMarketingFormDefinition } from "@/modules/marketing-forms/domain/marketing-form-contracts";

const base = createEmptyMarketingFormDefinition();
const definition = JSON.parse(JSON.stringify({
  ...base,
  questions: [
    base.questions[0]!,
    {
      stableKey: "cargo", type: "SINGLE_CHOICE", title: "Qual é o seu cargo?", required: true, position: 1, mapping: "jobTitle",
      config: { options: [{ stableKey: "prefeito", label: "Prefeito" }, { stableKey: "vereador", label: "Vereador" }] },
    },
  ],
}));
const answeredAt = new Date("2026-11-20T12:00:00.000Z");

function database(submissions: unknown[], receipts: unknown[] = []) {
  return {
    leadFormSubmission: { findMany: vi.fn().mockResolvedValue(submissions) },
    marketingFormPartialResponse: { findMany: vi.fn().mockResolvedValue([{
      id: "partial-1", marketingFormId: "form-1", marketingFormVersionId: "version-1", lastAnsweredAt: answeredAt,
      answers: [{ questionKey: "nome-completo", value: "Maria Silva" }, { questionKey: "cargo", value: "vereador" }],
    }]) },
    marketingFormReceipt: { findMany: vi.fn().mockResolvedValue(receipts) },
    marketingForm: { findMany: vi.fn().mockResolvedValue([{ id: "form-1", name: "Forms Mandato" }]) },
    marketingFormVersion: { findMany: vi.fn().mockResolvedValue([{ id: "version-1", definition }]) },
  } as unknown as PrismaClient;
}

const partialSubmission = {
  id: "submission-partial", leadId: "lead-1", marketingFormId: "form-1", marketingFormVersionId: "version-1",
  marketingFormReceiptId: null, submittedPhone: "+5511999990000", submittedAt: answeredAt, rawPayload: { incomplete: true },
  idempotencyKey: "marketing-form-partial-lead:partial-1",
};

describe("respostas de formulário no resumo do lead", () => {
  it("mostra as respostas de quem começou o formulário do CRM e não terminou", async () => {
    const result = await responsesByLead(database([partialSubmission]), "workspace-1", ["lead-1"]);
    expect(result.get("lead-1")).toEqual([{
      receiptId: "submission-partial", completionStatus: "PARTIAL", formName: "Forms Mandato · Incompleto",
      submittedAt: answeredAt.toISOString(), phone: "+5511999990000",
      answers: [
        { questionKey: "nome-completo", question: "Qual o seu nome completo?", displayValue: "Maria Silva" },
        { questionKey: "cargo", question: "Qual é o seu cargo?", displayValue: "Vereador" },
      ],
    }]);
  });

  it("mostra só a resposta completa quando o lead terminou o mesmo formulário depois", async () => {
    const completed = { ...partialSubmission, id: "submission-complete", marketingFormReceiptId: "receipt-1", idempotencyKey: "receipt-key" };
    const receipt = { id: "receipt-1", marketingFormId: "form-1", marketingFormVersionId: "version-1", submittedAt: answeredAt, answers: [{ questionKey: "cargo", value: "vereador" }] };
    const result = await responsesByLead(database([completed, partialSubmission], [receipt]), "workspace-1", ["lead-1"]);
    expect(result.get("lead-1")?.map((response) => response.formName)).toEqual(["Forms Mandato"]);
  });
});
