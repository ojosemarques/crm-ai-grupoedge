import { z } from "zod";

import { anchors, demandCategories, demandChannels, endReasons, healthValues, itemKinds, itemStatuses, journeyPhases, priorities, recurrences, relationshipPhases } from "./relationship-rules";

const uuid = z.string().uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable().transform((value) => value ? value : null);
/** Data/hora local do workspace (AAAA-MM-DDTHH:mm) ou data (AAAA-MM-DD, vira 18h). */
const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/, "Data inválida.");

export const screenQuerySchema = z.object({
  visao: z.enum(["quadro", "kanban", "calendario", "semana", "painel", "relatorios", "configuracoes"]).optional(),
  cliente: uuid.optional(),
  dono: z.union([uuid, z.literal("todos"), z.literal("meus")]).optional(),
  filtro: z.enum(["atrasados", "risco", "esperando", "demandas"]).optional(),
  busca: z.string().trim().max(120).optional(),
  mes: z.string().regex(/^\d{4}-\d{2}$/).optional(),
}).partial();

const base = { idempotencyKey: z.string().trim().min(8).max(200).optional() };

export const commandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("CREATE_RELATIONSHIP"), accountId: uuid, ownerMemberId: uuid.optional().nullable(), saleAt: localDateTime.optional(), phase: z.enum(journeyPhases).optional(), ...base }),
  z.object({
    action: z.literal("UPDATE_RELATIONSHIP"), relationshipId: uuid,
    ownerMemberId: uuid.nullable().optional(), whatsappGroupName: optionalText(160), appAccountRef: optionalText(120),
    renewalAt: localDateTime.nullable().optional(), plan30: optionalText(2000), plan60: optionalText(2000), plan90: optionalText(2000), ...base,
  }),
  z.object({ action: z.literal("SET_INTEGRATION"), relationshipId: uuid, integrationAt: localDateTime.nullable(), ...base }),
  z.object({ action: z.literal("MARK_INTEGRATED"), relationshipId: uuid, ...base }),
  z.object({ action: z.literal("CHANGE_PHASE"), relationshipId: uuid, phase: z.enum(relationshipPhases), reason: text(500), endReason: z.enum(endReasons).optional(), renewedUntil: localDateTime.optional(), ...base }),
  z.object({ action: z.literal("SET_HEALTH"), relationshipId: uuid, health: z.enum(healthValues), note: optionalText(500), ...base }),
  z.object({
    action: z.literal("ADD_ITEM"), relationshipId: uuid, kind: z.enum(itemKinds), title: text(300), description: optionalText(4000),
    assigneeMemberId: uuid.nullable().optional(), dueAt: localDateTime.nullable().optional(), phase: z.enum(journeyPhases).optional(), required: z.boolean().optional(),
    category: z.enum(demandCategories).optional(), priority: z.enum(priorities).optional(), requestedBy: optionalText(160), channel: z.enum(demandChannels).optional(),
    messageTemplate: optionalText(4000), ...base,
  }),
  z.object({
    action: z.literal("UPDATE_ITEM"), itemId: uuid, title: text(300).optional(), description: optionalText(4000), assigneeMemberId: uuid.nullable().optional(),
    dueAt: localDateTime.nullable().optional(), status: z.enum(itemStatuses).optional(), priority: z.enum(priorities).optional(), category: z.enum(demandCategories).optional(),
    requestedBy: optionalText(160), channel: z.enum(demandChannels).optional(), messageTemplate: optionalText(4000), ...base,
  }),
  z.object({ action: z.literal("COMPLETE_ITEM"), itemId: uuid, result: optionalText(4000), ...base }),
  z.object({ action: z.literal("REOPEN_ITEM"), itemId: uuid, ...base }),
  z.object({ action: z.literal("SKIP_ITEM"), itemId: uuid, reason: optionalText(500), ...base }),
  z.object({ action: z.literal("DELETE_ITEM"), itemId: uuid, ...base }),
  z.object({ action: z.literal("ADD_UPDATE"), relationshipId: uuid, kind: z.enum(["COMMENT", "WHATSAPP_SUMMARY", "MEETING_NOTE"]), body: text(20_000), ...base }),
  z.object({ action: z.literal("GENERATE_FORM_LINK"), relationshipId: uuid, ...base }),
  z.object({
    action: z.literal("SAVE_SETTINGS"), defaultOwnerMemberId: uuid.nullable().optional(), automationsEnabled: z.boolean().optional(), weeklyReportEnabled: z.boolean().optional(),
    formTitle: text(160).optional(), formIntro: optionalText(2000), minutesSavedPerAiAction: z.number().int().min(0).max(120).optional(), slackChannel: optionalText(80),
    formQuestions: z.array(z.object({ id: z.string().trim().regex(/^[a-z0-9_-]{1,40}$/), label: text(300), type: z.enum(["TEXT", "TEXTAREA", "SELECT", "DATE"]), required: z.boolean(), options: z.array(text(120)).max(30).optional(), help: optionalText(300).optional() })).min(1).max(40).optional(),
    ...base,
  }),
  z.object({
    action: z.literal("SAVE_TEMPLATE_ITEM"), id: uuid.optional(), phase: z.enum(journeyPhases), kind: z.enum(["DO", "ASK_CLIENT", "MEETING", "DELIVERY"]), title: text(300), description: optionalText(4000),
    anchor: z.enum(anchors), offsetDays: z.number().int().min(-400).max(1200), required: z.boolean(), defaultAssignee: z.enum(["OWNER", "SELLER"]), recurrence: z.enum(recurrences),
    messageTemplate: optionalText(4000), position: z.number().int().min(0).max(10_000).optional(), ...base,
  }),
  z.object({ action: z.literal("ARCHIVE_TEMPLATE_ITEM"), id: uuid, ...base }),
  z.object({ action: z.literal("APPLY_TEMPLATE_TO_EXISTING"), ...base }),
  z.object({ action: z.literal("GENERATE_REPORT"), relationshipId: uuid, ...base }),
  z.object({ action: z.literal("SAVE_REPORT"), reportId: uuid, body: text(20_000), highlight: optionalText(500), ...base }),
  z.object({ action: z.literal("MARK_REPORT_SENT"), reportId: uuid, body: text(20_000).optional(), ...base }),
  z.object({ action: z.literal("REPORT_PUBLIC_LINK"), reportId: uuid, ...base }),
  z.object({
    action: z.literal("IMPORT_CLIENTS"),
    entries: z.array(z.object({ accountId: uuid, phase: z.enum(journeyPhases), ownerMemberId: uuid.nullable().optional(), integrationAt: localDateTime.nullable().optional() })).min(1).max(200),
    ...base,
  }),
]);

export type RelationshipCommand = z.infer<typeof commandSchema>;

export const formSubmissionSchema = z.object({
  answers: z.record(z.string().regex(/^[a-z0-9_-]{1,40}$/), z.string().max(5000)),
  website: z.string().max(0).optional(),
}).strict();
