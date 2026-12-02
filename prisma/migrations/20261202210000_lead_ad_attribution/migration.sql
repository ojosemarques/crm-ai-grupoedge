BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TYPE "LeadAdAttributionStatus" AS ENUM ('PENDING', 'RESOLVED', 'ORGANIC', 'NOT_AVAILABLE');

CREATE TABLE "lead_ad_attributions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "workspaceId" UUID NOT NULL,
  "leadId" UUID NOT NULL,
  "status" "LeadAdAttributionStatus" NOT NULL DEFAULT 'PENDING',
  "evidence" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'META',
  "platform" TEXT,
  "leadgenId" TEXT,
  "formKey" TEXT,
  "pageKey" TEXT,
  "campaignKey" TEXT,
  "adSetKey" TEXT,
  "adKey" TEXT,
  "utmSource" TEXT,
  "utmMedium" TEXT,
  "utmCampaign" TEXT,
  "utmContent" TEXT,
  "utmTerm" TEXT,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ(3),
  "lastErrorCode" TEXT,
  "resolvedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "lead_ad_attributions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "lead_ad_attributions_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "lead_ad_attributions_workspaceId_leadId_key" ON "lead_ad_attributions"("workspaceId", "leadId");
CREATE INDEX "lead_ad_attributions_workspaceId_status_nextAttemptAt_idx" ON "lead_ad_attributions"("workspaceId", "status", "nextAttemptAt");
CREATE INDEX "lead_ad_attributions_workspaceId_adKey_idx" ON "lead_ad_attributions"("workspaceId", "adKey");
CREATE INDEX "lead_ad_attributions_workspaceId_campaignKey_idx" ON "lead_ad_attributions"("workspaceId", "campaignKey");

ALTER TABLE "marketing_ads" ADD COLUMN "details" JSONB, ADD COLUMN "detailsSyncedAt" TIMESTAMPTZ(3);
ALTER TABLE "marketing_ad_groups" ADD COLUMN "details" JSONB, ADD COLUMN "detailsSyncedAt" TIMESTAMPTZ(3);
CREATE INDEX "marketing_ads_workspaceId_key_idx" ON "marketing_ads"("workspaceId", "key");
CREATE INDEX "marketing_ad_groups_workspaceId_key_idx" ON "marketing_ad_groups"("workspaceId", "key");

DO $$ BEGIN
  IF current_schema() = 'crm' THEN
    REVOKE ALL ON "lead_ad_attributions" FROM PUBLIC, anon, authenticated, service_role, crm_politizai_runtime;
    GRANT SELECT, INSERT, UPDATE ON "lead_ad_attributions" TO crm_politizai_runtime;
  END IF;
END $$;

COMMIT;
