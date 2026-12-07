-- Fathom: transcrições de calls de vendas vinculadas ao lead/reunião.
-- CreateTable
CREATE TABLE "fathom_recordings" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "recordingId" BIGINT NOT NULL,
    "sellerKey" TEXT NOT NULL,
    "ownerMemberId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "meetingUrl" TEXT,
    "fathomUrl" TEXT,
    "shareUrl" TEXT,
    "recordedByEmail" TEXT,
    "language" TEXT,
    "scheduledStartAt" TIMESTAMPTZ(3),
    "scheduledEndAt" TIMESTAMPTZ(3),
    "recordingStartAt" TIMESTAMPTZ(3),
    "recordingEndAt" TIMESTAMPTZ(3),
    "invitees" JSONB NOT NULL DEFAULT '[]',
    "transcript" JSONB NOT NULL DEFAULT '[]',
    "summaryMarkdown" TEXT,
    "actionItems" JSONB NOT NULL DEFAULT '[]',
    "speakerCount" INTEGER NOT NULL DEFAULT 0,
    "matchStatus" TEXT NOT NULL DEFAULT 'UNMATCHED',
    "matchMethod" TEXT,
    "ignoredReason" TEXT,
    "leadId" UUID,
    "meetingId" UUID,
    "matchedAt" TIMESTAMPTZ(3),
    "matchedByActorId" UUID,
    "receivedVia" TEXT NOT NULL DEFAULT 'WEBHOOK',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fathom_recordings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fathom_sync_states" (
    "workspaceId" UUID NOT NULL,
    "sellerKey" TEXT NOT NULL,
    "lastAttemptAt" TIMESTAMPTZ(3),
    "lastSuccessAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "lastPurgeAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fathom_sync_states_pkey" PRIMARY KEY ("workspaceId","sellerKey")
);

-- CreateIndex
CREATE INDEX "fathom_recordings_workspaceId_leadId_recordingStartAt_idx" ON "fathom_recordings"("workspaceId", "leadId", "recordingStartAt");

-- CreateIndex
CREATE INDEX "fathom_recordings_workspaceId_matchStatus_createdAt_idx" ON "fathom_recordings"("workspaceId", "matchStatus", "createdAt");

-- CreateIndex
CREATE INDEX "fathom_recordings_workspaceId_ownerMemberId_createdAt_idx" ON "fathom_recordings"("workspaceId", "ownerMemberId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "fathom_recordings_workspaceId_recordingId_key" ON "fathom_recordings"("workspaceId", "recordingId");

-- AddForeignKey
ALTER TABLE "fathom_recordings" ADD CONSTRAINT "fathom_recordings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fathom_recordings" ADD CONSTRAINT "fathom_recordings_workspaceId_leadId_fkey" FOREIGN KEY ("workspaceId", "leadId") REFERENCES "leads"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fathom_recordings" ADD CONSTRAINT "fathom_recordings_workspaceId_meetingId_fkey" FOREIGN KEY ("workspaceId", "meetingId") REFERENCES "meetings"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


DO $$ BEGIN
  IF current_schema() = 'crm' THEN
    REVOKE ALL ON "fathom_recordings", "fathom_sync_states" FROM PUBLIC, anon, authenticated, service_role, crm_politizai_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "fathom_recordings", "fathom_sync_states" TO crm_politizai_runtime;
  END IF;
END $$;
