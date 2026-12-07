"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";

import { AccessibleDialog } from "@/components/ui/accessible-dialog";
import {
  decisionStatusLabels, horizonCodes, horizonLabels, initiativeStatusMeta, initiativeStatuses, kpiSourceLabels, kpiSources, kpiUnits, milestoneStatusLabels, milestoneStatuses,
  riskLevelLabels, riskLevels, triggerStateLabels, triggerStates, type HorizonCode, type InitiativeStatus,
} from "@/modules/roadmap/domain/roadmap-contracts";

import { dateTimeLabel, key, parseUnitInput, percent, unitHint, useRoadmap, type Decision, type Initiative, type Kpi, type Milestone, type Trigger } from "./roadmap-ui";
import styles from "./roadmap.module.css";

export type DialogState =
  | { kind: "checkin"; initiative: Initiative; statusTo?: InitiativeStatus }
  | { kind: "reading"; kpi: Kpi }
  | { kind: "review"; milestone: Milestone }
  | { kind: "decide"; decision: Decision }
  | { kind: "trigger"; trigger: Trigger }
  | { kind: "approve" }
  | { kind: "snapshot" }
  | { kind: "compare" }
  | { kind: "import" }
  | { kind: "create"; entityType: "INITIATIVE" | "DECISION" | "RISK" | "MILESTONE" | "KPI"; defaults?: Record<string, unknown> }
  | null;

const DialogContext = createContext<(state: DialogState) => void>(() => undefined);
export const useDialogs = () => useContext(DialogContext);

export function DialogsProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [state, setState] = useState<DialogState>(null);
  const close = () => setState(null);
  return <DialogContext.Provider value={setState}>
    {children}
    {state?.kind === "checkin" ? <CheckinDialog initiative={state.initiative} onClose={close} statusTo={state.statusTo} /> : null}
    {state?.kind === "reading" ? <ReadingDialog kpi={state.kpi} onClose={close} /> : null}
    {state?.kind === "review" ? <ReviewDialog milestone={state.milestone} onClose={close} /> : null}
    {state?.kind === "decide" ? <DecideDialog decision={state.decision} onClose={close} /> : null}
    {state?.kind === "trigger" ? <TriggerDialog onClose={close} trigger={state.trigger} /> : null}
    {state?.kind === "approve" ? <ApproveDialog onClose={close} /> : null}
    {state?.kind === "snapshot" ? <SnapshotDialog onClose={close} /> : null}
    {state?.kind === "compare" ? <CompareDialog onClose={close} /> : null}
    {state?.kind === "import" ? <ImportDialog onClose={close} /> : null}
    {state?.kind === "create" ? <CreateDialog defaults={state.defaults ?? {}} entityType={state.entityType} onClose={close} /> : null}
  </DialogContext.Provider>;
}

function Shell({ id, title, description, onClose, onSubmit, submitLabel, wide = false, children, danger = false }: Readonly<{
  id: string; title: string; description?: ReactNode; onClose: () => void; onSubmit?: (form: FormData) => Promise<boolean> | boolean; submitLabel?: string; wide?: boolean; children: ReactNode; danger?: boolean;
}>) {
  const { busy } = useRoadmap();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSubmit) return;
    if (await onSubmit(new FormData(event.currentTarget))) onClose();
  }
  return <AccessibleDialog busy={busy} className={`${styles.dialog} ${wide ? styles.dialogWide : ""}`} labelledBy={`${id}-title`} onDismiss={onClose}>
    <form className={styles.form} onSubmit={submit}>
      <div><h2 id={`${id}-title`}>{title}</h2>{description ? <p className={`${styles.hint} ${styles.small}`}>{description}</p> : null}</div>
      {children}
      <div className={styles.dialogActions}>
        <button className={styles.button} disabled={busy} onClick={onClose} type="button">{onSubmit ? "Cancelar" : "Fechar"}</button>
        {onSubmit ? <button className={styles.button} data-variant={danger ? "danger" : "primary"} disabled={busy} type="submit">{busy ? "Salvando…" : submitLabel ?? "Salvar"}</button> : null}
      </div>
    </form>
  </AccessibleDialog>;
}

const str = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const opt = (value: string) => value ? value : undefined;

function CheckinDialog({ initiative, statusTo, onClose }: Readonly<{ initiative: Initiative; statusTo?: InitiativeStatus | undefined; onClose: () => void }>) {
  const { run } = useRoadmap();
  const [status, setStatus] = useState<InitiativeStatus>(statusTo ?? initiative.status);
  return <Shell description={`${initiative.code} · ${initiative.title}`} id="rm-checkin" onClose={onClose} submitLabel="Registrar check-in" title="Check-in"
    onSubmit={async (form) => {
      const progress = str(form, "progress");
      const payload: Record<string, unknown> = { action: "CHECKIN", initiativeId: initiative.id, note: str(form, "note") };
      if (status !== initiative.status) payload.statusTo = status;
      if (progress !== "" && Math.round(Number(progress) * 100) !== initiative.manualProgressBps && initiative.tasksTotal === 0) payload.progressTo = Math.max(0, Math.min(10_000, Math.round(Number(progress) * 100)));
      const blocker = str(form, "blocker"); if (status === "BLOQUEADO" || blocker !== (initiative.blocker ?? "")) payload.blocker = blocker || null;
      const next = str(form, "nextStep"); if (next !== (initiative.nextStep ?? "")) payload.nextStep = next || null;
      const evidence = opt(str(form, "evidenceUrl")); if (evidence) payload.evidenceUrl = evidence;
      return (await run(payload, `Check-in de ${initiative.code} registrado.`)).ok;
    }}>
    <label>O que aconteceu desde o último check-in?<textarea maxLength={2000} name="note" required /></label>
    <div className={styles.formGrid}>
      <label>Status<select onChange={(event) => setStatus(event.target.value as InitiativeStatus)} value={status}>{initiativeStatuses.map((item) => <option key={item} value={item}>{initiativeStatusMeta[item].emoji} {initiativeStatusMeta[item].label}</option>)}</select></label>
      <label>Progresso (%){initiative.tasksTotal ? <span className={styles.hint}>Calculado pelas tarefas ({initiative.tasksDone}/{initiative.tasksTotal}).</span> : null}
        <input defaultValue={initiative.manualProgressBps / 100} disabled={initiative.tasksTotal > 0} max={100} min={0} name="progress" step={5} type="number" /></label>
    </div>
    {status === "BLOQUEADO" || initiative.blocker ? <label>O que bloqueia{status === "BLOQUEADO" ? " (obrigatório)" : ""}<textarea defaultValue={initiative.blocker ?? ""} maxLength={2000} name="blocker" required={status === "BLOQUEADO"} /></label> : null}
    <label>Próximo passo<textarea defaultValue={initiative.nextStep ?? ""} maxLength={2000} name="nextStep" /></label>
    <label>Evidência (link, opcional)<input name="evidenceUrl" placeholder="https://" type="url" /></label>
  </Shell>;
}

function ReadingDialog({ kpi, onClose }: Readonly<{ kpi: Kpi; onClose: () => void }>) {
  const { run, data } = useRoadmap();
  return <Shell description={`${kpi.code} · ${kpi.label}`} id="rm-reading" onClose={onClose} submitLabel="Lançar leitura" title="Lançar leitura"
    onSubmit={async (form) => {
      const value = parseUnitInput(kpi.unit, str(form, "value"));
      if (value === null) return false;
      const payload: Record<string, unknown> = { action: "ADD_READING", kpiId: kpi.id, value, measuredAt: str(form, "measuredAt") };
      for (const name of ["periodLabel", "source", "note", "evidenceUrl"]) { const value = opt(str(form, name)); if (value) payload[name] = value; }
      return (await run(payload, `Leitura de ${kpi.code} lançada.`)).ok;
    }}>
    <div className={styles.formGrid}>
      <label>Valor <span className={styles.hint}>({unitHint[kpi.unit]})</span><input inputMode="decimal" name="value" required /></label>
      <label>Medido em<input defaultValue={data.today} name="measuredAt" required type="date" /></label>
      <label>Período (opcional)<input maxLength={60} name="periodLabel" placeholder="ex.: dez/26" /></label>
      <label>Fonte (opcional)<input maxLength={200} name="source" placeholder="ex.: planilha do CS" /></label>
    </div>
    <label>Observação<textarea maxLength={1000} name="note" /></label>
    <label>Evidência (link, opcional)<input name="evidenceUrl" placeholder="https://" type="url" /></label>
    <p className={styles.hint}>Leituras não se editam nem se apagam: se errar, lance outra leitura corrigida (a última vale).</p>
  </Shell>;
}

function ReviewDialog({ milestone, onClose }: Readonly<{ milestone: Milestone; onClose: () => void }>) {
  const { run } = useRoadmap();
  return <Shell description={`${milestone.code} · ${milestone.title}`} id="rm-review" onClose={onClose} submitLabel="Salvar revisão" title="Revisar marco" wide
    onSubmit={async (form) => {
      const criteria = milestone.criteria.map((criterion) => {
        const raw = str(form, `c-${criterion.id}`);
        return { id: criterion.id, met: raw === "true" ? true : raw === "false" ? false : null, metNote: str(form, `n-${criterion.id}`) || null };
      });
      return (await run({ action: "REVIEW_MILESTONE", milestoneId: milestone.id, status: str(form, "status"), reviewNote: str(form, "reviewNote"), criteria }, `Marco ${milestone.code} revisado.`)).ok;
    }}>
    <label>Resultado<select defaultValue={milestone.status === "PENDENTE" ? "ATINGIDO" : milestone.status} name="status">{milestoneStatuses.map((item) => <option key={item} value={item}>{milestoneStatusLabels[item]}</option>)}</select></label>
    <fieldset className={styles.form}>
      <legend className={styles.subhead}>Critérios</legend>
      {milestone.criteria.map((criterion) => <div className={styles.formGrid} key={criterion.id}>
        <label className={styles.full}>{criterion.text}{criterion.auto ? <span className={styles.hint}>Avaliado pelo KPI {criterion.kpiCode}: {criterion.met ? "atingido" : "não atingido"}. Marque só se quiser registrar a revisão manual.</span> : null}
          <select defaultValue={criterion.manualMet === null ? "" : String(criterion.manualMet)} name={`c-${criterion.id}`}><option value="">Sem marcação</option><option value="true">Atingido</option><option value="false">Não atingido</option></select></label>
        <label className={styles.full}>Nota do critério<input defaultValue={criterion.metNote ?? ""} maxLength={1000} name={`n-${criterion.id}`} /></label>
      </div>)}
    </fieldset>
    <label>Nota da revisão<textarea defaultValue={milestone.reviewNote ?? ""} maxLength={2000} name="reviewNote" required /></label>
    {milestone.ifMissed ? <p className={styles.hint}>Se não bater: {milestone.ifMissed}</p> : null}
  </Shell>;
}

function DecideDialog({ decision, onClose }: Readonly<{ decision: Decision; onClose: () => void }>) {
  const { run, initiative } = useRoadmap();
  const linked = decision.initiativeIds.map((id) => initiative(id)).filter((item): item is Initiative => Boolean(item));
  return <Shell description={`${decision.code} · ${decision.title}`} id="rm-decide" onClose={onClose} submitLabel="Registrar decisão" title="Registrar decisão" wide
    onSubmit={async (form) => {
      const effects = linked.flatMap((item) => {
        const status = str(form, `s-${item.id}`), horizon = str(form, `h-${item.id}`);
        const effect: Record<string, unknown> = { initiativeId: item.id };
        if (status && status !== item.status) effect.status = status;
        if (horizon && horizon !== item.horizon) effect.horizon = horizon;
        if (status === "BLOQUEADO") effect.blocker = item.blocker ?? `Decisão ${decision.code}`;
        if (status && status !== "BLOQUEADO" && item.status === "BLOQUEADO") effect.blocker = null;
        return Object.keys(effect).length > 1 ? [effect] : [];
      });
      return (await run({ action: "DECIDE", decisionId: decision.id, status: str(form, "status"), outcome: str(form, "outcome"), effects }, `Decisão ${decision.code} registrada.`)).ok;
    }}>
    <div className={styles.formGrid}>
      <label>Resultado<select defaultValue="DECIDIDA" name="status"><option value="DECIDIDA">{decisionStatusLabels.DECIDIDA}</option><option value="CANCELADA">{decisionStatusLabels.CANCELADA}</option></select></label>
    </div>
    <label>O que foi decidido<textarea maxLength={2000} name="outcome" required /></label>
    {linked.length ? <fieldset className={styles.form}>
      <legend className={styles.subhead}>Efeito nas iniciativas ligadas (opcional)</legend>
      {linked.map((item) => <div className={styles.formGrid} key={item.id}>
        <label>{item.code} · {item.title}<select defaultValue={item.status} name={`s-${item.id}`}>{initiativeStatuses.map((status) => <option key={status} value={status}>{initiativeStatusMeta[status].emoji} {initiativeStatusMeta[status].label}</option>)}</select></label>
        <label>Horizonte<select defaultValue={item.horizon} name={`h-${item.id}`}>{horizonCodes.map((code) => <option key={code} value={code}>{horizonLabels[code]}</option>)}</select></label>
      </div>)}
    </fieldset> : null}
  </Shell>;
}

function TriggerDialog({ trigger, onClose }: Readonly<{ trigger: Trigger; onClose: () => void }>) {
  const { run } = useRoadmap();
  return <Shell description={trigger.front} id="rm-trigger" onClose={onClose} submitLabel="Salvar estado" title={`Gatilho ${trigger.code}`}
    onSubmit={async (form) => (await run({ action: "SET_TRIGGER_STATE", triggerId: trigger.id, state: str(form, "state"), stateNote: str(form, "stateNote") }, `Gatilho ${trigger.code} atualizado.`)).ok}>
    {trigger.accelerateRule ? <p className={styles.small}><b>Acelerar se:</b> {trigger.accelerateRule}</p> : null}
    {trigger.holdRule ? <p className={styles.small}><b>Segurar se:</b> {trigger.holdRule}</p> : null}
    <label>Estado<select defaultValue={trigger.state} name="state">{triggerStates.map((item) => <option key={item} value={item}>{triggerStateLabels[item]}</option>)}</select></label>
    <label>Por quê (o que os números mostram)<textarea defaultValue={trigger.stateNote ?? ""} maxLength={1000} name="stateNote" required /></label>
  </Shell>;
}

function ApproveDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const { run, data } = useRoadmap();
  return <Shell description="Aprovar congela uma foto desta versão. O roadmap continua editável; mudanças depois da aprovação ficam marcadas e dá pra comparar." id="rm-approve" onClose={onClose} submitLabel="Aprovar roadmap" title={`Aprovar ${data.roadmap.title}`}
    onSubmit={async (form) => (await run({ action: "APPROVE", ...(str(form, "note") ? { note: str(form, "note") } : {}) }, "Roadmap aprovado.")).ok}>
    <label>Observação (opcional)<textarea maxLength={1000} name="note" /></label>
  </Shell>;
}

function SnapshotDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const { run, data } = useRoadmap();
  return <Shell description="Guarda uma foto do roadmap como está agora, para comparar depois." id="rm-snapshot" onClose={onClose} submitLabel="Congelar" title="Congelar snapshot"
    onSubmit={async (form) => (await run({ action: "SNAPSHOT", label: str(form, "label") }, "Snapshot salvo.")).ok}>
    <label>Nome<input defaultValue={`Foto de ${data.today.split("-").reverse().join("/")}`} maxLength={120} name="label" required /></label>
  </Shell>;
}

type Change = Readonly<{ collection: string; code: string; change: "ADDED" | "REMOVED" | "CHANGED"; fields: readonly Readonly<{ field: string; before: unknown; after: unknown }>[] }>;
const collectionLabels: Readonly<Record<string, string>> = { roadmap: "Roadmap", objectives: "Objetivo", kpis: "Meta (KPI)", initiatives: "Iniciativa", milestones: "Marco", decisions: "Decisão", risks: "Risco", triggers: "Gatilho", areas: "Área", horizons: "Horizonte" };
function CompareDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const { data } = useRoadmap();
  const [snapshotId, setSnapshotId] = useState(data.snapshots[0]?.id ?? "");
  const [result, setResult] = useState<{ changes: unknown; snapshot: { label: string; takenAt: string } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function load(id: string) {
    setSnapshotId(id); setResult(null); setError(null);
    if (!id) return;
    const response = await fetch(`/api/roadmap/compare?roadmapId=${data.roadmap.id}&snapshotId=${id}`, { cache: "no-store" });
    const body = await response.json().catch(() => null) as { result?: typeof result; error?: { message?: string } } | null;
    if (!response.ok || !body?.result) { setError(body?.error?.message ?? "Não foi possível comparar."); return; }
    setResult(body.result);
  }
  const changes = Array.isArray(result?.changes) ? result.changes as Change[] : [];
  return <Shell description="Compare o roadmap de hoje com uma foto anterior (aprovação, mensal ou manual)." id="rm-compare" onClose={onClose} title="Comparar com snapshot" wide>
    <label>Snapshot<select onChange={(event) => void load(event.target.value)} value={snapshotId}>
      <option value="">Escolha…</option>
      {data.snapshots.map((item) => <option key={item.id} value={item.id}>{item.label} · {dateTimeLabel(item.takenAt)}</option>)}
    </select></label>
    {!result && snapshotId && !error ? <button className={styles.button} onClick={() => void load(snapshotId)} type="button">Comparar</button> : null}
    {error ? <p className={styles.overdue}>{error}</p> : null}
    {result ? changes.length ? <ul className={styles.list}>{changes.map((change, index) => <li key={index}>
      <div className={styles.listTitle}><b>{change.code}</b><span className={styles.muted}>{collectionLabels[change.collection] ?? change.collection}</span><span className={styles.badge} data-tone={change.change === "ADDED" ? "success" : change.change === "REMOVED" ? "danger" : "info"}>{change.change === "ADDED" ? "Novo" : change.change === "REMOVED" ? "Removido" : "Mudou"}</span></div>
      {change.fields.length ? <ul className={styles.diff}>{change.fields.map((item) => <li key={item.field}><b>{item.field}:</b> <del>{show(item.before)}</del> → <ins>{show(item.after)}</ins></li>)}</ul> : null}
    </li>)}</ul> : <p className={styles.muted}>Nada mudou desde essa foto.</p> : null}
  </Shell>;
}

export function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function ImportDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const { run, setNotice } = useRoadmap();
  const router = useRouter();
  return <Shell description="Cria uma nova versão em rascunho a partir de um JSON exportado (mesmo formato do Anexo A). A versão atual não muda." id="rm-import" onClose={onClose} submitLabel="Importar como nova versão" title="Importar JSON"
    onSubmit={async (form) => {
      const file = form.get("file");
      if (!(file instanceof File) || !file.size) return false;
      if (file.size > 900_000) { setNotice({ kind: "error", message: "Arquivo grande demais (máx. 900 KB)." }); return false; }
      let document: unknown;
      try { document = JSON.parse(await file.text()); } catch { setNotice({ kind: "error", message: "O arquivo não é um JSON válido." }); return false; }
      const payload = document && typeof document === "object" && "document" in document ? (document as { document: unknown }).document : document;
      const result = await run({ action: "IMPORT", idempotencyKey: `import-${key()}`, document: payload }, "Nova versão importada em rascunho.");
      if (result.ok && result.result?.version) router.push(`/financeiro/estrategia?key=${encodeURIComponent(String((payload as { key?: string }).key ?? ""))}&version=${String(result.result.version)}`);
      return result.ok;
    }}>
    <label>Arquivo JSON<input accept="application/json,.json" name="file" required type="file" /></label>
  </Shell>;
}

const createTitles = { INITIATIVE: "Nova iniciativa", DECISION: "Nova decisão", RISK: "Novo risco", MILESTONE: "Novo marco", KPI: "Nova meta (KPI)" } as const;
function CreateDialog({ entityType, defaults, onClose }: Readonly<{ entityType: keyof typeof createTitles; defaults: Record<string, unknown>; onClose: () => void }>) {
  const { run, data, openItem } = useRoadmap();
  const objectives = data.objectives;
  return <Shell id="rm-create" onClose={onClose} submitLabel="Criar" title={createTitles[entityType]} wide
    onSubmit={async (form) => {
      const values: Record<string, unknown> = { ...defaults };
      for (const [name, value] of form.entries()) { const text = String(value).trim(); if (text) values[name] = text; }
      if (entityType === "INITIATIVE") { values.priority = Number(values.priority ?? 3); values.critical = form.get("critical") === "on"; }
      if (entityType === "KPI") {
        const unit = String(values.unit) as Kpi["unit"];
        for (const field of ["baselineValue", "targetValue"]) if (typeof values[field] === "string") values[field] = parseUnitInput(unit, values[field] as string);
      }
      const result = await run({ action: "CREATE", entityType, data: values }, `${createTitles[entityType]} criada.`);
      if (result.ok && typeof result.result?.code === "string") openItem(result.result.code);
      return result.ok;
    }}>
    {entityType === "INITIATIVE" ? <div className={styles.formGrid}>
      <label className={styles.full}>Título<input maxLength={300} name="title" required /></label>
      <label>Objetivo<select defaultValue={String(defaults.objectiveId ?? objectives[0]?.id ?? "")} name="objectiveId" required>{objectives.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.title}</option>)}</select></label>
      <label>Área<select defaultValue={String(defaults.area ?? data.areas[0]?.code ?? "")} name="area" required>{data.areas.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select></label>
      <label>Status<select defaultValue={String(defaults.status ?? "DO_ZERO")} name="status">{initiativeStatuses.map((item) => <option key={item} value={item}>{initiativeStatusMeta[item].emoji} {initiativeStatusMeta[item].label}</option>)}</select></label>
      <label>Horizonte<select defaultValue={String(defaults.horizon ?? "PROXIMO") as HorizonCode} name="horizon">{horizonCodes.map((item) => <option key={item} value={item}>{horizonLabels[item]}</option>)}</select></label>
      <label>Início<input name="startDate" type="date" /></label>
      <label>Fim<input name="endDate" type="date" /></label>
      <label>Responsável<input maxLength={160} name="ownerLabel" /></label>
      <label>Prioridade (1 = maior)<select defaultValue="3" name="priority">{[1, 2, 3, 4, 5].map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label className={styles.full}>Por quê<textarea maxLength={2000} name="why" /></label>
      <label className={styles.full}>Próximo passo<textarea maxLength={2000} name="nextStep" /></label>
      <label className={styles.checkboxLabel}><input name="critical" type="checkbox" />Caminho crítico</label>
    </div> : null}
    {entityType === "DECISION" ? <div className={styles.formGrid}>
      <label className={styles.full}>O que precisa ser decidido<textarea maxLength={600} name="title" required /></label>
      <label>Quem decide<input maxLength={160} name="ownerLabel" /></label>
      <label>Prazo<input name="dueDate" type="date" /></label>
    </div> : null}
    {entityType === "RISK" ? <div className={styles.formGrid}>
      <label className={styles.full}>Risco<textarea maxLength={600} name="title" required /></label>
      <label>Gravidade<select defaultValue="MEDIA" name="severity">{riskLevels.map((item) => <option key={item} value={item}>{riskLevelLabels[item]}</option>)}</select></label>
      <label>Probabilidade<select defaultValue="MEDIA" name="likelihood">{riskLevels.map((item) => <option key={item} value={item}>{riskLevelLabels[item]}</option>)}</select></label>
      <label className={styles.full}>Mitigação<textarea maxLength={2000} name="mitigation" /></label>
    </div> : null}
    {entityType === "MILESTONE" ? <div className={styles.formGrid}>
      <label className={styles.full}>Marco<input maxLength={300} name="title" required /></label>
      <label>Data<input name="date" required type="date" /></label>
      <label className={styles.full}>Se não bater<textarea maxLength={1000} name="ifMissed" /></label>
    </div> : null}
    {entityType === "KPI" ? <div className={styles.formGrid}>
      <label className={styles.full}>Meta<input maxLength={200} name="label" required /></label>
      <label>Objetivo<select defaultValue={String(defaults.objectiveId ?? objectives[0]?.id ?? "")} name="objectiveId">{objectives.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.title}</option>)}</select></label>
      <label>Unidade<select defaultValue="COUNT" name="unit">{kpiUnits.map((item) => <option key={item} value={item}>{unitHint[item]}</option>)}</select></label>
      <label>Direção<select defaultValue="UP" name="direction"><option value="UP">Quanto maior, melhor</option><option value="DOWN">Quanto menor, melhor</option></select></label>
      <label>Fonte<select defaultValue="MANUAL" name="source">{kpiSources.map((item) => <option key={item} value={item}>{kpiSourceLabels[item]}</option>)}</select></label>
      <label>Linha de base<input inputMode="decimal" name="baselineValue" /></label>
      <label>Meta final<input inputMode="decimal" name="targetValue" /></label>
      <label>Data da meta<input name="targetDate" type="date" /></label>
    </div> : null}
    <p className={styles.hint}>O código (T52, D-09…) é gerado sozinho. Progresso atual: {percent(0)}.</p>
  </Shell>;
}
