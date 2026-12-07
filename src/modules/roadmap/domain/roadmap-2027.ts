import fixture from "./fixtures/roadmap-2027.json";
import { normalizeRoadmapDocument, roadmapDocumentSchema, type RoadmapDocument } from "./roadmap-contracts";

/**
 * Seed `roadmap-2027:v1`: Roadmap Politizai 2027 v3 (rascunho do COO de 07/12/2026), exatamente como no
 * Anexo A (fixtures/roadmap-2027.json). Ajustes feitos aqui, todos editáveis na tela:
 * - K03 (CAC) usa a razão mídia ÷ contratos: o MAPA não tem uma linha "CAC" (growth-plan-lines.ts), e a tela
 *   de Metas calcula o CAC realizado do mesmo jeito.
 * - K05 soma os contratos desde o início do MAPA; os demais KPIs do MAPA leem o mês corrente.
 * - Critérios de marco ligados ao KPI correspondente (avaliados sozinhos) e data das linhas de base.
 * - Vínculos iniciativa → KPI, dependências do WhatsApp oficial e decisões → iniciativas (D-02 trava T41–T48).
 * Nenhum dado de lead entra aqui; o roadmap nasce em rascunho (DRAFT) e só vira oficial com o "ok" do José.
 */
export const ROADMAP_2027 = Object.freeze({ key: "roadmap-2027", version: 1, idempotencyKey: "roadmap-2027:v1", workspaceSlug: "politizai", growthPlanKey: "mapa-s1-2027" });

const kpiOverrides: Readonly<Record<string, Partial<RoadmapDocument["kpis"][number]>>> = {
  K01: { baselineDate: "2026-12-07" },
  K02: { baselineDate: "2026-12-07" },
  K03: { source: "GROWTH_PLAN_RATIO", sourceRef: "adSpendCents/newContracts", baselineDate: "2026-12-07" },
  K05: { sourceRef: "newContracts", sourcePeriod: "PLAN_TO_DATE" },
  K06: { sourceRef: "mrrCents" },
  K07: { baselineDate: "2026-12-07" },
  K09: { baselineDate: "2026-12-05" },
  K10: { baselineDate: "2026-12-05" },
  K16: { baselineDate: "2026-12-07" },
};

/** Critério (índice na lista do Anexo A) → KPI que o avalia sozinho. */
const criterionKpis: Readonly<Record<string, Readonly<Record<number, string>>>> = {
  M1: { 0: "K04" },
  M2: { 1: "K01", 2: "K09" },
  M3: { 0: "K05", 1: "K06", 2: "K12", 3: "K10" },
  M4: { 0: "K16" },
  M5: { 1: "K15" },
};

/** Que meta cada iniciativa move (o "porquê" numérico). */
const initiativeKpis: Readonly<Record<string, readonly string[]>> = {
  T01: ["K05", "K07"], T02: ["K02"], T03: ["K02"], T04: ["K05"], T05: ["K05"], T06: ["K12"], T07: ["K12"], T09: ["K12"],
  T10: ["K08"], T11: ["K08"], T12: ["K01"], T13: ["K02"], T15: ["K07"],
  T16: ["K09"], T17: ["K09"], T18: ["K10"], T19: ["K10"], T20: ["K10", "K11"], T21: ["K10"],
  T22: ["K12"], T28: ["K16"], T29: ["K13", "K12"], T30: ["K12"], T36: ["K14"], T37: ["K14"], T38: ["K14"], T39: ["K14"], T40: ["K15"],
  T41: ["K04"], T42: ["K04"], T43: ["K04"], T44: ["K04"], T45: ["K01"], T46: ["K01"], T47: ["K01"], T48: ["K01"], T50: ["K01", "K04"], T51: ["K05", "K03"],
};

const dependencies: Readonly<Record<string, readonly string[]>> = { T42: ["T41"], T43: ["T41"], T44: ["T41"], T49: ["T41"] };

const decisionInitiatives: Readonly<Record<string, readonly string[]>> = {
  "D-02": ["T41", "T42", "T43", "T44", "T45", "T46", "T47", "T48", "T50"],
  "D-03": ["T46"], "D-04": ["T29"], "D-05": ["T23"], "D-06": ["T17"], "D-07": ["T06", "T36", "T37", "T38", "T15"],
};
const decisionObjectives: Readonly<Record<string, readonly string[]>> = { "D-01": ["O1", "O2", "O3", "O4", "O5", "O6"], "D-02": ["O1"], "D-08": ["O1"] };

export const roadmap2027Fixture = roadmapDocumentSchema.parse(fixture);

export function roadmap2027Document() {
  const doc = roadmap2027Fixture;
  return normalizeRoadmapDocument({
    ...doc,
    growthPlanKey: ROADMAP_2027.growthPlanKey,
    kpis: doc.kpis.map((kpi) => ({ ...kpi, ...kpiOverrides[kpi.code] })),
    initiatives: doc.initiatives.map((item) => ({ ...item, kpis: [...(initiativeKpis[item.code] ?? [])], dependsOn: [...(dependencies[item.code] ?? [])] })),
    milestones: doc.milestones.map((milestone) => ({
      ...milestone,
      criteria: milestone.criteria.map((criterion, index) => typeof criterion === "string" ? { text: criterion, kpi: criterionKpis[milestone.code]?.[index] ?? null } : criterion),
    })),
    decisions: doc.decisions.map((decision) => ({ ...decision, initiatives: [...(decisionInitiatives[decision.code] ?? [])], objectives: [...(decisionObjectives[decision.code] ?? [])] })),
    triggers: doc.triggers.map((trigger) => ({ ...trigger, state: trigger.state ?? "SEM_BASE", stateNote: trigger.stateNote ?? "Ainda não avaliado." })),
  });
}
