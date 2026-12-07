"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";

import { AccessibleDialog } from "@/components/ui/accessible-dialog";
import {
  decisionStatusLabels, decisionStatuses, entityTypeLabels, horizonCodes, horizonLabels, initiativeStatusMeta, initiativeStatuses, kpiSourceLabels, kpiSources, milestoneStatusLabels, milestoneStatuses,
  riskLevelLabels, riskLevels, riskStatusLabels, riskStatuses, triggerStateLabels, triggerStates, type KpiUnit, type RoadmapEntityType,
} from "@/modules/roadmap/domain/roadmap-contracts";

import { ChartLegendKpi, KpiChart } from "./roadmap-charts";
import { show, useDialogs } from "./roadmap-dialogs";
import {
  Badge, dateLabel, dateTimeLabel, formatUnit, HealthBadge, ItemLink, KpiValue, metricText, parseUnitInput, percent, ProgressBar, StatusPill, unitHint, unitInputValue, useRoadmap, useTint,
  type Decision, type Initiative, type Kpi, type Milestone, type Objective, type Risk, type Trigger,
} from "./roadmap-ui";
import styles from "./roadmap.module.css";

type Found =
  | { type: "INITIATIVE"; item: Initiative }
  | { type: "KPI"; item: Kpi }
  | { type: "OBJECTIVE"; item: Objective }
  | { type: "MILESTONE"; item: Milestone }
  | { type: "DECISION"; item: Decision }
  | { type: "RISK"; item: Risk }
  | { type: "TRIGGER"; item: Trigger };

type History = Readonly<{
  events: readonly Readonly<{ id: string; entityLabel: string; entityCode: string | null; action: string; diff: unknown; afterApproval: boolean; by: string; at: string }>[];
  checkins: readonly Readonly<{ id: string; note: string; statusFrom: string | null; statusTo: string | null; progressFrom: number | null; progressTo: number | null; evidenceUrl: string | null; by: string; at: string }>[];
}>;

const actionLabels: Readonly<Record<string, string>> = {
  CREATED: "Criou", UPDATED: "Editou", ARCHIVED: "Arquivou", LINKS_SET: "Mudou vínculos", TASKS_REORDERED: "Reordenou tarefas", CHECKIN: "Check-in", READING: "Leitura lançada",
  REVIEWED: "Revisou", DECIDED: "Decidiu", DECISION_EFFECT: "Efeito de decisão", STATE_SET: "Mudou estado", APPROVED: "Aprovou", SNAPSHOT: "Snapshot", IMPORTED: "Importou",
};

export function RoadmapDrawer() {
  const { openCode, openItem, data, busy } = useRoadmap();
  const found = useMemo<Found | null>(() => {
    if (!openCode) return null;
    const code = openCode.toUpperCase();
    const initiative = data.initiatives.find((item) => item.code.toUpperCase() === code); if (initiative) return { type: "INITIATIVE", item: initiative };
    const kpi = data.kpis.find((item) => item.code.toUpperCase() === code); if (kpi) return { type: "KPI", item: kpi };
    const objective = data.objectives.find((item) => item.code.toUpperCase() === code); if (objective) return { type: "OBJECTIVE", item: objective };
    const milestone = data.milestones.find((item) => item.code.toUpperCase() === code); if (milestone) return { type: "MILESTONE", item: milestone };
    const decision = data.decisions.find((item) => item.code.toUpperCase() === code); if (decision) return { type: "DECISION", item: decision };
    const risk = data.risks.find((item) => item.code.toUpperCase() === code); if (risk) return { type: "RISK", item: risk };
    const trigger = data.triggers.find((item) => item.code.toUpperCase() === code); if (trigger) return { type: "TRIGGER", item: trigger };
    return null;
  }, [openCode, data]);
  if (!openCode) return null;
  const close = () => openItem(null);
  const title = found ? ("title" in found.item ? found.item.title : "label" in found.item ? found.item.label : found.item.front) : "Item não encontrado";
  return <AccessibleDialog backdropClassName={styles.drawerBackdrop ?? ""} busy={busy} className={styles.drawer ?? ""} labelledBy="rm-drawer-title" onDismiss={close}>
    <header className={styles.drawerHeader}>
      <div className={styles.listRow}>
        <span className={styles.subhead}>{found ? `${entityTypeLabels[found.type]} · ${found.item.code}` : openCode}</span>
        <button aria-label="Fechar" className={styles.close} onClick={close} type="button">×</button>
      </div>
      <h2 id="rm-drawer-title">{title}</h2>
      {found ? <HeaderMeta found={found} /> : null}
    </header>
    <div className={styles.drawerBody}>
      {!found ? <p className={styles.muted}>Não achamos {openCode} neste roadmap. Pode ter sido arquivado.</p> : null}
      {found?.type === "INITIATIVE" ? <InitiativeBody item={found.item} /> : null}
      {found?.type === "KPI" ? <KpiBody item={found.item} /> : null}
      {found?.type === "OBJECTIVE" ? <ObjectiveBody item={found.item} /> : null}
      {found?.type === "MILESTONE" ? <MilestoneBody item={found.item} /> : null}
      {found?.type === "DECISION" ? <DecisionBody item={found.item} /> : null}
      {found?.type === "RISK" ? <RiskBody item={found.item} /> : null}
      {found?.type === "TRIGGER" ? <TriggerBody item={found.item} /> : null}
      {found ? <HistorySection entityType={found.type} id={found.item.id} /> : null}
    </div>
  </AccessibleDialog>;
}

function HeaderMeta({ found }: Readonly<{ found: Found }>) {
  const { objective, areaLabel } = useRoadmap();
  if (found.type === "INITIATIVE") {
    const item = found.item;
    return <div className={styles.headerMeta}>
      <StatusPill status={item.status} /><HealthBadge health={item.health} reasons={item.healthReasons} /><Badge>{horizonLabels[item.horizon]}</Badge>
      <Badge>{objective(item.objectiveId)?.code} · {areaLabel(item.area)}</Badge>{item.critical ? <Badge tone="danger">Caminho crítico</Badge> : null}
    </div>;
  }
  if (found.type === "KPI") return <div className={styles.headerMeta}><KpiValue kpi={found.item} /><span className={styles.muted}>meta {formatUnit(found.item.unit, found.item.targetValue)} até {dateLabel(found.item.targetDate)}</span></div>;
  if (found.type === "MILESTONE") return <div className={styles.headerMeta}><Badge tone={found.item.status === "ATINGIDO" ? "success" : found.item.status === "NAO_ATINGIDO" ? "danger" : found.item.status === "PARCIAL" ? "warning" : "neutral"}>{milestoneStatusLabels[found.item.status as keyof typeof milestoneStatusLabels]}</Badge><span>{dateLabel(found.item.date)} · {found.item.daysLeft >= 0 ? `faltam ${found.item.daysLeft} dias` : `${-found.item.daysLeft} dias atrás`}</span></div>;
  if (found.type === "DECISION") return <div className={styles.headerMeta}><Badge tone={found.item.overdue ? "danger" : found.item.status === "DECIDIDA" ? "success" : "neutral"}>{found.item.overdue ? "Atrasada" : decisionStatusLabels[found.item.status as keyof typeof decisionStatusLabels]}</Badge><span>{found.item.ownerLabel ?? "Sem dono"} · prazo {dateLabel(found.item.dueDate)}</span></div>;
  if (found.type === "RISK") return <div className={styles.headerMeta}><Badge tone={found.item.severity === "ALTA" ? "danger" : found.item.severity === "MEDIA" ? "warning" : "neutral"}>Gravidade {riskLevelLabels[found.item.severity as keyof typeof riskLevelLabels]}</Badge><Badge>{riskStatusLabels[found.item.status as keyof typeof riskStatusLabels]}</Badge></div>;
  if (found.type === "TRIGGER") return <div className={styles.headerMeta}><Badge tone={found.item.state === "ACELERAR" ? "success" : found.item.state === "SEGURAR" ? "danger" : "neutral"}>{triggerStateLabels[found.item.state as keyof typeof triggerStateLabels]}</Badge></div>;
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// Formulário de edição genérico: só manda os campos que mudaram (UPDATE com diff no evento).
// ---------------------------------------------------------------------------------------------------------
type Field = Readonly<{ name: string; label: string; type: "text" | "textarea" | "date" | "select" | "number" | "checkbox" | "percent" | "unit"; options?: readonly (readonly [string, string])[]; full?: boolean; unit?: KpiUnit; required?: boolean; hint?: string }>;

function EditForm({ entityType, id, values, fields, label }: Readonly<{ entityType: RoadmapEntityType; id: string; values: Record<string, unknown>; fields: readonly Field[]; label: string }>) {
  const { run, canManage, busy } = useRoadmap();
  const [open, setOpen] = useState(false);
  if (!canManage) return null;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const patch: Record<string, unknown> = {};
    for (const field of fields) {
      const raw = String(form.get(field.name) ?? "").trim();
      let value: unknown;
      if (field.type === "checkbox") value = form.get(field.name) === "on";
      else if (field.type === "number") value = raw === "" ? null : Number(raw);
      else if (field.type === "percent") value = raw === "" ? null : Math.max(0, Math.min(1, Number(raw.replace(",", ".")) / 100));
      else if (field.type === "unit") value = raw === "" ? null : parseUnitInput(field.unit ?? "COUNT", raw);
      else value = raw === "" ? null : raw;
      const current = values[field.name] ?? null;
      if (field.type === "percent" ? Math.round(Number(value ?? -1) * 100) !== Math.round(Number(current ?? -1) * 100) : value !== current) patch[field.name] = value;
    }
    if (!Object.keys(patch).length) { setOpen(false); return; }
    if ((await run({ action: "UPDATE", entityType, id, patch }, `${label} salvo.`)).ok) setOpen(false);
  }
  if (!open) return <button className={styles.button} data-size="sm" onClick={() => setOpen(true)} type="button">Editar</button>;
  return <form className={`${styles.formGrid} ${styles.full}`} onSubmit={save}>
    {fields.map((field) => {
      const value = values[field.name];
      const common = { name: field.name, required: field.required ?? false };
      let input: ReactNode;
      if (field.type === "textarea") input = <textarea {...common} defaultValue={String(value ?? "")} />;
      else if (field.type === "select") input = <select {...common} defaultValue={String(value ?? "")}>{field.required ? null : <option value="">—</option>}{field.options!.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>;
      else if (field.type === "checkbox") return <label className={styles.checkboxLabel} key={field.name}><input defaultChecked={Boolean(value)} name={field.name} type="checkbox" />{field.label}</label>;
      else if (field.type === "percent") input = <input {...common} defaultValue={value === null || value === undefined ? "" : Math.round(Number(value) * 100)} max={100} min={0} type="number" />;
      else if (field.type === "unit") input = <input {...common} defaultValue={unitInputValue(field.unit ?? "COUNT", (value as number | null) ?? null)} inputMode="decimal" />;
      else input = <input {...common} defaultValue={value === null || value === undefined ? "" : String(value)} type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"} />;
      return <label className={field.full || field.type === "textarea" ? styles.full : undefined} key={field.name}>{field.label}{field.hint ? <span className={styles.hint}>{field.hint}</span> : null}{input}</label>;
    })}
    <div className={`${styles.dialogActions} ${styles.full}`}>
      <button className={styles.button} disabled={busy} onClick={() => setOpen(false)} type="button">Cancelar</button>
      <button className={styles.button} data-variant="primary" disabled={busy} type="submit">Salvar</button>
    </div>
  </form>;
}

function Section({ title, action, children }: Readonly<{ title: string; action?: ReactNode; children: ReactNode }>) {
  return <section className={styles.drawerSection}><div className={styles.listRow}><h3>{title}</h3>{action}</div>{children}</section>;
}

function Text({ label, value }: Readonly<{ label: string; value: ReactNode }>) {
  if (value === null || value === undefined || value === "") return null;
  return <div className={styles.small}><span className={styles.muted}>{label}: </span>{value}</div>;
}

function ArchiveButton({ entityType, id, label }: Readonly<{ entityType: RoadmapEntityType; id: string; label: string }>) {
  const { run, canManage, busy, openItem } = useRoadmap();
  if (!canManage) return null;
  return <button className={styles.button} data-size="sm" data-variant="danger" disabled={busy} onClick={async () => {
    if (!window.confirm(`Arquivar ${label}? Ele sai das telas, mas o histórico fica guardado.`)) return;
    if ((await run({ action: "ARCHIVE", entityType, id }, `${label} arquivado.`)).ok) openItem(null);
  }} type="button">Arquivar</button>;
}

/** Vínculos editáveis (multi-seleção com checkboxes). */
function LinksEditor({ kind, id, selected, options, label }: Readonly<{ kind: string; id: string; selected: readonly string[]; options: readonly Readonly<{ id: string; label: string }>[]; label: string }>) {
  const { run, canManage, busy } = useRoadmap();
  const [open, setOpen] = useState(false);
  if (!canManage) return null;
  if (!open) return <button className={styles.button} data-size="sm" onClick={() => setOpen(true)} type="button">Editar vínculos</button>;
  return <form className={`${styles.form} ${styles.full}`} onSubmit={async (event) => {
    event.preventDefault();
    const targetIds = new FormData(event.currentTarget).getAll("target").map(String);
    if ((await run({ action: "SET_LINKS", kind, id, targetIds }, `${label} atualizados.`)).ok) setOpen(false);
  }}>
    <div className={styles.chips}>{options.map((option) => <label className={styles.checkboxLabel} key={option.id}><input defaultChecked={selected.includes(option.id)} name="target" type="checkbox" value={option.id} />{option.label}</label>)}</div>
    <div className={styles.dialogActions}><button className={styles.button} onClick={() => setOpen(false)} type="button">Cancelar</button><button className={styles.button} data-variant="primary" disabled={busy} type="submit">Salvar</button></div>
  </form>;
}

// ---------------------------------------------------------------------------------------------------------
// Iniciativa
// ---------------------------------------------------------------------------------------------------------
function InitiativeBody({ item }: Readonly<{ item: Initiative }>) {
  const { data, kpi, initiative, objective, canManage } = useRoadmap();
  const dialogs = useDialogs();
  const tint = useTint(objective(item.objectiveId)?.color);
  const decisions = data.decisions.filter((decision) => item.decisionIds.includes(decision.id));
  const dependents = data.initiatives.filter((other) => other.dependsOnIds.includes(item.id));
  return <>
    <Section action={canManage ? <button className={styles.button} data-size="sm" data-variant="primary" onClick={() => dialogs({ kind: "checkin", initiative: item })} type="button">Check-in</button> : null} title="Situação">
      <div ref={tint}><ProgressBar bps={item.progressBps} color="var(--tint)" label={`${percent(item.progressBps)} feito`} /></div>
      <div className={styles.listMeta}><span>{percent(item.progressBps)} feito{item.tasksTotal ? ` (${item.tasksDone}/${item.tasksTotal} tarefas)` : ""}</span><span>{dateLabel(item.startDate)} → {dateLabel(item.endDate)}{item.whenLabel ? ` (${item.whenLabel})` : ""}</span><span>Responsável: {item.ownerLabel ?? "—"}</span><span>Prioridade {item.priority}</span><span>Último check-in: {dateTimeLabel(item.lastCheckinAt)}</span></div>
      {(item.health === "RED" || item.health === "YELLOW") && item.healthReasons.length ? <ul className={styles.reasons} data-health={item.health}>{item.healthReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
      {item.blocker ? <p className={`${styles.small} ${styles.overdue}`}>⛔ {item.blocker}</p> : null}
      <Text label="Por quê" value={item.why} />
      <Text label="Onde estamos" value={item.currentState} />
      <Text label="Próximo passo" value={item.nextStep} />
      <Text label="Proposta por" value={item.proposedBy} />
      <Text label="Impacto × esforço" value={item.impact !== null || item.effort !== null ? `${percent((item.impact ?? 0) * 10_000)} × ${percent((item.effort ?? 0) * 10_000)}` : null} />
      <div className={styles.actions}>
        <EditForm entityType="INITIATIVE" fields={[
          { name: "title", label: "Título", type: "text", full: true, required: true },
          { name: "status", label: "Status", type: "select", required: true, options: initiativeStatuses.map((status) => [status, `${initiativeStatusMeta[status].emoji} ${initiativeStatusMeta[status].label}`]) },
          { name: "horizon", label: "Horizonte", type: "select", required: true, options: horizonCodes.map((code) => [code, horizonLabels[code]]) },
          { name: "objectiveId", label: "Objetivo", type: "select", required: true, options: data.objectives.map((entry) => [entry.id, `${entry.code} · ${entry.title}`]) },
          { name: "area", label: "Área", type: "select", required: true, options: data.areas.map((area) => [area.code, area.label]) },
          { name: "startDate", label: "Início", type: "date" }, { name: "endDate", label: "Fim", type: "date" },
          { name: "whenLabel", label: "Quando (texto)", type: "text" }, { name: "ownerLabel", label: "Responsável", type: "text" },
          { name: "priority", label: "Prioridade (1 = maior, 5 = menor)", type: "number", required: true },
          { name: "progressBps", label: "Progresso manual (bps)", type: "number", hint: item.tasksTotal ? "Ignorado: há tarefas." : "10000 = 100%" },
          { name: "impact", label: "Impacto (%)", type: "percent" }, { name: "effort", label: "Esforço (%)", type: "percent" },
          { name: "why", label: "Por quê", type: "textarea" }, { name: "currentState", label: "Onde estamos", type: "textarea" }, { name: "nextStep", label: "Próximo passo", type: "textarea" },
          { name: "blocker", label: "Bloqueio", type: "textarea" }, { name: "critical", label: "Caminho crítico", type: "checkbox" },
        ]} id={item.id} label={item.code} values={{ ...item, progressBps: item.manualProgressBps }} />
        <ArchiveButton entityType="INITIATIVE" id={item.id} label={item.code} />
      </div>
    </Section>
    <Section action={<LinksEditor id={item.id} kind="INITIATIVE_KPIS" label="KPIs" options={data.kpis.map((entry) => ({ id: entry.id, label: `${entry.code} ${entry.label}` }))} selected={item.kpiIds} />} title="Metas que move">
      {item.kpiIds.length ? <ul className={styles.list}>{item.kpiIds.map((id) => { const entry = kpi(id); return entry ? <li key={id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={entry.code} />{entry.label}</span><KpiValue kpi={entry} /></div></li> : null; })}</ul> : <p className={`${styles.muted} ${styles.small}`}>Nenhum KPI ligado.</p>}
    </Section>
    <Section action={<LinksEditor id={item.id} kind="INITIATIVE_DEPENDENCIES" label="Dependências" options={data.initiatives.filter((entry) => entry.id !== item.id).map((entry) => ({ id: entry.id, label: `${entry.code} ${entry.title}` }))} selected={item.dependsOnIds} />} title="Depende de">
      {item.dependsOnIds.length ? <ul className={styles.list}>{item.dependsOnIds.map((id) => { const entry = initiative(id); return entry ? <li key={id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={entry.code} />{entry.title}</span><StatusPill status={entry.status} /></div></li> : null; })}</ul> : <p className={`${styles.muted} ${styles.small}`}>Sem dependências.</p>}
      {dependents.length ? <p className={styles.small}><span className={styles.muted}>Destrava: </span>{dependents.map((entry) => <ItemLink code={entry.code} key={entry.id}>{entry.code} </ItemLink>)}</p> : null}
    </Section>
    {decisions.length ? <Section title="Decisões que travam ou afetam">
      <ul className={styles.list}>{decisions.map((decision) => <li key={decision.id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={decision.code} />{decision.title}</span><Badge tone={decision.overdue ? "danger" : decision.status === "DECIDIDA" ? "success" : "neutral"}>{decision.overdue ? "Atrasada" : decisionStatusLabels[decision.status as keyof typeof decisionStatusLabels]}</Badge></div></li>)}</ul>
    </Section> : null}
    <TasksSection item={item} />
  </>;
}

function TasksSection({ item }: Readonly<{ item: Initiative }>) {
  const { run, canManage, busy } = useRoadmap();
  const [dragging, setDragging] = useState<string | null>(null);
  const reorder = (taskIds: string[]) => run({ action: "REORDER_TASKS", initiativeId: item.id, taskIds }, "Tarefas reordenadas.");
  const move = (from: number, to: number) => { const ids = item.tasks.map((task) => task.id); const [moved] = ids.splice(from, 1); ids.splice(to, 0, moved!); return reorder(ids); };
  return <Section title={`Tarefas (${item.tasksDone}/${item.tasksTotal})`}>
    {item.tasks.length ? <ul className={styles.tasks}>{item.tasks.map((task, index) => <li data-done={task.done} data-dragging={dragging === task.id ? "" : undefined} draggable={canManage} key={task.id}
      onDragOver={(event) => { if (dragging) event.preventDefault(); }} onDragStart={() => setDragging(task.id)} onDragEnd={() => setDragging(null)}
      onDrop={(event) => { event.preventDefault(); const from = item.tasks.findIndex((entry) => entry.id === dragging); setDragging(null); if (from >= 0 && from !== index) void move(from, index); }}>
      <input aria-label={`Concluir ${task.title}`} checked={task.done} disabled={!canManage || busy} onChange={() => void run({ action: "UPDATE", entityType: "TASK", id: task.id, patch: { done: !task.done } }, task.done ? "Tarefa reaberta." : "Tarefa concluída.")} type="checkbox" />
      <span>{task.title}{task.ownerLabel || task.dueDate ? <small className={styles.muted}> · {[task.ownerLabel, dateLabel(task.dueDate)].filter((value) => value && value !== "—").join(" · ")}</small> : null}</span>
      {canManage ? <span className={styles.actions}>
        <button aria-label="Subir" className={styles.button} data-size="sm" disabled={busy || index === 0} onClick={() => void move(index, index - 1)} type="button">↑</button>
        <button aria-label="Descer" className={styles.button} data-size="sm" disabled={busy || index === item.tasks.length - 1} onClick={() => void move(index, index + 1)} type="button">↓</button>
      </span> : <span />}
      {canManage ? <button aria-label={`Arquivar ${task.title}`} className={styles.button} data-size="sm" disabled={busy} onClick={() => void run({ action: "ARCHIVE", entityType: "TASK", id: task.id }, "Tarefa arquivada.")} type="button">×</button> : <span />}
    </li>)}</ul> : <p className={`${styles.muted} ${styles.small}`}>Sem tarefas. Com tarefas, o progresso passa a ser calculado por elas.</p>}
    {canManage ? <form className={styles.filters} onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget, data = new FormData(form);
      const title = String(data.get("title") ?? "").trim(); if (!title) return;
      const payload: Record<string, unknown> = { initiativeId: item.id, title };
      const owner = String(data.get("ownerLabel") ?? "").trim(); if (owner) payload.ownerLabel = owner;
      const due = String(data.get("dueDate") ?? ""); if (due) payload.dueDate = due;
      if ((await run({ action: "CREATE", entityType: "TASK", data: payload }, "Tarefa criada.")).ok) form.reset();
    }}>
      <label>Nova tarefa<input maxLength={300} name="title" required /></label>
      <label>Responsável<input maxLength={160} name="ownerLabel" /></label>
      <label>Prazo<input name="dueDate" type="date" /></label>
      <button className={styles.button} disabled={busy} type="submit">Adicionar</button>
    </form> : null}
  </Section>;
}

// ---------------------------------------------------------------------------------------------------------
// KPI, objetivo, marco, decisão, risco, gatilho
// ---------------------------------------------------------------------------------------------------------
function KpiBody({ item }: Readonly<{ item: Kpi }>) {
  const { data, canManage } = useRoadmap();
  const dialogs = useDialogs();
  const movers = data.initiatives.filter((entry) => entry.kpiIds.includes(item.id));
  return <>
    <Section action={canManage ? <button className={styles.button} data-size="sm" data-variant="primary" onClick={() => dialogs({ kind: "reading", kpi: item })} type="button">Lançar leitura</button> : null} title="Realizado × meta">
      <KpiChart baseline={item.baselineValue} history={item.history} label={`${item.code} realizado contra a meta`} target={item.targetValue} targets={item.targets} unit={item.unit} />
      <ChartLegendKpi />
      <div className={styles.kpiFacts}>
        <span>Atual: <b>{metricText(item.unit, item.current)}</b></span><span>Esperado hoje: <b>{formatUnit(item.unit, item.evaluation.expected)}</b></span>
        <span>Linha de base: <b>{formatUnit(item.unit, item.baselineValue)}</b> ({dateLabel(item.baselineDate)})</span><span>Meta: <b>{formatUnit(item.unit, item.targetValue)}</b> até {dateLabel(item.targetDate)}</span>
        <span>Fonte: <b>{item.sourceLabel}</b></span><span>Período: <b>{item.current.periodLabel ?? "—"}</b></span>
      </div>
      {item.current.note ? <p className={`${styles.hint} ${styles.small}`}>{item.current.note}</p> : null}
      {item.baselineSource ? <Text label="Origem da linha de base" value={item.baselineSource} /> : null}
      <div className={styles.actions}>
        <EditForm entityType="KPI" fields={[
          { name: "label", label: "Meta", type: "text", full: true, required: true },
          { name: "baselineValue", label: `Linha de base (${unitHint[item.unit]})`, type: "unit", unit: item.unit }, { name: "baselineDate", label: "Data da linha de base", type: "date" },
          { name: "targetValue", label: `Meta final (${unitHint[item.unit]})`, type: "unit", unit: item.unit }, { name: "targetDate", label: "Data da meta", type: "date" },
          { name: "source", label: "Fonte", type: "select", required: true, options: kpiSources.map((source) => [source, kpiSourceLabels[source]]) },
          { name: "sourceRef", label: "Referência da fonte", type: "text", hint: "Linha do MAPA (newContracts), razão (a/b) ou chave do indicador." },
          { name: "baselineSource", label: "Origem da linha de base", type: "textarea" }, { name: "featured", label: "Destaque no Mapa", type: "checkbox" },
        ]} id={item.id} label={item.code} values={item} />
        <ArchiveButton entityType="KPI" id={item.id} label={item.code} />
      </div>
    </Section>
    <Section title={`Leituras (${item.readings.length})`}>
      {item.readings.length ? <ul className={styles.list}>{[...item.readings].reverse().map((reading, index) => <li key={index}><div className={styles.listRow}><b>{formatUnit(item.unit, reading.value)}</b><span className={styles.muted}>{reading.periodLabel ?? dateLabel(reading.measuredAt)}{reading.source ? ` · ${reading.source}` : ""}</span></div>{reading.note ? <span className={styles.small}>{reading.note}</span> : null}{reading.evidenceUrl ? <a className={styles.small} href={reading.evidenceUrl} rel="noreferrer" target="_blank">Evidência</a> : null}</li>)}</ul> : <p className={`${styles.muted} ${styles.small}`}>{item.source === "MANUAL" ? "Sem leitura lançada: o valor aparece como Indisponível até a primeira leitura." : "Lido do CRM automaticamente."}</p>}
    </Section>
    <Section title="Iniciativas que movem esta meta">
      {movers.length ? <ul className={styles.list}>{movers.map((entry) => <li key={entry.id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={entry.code} />{entry.title}</span><StatusPill compact status={entry.status} /></div></li>)}</ul> : <p className={`${styles.muted} ${styles.small}`}>Nenhuma iniciativa ligada.</p>}
    </Section>
  </>;
}

function ObjectiveBody({ item }: Readonly<{ item: Objective }>) {
  const { data, kpi } = useRoadmap();
  const own = data.initiatives.filter((entry) => entry.objectiveId === item.id);
  return <>
    <Section title="Objetivo">
      <Text label="Problema" value={item.problem} />
      <Text label="Dono" value={item.ownerLabel} />
      <div className={styles.listMeta}><span>{percent(item.progressBps)} feito</span><span>{item.initiativeCount} iniciativas</span>{item.nextMilestone ? <span>Próximo marco: {item.nextMilestone.code} em {item.nextMilestone.daysLeft} dias</span> : null}</div>
      <div className={styles.actions}>
        <EditForm entityType="OBJECTIVE" fields={[
          { name: "title", label: "Título", type: "text", full: true, required: true }, { name: "emoji", label: "Emoji", type: "text" }, { name: "color", label: "Cor (#RRGGBB)", type: "text", required: true },
          { name: "ownerLabel", label: "Dono", type: "text" }, { name: "problem", label: "Problema", type: "textarea" },
        ]} id={item.id} label={item.code} values={item} />
      </div>
    </Section>
    <Section title="Metas (KPIs)"><ul className={styles.list}>{item.kpiIds.map((id) => { const entry = kpi(id); return entry ? <li key={id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={entry.code} />{entry.label}</span><KpiValue kpi={entry} /></div></li> : null; })}</ul></Section>
    <Section title="Iniciativas"><ul className={styles.list}>{own.map((entry) => <li key={entry.id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={entry.code} />{entry.title}</span><span className={styles.actions}><StatusPill compact status={entry.status} /><HealthBadge compact health={entry.health} /></span></div></li>)}</ul></Section>
  </>;
}

function MilestoneBody({ item }: Readonly<{ item: Milestone }>) {
  const { canManage } = useRoadmap();
  const dialogs = useDialogs();
  return <Section action={canManage ? <button className={styles.button} data-size="sm" data-variant="primary" onClick={() => dialogs({ kind: "review", milestone: item })} type="button">Revisar marco</button> : null} title="Critérios">
    <ul className={styles.criteria}>{item.criteria.map((criterion) => <li key={criterion.id}><span className={styles.check} data-met={String(criterion.met)}>{criterion.met === true ? "✓" : criterion.met === false ? "✗" : "?"}</span><span>{criterion.text}{criterion.kpiCode ? <> · <ItemLink code={criterion.kpiCode} /></> : null}{criterion.auto ? <span className={styles.tag}>automático</span> : null}{criterion.metNote ? <small className={styles.muted}> · {criterion.metNote}</small> : null}</span></li>)}</ul>
    <Text label="Se não bater" value={item.ifMissed} />
    <Text label="Revisão" value={item.reviewNote ? `${item.reviewNote} (${dateTimeLabel(item.reviewedAt)})` : null} />
    <div className={styles.actions}>
      <EditForm entityType="MILESTONE" fields={[
        { name: "title", label: "Marco", type: "text", full: true, required: true }, { name: "date", label: "Data", type: "date", required: true },
        { name: "status", label: "Status", type: "select", required: true, options: milestoneStatuses.map((status) => [status, milestoneStatusLabels[status]]) }, { name: "ifMissed", label: "Se não bater", type: "textarea" },
      ]} id={item.id} label={item.code} values={item} />
      <ArchiveButton entityType="MILESTONE" id={item.id} label={item.code} />
    </div>
  </Section>;
}

function DecisionBody({ item }: Readonly<{ item: Decision }>) {
  const { data, initiative, canManage } = useRoadmap();
  const dialogs = useDialogs();
  return <>
    <Section action={canManage && item.status === "ABERTA" ? <button className={styles.button} data-size="sm" data-variant="primary" onClick={() => dialogs({ kind: "decide", decision: item })} type="button">Registrar decisão</button> : null} title="Decisão">
      <Text label="Quem decide" value={item.ownerLabel} /><Text label="Prazo" value={dateLabel(item.dueDate)} /><Text label="Resultado" value={item.outcome} /><Text label="Decidida em" value={item.decidedAt ? dateTimeLabel(item.decidedAt) : null} />
      <div className={styles.actions}>
        <EditForm entityType="DECISION" fields={[
          { name: "title", label: "Decisão", type: "textarea", required: true }, { name: "ownerLabel", label: "Quem decide", type: "text" }, { name: "dueDate", label: "Prazo", type: "date" },
          { name: "status", label: "Status", type: "select", required: true, options: decisionStatuses.map((status) => [status, decisionStatusLabels[status]]) }, { name: "outcome", label: "Resultado", type: "textarea" },
        ]} id={item.id} label={item.code} values={item} />
        <ArchiveButton entityType="DECISION" id={item.id} label={item.code} />
      </div>
    </Section>
    <Section action={<LinksEditor id={item.id} kind="DECISION_INITIATIVES" label="Iniciativas" options={data.initiatives.map((entry) => ({ id: entry.id, label: `${entry.code} ${entry.title}` }))} selected={item.initiativeIds} />} title="Iniciativas afetadas">
      {item.initiativeIds.length ? <ul className={styles.list}>{item.initiativeIds.map((id) => { const entry = initiative(id); return entry ? <li key={id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={entry.code} />{entry.title}</span><StatusPill compact status={entry.status} /></div></li> : null; })}</ul> : <p className={`${styles.muted} ${styles.small}`}>Nenhuma.</p>}
    </Section>
  </>;
}

function RiskBody({ item }: Readonly<{ item: Risk }>) {
  const { data, objective } = useRoadmap();
  return <Section title="Risco">
    <Text label="Probabilidade" value={item.likelihood ? riskLevelLabels[item.likelihood as keyof typeof riskLevelLabels] : null} />
    <Text label="Mitigação" value={item.mitigation} />
    <Text label="Objetivos" value={item.objectiveIds.map((id) => objective(id)?.code).filter(Boolean).join(", ")} />
    <div className={styles.actions}>
      <EditForm entityType="RISK" fields={[
        { name: "title", label: "Risco", type: "textarea", required: true },
        { name: "severity", label: "Gravidade", type: "select", required: true, options: riskLevels.map((level) => [level, riskLevelLabels[level]]) },
        { name: "likelihood", label: "Probabilidade", type: "select", options: riskLevels.map((level) => [level, riskLevelLabels[level]]) },
        { name: "status", label: "Status", type: "select", required: true, options: riskStatuses.map((status) => [status, riskStatusLabels[status]]) }, { name: "mitigation", label: "Mitigação", type: "textarea" },
      ]} id={item.id} label={item.code} values={item} />
      <LinksEditor id={item.id} kind="RISK_OBJECTIVES" label="Objetivos" options={data.objectives.map((entry) => ({ id: entry.id, label: `${entry.code} ${entry.title}` }))} selected={item.objectiveIds} />
      <ArchiveButton entityType="RISK" id={item.id} label={item.code} />
    </div>
  </Section>;
}

function TriggerBody({ item }: Readonly<{ item: Trigger }>) {
  const { kpi, canManage, data } = useRoadmap();
  const dialogs = useDialogs();
  return <Section action={canManage ? <button className={styles.button} data-size="sm" data-variant="primary" onClick={() => dialogs({ kind: "trigger", trigger: item })} type="button">Mudar estado</button> : null} title="Gatilho">
    <Text label="Acelerar se" value={item.accelerateRule} /><Text label="Segurar se" value={item.holdRule} /><Text label="Estado" value={`${triggerStateLabels[item.state as keyof typeof triggerStateLabels]}${item.stateNote ? ` — ${item.stateNote}` : ""}`} />
    {item.kpiIds.length ? <ul className={styles.list}>{item.kpiIds.map((id) => { const entry = kpi(id); return entry ? <li key={id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={entry.code} />{entry.label}</span><KpiValue kpi={entry} /></div></li> : null; })}</ul> : null}
    <div className={styles.actions}>
      <EditForm entityType="TRIGGER" fields={[
        { name: "front", label: "Frente", type: "text", required: true, full: true }, { name: "accelerateRule", label: "Acelerar se", type: "textarea" }, { name: "holdRule", label: "Segurar se", type: "textarea" },
        { name: "state", label: "Estado", type: "select", required: true, options: triggerStates.map((state) => [state, triggerStateLabels[state]]) },
      ]} id={item.id} label={item.code} values={item} />
      <LinksEditor id={item.id} kind="TRIGGER_KPIS" label="KPIs" options={data.kpis.map((entry) => ({ id: entry.id, label: `${entry.code} ${entry.label}` }))} selected={item.kpiIds} />
    </div>
  </Section>;
}

// ---------------------------------------------------------------------------------------------------------
// Histórico (eventos com diff) e check-ins
// ---------------------------------------------------------------------------------------------------------
function HistorySection({ entityType, id }: Readonly<{ entityType: RoadmapEntityType; id: string }>) {
  const { data, refreshKey } = useRoadmap();
  const requestKey = `${data.roadmap.id}:${entityType}:${id}:${refreshKey}`;
  const [loaded, setLoaded] = useState<{ key: string; history: History | null; error: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/roadmap/item?roadmapId=${data.roadmap.id}&type=${entityType}&id=${id}`, { cache: "no-store" })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("falha")))
      .then((body: { result: History }) => { if (alive) setLoaded({ key: requestKey, history: body.result, error: false }); })
      .catch(() => { if (alive) setLoaded({ key: requestKey, history: null, error: true }); });
    return () => { alive = false; };
  }, [data.roadmap.id, entityType, id, requestKey]);
  const current = loaded?.key === requestKey ? loaded : null;
  const history = current?.history ?? (loaded?.history && loaded.key.startsWith(`${data.roadmap.id}:${entityType}:${id}:`) ? loaded.history : null);
  const error = current?.error ?? false;
  return <>
    {entityType === "INITIATIVE" ? <Section title="Check-ins">
      {history?.checkins.length ? <ul className={styles.timeline}>{history.checkins.map((checkin) => <li key={checkin.id}>
        <small>{dateTimeLabel(checkin.at)} · {checkin.by}</small>
        <span>{checkin.note}</span>
        {checkin.statusTo && checkin.statusTo !== checkin.statusFrom ? <small>Status: {label(checkin.statusFrom)} → {label(checkin.statusTo)}</small> : null}
        {checkin.progressTo !== null && checkin.progressTo !== checkin.progressFrom ? <small>Progresso: {percent(checkin.progressFrom)} → {percent(checkin.progressTo)}</small> : null}
        {checkin.evidenceUrl ? <a className={styles.small} href={checkin.evidenceUrl} rel="noreferrer" target="_blank">Evidência</a> : null}
      </li>)}</ul> : <p className={`${styles.muted} ${styles.small}`}>{history ? "Nenhum check-in ainda." : error ? "Não foi possível carregar." : "Carregando…"}</p>}
    </Section> : null}
    <Section title="Histórico">
      {history?.events.length ? <ul className={styles.timeline}>{history.events.map((event) => <li key={event.id}>
        <small>{dateTimeLabel(event.at)} · {event.by}{event.afterApproval ? " · depois da aprovação" : ""}</small>
        <span><b>{actionLabels[event.action] ?? event.action}</b> {event.entityLabel} {event.entityCode ?? ""}</span>
        <Diff diff={event.diff} />
      </li>)}</ul> : <p className={`${styles.muted} ${styles.small}`}>{history ? "Sem eventos." : error ? "Não foi possível carregar." : "Carregando…"}</p>}
    </Section>
  </>;
}

function label(status: string | null) { return status && status in initiativeStatusMeta ? initiativeStatusMeta[status as keyof typeof initiativeStatusMeta].label : status ?? "—"; }

function Diff({ diff }: Readonly<{ diff: unknown }>) {
  if (!diff || typeof diff !== "object") return null;
  const entries = Object.entries(diff as Record<string, unknown>).filter(([, value]) => value && typeof value === "object" && ("before" in (value as object) || "after" in (value as object)));
  if (!entries.length) return null;
  return <ul className={styles.diff}>{entries.slice(0, 12).map(([field, value]) => { const change = value as { before?: unknown; after?: unknown }; return <li key={field}><b>{field}:</b> <del>{show(change.before)}</del> → <ins>{show(change.after)}</ins></li>; })}</ul>;
}
