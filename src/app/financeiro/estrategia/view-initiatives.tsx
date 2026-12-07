"use client";

import { useMemo, useState } from "react";

import { horizonCodes, horizonLabels, initiativeStatusMeta, initiativeStatuses, type HorizonCode, type InitiativeStatus } from "@/modules/roadmap/domain/roadmap-contracts";
import { healthLabels, type Health } from "@/modules/roadmap/domain/roadmap-rules";

import { useDialogs } from "./roadmap-dialogs";
import { Badge, dateLabel, HealthBadge, ItemLink, Panel, percent, StatusPill, useRoadmap, useTint, type Initiative } from "./roadmap-ui";
import styles from "./roadmap.module.css";

type Sub = "quadro" | "tabela" | "status";
const subs: readonly Readonly<{ key: Sub; label: string }>[] = [{ key: "quadro", label: "Quadro" }, { key: "tabela", label: "Tabela" }, { key: "status", label: "Quadro de status" }];

type Filters = { search: string; objective: string; area: string; status: string; horizon: string; health: string; owner: string; critical: boolean };
const emptyFilters: Filters = { search: "", objective: "", area: "", status: "", horizon: "", health: "", owner: "", critical: false };

export function InitiativesView({ initialSubview }: Readonly<{ initialSubview: string | null }>) {
  const { data, canManage } = useRoadmap();
  const dialogs = useDialogs();
  const [sub, setSub] = useState<Sub>(initialSubview === "tabela" || initialSubview === "status" ? initialSubview : "quadro");
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const owners = useMemo(() => [...new Set(data.initiatives.map((item) => item.ownerLabel).filter((value): value is string => Boolean(value)))].sort(), [data.initiatives]);
  const filtered = useMemo(() => {
    const search = filters.search.trim().toLowerCase();
    return data.initiatives.filter((item) => (!search || `${item.code} ${item.title} ${item.ownerLabel ?? ""} ${item.nextStep ?? ""}`.toLowerCase().includes(search))
      && (!filters.objective || item.objectiveId === filters.objective) && (!filters.area || item.area === filters.area) && (!filters.status || item.status === filters.status)
      && (!filters.horizon || item.horizon === filters.horizon) && (!filters.health || item.health === filters.health) && (!filters.owner || item.ownerLabel === filters.owner) && (!filters.critical || item.critical));
  }, [data.initiatives, filters]);
  const choose = (next: Sub) => {
    setSub(next);
    const url = new URL(window.location.href);
    if (next === "quadro") url.searchParams.delete("view"); else url.searchParams.set("view", next);
    window.history.replaceState(window.history.state, "", url.toString());
  };
  const set = (patch: Partial<Filters>) => setFilters((current) => ({ ...current, ...patch }));
  return <>
    <div className={styles.listRow}>
      <div className={styles.segmented} role="group" aria-label="Formato">{subs.map((item) => <button aria-pressed={sub === item.key} key={item.key} onClick={() => choose(item.key)} type="button">{item.label}</button>)}</div>
      {canManage ? <button className={styles.button} data-variant="primary" onClick={() => dialogs({ kind: "create", entityType: "INITIATIVE" })} type="button">Nova iniciativa</button> : null}
    </div>
    <div className={`${styles.filters} ${styles.noPrint}`}>
      <label>Buscar<input onChange={(event) => set({ search: event.target.value })} placeholder="Código, título, dono…" type="search" value={filters.search} /></label>
      <label>Objetivo<select onChange={(event) => set({ objective: event.target.value })} value={filters.objective}><option value="">Todos</option>{data.objectives.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.title}</option>)}</select></label>
      <label>Área<select onChange={(event) => set({ area: event.target.value })} value={filters.area}><option value="">Todas</option>{data.areas.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select></label>
      <label>Status<select onChange={(event) => set({ status: event.target.value })} value={filters.status}><option value="">Todos</option>{initiativeStatuses.map((item) => <option key={item} value={item}>{initiativeStatusMeta[item].emoji} {initiativeStatusMeta[item].label}</option>)}</select></label>
      <label>Horizonte<select onChange={(event) => set({ horizon: event.target.value })} value={filters.horizon}><option value="">Todos</option>{horizonCodes.map((item) => <option key={item} value={item}>{horizonLabels[item]}</option>)}</select></label>
      <label>Saúde<select onChange={(event) => set({ health: event.target.value })} value={filters.health}><option value="">Todas</option>{(Object.keys(healthLabels) as Health[]).map((item) => <option key={item} value={item}>{healthLabels[item]}</option>)}</select></label>
      <label>Responsável<select onChange={(event) => set({ owner: event.target.value })} value={filters.owner}><option value="">Todos</option>{owners.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label className={styles.checkboxLabel}><input checked={filters.critical} onChange={(event) => set({ critical: event.target.checked })} type="checkbox" />Só caminho crítico</label>
      {JSON.stringify(filters) !== JSON.stringify(emptyFilters) ? <button className={styles.button} data-size="sm" onClick={() => setFilters(emptyFilters)} type="button">Limpar</button> : null}
      <span className={`${styles.small} ${styles.muted}`}>{filtered.length} de {data.initiatives.length}</span>
    </div>
    {sub === "quadro" ? <Board items={filtered} /> : null}
    {sub === "tabela" ? <Table items={filtered} /> : null}
    {sub === "status" ? <StatusGrid items={filtered} /> : null}
  </>;
}

// ---------------------------------------------------------------------------------------------------------
// Quadro Agora / Próximo / Depois por objetivo, com arrastar e soltar
// ---------------------------------------------------------------------------------------------------------
function Board({ items }: Readonly<{ items: readonly Initiative[] }>) {
  const { data, run, canManage } = useRoadmap();
  const [dragging, setDragging] = useState<Initiative | null>(null);
  const [over, setOver] = useState<string | null>(null);
  async function drop(objectiveId: string, horizon: HorizonCode) {
    const item = dragging; setDragging(null); setOver(null);
    if (!item || (item.horizon === horizon && item.objectiveId === objectiveId)) return;
    if (item.horizon === "AGORA" && horizon !== "AGORA" && !window.confirm(`${item.code} sai do horizonte Agora para ${horizonLabels[horizon]}. Confirmar?`)) return;
    const patch: Record<string, unknown> = { horizon };
    if (item.objectiveId !== objectiveId) patch.objectiveId = objectiveId;
    await run({ action: "UPDATE", entityType: "INITIATIVE", id: item.id, patch }, `${item.code} movida para ${horizonLabels[horizon]}.`);
  }
  return <div className={styles.boardScroll}>
    <div className={styles.board}>
      <div className={styles.boardHead}><strong>Objetivo</strong></div>
      {data.horizons.map((horizon) => <div className={styles.boardHead} key={horizon.code}><strong>{horizon.label}</strong><span>{horizon.startDate ? `${dateLabel(horizon.startDate)} a ${dateLabel(horizon.endDate)}` : horizon.meaning ?? ""}</span></div>)}
      {data.objectives.map((objective) => <BoardLane key={objective.id} objectiveId={objective.id}>
        {data.horizons.map((horizon) => {
          const cellKey = `${objective.id}:${horizon.code}`;
          const cell = items.filter((item) => item.objectiveId === objective.id && item.horizon === horizon.code);
          return <div className={styles.cell} data-over={over === cellKey ? "" : undefined} key={cellKey}
            onDragLeave={() => setOver((current) => current === cellKey ? null : current)}
            onDragOver={(event) => { if (!dragging) return; event.preventDefault(); setOver(cellKey); }}
            onDrop={(event) => { event.preventDefault(); void drop(objective.id, horizon.code); }}>
            {cell.map((item) => <Card dragging={dragging?.id === item.id} draggable={canManage} item={item} key={item.id} onDragEnd={() => { setDragging(null); setOver(null); }} onDragStart={() => setDragging(item)} />)}
          </div>;
        })}
      </BoardLane>)}
    </div>
  </div>;
}

function BoardLane({ objectiveId, children }: Readonly<{ objectiveId: string; children: React.ReactNode }>) {
  const { objective } = useRoadmap();
  const entry = objective(objectiveId)!;
  const tint = useTint(entry.color);
  return <>
    <div className={styles.laneLabel} ref={tint}><strong>{entry.emoji} {entry.code} · {entry.title}</strong><span>{percent(entry.progressBps)} feito</span></div>
    {children}
  </>;
}

function Card({ item, draggable, dragging, onDragStart, onDragEnd }: Readonly<{ item: Initiative; draggable: boolean; dragging: boolean; onDragStart: () => void; onDragEnd: () => void }>) {
  const { openItem, areaColor, areaLabel } = useRoadmap();
  const tint = useTint(areaColor(item.area));
  return <article className={styles.initiativeCard} data-dragging={dragging ? "" : undefined} data-health={item.health} data-testid={`card-${item.code}`} draggable={draggable}
    onClick={() => openItem(item.code)} onDragEnd={onDragEnd} onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.code); onDragStart(); }}
    onKeyDown={(event) => { if (event.key === "Enter") openItem(item.code); }} ref={tint} role="button" tabIndex={0}>
    <div className={styles.listRow}><span className={styles.code}>{item.code}</span><HealthBadge compact health={item.health} reasons={item.healthReasons} /></div>
    <h4>{item.title}</h4>
    <div className={styles.cardMeta}><StatusPill compact status={item.status} /><span>{areaLabel(item.area)}</span>{item.ownerLabel ? <span>{item.ownerLabel}</span> : null}{item.endDate ? <span>até {dateLabel(item.endDate, false)}</span> : item.whenLabel ? <span>{item.whenLabel}</span> : null}{item.critical ? <Badge tone="danger">crítico</Badge> : null}{item.tasksTotal ? <span>{item.tasksDone}/{item.tasksTotal}</span> : null}</div>
  </article>;
}

// ---------------------------------------------------------------------------------------------------------
// Tabela com edição na linha, ordenação e CSV
// ---------------------------------------------------------------------------------------------------------
type SortKey = "code" | "title" | "status" | "horizon" | "owner" | "endDate" | "priority" | "health" | "progress";
const healthOrder: Readonly<Record<Health, number>> = { RED: 0, YELLOW: 1, GREEN: 2, NO_DATE: 3, DONE: 4 };

function Table({ items }: Readonly<{ items: readonly Initiative[] }>) {
  const { run, canManage, objective, areaLabel, busy } = useRoadmap();
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "code", asc: true });
  const sorted = useMemo(() => {
    const value = (item: Initiative): string | number => {
      switch (sort.key) {
        case "code": return Number(item.code.replace(/\D/g, "")) || 0;
        case "title": return item.title;
        case "status": return initiativeStatuses.indexOf(item.status);
        case "horizon": return horizonCodes.indexOf(item.horizon);
        case "owner": return item.ownerLabel ?? "~";
        case "endDate": return item.endDate ?? "9999";
        case "priority": return item.priority;
        case "health": return healthOrder[item.health];
        case "progress": return item.progressBps;
      }
    };
    return [...items].sort((left, right) => { const a = value(left), b = value(right); const result = a < b ? -1 : a > b ? 1 : 0; return sort.asc ? result : -result; });
  }, [items, sort]);
  const header = (key: SortKey, label: string) => <th aria-sort={sort.key === key ? (sort.asc ? "ascending" : "descending") : undefined}><button onClick={() => setSort((current) => ({ key, asc: current.key === key ? !current.asc : true }))} type="button">{label}{sort.key === key ? (sort.asc ? " ↑" : " ↓") : ""}</button></th>;
  const update = (item: Initiative, patch: Record<string, unknown>, message: string) => {
    if (patch.status === "BLOQUEADO" && !item.blocker) { window.alert("Para bloquear, abra o check-in e diga o que bloqueia."); return; }
    void run({ action: "UPDATE", entityType: "INITIATIVE", id: item.id, patch }, message);
  };
  function exportCsv() {
    const rows = [["Código", "Título", "Objetivo", "Área", "Status", "Horizonte", "Início", "Fim", "Responsável", "Prioridade", "Crítico", "Progresso %", "Saúde", "Próximo passo"],
      ...sorted.map((item) => [item.code, item.title, objective(item.objectiveId)?.code ?? "", areaLabel(item.area), initiativeStatusMeta[item.status].label, horizonLabels[item.horizon], item.startDate ?? "", item.endDate ?? "", item.ownerLabel ?? "", String(item.priority), item.critical ? "sim" : "não", String(Math.round(item.progressBps / 100)), healthLabels[item.health], item.nextStep ?? ""])];
    const csv = rows.map((row) => row.map((cell) => /[";\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "roadmap-iniciativas.csv"; link.click(); URL.revokeObjectURL(url);
  }
  return <Panel action={<button className={styles.button} data-size="sm" onClick={exportCsv} type="button">Baixar CSV</button>} id="rm-table" title="Iniciativas">
    <div className={styles.tableWrap}>
      <table>
        <thead><tr>{header("code", "Código")}{header("title", "Iniciativa")}<th>Obj.</th>{header("status", "Status")}{header("horizon", "Horizonte")}{header("owner", "Responsável")}{header("endDate", "Fim")}{header("priority", "Prior.")}{header("progress", "Feito")}{header("health", "Saúde")}</tr></thead>
        <tbody>{sorted.map((item) => <tr key={item.id}>
          <td><ItemLink code={item.code} /></td>
          <td>{item.title}{item.critical ? <> <Badge tone="danger">crítico</Badge></> : null}</td>
          <td>{objective(item.objectiveId)?.code}</td>
          <td>{canManage ? <select aria-label={`Status de ${item.code}`} className={styles.inlineInput} disabled={busy} onChange={(event) => update(item, { status: event.target.value as InitiativeStatus }, `${item.code} atualizada.`)} value={item.status}>{initiativeStatuses.map((status) => <option key={status} value={status}>{initiativeStatusMeta[status].emoji} {initiativeStatusMeta[status].label}</option>)}</select> : <StatusPill status={item.status} />}</td>
          <td>{canManage ? <select aria-label={`Horizonte de ${item.code}`} className={styles.inlineInput} disabled={busy} onChange={(event) => update(item, { horizon: event.target.value }, `${item.code} atualizada.`)} value={item.horizon}>{horizonCodes.map((code) => <option key={code} value={code}>{horizonLabels[code]}</option>)}</select> : horizonLabels[item.horizon]}</td>
          <td>{canManage ? <InlineText item={item} name="ownerLabel" value={item.ownerLabel ?? ""} /> : item.ownerLabel ?? "—"}</td>
          <td>{canManage ? <InlineDate item={item} value={item.endDate} /> : dateLabel(item.endDate)}</td>
          <td>{canManage ? <select aria-label={`Prioridade de ${item.code}`} className={styles.inlineInput} disabled={busy} onChange={(event) => update(item, { priority: Number(event.target.value) }, `${item.code} atualizada.`)} value={item.priority}>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}</select> : item.priority}</td>
          <td>{percent(item.progressBps)}</td>
          <td><HealthBadge health={item.health} reasons={item.healthReasons} /></td>
        </tr>)}</tbody>
      </table>
    </div>
  </Panel>;
}

function InlineText({ item, name, value }: Readonly<{ item: Initiative; name: "ownerLabel"; value: string }>) {
  const { run, busy } = useRoadmap();
  return <input aria-label={`Responsável de ${item.code}`} className={styles.inlineInput} defaultValue={value} disabled={busy} key={`${item.id}:${value}`} maxLength={160}
    onBlur={(event) => { const next = event.target.value.trim(); if (next !== value) void run({ action: "UPDATE", entityType: "INITIATIVE", id: item.id, patch: { [name]: next || null } }, `${item.code} atualizada.`); }}
    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />;
}

function InlineDate({ item, value }: Readonly<{ item: Initiative; value: string | null }>) {
  const { run, busy } = useRoadmap();
  return <input aria-label={`Fim de ${item.code}`} className={styles.inlineInput} defaultValue={value ?? ""} disabled={busy} key={`${item.id}:${value}`} type="date"
    onBlur={(event) => { const next = event.target.value || null; if (next !== value) void run({ action: "UPDATE", entityType: "INITIATIVE", id: item.id, patch: { endDate: next } }, `${item.code} atualizada.`); }} />;
}

// ---------------------------------------------------------------------------------------------------------
// Quadro de status: área × status, com os códigos em cada célula
// ---------------------------------------------------------------------------------------------------------
function StatusGrid({ items }: Readonly<{ items: readonly Initiative[] }>) {
  const { data } = useRoadmap();
  const statuses = initiativeStatuses.filter((status) => items.some((item) => item.status === status));
  return <Panel description="Cada célula mostra quantas iniciativas da área estão naquele status. Clique no código para abrir." id="rm-statusgrid" title="Quadro de status">
    <div className={styles.boardScroll}>
      <table className={styles.statusGrid}>
        <thead><tr><th>Área</th>{statuses.map((status) => <th key={status}><StatusPill status={status} /></th>)}<th>Total</th></tr></thead>
        <tbody>{data.areas.map((area) => {
          const own = items.filter((item) => item.area === area.code);
          if (!own.length) return null;
          return <tr key={area.code}><th scope="row">{area.label}</th>
            {statuses.map((status) => { const cell = own.filter((item) => item.status === status); return <td data-count={cell.length} key={status}>{cell.length ? <><span className={styles.statusCount}>{cell.length}</span><span className={styles.statusChips}>{cell.map((item) => <ItemLink code={item.code} key={item.id}>{item.code}</ItemLink>)}</span></> : null}</td>; })}
            <td><span className={styles.statusCount}>{own.length}</span></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </Panel>;
}
