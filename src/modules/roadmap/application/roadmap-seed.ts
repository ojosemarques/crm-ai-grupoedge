import { ROADMAP_2027, roadmap2027Document } from "../domain/roadmap-2027";

/**
 * Seed idempotente do roadmap `roadmap-2027` v1 (rascunho). Gera um único bloco `DO $$ … $$` que chama a
 * função `roadmap_import_document` criada pela migration 20261207120000_roadmap_estrategia. O mesmo SQL é a
 * migration de dados 20261207120100_roadmap_2027_seed e roda com `pnpm roadmap:seed`. Rodar de novo não
 * duplica nada: a função devolve a versão existente pela idempotencyKey.
 */
const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
export const ROADMAP_SEED_JSON_TAG = "$roadmap_json$";

export function buildRoadmapSeedSql(workspaceSlug: string = ROADMAP_2027.workspaceSlug) {
  const json = JSON.stringify(roadmap2027Document(), null, 1);
  if (json.includes(ROADMAP_SEED_JSON_TAG) || json.includes("$seed$")) throw new Error("O documento do seed não pode conter os delimitadores do SQL.");
  return `-- Seed idempotente: roadmap ${ROADMAP_2027.key} v${ROADMAP_2027.version} em rascunho (idempotencyKey ${ROADMAP_2027.idempotencyKey}).
-- Gerado por buildRoadmapSeedSql() em src/modules/roadmap/application/roadmap-seed.ts; não edite à mão.
DO $seed$
DECLARE
  ws UUID;
  actor UUID;
BEGIN
  SELECT id INTO ws FROM "workspaces" WHERE "slug" = ${quote(workspaceSlug)} AND "deletedAt" IS NULL;
  IF ws IS NULL THEN RETURN; END IF;
  SELECT id INTO actor FROM "actors" WHERE "workspaceId" = ws AND "type" = 'SYSTEM' ORDER BY "createdAt" ASC LIMIT 1;
  IF actor IS NULL THEN RETURN; END IF;
  PERFORM roadmap_import_document(ws, actor, ${ROADMAP_SEED_JSON_TAG}${json}${ROADMAP_SEED_JSON_TAG}::jsonb, ${ROADMAP_2027.version}, ${quote(ROADMAP_2027.idempotencyKey)});
END
$seed$;
`;
}
