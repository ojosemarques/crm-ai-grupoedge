"use client";

import { useRef, useState, type PointerEvent } from "react";

import { monthLabel } from "./growth-plan-format";
import styles from "./growth-plan-panel.module.css";

/**
 * Gráficos do Forecasting. Ao passar o mouse, só o item sob o cursor fica em foco (o resto esmaece)
 * e o tooltip mostra o valor daquele item. Entrada animada; respeita prefers-reduced-motion via CSS.
 */
export type ChartSeries = Readonly<{ key: string; label: string; color: string; values: readonly (number | null)[] }>;
type Focus = Readonly<{ series: string | null; index: number | null }>;
const none: Focus = { series: null, index: null };
const W = 720, H = 260, TOP = 22, BOTTOM = 222, RIGHT = 16;
const isNum = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value);

/** Amostra de cor em SVG: a CSP (style-src-attr 'none') bloqueia atributos style no HTML do servidor. */
export function Swatch({ color }: Readonly<{ color: string }>) {
  return <svg aria-hidden="true" className={styles.swatch} viewBox="0 0 9 9"><rect fill={color} height={9} rx={2.5} width={9} /></svg>;
}

/** Barra horizontal em SVG (largura em %), animada na entrada. */
export function Track({ color, percent, className }: Readonly<{ color: string; percent: number; className?: string | undefined }>) {
  const width = Math.max(0, Math.min(100, percent));
  return <svg aria-hidden="true" className={`${styles.track} ${className ?? ""}`} preserveAspectRatio="none" viewBox="0 0 100 10"><rect className={styles.growX} fill={color} height={10} width={width} /></svg>;
}

function dimmed(focus: Focus, series: string, index?: number) {
  if (focus.series === null && focus.index === null) return undefined;
  if (focus.series !== null && focus.series !== series) return true;
  if (index !== undefined && focus.index !== null && focus.index !== index) return true;
  return undefined;
}

function Legend({ series, focus, onFocus }: Readonly<{ series: readonly ChartSeries[]; focus: Focus; onFocus: (focus: Focus) => void }>) {
  return <div className={styles.legend} onPointerLeave={() => onFocus(none)}>
    {series.map((item) => <span className={styles.legendItem} data-dim={focus.series !== null && focus.series !== item.key ? true : undefined} key={item.key} onPointerEnter={() => onFocus({ series: item.key, index: null })}><Swatch color={item.color} />{item.label}</span>)}
  </div>;
}

function Tooltip({ x, y, title, rows }: Readonly<{ x: number; y: number; title: string; rows: readonly { label: string; color: string; value: string }[] }>) {
  return <div className={styles.tooltip} role="status" style={{ left: `${x / W * 100}%`, top: `${y / H * 100}%` }}>
    <strong>{title}</strong>
    {rows.map((row) => <span key={row.label}>{row.color === "transparent" ? <i /> : <Swatch color={row.color} />}{row.label}<b>{row.value}</b></span>)}
  </div>;
}

function scale(values: readonly number[]) {
  const min = Math.min(0, ...values), max = Math.max(0, ...values);
  const span = max - min || 1;
  return { min, max, y: (value: number) => BOTTOM - (value - min) / span * (BOTTOM - TOP) };
}

function Grid({ min, max, y, left, format }: Readonly<{ min: number; max: number; y: (value: number) => number; left: number; format: (value: number) => string }>) {
  const ticks = [0, 1, 2, 3].map((step) => min + (max - min) * step / 3);
  return <g>
    {ticks.map((tick) => <g key={tick}><line className={styles.gridLine} x1={left} x2={W - RIGHT} y1={y(tick)} y2={y(tick)} /><text x={left - 8} y={y(tick) + 4} textAnchor="end">{format(tick)}</text></g>)}
    {min < 0 ? <line className={styles.zeroLine} x1={left} x2={W - RIGHT} y1={y(0)} y2={y(0)} /> : null}
  </g>;
}

function pointerIn(svg: SVGSVGElement | null, event: PointerEvent) {
  const box = svg?.getBoundingClientRect();
  if (!box) return null;
  return { x: (event.clientX - box.left) / box.width * W, y: (event.clientY - box.top) / box.height * H };
}

/** Linhas comparadas (ex.: caixa no fim do mês, plano × projeção). Foca a série e o ponto mais próximos do cursor. */
export function LineChart({ months, series, format, label }: Readonly<{ months: readonly string[]; series: readonly ChartSeries[]; format: (value: number) => string; label: string }>) {
  const [focus, setFocus] = useState<Focus>(none);
  const ref = useRef<SVGSVGElement>(null);
  const left = 84;
  const { min, max, y } = scale(series.flatMap((item) => item.values.filter(isNum)));
  const x = (index: number) => left + (months.length > 1 ? index * (W - left - RIGHT - 12) / (months.length - 1) : (W - left) / 2) + 6;
  function move(event: PointerEvent<SVGSVGElement>) {
    const point = pointerIn(ref.current, event);
    if (!point) return;
    let index = 0;
    for (let i = 1; i < months.length; i += 1) if (Math.abs(x(i) - point.x) < Math.abs(x(index) - point.x)) index = i;
    let best: string | null = null, distance = Infinity;
    for (const item of series) { const value = item.values[index]; if (isNum(value) && Math.abs(y(value) - point.y) < distance) { distance = Math.abs(y(value) - point.y); best = item.key; } }
    setFocus({ series: best, index });
  }
  const focused = focus.index !== null && focus.series ? series.find((item) => item.key === focus.series) : undefined;
  const focusValue = focused && focus.index !== null ? focused.values[focus.index] : null;
  return <div className={styles.chart}>
    <Legend series={series} focus={focus} onFocus={setFocus} />
    <div className={styles.chartWrap}>
      <svg ref={ref} className={styles.svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} onPointerMove={move} onPointerLeave={() => setFocus(none)}>
        <Grid min={min} max={max} y={y} left={left} format={format} />
        {focus.index !== null ? <line className={styles.crosshair} x1={x(focus.index)} x2={x(focus.index)} y1={TOP} y2={BOTTOM} /> : null}
        {series.map((item) => {
          const points = item.values.flatMap((value, index) => isNum(value) ? [[x(index), y(value)] as const] : []);
          const path = points.map(([px, py], index) => `${index ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join(" ");
          return <g className={styles.focusable} data-dim={dimmed(focus, item.key)} key={item.key}>
            <path className={styles.drawLine} d={path} fill="none" pathLength={1} stroke={item.color} strokeLinecap="round" strokeLinejoin="round" strokeWidth={focus.series === item.key ? 3 : 2} />
            {item.values.map((value, index) => isNum(value) ? <circle className={styles.point} cx={x(index)} cy={y(value)} data-active={focus.series === item.key && focus.index === index ? true : undefined} fill="var(--card)" key={index} r={focus.series === item.key && focus.index === index ? 6 : 3.5} stroke={item.color} strokeWidth={2} /> : null)}
          </g>;
        })}
        {months.map((month, index) => <text key={month} x={x(index)} y={H - 10} textAnchor="middle" data-active={focus.index === index ? true : undefined}>{monthLabel(month)}</text>)}
      </svg>
      {focused && focus.index !== null && isNum(focusValue) ? <Tooltip x={x(focus.index)} y={y(focusValue)} title={monthLabel(months[focus.index]!)} rows={[{ label: focused.label, color: focused.color, value: format(focusValue) }]} /> : null}
    </div>
  </div>;
}

/** Barras agrupadas (ex.: contratos novos: plano × realizado × projeção). */
export function GroupedBars({ months, series, format, label }: Readonly<{ months: readonly string[]; series: readonly ChartSeries[]; format: (value: number) => string; label: string }>) {
  const [focus, setFocus] = useState<Focus>(none);
  const left = 48;
  const { min, max, y } = scale(series.flatMap((item) => item.values.filter(isNum)));
  const slot = (W - left - RIGHT) / months.length;
  const bar = Math.min(20, (slot - 18) / series.length - 3);
  const barX = (index: number, position: number) => left + index * slot + (slot - series.length * (bar + 3)) / 2 + position * (bar + 3);
  const focused = focus.series && focus.index !== null ? series.find((item) => item.key === focus.series) : undefined;
  const focusValue = focused && focus.index !== null ? focused.values[focus.index] : null;
  return <div className={styles.chart}>
    <Legend series={series} focus={focus} onFocus={setFocus} />
    <div className={styles.chartWrap}>
      <svg className={styles.svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} onPointerLeave={() => setFocus(none)}>
        <Grid min={min} max={max} y={y} left={left} format={format} />
        {months.map((month, index) => <g key={month}>
          {series.map((item, position) => {
            const value = item.values[index];
            if (!isNum(value)) return null;
            const top = Math.min(y(value), y(0)), height = Math.max(1, Math.abs(y(value) - y(0)));
            return <rect className={`${styles.focusable} ${styles.growBar}`} data-dim={dimmed(focus, item.key, index)} fill={item.color} height={height} key={item.key} onPointerEnter={() => setFocus({ series: item.key, index })} rx={4} width={bar} x={barX(index, position)} y={top} />;
          })}
          <text x={left + index * slot + slot / 2} y={H - 10} textAnchor="middle" data-active={focus.index === index ? true : undefined}>{monthLabel(month)}</text>
        </g>)}
      </svg>
      {focused && focus.index !== null && isNum(focusValue) ? <Tooltip x={barX(focus.index, series.indexOf(focused)) + bar / 2} y={Math.min(y(focusValue), y(0))} title={monthLabel(months[focus.index]!)} rows={[{ label: focused.label, color: focused.color, value: format(focusValue) }]} /> : null}
    </div>
  </div>;
}

/** Barras empilhadas (ex.: custos por linha). Foca o segmento sob o cursor e mostra também o total do mês. */
export function StackedBars({ months, series, format, label }: Readonly<{ months: readonly string[]; series: readonly ChartSeries[]; format: (value: number) => string; label: string }>) {
  const [focus, setFocus] = useState<Focus>(none);
  const left = 84;
  const totals = months.map((_, index) => series.reduce((sum, item) => sum + Math.max(0, item.values[index] ?? 0), 0));
  const { min, max, y } = scale(totals);
  const slot = (W - left - RIGHT) / months.length;
  const bar = Math.min(52, slot - 26);
  const segments = months.map((_, index) => {
    let base = 0;
    return series.map((item) => { const value = Math.max(0, item.values[index] ?? 0); const segment = { key: item.key, value, from: base, to: base + value }; base += value; return segment; });
  });
  const focused = focus.series && focus.index !== null ? series.find((item) => item.key === focus.series) : undefined;
  const focusSegment = focused && focus.index !== null ? segments[focus.index]!.find((item) => item.key === focused.key) : undefined;
  return <div className={styles.chart}>
    <Legend series={series} focus={focus} onFocus={setFocus} />
    <div className={styles.chartWrap}>
      <svg className={styles.svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} onPointerLeave={() => setFocus(none)}>
        <Grid min={min} max={max} y={y} left={left} format={format} />
        {months.map((month, index) => <g key={month}>
          <g className={styles.growBar}>{segments[index]!.map((segment) => segment.value > 0 ? <rect className={styles.focusable} data-dim={dimmed(focus, segment.key, index)} fill={series.find((item) => item.key === segment.key)!.color} height={Math.max(1, y(segment.from) - y(segment.to) - 2)} key={segment.key} onPointerEnter={() => setFocus({ series: segment.key, index })} width={bar} x={left + index * slot + (slot - bar) / 2} y={y(segment.to)} /> : null)}</g>
          <text x={left + index * slot + slot / 2} y={H - 10} textAnchor="middle" data-active={focus.index === index ? true : undefined}>{monthLabel(month)}</text>
        </g>)}
      </svg>
      {focused && focusSegment && focus.index !== null ? <Tooltip x={left + focus.index * slot + slot / 2} y={y(focusSegment.to)} title={monthLabel(months[focus.index]!)} rows={[{ label: focused.label, color: focused.color, value: format(focusSegment.value) }, { label: "Total do mês", color: "transparent", value: format(totals[focus.index]!) }]} /> : null}
    </div>
  </div>;
}

/** Barras horizontais comparadas (ex.: funil semestral plano × projeção). */
export function HorizontalCompare({ rows, series, format }: Readonly<{ rows: readonly { key: string; label: string }[]; series: readonly ChartSeries[]; format: (value: number) => string }>) {
  const [focus, setFocus] = useState<Focus>(none);
  const max = Math.max(1, ...series.flatMap((item) => item.values.filter(isNum)));
  return <div className={styles.chart}>
    <Legend series={series} focus={focus} onFocus={setFocus} />
    <div className={styles.hbars} onPointerLeave={() => setFocus(none)}>
      {rows.map((row, index) => <div className={styles.hbarRow} key={row.key}>
        <strong data-dim={focus.index !== null && focus.index !== index ? true : undefined}>{row.label}</strong>
        <div className={styles.hbarTracks}>
          {series.map((item) => {
            const value = item.values[index];
            const active = focus.series === item.key && focus.index === index;
            return <div className={`${styles.hbarTrack} ${styles.focusable}`} data-dim={dimmed(focus, item.key, index)} key={item.key} onPointerEnter={() => setFocus({ series: item.key, index })}>
              <Track color={item.color} percent={isNum(value) ? Math.max(0.5, value / max * 100) : 0} />
              {active && isNum(value) ? <span className={styles.hbarValue}>{item.label}: <b>{format(value)}</b></span> : null}
            </div>;
          })}
        </div>
      </div>)}
    </div>
  </div>;
}
