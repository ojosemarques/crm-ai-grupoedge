"use client";

import { useState, type FormEvent } from "react";

import { anchorLabels, anchors, itemKindLabels, journeyPhases, phaseLabels, recurrenceLabels, recurrences, type FormQuestion, type JourneyPhase } from "@/modules/relationship/domain/relationship-rules";

import { Dialog } from "./relationship-items";
import type { Template } from "./relationship-types";
import { Badge, MemberSelect, dateText, styles, useRelationship } from "./relationship-ui";

export function SettingsView() {
  const { data } = useRelationship();
  if (!data.permissions.templates) return <section className={styles.panel}><p className={styles.empty}>Só a gestão pode alterar as configurações do Relacionamento.</p></section>;
  return <>
    {data.pendingImports.length ? <ImportPanel /> : null}
    <GeneralPanel />
    <TemplatePanel />
    <FormPanel />
  </>;
}

// ---------------------------------------------------------------------------------------------------------
// Importar clientes já vendidos
// ---------------------------------------------------------------------------------------------------------
type ImportRow = { accountId: string; include: boolean; phase: JourneyPhase; ownerMemberId: string | null; integrationAt: string };

function ImportPanel() {
  const { data, run, busy } = useRelationship();
  const [rows, setRows] = useState<ImportRow[]>(() => data.pendingImports.map((entry) => ({ accountId: entry.accountId, include: true, phase: "ONGOING", ownerMemberId: data.settings.defaultOwnerMemberId, integrationAt: "" })));
  const update = (index: number, patch: Partial<ImportRow>) => setRows((current) => current.map((row, position) => position === index ? { ...row, ...patch } : row));
  const selected = rows.filter((row) => row.include);
  async function submit() {
    if (!selected.length) return;
    await run({ action: "IMPORT_CLIENTS", entries: selected.map((row) => ({ accountId: row.accountId, phase: row.phase, ownerMemberId: row.ownerMemberId, integrationAt: row.integrationAt || null })) }, `${selected.length} cliente(s) importado(s). As atividades das fases anteriores foram ignoradas.`);
  }
  return <section className={styles.panel}>
    <div className={styles.panelHeader}><h2>Clientes vendidos fora do quadro ({rows.length})</h2><button type="button" className={styles.button} data-variant="primary" disabled={busy || !selected.length} onClick={() => void submit()}>Importar {selected.length}</button></div>
    <p className={styles.muted}>Vendas ganhas antes do Relacionamento existir. Escolha em que fase cada cliente está hoje: o sistema cria só as atividades daquela fase em diante. Novas vendas entram sozinhas em Boas-vindas.</p>
    <div className={styles.tableWrap}><table className={styles.table} style={{ minWidth: 760 }}>
      <thead><tr><th>Importar</th><th>Cliente</th><th>Venda</th><th>Fase atual</th><th>Data do D0 (se já houve)</th><th>Dono</th></tr></thead>
      <tbody>{rows.map((row, index) => {
        const entry = data.pendingImports[index]!;
        return <tr key={row.accountId}>
          <td><input type="checkbox" className={styles.check} checked={row.include} onChange={(event) => update(index, { include: event.target.checked })} aria-label={`Importar ${entry.accountName}`} /></td>
          <td>{entry.accountName}</td>
          <td>{dateText(entry.closedAt, data.timeZone, true)}</td>
          <td><select className={styles.select} value={row.phase} onChange={(event) => update(index, { phase: event.target.value as JourneyPhase })}>{journeyPhases.map((phase) => <option key={phase} value={phase}>{phaseLabels[phase]}</option>)}</select></td>
          <td><input type="date" className={styles.input} value={row.integrationAt} onChange={(event) => update(index, { integrationAt: event.target.value })} /></td>
          <td><MemberSelect value={row.ownerMemberId} onChange={(value) => update(index, { ownerMemberId: value })} /></td>
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}

// ---------------------------------------------------------------------------------------------------------
// Geral
// ---------------------------------------------------------------------------------------------------------
function GeneralPanel() {
  const { data, run, busy } = useRelationship();
  const [owner, setOwner] = useState(data.settings.defaultOwnerMemberId);
  const [automations, setAutomations] = useState(data.settings.automationsEnabled);
  const [weekly, setWeekly] = useState(data.settings.weeklyReportEnabled);
  const [minutes, setMinutes] = useState(String(data.settings.minutesSavedPerAiAction));
  const [slack, setSlack] = useState(data.settings.slackChannel ?? "");
  async function save(event: FormEvent) {
    event.preventDefault();
    await run({ action: "SAVE_SETTINGS", defaultOwnerMemberId: owner, automationsEnabled: automations, weeklyReportEnabled: weekly, minutesSavedPerAiAction: Math.max(0, Math.min(120, Number(minutes) || 0)), slackChannel: slack || null }, "Configurações salvas.");
  }
  return <form className={styles.panel} onSubmit={save}>
    <h2>Geral</h2>
    <div className={styles.formRow}>
      <label className={styles.field}>Dono padrão dos novos clientes (CS)<MemberSelect value={owner} onChange={setOwner} /></label>
      <label className={styles.field}>Minutos economizados por ação da IA (relatório)<input type="number" min={0} max={120} className={styles.input} value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label>
      <label className={styles.field}>Canal do Slack para o resumo diário<input className={styles.input} value={slack} onChange={(event) => setSlack(event.target.value)} placeholder="#clientes" /></label>
    </div>
    <label className={styles.chip}><input type="checkbox" checked={automations} onChange={(event) => setAutomations(event.target.checked)} /> Automações ligadas (cobranças ao cliente, alertas de atraso, saúde sugerida, recorrências)</label>
    <label className={styles.chip}><input type="checkbox" checked={weekly} onChange={(event) => setWeekly(event.target.checked)} /> Gerar o rascunho do relatório toda sexta às 8h</label>
    <div className={styles.filters}>
      <Badge tone={data.settings.slackConfigured ? "success" : "warning"}>Slack {data.settings.slackConfigured ? "conectado" : "não conectado"}</Badge>
      <Badge tone={data.settings.usageConfigured ? "success" : "warning"}>Uso do app {data.settings.usageConfigured ? "conectado" : "não conectado"}</Badge>
      <span className={`${styles.small} ${styles.muted}`}>Vendas ganhas a partir de {dateText(data.settings.autoCreateSince, data.timeZone, true)} entram sozinhas no quadro.</span>
    </div>
    <div className={styles.dialogActions}><button type="submit" className={styles.button} data-variant="primary" disabled={busy}>Salvar</button></div>
  </form>;
}

// ---------------------------------------------------------------------------------------------------------
// Template da jornada
// ---------------------------------------------------------------------------------------------------------
function TemplatePanel() {
  const { data, run, busy } = useRelationship();
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  return <section className={styles.panel}>
    <div className={styles.panelHeader}>
      <h2>Atividades padrão da jornada</h2>
      <div className={styles.filters}>
        <button type="button" className={styles.button} disabled={busy} onClick={() => { if (window.confirm("Aplicar o template atual aos clientes existentes? Cria só o que falta (nada é apagado nem duplicado).")) void run({ action: "APPLY_TEMPLATE_TO_EXISTING" }, "Template aplicado aos clientes."); }}>Aplicar aos clientes existentes</button>
        <button type="button" className={styles.button} data-variant="primary" onClick={() => setEditing("new")}>+ Atividade padrão</button>
      </div>
    </div>
    <p className={styles.muted}>Toda venda nova recebe estas atividades. O prazo conta a partir da venda (V0), da integração (D0) ou do fim do contrato (R). Mudanças valem para clientes novos; use “Aplicar” para os atuais.</p>
    {journeyPhases.map((phase) => {
      const list = data.templates.filter((template) => template.phase === phase);
      return <div key={phase} className={styles.phaseSection} data-phase={phase}>
        <h3><span className={styles.phaseDot} />{phaseLabels[phase]} <span className={styles.muted}>{list.length}</span></h3>
        {list.map((template) => <div key={template.id} className={styles.item}>
          <span className={styles.phaseDot} />
          <div className={styles.itemTitle}>{template.title}</div>
          <div className={styles.itemActions}><button type="button" className={styles.button} data-size="sm" onClick={() => setEditing(template)}>Editar</button></div>
          <div className={styles.itemMeta}>
            <span>{itemKindLabels[template.kind as keyof typeof itemKindLabels]}</span>
            <span>{offsetText(template)}</span>
            {template.recurrence !== "NONE" ? <span>↻ {recurrenceLabels[template.recurrence as keyof typeof recurrenceLabels]}</span> : null}
            <span>{template.defaultAssignee === "SELLER" ? "vendedor" : "dono da conta"}</span>
            {template.required ? <Badge tone="info">obrigatória</Badge> : null}
            {template.messageTemplate ? <span>💬 mensagem pronta</span> : null}
          </div>
        </div>)}
      </div>;
    })}
    {editing ? <TemplateDialog template={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
  </section>;
}

function offsetText(template: Pick<Template, "anchor" | "offsetDays">) {
  const letter = template.anchor === "SALE" ? "V" : template.anchor === "INTEGRATION" ? "D" : "R";
  return template.offsetDays === 0 ? `${letter}0` : `${letter}${template.offsetDays > 0 ? "+" : ""}${template.offsetDays}`;
}

function TemplateDialog({ template, onClose }: Readonly<{ template: Template | null; onClose: () => void }>) {
  const { run, busy } = useRelationship();
  const [form, setForm] = useState({
    phase: (template?.phase ?? "WELCOME") as JourneyPhase, kind: template?.kind ?? "DO", title: template?.title ?? "", description: template?.description ?? "",
    anchor: template?.anchor ?? "SALE", offsetDays: String(template?.offsetDays ?? 0), required: template?.required ?? true,
    defaultAssignee: template?.defaultAssignee ?? "OWNER", recurrence: template?.recurrence ?? "NONE", messageTemplate: template?.messageTemplate ?? "",
  });
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));
  async function save(event: FormEvent) {
    event.preventDefault();
    const payload = { action: "SAVE_TEMPLATE_ITEM", ...(template ? { id: template.id, position: template.position } : {}), phase: form.phase, kind: form.kind, title: form.title, description: form.description || null, anchor: form.anchor, offsetDays: Number(form.offsetDays) || 0, required: form.required, defaultAssignee: form.defaultAssignee, recurrence: form.recurrence, messageTemplate: form.messageTemplate || null };
    if ((await run(payload, "Atividade padrão salva.")).ok) onClose();
  }
  return <Dialog title={template ? "Editar atividade padrão" : "Nova atividade padrão"} onClose={onClose}>
    <form className={styles.root} onSubmit={save}>
      <label className={styles.field}>Título<input className={styles.input} value={form.title} onChange={(event) => set({ title: event.target.value })} required maxLength={300} /></label>
      <div className={styles.formRow}>
        <label className={styles.field}>Fase<select className={styles.select} value={form.phase} onChange={(event) => set({ phase: event.target.value as JourneyPhase })}>{journeyPhases.map((phase) => <option key={phase} value={phase}>{phaseLabels[phase]}</option>)}</select></label>
        <label className={styles.field}>Tipo<select className={styles.select} value={form.kind} onChange={(event) => set({ kind: event.target.value })}>{(["DO", "ASK_CLIENT", "MEETING", "DELIVERY"] as const).map((kind) => <option key={kind} value={kind}>{itemKindLabels[kind]}</option>)}</select></label>
        <label className={styles.field}>Responsável<select className={styles.select} value={form.defaultAssignee} onChange={(event) => set({ defaultAssignee: event.target.value })}><option value="OWNER">Dono da conta</option><option value="SELLER">Vendedor</option></select></label>
      </div>
      <div className={styles.formRow}>
        <label className={styles.field}>Conta a partir de<select className={styles.select} value={form.anchor} onChange={(event) => set({ anchor: event.target.value })}>{anchors.map((anchor) => <option key={anchor} value={anchor}>{anchorLabels[anchor]}</option>)}</select></label>
        <label className={styles.field}>Dias (negativo = antes)<input type="number" className={styles.input} value={form.offsetDays} onChange={(event) => set({ offsetDays: event.target.value })} /></label>
        <label className={styles.field}>Repetição<select className={styles.select} value={form.recurrence} onChange={(event) => set({ recurrence: event.target.value })}>{recurrences.map((value) => <option key={value} value={value}>{recurrenceLabels[value]}</option>)}</select></label>
      </div>
      <label className={styles.chip}><input type="checkbox" checked={form.required} onChange={(event) => set({ required: event.target.checked })} /> Obrigatória para avançar de fase</label>
      <label className={styles.field}>Descrição<textarea className={styles.textarea} value={form.description} onChange={(event) => set({ description: event.target.value })} /></label>
      <label className={styles.field}>Mensagem pronta para o grupo ({"{cliente}"}, {"{responsavel}"}, {"{vendedor}"}, {"{data_integracao}"}, {"{link_formulario}"}, {"{plano_30}"}, {"{plano_60}"}, {"{plano_90}"})<textarea className={styles.textarea} value={form.messageTemplate} onChange={(event) => set({ messageTemplate: event.target.value })} /></label>
      <div className={styles.dialogActions}>
        {template ? <button type="button" className={styles.button} data-variant="danger" disabled={busy} onClick={async () => { if (window.confirm("Arquivar esta atividade padrão? Clientes atuais não são afetados.") && (await run({ action: "ARCHIVE_TEMPLATE_ITEM", id: template.id }, "Atividade padrão arquivada.")).ok) onClose(); }}>Arquivar</button> : null}
        <button type="button" className={styles.button} onClick={onClose}>Cancelar</button>
        <button type="submit" className={styles.button} data-variant="primary" disabled={busy}>Salvar</button>
      </div>
    </form>
  </Dialog>;
}

// ---------------------------------------------------------------------------------------------------------
// Formulário de onboarding
// ---------------------------------------------------------------------------------------------------------
type EditableQuestion = { id: string; label: string; type: FormQuestion["type"]; required: boolean; options: string; help: string };

function FormPanel() {
  const { data, run, busy } = useRelationship();
  const [title, setTitle] = useState(data.settings.formTitle);
  const [intro, setIntro] = useState(data.settings.formIntro ?? "");
  const [questions, setQuestions] = useState<EditableQuestion[]>(() => data.settings.formQuestions.map((question) => ({ id: question.id, label: question.label, type: question.type, required: question.required, options: (question.options ?? []).join("\n"), help: question.help ?? "" })));
  const update = (index: number, patch: Partial<EditableQuestion>) => setQuestions((current) => current.map((question, position) => position === index ? { ...question, ...patch } : question));
  const move = (index: number, delta: number) => setQuestions((current) => { const next = [...current]; const target = index + delta; if (target < 0 || target >= next.length) return current; [next[index], next[target]] = [next[target]!, next[index]!]; return next; });
  async function save() {
    const ids = new Set<string>();
    const payload = questions.filter((question) => question.label.trim()).map((question, index) => {
      let id = question.id || `q${index + 1}`;
      while (ids.has(id)) id = `${id}_${index}`;
      ids.add(id);
      return { id, label: question.label.trim(), type: question.type, required: question.required, ...(question.type === "SELECT" ? { options: question.options.split("\n").map((option) => option.trim()).filter(Boolean) } : {}), help: question.help.trim() || null };
    });
    await run({ action: "SAVE_SETTINGS", formTitle: title, formIntro: intro || null, formQuestions: payload }, "Formulário salvo.");
  }
  return <section className={styles.panel}>
    <div className={styles.panelHeader}><h2>Formulário de onboarding</h2><button type="button" className={styles.button} data-variant="primary" disabled={busy} onClick={() => void save()}>Salvar formulário</button></div>
    <p className={styles.muted}>É o formulário que o cliente responde por link (sem login) logo depois da venda. Gere o link na ficha do cliente, aba Formulário.</p>
    <label className={styles.field}>Título<input className={styles.input} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} /></label>
    <label className={styles.field}>Texto de abertura<textarea className={styles.textarea} value={intro} onChange={(event) => setIntro(event.target.value)} /></label>
    {questions.map((question, index) => <div key={index} className={styles.update}>
      <div className={styles.formRow}>
        <label className={styles.field} style={{ flex: "3 1 280px" }}>Pergunta {index + 1}<input className={styles.input} value={question.label} onChange={(event) => update(index, { label: event.target.value })} maxLength={300} /></label>
        <label className={styles.field}>Tipo<select className={styles.select} value={question.type} onChange={(event) => update(index, { type: event.target.value as FormQuestion["type"] })}><option value="TEXT">Texto curto</option><option value="TEXTAREA">Texto longo</option><option value="SELECT">Escolha</option><option value="DATE">Data</option></select></label>
        <label className={styles.chip}><input type="checkbox" checked={question.required} onChange={(event) => update(index, { required: event.target.checked })} /> Obrigatória</label>
        <button type="button" className={styles.button} data-size="sm" onClick={() => move(index, -1)} aria-label="Subir">↑</button>
        <button type="button" className={styles.button} data-size="sm" onClick={() => move(index, 1)} aria-label="Descer">↓</button>
        <button type="button" className={styles.button} data-size="sm" data-variant="danger" onClick={() => setQuestions((current) => current.filter((_, position) => position !== index))}>Remover</button>
      </div>
      {question.type === "SELECT" ? <label className={styles.field}>Opções (uma por linha)<textarea className={styles.textarea} value={question.options} onChange={(event) => update(index, { options: event.target.value })} /></label> : null}
      <label className={styles.field}>Ajuda (opcional)<input className={styles.input} value={question.help} onChange={(event) => update(index, { help: event.target.value })} maxLength={300} /></label>
    </div>)}
    <div><button type="button" className={styles.button} onClick={() => setQuestions((current) => [...current, { id: `q${Date.now().toString(36)}`, label: "", type: "TEXT", required: false, options: "", help: "" }])}>+ Pergunta</button></div>
  </section>;
}
