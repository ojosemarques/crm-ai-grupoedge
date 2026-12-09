-- Etapa "Em negociação" (parte 1, aditiva): novo código de etapa e dados da negociação no lead.
-- Seguro para o código anterior: nenhuma linha usa o novo valor do enum até a parte 2.

ALTER TYPE "LeadPipelineStageCode" ADD VALUE IF NOT EXISTS 'NEGOTIATION' AFTER 'PROPOSAL';

ALTER TABLE "leads"
  ADD COLUMN IF NOT EXISTS "dealValueCents" BIGINT,
  ADD COLUMN IF NOT EXISTS "dealExpectedCloseAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "dealSummary" TEXT,
  ADD COLUMN IF NOT EXISTS "dealUpdatedAt" TIMESTAMPTZ(3);
