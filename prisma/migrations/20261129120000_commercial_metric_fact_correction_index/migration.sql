-- Dashboards resolve reversals by correctionOfFactId; without this index every
-- lookup scanned the whole fact table. Already created CONCURRENTLY in production.
CREATE INDEX IF NOT EXISTS "commercial_metric_facts_workspaceId_correctionOfFactId_idx" ON "commercial_metric_facts"("workspaceId", "correctionOfFactId");
