-- Etapa "Em negociação" (parte 2): cria a etapa entre Proposta e Cliente nos pipelines
-- Anúncios e Prospecção Ativa, reposiciona as etapas finais e registra as transições.

BEGIN;

-- O índice único (workspaceId, pipelineId, position) é verificado linha a linha:
-- primeiro desloca as etapas finais para posições temporárias livres.
UPDATE "pipeline_stages" stage
SET
  "position" = stage."position" + 1000,
  "updatedAt" = CURRENT_TIMESTAMP
FROM "pipelines" pipeline
WHERE pipeline."id" = stage."pipelineId"
  AND pipeline."workspaceId" = stage."workspaceId"
  AND pipeline."entityType" = 'LEAD'::"PipelineEntityType"
  AND pipeline."name" IN ('Prospecção Ativa', 'Anúncios')
  AND pipeline."deletedAt" IS NULL
  AND stage."deletedAt" IS NULL
  AND stage."stableKey" IN (
    'active-prospecting.client',
    'active-prospecting.closed-no-response',
    'active-prospecting.discarded'
  );

UPDATE "pipeline_stages" stage
SET
  "position" = CASE stage."stableKey"
    WHEN 'active-prospecting.client' THEN 9
    WHEN 'active-prospecting.closed-no-response' THEN 10
    WHEN 'active-prospecting.discarded' THEN 11
    ELSE stage."position"
  END,
  "updatedAt" = CURRENT_TIMESTAMP
FROM "pipelines" pipeline
WHERE pipeline."id" = stage."pipelineId"
  AND pipeline."workspaceId" = stage."workspaceId"
  AND pipeline."entityType" = 'LEAD'::"PipelineEntityType"
  AND pipeline."name" IN ('Prospecção Ativa', 'Anúncios')
  AND pipeline."deletedAt" IS NULL
  AND stage."stableKey" IN (
    'active-prospecting.client',
    'active-prospecting.closed-no-response',
    'active-prospecting.discarded'
  );

INSERT INTO "pipeline_stages" (
  "id", "workspaceId", "pipelineId", "stableKey", "name", "position", "type",
  "leadStageCode", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(), pipeline."workspaceId", pipeline."id", 'active-prospecting.negotiation',
  'Em negociação', 8, 'OPEN'::"StageType", 'NEGOTIATION'::"LeadPipelineStageCode",
  pipeline."updatedByActorId", pipeline."updatedByActorId", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "pipelines" pipeline
WHERE pipeline."entityType" = 'LEAD'::"PipelineEntityType"
  AND pipeline."name" IN ('Prospecção Ativa', 'Anúncios')
  AND pipeline."deletedAt" IS NULL
ON CONFLICT ("workspaceId", "pipelineId", "stableKey") DO UPDATE
SET
  "name" = EXCLUDED."name",
  "position" = EXCLUDED."position",
  "type" = EXCLUDED."type",
  "leadStageCode" = EXCLUDED."leadStageCode",
  "updatedByActorId" = EXCLUDED."updatedByActorId",
  "updatedAt" = CURRENT_TIMESTAMP,
  "deletedAt" = NULL;

WITH negotiation_transitions(from_key, to_key) AS (
  VALUES
    ('active-prospecting.meeting-completed', 'active-prospecting.negotiation'),
    ('active-prospecting.proposal', 'active-prospecting.negotiation'),
    ('active-prospecting.negotiation', 'active-prospecting.client'),
    ('active-prospecting.negotiation', 'active-prospecting.proposal'),
    ('active-prospecting.negotiation', 'active-prospecting.meeting-scheduled'),
    ('active-prospecting.negotiation', 'active-prospecting.closed-no-response'),
    ('active-prospecting.negotiation', 'active-prospecting.discarded')
)
INSERT INTO "pipeline_stage_transitions" (
  "id", "workspaceId", "pipelineId", "fromStageId", "toStageId",
  "active", "createdByActorId", "updatedByActorId", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(), pipeline."workspaceId", pipeline."id", source_stage."id", target_stage."id",
  TRUE, pipeline."updatedByActorId", pipeline."updatedByActorId", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "pipelines" pipeline
JOIN negotiation_transitions ON TRUE
JOIN "pipeline_stages" source_stage
  ON source_stage."workspaceId" = pipeline."workspaceId"
 AND source_stage."pipelineId" = pipeline."id"
 AND source_stage."stableKey" = negotiation_transitions.from_key
 AND source_stage."deletedAt" IS NULL
JOIN "pipeline_stages" target_stage
  ON target_stage."workspaceId" = pipeline."workspaceId"
 AND target_stage."pipelineId" = pipeline."id"
 AND target_stage."stableKey" = negotiation_transitions.to_key
 AND target_stage."deletedAt" IS NULL
WHERE pipeline."entityType" = 'LEAD'::"PipelineEntityType"
  AND pipeline."name" IN ('Prospecção Ativa', 'Anúncios')
  AND pipeline."deletedAt" IS NULL
ON CONFLICT ("workspaceId", "pipelineId", "fromStageId", "toStageId") DO UPDATE
SET
  "active" = TRUE,
  "updatedByActorId" = EXCLUDED."updatedByActorId",
  "updatedAt" = CURRENT_TIMESTAMP;

COMMIT;
