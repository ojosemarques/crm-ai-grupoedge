"use client";

import { useState, type FormEvent, type ReactNode } from "react";

import {
  demandCategories, demandCategoryLabels, demandChannelLabels, demandChannels, endReasonLabels, endReasons, healthLabels, healthValues,
  itemKindLabels, journeyPhases, phaseLabels, priorities, priorityLabels, recurrenceLabels, relationshipPhases,
  type Health, type ItemKind, type RelationshipPhase,
} from "@/modules/relationship/domain/relationship-rules";

import type { Client, Item } from "./relationship-types";
import { Badge, KindBadge, MemberSelect, StatusBadge, inputDateTime, isLate, isOpen, relativeDue, styles, useRelationship } from "./relationship-ui";

// ---------------------------------------------------------------------------------------------------------
// Diálogo genérico
// ---------------------------------------------------------------------------------------------------------
export function Dialog({ title, onClose, children }: Readonly<{ title: string; onClose: () => void; children: ReactNode }>) {
  return <>
    <div className={styles.dialogBackdrop} onClick={onClose} aria-hidden="true" />
    <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={title} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <div className={styles.panelHeader}><h2>{title}</h2><button type="button" className={styles.close} aria-label="Fechar" onClick={onClose}>×</button></div>
      {children}
    </div>
  </>;
}

// ---------------------------------------------------------------------------------------------------------
// Uma atividade (subitem do cliente)
// ---------------------------------------------------------------------------------------------------------
export function ItemRow({ item, client, showClient = false }: Readonly<{ item: Item; client?: Client | undefined; showClient?: boolean }>) {
  const { data, run, busy, copy, messageFor, openClient } = useRelationship();
  const [editing, setEditing] = useState(false);
  const [completing, setCompleting] = useState(false);
  const open = isOpen(item);
  const late = isLate(item, data.now);
  const canManage = data.permissions.manage;
  const message = item.messageTemplate && client ? messageFor(client, item.messageTemplate) : null;

  return <div className={styles.item} data-done={!open} data-late={late}>
    <input
      type="checkbox"
      className={styles.check}
      checked={!open}
      disabled={!canManage || busy}
      aria-label={open ? `Concluir: ${item.title}` : `Reabrir: ${item.title}`}
      onChange={() => {
        if (!open) void run({ action: "REOPEN_ITEM", itemId: item.id });
        else if (item.kind === "MEETING" || item.kind === "DEMAND") setCompleting(true);
        else void run({ action: "COMPLETE_ITEM", itemId: item.id });
      }}
    />
    <div className={styles.itemTitle}>
      {showClient && client ? <><button type="button" className={styles.linkButton} onClick={() => openClient(client.id)}>{client.name}</button> · </> : null}
      {item.title}
    </div>
    <div className={styles.itemActions}>
      {message && open ? <button type="button" className={styles.button} data-size="sm" onClick={() => void copy(message)} title="Copia a mensagem pronta para o grupo">Copiar mensagem</button> : null}
      {canManage && open && item.kind === "ASK_CLIENT" && item.status !== "WAITING_CLIENT" ? <button type="button" className={styles.button} data-size="sm" disabled={busy} onClick={() => void run({ action: "UPDATE_ITEM", itemId: item.id, status: "WAITING_CLIENT" })}>Pedido feito</button> : null}
      {canManage && open && item.status === "OPEN" && item.kind !== "ASK_CLIENT" ? <button type="button" className={styles.button} data-size="sm" disabled={busy} onClick={() => void run({ action: "UPDATE_ITEM", itemId: item.id, status: "IN_PROGRESS" })}>Começar</button> : null}
      {canManage ? <button type="button" className={styles.button} data-size="sm" onClick={() => setEditing(true)}>Editar</button> : null}
    </div>
    <div className={styles.itemMeta}>
      <KindBadge kind={item.kind} />
      {item.status !== "OPEN" ? <StatusBadge status={item.status} /> : null}
      {item.priority && item.kind === "DEMAND" ? <Badge tone={item.priority === "URGENT" ? "danger" : item.priority === "HIGH" ? "warning" : "neutral"}>{priorityLabels[item.priority as keyof typeof priorityLabels] ?? item.priority}</Badge> : null}
      {item.recurrence !== "NONE" ? <span title="Atividade recorrente">↻ {recurrenceLabels[item.recurrence as keyof typeof recurrenceLabels]}</span> : null}
      <span className={late ? styles.overdue : undefined}>{open ? `prazo ${relativeDue(item.dueAt, data)}` : item.completedAt ? `concluído ${relativeDue(item.completedAt, data)}` : null}</span>
      <span>{item.assigneeName ?? "sem responsável"}</span>
      {item.requestedBy ? <span>pedido por {item.requestedBy}</span> : null}
      {item.result ? <span title={item.result}>resultado: {item.result.length > 80 ? `${item.result.slice(0, 80)}…` : item.result}</span> : null}
    </div>
    {editing ? <ItemDialog item={item} onClose={() => setEditing(false)} /> : null}
    {completing ? <CompleteDialog item={item} onClose={() => setCompleting(false)} /> : null}
  </div>;
}

function CompleteDialog({ item, onClose }: Readonly<{ item: Item; onClose: () => void }>) {
  const { run, busy } = useRelationship();
  const [result, setResult] = useState("");
  return <Dialog title={item.kind === "MEETING" ? "Concluir reunião" : "Resolver demanda"} onClose={onClose}>
    <p className={styles.muted}>{item.title}</p>
    <label className={styles.field}>{item.kind === "MEETING" ? "O que foi combinado (vai para o histórico)" : "Como foi resolvido"}
      <textarea className={styles.textarea} value={result} onChange={(event) => setResult(event.target.value)} />
    </label>
    <div className={styles.dialogActions}>
      <button type="button" className={styles.button} onClick={onClose}>Cancelar</button>
      <button type="button" className={styles.button} data-variant="primary" disabled={busy} onClick={async () => { if ((await run({ action: "COMPLETE_ITEM", itemId: item.id, result: result || null }, "Concluído.")).ok) onClose(); }}>Concluir</button>
    </div>
  </Dialog>;
}

export function ItemDialog({ item, onClose }: Readonly<{ item: Item; onClose: () => void }>) {
  const { data, run, busy } = useRelationship();
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description ?? "");
  const [assignee, setAssignee] = useState<string | null>(item.assigneeMemberId);
  const [dueAt, setDueAt] = useState(inputDateTime(item.dueAt, data.timeZone));
  const [priority, setPriority] = useState(item.priority ?? "NORMAL");
  const [message, setMessage] = useState(item.messageTemplate ?? "");
  const open = isOpen(item);

  async function save(event: FormEvent) {
    event.preventDefault();
    const payload: Record<string, unknown> = { action: "UPDATE_ITEM", itemId: item.id, title, description: description || null, assigneeMemberId: assignee, dueAt: dueAt || null, messageTemplate: message || null };
    if (item.kind === "DEMAND") payload.priority = priority;
    if ((await run(payload, "Atividade atualizada.")).ok) onClose();
  }

  return <Dialog title="Editar atividade" onClose={onClose}>
    <form className={styles.root} onSubmit={save}>
      <label className={styles.field}>Título<input className={styles.input} value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={300} /></label>
      <div className={styles.formRow}>
        <label className={styles.field}>Responsável<MemberSelect value={assignee} onChange={setAssignee} /></label>
        <label className={styles.field}>Prazo<input type="datetime-local" className={styles.input} value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label>
        {item.kind === "DEMAND" ? <label className={styles.field}>Prioridade<select className={styles.select} value={priority} onChange={(event) => setPriority(event.target.value)}>{priorities.map((value) => <option key={value} value={value}>{priorityLabels[value]}</option>)}</select></label> : null}
      </div>
      <label className={styles.field}>Descrição<textarea className={styles.textarea} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <label className={styles.field}>Mensagem pronta (variáveis: {"{cliente}"}, {"{responsavel}"}, {"{data_integracao}"}, {"{link_formulario}"}, {"{plano_30}"})<textarea className={styles.textarea} value={message} onChange={(event) => setMessage(event.target.value)} /></label>
      <div className={styles.dialogActions}>
        {open ? <button type="button" className={styles.button} disabled={busy} onClick={async () => { if ((await run({ action: "SKIP_ITEM", itemId: item.id, reason: "Não se aplica a este cliente." }, "Atividade pulada.")).ok) onClose(); }}>Não se aplica</button> : null}
        {!item.templateItemKey ? <button type="button" className={styles.button} data-variant="danger" disabled={busy} onClick={async () => { if (window.confirm("Excluir esta atividade?") && (await run({ action: "DELETE_ITEM", itemId: item.id }, "Atividade excluída.")).ok) onClose(); }}>Excluir</button> : null}
        <button type="button" className={styles.button} onClick={onClose}>Cancelar</button>
        <button type="submit" className={styles.button} data-variant="primary" disabled={busy}>Salvar</button>
      </div>
    </form>
  </Dialog>;
}

// ---------------------------------------------------------------------------------------------------------
// Nova atividade, pedido ao cliente ou demanda
// ---------------------------------------------------------------------------------------------------------
export function NewItemDialog({ client, kind: initialKind, onClose }: Readonly<{ client: Client; kind: ItemKind; onClose: () => void }>) {
  const { run, busy } = useRelationship();
  const [kind, setKind] = useState<ItemKind>(initialKind);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assignee, setAssignee] = useState<string | null>(client.ownerMemberId);
  const [dueAt, setDueAt] = useState("");
  const [category, setCategory] = useState<string>("QUESTION");
  const [priority, setPriority] = useState<string>("NORMAL");
  const [channel, setChannel] = useState<string>("WHATSAPP");
  const [requestedBy, setRequestedBy] = useState("");
  const [message, setMessage] = useState("");
  const isDemand = kind === "DEMAND";
  const phase = (journeyPhases as readonly string[]).includes(client.phase) ? client.phase : undefined;

  async function save(event: FormEvent) {
    event.preventDefault();
    const payload: Record<string, unknown> = { action: "ADD_ITEM", relationshipId: client.id, kind, title, description: description || null, assigneeMemberId: assignee, dueAt: dueAt || null, messageTemplate: message || null };
    if (phase) payload.phase = phase;
    if (isDemand) Object.assign(payload, { category, priority, channel, requestedBy: requestedBy || null });
    if ((await run(payload, isDemand ? "Demanda registrada." : "Atividade criada.")).ok) onClose();
  }

  return <Dialog title={isDemand ? `Nova demanda · ${client.name}` : `Nova atividade · ${client.name}`} onClose={onClose}>
    <form className={styles.root} onSubmit={save}>
      <div className={styles.formRow}>
        <label className={styles.field}>Tipo<select className={styles.select} value={kind} onChange={(event) => setKind(event.target.value as ItemKind)}>{(["DO", "ASK_CLIENT", "MEETING", "DELIVERY", "DEMAND"] as const).map((value) => <option key={value} value={value}>{itemKindLabels[value]}</option>)}</select></label>
        <label className={styles.field}>Responsável<MemberSelect value={assignee} onChange={setAssignee} /></label>
        <label className={styles.field}>Prazo {isDemand ? "(vazio = pela prioridade)" : ""}<input type="datetime-local" className={styles.input} value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label>
      </div>
      <label className={styles.field}>{kind === "ASK_CLIENT" ? "O que pedir ao cliente" : isDemand ? "O que o cliente pediu" : "Título"}<input className={styles.input} value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={300} autoFocus /></label>
      {isDemand ? <div className={styles.formRow}>
        <label className={styles.field}>Categoria<select className={styles.select} value={category} onChange={(event) => setCategory(event.target.value)}>{demandCategories.map((value) => <option key={value} value={value}>{demandCategoryLabels[value]}</option>)}</select></label>
        <label className={styles.field}>Prioridade<select className={styles.select} value={priority} onChange={(event) => setPriority(event.target.value)}>{priorities.map((value) => <option key={value} value={value}>{priorityLabels[value]}</option>)}</select></label>
        <label className={styles.field}>Canal<select className={styles.select} value={channel} onChange={(event) => setChannel(event.target.value)}>{demandChannels.map((value) => <option key={value} value={value}>{demandChannelLabels[value]}</option>)}</select></label>
        <label className={styles.field}>Quem pediu<input className={styles.input} value={requestedBy} onChange={(event) => setRequestedBy(event.target.value)} maxLength={160} placeholder="Ex.: chefe de gabinete" /></label>
      </div> : null}
      <label className={styles.field}>Detalhes<textarea className={styles.textarea} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      {kind === "ASK_CLIENT" ? <label className={styles.field}>Mensagem pronta para cobrar no grupo (opcional)<textarea className={styles.textarea} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Oi, {cliente}! ..." /></label> : null}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.button} onClick={onClose}>Cancelar</button>
        <button type="submit" className={styles.button} data-variant="primary" disabled={busy}>Salvar</button>
      </div>
    </form>
  </Dialog>;
}

// ---------------------------------------------------------------------------------------------------------
// Mudar fase (Kanban e ficha)
// ---------------------------------------------------------------------------------------------------------
export function PhaseDialog({ client, target, onClose }: Readonly<{ client: Client; target?: RelationshipPhase; onClose: () => void }>) {
  const { run, busy } = useRelationship();
  const [phase, setPhase] = useState<RelationshipPhase>(target ?? (client.phase as RelationshipPhase));
  const [reason, setReason] = useState("");
  const [endReason, setEndReason] = useState<string>("OTHER");
  const [renewedUntil, setRenewedUntil] = useState("");
  const renewing = client.phase === "RENEWAL" && phase === "ONGOING";

  async function save(event: FormEvent) {
    event.preventDefault();
    const payload: Record<string, unknown> = { action: "CHANGE_PHASE", relationshipId: client.id, phase, reason };
    if (phase === "ENDED") payload.endReason = endReason;
    if (renewing && renewedUntil) payload.renewedUntil = renewedUntil;
    if ((await run(payload, `${client.name} agora está em ${phaseLabels[phase]}.`)).ok) onClose();
  }

  return <Dialog title={`Mudar fase · ${client.name}`} onClose={onClose}>
    <form className={styles.root} onSubmit={save}>
      <p className={styles.muted}>As fases avançam sozinhas quando as atividades obrigatórias são concluídas. Mude à mão só quando precisar (pausa, encerramento, renovação ou correção).</p>
      <label className={styles.field}>Nova fase<select className={styles.select} value={phase} onChange={(event) => setPhase(event.target.value as RelationshipPhase)}>{relationshipPhases.map((value) => <option key={value} value={value}>{phaseLabels[value]}</option>)}</select></label>
      {phase === "ENDED" ? <label className={styles.field}>Motivo do encerramento<select className={styles.select} value={endReason} onChange={(event) => setEndReason(event.target.value)}>{endReasons.map((value) => <option key={value} value={value}>{endReasonLabels[value]}</option>)}</select></label> : null}
      {renewing ? <label className={styles.field}>Renovado até (nova data de fim do contrato)<input type="date" className={styles.input} value={renewedUntil} onChange={(event) => setRenewedUntil(event.target.value)} /></label> : null}
      <label className={styles.field}>Por quê? (vai para o histórico)<input className={styles.input} value={reason} onChange={(event) => setReason(event.target.value)} required maxLength={500} /></label>
      <div className={styles.dialogActions}>
        <button type="button" className={styles.button} onClick={onClose}>Cancelar</button>
        <button type="submit" className={styles.button} data-variant="primary" disabled={busy || phase === client.phase}>Mudar fase</button>
      </div>
    </form>
  </Dialog>;
}

export function HealthDialog({ client, onClose }: Readonly<{ client: Client; onClose: () => void }>) {
  const { run, busy } = useRelationship();
  const [health, setHealth] = useState<Health>((client.suggestedHealth && client.suggestedHealth !== client.health ? client.suggestedHealth : client.health) as Health);
  const [note, setNote] = useState(client.healthNote ?? "");
  return <Dialog title={`Saúde · ${client.name}`} onClose={onClose}>
    {client.suggestedHealth ? <div className={styles.notice} data-kind="info"><span>Sugestão automática: <b>{healthLabels[client.suggestedHealth as Health]}</b>{client.suggestedHealthReasons.length ? `: ${client.suggestedHealthReasons.join("; ")}` : ""}</span></div> : null}
    <div className={styles.filters} role="radiogroup" aria-label="Saúde">
      {healthValues.map((value) => <button key={value} type="button" className={styles.chip} aria-pressed={health === value} onClick={() => setHealth(value)}>{healthLabels[value]}</button>)}
    </div>
    <label className={styles.field}>Observação (o que sustenta a avaliação)<input className={styles.input} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} /></label>
    <div className={styles.dialogActions}>
      <button type="button" className={styles.button} onClick={onClose}>Cancelar</button>
      <button type="button" className={styles.button} data-variant="primary" disabled={busy} onClick={async () => { if ((await run({ action: "SET_HEALTH", relationshipId: client.id, health, note: note || null }, "Saúde registrada.")).ok) onClose(); }}>Salvar</button>
    </div>
  </Dialog>;
}
