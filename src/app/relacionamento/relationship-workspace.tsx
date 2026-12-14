"use client";

import { useMemo, useState } from "react";

import { phaseLabels, type RelationshipPhase } from "@/modules/relationship/domain/relationship-rules";

import { ClientDrawer } from "./relationship-drawer";
import { SettingsView } from "./relationship-settings";
import type { Client, RelationshipScreen, View } from "./relationship-types";
import { NoticeBar, RelationshipProvider, styles, useRelationship } from "./relationship-ui";
import { BoardView, CalendarView, DashboardView, KanbanView, ReportsView, WeekView } from "./relationship-views";

const views: ReadonlyArray<readonly [View, string]> = [
  ["quadro", "Quadro"], ["semana", "Minha semana"], ["kanban", "Kanban"], ["calendario", "Calendário"],
  ["relatorios", "Relatórios de sexta"], ["painel", "Painel"], ["configuracoes", "Configurações"],
];

export function RelationshipWorkspace({ data }: Readonly<{ data: RelationshipScreen }>) {
  return <RelationshipProvider data={data}><Workspace /></RelationshipProvider>;
}

function Workspace() {
  const { data, setQuery } = useRelationship();
  const view: View = data.query.visao ?? "quadro";
  const [search, setSearch] = useState(data.query.busca ?? "");
  const filtered = useFilteredClients();
  const selected = data.query.cliente ? data.clients.find((client) => client.id === data.query.cliente) ?? null : null;
  const counts = useMemo(() => ({
    atrasados: data.clients.filter((client) => client.overdueCount > 0).length,
    risco: data.clients.filter(atRisk).length,
    esperando: data.clients.filter((client) => client.openClientPendingCount > 0).length,
    demandas: data.clients.filter((client) => client.openDemandCount > 0).length,
  }), [data.clients]);
  const showFilters = view !== "configuracoes" && view !== "painel";

  return <div className={styles.root}>
    <nav className={styles.tabs} aria-label="Visões">
      {views.filter(([key]) => key !== "configuracoes" || data.permissions.templates).map(([key, label]) => <button key={key} type="button" aria-current={view === key ? "page" : undefined} onClick={() => setQuery({ visao: key === "quadro" ? null : key })}>{label}</button>)}
    </nav>
    <NoticeBar />
    {data.pendingImports.length && data.permissions.templates && view !== "configuracoes" ? <div className={styles.notice} data-kind="info">
      <span>{data.pendingImports.length} cliente(s) com venda ganha ainda fora do quadro.</span>
      <button type="button" className={styles.button} data-size="sm" onClick={() => setQuery({ visao: "configuracoes" })} style={{ fontSize: 11 }}>Importar</button>
    </div> : null}
    {showFilters ? <div className={styles.toolbar}>
      <div className={styles.filters}>
        {data.permissions.scope === "WORKSPACE" || data.permissions.scope === "TEAM" ? <>
          <button type="button" className={styles.chip} aria-pressed={(data.query.dono ?? "todos") === "todos"} onClick={() => setQuery({ dono: null })}>Todos</button>
          <button type="button" className={styles.chip} aria-pressed={data.query.dono === "meus"} onClick={() => setQuery({ dono: "meus" })}>Meus clientes</button>
          <select aria-label="Dono" className={styles.select} value={data.query.dono && data.query.dono !== "meus" && data.query.dono !== "todos" ? data.query.dono : ""} onChange={(event) => setQuery({ dono: event.target.value || null })}>
            <option value="">Dono…</option>
            {data.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </select>
        </> : null}
        {([["atrasados", "Atrasados"], ["risco", "Em risco"], ["esperando", "Esperando cliente"], ["demandas", "Com demandas"]] as const).map(([key, label]) => <button key={key} type="button" className={styles.chip} aria-pressed={data.query.filtro === key} onClick={() => setQuery({ filtro: data.query.filtro === key ? null : key })}>{label}<span>{counts[key]}</span></button>)}
      </div>
      <form className={styles.filters} role="search" onSubmit={(event) => { event.preventDefault(); setQuery({ busca: search.trim() || null }); }}>
        <input className={styles.input} type="search" placeholder="Buscar cliente" aria-label="Buscar cliente" value={search} onChange={(event) => { setSearch(event.target.value); if (!event.target.value) setQuery({ busca: null }); }} />
      </form>
    </div> : null}
    {view === "quadro" ? <BoardView clients={filtered} /> : null}
    {view === "kanban" ? <KanbanView clients={filtered} /> : null}
    {view === "calendario" ? <CalendarView clients={filtered} /> : null}
    {view === "semana" ? <WeekView clients={filtered} /> : null}
    {view === "painel" ? <DashboardView clients={data.clients} /> : null}
    {view === "relatorios" ? <ReportsView clients={filtered} /> : null}
    {view === "configuracoes" ? <SettingsView /> : null}
    {selected ? <ClientDrawer key={selected.id} client={selected} /> : null}
    {data.query.cliente && !selected ? <div className={styles.notice} data-kind="warning"><span>Cliente não encontrado ou fora do seu acesso.</span><button type="button" aria-label="Fechar" onClick={() => setQuery({ cliente: null })}>×</button></div> : null}
    <p className={`${styles.small} ${styles.muted}`}>Fases: {(["WELCOME", "INTEGRATION", "ADOPTION", "ONGOING", "RENEWAL"] as RelationshipPhase[]).map((phase) => phaseLabels[phase]).join(" → ")}. O D0 é a call de integração.</p>
  </div>;
}

function atRisk(client: Client) {
  return client.health === "RISK" || client.health === "ATTENTION" || client.suggestedHealth === "RISK";
}

function useFilteredClients() {
  const { data } = useRelationship();
  return useMemo(() => {
    const term = (data.query.busca ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    return data.clients.filter((client) => {
      if (data.query.dono === "meus" && client.ownerMemberId !== data.me.memberId) return false;
      if (data.query.dono && data.query.dono !== "meus" && data.query.dono !== "todos" && client.ownerMemberId !== data.query.dono) return false;
      if (data.query.filtro === "atrasados" && client.overdueCount === 0) return false;
      if (data.query.filtro === "risco" && !atRisk(client)) return false;
      if (data.query.filtro === "esperando" && client.openClientPendingCount === 0) return false;
      if (data.query.filtro === "demandas" && client.openDemandCount === 0) return false;
      if (term && !client.name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(term)) return false;
      return true;
    });
  }, [data.clients, data.me.memberId, data.query]);
}
