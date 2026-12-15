// Relacionamento Clientes no MCP do CRM: somente leitura, respeitando relationship.read (escopo do membro delegado).
import type { AuthenticatedContext } from "@/modules/auth/application/authenticated-context";
import { getRelationshipService } from "@/modules/relationship/application/relationship-service";
import { healthLabels, itemKindLabels, itemStatusLabels, openItemStatuses, phaseLabels, type Health, type ItemKind, type ItemStatus, type RelationshipPhase } from "@/modules/relationship/domain/relationship-rules";
import { ApplicationError } from "@/shared/core/errors/application-error";
import { addLocalDays, workspaceDateAt } from "@/shared/core/time/workspace-time";

type Screen = Awaited<ReturnType<ReturnType<typeof getRelationshipService>["screen"]>>;
type Client = Screen["clients"][number];
type Item = Screen["items"][number];

const isOpen = (item: Pick<Item, "status">) => openItemStatuses.includes(item.status as ItemStatus);
const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function clientSummary(client: Client) {
  return {
    id: client.id, accountId: client.accountId, cliente: client.name,
    fase: client.phase, faseNome: phaseLabels[client.phase as RelationshipPhase] ?? client.phase, etapa: client.stepLabel,
    proximoPasso: client.nextItemTitle, proximoPassoPrazo: client.nextItemDueAt,
    dono: client.ownerName, vendedor: client.sellerName,
    venda: client.saleAt, integracaoMarcada: client.integrationAt, integradoEm: client.integratedAt, fimDoContrato: client.renewalAt,
    saude: client.health, saudeNome: healthLabels[client.health as Health] ?? client.health, saudeObservacao: client.healthNote,
    saudeSugerida: client.suggestedHealth, motivosSaudeSugerida: client.suggestedHealthReasons,
    progresso: { feitas: client.progressDone, total: client.progressTotal },
    pedidosAoClienteAbertos: client.openClientPendingCount, demandasAbertas: client.openDemandCount, atividadesAtrasadas: client.overdueCount,
    formularioRespondidoEm: client.formSubmittedAt, ultimoRelatorioEnviadoEm: client.lastReportSentAt,
    contaNoApp: client.appAccountRef,
    usoDoApp: client.usage ? { leitura: client.usage.day, ultimoAcesso: client.usage.lastAccessAt, pessoasAtivas7d: client.usage.activePeople7, pessoasAtivas30d: client.usage.activePeople30, diasComUso7d: client.usage.activeDays7, pessoasCadastradas: client.usage.totalPeople } : null,
    ...(client.mrrCents !== null ? { mensalidadeCentavos: client.mrrCents } : {}),
  };
}

function itemSummary(item: Item, clients?: ReadonlyMap<string, Client>) {
  return {
    id: item.id, ...(clients ? { cliente: clients.get(item.relationshipId)?.name ?? null, clienteId: item.relationshipId } : {}),
    titulo: item.title, tipo: item.kind, tipoNome: itemKindLabels[item.kind as ItemKind] ?? item.kind,
    status: item.status, statusNome: itemStatusLabels[item.status as ItemStatus] ?? item.status,
    fase: item.phase, responsavel: item.assigneeName, prazo: item.dueAt, concluidoEm: item.completedAt, resultado: item.result,
    obrigatoria: item.required, recorrencia: item.recurrence, prioridade: item.priority, categoria: item.category, pedidoPor: item.requestedBy, descricao: item.description,
  };
}

function findClient(screen: Screen, input: { clienteId?: string | undefined; nome?: string | undefined }) {
  if (input.clienteId) return screen.clients.find((client) => client.id === input.clienteId || client.accountId === input.clienteId) ?? null;
  if (input.nome) {
    const term = normalize(input.nome);
    return screen.clients.find((client) => normalize(client.name) === term) ?? screen.clients.find((client) => normalize(client.name).includes(term)) ?? null;
  }
  return null;
}

function notFound(): never {
  throw new ApplicationError("Cliente não encontrado no Relacionamento (ou fora do seu acesso).", { code: "CRM_MCP_RELATIONSHIP_NOT_FOUND", statusCode: 404, expose: true });
}

export async function listRelationships(context: AuthenticatedContext, input: { fase?: string | undefined; filtro?: string | undefined; busca?: string | undefined; donoId?: string | undefined }) {
  const screen = await getRelationshipService().screen(context, {});
  const term = input.busca ? normalize(input.busca) : null;
  const clients = screen.clients.filter((client) => {
    if (input.fase && client.phase !== input.fase) return false;
    if (input.donoId && client.ownerMemberId !== input.donoId) return false;
    if (term && !normalize(client.name).includes(term)) return false;
    if (input.filtro === "atrasados" && !client.overdueCount) return false;
    if (input.filtro === "risco" && !(client.health === "RISK" || client.health === "ATTENTION" || client.suggestedHealth === "RISK")) return false;
    if (input.filtro === "esperando_cliente" && !client.openClientPendingCount) return false;
    if (input.filtro === "demandas" && !client.openDemandCount) return false;
    return true;
  });
  const byPhase = Object.fromEntries(Object.keys(phaseLabels).map((phase) => [phase, screen.clients.filter((client) => client.phase === phase).length]));
  return {
    hoje: screen.today, fusoHorario: screen.timeZone, totalNoQuadro: screen.clients.length, porFase: byPhase,
    vendasGanhasForaDoQuadro: screen.pendingImports.length,
    clientes: clients.map(clientSummary),
  };
}

export async function relationshipDetail(context: AuthenticatedContext, input: { clienteId?: string | undefined; nome?: string | undefined; incluirConcluidas?: boolean | undefined }) {
  const base = await getRelationshipService().screen(context, {});
  const found = findClient(base, input);
  if (!found) notFound();
  const screen = await getRelationshipService().screen(context, { cliente: found.id });
  const client = screen.clients.find((row) => row.id === found.id)!;
  const items = screen.items.filter((item) => item.relationshipId === client.id);
  const open = items.filter(isOpen).sort((left, right) => (left.dueAt ?? "9999").localeCompare(right.dueAt ?? "9999"));
  const done = items.filter((item) => !isOpen(item)).sort((left, right) => (right.completedAt ?? "").localeCompare(left.completedAt ?? ""));
  const updates = screen.detail?.updates ?? [];
  const form = updates.find((update) => update.kind === "FORM_RESPONSE");
  return {
    cliente: clientSummary(client),
    plano: { dias30: client.plan30, dias60: client.plan60, dias90: client.plan90 },
    grupoWhatsapp: client.whatsappGroupName,
    atividadesAbertas: open.filter((item) => item.kind !== "DEMAND" && item.kind !== "ASK_CLIENT").map((item) => itemSummary(item)),
    pedidosAoCliente: open.filter((item) => item.kind === "ASK_CLIENT").map((item) => itemSummary(item)),
    demandasAbertas: open.filter((item) => item.kind === "DEMAND").map((item) => itemSummary(item)),
    concluidasRecentes: done.slice(0, input.incluirConcluidas ? 100 : 15).map((item) => itemSummary(item)),
    usoPorModulo30d: client.usage?.modules ?? null,
    equipeNoApp: client.usage?.people ?? null,
    respostasFormulario: form ? ((form.metadata as { answers?: unknown } | null)?.answers ?? form.body) : null,
    historico: updates.slice(0, 40).map((update) => ({ tipo: update.kind, autor: update.author, em: update.createdAt, texto: update.body.length > 2000 ? `${update.body.slice(0, 2000)}…` : update.body })),
    relatorios: (screen.detail?.reports ?? []).slice(0, 8).map((report) => ({ id: report.id, semana: report.weekStart, status: report.status, enviadoEm: report.sentAt, aberturasPeloCliente: report.viewCount, destaque: report.highlight })),
  };
}

export async function relationshipAgenda(context: AuthenticatedContext, input: { dias: number; responsavelId?: string | undefined; somenteMinhas?: boolean | undefined }) {
  const screen = await getRelationshipService().screen(context, {});
  const clients = new Map(screen.clients.map((client) => [client.id, client]));
  const end = addLocalDays(screen.today, input.dias);
  const assignee = input.somenteMinhas ? screen.me.memberId : input.responsavelId;
  const open = screen.items.filter((item) => isOpen(item) && item.dueAt && (!assignee || item.assigneeMemberId === assignee)).sort((left, right) => left.dueAt!.localeCompare(right.dueAt!));
  const day = (iso: string) => workspaceDateAt(new Date(iso), screen.timeZone);
  const now = Date.parse(screen.now);
  return {
    hoje: screen.today, ate: end, fusoHorario: screen.timeZone,
    atrasadas: open.filter((item) => Date.parse(item.dueAt!) < now && item.kind !== "ASK_CLIENT").map((item) => itemSummary(item, clients)),
    cobrarDosClientes: open.filter((item) => item.kind === "ASK_CLIENT" && day(item.dueAt!) <= end).map((item) => itemSummary(item, clients)),
    proximas: open.filter((item) => Date.parse(item.dueAt!) >= now && day(item.dueAt!) <= end && item.kind !== "ASK_CLIENT").map((item) => itemSummary(item, clients)),
    integracoesMarcadas: screen.clients.filter((client) => client.integrationAt && !client.integratedAt && day(client.integrationAt) >= screen.today && day(client.integrationAt) <= end).map((client) => ({ cliente: client.name, clienteId: client.id, em: client.integrationAt, dono: client.ownerName })),
    renovacoes90d: screen.clients.filter((client) => client.renewalAt && client.phase !== "ENDED" && day(client.renewalAt) <= addLocalDays(screen.today, 90)).map((client) => ({ cliente: client.name, clienteId: client.id, fimDoContrato: client.renewalAt, saude: client.health, fase: client.phase })),
  };
}

export async function relationshipWeeklyReports(context: AuthenticatedContext, input: { clienteId?: string | undefined; nome?: string | undefined }) {
  const base = await getRelationshipService().screen(context, {});
  if (input.clienteId || input.nome) {
    const found = findClient(base, input);
    if (!found) notFound();
    const screen = await getRelationshipService().screen(context, { cliente: found.id });
    return {
      cliente: found.name, semanaAtual: screen.weekStart,
      relatorios: (screen.detail?.reports ?? []).slice(0, 12).map((report) => ({ id: report.id, semana: report.weekStart, status: report.status, enviadoEm: report.sentAt, aberturasPeloCliente: report.viewCount, destaque: report.highlight, texto: report.body })),
    };
  }
  const due = base.clients.filter((client) => client.phase === "ADOPTION" || client.phase === "ONGOING" || client.phase === "RENEWAL");
  return {
    semanaAtual: base.weekStart,
    clientes: due.map((client) => {
      const report = base.reports.find((row) => row.relationshipId === client.id && row.weekStart === base.weekStart);
      return { cliente: client.name, clienteId: client.id, dono: client.ownerName, status: report ? report.status : "NAO_GERADO", relatorioId: report?.id ?? null, aberturasPeloCliente: report?.viewCount ?? 0, destaque: report?.highlight ?? null, ultimoEnviadoEm: client.lastReportSentAt };
    }),
  };
}

export async function relationshipPortfolioHealth(context: AuthenticatedContext, input: { donoId?: string | undefined }) {
  const screen = await getRelationshipService().screen(context, {});
  const active = screen.clients.filter((client) => client.phase !== "ENDED" && (!input.donoId || client.ownerMemberId === input.donoId));
  const count = (pick: (client: Client) => string) => Object.fromEntries(Object.keys(healthLabels).map((health) => [health, active.filter((client) => pick(client) === health).length]));
  const reasons = new Map<string, number>();
  for (const client of active) for (const reason of client.suggestedHealthReasons ?? []) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  return {
    hoje: screen.today, clientesAtivos: active.length,
    saudeAvaliada: count((client) => client.health), saudeSugerida: count((client) => client.suggestedHealth ?? "UNKNOWN"),
    divergencias: active.filter((client) => client.suggestedHealth && client.suggestedHealth !== client.health).map((client) => ({ cliente: client.name, clienteId: client.id, avaliada: client.health, sugerida: client.suggestedHealth, motivos: client.suggestedHealthReasons })),
    motivosMaisComuns: [...reasons.entries()].sort((left, right) => right[1] - left[1]).slice(0, 15).map(([motivo, clientes]) => ({ motivo, clientes })),
    emRiscoOuAtencao: active.filter((client) => client.health === "RISK" || client.health === "ATTENTION" || client.suggestedHealth === "RISK").map(clientSummary),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Escrita (escopo relationship:write). Passa pelo mesmo serviço da tela: RBAC do membro delegado, dono do
// cliente e auditoria relationship.* com o ator real. Sem fase, saúde, dono ou dado financeiro (spec 08).
// ---------------------------------------------------------------------------------------------------------
type Target = { clienteId?: string | undefined; nome?: string | undefined };

async function resolveTarget(context: AuthenticatedContext, input: Target) {
  if (!input.clienteId && !input.nome) throw new ApplicationError("Informe clienteId ou nome do cliente.", { code: "CRM_MCP_RELATIONSHIP_TARGET_REQUIRED", statusCode: 400, expose: true });
  const found = findClient(await getRelationshipService().screen(context, {}), input);
  if (!found) notFound();
  return found;
}

async function itemAfter(context: AuthenticatedContext, relationshipId: string, itemId: string) {
  const screen = await getRelationshipService().screen(context, { cliente: relationshipId });
  const item = screen.items.find((row) => row.id === itemId);
  return item ? itemSummary(item) : { id: itemId };
}

export async function createRelationshipActivity(context: AuthenticatedContext, input: Target & { tipo: "DO" | "ASK_CLIENT" | "MEETING" | "DELIVERY"; titulo: string; descricao?: string | undefined; responsavelId?: string | undefined; prazo?: string | undefined }) {
  const client = await resolveTarget(context, input);
  const result = await getRelationshipService().command(context, {
    action: "ADD_ITEM", relationshipId: client.id, kind: input.tipo, title: input.titulo, description: input.descricao ?? null,
    ...(input.responsavelId ? { assigneeMemberId: input.responsavelId } : {}), ...(input.prazo ? { dueAt: input.prazo } : {}),
  }) as { itemId?: string };
  return { ok: true, cliente: client.name, clienteId: client.id, atividade: result.itemId ? await itemAfter(context, client.id, result.itemId) : null };
}

export async function registerClientDemand(context: AuthenticatedContext, input: Target & { titulo: string; descricao?: string | undefined; categoria: "QUESTION" | "ADJUSTMENT" | "APP_PROBLEM" | "NEW_REQUEST" | "OTHER"; prioridade: "LOW" | "NORMAL" | "HIGH" | "URGENT"; pedidoPor?: string | undefined; canal: "WHATSAPP" | "MEETING" | "CALL" | "EMAIL" | "OTHER"; responsavelId?: string | undefined; prazo?: string | undefined }) {
  const client = await resolveTarget(context, input);
  const result = await getRelationshipService().command(context, {
    action: "ADD_ITEM", relationshipId: client.id, kind: "DEMAND", title: input.titulo, description: input.descricao ?? null,
    category: input.categoria, priority: input.prioridade, channel: input.canal, requestedBy: input.pedidoPor ?? null,
    ...(input.responsavelId ? { assigneeMemberId: input.responsavelId } : {}), ...(input.prazo ? { dueAt: input.prazo } : {}),
  }) as { itemId?: string };
  return { ok: true, cliente: client.name, clienteId: client.id, demanda: result.itemId ? await itemAfter(context, client.id, result.itemId) : null };
}

export async function completeRelationshipActivity(context: AuthenticatedContext, input: { atividadeId: string; resultado?: string | undefined }) {
  const result = await getRelationshipService().command(context, { action: "COMPLETE_ITEM", itemId: input.atividadeId, result: input.resultado ?? null }) as { relationshipId?: string; itemId?: string };
  return { ok: true, atividade: result.relationshipId ? await itemAfter(context, result.relationshipId, input.atividadeId) : { id: input.atividadeId } };
}

export async function commentRelationship(context: AuthenticatedContext, input: Target & { tipo: "COMMENT" | "WHATSAPP_SUMMARY" | "MEETING_NOTE"; texto: string }) {
  const client = await resolveTarget(context, input);
  const result = await getRelationshipService().command(context, { action: "ADD_UPDATE", relationshipId: client.id, kind: input.tipo, body: input.texto }) as { updateId?: string };
  return { ok: true, cliente: client.name, clienteId: client.id, atualizacaoId: result.updateId ?? null };
}
