"use client";

import { useId, useState, type ReactNode } from "react";

import { initiativeStatusMeta, initiativeStatuses, type InitiativeStatus, type KpiUnit } from "@/modules/roadmap/domain/roadmap-contracts";

import { formatUnit, monthLabel, useRoadmap, useTint, type Initiative } from "./roadmap-ui";
import styles from "./roadmap.module.css";

/**
 * Gráficos em SVG puro: a CSP do CRM bloqueia atributos style no HTML do servidor, então cores vêm de
 * atributos de apresentação (fill/stroke) e a posição do tooltip só é definida no cliente, depois do hover.
 */

type Tip = Readonly<{ x: number; y: number; content: ReactNode }> | null;

function Tooltip({ tip, width, height }: Readonly<{ tip: Tip; width: number; height: number }>) {
  if (!tip) return null;
  return <div className={styles.tooltip} ref={(element) => { if (element) { element.style.left = `${(tip.x / width) * 100}%`; element.style.top = `${(tip.y / height) * 100}%`; } }}>{tip.content}</div>;
}

const statusColor = (status: InitiativeStatus) => initiativeStatusMeta[status].color;

// ---------------------------------------------------------------------------------------------------------
// Anel de progresso do objetivo
// ---------------------------------------------------------------------------------------------------------
export function Ring({ bps, color, label }: Readonly<{ bps: number; color: string; label: string }>) {
  const radius = 26, circumference = 2 * Math.PI * radius;
  const value = Math.max(0, Math.min(10_000, bps)) / 10_000;
  return <svg aria-label={label} className={styles.ring} role="img" viewBox="0 0 64 64">
    <circle className={styles.ringTrack} cx={32} cy={32} fill="none" r={radius} strokeWidth={7} />
    <circle className={styles.fade} cx={32} cy={32} fill="none" r={radius} stroke={color} strokeDasharray={`${value * circumference} ${circumference}`} strokeLinecap="round" strokeWidth={7} transform="rotate(-90 32 32)" />
    <text dominantBaseline="central" textAnchor="middle" x={32} y={33}>{Math.round(value * 100)}%</text>
  </svg>;
}

// ---------------------------------------------------------------------------------------------------------
// Sparkline (histórico do KPI)
// ---------------------------------------------------------------------------------------------------------
export function Sparkline({ values, color = "var(--rm-accent)", label }: Readonly<{ values: readonly (number | null)[]; color?: string; label: string }>) {
  const points = values.map((value, index) => ({ value, index })).filter((item): item is { value: number; index: number } => item.value !== null);
  if (points.length < 2) return <svg aria-hidden="true" className={styles.spark} viewBox="0 0 88 26" />;
  const min = Math.min(...points.map((item) => item.value)), max = Math.max(...points.map((item) => item.value));
  const x = (index: number) => 2 + (index / Math.max(1, values.length - 1)) * 84;
  const y = (value: number) => max === min ? 13 : 23 - ((value - min) / (max - min)) * 20;
  const path = points.map((item, index) => `${index ? "L" : "M"}${x(item.index).toFixed(1)},${y(item.value).toFixed(1)}`).join(" ");
  const last = points.at(-1)!;
  return <svg aria-label={label} className={styles.spark} role="img" viewBox="0 0 88 26">
    <path className={styles.drawLine} d={path} fill="none" pathLength={1} stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} />
    <circle cx={x(last.index)} cy={y(last.value)} fill={color} r={2.5} />
  </svg>;
}

// ---------------------------------------------------------------------------------------------------------
// Rosca de status
// ---------------------------------------------------------------------------------------------------------
export function StatusDonut({ counts }: Readonly<{ counts: Readonly<Record<InitiativeStatus, number>> }>) {
  const [active, setActive] = useState<InitiativeStatus | null>(null);
  const entries = initiativeStatuses.map((status) => ({ status, count: counts[status] ?? 0 })).filter((item) => item.count > 0);
  const total = entries.reduce((sum, item) => sum + item.count, 0);
  const radius = 70, circumference = 2 * Math.PI * radius;
  const offsets = entries.reduce<number[]>((list, item, index) => { list.push(index === 0 ? 0 : list[index - 1]! + (entries[index - 1]!.count / Math.max(1, total)) * circumference); return list; }, []);
  const shown = active ? entries.find((item) => item.status === active) : null;
  return <div className={styles.donutWrap}>
    <svg aria-label={`${total} iniciativas por status`} className={styles.svg} role="img" viewBox="0 0 180 180">
      {entries.map((item, index) => {
        const length = (item.count / Math.max(1, total)) * circumference;
        return <circle className={styles.focusable} cx={90} cy={90} data-dim={active && active !== item.status ? "" : undefined} fill="none" key={item.status}
          onMouseEnter={() => setActive(item.status)} onMouseLeave={() => setActive(null)} r={radius} stroke={statusColor(item.status)}
          strokeDasharray={`${Math.max(0, length - 1.5)} ${circumference}`} strokeDashoffset={-offsets[index]!} strokeWidth={22} transform="rotate(-90 90 90)"><title>{`${initiativeStatusMeta[item.status].label}: ${item.count}`}</title></circle>;
      })}
      <text dominantBaseline="central" fontSize={26} fontWeight={700} textAnchor="middle" x={90} y={84}>{shown ? shown.count : total}</text>
      <text dominantBaseline="central" textAnchor="middle" x={90} y={108}>{shown ? initiativeStatusMeta[shown.status].label : "iniciativas"}</text>
    </svg>
    <ul className={styles.donutLegend}>
      {entries.map((item) => <li data-active={active === item.status ? "" : undefined} key={item.status} onMouseEnter={() => setActive(item.status)} onMouseLeave={() => setActive(null)}>
        <span aria-hidden="true">{initiativeStatusMeta[item.status].emoji}</span><span>{initiativeStatusMeta[item.status].label}</span><b>{item.count}</b>
      </li>)}
    </ul>
  </div>;
}

// ---------------------------------------------------------------------------------------------------------
// Barras empilhadas área × status
// ---------------------------------------------------------------------------------------------------------
export function AreaStatusBars({ rows }: Readonly<{ rows: readonly Readonly<{ code: string; counts: Readonly<Record<InitiativeStatus, number>> }>[] }>) {
  const { areaLabel } = useRoadmap();
  const [tip, setTip] = useState<Tip>(null);
  const width = 640, rowHeight = 26, left = 150, height = rows.length * rowHeight + 8;
  const max = Math.max(1, ...rows.map((row) => Object.values(row.counts).reduce((sum, value) => sum + value, 0)));
  const scale = (width - left - 30) / max;
  return <div className={styles.chartWrap}>
    <svg aria-label="Iniciativas por área e status" className={styles.svg} role="img" viewBox={`0 0 ${width} ${height}`}>
      {rows.map((row, index) => {
        let x = left;
        const total = Object.values(row.counts).reduce((sum, value) => sum + value, 0);
        const y = index * rowHeight + 4;
        return <g key={row.code}>
          <text dominantBaseline="central" textAnchor="end" x={left - 8} y={y + 9}>{areaLabel(row.code)}</text>
          {initiativeStatuses.filter((status) => row.counts[status]).map((status) => {
            const w = row.counts[status] * scale;
            const rect = <rect className={styles.growX} fill={statusColor(status)} height={18} key={status} onMouseEnter={() => setTip({ x: x + w / 2, y, content: <><b>{row.counts[status]}</b><span>{areaLabel(row.code)} · {initiativeStatusMeta[status].label}</span></> })} onMouseLeave={() => setTip(null)} rx={3} width={Math.max(0, w - 1.5)} x={x} y={y} />;
            x += w;
            return rect;
          })}
          <text dominantBaseline="central" x={x + 6} y={y + 9}>{total}</text>
        </g>;
      })}
    </svg>
    <Tooltip height={height} tip={tip} width={width} />
  </div>;
}

// ---------------------------------------------------------------------------------------------------------
// Burn-up: entregues × planejadas (acumulado por mês)
// ---------------------------------------------------------------------------------------------------------
export function Burnup({ data }: Readonly<{ data: Readonly<{ months: readonly string[]; planned: readonly number[]; actual: readonly (number | null)[]; total: number }> }>) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 640, height = 240, pad = { l: 34, r: 14, t: 12, b: 28 };
  const max = Math.max(1, data.total, ...data.planned);
  const n = data.months.length;
  const x = (index: number) => pad.l + (n <= 1 ? 0 : (index / (n - 1)) * (width - pad.l - pad.r));
  const y = (value: number) => height - pad.b - (value / max) * (height - pad.t - pad.b);
  const line = (values: readonly (number | null)[]) => values.map((value, index) => value === null ? null : `${x(index).toFixed(1)},${y(value).toFixed(1)}`).filter(Boolean).map((point, index) => `${index ? "L" : "M"}${point}`).join(" ");
  const ticks = [0, Math.round(max / 2), max];
  return <div className={styles.chart}>
    <div className={styles.chartWrap}>
      <svg aria-label="Burn-up de iniciativas entregues contra o planejado" className={styles.svg} role="img" viewBox={`0 0 ${width} ${height}`}>
        {ticks.map((tick) => <g key={tick}><line className={styles.gridLine} x1={pad.l} x2={width - pad.r} y1={y(tick)} y2={y(tick)} /><text dominantBaseline="central" textAnchor="end" x={pad.l - 6} y={y(tick)}>{tick}</text></g>)}
        {data.months.map((month, index) => <text key={month} textAnchor="middle" x={x(index)} y={height - 8}>{monthLabel(month)}</text>)}
        <path className={styles.drawLine} d={line(data.planned)} fill="none" pathLength={1} stroke="var(--rm-muted)" strokeDasharray="5 4" strokeWidth={2} />
        <path className={styles.drawLine} d={line(data.actual)} fill="none" pathLength={1} stroke="var(--rm-accent)" strokeWidth={2.5} />
        {data.actual.map((value, index) => value === null ? null : <circle cx={x(index)} cy={y(value)} fill="var(--rm-accent)" key={index} r={hover === index ? 5 : 3} />)}
        {data.months.map((month, index) => <rect fill="transparent" height={height - pad.t - pad.b} key={month} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} width={Math.max(8, (width - pad.l - pad.r) / Math.max(1, n))} x={x(index) - (width - pad.l - pad.r) / Math.max(1, n) / 2} y={pad.t} />)}
      </svg>
      <Tooltip height={height} tip={hover === null ? null : { x: x(hover), y: y(Math.max(data.planned[hover] ?? 0, data.actual[hover] ?? 0)), content: <><b>{monthLabel(data.months[hover]!)}</b><span>Entregues: {data.actual[hover] ?? "—"}</span><span>Planejadas: {data.planned[hover]}</span></> }} width={width} />
    </div>
    <div className={styles.legend}><span><Swatch color="var(--rm-accent)" />Entregues (rodando ou concluídas)</span><span><Swatch color="var(--rm-muted)" dashed />Planejadas pela data de fim</span><span>Total: {data.total}</span></div>
  </div>;
}

function Swatch({ color, dashed = false }: Readonly<{ color: string; dashed?: boolean }>) {
  return <svg aria-hidden="true" height={8} viewBox="0 0 18 8" width={18}><line stroke={color} strokeDasharray={dashed ? "4 3" : undefined} strokeWidth={2.5} x1={0} x2={18} y1={4} y2={4} /></svg>;
}

// ---------------------------------------------------------------------------------------------------------
// Funil do mês (realizado × meta do MAPA)
// ---------------------------------------------------------------------------------------------------------
type FunnelStep = Readonly<{ key: string; label: string; actual: number | null; target: number | null }>;
export function Funnel({ steps, title }: Readonly<{ steps: readonly FunnelStep[]; title: string }>) {
  const width = 640, rowHeight = 40, height = steps.length * rowHeight + 4, left = 150;
  const max = Math.max(1, ...steps.flatMap((step) => [step.actual ?? 0, step.target ?? 0]));
  const scale = (width - left - 120) / max;
  return <svg aria-label={title} className={styles.svg} role="img" viewBox={`0 0 ${width} ${height}`}>
    {steps.map((step, index) => {
      const y = index * rowHeight + 4;
      const ratio = step.actual !== null && step.target ? step.actual / step.target : null;
      const tone = ratio === null ? "var(--rm-muted)" : ratio >= 1 ? "var(--rm-green)" : ratio >= .8 ? "var(--rm-yellow)" : "var(--rm-red)";
      return <g key={step.key}>
        <text dominantBaseline="central" textAnchor="end" x={left - 8} y={y + 14}>{step.label}</text>
        {step.target ? <rect fill="none" height={26} rx={5} stroke="var(--rm-muted)" strokeDasharray="4 3" width={step.target * scale} x={left} y={y + 1} /> : null}
        {step.actual !== null ? <rect className={styles.growX} fill={tone} height={20} rx={4} width={Math.max(2, step.actual * scale)} x={left} y={y + 4} /> : null}
        <text dominantBaseline="central" x={left + Math.max(step.actual ?? 0, step.target ?? 0) * scale + 8} y={y + 14}>{step.actual === null ? "Indisponível" : formatUnit("COUNT", step.actual)}{step.target ? ` de ${formatUnit("COUNT", step.target)}` : ""}{ratio !== null ? ` (${Math.round(ratio * 100)}%)` : ""}</text>
      </g>;
    })}
  </svg>;
}

// ---------------------------------------------------------------------------------------------------------
// Quadrante impacto × esforço
// ---------------------------------------------------------------------------------------------------------
export function Quadrant({ initiatives, onOpen }: Readonly<{ initiatives: readonly Initiative[]; onOpen: (code: string) => void }>) {
  const { objective } = useRoadmap();
  const [tip, setTip] = useState<Tip>(null);
  const size = 520, pad = 36, inner = size - pad * 2;
  const placed = initiatives.filter((item) => item.impact !== null && item.effort !== null && item.status !== "DESCARTADO");
  const x = (effort: number) => pad + effort * inner;
  const y = (impact: number) => size - pad - impact * inner;
  return <div className={styles.chart}>
    <div className={styles.chartWrap}>
      <svg aria-label="Quadrante impacto por esforço" className={styles.svg} role="img" viewBox={`0 0 ${size} ${size}`}>
        <rect fill="color-mix(in srgb, var(--rm-green) 7%, transparent)" height={inner / 2} width={inner / 2} x={pad} y={pad} />
        <rect fill="color-mix(in srgb, var(--rm-red) 6%, transparent)" height={inner / 2} width={inner / 2} x={pad + inner / 2} y={pad + inner / 2} />
        <rect fill="none" height={inner} stroke="var(--rm-line)" width={inner} x={pad} y={pad} />
        <line stroke="var(--rm-line)" x1={pad + inner / 2} x2={pad + inner / 2} y1={pad} y2={size - pad} />
        <line stroke="var(--rm-line)" x1={pad} x2={size - pad} y1={pad + inner / 2} y2={pad + inner / 2} />
        <text className={styles.quadrantLabel} x={pad + 8} y={pad + 16}>Ganho rápido</text>
        <text className={styles.quadrantLabel} textAnchor="end" x={size - pad - 8} y={pad + 16}>Aposta grande</text>
        <text className={styles.quadrantLabel} x={pad + 8} y={size - pad - 8}>Tarefa de fundo</text>
        <text className={styles.quadrantLabel} textAnchor="end" x={size - pad - 8} y={size - pad - 8}>Evitar</text>
        <text textAnchor="middle" x={size / 2} y={size - 8}>Esforço →</text>
        <text textAnchor="middle" transform={`rotate(-90 12 ${size / 2})`} x={12} y={size / 2}>Impacto →</text>
        {placed.map((item) => {
          const cx = x(item.effort!), cy = y(item.impact!);
          const color = objective(item.objectiveId)?.color ?? "#64748b";
          return <circle aria-label={`${item.code} ${item.title}`} className={styles.bubble} cx={cx} cy={cy} fill={color} fillOpacity={.75} key={item.id}
            onBlur={() => setTip(null)} onClick={() => onOpen(item.code)} onFocus={() => setTip({ x: cx, y: cy, content: <><b>{item.code}</b><span>{item.title}</span></> })}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(item.code); } }}
            onMouseEnter={() => setTip({ x: cx, y: cy, content: <><b>{item.code} · {objective(item.objectiveId)?.code}</b><span>{item.title}</span><span>Impacto {Math.round(item.impact! * 100)}% · Esforço {Math.round(item.effort! * 100)}%</span></> })}
            onMouseLeave={() => setTip(null)} r={item.critical ? 9 : 6.5} role="button" stroke={item.critical ? "var(--rm-red)" : "var(--card)"} strokeWidth={item.critical ? 2.5 : 1.5} tabIndex={0} />;
        })}
      </svg>
      <Tooltip height={size} tip={tip} width={size} />
    </div>
    <p className={`${styles.muted} ${styles.small}`}>{placed.length} de {initiatives.length} iniciativas têm impacto e esforço preenchidos. Borda vermelha = caminho crítico; cor = objetivo.</p>
  </div>;
}

// ---------------------------------------------------------------------------------------------------------
// KPI: realizado × meta (tracejada) × linha de base (pontilhada)
// ---------------------------------------------------------------------------------------------------------
export function KpiChart({ unit, history, targets, baseline, target, label }: Readonly<{
  unit: KpiUnit; label: string;
  history: readonly Readonly<{ label: string; value: number | null }>[];
  targets: readonly Readonly<{ month: string; value: number }>[];
  baseline: number | null; target: number | null;
}>) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const width = 320, height = 130, pad = { l: 8, r: 8, t: 10, b: 20 };
  const labels = history.length ? history.map((item) => item.label) : targets.map((item) => monthLabel(item.month));
  const n = Math.max(1, labels.length);
  const targetByLabel = new Map(targets.map((item) => [monthLabel(item.month), item.value]));
  const all = [...history.map((item) => item.value), ...targets.map((item) => item.value), baseline, target].filter((value): value is number => value !== null);
  if (!all.length) return <p className={`${styles.muted} ${styles.small}`}>Sem leituras ainda. Lance a primeira leitura para ver a evolução.</p>;
  const min = Math.min(0, ...all), max = Math.max(...all, 1);
  const x = (index: number) => pad.l + (n <= 1 ? (width - pad.l - pad.r) / 2 : (index / (n - 1)) * (width - pad.l - pad.r));
  const y = (value: number) => height - pad.b - ((value - min) / (max - min || 1)) * (height - pad.t - pad.b);
  const path = (values: readonly (number | null)[]) => {
    let started = false;
    return values.map((value, index) => { if (value === null) { started = false; return ""; } const command = started ? "L" : "M"; started = true; return `${command}${x(index).toFixed(1)},${y(value).toFixed(1)}`; }).join(" ");
  };
  const targetLine = labels.map((item) => targetByLabel.get(item) ?? null);
  return <div className={styles.chartWrap}>
    <svg aria-describedby={id} aria-label={label} className={styles.svg} role="img" viewBox={`0 0 ${width} ${height}`}>
      {baseline !== null ? <line stroke="var(--rm-muted)" strokeDasharray="1 4" strokeLinecap="round" strokeWidth={1.5} x1={pad.l} x2={width - pad.r} y1={y(baseline)} y2={y(baseline)} /> : null}
      {target !== null ? <line stroke="var(--rm-green)" strokeDasharray="6 4" strokeWidth={1.2} x1={pad.l} x2={width - pad.r} y1={y(target)} y2={y(target)} /> : null}
      {targetLine.some((value) => value !== null) ? <path d={path(targetLine)} fill="none" stroke="var(--rm-muted)" strokeDasharray="5 4" strokeWidth={1.5} /> : null}
      {history.length ? <path className={styles.drawLine} d={path(history.map((item) => item.value))} fill="none" pathLength={1} stroke="var(--rm-accent)" strokeWidth={2.2} /> : null}
      {history.map((item, index) => item.value === null ? null : <circle cx={x(index)} cy={y(item.value)} fill="var(--rm-accent)" key={index} r={hover === index ? 4.5 : 2.8} />)}
      {labels.map((item, index) => (index === 0 || index === n - 1 || n <= 6) ? <text fontSize={9} key={index} textAnchor={index === 0 && n > 1 ? "start" : index === n - 1 && n > 1 ? "end" : "middle"} x={x(index)} y={height - 5}>{item}</text> : null)}
      {labels.map((_, index) => <rect fill="transparent" height={height - pad.b} key={index} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} width={(width - pad.l - pad.r) / n} x={x(index) - (width - pad.l - pad.r) / n / 2} y={0} />)}
    </svg>
    <span className={styles.srOnly} id={id}>Linha azul: realizado. Tracejada: meta. Pontilhada: linha de base.</span>
    <Tooltip height={height} tip={hover === null ? null : { x: x(hover), y: y(history[hover]?.value ?? targetLine[hover] ?? baseline ?? 0), content: <><b>{labels[hover]}</b><span>Realizado: {formatUnit(unit, history[hover]?.value ?? null)}</span>{targetLine[hover] !== null && targetLine[hover] !== undefined ? <span>Meta: {formatUnit(unit, targetLine[hover])}</span> : null}</> }} width={width} />
  </div>;
}

export function ChartLegendKpi() {
  return <div className={styles.legend}><span><Swatch color="var(--rm-accent)" />Realizado</span><span><Swatch color="var(--rm-muted)" dashed />Meta do mês</span><span><Swatch color="var(--rm-green)" dashed />Meta final</span><span>··· Linha de base</span></div>;
}

/** Faixa colorida (cor de objetivo/área) aplicada pelo CSSOM. */
export function Tinted({ color, className, children, as = "div" }: Readonly<{ color: string; className?: string; children: ReactNode; as?: "div" | "section" | "article" | "li" }>) {
  const ref = useTint(color);
  const Tag = as;
  return <Tag className={className} ref={ref}>{children}</Tag>;
}
