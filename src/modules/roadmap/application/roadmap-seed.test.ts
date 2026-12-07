import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { roadmapDocumentSchema } from "../domain/roadmap-contracts";
import { ROADMAP_2027, roadmap2027Document } from "../domain/roadmap-2027";
import { buildRoadmapSeedSql, ROADMAP_SEED_JSON_TAG } from "./roadmap-seed";

describe("seed roadmap-2027:v1", () => {
  const doc = roadmap2027Document();

  it("traz o Anexo A completo", () => {
    expect([doc.objectives.length, doc.kpis.length, doc.initiatives.length, doc.milestones.length, doc.decisions.length, doc.risks.length, doc.triggers.length]).toEqual([6, 16, 51, 6, 8, 7, 6]);
    expect(doc.kpis.filter((item) => item.featured).map((item) => item.code)).toEqual(["K01", "K03", "K05", "K06", "K09", "K12"]);
    expect(roadmapDocumentSchema.safeParse(doc).success).toBe(true);
  });

  it("nasce em rascunho, sem dado de lead e sem os delimitadores do SQL", () => {
    expect(doc.status ?? "DRAFT").toBe("DRAFT");
    const json = JSON.stringify(doc);
    expect(json).not.toContain(ROADMAP_SEED_JSON_TAG);
    expect(json).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(json).not.toMatch(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/);
  });

  it("a migration de dados é exatamente o SQL do gerador (rode o gerador de novo se o documento mudar)", () => {
    const migration = readFileSync(join(process.cwd(), "prisma/migrations/20261207120100_roadmap_2027_seed/migration.sql"), "utf8");
    expect(migration).toBe(buildRoadmapSeedSql());
    expect(migration).toContain(`'${ROADMAP_2027.idempotencyKey}'`);
  });
});
