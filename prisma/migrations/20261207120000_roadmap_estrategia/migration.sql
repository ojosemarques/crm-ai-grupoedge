-- Financeiro › Estratégia: roadmap versionado, editável e auditado (documento vivo).
-- Estritamente aditiva: cria tabelas novas, gatilhos append-only, função de importação e permissões.
-- Valores em centavos e pontos-base (BIGINT); datas de calendário em DATE; nenhum dado de lead entra aqui.

-- CreateTable
CREATE TABLE "roadmaps" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "vision" TEXT,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "focusLabel" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approvedAt" TIMESTAMPTZ(3),
    "approvedByActorId" UUID,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "idempotencyKey" TEXT NOT NULL,
    "growthPlanId" UUID,
    "sourceNote" TEXT,
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmaps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_horizons" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "startDate" DATE,
    "endDate" DATE,
    "meaning" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_horizons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_areas" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_objectives" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "problem" TEXT,
    "emoji" TEXT,
    "color" TEXT NOT NULL,
    "ownerLabel" TEXT,
    "ownerUserId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_objectives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_kpis" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "objectiveId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT,
    "sourcePeriod" TEXT NOT NULL DEFAULT 'CURRENT_MONTH',
    "baselineValue" BIGINT,
    "baselineSource" TEXT,
    "baselineDate" DATE,
    "targetValue" BIGINT,
    "targetDate" DATE,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_kpis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_kpi_targets" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "kpiId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "targetValue" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_kpi_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_kpi_readings" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "kpiId" UUID NOT NULL,
    "value" BIGINT NOT NULL,
    "measuredAt" DATE NOT NULL,
    "periodLabel" TEXT,
    "source" TEXT,
    "note" TEXT,
    "evidenceUrl" TEXT,
    "actorId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_kpi_readings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_initiatives" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "objectiveId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "horizon" TEXT NOT NULL,
    "startDate" DATE,
    "endDate" DATE,
    "whenLabel" TEXT,
    "ownerLabel" TEXT,
    "ownerUserId" UUID,
    "why" TEXT,
    "currentState" TEXT,
    "nextStep" TEXT,
    "impact" DECIMAL(3,2),
    "effort" DECIMAL(3,2),
    "priority" INTEGER NOT NULL DEFAULT 3,
    "critical" BOOLEAN NOT NULL DEFAULT false,
    "progressBps" INTEGER NOT NULL DEFAULT 0,
    "blocker" TEXT,
    "proposedBy" TEXT,
    "confidence" TEXT,
    "lastCheckinAt" TIMESTAMPTZ(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_initiatives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_initiative_kpis" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "initiativeId" UUID NOT NULL,
    "kpiId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_initiative_kpis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_initiative_dependencies" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "initiativeId" UUID NOT NULL,
    "dependsOnId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_initiative_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_tasks" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "initiativeId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "doneAt" TIMESTAMPTZ(3),
    "ownerLabel" TEXT,
    "dueDate" DATE,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_milestones" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "ifMissed" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewNote" TEXT,
    "reviewedByActorId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_milestone_criteria" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "milestoneId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "kpiId" UUID,
    "met" BOOLEAN,
    "metNote" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_milestone_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_decisions" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ownerLabel" TEXT,
    "dueDate" DATE,
    "status" TEXT NOT NULL DEFAULT 'ABERTA',
    "outcome" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "decidedByActorId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_decision_links" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "decisionId" UUID NOT NULL,
    "initiativeId" UUID,
    "objectiveId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_decision_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_risks" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "likelihood" TEXT,
    "mitigation" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ABERTO',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_risks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_risk_objectives" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "riskId" UUID NOT NULL,
    "objectiveId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_risk_objectives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_triggers" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "front" TEXT NOT NULL,
    "accelerateRule" TEXT,
    "holdRule" TEXT,
    "state" TEXT NOT NULL DEFAULT 'SEM_BASE',
    "stateNote" TEXT,
    "stateUpdatedAt" TIMESTAMPTZ(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roadmap_triggers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_trigger_kpis" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "triggerId" UUID NOT NULL,
    "kpiId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_trigger_kpis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_checkins" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "statusFrom" TEXT,
    "statusTo" TEXT,
    "progressFrom" INTEGER,
    "progressTo" INTEGER,
    "evidenceUrl" TEXT,
    "actorId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_checkins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_events" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "entityCode" TEXT,
    "action" TEXT NOT NULL,
    "diff" JSONB NOT NULL,
    "afterApproval" BOOLEAN NOT NULL DEFAULT false,
    "actorId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roadmap_snapshots" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "roadmapId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "actorId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "takenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "roadmaps_workspaceId_status_idx" ON "roadmaps"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "roadmaps_workspaceId_id_key" ON "roadmaps"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmaps_workspaceId_key_version_key" ON "roadmaps"("workspaceId", "key", "version");

-- CreateIndex
CREATE UNIQUE INDEX "roadmaps_workspaceId_idempotencyKey_key" ON "roadmaps"("workspaceId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_horizons_workspaceId_id_key" ON "roadmap_horizons"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_horizons_workspaceId_roadmapId_code_key" ON "roadmap_horizons"("workspaceId", "roadmapId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_areas_workspaceId_id_key" ON "roadmap_areas"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_areas_workspaceId_roadmapId_code_key" ON "roadmap_areas"("workspaceId", "roadmapId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_objectives_workspaceId_id_key" ON "roadmap_objectives"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_objectives_workspaceId_roadmapId_code_key" ON "roadmap_objectives"("workspaceId", "roadmapId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_kpis_workspaceId_id_key" ON "roadmap_kpis"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_kpis_workspaceId_roadmapId_code_key" ON "roadmap_kpis"("workspaceId", "roadmapId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_kpi_targets_workspaceId_id_key" ON "roadmap_kpi_targets"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_kpi_targets_workspaceId_kpiId_month_key" ON "roadmap_kpi_targets"("workspaceId", "kpiId", "month");

-- CreateIndex
CREATE INDEX "roadmap_kpi_readings_workspaceId_kpiId_measuredAt_idx" ON "roadmap_kpi_readings"("workspaceId", "kpiId", "measuredAt");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_kpi_readings_workspaceId_id_key" ON "roadmap_kpi_readings"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_kpi_readings_workspaceId_idempotencyKey_key" ON "roadmap_kpi_readings"("workspaceId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "roadmap_initiatives_workspaceId_roadmapId_horizon_status_idx" ON "roadmap_initiatives"("workspaceId", "roadmapId", "horizon", "status");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_initiatives_workspaceId_id_key" ON "roadmap_initiatives"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_initiatives_workspaceId_roadmapId_code_key" ON "roadmap_initiatives"("workspaceId", "roadmapId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_initiative_kpis_workspaceId_id_key" ON "roadmap_initiative_kpis"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_initiative_kpis_workspaceId_initiativeId_kpiId_key" ON "roadmap_initiative_kpis"("workspaceId", "initiativeId", "kpiId");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_initiative_dependencies_workspaceId_id_key" ON "roadmap_initiative_dependencies"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_initiative_dependencies_workspaceId_initiativeId_de_key" ON "roadmap_initiative_dependencies"("workspaceId", "initiativeId", "dependsOnId");

-- CreateIndex
CREATE INDEX "roadmap_tasks_workspaceId_initiativeId_sortOrder_idx" ON "roadmap_tasks"("workspaceId", "initiativeId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_tasks_workspaceId_id_key" ON "roadmap_tasks"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_milestones_workspaceId_id_key" ON "roadmap_milestones"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_milestones_workspaceId_roadmapId_code_key" ON "roadmap_milestones"("workspaceId", "roadmapId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_milestone_criteria_workspaceId_id_key" ON "roadmap_milestone_criteria"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_decisions_workspaceId_id_key" ON "roadmap_decisions"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_decisions_workspaceId_roadmapId_code_key" ON "roadmap_decisions"("workspaceId", "roadmapId", "code");

-- CreateIndex
CREATE INDEX "roadmap_decision_links_workspaceId_decisionId_idx" ON "roadmap_decision_links"("workspaceId", "decisionId");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_decision_links_workspaceId_id_key" ON "roadmap_decision_links"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_risks_workspaceId_id_key" ON "roadmap_risks"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_risks_workspaceId_roadmapId_code_key" ON "roadmap_risks"("workspaceId", "roadmapId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_risk_objectives_workspaceId_id_key" ON "roadmap_risk_objectives"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_risk_objectives_workspaceId_riskId_objectiveId_key" ON "roadmap_risk_objectives"("workspaceId", "riskId", "objectiveId");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_triggers_workspaceId_id_key" ON "roadmap_triggers"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_triggers_workspaceId_roadmapId_code_key" ON "roadmap_triggers"("workspaceId", "roadmapId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_trigger_kpis_workspaceId_id_key" ON "roadmap_trigger_kpis"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_trigger_kpis_workspaceId_triggerId_kpiId_key" ON "roadmap_trigger_kpis"("workspaceId", "triggerId", "kpiId");

-- CreateIndex
CREATE INDEX "roadmap_checkins_workspaceId_entityType_entityId_createdAt_idx" ON "roadmap_checkins"("workspaceId", "entityType", "entityId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_checkins_workspaceId_id_key" ON "roadmap_checkins"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_checkins_workspaceId_idempotencyKey_key" ON "roadmap_checkins"("workspaceId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "roadmap_events_workspaceId_roadmapId_entityType_entityId_idx" ON "roadmap_events"("workspaceId", "roadmapId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "roadmap_events_workspaceId_roadmapId_at_idx" ON "roadmap_events"("workspaceId", "roadmapId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_events_workspaceId_id_key" ON "roadmap_events"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_events_workspaceId_idempotencyKey_key" ON "roadmap_events"("workspaceId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_events_workspaceId_roadmapId_sequence_key" ON "roadmap_events"("workspaceId", "roadmapId", "sequence");

-- CreateIndex
CREATE INDEX "roadmap_snapshots_workspaceId_roadmapId_takenAt_idx" ON "roadmap_snapshots"("workspaceId", "roadmapId", "takenAt");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_snapshots_workspaceId_id_key" ON "roadmap_snapshots"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_snapshots_workspaceId_idempotencyKey_key" ON "roadmap_snapshots"("workspaceId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "roadmap_horizons" ADD CONSTRAINT "roadmap_horizons_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_areas" ADD CONSTRAINT "roadmap_areas_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_objectives" ADD CONSTRAINT "roadmap_objectives_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_kpis" ADD CONSTRAINT "roadmap_kpis_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_kpis" ADD CONSTRAINT "roadmap_kpis_workspaceId_objectiveId_fkey" FOREIGN KEY ("workspaceId", "objectiveId") REFERENCES "roadmap_objectives"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_kpi_targets" ADD CONSTRAINT "roadmap_kpi_targets_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_kpi_targets" ADD CONSTRAINT "roadmap_kpi_targets_workspaceId_kpiId_fkey" FOREIGN KEY ("workspaceId", "kpiId") REFERENCES "roadmap_kpis"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_kpi_readings" ADD CONSTRAINT "roadmap_kpi_readings_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_kpi_readings" ADD CONSTRAINT "roadmap_kpi_readings_workspaceId_kpiId_fkey" FOREIGN KEY ("workspaceId", "kpiId") REFERENCES "roadmap_kpis"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_initiatives" ADD CONSTRAINT "roadmap_initiatives_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_initiatives" ADD CONSTRAINT "roadmap_initiatives_workspaceId_objectiveId_fkey" FOREIGN KEY ("workspaceId", "objectiveId") REFERENCES "roadmap_objectives"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_initiative_kpis" ADD CONSTRAINT "roadmap_initiative_kpis_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_initiative_kpis" ADD CONSTRAINT "roadmap_initiative_kpis_workspaceId_initiativeId_fkey" FOREIGN KEY ("workspaceId", "initiativeId") REFERENCES "roadmap_initiatives"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_initiative_kpis" ADD CONSTRAINT "roadmap_initiative_kpis_workspaceId_kpiId_fkey" FOREIGN KEY ("workspaceId", "kpiId") REFERENCES "roadmap_kpis"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_initiative_dependencies" ADD CONSTRAINT "roadmap_initiative_dependencies_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_initiative_dependencies" ADD CONSTRAINT "roadmap_initiative_dependencies_workspaceId_initiativeId_fkey" FOREIGN KEY ("workspaceId", "initiativeId") REFERENCES "roadmap_initiatives"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_initiative_dependencies" ADD CONSTRAINT "roadmap_initiative_dependencies_workspaceId_dependsOnId_fkey" FOREIGN KEY ("workspaceId", "dependsOnId") REFERENCES "roadmap_initiatives"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_tasks" ADD CONSTRAINT "roadmap_tasks_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_tasks" ADD CONSTRAINT "roadmap_tasks_workspaceId_initiativeId_fkey" FOREIGN KEY ("workspaceId", "initiativeId") REFERENCES "roadmap_initiatives"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_milestones" ADD CONSTRAINT "roadmap_milestones_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_milestone_criteria" ADD CONSTRAINT "roadmap_milestone_criteria_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_milestone_criteria" ADD CONSTRAINT "roadmap_milestone_criteria_workspaceId_milestoneId_fkey" FOREIGN KEY ("workspaceId", "milestoneId") REFERENCES "roadmap_milestones"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_decisions" ADD CONSTRAINT "roadmap_decisions_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_decision_links" ADD CONSTRAINT "roadmap_decision_links_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_decision_links" ADD CONSTRAINT "roadmap_decision_links_workspaceId_decisionId_fkey" FOREIGN KEY ("workspaceId", "decisionId") REFERENCES "roadmap_decisions"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_risks" ADD CONSTRAINT "roadmap_risks_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_risk_objectives" ADD CONSTRAINT "roadmap_risk_objectives_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_risk_objectives" ADD CONSTRAINT "roadmap_risk_objectives_workspaceId_riskId_fkey" FOREIGN KEY ("workspaceId", "riskId") REFERENCES "roadmap_risks"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_risk_objectives" ADD CONSTRAINT "roadmap_risk_objectives_workspaceId_objectiveId_fkey" FOREIGN KEY ("workspaceId", "objectiveId") REFERENCES "roadmap_objectives"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_triggers" ADD CONSTRAINT "roadmap_triggers_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_trigger_kpis" ADD CONSTRAINT "roadmap_trigger_kpis_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_trigger_kpis" ADD CONSTRAINT "roadmap_trigger_kpis_workspaceId_triggerId_fkey" FOREIGN KEY ("workspaceId", "triggerId") REFERENCES "roadmap_triggers"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_trigger_kpis" ADD CONSTRAINT "roadmap_trigger_kpis_workspaceId_kpiId_fkey" FOREIGN KEY ("workspaceId", "kpiId") REFERENCES "roadmap_kpis"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_checkins" ADD CONSTRAINT "roadmap_checkins_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_events" ADD CONSTRAINT "roadmap_events_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roadmap_snapshots" ADD CONSTRAINT "roadmap_snapshots_workspaceId_roadmapId_fkey" FOREIGN KEY ("workspaceId", "roadmapId") REFERENCES "roadmaps"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integridade de domínio.
ALTER TABLE "roadmaps" ADD CONSTRAINT "roadmap_key_ck" CHECK ("key" ~ '^[a-z0-9][a-z0-9_-]{2,79}$');
ALTER TABLE "roadmaps" ADD CONSTRAINT "roadmap_version_ck" CHECK ("version" > 0 AND "revision" > 0);
ALTER TABLE "roadmaps" ADD CONSTRAINT "roadmap_period_ck" CHECK ("periodEnd" >= "periodStart");
ALTER TABLE "roadmaps" ADD CONSTRAINT "roadmap_status_ck" CHECK (("status" = 'DRAFT' AND "approvedAt" IS NULL) OR ("status" = 'APPROVED' AND "approvedAt" IS NOT NULL) OR "status" = 'RETIRED');
ALTER TABLE "roadmap_horizons" ADD CONSTRAINT "roadmap_horizon_code_ck" CHECK ("code" IN ('AGORA', 'PROXIMO', 'DEPOIS'));
ALTER TABLE "roadmap_areas" ADD CONSTRAINT "roadmap_area_ck" CHECK ("code" ~ '^[A-Z0-9_]{2,40}$' AND "color" ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE "roadmap_objectives" ADD CONSTRAINT "roadmap_objective_color_ck" CHECK ("color" ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE "roadmap_kpis" ADD CONSTRAINT "roadmap_kpi_ck" CHECK ("unit" IN ('COUNT', 'CENTS', 'BPS', 'SECONDS', 'BOOLEAN') AND "direction" IN ('UP', 'DOWN') AND "source" IN ('GROWTH_PLAN_LINE', 'GROWTH_PLAN_RATIO', 'INTEGRATED_METRIC', 'MANUAL') AND "sourcePeriod" IN ('CURRENT_MONTH', 'PLAN_TO_DATE'));
ALTER TABLE "roadmap_kpi_targets" ADD CONSTRAINT "roadmap_kpi_target_month_ck" CHECK ("month" ~ '^\d{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "roadmap_initiatives" ADD CONSTRAINT "roadmap_initiative_status_ck" CHECK ("status" IN ('RODANDO', 'RODANDO_SEM_RESULTADO', 'PRONTO_PARA_COMECAR', 'PRECISA_CONSTRUIR', 'DO_ZERO', 'A_CONFIRMAR', 'EM_ANDAMENTO', 'CONCLUIDO', 'BLOQUEADO', 'PAUSADO', 'DESCARTADO'));
ALTER TABLE "roadmap_initiatives" ADD CONSTRAINT "roadmap_initiative_horizon_ck" CHECK ("horizon" IN ('AGORA', 'PROXIMO', 'DEPOIS'));
ALTER TABLE "roadmap_initiatives" ADD CONSTRAINT "roadmap_initiative_values_ck" CHECK ("priority" BETWEEN 1 AND 5 AND "progressBps" BETWEEN 0 AND 10000 AND ("impact" IS NULL OR "impact" BETWEEN 0 AND 1) AND ("effort" IS NULL OR "effort" BETWEEN 0 AND 1) AND ("confidence" IS NULL OR "confidence" IN ('ALTA', 'MEDIA', 'BAIXA')));
ALTER TABLE "roadmap_initiatives" ADD CONSTRAINT "roadmap_initiative_dates_ck" CHECK ("startDate" IS NULL OR "endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "roadmap_initiatives" ADD CONSTRAINT "roadmap_initiative_blocker_ck" CHECK ("status" <> 'BLOQUEADO' OR length(btrim(coalesce("blocker", ''))) > 0);
ALTER TABLE "roadmap_initiative_dependencies" ADD CONSTRAINT "roadmap_dependency_self_ck" CHECK ("initiativeId" <> "dependsOnId");
ALTER TABLE "roadmap_milestones" ADD CONSTRAINT "roadmap_milestone_status_ck" CHECK ("status" IN ('PENDENTE', 'ATINGIDO', 'PARCIAL', 'NAO_ATINGIDO'));
ALTER TABLE "roadmap_decisions" ADD CONSTRAINT "roadmap_decision_status_ck" CHECK ("status" IN ('ABERTA', 'DECIDIDA', 'CANCELADA'));
ALTER TABLE "roadmap_decision_links" ADD CONSTRAINT "roadmap_decision_link_target_ck" CHECK (("initiativeId" IS NULL) <> ("objectiveId" IS NULL));
ALTER TABLE "roadmap_risks" ADD CONSTRAINT "roadmap_risk_ck" CHECK ("severity" IN ('ALTA', 'MEDIA', 'BAIXA') AND ("likelihood" IS NULL OR "likelihood" IN ('ALTA', 'MEDIA', 'BAIXA')) AND "status" IN ('ABERTO', 'MITIGADO', 'ACONTECEU', 'ENCERRADO'));
ALTER TABLE "roadmap_triggers" ADD CONSTRAINT "roadmap_trigger_state_ck" CHECK ("state" IN ('ACELERAR', 'SEGURAR', 'NEUTRO', 'SEM_BASE'));
ALTER TABLE "roadmap_checkins" ADD CONSTRAINT "roadmap_checkin_ck" CHECK ("entityType" IN ('INITIATIVE', 'OBJECTIVE', 'MILESTONE') AND length(btrim("note")) > 0 AND ("progressFrom" IS NULL OR "progressFrom" BETWEEN 0 AND 10000) AND ("progressTo" IS NULL OR "progressTo" BETWEEN 0 AND 10000));
ALTER TABLE "roadmap_events" ADD CONSTRAINT "roadmap_event_sequence_ck" CHECK ("sequence" > 0);
ALTER TABLE "roadmap_snapshots" ADD CONSTRAINT "roadmap_snapshot_kind_ck" CHECK ("kind" IN ('MANUAL', 'AUTO_MENSAL', 'APROVACAO'));

-- Chaves compostas com workspace, como no restante do schema.
ALTER TABLE "roadmaps" ADD CONSTRAINT "roadmap_workspace_fk" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE RESTRICT;
ALTER TABLE "roadmaps" ADD CONSTRAINT "roadmap_growth_plan_fk" FOREIGN KEY ("workspaceId", "growthPlanId") REFERENCES "growth_plans"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmaps" ADD CONSTRAINT "roadmap_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmaps" ADD CONSTRAINT "roadmap_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmaps" ADD CONSTRAINT "roadmap_approved_actor_fk" FOREIGN KEY ("workspaceId", "approvedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_objectives" ADD CONSTRAINT "roadmap_objective_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_objectives" ADD CONSTRAINT "roadmap_objective_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_kpis" ADD CONSTRAINT "roadmap_kpi_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_kpis" ADD CONSTRAINT "roadmap_kpi_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_kpi_readings" ADD CONSTRAINT "roadmap_kpi_reading_actor_fk" FOREIGN KEY ("workspaceId", "actorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_initiatives" ADD CONSTRAINT "roadmap_initiative_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_initiatives" ADD CONSTRAINT "roadmap_initiative_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_tasks" ADD CONSTRAINT "roadmap_task_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_tasks" ADD CONSTRAINT "roadmap_task_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_milestones" ADD CONSTRAINT "roadmap_milestone_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_milestones" ADD CONSTRAINT "roadmap_milestone_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_milestones" ADD CONSTRAINT "roadmap_milestone_reviewed_actor_fk" FOREIGN KEY ("workspaceId", "reviewedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_milestone_criteria" ADD CONSTRAINT "roadmap_criterion_kpi_fk" FOREIGN KEY ("workspaceId", "kpiId") REFERENCES "roadmap_kpis"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_decisions" ADD CONSTRAINT "roadmap_decision_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_decisions" ADD CONSTRAINT "roadmap_decision_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_decisions" ADD CONSTRAINT "roadmap_decision_decided_actor_fk" FOREIGN KEY ("workspaceId", "decidedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_decision_links" ADD CONSTRAINT "roadmap_decision_link_initiative_fk" FOREIGN KEY ("workspaceId", "initiativeId") REFERENCES "roadmap_initiatives"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_decision_links" ADD CONSTRAINT "roadmap_decision_link_objective_fk" FOREIGN KEY ("workspaceId", "objectiveId") REFERENCES "roadmap_objectives"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_risks" ADD CONSTRAINT "roadmap_risk_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_risks" ADD CONSTRAINT "roadmap_risk_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_triggers" ADD CONSTRAINT "roadmap_trigger_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_triggers" ADD CONSTRAINT "roadmap_trigger_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_checkins" ADD CONSTRAINT "roadmap_checkin_actor_fk" FOREIGN KEY ("workspaceId", "actorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_events" ADD CONSTRAINT "roadmap_event_actor_fk" FOREIGN KEY ("workspaceId", "actorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "roadmap_snapshots" ADD CONSTRAINT "roadmap_snapshot_actor_fk" FOREIGN KEY ("workspaceId", "actorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;

-- Histórico append-only: eventos, check-ins, leituras manuais e snapshots nunca mudam nem somem.
CREATE FUNCTION roadmap_reject_append_only_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'roadmap history is append-only';
END;
$$;

CREATE TRIGGER "roadmap_events_append_only" BEFORE UPDATE OR DELETE ON "roadmap_events" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_checkins_append_only" BEFORE UPDATE OR DELETE ON "roadmap_checkins" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_kpi_readings_append_only" BEFORE UPDATE OR DELETE ON "roadmap_kpi_readings" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_snapshots_append_only" BEFORE UPDATE OR DELETE ON "roadmap_snapshots" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();

-- Exclusão é sempre lógica (archivedAt): entidades do roadmap não podem ser apagadas.
CREATE TRIGGER "roadmaps_no_delete" BEFORE DELETE ON "roadmaps" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_objectives_no_delete" BEFORE DELETE ON "roadmap_objectives" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_kpis_no_delete" BEFORE DELETE ON "roadmap_kpis" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_initiatives_no_delete" BEFORE DELETE ON "roadmap_initiatives" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_milestones_no_delete" BEFORE DELETE ON "roadmap_milestones" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_decisions_no_delete" BEFORE DELETE ON "roadmap_decisions" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_risks_no_delete" BEFORE DELETE ON "roadmap_risks" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();
CREATE TRIGGER "roadmap_triggers_no_delete" BEFORE DELETE ON "roadmap_triggers" FOR EACH ROW EXECUTE FUNCTION roadmap_reject_append_only_mutation();

-- Importa um documento de roadmap (formato do Anexo A normalizado) como nova versão em rascunho.
-- Usada pelo seed (migration de dados e pnpm roadmap:seed) e pela importação de JSON na tela, sempre com
-- parâmetros ligados. Idempotente pela idempotencyKey; nunca sobrescreve uma versão existente.
CREATE FUNCTION roadmap_import_document(p_workspace UUID, p_actor UUID, p_doc JSONB, p_version INTEGER, p_idempotency TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
  rid UUID;
  plan UUID;
  v_key TEXT := p_doc->>'key';
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text || ':roadmap:' || v_key));
  SELECT id INTO rid FROM "roadmaps" WHERE "workspaceId" = p_workspace AND ("idempotencyKey" = p_idempotency OR ("key" = v_key AND "version" = p_version));
  IF rid IS NOT NULL THEN RETURN rid; END IF;
  IF p_doc->>'growthPlanKey' IS NOT NULL THEN
    SELECT id INTO plan FROM "growth_plans" WHERE "workspaceId" = p_workspace AND "key" = p_doc->>'growthPlanKey' AND "status" = 'PUBLISHED' ORDER BY "version" DESC LIMIT 1;
  END IF;
  rid := gen_random_uuid();
  INSERT INTO "roadmaps" ("id", "workspaceId", "key", "version", "title", "vision", "periodStart", "periodEnd", "focusLabel", "status", "revision", "idempotencyKey", "growthPlanId", "sourceNote", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  VALUES (rid, p_workspace, v_key, p_version, p_doc->>'title', p_doc->>'vision', (p_doc#>>'{period,start}')::date, (p_doc#>>'{period,end}')::date, p_doc#>>'{period,focus}', 'DRAFT', 1, p_idempotency, plan, p_doc->>'sourceNote', p_actor, p_actor, now(), now());

  INSERT INTO "roadmap_horizons" ("id", "workspaceId", "roadmapId", "code", "label", "startDate", "endDate", "meaning", "sortOrder", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, h->>'code', h->>'label', NULLIF(h->>'start', '')::date, NULLIF(h->>'end', '')::date, h->>'meaning', (n - 1)::int, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'horizons', '[]'::jsonb)) WITH ORDINALITY AS t(h, n);

  INSERT INTO "roadmap_areas" ("id", "workspaceId", "roadmapId", "code", "label", "color", "sortOrder", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, a->>'code', a->>'label', a->>'color', (n - 1)::int, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'areas', '[]'::jsonb)) WITH ORDINALITY AS t(a, n);

  INSERT INTO "roadmap_objectives" ("id", "workspaceId", "roadmapId", "code", "title", "problem", "emoji", "color", "ownerLabel", "sortOrder", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, o->>'code', o->>'title', o->>'problem', o->>'emoji', o->>'color', NULLIF(o->>'owner', ''), (n - 1)::int, p_actor, p_actor, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'objectives', '[]'::jsonb)) WITH ORDINALITY AS t(o, n);

  INSERT INTO "roadmap_kpis" ("id", "workspaceId", "roadmapId", "objectiveId", "code", "label", "unit", "direction", "source", "sourceRef", "sourcePeriod", "baselineValue", "baselineSource", "baselineDate", "targetValue", "targetDate", "featured", "sortOrder", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, o.id, k->>'code', k->>'label', k->>'unit', k->>'direction', k->>'source', NULLIF(k->>'sourceRef', ''), coalesce(k->>'sourcePeriod', 'CURRENT_MONTH'),
    (k->>'baseline')::bigint, NULLIF(k->>'baselineSource', ''), NULLIF(k->>'baselineDate', '')::date, (k->>'target')::bigint, NULLIF(k->>'targetDate', '')::date, coalesce((k->>'featured')::boolean, false), (n - 1)::int, p_actor, p_actor, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'kpis', '[]'::jsonb)) WITH ORDINALITY AS t(k, n)
  JOIN "roadmap_objectives" o ON o."workspaceId" = p_workspace AND o."roadmapId" = rid AND o."code" = k->>'objective';

  INSERT INTO "roadmap_kpi_targets" ("id", "workspaceId", "roadmapId", "kpiId", "month", "targetValue", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, kp.id, mt->>'month', (mt->>'value')::bigint, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'kpis', '[]'::jsonb)) AS k
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(k->'targets', '[]'::jsonb)) AS mt
  JOIN "roadmap_kpis" kp ON kp."workspaceId" = p_workspace AND kp."roadmapId" = rid AND kp."code" = k->>'code';

  INSERT INTO "roadmap_initiatives" ("id", "workspaceId", "roadmapId", "objectiveId", "code", "title", "area", "status", "horizon", "startDate", "endDate", "whenLabel", "ownerLabel", "why", "currentState", "nextStep", "impact", "effort", "priority", "critical", "progressBps", "blocker", "proposedBy", "confidence", "sortOrder", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, o.id, i->>'code', i->>'title', i->>'area', i->>'status', i->>'horizon', NULLIF(i->>'startDate', '')::date, NULLIF(i->>'endDate', '')::date, NULLIF(i->>'whenLabel', ''), NULLIF(i->>'owner', ''),
    NULLIF(i->>'why', ''), NULLIF(i->>'currentState', ''), NULLIF(i->>'nextStep', ''), (i->>'impact')::numeric(3, 2), (i->>'effort')::numeric(3, 2), coalesce((i->>'priority')::int, 3), coalesce((i->>'critical')::boolean, false),
    coalesce((i->>'progressBps')::int, 0), NULLIF(i->>'blocker', ''), NULLIF(i->>'proposedBy', ''), NULLIF(i->>'confidence', ''), (n - 1)::int, p_actor, p_actor, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'initiatives', '[]'::jsonb)) WITH ORDINALITY AS t(i, n)
  JOIN "roadmap_objectives" o ON o."workspaceId" = p_workspace AND o."roadmapId" = rid AND o."code" = i->>'objective';

  INSERT INTO "roadmap_initiative_kpis" ("id", "workspaceId", "roadmapId", "initiativeId", "kpiId", "createdAt")
  SELECT gen_random_uuid(), p_workspace, rid, ini.id, kp.id, now()
  FROM jsonb_array_elements(coalesce(p_doc->'initiatives', '[]'::jsonb)) AS i
  CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(i->'kpis', '[]'::jsonb)) AS ref(value)
  JOIN "roadmap_initiatives" ini ON ini."workspaceId" = p_workspace AND ini."roadmapId" = rid AND ini."code" = i->>'code'
  JOIN "roadmap_kpis" kp ON kp."workspaceId" = p_workspace AND kp."roadmapId" = rid AND kp."code" = ref.value
  ON CONFLICT DO NOTHING;

  INSERT INTO "roadmap_initiative_dependencies" ("id", "workspaceId", "roadmapId", "initiativeId", "dependsOnId", "createdAt")
  SELECT gen_random_uuid(), p_workspace, rid, ini.id, dep.id, now()
  FROM jsonb_array_elements(coalesce(p_doc->'initiatives', '[]'::jsonb)) AS i
  CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(i->'dependsOn', '[]'::jsonb)) AS ref(value)
  JOIN "roadmap_initiatives" ini ON ini."workspaceId" = p_workspace AND ini."roadmapId" = rid AND ini."code" = i->>'code'
  JOIN "roadmap_initiatives" dep ON dep."workspaceId" = p_workspace AND dep."roadmapId" = rid AND dep."code" = ref.value
  WHERE ini.id <> dep.id
  ON CONFLICT DO NOTHING;

  INSERT INTO "roadmap_tasks" ("id", "workspaceId", "roadmapId", "initiativeId", "title", "done", "doneAt", "ownerLabel", "dueDate", "sortOrder", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, ini.id, tk->>'title', coalesce((tk->>'done')::boolean, false), CASE WHEN coalesce((tk->>'done')::boolean, false) THEN now() END, NULLIF(tk->>'owner', ''), NULLIF(tk->>'dueDate', '')::date, (n - 1)::int, p_actor, p_actor, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'initiatives', '[]'::jsonb)) AS i
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(i->'tasks', '[]'::jsonb)) WITH ORDINALITY AS t(tk, n)
  JOIN "roadmap_initiatives" ini ON ini."workspaceId" = p_workspace AND ini."roadmapId" = rid AND ini."code" = i->>'code';

  INSERT INTO "roadmap_milestones" ("id", "workspaceId", "roadmapId", "code", "title", "date", "ifMissed", "status", "reviewNote", "sortOrder", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, m->>'code', m->>'title', (m->>'date')::date, NULLIF(m->>'ifMissed', ''), coalesce(m->>'status', 'PENDENTE'), NULLIF(m->>'reviewNote', ''), (n - 1)::int, p_actor, p_actor, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'milestones', '[]'::jsonb)) WITH ORDINALITY AS t(m, n);

  INSERT INTO "roadmap_milestone_criteria" ("id", "workspaceId", "roadmapId", "milestoneId", "text", "kpiId", "met", "metNote", "sortOrder", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, ms.id, c->>'text', kp.id, (c->>'met')::boolean, NULLIF(c->>'note', ''), (n - 1)::int, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'milestones', '[]'::jsonb)) AS m
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(m->'criteria', '[]'::jsonb)) WITH ORDINALITY AS t(c, n)
  JOIN "roadmap_milestones" ms ON ms."workspaceId" = p_workspace AND ms."roadmapId" = rid AND ms."code" = m->>'code'
  LEFT JOIN "roadmap_kpis" kp ON kp."workspaceId" = p_workspace AND kp."roadmapId" = rid AND kp."code" = c->>'kpi';

  INSERT INTO "roadmap_decisions" ("id", "workspaceId", "roadmapId", "code", "title", "ownerLabel", "dueDate", "status", "outcome", "sortOrder", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, d->>'code', d->>'title', NULLIF(d->>'owner', ''), NULLIF(d->>'due', '')::date, coalesce(d->>'status', 'ABERTA'), NULLIF(d->>'outcome', ''), (n - 1)::int, p_actor, p_actor, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'decisions', '[]'::jsonb)) WITH ORDINALITY AS t(d, n);

  INSERT INTO "roadmap_decision_links" ("id", "workspaceId", "roadmapId", "decisionId", "initiativeId", "objectiveId", "createdAt")
  SELECT gen_random_uuid(), p_workspace, rid, de.id, ini.id, NULL, now()
  FROM jsonb_array_elements(coalesce(p_doc->'decisions', '[]'::jsonb)) AS d
  CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(d->'initiatives', '[]'::jsonb)) AS ref(value)
  JOIN "roadmap_decisions" de ON de."workspaceId" = p_workspace AND de."roadmapId" = rid AND de."code" = d->>'code'
  JOIN "roadmap_initiatives" ini ON ini."workspaceId" = p_workspace AND ini."roadmapId" = rid AND ini."code" = ref.value;

  INSERT INTO "roadmap_decision_links" ("id", "workspaceId", "roadmapId", "decisionId", "initiativeId", "objectiveId", "createdAt")
  SELECT gen_random_uuid(), p_workspace, rid, de.id, NULL, o.id, now()
  FROM jsonb_array_elements(coalesce(p_doc->'decisions', '[]'::jsonb)) AS d
  CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(d->'objectives', '[]'::jsonb)) AS ref(value)
  JOIN "roadmap_decisions" de ON de."workspaceId" = p_workspace AND de."roadmapId" = rid AND de."code" = d->>'code'
  JOIN "roadmap_objectives" o ON o."workspaceId" = p_workspace AND o."roadmapId" = rid AND o."code" = ref.value;

  INSERT INTO "roadmap_risks" ("id", "workspaceId", "roadmapId", "code", "title", "severity", "likelihood", "mitigation", "status", "sortOrder", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, r->>'code', r->>'title', r->>'severity', NULLIF(r->>'likelihood', ''), NULLIF(r->>'mitigation', ''), coalesce(r->>'status', 'ABERTO'), (n - 1)::int, p_actor, p_actor, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'risks', '[]'::jsonb)) WITH ORDINALITY AS t(r, n);

  INSERT INTO "roadmap_risk_objectives" ("id", "workspaceId", "roadmapId", "riskId", "objectiveId", "createdAt")
  SELECT gen_random_uuid(), p_workspace, rid, ri.id, o.id, now()
  FROM jsonb_array_elements(coalesce(p_doc->'risks', '[]'::jsonb)) AS r
  CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(r->'objectives', '[]'::jsonb)) AS ref(value)
  JOIN "roadmap_risks" ri ON ri."workspaceId" = p_workspace AND ri."roadmapId" = rid AND ri."code" = r->>'code'
  JOIN "roadmap_objectives" o ON o."workspaceId" = p_workspace AND o."roadmapId" = rid AND o."code" = ref.value
  ON CONFLICT DO NOTHING;

  INSERT INTO "roadmap_triggers" ("id", "workspaceId", "roadmapId", "code", "front", "accelerateRule", "holdRule", "state", "stateNote", "sortOrder", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), p_workspace, rid, g->>'code', g->>'front', NULLIF(g->>'accelerate', ''), NULLIF(g->>'hold', ''), coalesce(g->>'state', 'SEM_BASE'), NULLIF(g->>'stateNote', ''), (n - 1)::int, p_actor, p_actor, now(), now()
  FROM jsonb_array_elements(coalesce(p_doc->'triggers', '[]'::jsonb)) WITH ORDINALITY AS t(g, n);

  INSERT INTO "roadmap_trigger_kpis" ("id", "workspaceId", "roadmapId", "triggerId", "kpiId", "createdAt")
  SELECT gen_random_uuid(), p_workspace, rid, tr.id, kp.id, now()
  FROM jsonb_array_elements(coalesce(p_doc->'triggers', '[]'::jsonb)) AS g
  CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(g->'kpis', '[]'::jsonb)) AS ref(value)
  JOIN "roadmap_triggers" tr ON tr."workspaceId" = p_workspace AND tr."roadmapId" = rid AND tr."code" = g->>'code'
  JOIN "roadmap_kpis" kp ON kp."workspaceId" = p_workspace AND kp."roadmapId" = rid AND kp."code" = ref.value
  ON CONFLICT DO NOTHING;

  INSERT INTO "roadmap_events" ("id", "workspaceId", "roadmapId", "sequence", "entityType", "entityId", "entityCode", "action", "diff", "afterApproval", "actorId", "idempotencyKey", "at")
  VALUES (gen_random_uuid(), p_workspace, rid, 1, 'ROADMAP', rid, v_key || ':v' || p_version, 'IMPORTED',
    jsonb_build_object('after', jsonb_build_object('title', p_doc->>'title', 'version', p_version, 'objectives', jsonb_array_length(coalesce(p_doc->'objectives', '[]'::jsonb)), 'kpis', jsonb_array_length(coalesce(p_doc->'kpis', '[]'::jsonb)), 'initiatives', jsonb_array_length(coalesce(p_doc->'initiatives', '[]'::jsonb)))),
    false, p_actor, p_idempotency || ':imported', now());
  RETURN rid;
END;
$$;

-- Permissões: administrador recebe todas; gestor comercial lê e gerencia; visualizador, closer e SDR só leem.
INSERT INTO "permissions" ("id", "key", "description", "createdAt") VALUES
  (md5('permission:roadmap.read')::uuid, 'roadmap.read', 'Consultar o roadmap estratégico (Financeiro › Estratégia)', CURRENT_TIMESTAMP),
  (md5('permission:roadmap.manage')::uuid, 'roadmap.manage', 'Editar o roadmap estratégico: iniciativas, metas, marcos, decisões, riscos e gatilhos', CURRENT_TIMESTAMP),
  (md5('permission:roadmap.approve')::uuid, 'roadmap.approve', 'Aprovar versões do roadmap estratégico e importar JSON', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("id", "workspaceId", "roleId", "permissionId", "scope", "createdByActorId", "createdAt")
SELECT md5(role."workspaceId"::text || ':' || role.id::text || ':' || permission.key)::uuid, role."workspaceId", role.id, permission.id,
  'WORKSPACE'::"PermissionScope", role."createdByActorId", CURRENT_TIMESTAMP
FROM "roles" role
JOIN "permissions" permission ON (
  (role.key = 'administrator' AND permission.key IN ('roadmap.read', 'roadmap.manage', 'roadmap.approve'))
  OR (role.key = 'commercial_manager' AND permission.key IN ('roadmap.read', 'roadmap.manage'))
  OR (role.key IN ('viewer', 'closer', 'sdr') AND permission.key = 'roadmap.read')
)
WHERE role."deletedAt" IS NULL
ON CONFLICT ("workspaceId", "roleId", "permissionId") DO UPDATE SET "scope" = EXCLUDED."scope";

DO $$ BEGIN
  IF current_schema() = 'crm' THEN
    REVOKE ALL ON "roadmaps", "roadmap_horizons", "roadmap_areas", "roadmap_objectives", "roadmap_kpis", "roadmap_kpi_targets", "roadmap_kpi_readings", "roadmap_initiatives", "roadmap_initiative_kpis", "roadmap_initiative_dependencies", "roadmap_tasks", "roadmap_milestones", "roadmap_milestone_criteria", "roadmap_decisions", "roadmap_decision_links", "roadmap_risks", "roadmap_risk_objectives", "roadmap_triggers", "roadmap_trigger_kpis", "roadmap_checkins", "roadmap_events", "roadmap_snapshots" FROM PUBLIC, anon, authenticated, service_role, crm_politizai_runtime;
    GRANT SELECT, INSERT, UPDATE ON "roadmaps", "roadmap_horizons", "roadmap_areas", "roadmap_objectives", "roadmap_kpis", "roadmap_kpi_targets", "roadmap_initiatives", "roadmap_tasks", "roadmap_milestones", "roadmap_milestone_criteria", "roadmap_decisions", "roadmap_risks", "roadmap_triggers" TO crm_politizai_runtime;
    GRANT SELECT, INSERT, DELETE ON "roadmap_initiative_kpis", "roadmap_initiative_dependencies", "roadmap_decision_links", "roadmap_risk_objectives", "roadmap_trigger_kpis" TO crm_politizai_runtime;
    GRANT SELECT, INSERT ON "roadmap_kpi_readings", "roadmap_checkins", "roadmap_events", "roadmap_snapshots" TO crm_politizai_runtime;
    REVOKE ALL ON FUNCTION roadmap_import_document(UUID, UUID, JSONB, INTEGER, TEXT) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION roadmap_import_document(UUID, UUID, JSONB, INTEGER, TEXT) TO crm_politizai_runtime;
  END IF;
END $$;
