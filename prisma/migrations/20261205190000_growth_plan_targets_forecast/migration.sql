-- Financeiro › Metas e Forecasting: plano de crescimento versionado (MAPA).
-- Estritamente aditiva: cria tabelas novas, gatilhos de imutabilidade e permissões.
-- Dinheiro em centavos (BIGINT), percentuais em basis points, mês civil AAAA-MM no fuso do workspace.

CREATE TYPE "GrowthPlanStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');

CREATE TYPE "GrowthPlanAssumptionKind" AS ENUM ('BPS', 'CENTS', 'INTEGER', 'DECIMAL_STRING');

CREATE TYPE "GrowthPlanRole" AS ENUM ('CLOSER', 'SDR', 'CUSTOMER_SUCCESS', 'DEV');

CREATE TYPE "GrowthPlanLevel" AS ENUM ('JUNIOR', 'PLENO', 'SENIOR', 'CURRENT');

CREATE TYPE "GrowthPlanCostLine" AS ENUM ('adSpend', 'payroll', 'commissions', 'office', 'infra', 'ai', 'tax', 'proLabore', 'excluded');

CREATE TYPE "GrowthPlanEventType" AS ENUM ('DRAFT_CREATED', 'DRAFT_UPDATED', 'TARGETS_RECALCULATED', 'PUBLISHED', 'NEW_VERSION', 'SUPERSEDED', 'RETIRED');

CREATE TABLE "growth_plans" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "periodStart" TIMESTAMPTZ(3) NOT NULL,
    "periodEnd" TIMESTAMPTZ(3) NOT NULL,
    "timeZone" TEXT NOT NULL,
    "status" "GrowthPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "supersedesPlanId" UUID,
    "publishedAt" TIMESTAMPTZ(3),
    "retiredAt" TIMESTAMPTZ(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "idempotencyKey" TEXT NOT NULL,
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "growth_plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "growth_plan_assumptions" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "valueKind" "GrowthPlanAssumptionKind" NOT NULL,
    "value" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "growth_plan_assumptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "growth_plan_months" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "holidays" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "businessDays" INTEGER NOT NULL,
    "closers" INTEGER NOT NULL,
    "sdrs" INTEGER NOT NULL,
    "customerSuccess" INTEGER NOT NULL,
    "leads" INTEGER NOT NULL,
    "meetingsScheduled" INTEGER NOT NULL,
    "meetingsHeld" INTEGER NOT NULL,
    "newContracts" INTEGER NOT NULL,
    "activeCustomers" INTEGER NOT NULL,
    "soldAcvCents" BIGINT NOT NULL,
    "upfrontCents" BIGINT NOT NULL,
    "installmentsCents" BIGINT NOT NULL,
    "cashInCents" BIGINT NOT NULL,
    "adSpendCents" BIGINT NOT NULL,
    "payrollCents" BIGINT NOT NULL,
    "commissionsCents" BIGINT NOT NULL,
    "officeCents" BIGINT NOT NULL,
    "infraCents" BIGINT NOT NULL,
    "aiCents" BIGINT NOT NULL,
    "taxCents" BIGINT NOT NULL,
    "totalCostCents" BIGINT NOT NULL,
    "profitCents" BIGINT NOT NULL,
    "proLaboreCents" BIGINT NOT NULL,
    "cashEndCents" BIGINT NOT NULL,
    "mrrCents" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "growth_plan_months_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "growth_plan_headcount" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "role" "GrowthPlanRole" NOT NULL,
    "level" "GrowthPlanLevel" NOT NULL,
    "count" INTEGER NOT NULL,
    "monthlySalaryCents" BIGINT NOT NULL,
    "monthlyBonusCents" BIGINT NOT NULL DEFAULT 0,
    "startsOn" DATE NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_plan_headcount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "growth_plan_salary_table" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "role" "GrowthPlanRole" NOT NULL,
    "level" "GrowthPlanLevel" NOT NULL,
    "monthlySalaryCents" BIGINT NOT NULL,
    "monthlyBonusCents" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_plan_salary_table_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "growth_plan_cost_mappings" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "line" "GrowthPlanCostLine" NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdByActorId" UUID NOT NULL,
    "updatedByActorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "growth_plan_cost_mappings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "growth_plan_events" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "type" "GrowthPlanEventType" NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "actorId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "growth_plan_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "growth_plan_month_actual_overrides" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "value" INTEGER,
    "reason" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_plan_month_actual_overrides_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "growth_forecast_snapshots" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "asOf" TIMESTAMPTZ(3) NOT NULL,
    "asOfDate" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "note" TEXT,
    "payload" JSONB NOT NULL,
    "inputsHash" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_forecast_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "growth_plans_workspaceId_status_periodStart_periodEnd_idx" ON "growth_plans"("workspaceId", "status", "periodStart", "periodEnd");

CREATE UNIQUE INDEX "growth_plans_workspaceId_id_key" ON "growth_plans"("workspaceId", "id");

CREATE UNIQUE INDEX "growth_plans_workspaceId_key_version_key" ON "growth_plans"("workspaceId", "key", "version");

CREATE UNIQUE INDEX "growth_plans_workspaceId_idempotencyKey_key" ON "growth_plans"("workspaceId", "idempotencyKey");

CREATE UNIQUE INDEX "growth_plan_assumptions_workspaceId_id_key" ON "growth_plan_assumptions"("workspaceId", "id");

CREATE UNIQUE INDEX "growth_plan_assumptions_workspaceId_planId_key_key" ON "growth_plan_assumptions"("workspaceId", "planId", "key");

CREATE UNIQUE INDEX "growth_plan_months_workspaceId_id_key" ON "growth_plan_months"("workspaceId", "id");

CREATE UNIQUE INDEX "growth_plan_months_workspaceId_planId_month_key" ON "growth_plan_months"("workspaceId", "planId", "month");

CREATE INDEX "growth_plan_headcount_workspaceId_planId_month_idx" ON "growth_plan_headcount"("workspaceId", "planId", "month");

CREATE UNIQUE INDEX "growth_plan_headcount_workspaceId_id_key" ON "growth_plan_headcount"("workspaceId", "id");

CREATE UNIQUE INDEX "growth_plan_salary_table_workspaceId_id_key" ON "growth_plan_salary_table"("workspaceId", "id");

CREATE UNIQUE INDEX "growth_plan_salary_table_workspaceId_planId_role_level_key" ON "growth_plan_salary_table"("workspaceId", "planId", "role", "level");

CREATE UNIQUE INDEX "growth_plan_cost_mappings_workspaceId_id_key" ON "growth_plan_cost_mappings"("workspaceId", "id");

CREATE UNIQUE INDEX "growth_plan_cost_mappings_workspaceId_categoryId_key" ON "growth_plan_cost_mappings"("workspaceId", "categoryId");

CREATE INDEX "growth_plan_events_workspaceId_planId_occurredAt_idx" ON "growth_plan_events"("workspaceId", "planId", "occurredAt");

CREATE UNIQUE INDEX "growth_plan_events_workspaceId_id_key" ON "growth_plan_events"("workspaceId", "id");

CREATE UNIQUE INDEX "growth_plan_events_workspaceId_idempotencyKey_key" ON "growth_plan_events"("workspaceId", "idempotencyKey");

CREATE UNIQUE INDEX "growth_plan_events_workspaceId_planId_sequence_key" ON "growth_plan_events"("workspaceId", "planId", "sequence");

CREATE INDEX "growth_plan_month_actual_overrides_workspaceId_planId_month_idx" ON "growth_plan_month_actual_overrides"("workspaceId", "planId", "month", "metric", "createdAt");

CREATE UNIQUE INDEX "growth_plan_month_actual_overrides_workspaceId_id_key" ON "growth_plan_month_actual_overrides"("workspaceId", "id");

CREATE UNIQUE INDEX "growth_plan_month_actual_overrides_workspaceId_idempotencyK_key" ON "growth_plan_month_actual_overrides"("workspaceId", "idempotencyKey");

CREATE INDEX "growth_forecast_snapshots_workspaceId_planId_asOf_idx" ON "growth_forecast_snapshots"("workspaceId", "planId", "asOf");

CREATE UNIQUE INDEX "growth_forecast_snapshots_workspaceId_id_key" ON "growth_forecast_snapshots"("workspaceId", "id");

CREATE UNIQUE INDEX "growth_forecast_snapshots_workspaceId_idempotencyKey_key" ON "growth_forecast_snapshots"("workspaceId", "idempotencyKey");

ALTER TABLE "growth_plan_assumptions" ADD CONSTRAINT "growth_plan_assumptions_workspaceId_planId_fkey" FOREIGN KEY ("workspaceId", "planId") REFERENCES "growth_plans"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "growth_plan_months" ADD CONSTRAINT "growth_plan_months_workspaceId_planId_fkey" FOREIGN KEY ("workspaceId", "planId") REFERENCES "growth_plans"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "growth_plan_headcount" ADD CONSTRAINT "growth_plan_headcount_workspaceId_planId_fkey" FOREIGN KEY ("workspaceId", "planId") REFERENCES "growth_plans"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "growth_plan_salary_table" ADD CONSTRAINT "growth_plan_salary_table_workspaceId_planId_fkey" FOREIGN KEY ("workspaceId", "planId") REFERENCES "growth_plans"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "growth_plan_events" ADD CONSTRAINT "growth_plan_events_workspaceId_planId_fkey" FOREIGN KEY ("workspaceId", "planId") REFERENCES "growth_plans"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "growth_plan_month_actual_overrides" ADD CONSTRAINT "growth_plan_month_actual_overrides_workspaceId_planId_fkey" FOREIGN KEY ("workspaceId", "planId") REFERENCES "growth_plans"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "growth_forecast_snapshots" ADD CONSTRAINT "growth_forecast_snapshots_workspaceId_planId_fkey" FOREIGN KEY ("workspaceId", "planId") REFERENCES "growth_plans"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integridade de domínio.
ALTER TABLE "growth_plans" ADD CONSTRAINT "growth_plan_version_ck" CHECK ("version" > 0 AND "revision" > 0);
ALTER TABLE "growth_plans" ADD CONSTRAINT "growth_plan_period_ck" CHECK ("periodEnd" > "periodStart");
ALTER TABLE "growth_plans" ADD CONSTRAINT "growth_plan_key_ck" CHECK ("key" ~ '^[a-z0-9][a-z0-9_-]{2,79}$');
ALTER TABLE "growth_plans" ADD CONSTRAINT "growth_plan_status_dates_ck" CHECK (("status" = 'DRAFT' AND "publishedAt" IS NULL AND "retiredAt" IS NULL) OR ("status" = 'PUBLISHED' AND "publishedAt" IS NOT NULL AND "retiredAt" IS NULL) OR ("status" = 'RETIRED' AND "publishedAt" IS NOT NULL AND "retiredAt" IS NOT NULL));
ALTER TABLE "growth_plan_months" ADD CONSTRAINT "growth_plan_month_format_ck" CHECK ("month" ~ '^\d{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "growth_plan_months" ADD CONSTRAINT "growth_plan_month_counts_ck" CHECK ("businessDays" BETWEEN 0 AND 31 AND "closers" >= 0 AND "sdrs" >= 0 AND "customerSuccess" >= 0 AND "leads" >= 0 AND "meetingsScheduled" >= 0 AND "meetingsHeld" >= 0 AND "newContracts" >= 0 AND "activeCustomers" >= 0);
ALTER TABLE "growth_plan_months" ADD CONSTRAINT "growth_plan_month_cents_ck" CHECK ("soldAcvCents" >= 0 AND "upfrontCents" >= 0 AND "installmentsCents" >= 0 AND "cashInCents" >= 0 AND "adSpendCents" >= 0 AND "payrollCents" >= 0 AND "commissionsCents" >= 0 AND "officeCents" >= 0 AND "infraCents" >= 0 AND "aiCents" >= 0 AND "taxCents" >= 0 AND "totalCostCents" >= 0 AND "proLaboreCents" >= 0 AND "mrrCents" >= 0);
ALTER TABLE "growth_plan_headcount" ADD CONSTRAINT "growth_plan_headcount_ck" CHECK ("month" ~ '^\d{4}-(0[1-9]|1[0-2])$' AND "count" >= 0 AND "monthlySalaryCents" >= 0 AND "monthlyBonusCents" >= 0);
ALTER TABLE "growth_plan_salary_table" ADD CONSTRAINT "growth_plan_salary_ck" CHECK ("monthlySalaryCents" >= 0 AND "monthlyBonusCents" >= 0);
ALTER TABLE "growth_plan_events" ADD CONSTRAINT "growth_plan_event_sequence_ck" CHECK ("sequence" > 0);
ALTER TABLE "growth_plan_month_actual_overrides" ADD CONSTRAINT "growth_plan_override_ck" CHECK ("month" ~ '^\d{4}-(0[1-9]|1[0-2])$' AND "metric" IN ('closers', 'sdrs', 'customerSuccess') AND ("value" IS NULL OR "value" >= 0));
ALTER TABLE "growth_plan_assumptions" ADD CONSTRAINT "growth_plan_assumption_bps_ck" CHECK ("valueKind" <> 'BPS' OR ("value" ~ '^\d+$' AND "value"::bigint BETWEEN 0 AND 10000));

-- Chaves compostas com workspace, como no restante do schema.
ALTER TABLE "growth_plans" ADD CONSTRAINT "growth_plan_workspace_fk" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE RESTRICT;
ALTER TABLE "growth_plans" ADD CONSTRAINT "growth_plan_supersedes_fk" FOREIGN KEY ("workspaceId", "supersedesPlanId") REFERENCES "growth_plans"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "growth_plans" ADD CONSTRAINT "growth_plan_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "growth_plans" ADD CONSTRAINT "growth_plan_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "growth_plan_cost_mappings" ADD CONSTRAINT "growth_plan_cost_mapping_workspace_fk" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE RESTRICT;
ALTER TABLE "growth_plan_cost_mappings" ADD CONSTRAINT "growth_plan_cost_mapping_category_fk" FOREIGN KEY ("workspaceId", "categoryId") REFERENCES "financial_categories"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "growth_plan_cost_mappings" ADD CONSTRAINT "growth_plan_cost_mapping_created_actor_fk" FOREIGN KEY ("workspaceId", "createdByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "growth_plan_cost_mappings" ADD CONSTRAINT "growth_plan_cost_mapping_updated_actor_fk" FOREIGN KEY ("workspaceId", "updatedByActorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "growth_plan_events" ADD CONSTRAINT "growth_plan_event_actor_fk" FOREIGN KEY ("workspaceId", "actorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "growth_plan_month_actual_overrides" ADD CONSTRAINT "growth_plan_override_actor_fk" FOREIGN KEY ("workspaceId", "actorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;
ALTER TABLE "growth_forecast_snapshots" ADD CONSTRAINT "growth_forecast_snapshot_actor_fk" FOREIGN KEY ("workspaceId", "actorId") REFERENCES "actors"("workspaceId", "id") ON DELETE RESTRICT;

-- Histórico append-only e plano publicado congelado.
CREATE FUNCTION growth_plan_reject_append_only_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'growth plan history is append-only';
END;
$$;

CREATE FUNCTION growth_plan_protect_published_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" <> 'DRAFT' AND ROW(NEW."key", NEW."version", NEW."name", NEW."description", NEW."periodStart", NEW."periodEnd", NEW."timeZone", NEW."supersedesPlanId", NEW."idempotencyKey", NEW."createdByActorId", NEW."publishedAt") IS DISTINCT FROM ROW(OLD."key", OLD."version", OLD."name", OLD."description", OLD."periodStart", OLD."periodEnd", OLD."timeZone", OLD."supersedesPlanId", OLD."idempotencyKey", OLD."createdByActorId", OLD."publishedAt") THEN
    RAISE EXCEPTION 'published growth plan material fields are immutable';
  END IF;
  IF OLD."status" = 'RETIRED' AND NEW."status" <> 'RETIRED' THEN
    RAISE EXCEPTION 'retired growth plan cannot be reactivated';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION growth_plan_protect_published_child() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "growth_plans" p WHERE p."workspaceId" = COALESCE(NEW."workspaceId", OLD."workspaceId") AND p."id" = COALESCE(NEW."planId", OLD."planId") AND p."status" <> 'DRAFT') THEN
    RAISE EXCEPTION 'published growth plan targets are immutable';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER "growth_plans_published_immutable" BEFORE UPDATE ON "growth_plans" FOR EACH ROW EXECUTE FUNCTION growth_plan_protect_published_plan();
CREATE TRIGGER "growth_plan_assumptions_published_immutable" BEFORE INSERT OR UPDATE OR DELETE ON "growth_plan_assumptions" FOR EACH ROW EXECUTE FUNCTION growth_plan_protect_published_child();
CREATE TRIGGER "growth_plan_months_published_immutable" BEFORE INSERT OR UPDATE OR DELETE ON "growth_plan_months" FOR EACH ROW EXECUTE FUNCTION growth_plan_protect_published_child();
CREATE TRIGGER "growth_plan_headcount_published_immutable" BEFORE INSERT OR UPDATE OR DELETE ON "growth_plan_headcount" FOR EACH ROW EXECUTE FUNCTION growth_plan_protect_published_child();
CREATE TRIGGER "growth_plan_salary_table_published_immutable" BEFORE INSERT OR UPDATE OR DELETE ON "growth_plan_salary_table" FOR EACH ROW EXECUTE FUNCTION growth_plan_protect_published_child();
CREATE TRIGGER "growth_plan_events_append_only" BEFORE UPDATE OR DELETE ON "growth_plan_events" FOR EACH ROW EXECUTE FUNCTION growth_plan_reject_append_only_mutation();
CREATE TRIGGER "growth_plan_overrides_append_only" BEFORE UPDATE OR DELETE ON "growth_plan_month_actual_overrides" FOR EACH ROW EXECUTE FUNCTION growth_plan_reject_append_only_mutation();
CREATE TRIGGER "growth_forecast_snapshots_append_only" BEFORE UPDATE OR DELETE ON "growth_forecast_snapshots" FOR EACH ROW EXECUTE FUNCTION growth_plan_reject_append_only_mutation();

-- Permissões: administrador recebe todas; gestor comercial lê e gerencia; visualizador lê.
-- SDR e closer não recebem acesso porque a aba mostra caixa e lucro da empresa.
INSERT INTO "permissions" ("id", "key", "description", "createdAt") VALUES
  (md5('permission:growthplan.read')::uuid, 'growthplan.read', 'Consultar metas e forecasting do plano de crescimento', CURRENT_TIMESTAMP),
  (md5('permission:growthplan.manage')::uuid, 'growthplan.manage', 'Editar rascunho do plano de crescimento e mapeamento de custos', CURRENT_TIMESTAMP),
  (md5('permission:growthplan.publish')::uuid, 'growthplan.publish', 'Publicar, versionar e retirar o plano de crescimento', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("id", "workspaceId", "roleId", "permissionId", "scope", "createdByActorId", "createdAt")
SELECT md5(role."workspaceId"::text || ':' || role.id::text || ':' || permission.key)::uuid, role."workspaceId", role.id, permission.id,
  'WORKSPACE'::"PermissionScope", role."createdByActorId", CURRENT_TIMESTAMP
FROM "roles" role
JOIN "permissions" permission ON (
  (role.key = 'administrator' AND permission.key IN ('growthplan.read', 'growthplan.manage', 'growthplan.publish'))
  OR (role.key = 'commercial_manager' AND permission.key IN ('growthplan.read', 'growthplan.manage'))
  OR (role.key = 'viewer' AND permission.key = 'growthplan.read')
)
WHERE role."deletedAt" IS NULL
ON CONFLICT ("workspaceId", "roleId", "permissionId") DO UPDATE SET "scope" = EXCLUDED."scope";

DO $$ BEGIN
  IF current_schema() = 'crm' THEN
    REVOKE ALL ON "growth_plans", "growth_plan_assumptions", "growth_plan_months", "growth_plan_headcount", "growth_plan_salary_table", "growth_plan_cost_mappings", "growth_plan_events", "growth_plan_month_actual_overrides", "growth_forecast_snapshots" FROM PUBLIC, anon, authenticated, service_role, crm_politizai_runtime;
    GRANT SELECT, INSERT, UPDATE ON "growth_plans", "growth_plan_cost_mappings" TO crm_politizai_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "growth_plan_assumptions", "growth_plan_months", "growth_plan_headcount", "growth_plan_salary_table" TO crm_politizai_runtime;
    GRANT SELECT, INSERT ON "growth_plan_events", "growth_plan_month_actual_overrides", "growth_forecast_snapshots" TO crm_politizai_runtime;
  END IF;
END $$;
