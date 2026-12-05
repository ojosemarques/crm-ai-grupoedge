import { growthPlanMetricKeys } from "../domain/growth-plan-contracts";
import { MAPA_S1_2027, mapaAssumptions, mapaHeadcount, mapaHolidays, mapaMonths, mapaSalaryTable, suggestedCostMapping } from "../domain/mapa-s1-2027";

/**
 * Seed idempotente do plano "MAPA S1 2027" v1 (publicado), gerado a partir dos dados versionados em
 * `mapa-s1-2027.ts`. O resultado é um único bloco `DO $$ … $$`, usado tanto pela migration de dados quanto
 * por `scripts/run-growth-plan-seed.ts`. Rodar de novo não duplica nada: o plano é localizado pela
 * idempotencyKey e o mapeamento de custos usa ON CONFLICT DO NOTHING (sugestões ficam sem confirmação).
 */
const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
const nullable = (value: string | null | undefined) => value === null || value === undefined ? "NULL" : quote(value);

export function buildGrowthPlanSeedSql(workspaceSlug: string = MAPA_S1_2027.workspaceSlug) {
  const plan = MAPA_S1_2027;
  const months = mapaMonths.map((row) => row.month);
  const [lastYear, lastMonth] = months.at(-1)!.split("-").map(Number) as [number, number];
  // Início e fim em America/Sao_Paulo (UTC−3, sem horário de verão desde 2019).
  const periodStart = `${months[0]}-01T03:00:00.000Z`;
  const periodEnd = `${new Date(Date.UTC(lastYear, lastMonth, 1)).toISOString().slice(0, 10)}T03:00:00.000Z`;
  const metricColumns = growthPlanMetricKeys.map((key) => `"${key}"`).join(", ");

  const assumptions = mapaAssumptions.map((row) => `(gen_random_uuid(), ws, plan_id, ${quote(row.key)}, ${quote(row.valueKind)}::"GrowthPlanAssumptionKind", ${quote(row.value)}, ${nullable(row.note)}, now(), now())`).join(",\n      ");
  const monthRows = mapaMonths.map((row) => `(gen_random_uuid(), ws, plan_id, ${quote(row.month)}, ARRAY[${(mapaHolidays[row.month] ?? []).map(quote).join(", ")}]::TEXT[], ${growthPlanMetricKeys.map((key) => String(row[key])).join(", ")}, now(), now())`).join(",\n      ");
  const headcount = mapaHeadcount.map((row) => `(gen_random_uuid(), ws, plan_id, ${quote(row.month)}, ${quote(row.role)}::"GrowthPlanRole", ${quote(row.level)}::"GrowthPlanLevel", ${row.count}, ${row.monthlySalaryCents}, ${row.monthlyBonusCents}, DATE ${quote(row.startsOn)}, ${nullable(row.note)}, now())`).join(",\n      ");
  const salaries = mapaSalaryTable.map((row) => `(gen_random_uuid(), ws, plan_id, ${quote(row.role)}::"GrowthPlanRole", ${quote(row.level)}::"GrowthPlanLevel", ${row.monthlySalaryCents}, ${row.monthlyBonusCents}, ${nullable(row.note)}, now())`).join(",\n      ");
  const mapping = Object.entries(suggestedCostMapping).map(([key, line]) => `(${quote(key)}, ${quote(line)})`).join(", ");

  return `-- Seed idempotente: plano ${plan.name} v${plan.version} publicado (idempotencyKey ${plan.idempotencyKey}).
-- Gerado por buildGrowthPlanSeedSql() em src/modules/growth-plan/application/growth-plan-seed.ts; não edite à mão.
DO $seed$
DECLARE
  ws UUID;
  actor UUID;
  plan_id UUID;
BEGIN
  SELECT id INTO ws FROM "workspaces" WHERE "slug" = ${quote(workspaceSlug)} AND "deletedAt" IS NULL;
  IF ws IS NULL THEN RETURN; END IF;
  SELECT id INTO actor FROM "actors" WHERE "workspaceId" = ws AND "type" = 'SYSTEM' ORDER BY "createdAt" ASC LIMIT 1;
  IF actor IS NULL THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(ws::text || ':growth-plan:${plan.key}'));

  -- Sugestão de mapeamento de custos (confirmação fica para o usuário na tela).
  INSERT INTO "growth_plan_cost_mappings" ("id", "workspaceId", "categoryId", "line", "confirmedAt", "revision", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), ws, category.id, suggestion.line::"GrowthPlanCostLine", NULL, 1, actor, actor, now(), now()
  FROM "financial_categories" category
  JOIN (VALUES ${mapping}) AS suggestion(key, line) ON suggestion.key = category."key"
  WHERE category."workspaceId" = ws
  ON CONFLICT ("workspaceId", "categoryId") DO NOTHING;

  IF EXISTS (SELECT 1 FROM "growth_plans" WHERE "workspaceId" = ws AND ("idempotencyKey" = ${quote(plan.idempotencyKey)} OR ("key" = ${quote(plan.key)} AND "version" = ${plan.version}))) THEN RETURN; END IF;

  plan_id := gen_random_uuid();
  INSERT INTO "growth_plans" ("id", "workspaceId", "key", "version", "name", "description", "periodStart", "periodEnd", "timeZone", "status", "revision", "idempotencyKey", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  VALUES (plan_id, ws, ${quote(plan.key)}, ${plan.version}, ${quote(plan.name)}, ${quote(plan.description)}, TIMESTAMPTZ ${quote(periodStart)}, TIMESTAMPTZ ${quote(periodEnd)}, 'America/Sao_Paulo', 'DRAFT', 1, ${quote(plan.idempotencyKey)}, actor, actor, now(), now());

  INSERT INTO "growth_plan_assumptions" ("id", "workspaceId", "planId", "key", "valueKind", "value", "note", "createdAt", "updatedAt") VALUES
      ${assumptions};

  INSERT INTO "growth_plan_months" ("id", "workspaceId", "planId", "month", "holidays", ${metricColumns}, "createdAt", "updatedAt") VALUES
      ${monthRows};

  INSERT INTO "growth_plan_headcount" ("id", "workspaceId", "planId", "month", "role", "level", "count", "monthlySalaryCents", "monthlyBonusCents", "startsOn", "note", "createdAt") VALUES
      ${headcount};

  INSERT INTO "growth_plan_salary_table" ("id", "workspaceId", "planId", "role", "level", "monthlySalaryCents", "monthlyBonusCents", "note", "createdAt") VALUES
      ${salaries};

  INSERT INTO "growth_plan_events" ("id", "workspaceId", "planId", "sequence", "type", "reason", "snapshot", "actorId", "idempotencyKey", "occurredAt") VALUES
    (gen_random_uuid(), ws, plan_id, 1, 'DRAFT_CREATED', 'Plano criado pelo seed a partir do MAPA aprovado.', jsonb_build_object('key', ${quote(plan.key)}, 'version', ${plan.version}, 'months', jsonb_build_array(${months.map(quote).join(", ")})), actor, ${quote(`${plan.idempotencyKey}:event`)}, now()),
    (gen_random_uuid(), ws, plan_id, 2, 'PUBLISHED', 'MAPA S1 2027 aprovado pelo CEO.', jsonb_build_object('version', ${plan.version}, 'months', ${months.length}), actor, ${quote(`${plan.idempotencyKey}:published`)}, now());

  UPDATE "growth_plans" SET "status" = 'PUBLISHED', "publishedAt" = now(), "revision" = 2, "updatedAt" = now() WHERE "id" = plan_id;

  INSERT INTO "audit_logs" ("id", "workspaceId", "actorId", "action", "entityType", "entityId", "origin", "reason", "occurredAt", "changes", "metadata")
  VALUES (gen_random_uuid(), ws, actor, 'growthplan.plan.publish', 'GrowthPlan', plan_id, 'SEED', 'Seed do plano MAPA S1 2027 v1.', now(), jsonb_build_object('planId', plan_id, 'status', 'PUBLISHED', 'seed', true), jsonb_build_object('idempotencyKey', ${quote(plan.idempotencyKey)}));
END
$seed$;
`;
}
