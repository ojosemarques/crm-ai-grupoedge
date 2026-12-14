"use client";

import { useEffect, useMemo, useState } from "react";

import { journeyPhases, phaseDescriptions, phaseLabels, type ItemKind } from "@/modules/relationship/domain/relationship-rules";
import { valueMetricKeys, valueMetricLabels, type ValueMetrics } from "@/modules/relationship/domain/weekly-report";

import { Dialog, HealthDialog, ItemRow, NewItemDialog, PhaseDialog } from "./relationship-items";
import type { Client, Detail, Item, Report } from "./relationship-types";
import { Badge, HealthBadge, MemberSelect, PhaseBadge, dLabel, dateText, dateTimeText, daysSince, inputDate, inputDateTime, integer, isOpen, money, styles, useRelationship } from "./relationship-ui";

type Tab = "atividades" | "demandas" | "historico" | "plano" | "uso" | "relatorios" | "formulario";
const tabs: ReadonlyArray<readonly [Tab, string]> = [
  ["atividades", "Atividades"], ["demandas", "Pedidos e demandas"], ["historico", "Histórico"], ["plano", "Plano 30/60/90"],
  ["uso", "Uso do app"], ["relatorios", "Relatórios"], ["formulario", "Formulário"],
];

/** Ficha do cliente: tudo sobre um cliente, aberta por ?cliente=<id>. */
export function ClientDrawer({ client }: Readonly<{ client: Client }>) {
  const { data, openClient } = useRelationship();
  const [tab, setTab] = useState<Tab>("atividades");
  const items = useMemo(() => data.items.filter((item) => item.relationshipId === client.id), [data.items, client.id]);
  const detail = data.detail?.relationshipId === client.id ? data.detail : null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !document.querySelector("[role=dialog][aria-modal=true]")) openClient(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openClient]);

  return <>
    <div className={styles.drawerBackdrop} onClick={() => openClient(null)} aria-hidden="true" />
    <aside className={styles.drawer} role="dialog" aria-label={`Ficha de ${client.name}`}>
      <DrawerHeader client={client} />
      <nav className={styles.drawerTabs} aria-label="Seções da ficha">
        {tabs.map(([key, label]) => <button key={key} type="button" aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>
          {label}{key === "demandas" && client.openDemandCount + client.openClientPendingCount > 0 ? ` (${client.openDemandCount + client.openClientPendingCount})` : ""}
        </button>)}
      </nav>
      <div className={styles.drawerBody}>
        {tab === "atividades" ? <ActivitiesTab client={client} items={items} /> : null}
        {tab === "demandas" ? <DemandsTab client={client} items={items} /> : null}
        {tab === "historico" ? <HistoryTab client={client} detail={detail} /> : null}
        {tab === "plano" ? <PlanTab client={client} /> : null}
        {tab === "uso" ? <UsageTab client={client} /> : null}
        {tab === "relatorios" ? <ReportsTab client={client} reports={detail?.reports ?? data.reports.filter((report) => report.relationshipId === client.id)} /> : null}
        {tab === "formulario" ? <FormTab client={client} detail={detail} /> : null}
      </div>
    </aside>
  </>;
}

function DrawerHeader({ client }: Readonly<{ client: Client }>) {
  const { data, run, busy, openClient } = useRelationship();
  const [dialog, setDialog] = useState<"phase" | "health" | null>(null);
  const integration = inputDateTime(client.integrationAt, data.timeZone);
  const renewal = inputDate(client.renewalAt, data.timeZone);
  const canManage = data.permissions.manage;
  const d = dLabel(client, data);


  return <header className={styles.drawerHeader}>
    <div className={styles.drawerTitle}>
      <div>
        <h2>{client.name}</h2>
        <div className={styles.filters}>
          <PhaseBadge phase={client.phase} />
          {client.stepLabel ? <span className={styles.muted}>{client.stepLabel}</span> : null}
          {d ? <Badge tone="info" title="Dias desde a integração (D0)">{d}</Badge> : null}
          <HealthBadge health={client.health} suggested={client.suggestedHealth} reasons={client.suggestedHealthReasons} />
          <a className={styles.button} data-size="sm" href={`/contas/${client.accountId}`}>Abrir conta</a>
        </div>
      </div>
      <button type="button" className={styles.close} aria-label="Fechar ficha" onClick={() => openClient(null)}>×</button>
    </div>
    {client.nextItemTitle ? <div className={styles.notice} data-kind={client.overdueCount ? "error" : "info"}>
      <span><b>Próximo passo:</b> {client.nextItemTitle}{client.nextItemDueAt ? ` · ${dateTimeText(client.nextItemDueAt, data.timeZone)}` : ""}</span>
    </div> : null}
    <div className={styles.facts}>
      <label className={styles.fact}>Dono da conta
        {canManage ? <MemberSelect value={client.ownerMemberId} onChange={(value) => void run({ action: "UPDATE_RELATIONSHIP", relationshipId: client.id, ownerMemberId: value }, "Dono atualizado.")} /> : <span>{client.ownerName ?? "—"}</span>}
      </label>
      <div className={styles.fact}>Vendedor<span>{client.sellerName ?? "—"}</span></div>
      <div className={styles.fact}>Venda<span>{dateText(client.saleAt, data.timeZone, true)} ({daysSince(client.saleAt, data)} dias)</span></div>
      <label className={styles.fact}>Integração (D0)
        {canManage && !client.integratedAt ? <CommitInput key={integration} type="datetime-local" initial={integration} onCommit={(value) => void run({ action: "SET_INTEGRATION", relationshipId: client.id, integrationAt: value || null }, "Integração marcada. Prazos recalculados a partir do D0.")} /> : <span>{client.integratedAt ? `feita ${dateText(client.integratedAt, data.timeZone, true)}` : client.integrationAt ? dateTimeText(client.integrationAt, data.timeZone) : "a marcar"}</span>}
      </label>
      <label className={styles.fact}>Grupo de WhatsApp
        {canManage ? <CommitInput key={client.whatsappGroupName ?? ""} type="text" placeholder="Nome do grupo" initial={client.whatsappGroupName ?? ""} onCommit={(value) => void run({ action: "UPDATE_RELATIONSHIP", relationshipId: client.id, whatsappGroupName: value || null })} /> : <span>{client.whatsappGroupName ?? "—"}</span>}
      </label>
      <label className={styles.fact}>Fim do contrato
        {canManage ? <CommitInput key={renewal} type="date" initial={renewal} onCommit={(value) => void run({ action: "UPDATE_RELATIONSHIP", relationshipId: client.id, renewalAt: value || null }, "Data de renovação atualizada.")} /> : <span>{dateText(client.renewalAt, data.timeZone, true)}</span>}
      </label>
      {client.mrrCents !== null ? <div className={styles.fact}>Mensalidade<span>{client.mrrCents ? money.format(client.mrrCents / 100) : "—"}</span></div> : null}
    </div>
    {canManage ? <div className={styles.filters}>
      {!client.integratedAt && (client.phase === "WELCOME" || client.phase === "INTEGRATION") ? <button type="button" className={styles.button} data-variant="primary" disabled={busy} onClick={() => { if (window.confirm("Marcar a integração (D0) como feita? As tarefas de boas-vindas e integração em aberto serão concluídas e o cliente entra em Adoção.")) void run({ action: "MARK_INTEGRATED", relationshipId: client.id }, "Integração concluída. Cliente em Adoção."); }}>Integração feita (D0)</button> : null}
      <button type="button" className={styles.button} onClick={() => setDialog("health")}>Avaliar saúde</button>
      <button type="button" className={styles.button} onClick={() => setDialog("phase")}>Mudar fase</button>
    </div> : null}
    {dialog === "phase" ? <PhaseDialog client={client} onClose={() => setDialog(null)} /> : null}
    {dialog === "health" ? <HealthDialog client={client} onClose={() => setDialog(null)} /> : null}
  </header>;
}

/** Campo que salva ao sair (blur); remonta quando o valor salvo muda (key). */
function CommitInput({ initial, type, placeholder, onCommit }: Readonly<{ initial: string; type: "text" | "date" | "datetime-local"; placeholder?: string; onCommit: (value: string) => void }>) {
  const [value, setValue] = useState(initial);
  return <input type={type} className={styles.input} value={value} placeholder={placeholder} onChange={(event) => setValue(event.target.value)} onBlur={() => { if (value.trim() !== initial) onCommit(value.trim()); }} />;
}

function sortItems(items: readonly Item[]) {
  return [...items].sort((left, right) => (left.dueAt ?? "9999").localeCompare(right.dueAt ?? "9999") || left.position - right.position);
}

function ActivitiesTab({ client, items }: Readonly<{ client: Client; items: readonly Item[] }>) {
  const { data } = useRelationship();
  const [adding, setAdding] = useState<ItemKind | null>(null);
  const [showDone, setShowDone] = useState(false);
  const work = items.filter((item) => item.kind !== "DEMAND");
  const phases = [...journeyPhases].filter((phase) => work.some((item) => item.phase === phase));
  return <>
    <div className={styles.panelHeader}>
      <p className={styles.muted}>{client.progressDone} de {client.progressTotal} atividades obrigatórias da fase concluídas.</p>
      <div className={styles.filters}>
        <label className={styles.chip}><input type="checkbox" checked={showDone} onChange={(event) => setShowDone(event.target.checked)} /> Mostrar concluídas</label>
        {data.permissions.manage ? <>
          <button type="button" className={styles.button} onClick={() => setAdding("ASK_CLIENT")}>+ Pedir ao cliente</button>
          <button type="button" className={styles.button} data-variant="primary" onClick={() => setAdding("DO")}>+ Atividade</button>
        </> : null}
      </div>
    </div>
    {phases.length === 0 ? <p className={styles.empty}>Nenhuma atividade ainda.</p> : null}
    {phases.map((phase) => {
      const list = sortItems(work.filter((item) => item.phase === phase && (showDone || isOpen(item))));
      const total = work.filter((item) => item.phase === phase).length;
      const done = work.filter((item) => item.phase === phase && !isOpen(item)).length;
      return <section key={phase} className={styles.phaseSection} data-phase={phase}>
        <h3><span className={styles.phaseDot} />{phaseLabels[phase]} <span className={styles.muted}>{done}/{total}</span>{phase === client.phase ? <Badge tone="info">fase atual</Badge> : null}</h3>
        <p className={`${styles.muted} ${styles.small}`}>{phaseDescriptions[phase]}</p>
        {list.length ? list.map((item) => <ItemRow key={item.id} item={item} client={client} />) : <p className={`${styles.muted} ${styles.small}`}>Tudo concluído nesta fase.</p>}
      </section>;
    })}
    {adding ? <NewItemDialog client={client} kind={adding} onClose={() => setAdding(null)} /> : null}
  </>;
}

function DemandsTab({ client, items }: Readonly<{ client: Client; items: readonly Item[] }>) {
  const { data } = useRelationship();
  const [adding, setAdding] = useState<ItemKind | null>(null);
  const [showDone, setShowDone] = useState(false);
  const asks = sortItems(items.filter((item) => item.kind === "ASK_CLIENT" && (showDone || isOpen(item))));
  const demands = sortItems(items.filter((item) => item.kind === "DEMAND" && (showDone || isOpen(item))));
  return <>
    <div className={styles.panelHeader}>
      <p className={styles.muted}>Pedidos ao cliente: o que precisamos dele (cobramos no grupo). Demandas: o que ele pediu para nós.</p>
      <div className={styles.filters}>
        <label className={styles.chip}><input type="checkbox" checked={showDone} onChange={(event) => setShowDone(event.target.checked)} /> Mostrar resolvidos</label>
        {data.permissions.manage ? <>
          <button type="button" className={styles.button} onClick={() => setAdding("ASK_CLIENT")}>+ Pedir ao cliente</button>
          <button type="button" className={styles.button} data-variant="primary" onClick={() => setAdding("DEMAND")}>+ Demanda</button>
        </> : null}
      </div>
    </div>
    <section className={styles.phaseSection}>
      <h3>Esperando o cliente <span className={styles.muted}>{asks.filter(isOpen).length} em aberto</span></h3>
      {asks.length ? asks.map((item) => <ItemRow key={item.id} item={item} client={client} />) : <p className={`${styles.muted} ${styles.small}`}>Nada pendente com o cliente.</p>}
    </section>
    <section className={styles.phaseSection}>
      <h3>Demandas do cliente <span className={styles.muted}>{demands.filter(isOpen).length} em aberto</span></h3>
      {demands.length ? demands.map((item) => <ItemRow key={item.id} item={item} client={client} />) : <p className={`${styles.muted} ${styles.small}`}>Nenhuma demanda em aberto.</p>}
    </section>
    {adding ? <NewItemDialog client={client} kind={adding} onClose={() => setAdding(null)} /> : null}
  </>;
}

const updateKindLabels: Readonly<Record<string, string>> = {
  COMMENT: "Comentário", WHATSAPP_SUMMARY: "Resumo do WhatsApp", MEETING_NOTE: "Anotação de reunião", SYSTEM: "Sistema",
  FORM_RESPONSE: "Formulário respondido", REPORT: "Relatório enviado", ITEM_DONE: "Atividade concluída",
};

function HistoryTab({ client, detail }: Readonly<{ client: Client; detail: Detail | null }>) {
  const { data, run, busy } = useRelationship();
  const [kind, setKind] = useState<"COMMENT" | "WHATSAPP_SUMMARY" | "MEETING_NOTE">("COMMENT");
  const [body, setBody] = useState("");
  const [showSystem, setShowSystem] = useState(true);
  const updates = (detail?.updates ?? []).filter((update) => showSystem || update.kind !== "SYSTEM");
  return <>
    {data.permissions.manage ? <section className={styles.panel}>
      <div className={styles.filters}>
        {(["COMMENT", "WHATSAPP_SUMMARY", "MEETING_NOTE"] as const).map((value) => <button key={value} type="button" className={styles.chip} aria-pressed={kind === value} onClick={() => setKind(value)}>{updateKindLabels[value]}</button>)}
      </div>
      <textarea className={styles.textarea} value={body} onChange={(event) => setBody(event.target.value)} placeholder={kind === "WHATSAPP_SUMMARY" ? "Cole aqui o resumo do que rolou no grupo (decisões, pedidos, elogios)." : kind === "MEETING_NOTE" ? "O que foi falado e combinado na reunião." : "Escreva uma atualização para o time."} />
      <div className={styles.dialogActions}><button type="button" className={styles.button} data-variant="primary" disabled={busy || !body.trim()} onClick={async () => { if ((await run({ action: "ADD_UPDATE", relationshipId: client.id, kind, body }, "Registrado no histórico.")).ok) setBody(""); }}>Registrar</button></div>
    </section> : null}
    <label className={styles.chip}><input type="checkbox" checked={showSystem} onChange={(event) => setShowSystem(event.target.checked)} /> Mostrar eventos automáticos</label>
    {!detail ? <p className={styles.empty}>Carregando histórico…</p> : updates.length === 0 ? <p className={styles.empty}>Nada registrado ainda.</p> : <div className={styles.timeline}>
      {updates.map((update) => <article key={update.id} className={styles.update} data-kind={update.kind}>
        <header><span><b>{updateKindLabels[update.kind] ?? update.kind}</b> · {update.author}</span><time dateTime={update.createdAt}>{dateTimeText(update.createdAt, data.timeZone)}</time></header>
        <div className={styles.updateBody}>{update.body.replace(/\*\*/g, "")}</div>
      </article>)}
    </div>}
  </>;
}

function PlanTab({ client }: Readonly<{ client: Client }>) {
  const { data, run, busy, copy, messageFor } = useRelationship();
  const [plan, setPlan] = useState({ plan30: client.plan30 ?? "", plan60: client.plan60 ?? "", plan90: client.plan90 ?? "" });
  const canManage = data.permissions.manage;
  const recap = messageFor(client, "{cliente}, resumo do que combinamos na integração:\n\n30 dias: {plano_30}\n60 dias: {plano_60}\n90 dias: {plano_90}\n\nQualquer dúvida, é só chamar aqui no grupo.");
  return <section className={styles.panel}>
    <p className={styles.muted}>O que o cliente pode esperar e as metas combinadas na integração (D0). Vira a base das reuniões de 30, 60 e 90 dias e do relatório.</p>
    {(["plan30", "plan60", "plan90"] as const).map((field, index) => <label key={field} className={styles.field}>{[30, 60, 90][index]} dias
      <textarea className={styles.textarea} value={plan[field]} readOnly={!canManage} onChange={(event) => setPlan((current) => ({ ...current, [field]: event.target.value }))} placeholder={index === 0 ? "Ex.: equipe toda usando; demandas do gabinete cadastradas; agente de WhatsApp respondendo." : ""} />
    </label>)}
    <div className={styles.dialogActions}>
      <button type="button" className={styles.button} onClick={() => void copy(recap)}>Copiar resumo para o grupo</button>
      {canManage ? <button type="button" className={styles.button} data-variant="primary" disabled={busy} onClick={() => void run({ action: "UPDATE_RELATIONSHIP", relationshipId: client.id, plan30: plan.plan30 || null, plan60: plan.plan60 || null, plan90: plan.plan90 || null }, "Plano salvo.")}>Salvar plano</button> : null}
    </div>
  </section>;
}

type Tenant = Readonly<{ id: string; name: string; status: string | null; lastAccessAt: string | null }>;

function UsageTab({ client }: Readonly<{ client: Client }>) {
  const { data, run, busy } = useRelationship();
  const [tenants, setTenants] = useState<readonly Tenant[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [ref, setRef] = useState(client.appAccountRef ?? "");
  const usage = client.usage;
  const people = (usage?.people as Array<{ name?: string; role?: string | null; lastAccessAt?: string | null }> | null) ?? [];
  const modules = (usage?.modules as Record<string, number> | null) ?? {};

  async function loadTenants() {
    setLoading(true);
    try {
      const response = await fetch("/api/relationship/app-accounts", { cache: "no-store" });
      const body = await response.json() as { result?: { configured: boolean; tenants: Tenant[] } };
      setTenants(body.result?.tenants ?? []);
    } catch { setTenants([]); } finally { setLoading(false); }
  }
  const suggestions = useMemo(() => {
    if (!tenants) return [];
    const words = client.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).filter((word) => word.length > 2);
    return [...tenants].map((tenant) => {
      const name = tenant.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return { tenant, score: words.filter((word) => name.includes(word)).length };
    }).sort((left, right) => right.score - left.score || left.tenant.name.localeCompare(right.tenant.name)).map((entry) => entry.tenant);
  }, [tenants, client.name]);

  return <>
    <section className={styles.panel}>
      <div className={styles.panelHeader}><h2>Conta no app da Politizai</h2>{client.appAccountRef ? <Badge tone="success">vinculada</Badge> : <Badge tone="warning">não vinculada</Badge>}</div>
      {!data.settings.usageConfigured ? <p className={styles.muted}>A leitura do uso do app ainda não está configurada no servidor. Os números aparecem assim que a conexão for ligada.</p> : null}
      {data.permissions.manage ? <div className={styles.formRow}>
        {tenants ? <label className={styles.field}>Conta no app<select className={styles.select} value={ref} onChange={(event) => setRef(event.target.value)}>
          <option value="">Sem vínculo</option>
          {suggestions.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}{tenant.status ? ` · ${tenant.status}` : ""}</option>)}
        </select></label> : <label className={styles.field}>ID da conta no app<input className={styles.input} value={ref} onChange={(event) => setRef(event.target.value)} placeholder="uuid do tenant" /></label>}
        {data.settings.usageConfigured && !tenants ? <button type="button" className={styles.button} disabled={loading} onClick={() => void loadTenants()}>{loading ? "Carregando…" : "Escolher da lista"}</button> : null}
        <button type="button" className={styles.button} data-variant="primary" disabled={busy || ref === (client.appAccountRef ?? "")} onClick={() => void run({ action: "UPDATE_RELATIONSHIP", relationshipId: client.id, appAccountRef: ref || null }, "Vínculo salvo. O uso é lido na próxima rodada (até 10 minutos).")}>Salvar vínculo</button>
      </div> : null}
    </section>
    {usage ? <>
      <div className={styles.metrics}>
        <div className={styles.metric}><span>Último acesso</span><strong>{usage.lastAccessAt ? dateText(usage.lastAccessAt, data.timeZone) : "—"}</strong><small>{usage.lastAccessAt ? `${daysSince(usage.lastAccessAt, data)} dias atrás` : "sem acesso registrado"}</small></div>
        <div className={styles.metric}><span>Pessoas ativas (7 dias)</span><strong>{usage.activePeople7}</strong><small>de {usage.totalPeople} cadastradas</small></div>
        <div className={styles.metric}><span>Pessoas ativas (30 dias)</span><strong>{usage.activePeople30}</strong></div>
        <div className={styles.metric}><span>Dias com uso (7 dias)</span><strong>{usage.activeDays7}/7</strong></div>
      </div>
      {client.usageHistory.length > 1 ? <section className={styles.panel}><h3>Pessoas ativas por dia (últimos {client.usageHistory.length} registros)</h3>
        <div className={styles.spark} aria-hidden="true">{[...client.usageHistory].reverse().map((entry) => <span key={entry.day} title={`${entry.day}: ${entry.activePeople7}`} style={{ height: `${Math.max(4, (entry.activePeople7 / Math.max(1, ...client.usageHistory.map((row) => row.activePeople7))) * 100)}%` }} />)}</div>
      </section> : null}
      <div className={styles.split}>
        <section className={styles.panel}><h3>Uso por módulo (30 dias)</h3>
          {Object.keys(modules).length ? <div className={styles.bars}>{Object.entries(modules).sort((left, right) => right[1] - left[1]).map(([name, value]) => <div key={name} className={styles.bar}><span>{name}</span><div><span style={{ width: `${(value / Math.max(1, ...Object.values(modules))) * 100}%` }} /></div><b>{integer.format(value)}</b></div>)}</div> : <p className={styles.empty}>Sem dado.</p>}
        </section>
        <section className={styles.panel}><h3>Equipe do cliente</h3>
          {people.length ? <div className={styles.list}>{people.map((person, index) => <div key={`${person.name}-${index}`} className={styles.listRow}><span><b>{person.name ?? "Pessoa"}</b>{person.role ? ` · ${person.role}` : ""}</span><span className={styles.muted}>{person.lastAccessAt ? `acesso ${dateText(person.lastAccessAt, data.timeZone)}` : "nunca acessou"}</span></div>)}</div> : <p className={styles.empty}>Sem dado.</p>}
        </section>
      </div>
      <p className={`${styles.muted} ${styles.small}`}>Leitura de {usage.day}. Atualizada automaticamente a cada rodada do sistema.</p>
    </> : <p className={styles.empty}>{client.appAccountRef ? "Aguardando a primeira leitura do uso." : "Vincule a conta do app para ver o uso."}</p>}
  </>;
}

function ReportsTab({ client, reports }: Readonly<{ client: Client; reports: readonly Report[] }>) {
  const { data, run, busy } = useRelationship();
  const current = reports.find((report) => report.weekStart === data.weekStart) ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(current?.id ?? reports[0]?.id ?? null);
  const selected = reports.find((report) => report.id === selectedId) ?? null;
  return <>
    <div className={styles.panelHeader}>
      <p className={styles.muted}>Toda sexta às 8h o sistema monta o rascunho com o uso do app e o que o time fez. Revise, copie para o grupo e marque como enviado.</p>
      {data.permissions.manage ? <button type="button" className={styles.button} data-variant="primary" disabled={busy} onClick={async () => { const result = await run({ action: "GENERATE_REPORT", relationshipId: client.id }, "Rascunho da semana gerado."); if (result.ok && typeof result.result?.reportId === "string") setSelectedId(result.result.reportId); }}>{current ? "Atualizar rascunho da semana" : "Gerar relatório da semana"}</button> : null}
      <DossierButton client={client} reports={reports} />
    </div>
    {reports.length ? <div className={styles.filters}>{reports.map((report) => <button key={report.id} type="button" className={styles.chip} aria-pressed={report.id === selectedId} onClick={() => setSelectedId(report.id)}>Semana {report.weekStart.slice(8, 10)}/{report.weekStart.slice(5, 7)} · {report.status === "SENT" ? "enviado" : "rascunho"}</button>)}</div> : <p className={styles.empty}>Nenhum relatório ainda.</p>}
    {selected ? <ReportEditor key={selected.id} report={selected} /> : null}
  </>;
}

export function ReportEditor({ report }: Readonly<{ report: Report }>) {
  const { data, run, busy, copy } = useRelationship();
  const [body, setBody] = useState(report.body);
  const [link, setLink] = useState<string | null>(null);
  const sent = report.status === "SENT";
  const canManage = data.permissions.manage;
  return <section className={styles.panel}>
    <div className={styles.panelHeader}>
      <h3>Semana de {report.weekStart.slice(8, 10)}/{report.weekStart.slice(5, 7)}</h3>
      <div className={styles.filters}>
        {sent ? <Badge tone="success">enviado {report.sentAt ? dateText(report.sentAt, data.timeZone) : ""}</Badge> : <Badge tone="warning">rascunho</Badge>}
        {report.viewCount ? <Badge tone="info">aberto {report.viewCount}x pelo cliente</Badge> : null}
      </div>
    </div>
    <textarea className={styles.reportText} value={body} readOnly={sent || !canManage} onChange={(event) => setBody(event.target.value)} aria-label="Texto do relatório" />
    {link ? <div className={styles.notice} data-kind="info"><span>Link para o cliente: <a href={link} target="_blank" rel="noreferrer">{link}</a></span></div> : null}
    <div className={styles.dialogActions}>
      <button type="button" className={styles.button} onClick={() => void copy(body, "Relatório copiado. Cole no grupo do WhatsApp do cliente.")}>Copiar texto</button>
      {canManage ? <button type="button" className={styles.button} disabled={busy} onClick={async () => { const result = await run({ action: "REPORT_PUBLIC_LINK", reportId: report.id }); if (result.ok && typeof result.result?.url === "string") { setLink(result.result.url); void copy(result.result.url, "Link do relatório copiado."); } }}>{report.publicLinkActive ? "Novo link para o cliente" : "Gerar link para o cliente"}</button> : null}
      {canManage && !sent ? <>
        <button type="button" className={styles.button} disabled={busy || body === report.body} onClick={() => void run({ action: "SAVE_REPORT", reportId: report.id, body, highlight: report.highlight }, "Rascunho salvo.")}>Salvar</button>
        <button type="button" className={styles.button} data-variant="primary" disabled={busy} onClick={() => void run({ action: "MARK_REPORT_SENT", reportId: report.id, body }, "Relatório marcado como enviado e registrado no histórico.")}>Marcar como enviado</button>
      </> : null}
    </div>
  </section>;
}

/** Dossiê de valor para a renovação: tudo o que foi entregue, a partir dos relatórios enviados (sem inventar número). */
function DossierButton({ client, reports }: Readonly<{ client: Client; reports: readonly Report[] }>) {
  const { data, copy } = useRelationship();
  const [open, setOpen] = useState(false);
  const text = useMemo(() => {
    const sent = reports.filter((report) => report.status === "SENT");
    const latest = reports[0]?.data as { cumulative?: ValueMetrics; metrics?: ValueMetrics } | null | undefined;
    const totals: ValueMetrics = { ...(latest?.cumulative ?? {}) };
    const lines = [`*Dossiê de valor · ${client.name}*`, ""];
    lines.push(`Cliente desde ${dateText(client.saleAt, data.timeZone, true)}${client.integratedAt ? `, integrado em ${dateText(client.integratedAt, data.timeZone, true)}` : ""}.`);
    if (client.renewalAt) lines.push(`Contrato vai até ${dateText(client.renewalAt, data.timeZone, true)}.`);
    lines.push("", "*O que a plataforma entregou*");
    const metricLines = valueMetricKeys.filter((key) => (totals[key] ?? 0) > 0).map((key) => `• ${integer.format(totals[key]!)} ${valueMetricLabels[key]}`);
    lines.push(...(metricLines.length ? metricLines : ["• Sem dado de uso registrado"]));
    if (client.usage) lines.push(`• ${client.usage.activePeople30} pessoas da equipe usaram nos últimos 30 dias`);
    lines.push("", "*Acompanhamento do nosso time*", `• ${sent.length} relatórios semanais enviados`);
    const resolved = data.items.filter((item) => item.relationshipId === client.id && item.kind === "DEMAND" && item.status === "DONE").length;
    if (resolved) lines.push(`• ${resolved} demandas do gabinete resolvidas`);
    if (client.plan30 || client.plan60 || client.plan90) {
      lines.push("", "*Plano combinado na integração*");
      if (client.plan30) lines.push(`• 30 dias: ${client.plan30}`);
      if (client.plan60) lines.push(`• 60 dias: ${client.plan60}`);
      if (client.plan90) lines.push(`• 90 dias: ${client.plan90}`);
    }
    return lines.join("\n");
  }, [client, data.items, data.timeZone, reports]);
  return <>
    <button type="button" className={styles.button} onClick={() => setOpen(true)}>Dossiê de valor</button>
    {open ? <Dialog title="Dossiê de valor (para a renovação)" onClose={() => setOpen(false)}>
      <textarea className={styles.reportText} defaultValue={text} aria-label="Dossiê de valor" />
      <div className={styles.dialogActions}><button type="button" className={styles.button} data-variant="primary" onClick={() => void copy(text, "Dossiê copiado.")}>Copiar</button></div>
    </Dialog> : null}
  </>;
}

function FormTab({ client, detail }: Readonly<{ client: Client; detail: Detail | null }>) {
  const { data, run, busy, copy, messageFor } = useRelationship();
  const [url, setUrl] = useState<string | null>(null);
  const responses = (detail?.updates ?? []).filter((update) => update.kind === "FORM_RESPONSE");
  const latest = responses[0];
  const answers = ((latest?.metadata as { answers?: Array<{ label: string; answer: string }> } | null)?.answers) ?? [];
  const template = data.items.find((item) => item.relationshipId === client.id && item.templateItemKey === "welcome-form-send")?.messageTemplate ?? "{cliente}, para prepararmos a sua conta do jeito certo, responda este formulário rapidinho: {link_formulario}";
  return <>
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>Formulário de onboarding</h2>
        {client.formSubmittedAt ? <Badge tone="success">respondido {dateText(client.formSubmittedAt, data.timeZone)}</Badge> : client.formLinkActive ? <Badge tone="warning">link enviado, sem resposta</Badge> : <Badge>link não gerado</Badge>}
      </div>
      <p className={styles.muted}>O cliente responde por um link próprio, sem login. As respostas caem aqui e as tarefas do formulário são concluídas sozinhas.</p>
      {url ? <div className={styles.notice} data-kind="info"><span><a href={url} target="_blank" rel="noreferrer">{url}</a></span></div> : null}
      {data.permissions.manage ? <div className={styles.dialogActions}>
        {url ? <button type="button" className={styles.button} onClick={() => void copy(messageFor(client, template).replace("(link do formulário: gere em Formulário na ficha)", url).replace("a definir", url))}>Copiar mensagem com o link</button> : null}
        <button type="button" className={styles.button} data-variant="primary" disabled={busy} onClick={async () => { if (client.formLinkActive && !window.confirm("Gerar um novo link? O link anterior deixa de funcionar.")) return; const result = await run({ action: "GENERATE_FORM_LINK", relationshipId: client.id }, "Link gerado."); if (result.ok && typeof result.result?.url === "string") { setUrl(result.result.url); void copy(result.result.url, "Link do formulário copiado."); } }}>{client.formLinkActive ? "Gerar novo link" : "Gerar link do formulário"}</button>
      </div> : null}
    </section>
    {latest ? <section className={styles.panel}>
      <h3>Respostas ({dateTimeText(latest.createdAt, data.timeZone)})</h3>
      <div className={styles.list}>{answers.map((answer) => <div key={answer.label} className={styles.update}><b className={styles.small}>{answer.label}</b><div className={styles.updateBody}>{answer.answer}</div></div>)}</div>
    </section> : null}
  </>;
}
