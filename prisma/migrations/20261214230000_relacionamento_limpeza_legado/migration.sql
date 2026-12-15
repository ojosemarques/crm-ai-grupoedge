-- Relacionamento Clientes, etapa 11: remove o pós-venda antigo (Onboarding, Customer Success, Atendimento e
-- Farmer/Renovações). Substituído por /relacionamento (migração 20261214200000). customer_handoffs fica: é usado pelo
-- construtor de automações (pausa humana) e pelas automações de ganho/perda.
-- Trava: aborta se alguma tabela removida tiver qualquer linha (nada de dado é apagado).
DO $$
DECLARE
  t text;
  n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['handoff_transfer_versions','delivery_plans','delivery_checklist_items','onboarding_templates','onboarding_template_versions','onboarding_template_milestones','onboarding_cases','onboarding_milestones','onboarding_events','onboarding_backfill_runs','onboarding_backfill_items','customer_portfolio_assignments','success_plan_templates','success_plan_template_versions','success_plan_template_milestones','success_plans','success_plan_milestones','customer_health_rule_versions','customer_health_signal_definitions','customer_health_assessments','customer_health_evidence','customer_success_events','customer_success_backfill_runs','customer_success_backfill_items','customer_service_sla_policies','customer_service_sla_policy_versions','customer_requests','customer_request_events','customer_survey_definitions','customer_survey_versions','customer_survey_invitations','customer_survey_responses','customer_service_backfill_runs','customer_service_backfill_items','renewals','renewal_events','expansion_signals','farmer_revenue_decisions','churn_events','farmer_reason_code_versions','farmer_backfill_runs','farmer_backfill_items'] LOOP
    IF to_regclass(format('%I', t)) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM %I', t) INTO n;
      IF n > 0 THEN
        RAISE EXCEPTION 'Limpeza do pós-venda antigo abortada: % tem % linha(s).', t, n;
      END IF;
    END IF;
  END LOOP;
END
$$;

-- Chaves de tabelas que ficam apontando para tabelas removidas (criadas em SQL, fora do schema Prisma). As colunas
-- ficam: opportunities.farmerExpansionSignalId ainda é lida pelo OTE e customer_handoffs.templateVersionId pela automação.
ALTER TABLE "customer_handoffs" DROP CONSTRAINT IF EXISTS "customer_handoffs_template_version_fk";
ALTER TABLE "opportunities" DROP CONSTRAINT IF EXISTS "opportunity_farmer_signal_fk";

-- Um único DROP (sem CASCADE): as chaves entre essas tabelas caem juntas; se alguma tabela que fica ainda depender
-- delas, a migração falha em vez de apagar algo por tabela.
DROP TABLE
  "handoff_transfer_versions",
  "delivery_plans",
  "delivery_checklist_items",
  "onboarding_templates",
  "onboarding_template_versions",
  "onboarding_template_milestones",
  "onboarding_cases",
  "onboarding_milestones",
  "onboarding_events",
  "onboarding_backfill_runs",
  "onboarding_backfill_items",
  "customer_portfolio_assignments",
  "success_plan_templates",
  "success_plan_template_versions",
  "success_plan_template_milestones",
  "success_plans",
  "success_plan_milestones",
  "customer_health_rule_versions",
  "customer_health_signal_definitions",
  "customer_health_assessments",
  "customer_health_evidence",
  "customer_success_events",
  "customer_success_backfill_runs",
  "customer_success_backfill_items",
  "customer_service_sla_policies",
  "customer_service_sla_policy_versions",
  "customer_requests",
  "customer_request_events",
  "customer_survey_definitions",
  "customer_survey_versions",
  "customer_survey_invitations",
  "customer_survey_responses",
  "customer_service_backfill_runs",
  "customer_service_backfill_items",
  "renewals",
  "renewal_events",
  "expansion_signals",
  "farmer_revenue_decisions",
  "churn_events",
  "farmer_reason_code_versions",
  "farmer_backfill_runs",
  "farmer_backfill_items";

-- Permissões antigas e suas atribuições (substituídas por relationship.*).
DELETE FROM "role_permissions" WHERE "permissionId" IN (
  SELECT "id" FROM "permissions" WHERE "key" LIKE 'onboarding.%' OR "key" LIKE 'customer\_success.%' OR "key" LIKE 'customer\_service.%' OR "key" LIKE 'farmer.%'
);
DELETE FROM "permissions" WHERE "key" LIKE 'onboarding.%' OR "key" LIKE 'customer\_success.%' OR "key" LIKE 'customer\_service.%' OR "key" LIKE 'farmer.%';
