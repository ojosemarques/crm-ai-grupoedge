import { z } from "zod";

/**
 * Contratos do roadmap estratégico (Financeiro › Estratégia).
 * O roadmap é um documento vivo: continua editável depois de aprovado e toda escrita vira evento.
 * Valores em centavos e pontos-base; datas de calendário AAAA-MM-DD; nada de dado de lead.
 */

export const initiativeStatuses = [
  "RODANDO", "RODANDO_SEM_RESULTADO", "PRONTO_PARA_COMECAR", "PRECISA_CONSTRUIR", "DO_ZERO", "A_CONFIRMAR",
  "EM_ANDAMENTO", "CONCLUIDO", "BLOQUEADO", "PAUSADO", "DESCARTADO",
] as const;
export type InitiativeStatus = (typeof initiativeStatuses)[number];

/** Legenda que o José já usa: mantenha nomes, emojis e cores. */
export const initiativeStatusMeta: Readonly<Record<InitiativeStatus, Readonly<{ label: string; emoji: string; color: string; meaning: string }>>> = {
  RODANDO: { label: "Rodando", emoji: "🟢", color: "#16a34a", meaning: "Existe e funciona" },
  RODANDO_SEM_RESULTADO: { label: "Rodando sem resultado", emoji: "🔴", color: "#dc2626", meaning: "Existe, mas não dá resultado; corrigir ou cortar" },
  PRONTO_PARA_COMECAR: { label: "Dá pra começar já", emoji: "🟡", color: "#eab308", meaning: "A base existe; falta executar" },
  PRECISA_CONSTRUIR: { label: "Precisa construir", emoji: "🟠", color: "#f97316", meaning: "Ideia clara; falta montar" },
  DO_ZERO: { label: "Do zero", emoji: "⚪", color: "#cbd5e1", meaning: "Não existe nada" },
  A_CONFIRMAR: { label: "Confirmar", emoji: "❓", color: "#c4b5fd", meaning: "Status atual desconhecido" },
  EM_ANDAMENTO: { label: "Em andamento", emoji: "🔵", color: "#2563eb", meaning: "Sendo construído agora" },
  CONCLUIDO: { label: "Concluído", emoji: "✅", color: "#166534", meaning: "Entregue (entrega única)" },
  BLOQUEADO: { label: "Bloqueado", emoji: "⛔", color: "#991b1b", meaning: "Não anda sem decisão ou ação externa" },
  PAUSADO: { label: "Pausado", emoji: "⏸", color: "#94a3b8", meaning: "Parado de propósito" },
  DESCARTADO: { label: "Descartado", emoji: "✖", color: "#64748b", meaning: "Decidido não fazer (sai das contas de progresso)" },
};

export const horizonCodes = ["AGORA", "PROXIMO", "DEPOIS"] as const;
export type HorizonCode = (typeof horizonCodes)[number];
export const horizonLabels: Readonly<Record<HorizonCode, string>> = { AGORA: "Agora", PROXIMO: "Próximo", DEPOIS: "Depois" };

export const kpiUnits = ["COUNT", "CENTS", "BPS", "SECONDS", "BOOLEAN"] as const;
export type KpiUnit = (typeof kpiUnits)[number];
export const kpiDirections = ["UP", "DOWN"] as const;
export type KpiDirection = (typeof kpiDirections)[number];
export const kpiSources = ["GROWTH_PLAN_LINE", "GROWTH_PLAN_RATIO", "INTEGRATED_METRIC", "MANUAL"] as const;
export type KpiSource = (typeof kpiSources)[number];
export const kpiSourceLabels: Readonly<Record<KpiSource, string>> = {
  GROWTH_PLAN_LINE: "Realizado do CRM (linha do MAPA)",
  GROWTH_PLAN_RATIO: "Realizado do CRM (razão entre linhas do MAPA)",
  INTEGRATED_METRIC: "Indicador integrado do CRM",
  MANUAL: "Leitura manual",
};
/** Período do valor atual: mês corrente (até hoje) ou soma desde o início do MAPA até hoje. */
export const kpiSourcePeriods = ["CURRENT_MONTH", "PLAN_TO_DATE"] as const;
export type KpiSourcePeriod = (typeof kpiSourcePeriods)[number];

export const milestoneStatuses = ["PENDENTE", "ATINGIDO", "PARCIAL", "NAO_ATINGIDO"] as const;
export type MilestoneStatus = (typeof milestoneStatuses)[number];
export const milestoneStatusLabels: Readonly<Record<MilestoneStatus, string>> = { PENDENTE: "Pendente", ATINGIDO: "Atingido", PARCIAL: "Parcial", NAO_ATINGIDO: "Não atingido" };

export const decisionStatuses = ["ABERTA", "DECIDIDA", "CANCELADA"] as const;
export type DecisionStatus = (typeof decisionStatuses)[number];
export const decisionStatusLabels: Readonly<Record<DecisionStatus, string>> = { ABERTA: "Aberta", DECIDIDA: "Decidida", CANCELADA: "Cancelada" };

export const riskLevels = ["ALTA", "MEDIA", "BAIXA"] as const;
export type RiskLevel = (typeof riskLevels)[number];
export const riskLevelLabels: Readonly<Record<RiskLevel, string>> = { ALTA: "Alta", MEDIA: "Média", BAIXA: "Baixa" };
export const riskStatuses = ["ABERTO", "MITIGADO", "ACONTECEU", "ENCERRADO"] as const;
export type RiskStatus = (typeof riskStatuses)[number];
export const riskStatusLabels: Readonly<Record<RiskStatus, string>> = { ABERTO: "Aberto", MITIGADO: "Mitigado", ACONTECEU: "Aconteceu", ENCERRADO: "Encerrado" };

export const triggerStates = ["ACELERAR", "SEGURAR", "NEUTRO", "SEM_BASE"] as const;
export type TriggerState = (typeof triggerStates)[number];
export const triggerStateLabels: Readonly<Record<TriggerState, string>> = { ACELERAR: "Acelerar", SEGURAR: "Segurar", NEUTRO: "Neutro", SEM_BASE: "Sem base" };

export const confidenceLevels = ["ALTA", "MEDIA", "BAIXA"] as const;
export const roadmapStatuses = ["DRAFT", "APPROVED", "RETIRED"] as const;
export type RoadmapStatus = (typeof roadmapStatuses)[number];
export const roadmapStatusLabels: Readonly<Record<RoadmapStatus, string>> = { DRAFT: "Rascunho", APPROVED: "Aprovado", RETIRED: "Retirado" };

export const snapshotKinds = ["MANUAL", "AUTO_MENSAL", "APROVACAO"] as const;
export type SnapshotKind = (typeof snapshotKinds)[number];
export const snapshotKindLabels: Readonly<Record<SnapshotKind, string>> = { MANUAL: "Manual", AUTO_MENSAL: "Automático do mês", APROVACAO: "Aprovação" };

/** Áreas iniciais (a lista é editável na tabela roadmap_areas). */
export const defaultAreas: readonly Readonly<{ code: string; label: string; color: string }>[] = [
  { code: "AQUISICAO", label: "Aquisição", color: "#2563eb" },
  { code: "PUBLICO_ALVO", label: "Público-alvo", color: "#0d9488" },
  { code: "SETOR_PUBLICO", label: "Setor público", color: "#7c3aed" },
  { code: "ESTEIRA", label: "Esteira de produtos", color: "#0891b2" },
  { code: "CONTEUDO", label: "Conteúdo", color: "#ea580c" },
  { code: "MARKETEIROS", label: "Marketeiros", color: "#be123c" },
  { code: "CLIENTES", label: "Clientes", color: "#16a34a" },
  { code: "WHATSAPP_CONVERSAO", label: "WhatsApp e conversão", color: "#ca8a04" },
];

export const entityTypes = ["ROADMAP", "OBJECTIVE", "KPI", "INITIATIVE", "TASK", "MILESTONE", "CRITERION", "DECISION", "RISK", "TRIGGER", "AREA", "HORIZON"] as const;
export type RoadmapEntityType = (typeof entityTypes)[number];
export const entityTypeLabels: Readonly<Record<RoadmapEntityType, string>> = {
  ROADMAP: "Roadmap", OBJECTIVE: "Objetivo", KPI: "Meta (KPI)", INITIATIVE: "Iniciativa", TASK: "Tarefa", MILESTONE: "Marco", CRITERION: "Critério",
  DECISION: "Decisão", RISK: "Risco", TRIGGER: "Gatilho", AREA: "Área", HORIZON: "Horizonte",
};

// ---------------------------------------------------------------------------------------------------------
// Documento (formato do Anexo A, normalizado). É o formato do seed, do export e do import.
// ---------------------------------------------------------------------------------------------------------
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data no formato AAAA-MM-DD.");
const code = z.string().trim().min(1).max(20);
const optionalText = (max: number) => z.string().max(max).nullish();
const integer = z.number().int().safe();
const unit = z.number().min(0).max(1);

export const roadmapDocumentSchema = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9_-]{2,79}$/),
  version: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(160),
  status: z.enum(roadmapStatuses).optional(),
  period: z.object({ start: day, end: day, focus: optionalText(40) }),
  vision: optionalText(2000),
  sourceNote: optionalText(2000),
  growthPlanKey: optionalText(80),
  horizons: z.array(z.object({ code: z.enum(horizonCodes), label: z.string().min(1).max(40), start: day.nullish(), end: day.nullish(), meaning: optionalText(400) })).max(3).default([]),
  areas: z.array(z.object({ code: z.string().regex(/^[A-Z0-9_]{2,40}$/), label: z.string().min(1).max(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })).max(40).optional(),
  objectives: z.array(z.object({ code, emoji: optionalText(16), title: z.string().min(1).max(200), problem: optionalText(1000), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), owner: optionalText(120) })).max(40),
  kpis: z.array(z.object({
    code, objective: code, label: z.string().min(1).max(200), unit: z.enum(kpiUnits), direction: z.enum(kpiDirections), source: z.enum(kpiSources),
    sourceRef: optionalText(200), sourcePeriod: z.enum(kpiSourcePeriods).nullish(), baseline: integer.nullish(), baselineSource: optionalText(400), baselineDate: day.nullish(),
    target: integer.nullish(), targetDate: day.nullish(), featured: z.boolean().nullish(), targets: z.array(z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), value: integer })).max(36).nullish(),
  })).max(200),
  initiatives: z.array(z.object({
    code, title: z.string().min(1).max(300), objective: code, area: z.string().regex(/^[A-Z0-9_]{2,40}$/), status: z.enum(initiativeStatuses), horizon: z.enum(horizonCodes),
    startDate: day.nullish(), endDate: day.nullish(), owner: optionalText(160), currentState: optionalText(2000), why: optionalText(2000), nextStep: optionalText(2000), whenLabel: optionalText(60),
    impact: unit.nullish(), effort: unit.nullish(), critical: z.boolean().nullish(), priority: z.number().int().min(1).max(5).nullish(), blocker: optionalText(2000), proposedBy: optionalText(200),
    confidence: z.enum(confidenceLevels).nullish(), progressBps: z.number().int().min(0).max(10_000).nullish(), kpis: z.array(code).max(30).nullish(), dependsOn: z.array(code).max(30).nullish(),
    tasks: z.array(z.object({ title: z.string().min(1).max(300), done: z.boolean().nullish(), owner: optionalText(160), dueDate: day.nullish() })).max(100).nullish(),
  })).max(500),
  milestones: z.array(z.object({
    code, title: z.string().min(1).max(300), date: day, ifMissed: optionalText(1000), status: z.enum(milestoneStatuses).nullish(), reviewNote: optionalText(2000), kpis: z.array(code).max(30).nullish(),
    criteria: z.array(z.union([z.string().min(1).max(400), z.object({ text: z.string().min(1).max(400), kpi: code.nullish(), met: z.boolean().nullish(), note: optionalText(1000) })])).max(40),
  })).max(100),
  decisions: z.array(z.object({ code, title: z.string().min(1).max(600), owner: optionalText(160), due: day.nullish(), status: z.enum(decisionStatuses).nullish(), outcome: optionalText(2000), initiatives: z.array(code).max(60).nullish(), objectives: z.array(code).max(40).nullish() })).max(200),
  risks: z.array(z.object({ code, title: z.string().min(1).max(600), objectives: z.array(code).max(40).nullish(), severity: z.enum(riskLevels), likelihood: z.enum(riskLevels).nullish(), mitigation: optionalText(2000), status: z.enum(riskStatuses).nullish() })).max(200),
  triggers: z.array(z.object({ code, front: z.string().min(1).max(200), accelerate: optionalText(1000), hold: optionalText(1000), kpis: z.array(code).max(30).nullish(), state: z.enum(triggerStates).nullish(), stateNote: optionalText(1000) })).max(100),
}).superRefine((doc, ctx) => {
  const objectives = new Set(doc.objectives.map((item) => item.code));
  const kpis = new Set(doc.kpis.map((item) => item.code));
  const initiatives = new Set(doc.initiatives.map((item) => item.code));
  const unique = (list: readonly string[], label: string) => { if (new Set(list).size !== list.length) ctx.addIssue({ code: "custom", message: `Códigos repetidos em ${label}.` }); };
  unique(doc.objectives.map((item) => item.code), "objetivos"); unique(doc.kpis.map((item) => item.code), "KPIs"); unique(doc.initiatives.map((item) => item.code), "iniciativas");
  unique(doc.milestones.map((item) => item.code), "marcos"); unique(doc.decisions.map((item) => item.code), "decisões"); unique(doc.risks.map((item) => item.code), "riscos"); unique(doc.triggers.map((item) => item.code), "gatilhos");
  for (const item of doc.kpis) if (!objectives.has(item.objective)) ctx.addIssue({ code: "custom", message: `KPI ${item.code}: objetivo ${item.objective} não existe.` });
  for (const item of doc.initiatives) {
    if (!objectives.has(item.objective)) ctx.addIssue({ code: "custom", message: `Iniciativa ${item.code}: objetivo ${item.objective} não existe.` });
    if (item.status === "BLOQUEADO" && !item.blocker?.trim()) ctx.addIssue({ code: "custom", message: `Iniciativa ${item.code}: bloqueada sem motivo.` });
    for (const ref of item.kpis ?? []) if (!kpis.has(ref)) ctx.addIssue({ code: "custom", message: `Iniciativa ${item.code}: KPI ${ref} não existe.` });
    for (const ref of item.dependsOn ?? []) if (!initiatives.has(ref)) ctx.addIssue({ code: "custom", message: `Iniciativa ${item.code}: dependência ${ref} não existe.` });
  }
});
export type RoadmapDocumentInput = z.input<typeof roadmapDocumentSchema>;
export type RoadmapDocument = z.output<typeof roadmapDocumentSchema>;

/**
 * Normaliza o documento para a função de importação do banco: critérios viram objetos, KPIs de marco sem
 * critério correspondente viram critério automático e as áreas usadas ganham rótulo e cor.
 */
export function normalizeRoadmapDocument(input: RoadmapDocument) {
  const areaCodes = new Set(input.initiatives.map((item) => item.area));
  const areas = [...(input.areas ?? defaultAreas)];
  for (const area of areaCodes) if (!areas.some((item) => item.code === area)) areas.push({ code: area, label: area.toLowerCase().replace(/_/g, " "), color: "#64748b" });
  const kpiLabels = new Map(input.kpis.map((item) => [item.code, item.label]));
  return {
    ...input,
    areas,
    milestones: input.milestones.map((milestone) => {
      const criteria = milestone.criteria.map((item) => typeof item === "string" ? { text: item, kpi: null, met: null, note: null } : { text: item.text, kpi: item.kpi ?? null, met: item.met ?? null, note: item.note ?? null });
      const covered = new Set(criteria.map((item) => item.kpi).filter(Boolean));
      for (const kpi of milestone.kpis ?? []) if (!covered.has(kpi)) criteria.push({ text: `${kpi}: ${kpiLabels.get(kpi) ?? "meta do KPI"} atinge a meta`, kpi, met: null, note: null });
      return { ...milestone, criteria };
    }),
  };
}
export type NormalizedRoadmapDocument = ReturnType<typeof normalizeRoadmapDocument>;

// ---------------------------------------------------------------------------------------------------------
// Comandos
// ---------------------------------------------------------------------------------------------------------
const text = (max: number) => z.string().trim().max(max).transform((value) => value.length ? value : null).nullable();
const required = (max: number) => z.string().trim().min(1).max(max);
const dateOrNull = day.nullable();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const uuid = z.uuid();
const url = z.url().max(1000).refine((value) => /^https?:\/\//i.test(value), "Use um link http(s).");

export const entityPatchSchemas = {
  ROADMAP: z.object({ title: required(160), vision: text(2000), focusLabel: text(40), sourceNote: text(2000), periodStart: day, periodEnd: day }).partial().strict(),
  OBJECTIVE: z.object({ code: required(20), title: required(200), problem: text(1000), emoji: text(16), color, ownerLabel: text(120), sortOrder: z.number().int() }).partial().strict(),
  KPI: z.object({
    code: required(20), objectiveId: uuid, label: required(200), unit: z.enum(kpiUnits), direction: z.enum(kpiDirections), source: z.enum(kpiSources), sourceRef: text(200), sourcePeriod: z.enum(kpiSourcePeriods),
    baselineValue: integer.nullable(), baselineSource: text(400), baselineDate: dateOrNull, targetValue: integer.nullable(), targetDate: dateOrNull, featured: z.boolean(), sortOrder: z.number().int(),
  }).partial().strict(),
  INITIATIVE: z.object({
    code: required(20), title: required(300), objectiveId: uuid, area: z.string().regex(/^[A-Z0-9_]{2,40}$/), status: z.enum(initiativeStatuses), horizon: z.enum(horizonCodes),
    startDate: dateOrNull, endDate: dateOrNull, whenLabel: text(60), ownerLabel: text(160), why: text(2000), currentState: text(2000), nextStep: text(2000),
    impact: unit.nullable(), effort: unit.nullable(), priority: z.number().int().min(1).max(5), critical: z.boolean(), progressBps: z.number().int().min(0).max(10_000),
    blocker: text(2000), proposedBy: text(200), confidence: z.enum(confidenceLevels).nullable(), sortOrder: z.number().int(),
  }).partial().strict(),
  TASK: z.object({ initiativeId: uuid, title: required(300), done: z.boolean(), ownerLabel: text(160), dueDate: dateOrNull, sortOrder: z.number().int() }).partial().strict(),
  MILESTONE: z.object({ code: required(20), title: required(300), date: day, ifMissed: text(1000), status: z.enum(milestoneStatuses), reviewNote: text(2000), sortOrder: z.number().int() }).partial().strict(),
  CRITERION: z.object({ milestoneId: uuid, text: required(400), kpiId: uuid.nullable(), met: z.boolean().nullable(), metNote: text(1000), sortOrder: z.number().int() }).partial().strict(),
  DECISION: z.object({ code: required(20), title: required(600), ownerLabel: text(160), dueDate: dateOrNull, status: z.enum(decisionStatuses), outcome: text(2000), sortOrder: z.number().int() }).partial().strict(),
  RISK: z.object({ code: required(20), title: required(600), severity: z.enum(riskLevels), likelihood: z.enum(riskLevels).nullable(), mitigation: text(2000), status: z.enum(riskStatuses), sortOrder: z.number().int() }).partial().strict(),
  TRIGGER: z.object({ code: required(20), front: required(200), accelerateRule: text(1000), holdRule: text(1000), state: z.enum(triggerStates), stateNote: text(1000), sortOrder: z.number().int() }).partial().strict(),
  AREA: z.object({ code: z.string().regex(/^[A-Z0-9_]{2,40}$/), label: required(60), color, sortOrder: z.number().int() }).partial().strict(),
  HORIZON: z.object({ label: required(40), startDate: dateOrNull, endDate: dateOrNull, meaning: text(400) }).partial().strict(),
} as const satisfies Record<RoadmapEntityType, z.ZodType>;

/** Campos obrigatórios para criar cada tipo de entidade (além dos que têm padrão). */
export const entityCreateRequired: Readonly<Partial<Record<RoadmapEntityType, readonly string[]>>> = {
  OBJECTIVE: ["title", "color"],
  KPI: ["objectiveId", "label", "unit", "direction", "source"],
  INITIATIVE: ["title", "objectiveId", "area", "status", "horizon"],
  TASK: ["initiativeId", "title"],
  MILESTONE: ["title", "date"],
  CRITERION: ["milestoneId", "text"],
  DECISION: ["title"],
  RISK: ["title", "severity"],
  TRIGGER: ["front"],
  AREA: ["code", "label", "color"],
};
export const creatableEntityTypes = ["OBJECTIVE", "KPI", "INITIATIVE", "TASK", "MILESTONE", "CRITERION", "DECISION", "RISK", "TRIGGER", "AREA"] as const;
export const archivableEntityTypes = creatableEntityTypes;
/** Prefixo do código gerado quando a entidade nasce sem código. */
export const codePrefixes: Readonly<Partial<Record<RoadmapEntityType, string>>> = { OBJECTIVE: "O", KPI: "K", INITIATIVE: "T", MILESTONE: "M", DECISION: "D-", RISK: "R", TRIGGER: "G" };

export const linkKinds = ["INITIATIVE_KPIS", "INITIATIVE_DEPENDENCIES", "DECISION_INITIATIVES", "DECISION_OBJECTIVES", "RISK_OBJECTIVES", "TRIGGER_KPIS"] as const;
export type LinkKind = (typeof linkKinds)[number];

const base = { idempotencyKey: z.string().trim().min(8).max(160), roadmapId: uuid, expectedRevision: z.number().int().positive() };

export const roadmapCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("UPDATE"), ...base, entityType: z.enum(entityTypes), id: uuid, patch: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ action: z.literal("CREATE"), ...base, entityType: z.enum(creatableEntityTypes), data: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ action: z.literal("ARCHIVE"), ...base, entityType: z.enum(archivableEntityTypes), id: uuid }).strict(),
  z.object({ action: z.literal("SET_LINKS"), ...base, kind: z.enum(linkKinds), id: uuid, targetIds: z.array(uuid).max(60) }).strict(),
  z.object({ action: z.literal("REORDER_TASKS"), ...base, initiativeId: uuid, taskIds: z.array(uuid).max(200) }).strict(),
  z.object({ action: z.literal("CHECKIN"), ...base, initiativeId: uuid, note: required(2000), statusTo: z.enum(initiativeStatuses).optional(), progressTo: z.number().int().min(0).max(10_000).optional(), blocker: text(2000).optional(), nextStep: text(2000).optional(), evidenceUrl: url.optional() }).strict(),
  z.object({ action: z.literal("ADD_READING"), ...base, kpiId: uuid, value: integer, measuredAt: day, periodLabel: text(60).optional(), source: text(200).optional(), note: text(1000).optional(), evidenceUrl: url.optional() }).strict(),
  z.object({ action: z.literal("REVIEW_MILESTONE"), ...base, milestoneId: uuid, status: z.enum(milestoneStatuses), reviewNote: required(2000), criteria: z.array(z.object({ id: uuid, met: z.boolean().nullable(), metNote: text(1000).optional() })).max(40).default([]) }).strict(),
  z.object({ action: z.literal("DECIDE"), ...base, decisionId: uuid, status: z.enum(["DECIDIDA", "CANCELADA"]), outcome: required(2000), effects: z.array(z.object({ initiativeId: uuid, status: z.enum(initiativeStatuses).optional(), horizon: z.enum(horizonCodes).optional(), blocker: text(2000).optional() })).max(30).default([]) }).strict(),
  z.object({ action: z.literal("SET_TRIGGER_STATE"), ...base, triggerId: uuid, state: z.enum(triggerStates), stateNote: required(1000) }).strict(),
  z.object({ action: z.literal("APPROVE"), ...base, note: text(1000).optional() }).strict(),
  z.object({ action: z.literal("SNAPSHOT"), idempotencyKey: base.idempotencyKey, roadmapId: uuid, label: required(120) }).strict(),
  z.object({ action: z.literal("IMPORT"), idempotencyKey: base.idempotencyKey, document: z.unknown() }).strict(),
]);
export type RoadmapCommand = z.output<typeof roadmapCommandSchema>;

export const roadmapQuerySchema = z.object({ key: z.string().regex(/^[a-z0-9][a-z0-9_-]{2,79}$/).optional(), version: z.coerce.number().int().positive().optional() }).strict();
