"use client";

import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { initiativeStatusMeta } from "@/modules/roadmap/domain/roadmap-contracts";
import { addDays, daysBetween } from "@/modules/roadmap/domain/roadmap-rules";

import { dateLabel, HealthBadge, ItemLink, monthLabel, Panel, StatusPill, useRoadmap, type Initiative } from "./roadmap-ui";
import styles from "./roadmap.module.css";

type Zoom = "mes" | "trimestre";
type Drag = Readonly<{ id: string; mode: "move" | "start" | "end"; originX: number; start: string; end: string }>;

const LABEL = 270, ROW = 30, HEAD = 46;

export function TimelineView() {
  const { data, run, canManage, openItem, objective } = useRoadmap();
  const [zoom, setZoom] = useState<Zoom>("mes");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [drag, setDrag] = useState<Drag | null>(null);
  const [delta, setDelta] = useState(0);
  const svgRef = useRef<SVGSVGElement>(null);

  const dated = data.initiatives.filter((item) => item.startDate || item.endDate);
  const undated = data.initiatives.filter((item) => !item.startDate && !item.endDate && item.status !== "DESCARTADO");
  const range = useMemo(() => {
    const dates = [data.roadmap.periodStart, data.roadmap.periodEnd, ...dated.flatMap((item) => [item.startDate, item.endDate]), ...data.milestones.map((item) => item.date)].filter((value): value is string => Boolean(value)).sort();
    return { start: `${dates[0]!.slice(0, 7)}-01`, end: dates.at(-1)! };
  }, [data, dated]);
  const pxPerDay = zoom === "mes" ? 4 : 1.6;
  const totalDays = daysBetween(range.start, range.end) + 31;
  const width = LABEL + totalDays * pxPerDay + 20;
  const x = (date: string) => LABEL + daysBetween(range.start, date) * pxPerDay;

  type Row = { kind: "group"; objectiveId: string } | { kind: "item"; item: Initiative };
  const rows: Row[] = data.objectives.flatMap((entry) => {
    const own = dated.filter((item) => item.objectiveId === entry.id).sort((left, right) => (left.startDate ?? left.endDate ?? "").localeCompare(right.startDate ?? right.endDate ?? ""));
    if (!own.length) return [];
    return [{ kind: "group" as const, objectiveId: entry.id }, ...(collapsed.has(entry.id) ? [] : own.map((item) => ({ kind: "item" as const, item })))];
  });
  const height = HEAD + rows.length * ROW + 10;

  const months: string[] = [];
  for (let cursor = range.start; cursor <= addDays(range.end, 31); cursor = addDays(`${cursor.slice(0, 7)}-01`, 32).slice(0, 7) + "-01") months.push(cursor.slice(0, 7));

  function begin(event: ReactPointerEvent, item: Initiative, mode: Drag["mode"]) {
    if (!canManage) return;
    event.stopPropagation();
    (event.target as Element).setPointerCapture(event.pointerId);
    const start = item.startDate ?? item.endDate!, end = item.endDate ?? item.startDate!;
    setDrag({ id: item.id, mode, originX: event.clientX, start, end }); setDelta(0);
  }
  function scale() { const svg = svgRef.current; return svg ? svg.viewBox.baseVal.width / svg.getBoundingClientRect().width : 1; }
  function moveTo(event: ReactPointerEvent) { if (drag) setDelta(Math.round(((event.clientX - drag.originX) * scale()) / pxPerDay)); }
  function shifted(current: Drag, days: number) {
    if (current.mode === "move") return { start: addDays(current.start, days), end: addDays(current.end, days) };
    if (current.mode === "start") { const start = addDays(current.start, days); return { start: start > current.end ? current.end : start, end: current.end }; }
    const end = addDays(current.end, days); return { start: current.start, end: end < current.start ? current.start : end };
  }
  async function finish(item: Initiative) {
    const current = drag; setDrag(null);
    if (!current) return;
    if (delta === 0) { setDelta(0); openItem(item.code); return; }
    const next = shifted(current, delta); setDelta(0);
    const patch: Record<string, unknown> = {};
    if (next.start !== item.startDate) patch.startDate = next.start;
    if (next.end !== item.endDate) patch.endDate = next.end;
    if (Object.keys(patch).length) await run({ action: "UPDATE", entityType: "INITIATIVE", id: item.id, patch }, `Datas de ${item.code}: ${dateLabel(next.start)} → ${dateLabel(next.end)}.`);
  }

  return <>
    <div className={styles.listRow}>
      <div aria-label="Zoom" className={styles.segmented} role="group">
        <button aria-pressed={zoom === "mes"} onClick={() => setZoom("mes")} type="button">Mês</button>
        <button aria-pressed={zoom === "trimestre"} onClick={() => setZoom("trimestre")} type="button">Trimestre</button>
      </div>
      <div className={styles.legend}>
        <span><svg aria-hidden="true" height={10} width={16}><rect fill="var(--rm-accent)" height={10} rx={3} width={16} /></svg>Cor = status</span>
        <span><svg aria-hidden="true" height={10} width={16}><rect fill="none" height={9} rx={3} stroke="var(--rm-red)" strokeWidth={2} width={15} x={.5} y={.5} /></svg>Caminho crítico</span>
        <span><svg aria-hidden="true" height={10} width={16}><rect fill="url(#rm-hatch-legend)" height={10} rx={3} width={16} /><defs><pattern height={6} id="rm-hatch-legend" patternTransform="rotate(45)" patternUnits="userSpaceOnUse" width={6}><rect fill="#991b1b" height={6} width={6} /><line stroke="#fff" strokeWidth={2} x1={0} x2={0} y1={0} y2={6} /></pattern></defs></svg>Bloqueada</span>
        <span>◆ Marco</span><span className={styles.overdue}>┊ Hoje</span>
        {canManage ? <span>Arraste a barra para mover; puxe as pontas para mudar início e fim.</span> : null}
      </div>
    </div>
    <div className={styles.gantt}>
      <svg aria-label="Linha do tempo das iniciativas" className={styles.ganttSvg} height={height} onPointerMove={moveTo} ref={svgRef} role="img" viewBox={`0 0 ${width} ${height}`} width={width}>
        <defs>
          <pattern height={8} id="rm-hatch" patternTransform="rotate(45)" patternUnits="userSpaceOnUse" width={8}><rect fill="#991b1b" height={8} width={8} /><line stroke="rgba(255,255,255,.55)" strokeWidth={3} x1={0} x2={0} y1={0} y2={8} /></pattern>
        </defs>
        {data.horizons.filter((item) => item.startDate && item.endDate).map((horizon, index) => <g key={horizon.code}>
          <rect fill={index % 2 ? "transparent" : "var(--rm-soft)"} height={height - HEAD + 22} opacity={.7} width={Math.max(0, x(horizon.endDate!) - x(horizon.startDate!))} x={x(horizon.startDate!)} y={HEAD - 22} />
          <text className={styles.ganttMuted} x={x(horizon.startDate!) + 4} y={HEAD - 10}>{horizon.label}</text>
        </g>)}
        {months.map((month) => <g key={month}>
          <line stroke="var(--rm-line)" x1={x(`${month}-01`)} x2={x(`${month}-01`)} y1={14} y2={height} />
          {zoom === "mes" || ["01", "04", "07", "10"].includes(month.slice(5)) ? <text className={styles.ganttMuted} x={x(`${month}-01`) + 4} y={14}>{zoom === "mes" ? monthLabel(month) : `T${Math.ceil(Number(month.slice(5)) / 3)}/${month.slice(2, 4)}`}</text> : null}
        </g>)}
        {data.milestones.map((milestone) => <g className={styles.ganttGroup} key={milestone.id} onClick={() => openItem(milestone.code)}>
          <line stroke="var(--rm-purple)" strokeDasharray="2 3" x1={x(milestone.date)} x2={x(milestone.date)} y1={HEAD - 4} y2={height} />
          <path d={`M${x(milestone.date)},${HEAD - 14} l6,6 l-6,6 l-6,-6 z`} fill="var(--rm-purple)"><title>{`${milestone.code} · ${milestone.title} (${dateLabel(milestone.date)})`}</title></path>
          <text className={styles.ganttMuted} x={x(milestone.date) + 8} y={HEAD - 4}>{milestone.code}</text>
        </g>)}
        {rows.map((row, index) => {
          const y = HEAD + index * ROW;
          if (row.kind === "group") {
            const entry = objective(row.objectiveId)!;
            const isCollapsed = collapsed.has(entry.id);
            return <g className={styles.ganttGroup} key={`g-${entry.id}`} onClick={() => setCollapsed((current) => { const next = new Set(current); if (next.has(entry.id)) next.delete(entry.id); else next.add(entry.id); return next; })}>
              <rect fill={entry.color} height={ROW - 6} opacity={.12} width={width} x={0} y={y + 3} />
              <text fontWeight={700} x={8} y={y + 19}>{isCollapsed ? "▸" : "▾"} {entry.emoji} {entry.code} · {entry.title}</text>
            </g>;
          }
          const item = row.item;
          const active = drag?.id === item.id ? shifted(drag, delta) : null;
          const start = active?.start ?? item.startDate ?? item.endDate!;
          const end = active?.end ?? item.endDate ?? item.startDate!;
          const left = x(start), barWidth = Math.max(6, x(end) - left + pxPerDay);
          const color = initiativeStatusMeta[item.status].color;
          return <g key={item.id}>
            <text x={8} y={y + 19}><tspan fontWeight={600}>{item.code}</tspan> {item.title.length > 34 ? `${item.title.slice(0, 33)}…` : item.title}</text>
            <g aria-label={`${item.code}: ${dateLabel(start)} a ${dateLabel(end)}`} className={styles.ganttBar} data-editable={canManage ? "" : undefined} onKeyDown={(event) => { if (event.key === "Enter") openItem(item.code); }} role="button" tabIndex={0}
              onPointerDown={(event) => begin(event, item, "move")} onPointerUp={() => void finish(item)}
              onClick={(event) => { if (!canManage) { event.stopPropagation(); openItem(item.code); } }}>
              <rect fill={item.status === "BLOQUEADO" ? "url(#rm-hatch)" : color} height={ROW - 12} opacity={item.status === "DESCARTADO" || item.status === "PAUSADO" ? .45 : 1} rx={5} stroke={item.critical ? "var(--rm-red)" : "none"} strokeWidth={item.critical ? 2.5 : 0} width={barWidth} x={left} y={y + 6} />
              {item.progressBps > 0 && item.progressBps < 10_000 ? <rect fill="rgba(0,0,0,.18)" height={4} rx={2} width={(barWidth * item.progressBps) / 10_000} x={left} y={y + ROW - 10} /> : null}
              {canManage ? <>
                <rect className={styles.ganttHandle} height={ROW - 12} onPointerDown={(event) => begin(event, item, "start")} width={8} x={left - 2} y={y + 6} />
                <rect className={styles.ganttHandle} height={ROW - 12} onPointerDown={(event) => begin(event, item, "end")} width={8} x={left + barWidth - 6} y={y + 6} />
              </> : null}
              <title>{`${item.code} · ${item.title}\n${initiativeStatusMeta[item.status].label} · ${dateLabel(start)} a ${dateLabel(end)}${item.critical ? "\nCaminho crítico" : ""}`}</title>
            </g>
            {active ? <text className={styles.ganttMuted} x={left + barWidth + 6} y={y + 19}>{dateLabel(start)} → {dateLabel(end)}</text> : null}
          </g>;
        })}
        {data.today >= range.start && data.today <= range.end ? <g><line className={styles.ganttToday} x1={x(data.today)} x2={x(data.today)} y1={HEAD - 22} y2={height} /><text fill="var(--rm-red)" fontSize={10} x={x(data.today) + 4} y={HEAD - 24}>hoje</text></g> : null}
      </svg>
    </div>
    <Panel description="Iniciativas sem início nem fim: dê uma data para entrarem na linha do tempo." id="rm-undated" title={`Sem data (${undated.length})`}>
      {undated.length ? <ul className={styles.list}>{undated.map((item) => <li key={item.id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={item.code} />{item.title}{item.whenLabel ? <span className={styles.muted}>· {item.whenLabel}</span> : null}</span><span className={styles.actions}><StatusPill compact status={item.status} /><HealthBadge compact health={item.health} /></span></div></li>)}</ul> : <p className={styles.muted}>Todas têm data.</p>}
    </Panel>
  </>;
}
