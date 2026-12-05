-- Forecasting só vale a partir do 1º mês do plano. Remove os snapshots congelados antes disso,
-- que comparavam o plano com dados anteriores ao início (taxas, time e parcelas pré-plano).
-- Os snapshots são append-only: o gatilho é desligado só dentro desta migration e religado em seguida.

ALTER TABLE "growth_forecast_snapshots" DISABLE TRIGGER "growth_forecast_snapshots_append_only";

DELETE FROM "growth_forecast_snapshots" AS snapshot
USING (
  SELECT "workspaceId", "planId", MIN("month") AS "firstMonth"
  FROM "growth_plan_months"
  GROUP BY "workspaceId", "planId"
) AS plan
WHERE plan."workspaceId" = snapshot."workspaceId"
  AND plan."planId" = snapshot."planId"
  AND substring(snapshot."asOfDate" FROM 1 FOR 7) < plan."firstMonth";

ALTER TABLE "growth_forecast_snapshots" ENABLE TRIGGER "growth_forecast_snapshots_append_only";
