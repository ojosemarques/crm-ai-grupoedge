"use client";

import { Fragment, useMemo, useState } from "react";

import { healthLabels, healthValues, phaseLabels, relationshipPhases, type Health, type RelationshipPhase } from "@/modules/relationship/domain/relationship-rules";
import { addLocalDays } from "@/shared/core/time/workspace-time";

import { PhaseDialog, ItemRow } from "./relationship-items";
import { ReportEditor } from "./relationship-drawer";
import type { Client, Item } from "./relationship-types";
import { Badge, HealthBadge, PhaseBadge, dLabel, dateText, daysSince, integer, isLate, isOpen, localDay, money, relativeDue, styles, useRelationship } from "./relationship-ui";

// ---------------------------------------------------------------------------------------------------------
// Quadro: uma linha por cliente, agrupado por fase, subitens expansíveis
// ---------------------------------------------------------------------------------------------------------
export function BoardView({ clients }: Readonly<{ clients: readonly Client[] }>) {
  const { data } = useRelationship();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({ ENDED: true });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const financial = data.permissions.financial;
  if (!clients.length) return <EmptyClients />;
  return <>{relationshipPhases.map((phase) => {
    const list = clients.filter((client) => client.phase === phase);
    if (!list.length) return null;
    const isCollapsed = collapsed[phase] ?? false;
    return <section key={phase} className={styles.group} data-phase={phase}>
      <button type="button" className={styles.groupHeader} aria-expanded={!isCollapsed} onClick={() => setCollapsed((current) => ({ ...current, [phase]: !isCollapsed }))}>
        <span className={styles.expand} aria-expanded={!isCollapsed}>▶</span>
        <strong>{phaseLabels[phase]}</strong><small>{list.length} {list.length === 1 ? "cliente" : "clientes"}</small>
      </button>
      {isCollapsed ? null : <div className={styles.tableWrap}><table className={styles.table}>
        <thead><tr>
          <th>Cliente</th><th>Etapa</th><th>Próximo passo</th><th>Dono</th><th>Progresso</th><th>Com o cliente</th><th>Demandas</th><th>Saúde</th><th>Uso (7d)</th><th>Relatório</th><th>Renovação</th>{financial ? <th>Mensal</th> : null}
        </tr></thead>
        <tbody>{list.map((client) => {
          const open = expanded[client.id] ?? false;
          const items = data.items.filter((item) => item.relationshipId === client.id && isOpen(item)).sort((left, right) => (left.dueAt ?? "9999").localeCompare(right.dueAt ?? "9999"));
          return <Fragment key={client.id}>
            <ClientRow client={client} open={open} onToggle={() => setExpanded((current) => ({ ...current, [client.id]: !open }))} />
            {open ? <tr className={styles.subRow}><td colSpan={financial ? 12 : 11}><div className={styles.subList}>
              {items.length ? items.map((item) => <ItemRow key={item.id} item={item} client={client} />) : <p className={`${styles.muted} ${styles.small}`}>Sem atividades em aberto.</p>}
            </div></td></tr> : null}
          </Fragment>;
        })}</tbody>
      </table></div>}
    </section>;
  })}</>;
}

function ClientRow({ client, open, onToggle }: Readonly<{ client: Client; open: boolean; onToggle: () => void }>) {
  const { data, openClient } = useRelationship();
  const d = dLabel(client, data);
  const late = client.nextItemDueAt && Date.parse(client.nextItemDueAt) < Date.parse(data.now);
  const pct = client.progressTotal ? Math.round((client.progressDone / client.progressTotal) * 100) : 0;
  const thisWeek = client.latestReport?.weekStart === data.weekStart ? client.latestReport : null;
  const renewalDays = client.renewalAt ? -(daysSince(client.renewalAt, data) ?? 0) : null;
  return <tr data-row="client" data-phase={client.phase}>
    <td><div className={styles.clientCell}>
      <button type="button" className={styles.expand} aria-expanded={open} aria-label={open ? "Esconder atividades" : "Ver atividades"} onClick={onToggle}>▶</button>
      <span className={styles.phaseDot} />
      <button type="button" className={styles.linkButton} onClick={() => openClient(client.id)}>{client.name}</button>
      {d ? <Badge tone="info">{d}</Badge> : null}
    </div></td>
    <td>{client.stepLabel ?? "—"}</td>
    <td className={late ? styles.overdue : undefined}>{client.nextItemTitle ? <>{client.nextItemTitle}<div className={styles.small}>{relativeDue(client.nextItemDueAt, data)}</div></> : <span className={styles.muted}>—</span>}</td>
    <td>{client.ownerName ?? <span className={styles.muted}>sem dono</span>}</td>
    <td><div className={styles.progress} title={`${client.progressDone}/${client.progressTotal}`}><span style={{ width: `${pct}%` }} /></div><span className={styles.small}>{client.progressDone}/{client.progressTotal}</span></td>
    <td>{client.openClientPendingCount ? <Badge tone="warning">{client.openClientPendingCount} pendente{client.openClientPendingCount > 1 ? "s" : ""}</Badge> : <span className={styles.muted}>—</span>}</td>
    <td>{client.openDemandCount ? <Badge tone="danger">{client.openDemandCount}</Badge> : <span className={styles.muted}>—</span>}{client.overdueCount ? <> <Badge tone="danger" title="Atividades atrasadas">{client.overdueCount} atras.</Badge></> : null}</td>
    <td><HealthBadge health={client.health} suggested={client.suggestedHealth} reasons={client.suggestedHealthReasons} /></td>
    <td>{client.usage ? <span title={client.usage.lastAccessAt ? `Último acesso ${dateText(client.usage.lastAccessAt, data.timeZone)}` : "Sem acesso"}>{client.usage.activePeople7} pess. · {client.usage.activeDays7}d</span> : <span className={styles.muted}>{client.appAccountRef ? "lendo…" : "sem vínculo"}</span>}</td>
    <td>{thisWeek ? <Badge tone={thisWeek.status === "SENT" ? "success" : "warning"}>{thisWeek.status === "SENT" ? "enviado" : "rascunho"}</Badge> : client.lastReportSentAt ? <span className={styles.small}>últ. {dateText(client.lastReportSentAt, data.timeZone)}</span> : <span className={styles.muted}>—</span>}</td>
    <td>{client.renewalAt ? <span className={renewalDays !== null && renewalDays <= 60 ? styles.overdue : undefined}>{dateText(client.renewalAt, data.timeZone, true)}</span> : "—"}</td>
    {data.permissions.financial ? <td>{client.mrrCents ? money.format(client.mrrCents / 100) : "—"}</td> : null}
  </tr>;
}

function EmptyClients() {
  const { data, setQuery } = useRelationship();
  return <section className={styles.panel}>
    <p className={styles.empty}>Nenhum cliente aqui{data.clients.length ? " com estes filtros" : " ainda"}.</p>
    {!data.clients.length && data.pendingImports.length && data.permissions.templates ? <div className={styles.dialogActions}><button type="button" className={styles.button} data-variant="primary" onClick={() => setQuery({ visao: "configuracoes" })}>Importar {data.pendingImports.length} clientes já vendidos</button></div> : null}
  </section>;
}

// ---------------------------------------------------------------------------------------------------------
// Kanban: arrastar o cliente entre fases (pede o motivo)
// ---------------------------------------------------------------------------------------------------------
export function KanbanView({ clients }: Readonly<{ clients: readonly Client[] }>) {
  const { data, openClient } = useRelationship();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [move, setMove] = useState<{ client: Client; phase: RelationshipPhase } | null>(null);
  const canManage = data.permissions.manage;
  return <>
    <div className={styles.kanban}>
      {relationshipPhases.map((phase) => {
        const list = clients.filter((client) => client.phase === phase);
        return <div key={phase} className={styles.column} data-phase={phase} data-over={over === phase}
          onDragOver={(event) => { if (canManage && dragging) { event.preventDefault(); setOver(phase); } }}
          onDragLeave={() => setOver((current) => current === phase ? null : current)}
          onDrop={(event) => { event.preventDefault(); setOver(null); const client = clients.find((entry) => entry.id === dragging); setDragging(null); if (client && client.phase !== phase) setMove({ client, phase }); }}>
          <h3><span><span className={styles.phaseDot} /> {phaseLabels[phase]}</span><span className={styles.muted}>{list.length}</span></h3>
          {list.map((client) => <button key={client.id} type="button" className={styles.card} draggable={canManage} onDragStart={() => setDragging(client.id)} onDragEnd={() => { setDragging(null); setOver(null); }} onClick={() => openClient(client.id)}>
            <b>{client.name}</b>
            <span className={styles.small}>{client.stepLabel ?? phaseLabels[client.phase as RelationshipPhase]}</span>
            {client.nextItemTitle ? <span className={`${styles.small} ${client.nextItemDueAt && Date.parse(client.nextItemDueAt) < Date.parse(data.now) ? styles.overdue : styles.muted}`}>→ {client.nextItemTitle} · {relativeDue(client.nextItemDueAt, data)}</span> : null}
            <span className={styles.filters}><HealthBadge health={client.health} suggested={client.suggestedHealth} />{client.openClientPendingCount ? <Badge tone="warning">{client.openClientPendingCount} com cliente</Badge> : null}{client.openDemandCount ? <Badge tone="danger">{client.openDemandCount} demandas</Badge> : null}</span>
            <span className={`${styles.small} ${styles.muted}`}>{client.ownerName ?? "sem dono"}</span>
          </button>)}
        </div>;
      })}
    </div>
    {move ? <PhaseDialog client={move.client} target={move.phase} onClose={() => setMove(null)} /> : null}
  </>;
}

// ---------------------------------------------------------------------------------------------------------
// Calendário do mês: prazos, integrações (D0) e renovações
// ---------------------------------------------------------------------------------------------------------
export function CalendarView({ clients }: Readonly<{ clients: readonly Client[] }>) {
  const { data, setQuery, openClient } = useRelationship();
  const month = data.query.mes ?? data.today.slice(0, 7);
  const first = `${month}-01`;
  const firstWeekday = new Date(`${first}T12:00:00Z`).getUTCDay();
  const start = addLocalDays(first, -((firstWeekday + 6) % 7));
  const days = Array.from({ length: 42 }, (_, index) => addLocalDays(start, index));
  const entries = useMemo(() => {
    const visible = new Set(clients.map((client) => client.id));
    const byId = new Map(clients.map((client) => [client.id, client]));
    const map = new Map<string, Array<{ key: string; label: string; clientId: string; phase: string; late?: boolean; marker?: boolean }>>();
    const push = (day: string | null, entry: { key: string; label: string; clientId: string; phase: string; late?: boolean; marker?: boolean }) => { if (!day) return; const list = map.get(day) ?? []; list.push(entry); map.set(day, list); };
    for (const client of clients) {
      if (client.integrationAt && !client.integratedAt) push(localDay(client.integrationAt, data.timeZone), { key: `d0-${client.id}`, label: `D0 · ${client.name}`, clientId: client.id, phase: "INTEGRATION", marker: true });
      if (client.renewalAt) push(localDay(client.renewalAt, data.timeZone), { key: `r-${client.id}`, label: `Fim do contrato · ${client.name}`, clientId: client.id, phase: "RENEWAL", marker: true });
    }
    for (const item of data.items) {
      if (!visible.has(item.relationshipId) || !isOpen(item) || !item.dueAt) continue;
      const client = byId.get(item.relationshipId)!;
      push(localDay(item.dueAt, data.timeZone), { key: item.id, label: `${client.name}: ${item.title}`, clientId: client.id, phase: item.phase, late: isLate(item, data.now) });
    }
    return map;
  }, [clients, data.items, data.now, data.timeZone]);
  const shift = (delta: number) => { const date = new Date(`${first}T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + delta); setQuery({ mes: date.toISOString().slice(0, 7) }); };
  const title = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${first}T12:00:00Z`));
  return <>
    <div className={styles.panelHeader}>
      <h2 style={{ textTransform: "capitalize" }}>{title}</h2>
      <div className={styles.filters}>
        <button type="button" className={styles.button} onClick={() => shift(-1)}>← Anterior</button>
        <button type="button" className={styles.button} onClick={() => setQuery({ mes: null })}>Hoje</button>
        <button type="button" className={styles.button} onClick={() => shift(1)}>Próximo →</button>
      </div>
    </div>
    <div className={styles.calendar}>
      {["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((day) => <div key={day} className={styles.calHead}>{day}</div>)}
      {days.map((day) => {
        const list = entries.get(day) ?? [];
        return <div key={day} className={styles.calDay} data-out={day.slice(0, 7) !== month} data-today={day === data.today}>
          <b>{day.slice(8, 10)}</b>
          {list.slice(0, 6).map((entry) => <button key={entry.key} type="button" className={styles.calItem} data-phase={entry.phase} data-late={entry.late ?? false} data-marker={entry.marker ?? false} title={entry.label} onClick={() => openClient(entry.clientId)}>{entry.label}</button>)}
          {list.length > 6 ? <span className={`${styles.small} ${styles.muted}`}>+{list.length - 6}</span> : null}
        </div>;
      })}
    </div>
  </>;
}

// ---------------------------------------------------------------------------------------------------------
// Minha semana: o que fazer hoje e nesta semana, o que cobrar dos clientes
// ---------------------------------------------------------------------------------------------------------
export function WeekView({ clients }: Readonly<{ clients: readonly Client[] }>) {
  const { data } = useRelationship();
  const [mine, setMine] = useState(true);
  const byId = new Map(clients.map((client) => [client.id, client]));
  const weekEnd = addLocalDays(data.weekStart, 6);
  const items = data.items.filter((item) => byId.has(item.relationshipId) && isOpen(item) && (!mine || item.assigneeMemberId === data.me.memberId));
  const sorted = [...items].sort((left, right) => (left.dueAt ?? "9999").localeCompare(right.dueAt ?? "9999"));
  const late = sorted.filter((item) => isLate(item, data.now) && item.kind !== "ASK_CLIENT");
  const today = sorted.filter((item) => !isLate(item, data.now) && localDay(item.dueAt, data.timeZone) === data.today && item.kind !== "ASK_CLIENT");
  const week = sorted.filter((item) => { const day = localDay(item.dueAt, data.timeZone); return day !== null && day > data.today && day <= weekEnd && item.kind !== "ASK_CLIENT"; });
  const asks = sorted.filter((item) => item.kind === "ASK_CLIENT" && (localDay(item.dueAt, data.timeZone) ?? "9999") <= weekEnd);
  const integrations = clients.filter((client) => client.integrationAt && !client.integratedAt && (localDay(client.integrationAt, data.timeZone) ?? "") >= data.today && (localDay(client.integrationAt, data.timeZone) ?? "") <= addLocalDays(data.today, 14));
  const block = (title: string, list: readonly Item[], hint: string) => <section className={styles.panel}>
    <div className={styles.panelHeader}><h2>{title}</h2><span className={styles.muted}>{list.length}</span></div>
    {list.length ? <div className={styles.subList}>{list.map((item) => <ItemRow key={item.id} item={item} client={byId.get(item.relationshipId)} showClient />)}</div> : <p className={styles.empty}>{hint}</p>}
  </section>;
  return <>
    <div className={styles.filters}>
      <button type="button" className={styles.chip} aria-pressed={mine} onClick={() => setMine(true)}>Só as minhas</button>
      <button type="button" className={styles.chip} aria-pressed={!mine} onClick={() => setMine(false)}>Do time todo</button>
    </div>
    {integrations.length ? <section className={styles.panel}><h2>Integrações marcadas (próximos 14 dias)</h2><div className={styles.list}>{integrations.map((client) => <IntegrationRow key={client.id} client={client} />)}</div></section> : null}
    <div className={styles.weekGrid}>
      {block("Atrasadas", late, "Nada atrasado. 👏")}
      {block("Hoje", today, "Nada para hoje.")}
      {block("Resto da semana", week, "Nada mais nesta semana.")}
      {block("Cobrar dos clientes", asks, "Nenhum pedido pendente com clientes.")}
    </div>
  </>;
}

function IntegrationRow({ client }: Readonly<{ client: Client }>) {
  const { data, openClient } = useRelationship();
  return <div className={styles.listRow}><button type="button" className={styles.linkButton} onClick={() => openClient(client.id)}>{client.name}</button><span>{relativeDue(client.integrationAt, data)} · {client.ownerName ?? "sem dono"}</span></div>;
}

// ---------------------------------------------------------------------------------------------------------
// Painel de gestão
// ---------------------------------------------------------------------------------------------------------
export function DashboardView({ clients }: Readonly<{ clients: readonly Client[] }>) {
  const { data, openClient } = useRelationship();
  const active = clients.filter((client) => client.phase !== "ENDED" && client.phase !== "PAUSED");
  const ids = new Set(clients.map((client) => client.id));
  const items = data.items.filter((item) => ids.has(item.relationshipId));
  const openItems = items.filter(isOpen);
  const overdue = openItems.filter((item) => isLate(item, data.now));
  const demands = openItems.filter((item) => item.kind === "DEMAND");
  const asks = openItems.filter((item) => item.kind === "ASK_CLIENT");
  const weeklyDue = active.filter((client) => client.phase === "ADOPTION" || client.phase === "ONGOING" || client.phase === "RENEWAL");
  const weeklySent = weeklyDue.filter((client) => client.latestReport?.weekStart === data.weekStart && client.latestReport.status === "SENT").length;
  const integrated = clients.filter((client) => client.integratedAt);
  const avgToD0 = integrated.length ? Math.round(integrated.reduce((sum, client) => sum + ((Date.parse(client.integratedAt!) - Date.parse(client.saleAt)) / 86_400_000), 0) / integrated.length) : null;
  const renewals = active.filter((client) => client.renewalAt && -(daysSince(client.renewalAt, data) ?? 0) <= 90).sort((left, right) => left.renewalAt!.localeCompare(right.renewalAt!));
  const atRisk = active.filter((client) => client.health === "RISK" || client.health === "ATTENTION" || client.suggestedHealth === "RISK");
  const mrr = data.permissions.financial ? active.reduce((sum, client) => sum + (client.mrrCents ?? 0), 0) : null;
  const owners = new Map<string, { name: string; clients: number; open: number; late: number }>();
  for (const client of active) { const key = client.ownerMemberId ?? "none"; const entry = owners.get(key) ?? { name: client.ownerName ?? "Sem dono", clients: 0, open: 0, late: 0 }; entry.clients += 1; owners.set(key, entry); }
  for (const item of openItems) { const key = item.assigneeMemberId ?? "none"; const entry = owners.get(key); if (entry) { entry.open += 1; if (isLate(item, data.now)) entry.late += 1; } }
  const maxPhase = Math.max(1, ...relationshipPhases.map((phase) => clients.filter((client) => client.phase === phase).length));
  return <>
    <div className={styles.metrics}>
      <Metric label="Clientes ativos" value={integer.format(active.length)} hint={`${clients.length - active.length} pausados ou encerrados`} />
      <Metric label="Atividades atrasadas" value={integer.format(overdue.length)} hint={`${openItems.length} em aberto`} tone={overdue.length ? "danger" : undefined} />
      <Metric label="Esperando clientes" value={integer.format(asks.length)} hint="pedidos para cobrar" />
      <Metric label="Demandas abertas" value={integer.format(demands.length)} hint={`${demands.filter((item) => isLate(item, data.now)).length} fora do prazo`} />
      <Metric label="Relatórios da semana" value={`${weeklySent}/${weeklyDue.length}`} hint="enviados nesta semana" />
      <Metric label="Venda → integração" value={avgToD0 === null ? "—" : `${avgToD0} dias`} hint="média até o D0" />
      <Metric label="Em risco ou atenção" value={integer.format(atRisk.length)} hint="avaliação ou sugestão" tone={atRisk.length ? "warning" : undefined} />
      {mrr !== null ? <Metric label="Receita mensal ativa" value={money.format(mrr / 100)} hint="soma dos contratos" /> : null}
    </div>
    <div className={styles.split}>
      <section className={styles.panel}><h2>Clientes por fase</h2><div className={styles.bars}>
        {relationshipPhases.map((phase) => { const count = clients.filter((client) => client.phase === phase).length; return <div key={phase} className={styles.bar} data-phase={phase}><span>{phaseLabels[phase]}</span><div><span style={{ width: `${(count / maxPhase) * 100}%` }} /></div><b>{count}</b></div>; })}
      </div></section>
      <section className={styles.panel}><h2>Saúde</h2><div className={styles.bars}>
        {healthValues.map((health) => { const count = active.filter((client) => client.health === health).length; return <div key={health} className={styles.bar}><span>{healthLabels[health as Health]}</span><div><span style={{ width: `${(count / Math.max(1, active.length)) * 100}%`, background: health === "HEALTHY" ? "var(--success)" : health === "ATTENTION" ? "var(--warning)" : health === "RISK" ? "var(--danger)" : "var(--border-strong)" }} /></div><b>{count}</b></div>; })}
      </div></section>
      <section className={styles.panel}><h2>Carga por responsável</h2><div className={styles.list}>
        {[...owners.values()].sort((left, right) => right.clients - left.clients).map((owner) => <div key={owner.name} className={styles.listRow}><b>{owner.name}</b><span>{owner.clients} clientes · {owner.open} atividades{owner.late ? <> · <span className={styles.overdue}>{owner.late} atrasadas</span></> : null}</span></div>)}
      </div></section>
      <section className={styles.panel}><h2>Renovações (próximos 90 dias)</h2>
        {renewals.length ? <div className={styles.list}>{renewals.map((client) => <div key={client.id} className={styles.listRow}><button type="button" className={styles.linkButton} onClick={() => openClient(client.id)}>{client.name}</button><span><HealthBadge health={client.health} /> {dateText(client.renewalAt, data.timeZone, true)}</span></div>)}</div> : <p className={styles.empty}>Nenhuma renovação nos próximos 90 dias.</p>}
      </section>
      <section className={styles.panel}><h2>Em risco ou atenção</h2>
        {atRisk.length ? <div className={styles.list}>{atRisk.map((client) => <div key={client.id} className={styles.listRow}><button type="button" className={styles.linkButton} onClick={() => openClient(client.id)}>{client.name}</button><span className={styles.small}>{client.healthNote ?? client.suggestedHealthReasons.join("; ") ?? ""}</span></div>)}</div> : <p className={styles.empty}>Nenhum cliente em risco.</p>}
      </section>
      <section className={styles.panel}><h2>Uso do app (7 dias)</h2>
        {active.some((client) => client.usage) ? <div className={styles.bars}>{active.filter((client) => client.usage).sort((left, right) => right.usage!.activeDays7 - left.usage!.activeDays7).map((client) => <div key={client.id} className={styles.bar}><span title={client.name}>{client.name.length > 20 ? `${client.name.slice(0, 20)}…` : client.name}</span><div><span style={{ width: `${(client.usage!.activeDays7 / 7) * 100}%`, background: "var(--success)" }} /></div><b>{client.usage!.activeDays7}d</b></div>)}</div> : <p className={styles.empty}>Vincule as contas do app na ficha de cada cliente para ver o uso.</p>}
      </section>
    </div>
  </>;
}

function Metric({ label, value, hint, tone }: Readonly<{ label: string; value: string; hint?: string; tone?: "danger" | "warning" | undefined }>) {
  return <div className={styles.metric}><span>{label}</span><strong style={tone ? { color: `var(--${tone})` } : undefined}>{value}</strong>{hint ? <small>{hint}</small> : null}</div>;
}

// ---------------------------------------------------------------------------------------------------------
// Relatórios da semana (sexta)
// ---------------------------------------------------------------------------------------------------------
export function ReportsView({ clients }: Readonly<{ clients: readonly Client[] }>) {
  const { data, run, busy, setNotice } = useRelationship();
  const [selected, setSelected] = useState<string | null>(null);
  const due = clients.filter((client) => client.phase === "ADOPTION" || client.phase === "ONGOING" || client.phase === "RENEWAL");
  const reportOf = (clientId: string) => data.reports.find((report) => report.relationshipId === clientId && report.weekStart === data.weekStart) ?? null;
  const missing = due.filter((client) => !reportOf(client.id));
  const current = selected ? data.reports.find((report) => report.id === selected) ?? null : null;
  async function generateMissing() {
    let done = 0;
    for (const client of missing) if ((await run({ action: "GENERATE_REPORT", relationshipId: client.id })).ok) done += 1;
    setNotice({ kind: "success", message: `${done} rascunho(s) gerado(s).` });
  }
  return <>
    <div className={styles.panelHeader}>
      <p className={styles.muted}>Semana de {data.weekStart.slice(8, 10)}/{data.weekStart.slice(5, 7)}. {data.settings.weeklyReportEnabled ? "Os rascunhos são gerados sozinhos na sexta às 8h." : "A geração automática está desligada (Configurações)."}</p>
      {data.permissions.manage && missing.length ? <button type="button" className={styles.button} data-variant="primary" disabled={busy} onClick={() => void generateMissing()}>Gerar os {missing.length} que faltam</button> : null}
    </div>
    <section className={styles.panel}>
      {due.length ? <div className={styles.list}>{due.map((client) => {
        const report = reportOf(client.id);
        return <div key={client.id} className={styles.listRow}>
          <span><PhaseBadge phase={client.phase} /> <b>{client.name}</b> <span className={styles.muted}>· {client.ownerName ?? "sem dono"}</span></span>
          <span className={styles.filters}>
            {report ? <Badge tone={report.status === "SENT" ? "success" : "warning"}>{report.status === "SENT" ? "enviado" : "rascunho"}</Badge> : <Badge>não gerado</Badge>}
            {report?.viewCount ? <Badge tone="info">aberto {report.viewCount}x</Badge> : null}
            {report ? <button type="button" className={styles.button} data-size="sm" onClick={() => setSelected(report.id)}>Abrir</button> : data.permissions.manage ? <button type="button" className={styles.button} data-size="sm" disabled={busy} onClick={async () => { const result = await run({ action: "GENERATE_REPORT", relationshipId: client.id }, "Rascunho gerado."); if (result.ok && typeof result.result?.reportId === "string") setSelected(result.result.reportId); }}>Gerar</button> : null}
          </span>
        </div>;
      })}</div> : <p className={styles.empty}>Nenhum cliente em Adoção, Acompanhamento ou Renovação.</p>}
    </section>
    {current ? <ReportEditor key={current.id} report={current} /> : null}
  </>;
}
