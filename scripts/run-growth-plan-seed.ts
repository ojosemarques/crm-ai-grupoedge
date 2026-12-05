import "dotenv/config";
import { buildGrowthPlanSeedSql } from "@/modules/growth-plan/application/growth-plan-seed";
import { MAPA_S1_2027 } from "@/modules/growth-plan/domain/mapa-s1-2027";
import { getDatabaseClient } from "@/shared/core/database/client";

/**
 * Seed idempotente do plano "MAPA S1 2027" v1 publicado (idempotencyKey mapa-s1-2027:v1).
 * Uso: pnpm growth-plan:seed [--workspace=politizai] [--print]
 *  --print  só imprime o SQL (o mesmo da migration 20261205190100_growth_plan_mapa_s1_2027_seed).
 */
const workspace = process.argv.find((value) => value.startsWith("--workspace="))?.slice(12) ?? MAPA_S1_2027.workspaceSlug;
const sql = buildGrowthPlanSeedSql(workspace);
if (process.argv.includes("--print")) {
  process.stdout.write(sql);
} else {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL é obrigatória para o seed do plano de crescimento.");
  const database = getDatabaseClient();
  try {
    await database.$executeRawUnsafe(sql);
    const found = await database.workspace.findUnique({ where: { slug: workspace }, select: { id: true } });
    const plan = found ? await database.growthPlan.findFirst({ where: { workspaceId: found.id, idempotencyKey: MAPA_S1_2027.idempotencyKey }, select: { id: true, key: true, version: true, status: true, _count: { select: { months: true, assumptions: true, headcount: true, salaries: true } } } }) : null;
    process.stdout.write(`${JSON.stringify({ workspace, plan })}\n`);
  } finally { await database.$disconnect(); }
}
