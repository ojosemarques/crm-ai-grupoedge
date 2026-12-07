import "dotenv/config";
import { buildRoadmapSeedSql } from "@/modules/roadmap/application/roadmap-seed";
import { ROADMAP_2027 } from "@/modules/roadmap/domain/roadmap-2027";
import { getDatabaseClient } from "@/shared/core/database/client";

/**
 * Seed idempotente do roadmap "roadmap-2027" v1 em rascunho (idempotencyKey roadmap-2027:v1).
 * Uso: pnpm roadmap:seed [--workspace=politizai] [--print]
 *  --print  só imprime o SQL (o mesmo da migration 20261207120100_roadmap_2027_seed).
 */
const workspace = process.argv.find((value) => value.startsWith("--workspace="))?.slice(12) ?? ROADMAP_2027.workspaceSlug;
const sql = buildRoadmapSeedSql(workspace);
if (process.argv.includes("--print")) {
  process.stdout.write(sql);
} else {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL é obrigatória para o seed do roadmap.");
  const database = getDatabaseClient();
  try {
    await database.$executeRawUnsafe(sql);
    const found = await database.workspace.findUnique({ where: { slug: workspace }, select: { id: true } });
    const roadmap = found ? await database.roadmap.findFirst({ where: { workspaceId: found.id, idempotencyKey: ROADMAP_2027.idempotencyKey }, select: { id: true, key: true, version: true, status: true, _count: { select: { objectives: true, kpis: true, initiatives: true, milestones: true, decisions: true, risks: true, triggers: true } } } }) : null;
    process.stdout.write(`${JSON.stringify({ workspace, roadmap })}\n`);
  } finally { await database.$disconnect(); }
}
