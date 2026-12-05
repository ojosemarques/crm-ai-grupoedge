-- Seed idempotente: plano MAPA S1 2027 v1 publicado (idempotencyKey mapa-s1-2027:v1).
-- Gerado por buildGrowthPlanSeedSql() em src/modules/growth-plan/application/growth-plan-seed.ts; não edite à mão.
DO $seed$
DECLARE
  ws UUID;
  actor UUID;
  plan_id UUID;
BEGIN
  SELECT id INTO ws FROM "workspaces" WHERE "slug" = 'politizai' AND "deletedAt" IS NULL;
  IF ws IS NULL THEN RETURN; END IF;
  SELECT id INTO actor FROM "actors" WHERE "workspaceId" = ws AND "type" = 'SYSTEM' ORDER BY "createdAt" ASC LIMIT 1;
  IF actor IS NULL THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(ws::text || ':growth-plan:mapa-s1-2027'));

  -- Sugestão de mapeamento de custos (confirmação fica para o usuário na tela).
  INSERT INTO "growth_plan_cost_mappings" ("id", "workspaceId", "categoryId", "line", "confirmedAt", "revision", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), ws, category.id, suggestion.line::"GrowthPlanCostLine", NULL, 1, actor, actor, now(), now()
  FROM "financial_categories" category
  JOIN (VALUES ('midias_pagas', 'adSpend'), ('estorno_despesa_midia', 'adSpend'), ('aluguel', 'office'), ('condominio', 'office'), ('energia', 'office'), ('internet', 'office'), ('ferramentas', 'infra'), ('iof_ferramentas', 'infra'), ('tributos', 'tax')) AS suggestion(key, line) ON suggestion.key = category."key"
  WHERE category."workspaceId" = ws
  ON CONFLICT ("workspaceId", "categoryId") DO NOTHING;

  IF EXISTS (SELECT 1 FROM "growth_plans" WHERE "workspaceId" = ws AND ("idempotencyKey" = 'mapa-s1-2027:v1' OR ("key" = 'mapa-s1-2027' AND "version" = 1))) THEN RETURN; END IF;

  plan_id := gen_random_uuid();
  INSERT INTO "growth_plans" ("id", "workspaceId", "key", "version", "name", "description", "periodStart", "periodEnd", "timeZone", "status", "revision", "idempotencyKey", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt")
  VALUES (plan_id, ws, 'mapa-s1-2027', 1, 'MAPA S1 2027', 'Metas e forecasting do 1º semestre de 2027 (jan a jun), aprovadas pelo CEO.', TIMESTAMPTZ '2027-01-01T03:00:00.000Z', TIMESTAMPTZ '2027-07-01T03:00:00.000Z', 'America/Sao_Paulo', 'DRAFT', 1, 'mapa-s1-2027:v1', actor, actor, now(), now());

  INSERT INTO "growth_plan_assumptions" ("id", "workspaceId", "planId", "key", "valueKind", "value", "note", "createdAt", "updatedAt") VALUES
      (gen_random_uuid(), ws, plan_id, 'costPerLeadCents', 'CENTS'::"GrowthPlanAssumptionKind", '3077', 'R$ 30,77', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'leadToScheduledBps', 'BPS'::"GrowthPlanAssumptionKind", '4000', '40%', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'scheduledToHeldBps', 'BPS'::"GrowthPlanAssumptionKind", '5000', '50%', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'heldToContractBps', 'BPS'::"GrowthPlanAssumptionKind", '1230', '12,3%', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'cacCents', 'CENTS'::"GrowthPlanAssumptionKind", '125081', 'R$ 1.250,81 (mostrar R$ 1.251)', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'averageAcvCents', 'CENTS'::"GrowthPlanAssumptionKind", '1477440', 'R$ 14.774,40 por ano', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'upfrontShareBps', 'BPS'::"GrowthPlanAssumptionKind", '3000', '30% do vendido entra no mês', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'installmentsAfterUpfront', 'INTEGER'::"GrowthPlanAssumptionKind", '11', NULL, now(), now()),
      (gen_random_uuid(), ws, plan_id, 'annualChurnBps', 'BPS'::"GrowthPlanAssumptionKind", '800', '8% ao ano', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'commissionAvgBps', 'BPS'::"GrowthPlanAssumptionKind", '650', '6,5%', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'commissionScheduleBps', 'DECIMAL_STRING'::"GrowthPlanAssumptionKind", '3500,3000,3500', 'folhas S+1, S+2, S+3', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'taxOnCashInBps', 'BPS'::"GrowthPlanAssumptionKind", '600', '6%', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'aiCostPerCustomerCents', 'CENTS'::"GrowthPlanAssumptionKind", '3700', 'R$ 37 por cliente ativo por mês', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'officeMonthlyCents', 'CENTS'::"GrowthPlanAssumptionKind", '435974', 'R$ 4.359,74', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'infraMonthlyCents', 'CENTS'::"GrowthPlanAssumptionKind", '195000', 'R$ 1.950', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'proLaboreCents', 'CENTS'::"GrowthPlanAssumptionKind", '1500000', 'R$ 15.000 por mês', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'proLaboreProfitThresholdCents', 'CENTS'::"GrowthPlanAssumptionKind", '3000000', 'paga quando o lucro do mês for de R$ 30.000 ou mais', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'meetingsPerCloserPerDay', 'DECIMAL_STRING'::"GrowthPlanAssumptionKind", '4.5', 'mínimo 4, máximo 7', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'newCloserFirstMonthContracts', 'INTEGER'::"GrowthPlanAssumptionKind", '5', NULL, now(), now()),
      (gen_random_uuid(), ws, plan_id, 'closerMinMaxContracts', 'DECIMAL_STRING'::"GrowthPlanAssumptionKind", '5-13', NULL, now(), now()),
      (gen_random_uuid(), ws, plan_id, 'closersPerSdr', 'INTEGER'::"GrowthPlanAssumptionKind", '2', NULL, now(), now()),
      (gen_random_uuid(), ws, plan_id, 'customersPerCsAfterFirst40', 'INTEGER'::"GrowthPlanAssumptionKind", '60', 'os primeiros 40 clientes ficam com o sócio', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'payrollPaidNextMonth', 'INTEGER'::"GrowthPlanAssumptionKind", '1', 'a folha do mês é paga no mês seguinte', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'openingCashCents', 'CENTS'::"GrowthPlanAssumptionKind", '18388780', 'R$ 183.887,80', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'openingActiveCustomers', 'INTEGER'::"GrowthPlanAssumptionKind", '21', 'clientes ativos em dez/2026', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'openingMrrBaseCents', 'CENTS'::"GrowthPlanAssumptionKind", '1126973', 'R$ 11.269,73 da base atual', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'priorMonthSoldAcvCents', 'CENTS'::"GrowthPlanAssumptionKind", '15000000', 'vendas de dez/2026: R$ 150.000', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'priorMonthUpfrontCents', 'CENTS'::"GrowthPlanAssumptionKind", '4000000', 'entrada das vendas de dez/2026: R$ 40.000', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'priorMonthPayrollCents', 'CENTS'::"GrowthPlanAssumptionKind", '960000', 'folha de dez/2026 paga em jan/2027', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'commissionsAlreadyDueCents', 'DECIMAL_STRING'::"GrowthPlanAssumptionKind", '245605,158980,158978', 'jan R$ 2.456,05; fev R$ 1.589,80; mar R$ 1.589,78', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'receivablesBaseCents', 'DECIMAL_STRING'::"GrowthPlanAssumptionKind", '1011808,1027800,1042800,1158900,1173900,1189900', 'parcelas dos clientes atuais consultadas no CRM em 04/12/2026', now(), now()),
      (gen_random_uuid(), ws, plan_id, 'partnerOwnedCustomers', 'INTEGER'::"GrowthPlanAssumptionKind", '40', 'os primeiros 40 clientes ficam com o sócio', now(), now());

  INSERT INTO "growth_plan_months" ("id", "workspaceId", "planId", "month", "holidays", "businessDays", "closers", "sdrs", "customerSuccess", "leads", "meetingsScheduled", "meetingsHeld", "newContracts", "activeCustomers", "soldAcvCents", "upfrontCents", "installmentsCents", "cashInCents", "adSpendCents", "payrollCents", "commissionsCents", "officeCents", "infraCents", "aiCents", "taxCents", "totalCostCents", "profitCents", "proLaboreCents", "cashEndCents", "mrrCents", "createdAt", "updatedAt") VALUES
      (gen_random_uuid(), ws, plan_id, '2027-01', ARRAY['2027-01-01']::TEXT[], 20, 4, 2, 1, 1307, 523, 261, 32, 53, 47484922, 14245476, 2011808, 16257284, 4020113, 960000, 586855, 435974, 195000, 196080, 975437, 7369459, 8887825, 1500000, 25776605, 6334050, now(), now()),
      (gen_random_uuid(), ws, plan_id, '2027-02', ARRAY['2027-02-08', '2027-02-09']::TEXT[], 18, 4, 2, 1, 1620, 648, 324, 40, 92, 58878939, 17663682, 5028644, 22692326, 4984740, 2180000, 1531762, 435974, 195000, 342175, 1361540, 11031190, 11661135, 1500000, 35937741, 11213228, now(), now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', ARRAY['2027-03-26']::TEXT[], 22, 6, 3, 2, 2387, 955, 477, 59, 151, 86737548, 26021264, 8743762, 34765026, 7343273, 2180000, 2765680, 435974, 195000, 557025, 2085902, 15562853, 19202173, 1500000, 53639914, 18380171, now(), now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', ARRAY['2027-04-21']::TEXT[], 21, 6, 3, 3, 2835, 1134, 567, 70, 219, 103038143, 30911443, 14294904, 45206347, 8723295, 3300000, 4201700, 435974, 195000, 811210, 2712381, 20379560, 24826787, 1500000, 76966700, 26855871, now(), now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', ARRAY['2027-05-27']::TEXT[], 20, 8, 4, 5, 3107, 1243, 621, 76, 294, 112905965, 33871789, 20737439, 54609229, 9558713, 3550000, 5374996, 435974, 195000, 1088346, 3276554, 23479583, 31129646, 1500000, 106596346, 36095200, now(), now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', ARRAY[]::TEXT[], 22, 8, 4, 6, 3960, 1584, 792, 97, 390, 143926295, 43177889, 27760072, 70937960, 12184920, 4770000, 6551134, 435974, 195000, 1441249, 4256278, 29834555, 41103406, 1500000, 146199752, 47855580, now(), now());

  INSERT INTO "growth_plan_headcount" ("id", "workspaceId", "planId", "month", "role", "level", "count", "monthlySalaryCents", "monthlyBonusCents", "startsOn", "note", "createdAt") VALUES
      (gen_random_uuid(), ws, plan_id, '2027-01', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 370000, 120000, DATE '2026-01-01', 'Jhon (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-01', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 250000, 0, DATE '2026-01-02', 'Ede (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-01', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-01-04', '+2 vendedores júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-01', 'SDR'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2026-01-01', 'Carlos (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-01', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-01-04', '+1 pré-vendas júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-01', 'DEV'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 250000, 0, DATE '2027-01-04', 'Dev', now()),
      (gen_random_uuid(), ws, plan_id, '2027-01', 'CUSTOMER_SUCCESS'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 250000, 0, DATE '2027-01-04', 'Atendimento (1 a cada 60 clientes após os 40 do sócio)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-02', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 370000, 120000, DATE '2026-01-01', 'Jhon (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-02', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 250000, 0, DATE '2026-01-02', 'Ede (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-02', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-01-04', '+2 vendedores júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-02', 'SDR'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2026-01-01', 'Carlos (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-02', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-01-04', '+1 pré-vendas júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-02', 'DEV'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 250000, 0, DATE '2027-01-04', 'Dev', now()),
      (gen_random_uuid(), ws, plan_id, '2027-02', 'CUSTOMER_SUCCESS'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 250000, 0, DATE '2027-01-04', 'Atendimento (1 a cada 60 clientes após os 40 do sócio)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 370000, 120000, DATE '2026-01-01', 'Jhon (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 250000, 0, DATE '2026-01-02', 'Ede (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-01-04', '+2 vendedores júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', 'SDR'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2026-01-01', 'Carlos (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-01-04', '+1 pré-vendas júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', 'DEV'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 400000, 0, DATE '2027-01-04', 'Dev', now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-03-01', '+2 vendedores em mar', now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-03-01', '+1 pré-vendas em mar', now()),
      (gen_random_uuid(), ws, plan_id, '2027-03', 'CUSTOMER_SUCCESS'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-01-04', 'Atendimento (1 a cada 60 clientes após os 40 do sócio)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 370000, 120000, DATE '2026-01-01', 'Jhon (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 250000, 0, DATE '2026-01-02', 'Ede (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-01-04', '+2 vendedores júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', 'SDR'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2026-01-01', 'Carlos (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-01-04', '+1 pré-vendas júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', 'DEV'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 400000, 0, DATE '2027-01-04', 'Dev', now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-03-01', '+2 vendedores em mar', now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-03-01', '+1 pré-vendas em mar', now()),
      (gen_random_uuid(), ws, plan_id, '2027-04', 'CUSTOMER_SUCCESS'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 3, 250000, 0, DATE '2027-01-04', 'Atendimento (1 a cada 60 clientes após os 40 do sócio)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 370000, 120000, DATE '2026-01-01', 'Jhon (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 250000, 0, DATE '2026-01-02', 'Ede (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-01-04', '+2 vendedores júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'SDR'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2026-01-01', 'Carlos (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-01-04', '+1 pré-vendas júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'DEV'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 400000, 0, DATE '2027-01-04', 'Dev', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-03-01', '+2 vendedores em mar', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-03-01', '+1 pré-vendas em mar', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-05-03', '+2 vendedores em mai', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-05-03', '+1 pré-vendas em mai', now()),
      (gen_random_uuid(), ws, plan_id, '2027-05', 'CUSTOMER_SUCCESS'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 5, 250000, 0, DATE '2027-01-04', 'Atendimento (1 a cada 60 clientes após os 40 do sócio)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 370000, 120000, DATE '2026-01-01', 'Jhon (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'CLOSER'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 250000, 0, DATE '2026-01-02', 'Ede (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-01-04', '+2 vendedores júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'SDR'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2026-01-01', 'Carlos (time atual)', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-01-04', '+1 pré-vendas júnior em jan', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'DEV'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 1, 400000, 0, DATE '2027-01-04', 'Dev', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-03-01', '+2 vendedores em mar', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-03-01', '+1 pré-vendas em mar', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 2, 250000, 0, DATE '2027-05-03', '+2 vendedores em mai', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 1, 150000, 70000, DATE '2027-05-03', '+1 pré-vendas em mai', now()),
      (gen_random_uuid(), ws, plan_id, '2027-06', 'CUSTOMER_SUCCESS'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 6, 250000, 0, DATE '2027-01-04', 'Atendimento (1 a cada 60 clientes após os 40 do sócio)', now());

  INSERT INTO "growth_plan_salary_table" ("id", "workspaceId", "planId", "role", "level", "monthlySalaryCents", "monthlyBonusCents", "note", "createdAt") VALUES
      (gen_random_uuid(), ws, plan_id, 'CLOSER'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 250000, 0, 'Vendedor júnior', now()),
      (gen_random_uuid(), ws, plan_id, 'CLOSER'::"GrowthPlanRole", 'PLENO'::"GrowthPlanLevel", 350000, 0, 'Vendedor pleno', now()),
      (gen_random_uuid(), ws, plan_id, 'CLOSER'::"GrowthPlanRole", 'SENIOR'::"GrowthPlanLevel", 400000, 0, 'Vendedor sênior', now()),
      (gen_random_uuid(), ws, plan_id, 'SDR'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 150000, 70000, 'Pré-vendas júnior: R$ 1.500 + bônus (~R$ 700)', now()),
      (gen_random_uuid(), ws, plan_id, 'SDR'::"GrowthPlanRole", 'PLENO'::"GrowthPlanLevel", 220000, 0, 'Pré-vendas pleno', now()),
      (gen_random_uuid(), ws, plan_id, 'SDR'::"GrowthPlanRole", 'SENIOR'::"GrowthPlanLevel", 270000, 0, 'Pré-vendas sênior', now()),
      (gen_random_uuid(), ws, plan_id, 'CUSTOMER_SUCCESS'::"GrowthPlanRole", 'JUNIOR'::"GrowthPlanLevel", 250000, 0, 'Atendimento (padrão)', now()),
      (gen_random_uuid(), ws, plan_id, 'DEV'::"GrowthPlanRole", 'CURRENT'::"GrowthPlanLevel", 400000, 0, 'Dev: R$ 2.500 em jan e fev; R$ 4.000 a partir de mar', now());

  INSERT INTO "growth_plan_events" ("id", "workspaceId", "planId", "sequence", "type", "reason", "snapshot", "actorId", "idempotencyKey", "occurredAt") VALUES
    (gen_random_uuid(), ws, plan_id, 1, 'DRAFT_CREATED', 'Plano criado pelo seed a partir do MAPA aprovado.', jsonb_build_object('key', 'mapa-s1-2027', 'version', 1, 'months', jsonb_build_array('2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06')), actor, 'mapa-s1-2027:v1:event', now()),
    (gen_random_uuid(), ws, plan_id, 2, 'PUBLISHED', 'MAPA S1 2027 aprovado pelo CEO.', jsonb_build_object('version', 1, 'months', 6), actor, 'mapa-s1-2027:v1:published', now());

  UPDATE "growth_plans" SET "status" = 'PUBLISHED', "publishedAt" = now(), "revision" = 2, "updatedAt" = now() WHERE "id" = plan_id;

  INSERT INTO "audit_logs" ("id", "workspaceId", "actorId", "action", "entityType", "entityId", "origin", "reason", "occurredAt", "changes", "metadata")
  VALUES (gen_random_uuid(), ws, actor, 'growthplan.plan.publish', 'GrowthPlan', plan_id, 'SEED', 'Seed do plano MAPA S1 2027 v1.', now(), jsonb_build_object('planId', plan_id, 'status', 'PUBLISHED', 'seed', true), jsonb_build_object('idempotencyKey', 'mapa-s1-2027:v1'));
END
$seed$;
