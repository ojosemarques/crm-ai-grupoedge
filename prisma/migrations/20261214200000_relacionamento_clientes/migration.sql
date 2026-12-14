-- Relacionamento Clientes: canal único de pós-venda (onboarding, atividades, pedidos ao cliente, demandas, saúde,
-- relatório semanal e renovação). Estritamente aditiva: tabelas novas, CHECKs, permissões e grants. Nenhuma tabela existente muda.


-- CreateTable
CREATE TABLE "client_relationships" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "opportunityId" UUID,
    "contractId" UUID,
    "ownerMemberId" UUID,
    "sellerMemberId" UUID,
    "phase" TEXT NOT NULL DEFAULT 'WELCOME',
    "stepLabel" TEXT,
    "saleAt" TIMESTAMPTZ(3) NOT NULL,
    "integrationAt" TIMESTAMPTZ(3),
    "integratedAt" TIMESTAMPTZ(3),
    "renewalAt" TIMESTAMPTZ(3),
    "pausedAt" TIMESTAMPTZ(3),
    "endedAt" TIMESTAMPTZ(3),
    "endReason" TEXT,
    "health" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "healthNote" TEXT,
    "healthReviewedAt" TIMESTAMPTZ(3),
    "healthReviewedByMemberId" UUID,
    "suggestedHealth" TEXT,
    "suggestedHealthReasons" JSONB,
    "appAccountRef" TEXT,
    "whatsappGroupName" TEXT,
    "plan30" TEXT,
    "plan60" TEXT,
    "plan90" TEXT,
    "mrrCents" BIGINT NOT NULL DEFAULT 0,
    "nextItemId" UUID,
    "nextItemTitle" TEXT,
    "nextItemDueAt" TIMESTAMPTZ(3),
    "progressDone" INTEGER NOT NULL DEFAULT 0,
    "progressTotal" INTEGER NOT NULL DEFAULT 0,
    "openClientPendingCount" INTEGER NOT NULL DEFAULT 0,
    "openDemandCount" INTEGER NOT NULL DEFAULT 0,
    "overdueCount" INTEGER NOT NULL DEFAULT 0,
    "formTokenHash" TEXT,
    "formTokenExpiresAt" TIMESTAMPTZ(3),
    "formSubmittedAt" TIMESTAMPTZ(3),
    "lastReportSentAt" TIMESTAMPTZ(3),
    "templateVersion" INTEGER NOT NULL DEFAULT 1,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "client_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_items" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "relationshipId" UUID NOT NULL,
    "phase" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "assigneeMemberId" UUID,
    "dueAt" TIMESTAMPTZ(3),
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "required" BOOLEAN NOT NULL DEFAULT false,
    "templateItemKey" TEXT,
    "sourceKey" TEXT,
    "recurrence" TEXT NOT NULL DEFAULT 'NONE',
    "messageTemplate" TEXT,
    "result" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "completedByMemberId" UUID,
    "category" TEXT,
    "priority" TEXT,
    "requestedBy" TEXT,
    "channel" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "relationship_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_updates" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "relationshipId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "itemId" UUID,
    "authorMemberId" UUID,
    "actorId" UUID NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "relationship_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_template_items" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "anchor" TEXT NOT NULL,
    "offsetDays" INTEGER NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "defaultAssignee" TEXT NOT NULL DEFAULT 'OWNER',
    "recurrence" TEXT NOT NULL DEFAULT 'NONE',
    "messageTemplate" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "relationship_template_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_settings" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "defaultOwnerMemberId" UUID,
    "automationsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "weeklyReportEnabled" BOOLEAN NOT NULL DEFAULT true,
    "autoCreateSince" TIMESTAMPTZ(3) NOT NULL,
    "formTitle" TEXT NOT NULL DEFAULT 'Formulário de onboarding',
    "formIntro" TEXT,
    "formQuestions" JSONB NOT NULL,
    "minutesSavedPerAiAction" INTEGER NOT NULL DEFAULT 3,
    "templateVersion" INTEGER NOT NULL DEFAULT 1,
    "slackChannel" TEXT,
    "lastSweepAt" TIMESTAMPTZ(3),
    "lastDailyDigestOn" DATE,
    "lastHealthSweepOn" DATE,
    "updatedByActorId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "relationship_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_reports" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "relationshipId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "body" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "highlight" TEXT,
    "sentAt" TIMESTAMPTZ(3),
    "sentByMemberId" UUID,
    "publicTokenHash" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "firstViewedAt" TIMESTAMPTZ(3),
    "lastViewedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "relationship_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_usage_snapshots" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "relationshipId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "lastAccessAt" TIMESTAMPTZ(3),
    "activePeople7" INTEGER NOT NULL DEFAULT 0,
    "activePeople30" INTEGER NOT NULL DEFAULT 0,
    "activeDays7" INTEGER NOT NULL DEFAULT 0,
    "totalPeople" INTEGER NOT NULL DEFAULT 0,
    "modules" JSONB NOT NULL,
    "valueMetrics" JSONB NOT NULL,
    "people" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "relationship_usage_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_alerts" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "relationshipId" UUID,
    "recipientMemberId" UUID,
    "channel" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "relationship_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "client_relationships_workspaceId_phase_nextItemDueAt_idx" ON "client_relationships"("workspaceId", "phase", "nextItemDueAt");

-- CreateIndex
CREATE INDEX "client_relationships_workspaceId_ownerMemberId_phase_idx" ON "client_relationships"("workspaceId", "ownerMemberId", "phase");

-- CreateIndex
CREATE INDEX "client_relationships_workspaceId_opportunityId_idx" ON "client_relationships"("workspaceId", "opportunityId");

-- CreateIndex
CREATE UNIQUE INDEX "client_relationships_workspaceId_id_key" ON "client_relationships"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "client_relationships_workspaceId_accountId_key" ON "client_relationships"("workspaceId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "client_relationships_formTokenHash_key" ON "client_relationships"("formTokenHash");

-- CreateIndex
CREATE INDEX "relationship_items_workspaceId_relationshipId_phase_positio_idx" ON "relationship_items"("workspaceId", "relationshipId", "phase", "position");

-- CreateIndex
CREATE INDEX "relationship_items_workspaceId_assigneeMemberId_status_dueA_idx" ON "relationship_items"("workspaceId", "assigneeMemberId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "relationship_items_workspaceId_status_dueAt_idx" ON "relationship_items"("workspaceId", "status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_items_workspaceId_id_key" ON "relationship_items"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_items_workspaceId_relationshipId_sourceKey_key" ON "relationship_items"("workspaceId", "relationshipId", "sourceKey");

-- CreateIndex
CREATE INDEX "relationship_updates_workspaceId_relationshipId_createdAt_idx" ON "relationship_updates"("workspaceId", "relationshipId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_updates_workspaceId_id_key" ON "relationship_updates"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "relationship_template_items_workspaceId_phase_position_idx" ON "relationship_template_items"("workspaceId", "phase", "position");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_template_items_workspaceId_id_key" ON "relationship_template_items"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_template_items_workspaceId_key_key" ON "relationship_template_items"("workspaceId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_settings_workspaceId_key" ON "relationship_settings"("workspaceId");

-- CreateIndex
CREATE INDEX "relationship_reports_workspaceId_weekStart_status_idx" ON "relationship_reports"("workspaceId", "weekStart", "status");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_reports_workspaceId_id_key" ON "relationship_reports"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_reports_workspaceId_relationshipId_weekStart_key" ON "relationship_reports"("workspaceId", "relationshipId", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_reports_publicTokenHash_key" ON "relationship_reports"("publicTokenHash");

-- CreateIndex
CREATE INDEX "relationship_usage_snapshots_workspaceId_day_idx" ON "relationship_usage_snapshots"("workspaceId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_usage_snapshots_workspaceId_relationshipId_day_key" ON "relationship_usage_snapshots"("workspaceId", "relationshipId", "day");

-- CreateIndex
CREATE INDEX "relationship_alerts_workspaceId_createdAt_idx" ON "relationship_alerts"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_alerts_workspaceId_key_key" ON "relationship_alerts"("workspaceId", "key");

-- AddForeignKey
ALTER TABLE "client_relationships" ADD CONSTRAINT "client_relationships_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_relationships" ADD CONSTRAINT "client_relationships_workspaceId_accountId_fkey" FOREIGN KEY ("workspaceId", "accountId") REFERENCES "accounts"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_items" ADD CONSTRAINT "relationship_items_workspaceId_relationshipId_fkey" FOREIGN KEY ("workspaceId", "relationshipId") REFERENCES "client_relationships"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_updates" ADD CONSTRAINT "relationship_updates_workspaceId_relationshipId_fkey" FOREIGN KEY ("workspaceId", "relationshipId") REFERENCES "client_relationships"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_reports" ADD CONSTRAINT "relationship_reports_workspaceId_relationshipId_fkey" FOREIGN KEY ("workspaceId", "relationshipId") REFERENCES "client_relationships"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_usage_snapshots" ADD CONSTRAINT "relationship_usage_snapshots_workspaceId_relationshipId_fkey" FOREIGN KEY ("workspaceId", "relationshipId") REFERENCES "client_relationships"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Domínios fechados (TEXT + CHECK, no padrão do roadmap).
ALTER TABLE "client_relationships" ADD CONSTRAINT "client_relationships_phase_ck" CHECK ("phase" IN ('WELCOME', 'INTEGRATION', 'ADOPTION', 'ONGOING', 'RENEWAL', 'PAUSED', 'ENDED'));
ALTER TABLE "client_relationships" ADD CONSTRAINT "client_relationships_health_ck" CHECK ("health" IN ('HEALTHY', 'ATTENTION', 'RISK', 'UNKNOWN'));
ALTER TABLE "client_relationships" ADD CONSTRAINT "client_relationships_suggested_health_ck" CHECK ("suggestedHealth" IS NULL OR "suggestedHealth" IN ('HEALTHY', 'ATTENTION', 'RISK', 'UNKNOWN'));
ALTER TABLE "client_relationships" ADD CONSTRAINT "client_relationships_counts_ck" CHECK ("progressDone" >= 0 AND "progressTotal" >= 0 AND "openClientPendingCount" >= 0 AND "openDemandCount" >= 0 AND "overdueCount" >= 0 AND "mrrCents" >= 0);
ALTER TABLE "relationship_items" ADD CONSTRAINT "relationship_items_phase_ck" CHECK ("phase" IN ('WELCOME', 'INTEGRATION', 'ADOPTION', 'ONGOING', 'RENEWAL'));
ALTER TABLE "relationship_items" ADD CONSTRAINT "relationship_items_kind_ck" CHECK ("kind" IN ('DO', 'ASK_CLIENT', 'MEETING', 'DELIVERY', 'DEMAND'));
ALTER TABLE "relationship_items" ADD CONSTRAINT "relationship_items_status_ck" CHECK ("status" IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT', 'DONE', 'SKIPPED', 'CANCELLED'));
ALTER TABLE "relationship_items" ADD CONSTRAINT "relationship_items_recurrence_ck" CHECK ("recurrence" IN ('NONE', 'WEEKLY_FRI', 'EVERY_15_DAYS', 'MONTHLY'));
ALTER TABLE "relationship_items" ADD CONSTRAINT "relationship_items_priority_ck" CHECK ("priority" IS NULL OR "priority" IN ('LOW', 'NORMAL', 'HIGH', 'URGENT'));
ALTER TABLE "relationship_updates" ADD CONSTRAINT "relationship_updates_kind_ck" CHECK ("kind" IN ('COMMENT', 'WHATSAPP_SUMMARY', 'MEETING_NOTE', 'FORM_RESPONSE', 'SYSTEM', 'REPORT'));
ALTER TABLE "relationship_template_items" ADD CONSTRAINT "relationship_template_items_phase_ck" CHECK ("phase" IN ('WELCOME', 'INTEGRATION', 'ADOPTION', 'ONGOING', 'RENEWAL'));
ALTER TABLE "relationship_template_items" ADD CONSTRAINT "relationship_template_items_kind_ck" CHECK ("kind" IN ('DO', 'ASK_CLIENT', 'MEETING', 'DELIVERY'));
ALTER TABLE "relationship_template_items" ADD CONSTRAINT "relationship_template_items_anchor_ck" CHECK ("anchor" IN ('SALE', 'INTEGRATION', 'RENEWAL'));
ALTER TABLE "relationship_template_items" ADD CONSTRAINT "relationship_template_items_assignee_ck" CHECK ("defaultAssignee" IN ('OWNER', 'SELLER'));
ALTER TABLE "relationship_template_items" ADD CONSTRAINT "relationship_template_items_recurrence_ck" CHECK ("recurrence" IN ('NONE', 'WEEKLY_FRI', 'EVERY_15_DAYS', 'MONTHLY'));
ALTER TABLE "relationship_reports" ADD CONSTRAINT "relationship_reports_status_ck" CHECK ("status" IN ('DRAFT', 'SENT'));
ALTER TABLE "relationship_alerts" ADD CONSTRAINT "relationship_alerts_channel_ck" CHECK ("channel" IN ('IN_APP', 'SLACK'));

-- Histórico só aceita inclusão: correção é uma nova linha.
CREATE OR REPLACE FUNCTION relationship_updates_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'relationship_updates é append-only';
END $$;
CREATE TRIGGER relationship_updates_append_only BEFORE UPDATE OR DELETE ON "relationship_updates" FOR EACH ROW EXECUTE FUNCTION relationship_updates_append_only();

-- Permissões: administrador recebe todas; gestor comercial lê, gerencia e vê valores; closer e visualizador leem.
INSERT INTO "permissions" ("id", "key", "description", "createdAt") VALUES
  (md5('permission:relationship.read')::uuid, 'relationship.read', 'Consultar o Relacionamento Clientes (quadro, ficha, atividades e histórico)', CURRENT_TIMESTAMP),
  (md5('permission:relationship.manage')::uuid, 'relationship.manage', 'Criar e concluir atividades, registrar demandas, comentar e mudar fase e saúde do cliente', CURRENT_TIMESTAMP),
  (md5('permission:relationship.templates.manage')::uuid, 'relationship.templates.manage', 'Editar templates, formulário de onboarding e configurações do Relacionamento', CURRENT_TIMESTAMP),
  (md5('permission:relationship.financial.read')::uuid, 'relationship.financial.read', 'Ver MRR dos clientes no Relacionamento', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("id", "workspaceId", "roleId", "permissionId", "scope", "createdByActorId", "createdAt")
SELECT md5(role."workspaceId"::text || ':' || role.id::text || ':' || permission.key)::uuid, role."workspaceId", role.id, permission.id,
  (CASE WHEN role.key = 'closer' THEN 'OWN' ELSE 'WORKSPACE' END)::"PermissionScope", role."createdByActorId", CURRENT_TIMESTAMP
FROM "roles" role
JOIN "permissions" permission ON (
  (role.key = 'administrator' AND permission.key IN ('relationship.read', 'relationship.manage', 'relationship.templates.manage', 'relationship.financial.read'))
  OR (role.key = 'commercial_manager' AND permission.key IN ('relationship.read', 'relationship.manage', 'relationship.templates.manage', 'relationship.financial.read'))
  OR (role.key IN ('viewer', 'closer') AND permission.key = 'relationship.read')
)
WHERE role."deletedAt" IS NULL
ON CONFLICT ("workspaceId", "roleId", "permissionId") DO UPDATE SET "scope" = EXCLUDED."scope";

DO $$ BEGIN
  IF current_schema() = 'crm' THEN
    REVOKE ALL ON "client_relationships", "relationship_items", "relationship_updates", "relationship_template_items", "relationship_settings", "relationship_reports", "relationship_usage_snapshots", "relationship_alerts" FROM PUBLIC, anon, authenticated, service_role, crm_politizai_runtime;
    GRANT SELECT, INSERT, UPDATE ON "client_relationships", "relationship_items", "relationship_template_items", "relationship_settings", "relationship_reports", "relationship_usage_snapshots" TO crm_politizai_runtime;
    GRANT SELECT, INSERT ON "relationship_updates", "relationship_alerts" TO crm_politizai_runtime;
  END IF;
END $$;
