import { addLocalDays, parseWorkspaceLocalDateTime, workspaceDateAt } from "@/shared/core/time/workspace-time";

// ---------------------------------------------------------------------------------------------------------
// Relacionamento Clientes: regras puras (sem banco). Fases, tipos, prazos, recorrências, projeção da linha
// do quadro, sugestão de saúde e textos prontos para o WhatsApp.
// ---------------------------------------------------------------------------------------------------------

export const relationshipPhases = ["WELCOME", "INTEGRATION", "ADOPTION", "ONGOING", "RENEWAL", "PAUSED", "ENDED"] as const;
export type RelationshipPhase = (typeof relationshipPhases)[number];
export const journeyPhases = ["WELCOME", "INTEGRATION", "ADOPTION", "ONGOING", "RENEWAL"] as const;
export type JourneyPhase = (typeof journeyPhases)[number];

export const phaseLabels: Readonly<Record<RelationshipPhase, string>> = {
  WELCOME: "Boas-vindas",
  INTEGRATION: "Integração",
  ADOPTION: "Adoção",
  ONGOING: "Acompanhamento",
  RENEWAL: "Renovação",
  PAUSED: "Pausados",
  ENDED: "Encerrados",
};

export const phaseDescriptions: Readonly<Record<RelationshipPhase, string>> = {
  WELCOME: "Venda fechada: grupo, boas-vindas, formulário e agendamento da integração.",
  INTEGRATION: "Call de integração (D0): conta criada, uso explicado e plano 30/60/90.",
  ADOPTION: "Do D0 ao D+30: primeiro acesso, primeira semana e reunião de 30 dias.",
  ONGOING: "Rotina: relatório toda sexta, check-ins, revisões de 60 e 90 dias.",
  RENEWAL: "60 dias antes do fim do contrato: dossiê de valor e renovação.",
  PAUSED: "Clientes pausados: sem atividades automáticas.",
  ENDED: "Clientes encerrados: mantidos para análise de perda.",
};

export const itemKinds = ["DO", "ASK_CLIENT", "MEETING", "DELIVERY", "DEMAND"] as const;
export type ItemKind = (typeof itemKinds)[number];
export const itemKindLabels: Readonly<Record<ItemKind, string>> = {
  DO: "Fazer",
  ASK_CLIENT: "Pedir ao cliente",
  MEETING: "Reunião",
  DELIVERY: "Entrega",
  DEMAND: "Demanda",
};

export const itemStatuses = ["OPEN", "IN_PROGRESS", "WAITING_CLIENT", "DONE", "SKIPPED", "CANCELLED"] as const;
export type ItemStatus = (typeof itemStatuses)[number];
export const openItemStatuses: readonly ItemStatus[] = ["OPEN", "IN_PROGRESS", "WAITING_CLIENT"];
export const closedItemStatuses: readonly ItemStatus[] = ["DONE", "SKIPPED", "CANCELLED"];
export const itemStatusLabels: Readonly<Record<ItemStatus, string>> = {
  OPEN: "Em aberto",
  IN_PROGRESS: "Fazendo",
  WAITING_CLIENT: "Esperando cliente",
  DONE: "Feito",
  SKIPPED: "Pulado",
  CANCELLED: "Cancelado",
};

export const healthValues = ["HEALTHY", "ATTENTION", "RISK", "UNKNOWN"] as const;
export type Health = (typeof healthValues)[number];
export const healthLabels: Readonly<Record<Health, string>> = {
  HEALTHY: "Saudável",
  ATTENTION: "Atenção",
  RISK: "Risco",
  UNKNOWN: "Sem avaliação",
};

export const anchors = ["SALE", "INTEGRATION", "RENEWAL"] as const;
export type Anchor = (typeof anchors)[number];
export const anchorLabels: Readonly<Record<Anchor, string>> = { SALE: "Venda (V0)", INTEGRATION: "Integração (D0)", RENEWAL: "Renovação (R)" };

export const recurrences = ["NONE", "WEEKLY_FRI", "EVERY_15_DAYS", "MONTHLY"] as const;
export type Recurrence = (typeof recurrences)[number];
export const recurrenceLabels: Readonly<Record<Recurrence, string>> = {
  NONE: "Não repete",
  WEEKLY_FRI: "Toda sexta",
  EVERY_15_DAYS: "A cada 15 dias",
  MONTHLY: "Todo mês",
};

export const demandCategories = ["QUESTION", "ADJUSTMENT", "APP_PROBLEM", "NEW_REQUEST", "OTHER"] as const;
export type DemandCategory = (typeof demandCategories)[number];
export const demandCategoryLabels: Readonly<Record<DemandCategory, string>> = {
  QUESTION: "Dúvida",
  ADJUSTMENT: "Ajuste/configuração",
  APP_PROBLEM: "Problema no app",
  NEW_REQUEST: "Pedido novo",
  OTHER: "Outro",
};
export const priorities = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export type Priority = (typeof priorities)[number];
export const priorityLabels: Readonly<Record<Priority, string>> = { LOW: "Baixa", NORMAL: "Normal", HIGH: "Alta", URGENT: "Urgente" };
export const demandChannels = ["WHATSAPP", "MEETING", "CALL", "EMAIL", "OTHER"] as const;
export type DemandChannel = (typeof demandChannels)[number];
export const demandChannelLabels: Readonly<Record<DemandChannel, string>> = { WHATSAPP: "WhatsApp", MEETING: "Reunião", CALL: "Ligação", EMAIL: "E-mail", OTHER: "Outro" };

export const endReasons = ["PRICE", "LOW_USAGE", "POLITICAL_CHANGE", "END_OF_TERM", "OTHER"] as const;
export type EndReason = (typeof endReasons)[number];
export const endReasonLabels: Readonly<Record<EndReason, string>> = {
  PRICE: "Preço",
  LOW_USAGE: "Uso baixo",
  POLITICAL_CHANGE: "Mudança política",
  END_OF_TERM: "Fim de mandato",
  OTHER: "Outro",
};

export type TemplateItemDefinition = Readonly<{
  key: string;
  phase: JourneyPhase;
  kind: Exclude<ItemKind, "DEMAND">;
  title: string;
  description?: string;
  anchor: Anchor;
  offsetDays: number;
  required: boolean;
  defaultAssignee: "OWNER" | "SELLER";
  recurrence: Recurrence;
  messageTemplate?: string;
}>;

/** Template inicial (rascunho do roadmap): o Matheus ajusta em Relacionamento › Configurações. */
export const defaultTemplateItems: readonly TemplateItemDefinition[] = [
  { key: "welcome-group", phase: "WELCOME", kind: "DO", title: "Criar o grupo de WhatsApp com o cliente, o vendedor e o CS", anchor: "SALE", offsetDays: 0, required: true, defaultAssignee: "SELLER", recurrence: "NONE" },
  { key: "welcome-message", phase: "WELCOME", kind: "DO", title: "Enviar a mensagem de boas-vindas no grupo", anchor: "SALE", offsetDays: 0, required: true, defaultAssignee: "OWNER", recurrence: "NONE", messageTemplate: "Olá, {cliente}! Seja muito bem-vindo(a) à Politizai. Eu sou {responsavel} e vou acompanhar vocês daqui em diante. Nos próximos dias vamos configurar tudo juntos para que a equipe comece a ver resultado logo na primeira semana." },
  { key: "welcome-form-send", phase: "WELCOME", kind: "DO", title: "Enviar o formulário de onboarding", anchor: "SALE", offsetDays: 0, required: true, defaultAssignee: "OWNER", recurrence: "NONE", messageTemplate: "{cliente}, para prepararmos a sua conta do jeito certo, responda este formulário rapidinho (leva uns 10 minutos): {link_formulario}" },
  { key: "welcome-form-answer", phase: "WELCOME", kind: "ASK_CLIENT", title: "Responder o formulário de onboarding", anchor: "SALE", offsetDays: 2, required: true, defaultAssignee: "OWNER", recurrence: "NONE", messageTemplate: "Oi, {cliente}! Passando para lembrar do formulário de onboarding. Com ele respondido, já marcamos a integração: {link_formulario}" },
  { key: "welcome-schedule", phase: "WELCOME", kind: "ASK_CLIENT", title: "Agendar a data da integração", anchor: "SALE", offsetDays: 3, required: true, defaultAssignee: "OWNER", recurrence: "NONE", messageTemplate: "{cliente}, vamos marcar a call de integração (cerca de 1 hora)? Me diga o melhor dia e horário para vocês nesta semana ou na próxima." },
  { key: "welcome-prepare", phase: "WELCOME", kind: "DO", title: "Revisar as respostas do formulário e preparar a conta", anchor: "INTEGRATION", offsetDays: -1, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "welcome-confirm", phase: "WELCOME", kind: "DO", title: "Confirmar a call de integração no grupo", anchor: "INTEGRATION", offsetDays: -1, required: false, defaultAssignee: "OWNER", recurrence: "NONE", messageTemplate: "Confirmado, {cliente}: nossa integração é {data_integracao}. Até lá!" },
  { key: "integration-call", phase: "INTEGRATION", kind: "MEETING", title: "Call de integração", anchor: "INTEGRATION", offsetDays: 0, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "integration-account", phase: "INTEGRATION", kind: "DO", title: "Criar a conta do cliente no app com ele em call", anchor: "INTEGRATION", offsetDays: 0, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "integration-explain", phase: "INTEGRATION", kind: "DO", title: "Apresentar o sistema e definir quem usa no dia a dia", anchor: "INTEGRATION", offsetDays: 0, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "integration-plan", phase: "INTEGRATION", kind: "DO", title: "Registrar o plano 30/60/90 (o que esperar e metas)", description: "Preencha a aba Plano 30/60/90 da ficha do cliente.", anchor: "INTEGRATION", offsetDays: 0, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "integration-recap", phase: "INTEGRATION", kind: "DO", title: "Enviar no grupo o resumo da integração e os próximos passos", anchor: "INTEGRATION", offsetDays: 1, required: true, defaultAssignee: "OWNER", recurrence: "NONE", messageTemplate: "{cliente}, obrigado pela integração de hoje! Resumo do que combinamos:\n\n30 dias: {plano_30}\n60 dias: {plano_60}\n90 dias: {plano_90}\n\nQualquer dúvida, é só chamar aqui no grupo." },
  { key: "adoption-first-access", phase: "ADOPTION", kind: "DO", title: "Conferir o primeiro acesso da equipe no app", anchor: "INTEGRATION", offsetDays: 2, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "adoption-first-task", phase: "ADOPTION", kind: "ASK_CLIENT", title: "Fazer a primeira tarefa real no app (ex.: cadastrar demandas)", anchor: "INTEGRATION", offsetDays: 3, required: true, defaultAssignee: "OWNER", recurrence: "NONE", messageTemplate: "{cliente}, que tal já colocar a plataforma para trabalhar? Sugestão para hoje: cadastrar as demandas desta semana. Se travar em algo, me chama aqui." },
  { key: "adoption-first-week", phase: "ADOPTION", kind: "DO", title: "Conferir a primeira semana (uso em pelo menos 3 dias)", anchor: "INTEGRATION", offsetDays: 7, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "adoption-checkin-7", phase: "ADOPTION", kind: "MEETING", title: "Primeiro acompanhamento (15 minutos)", anchor: "INTEGRATION", offsetDays: 7, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "adoption-training", phase: "ADOPTION", kind: "DO", title: "Treino de reforço para quem ainda não está usando", anchor: "INTEGRATION", offsetDays: 14, required: false, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "adoption-review-30", phase: "ADOPTION", kind: "MEETING", title: "Reunião de 30 dias: resultado comparado ao plano", anchor: "INTEGRATION", offsetDays: 30, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "ongoing-weekly-report", phase: "ADOPTION", kind: "DELIVERY", title: "Enviar o relatório da semana", description: "O rascunho é gerado toda sexta às 8h. Revise, copie para o grupo e marque como enviado.", anchor: "INTEGRATION", offsetDays: 0, required: false, defaultAssignee: "OWNER", recurrence: "WEEKLY_FRI" },
  { key: "ongoing-checkin", phase: "ONGOING", kind: "DO", title: "Check-in no grupo: dúvidas, pedidos e elogios", anchor: "INTEGRATION", offsetDays: 15, required: false, defaultAssignee: "OWNER", recurrence: "EVERY_15_DAYS", messageTemplate: "Oi, {cliente}! Passando para saber como está o uso da plataforma. Tem alguma dúvida, pedido ou algo que possamos melhorar?" },
  { key: "ongoing-review-60", phase: "ONGOING", kind: "MEETING", title: "Revisão de 60 dias", anchor: "INTEGRATION", offsetDays: 60, required: false, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "ongoing-review-90", phase: "ONGOING", kind: "MEETING", title: "Revisão de 90 dias + pesquisa de satisfação (0 a 10)", anchor: "INTEGRATION", offsetDays: 90, required: false, defaultAssignee: "OWNER", recurrence: "NONE", messageTemplate: "{cliente}, de 0 a 10, quanto você recomendaria a Politizai a um colega? E o que faria a nota subir?" },
  { key: "ongoing-monthly-results", phase: "ONGOING", kind: "MEETING", title: "Reunião de resultados com o político ou o chefe de gabinete", anchor: "INTEGRATION", offsetDays: 30, required: false, defaultAssignee: "OWNER", recurrence: "MONTHLY" },
  { key: "renewal-dossier", phase: "RENEWAL", kind: "DO", title: "Montar o dossiê de valor", description: "Use o botão Dossiê de valor na ficha do cliente.", anchor: "RENEWAL", offsetDays: -60, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "renewal-meeting", phase: "RENEWAL", kind: "MEETING", title: "Reunião de renovação", anchor: "RENEWAL", offsetDays: -45, required: true, defaultAssignee: "OWNER", recurrence: "NONE" },
  { key: "renewal-proposal", phase: "RENEWAL", kind: "DO", title: "Enviar a proposta de renovação", anchor: "RENEWAL", offsetDays: -30, required: true, defaultAssignee: "SELLER", recurrence: "NONE" },
  { key: "renewal-sign", phase: "RENEWAL", kind: "ASK_CLIENT", title: "Assinar a renovação", anchor: "RENEWAL", offsetDays: -15, required: true, defaultAssignee: "SELLER", recurrence: "NONE" },
];

export type FormQuestion = Readonly<{ id: string; label: string; type: "TEXT" | "TEXTAREA" | "SELECT" | "DATE"; required: boolean; options?: readonly string[]; help?: string }>;

export const defaultFormQuestions: readonly FormQuestion[] = [
  { id: "decisor", label: "Quem decide sobre a plataforma no gabinete (nome e função)?", type: "TEXT", required: true },
  { id: "usuarios", label: "Quem vai usar a plataforma no dia a dia? (nomes e funções)", type: "TEXTAREA", required: true },
  { id: "rotina", label: "Como é a rotina do gabinete hoje (atendimento, agenda, demandas)?", type: "TEXTAREA", required: true },
  { id: "demandas", label: "Quais são as principais demandas e bairros/regiões atendidos?", type: "TEXTAREA", required: false },
  { id: "redes", label: "Redes sociais do mandato (Instagram, Facebook, site)", type: "TEXT", required: false },
  { id: "meta30", label: "O que você espera ver de resultado em 30 dias?", type: "TEXTAREA", required: true },
  { id: "meta90", label: "E em 90 dias?", type: "TEXTAREA", required: false },
  { id: "disponibilidade", label: "Melhores dias e horários para a call de integração (cerca de 1 hora)", type: "TEXT", required: true },
];

// ---------------------------------------------------------------------------------------------------------
// Datas: prazos ficam às 18h do dia local do workspace (fim do expediente).
// ---------------------------------------------------------------------------------------------------------

export const DUE_HOUR = "18:00";

export function dueAtLocal(localDate: string, timeZone: string): Date {
  return parseWorkspaceLocalDateTime(`${localDate}T${DUE_HOUR}`, timeZone);
}

export type Anchors = Readonly<{ saleAt: Date; integrationAt: Date | null; renewalAt: Date | null }>;

export function anchorDate(anchor: Anchor, anchors: Anchors): Date | null {
  return anchor === "SALE" ? anchors.saleAt : anchor === "INTEGRATION" ? anchors.integrationAt : anchors.renewalAt;
}

/** Prazo de um item do template: dia local da âncora + offset, às 18h. Sem âncora definida (D0 ou R), sem prazo. */
export function templateDueAt(item: Pick<TemplateItemDefinition, "anchor" | "offsetDays">, anchors: Anchors, timeZone: string): Date | null {
  const base = anchorDate(item.anchor, anchors);
  if (!base) return null;
  return dueAtLocal(addLocalDays(workspaceDateAt(base, timeZone), item.offsetDays), timeZone);
}

/** Data local (AAAA-MM-DD) do dia da semana pedido (0 = domingo … 5 = sexta) na mesma data ou depois. */
export function nextWeekdayOnOrAfter(localDate: string, weekday: number): string {
  const [year, month, day] = localDate.split("-").map(Number) as [number, number, number];
  const current = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return addLocalDays(localDate, (weekday - current + 7) % 7);
}

/** Segunda-feira da semana (segunda a domingo) de uma data local. */
export function weekStartOf(localDate: string): string {
  const [year, month, day] = localDate.split("-").map(Number) as [number, number, number];
  const current = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return addLocalDays(localDate, -((current + 6) % 7));
}

export function daysBetween(fromLocal: string, toLocal: string): number {
  const toUtc = (value: string) => { const [y, m, d] = value.split("-").map(Number) as [number, number, number]; return Date.UTC(y, m - 1, d); };
  return Math.round((toUtc(toLocal) - toUtc(fromLocal)) / 86_400_000);
}

function addLocalMonths(localDate: string, months: number): string {
  const [year, month, day] = localDate.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

/**
 * Próxima ocorrência (data local) de um item recorrente, a partir de hoje, ou null se ainda não começou.
 * A recorrência começa na âncora + offset (ex.: relatório a partir do D0; check-in a partir do D+15).
 */
export function nextOccurrence(recurrence: Recurrence, startLocal: string, todayLocal: string): string | null {
  if (recurrence === "NONE") return null;
  const from = todayLocal > startLocal ? todayLocal : startLocal;
  if (recurrence === "WEEKLY_FRI") return nextWeekdayOnOrAfter(from, 5);
  if (recurrence === "EVERY_15_DAYS") {
    const elapsed = daysBetween(startLocal, from);
    return addLocalDays(startLocal, Math.ceil(elapsed / 15) * 15);
  }
  for (let index = 0; index < 1200; index += 1) {
    const candidate = addLocalMonths(startLocal, index);
    if (candidate >= from) return candidate;
  }
  return null;
}

export function occurrenceSourceKey(templateKey: string, localDate: string) {
  return `tpl:${templateKey}:${localDate}`;
}

export function templateSourceKey(templateKey: string) {
  return `tpl:${templateKey}`;
}

// ---------------------------------------------------------------------------------------------------------
// Fases
// ---------------------------------------------------------------------------------------------------------

export function phaseIndex(phase: RelationshipPhase): number {
  return journeyPhases.indexOf(phase as JourneyPhase);
}

export function isActivePhase(phase: RelationshipPhase): boolean {
  return phase !== "PAUSED" && phase !== "ENDED";
}

/** Itens recorrentes valem enquanto o cliente está na fase do item ou depois dela (e não pausado/encerrado). */
export function recurrenceActive(itemPhase: JourneyPhase, current: RelationshipPhase): boolean {
  return isActivePhase(current) && phaseIndex(current) >= phaseIndex(itemPhase);
}

type ItemForRules = Readonly<{
  id: string;
  phase: string;
  kind: string;
  title: string;
  status: string;
  required: boolean;
  recurrence: string;
  dueAt: Date | null;
  position: number;
  deletedAt?: Date | null;
}>;

const isOpen = (item: ItemForRules) => !item.deletedAt && (openItemStatuses as readonly string[]).includes(item.status);

/**
 * Próxima fase automática: quando todos os itens obrigatórios (não recorrentes) da fase atual estão fechados.
 * Boas-vindas → Integração → Adoção → Acompanhamento. Acompanhamento só sai por data (renovação) ou à mão.
 */
export function nextPhaseWhenComplete(current: RelationshipPhase, items: readonly ItemForRules[]): RelationshipPhase | null {
  if (current !== "WELCOME" && current !== "INTEGRATION" && current !== "ADOPTION") return null;
  const required = items.filter((item) => !item.deletedAt && item.phase === current && item.required && item.recurrence === "NONE" && item.kind !== "DEMAND");
  if (required.length === 0) return null;
  if (required.some(isOpen)) return null;
  return journeyPhases[phaseIndex(current) + 1] ?? null;
}

export type Projection = Readonly<{
  stepLabel: string | null;
  nextItemId: string | null;
  nextItemTitle: string | null;
  nextItemDueAt: Date | null;
  progressDone: number;
  progressTotal: number;
  openClientPendingCount: number;
  openDemandCount: number;
  overdueCount: number;
}>;

function byDue(left: ItemForRules, right: ItemForRules) {
  const leftDue = left.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
  const rightDue = right.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
  return leftDue - rightDue || left.position - right.position || left.id.localeCompare(right.id);
}

/** Projeção da linha do quadro: próximo passo, etapa, progresso da fase, pendências do cliente e atrasos. */
export function projectRelationship(phase: RelationshipPhase, items: readonly ItemForRules[], now: Date): Projection {
  const live = items.filter((item) => !item.deletedAt);
  const open = live.filter(isOpen);
  const phaseItems = live.filter((item) => item.phase === phase && item.kind !== "DEMAND" && item.recurrence === "NONE");
  const counted = phaseItems.filter((item) => item.status !== "CANCELLED");
  const done = counted.filter((item) => item.status === "DONE" || item.status === "SKIPPED");
  const stepCandidate = [...phaseItems.filter((item) => isOpen(item) && item.required)].sort((left, right) => left.position - right.position)[0]
    ?? [...phaseItems.filter(isOpen)].sort((left, right) => left.position - right.position)[0];
  const next = isActivePhase(phase) ? [...open].sort(byDue)[0] : undefined;
  return {
    stepLabel: isActivePhase(phase) ? stepCandidate?.title ?? null : null,
    nextItemId: next?.id ?? null,
    nextItemTitle: next?.title ?? null,
    nextItemDueAt: next?.dueAt ?? null,
    progressDone: done.length,
    progressTotal: counted.length,
    openClientPendingCount: open.filter((item) => item.kind === "ASK_CLIENT" || item.status === "WAITING_CLIENT").length,
    openDemandCount: open.filter((item) => item.kind === "DEMAND").length,
    overdueCount: open.filter((item) => item.dueAt && item.dueAt.getTime() < now.getTime()).length,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Demandas: prazo padrão pela prioridade, em horas/dias úteis (seg–sex, 9h–18h).
// ---------------------------------------------------------------------------------------------------------

function isWeekend(localDate: string) {
  const [year, month, day] = localDate.split("-").map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 || weekday === 6;
}

export function addBusinessDays(localDate: string, days: number): string {
  let current = localDate;
  let remaining = days;
  while (remaining > 0) {
    current = addLocalDays(current, 1);
    if (!isWeekend(current)) remaining -= 1;
  }
  while (isWeekend(current)) current = addLocalDays(current, 1);
  return current;
}

export function demandDueAt(priority: Priority, now: Date, timeZone: string): Date {
  const today = workspaceDateAt(now, timeZone);
  if (priority === "URGENT") {
    const plus4 = new Date(now.getTime() + 4 * 3_600_000);
    const sameDayLimit = dueAtLocal(today, timeZone);
    if (!isWeekend(today) && plus4.getTime() <= sameDayLimit.getTime()) return plus4;
    return parseWorkspaceLocalDateTime(`${addBusinessDays(today, 1)}T12:00`, timeZone);
  }
  const days = priority === "HIGH" ? 1 : priority === "NORMAL" ? 3 : 7;
  return dueAtLocal(addBusinessDays(today, days), timeZone);
}

// ---------------------------------------------------------------------------------------------------------
// Saúde sugerida
// ---------------------------------------------------------------------------------------------------------

export type HealthSignals = Readonly<{
  phase: RelationshipPhase;
  integratedAt: Date | null;
  lastAccessAt: Date | null;
  usageKnown: boolean;
  activePeople7: number;
  overdueClientPendingDays: number;
  overdueUrgentDemands: number;
  reportMissedLastWeek: boolean;
  reportsUnopenedStreak: number;
  latestNps: number | null;
}>;

export function suggestHealth(signals: HealthSignals, now: Date): Readonly<{ health: Health; reasons: string[] }> {
  if (!isActivePhase(signals.phase)) return { health: "UNKNOWN", reasons: [] };
  const risk: string[] = [];
  const attention: string[] = [];
  const daysSinceAccess = signals.lastAccessAt ? Math.floor((now.getTime() - signals.lastAccessAt.getTime()) / 86_400_000) : null;
  const integrated = Boolean(signals.integratedAt);
  if (signals.usageKnown && integrated) {
    if (daysSinceAccess === null) risk.push("Ninguém acessou o app depois da integração");
    else if (daysSinceAccess >= 14) risk.push(`Sem acesso ao app há ${daysSinceAccess} dias`);
    else if (daysSinceAccess >= 7) attention.push(`Sem acesso ao app há ${daysSinceAccess} dias`);
    if (signals.activePeople7 < 2 && (daysSinceAccess ?? 99) < 7) attention.push("Menos de 2 pessoas usando o app na semana");
  }
  if (signals.overdueClientPendingDays >= 10) risk.push(`Pendência do cliente parada há ${signals.overdueClientPendingDays} dias`);
  else if (signals.overdueClientPendingDays >= 5) attention.push(`Pendência do cliente parada há ${signals.overdueClientPendingDays} dias`);
  if (signals.latestNps !== null && signals.latestNps <= 6) risk.push(`Nota de satisfação ${signals.latestNps}`);
  if (signals.overdueUrgentDemands > 0) attention.push("Demanda urgente vencida");
  if (signals.reportMissedLastWeek) attention.push("Relatório da semana passada não foi enviado");
  if (signals.reportsUnopenedStreak >= 2) attention.push("Últimos relatórios não foram abertos");
  if (risk.length) return { health: "RISK", reasons: [...risk, ...attention] };
  if (attention.length) return { health: "ATTENTION", reasons: attention };
  if (!integrated && !signals.usageKnown) return { health: "UNKNOWN", reasons: [] };
  return { health: "HEALTHY", reasons: [] };
}

// ---------------------------------------------------------------------------------------------------------
// Textos prontos
// ---------------------------------------------------------------------------------------------------------

export type MessageVariables = Readonly<{
  cliente: string;
  responsavel: string;
  vendedor?: string | null;
  data_integracao?: string | null;
  link_formulario?: string | null;
  plano_30?: string | null;
  plano_60?: string | null;
  plano_90?: string | null;
}>;

export function renderMessage(template: string, variables: MessageVariables): string {
  return template.replace(/\{([a-z0-9_]+)\}/g, (match, name: string) => {
    const value = (variables as Record<string, string | null | undefined>)[name];
    if (value === undefined) return match;
    return value && value.trim() ? value.trim() : "a definir";
  });
}

export function formatLocalDateTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone, weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(instant).replace(",", "");
}

export function formatLocalDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(instant);
}
