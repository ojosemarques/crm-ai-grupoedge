import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { runGrowthPlanEngine } from "../domain/growth-plan-engine";
import { parseAssumptions } from "../domain/growth-plan-contracts";
import { MAPA_S1_2027, mapaAssumptions, mapaHeadcount, mapaMonths, mapaSalaryTable } from "../domain/mapa-s1-2027";
import { buildGrowthPlanSeedSql } from "./growth-plan-seed";

describe("seed MAPA S1 2027", () => {
  it("a migration de dados é exatamente o SQL gerado pelo seed", () => {
    const migration = readFileSync(join(process.cwd(), "prisma/migrations/20261205190100_growth_plan_mapa_s1_2027_seed/migration.sql"), "utf8");
    expect(migration).toBe(buildGrowthPlanSeedSql());
  });

  it("é idempotente e publica só depois de gravar as metas", () => {
    const sql = buildGrowthPlanSeedSql();
    expect(sql).toContain(`"idempotencyKey" = '${MAPA_S1_2027.idempotencyKey}'`);
    expect(sql).toContain("ON CONFLICT (\"workspaceId\", \"categoryId\") DO NOTHING");
    expect(sql.indexOf("INSERT INTO \"growth_plan_months\"")).toBeLessThan(sql.indexOf("SET \"status\" = 'PUBLISHED'"));
    expect(sql).not.toMatch(/'[^']*@[^']*\.[a-z]+'/i);
  });

  it("as metas gravadas são as que o motor reproduz a partir das premissas", () => {
    const rows = runGrowthPlanEngine({ months: mapaMonths.map(({ month, businessDays }) => ({ month, businessDays })), assumptions: parseAssumptions(mapaAssumptions), headcount: mapaHeadcount, salaryTable: mapaSalaryTable });
    for (const [index, row] of rows.entries()) {
      expect(Math.abs(row.cashEndCents - mapaMonths[index]!.cashEndCents)).toBeLessThanOrEqual(100);
      expect(row.newContracts).toBe(mapaMonths[index]!.newContracts);
    }
  });
});
