"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

import type { getRoadmapService } from "@/modules/roadmap/application/roadmap-service";
import { initiativeStatusMeta, type InitiativeStatus, type KpiUnit } from "@/modules/roadmap/domain/roadmap-contracts";
import { healthEmoji, healthLabels, type Health } from "@/modules/roadmap/domain/roadmap-rules";

import styles from "./roadmap.module.css";

type Service = ReturnType<typeof getRoadmapService>;
type AnyScreen = Awaited<ReturnType<Service["screen"]>>;
export type RoadmapData = Extract<AnyScreen, { empty: false }>;
export type EmptyRoadmapData = Extract<AnyScreen, { empty: true }>;
export type Initiative = RoadmapData["initiatives"][number];
export type Kpi = RoadmapData["kpis"][number];
export type Objective = RoadmapData["objectives"][number];
export type Milestone = RoadmapData["milestones"][number];
export type Decision = RoadmapData["decisions"][number];
export type Risk = RoadmapData["risks"][number];
export type Trigger = RoadmapData["triggers"][number];
export type MetricState = Kpi["current"]["state"];

export const roadmapBase = "/financeiro/estrategia";

// ---------------------------------------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------------------------------------
const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const moneyCents = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function formatUnit(unit: KpiUnit, value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  switch (unit) {
    case "CENTS": {
      const reais = value / 100;
      if (compact && Math.abs(reais) >= 1_000_000) return `R$ ${decimal.format(reais / 1_000_000)} mi`;
      if (compact && Math.abs(reais) >= 10_000) return `R$ ${integer.format(Math.round(reais / 1000))} mil`;
      return Math.abs(reais) >= 1000 ? money.format(reais) : moneyCents.format(reais);
    }
    case "BPS": return `${decimal.format(value / 100)}%`;
    case "SECONDS": return value >= 120 ? `${decimal.format(value / 60)} min` : `${integer.format(value)} s`;
    case "BOOLEAN": return value >= 1 ? "Sim" : "Não";
    default: return integer.format(value);
  }
}

/** Valor do KPI respeitando o estado: Indisponível e Sem base nunca viram zero. */
export function metricText(unit: KpiUnit, current: Readonly<{ state: string; value: number | null }>, compact = false) {
  if (current.state === "NOT_AVAILABLE") return "Indisponível";
  if (current.state === "NO_DENOMINATOR") return "Sem base";
  if (current.state === "NOT_APPLICABLE" || current.value === null) return "—";
  return formatUnit(unit, current.value, compact);
}

/** Converte o que a pessoa digita para a unidade gravada (BPS ← %, CENTS ← R$). */
export function parseUnitInput(unit: KpiUnit, raw: string): number | null {
  const clean = raw.trim().replace(/\s|R\$|%/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!clean) return null;
  const value = Number(clean);
  if (!Number.isFinite(value)) return null;
  if (unit === "BPS") return Math.round(value * 100);
  if (unit === "CENTS") return Math.round(value * 100);
  return Math.round(value);
}
export function unitInputValue(unit: KpiUnit, value: number | null) {
  if (value === null) return "";
  if (unit === "BPS" || unit === "CENTS") return String(value / 100).replace(".", ",");
  return String(value);
}
export const unitHint: Readonly<Record<KpiUnit, string>> = { COUNT: "número", CENTS: "em R$", BPS: "em %", SECONDS: "em segundos", BOOLEAN: "1 = sim, 0 = não" };

export function dateLabel(date: string | null | undefined, withYear = true) {
  if (!date) return "—";
  return withYear ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(2, 4)}` : `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}
export function monthLabel(month: string) { return `${months[Number(month.slice(5, 7)) - 1]}/${month.slice(2, 4)}`; }
export function dateTimeLabel(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
}
export const percent = (bps: number | null | undefined) => bps === null || bps === undefined ? "—" : `${integer.format(Math.round(bps / 100))}%`;

export function key() { return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`; }

// ---------------------------------------------------------------------------------------------------------
// Contexto: dados, comando com trava otimista e drawer por URL (?item=T17)
// ---------------------------------------------------------------------------------------------------------
type Notice = Readonly<{ kind: "error" | "success" | "warning"; message: string }> | null;
type CommandResult = Readonly<{ ok: boolean; result?: Record<string, unknown> }>;
type RoadmapContextValue = Readonly<{
  data: RoadmapData;
  busy: boolean;
  notice: Notice;
  setNotice: (notice: Notice) => void;
  run: (payload: Record<string, unknown>, success: string) => Promise<CommandResult>;
  openItem: (code: string | null) => void;
  openCode: string | null;
  canManage: boolean;
  canApprove: boolean;
  objective: (id: string | null | undefined) => Objective | undefined;
  kpi: (id: string) => Kpi | undefined;
  initiative: (id: string) => Initiative | undefined;
  areaLabel: (code: string) => string;
  areaColor: (code: string) => string;
  refreshKey: number;
}>;
const RoadmapContext = createContext<RoadmapContextValue | null>(null);

export function useRoadmap() {
  const value = useContext(RoadmapContext);
  if (!value) throw new Error("useRoadmap fora do RoadmapProvider.");
  return value;
}

function readItemFromUrl() {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("item");
}

/** SNAPSHOT não leva revisão e IMPORT nem roadmap: os esquemas são estritos. */
function commandBody(payload: Record<string, unknown>, roadmapId: string, expectedRevision: number) {
  if (payload.action === "IMPORT") return { idempotencyKey: key(), ...payload };
  if (payload.action === "SNAPSHOT") return { idempotencyKey: key(), roadmapId, ...payload };
  return { idempotencyKey: key(), roadmapId, expectedRevision, ...payload };
}

export function RoadmapProvider({ data, initialItem, children }: Readonly<{ data: RoadmapData; initialItem: string | null; children: ReactNode }>) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [openCode, setOpenCode] = useState<string | null>(initialItem);
  const [refreshKey, setRefreshKey] = useState(0);
  // A revisão mais nova que conhecemos: a da tela ou a devolvida pelo último comando (evita conflito falso entre cliques seguidos).
  const latestRevision = useRef(0);

  const run = useCallback(async (payload: Record<string, unknown>, success: string): Promise<CommandResult> => {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch("/api/roadmap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(commandBody(payload, data.roadmap.id, Math.max(data.roadmap.revision, latestRevision.current))) });
      const body = await response.json().catch(() => null) as { result?: Record<string, unknown>; error?: { code?: string; message?: string } } | null;
      if (!response.ok) {
        if (body?.error?.code === "ROADMAP_REVISION_CONFLICT") { setNotice({ kind: "warning", message: body.error.message ?? "Alguém mudou isso agora. Recarregamos os dados." }); router.refresh(); setRefreshKey((value) => value + 1); return { ok: false }; }
        setNotice({ kind: "error", message: body?.error?.message ?? "Não foi possível salvar." });
        return { ok: false };
      }
      const next = Number(body?.result?.revision);
      if (Number.isFinite(next)) latestRevision.current = Math.max(latestRevision.current, next);
      setNotice({ kind: "success", message: success });
      router.refresh();
      setRefreshKey((value) => value + 1);
      return { ok: true, result: body?.result ?? {} };
    } catch {
      setNotice({ kind: "error", message: "Falha de conexão. Tente de novo." });
      return { ok: false };
    } finally { setBusy(false); }
  }, [data.roadmap.id, data.roadmap.revision, router]);

  const openItem = useCallback((code: string | null) => {
    setOpenCode(code);
    const url = new URL(window.location.href);
    if (code) url.searchParams.set("item", code); else url.searchParams.delete("item");
    window.history.replaceState(window.history.state, "", url.toString());
  }, []);

  const value = useMemo<RoadmapContextValue>(() => {
    const objectives = new Map(data.objectives.map((item) => [item.id, item]));
    const kpis = new Map(data.kpis.map((item) => [item.id, item]));
    const initiatives = new Map(data.initiatives.map((item) => [item.id, item]));
    const areas = new Map(data.areas.map((item) => [item.code, item]));
    return {
      data, busy, notice, setNotice, run, openItem, openCode: openCode ?? readItemFromUrl(), canManage: data.permissions.manage, canApprove: data.permissions.approve,
      objective: (id) => id ? objectives.get(id) : undefined, kpi: (id) => kpis.get(id), initiative: (id) => initiatives.get(id),
      areaLabel: (code) => areas.get(code)?.label ?? code, areaColor: (code) => areas.get(code)?.color ?? "#64748b", refreshKey,
    };
  }, [data, busy, notice, run, openItem, openCode, refreshKey]);
  return <RoadmapContext.Provider value={value}>{children}</RoadmapContext.Provider>;
}

// ---------------------------------------------------------------------------------------------------------
// Peças visuais pequenas
// ---------------------------------------------------------------------------------------------------------
/**
 * Cor dinâmica (objetivo, área) aplicada como variável CSS depois da hidratação: a CSP bloqueia atributos
 * style no HTML do servidor (style-src-attr 'none'), mas permite CSSOM no cliente.
 */
export function useTint(color: string | null | undefined, name = "--tint") {
  return useCallback((element: HTMLElement | SVGElement | null) => { if (element && color) element.style.setProperty(name, color); }, [color, name]);
}

export function Dot({ color, size = 10, label }: Readonly<{ color: string; size?: number; label?: string }>) {
  return <svg aria-hidden={label ? undefined : true} aria-label={label} className={styles.dot} height={size} role={label ? "img" : undefined} viewBox="0 0 10 10" width={size}><circle cx={5} cy={5} fill={color} r={5} /></svg>;
}

export function StatusPill({ status, compact = false }: Readonly<{ status: InitiativeStatus; compact?: boolean }>) {
  const meta = initiativeStatusMeta[status];
  return <span className={styles.statusPill} data-status={status} title={meta.meaning}><span aria-hidden="true">{meta.emoji}</span>{compact ? null : meta.label}</span>;
}

export function HealthBadge({ health, reasons, compact = false }: Readonly<{ health: Health; reasons?: readonly string[]; compact?: boolean }>) {
  return <span className={styles.health} data-health={health} title={reasons?.join("\n")}><span aria-hidden="true">{healthEmoji[health]}</span>{compact ? <span className={styles.srOnly}>{healthLabels[health]}</span> : healthLabels[health]}</span>;
}

export function Badge({ tone = "neutral", children, title }: Readonly<{ tone?: "neutral" | "danger" | "warning" | "info" | "success" | "purple"; children: ReactNode; title?: string }>) {
  return <span className={styles.badge} data-tone={tone} title={title}>{children}</span>;
}

export function ProgressBar({ bps, color, label }: Readonly<{ bps: number; color?: string; label?: string }>) {
  const width = Math.max(0, Math.min(100, bps / 100));
  return <svg aria-label={label ?? `${Math.round(width)}% feito`} className={styles.progress} preserveAspectRatio="none" role="img" viewBox="0 0 100 6">
    <rect className={styles.progressTrack} height={6} rx={3} width={100} />
    <rect className={styles.growX} fill={color ?? "var(--rm-accent)"} height={6} rx={3} width={width} />
  </svg>;
}

export function KpiValue({ kpi, compact = false }: Readonly<{ kpi: Kpi; compact?: boolean }>) {
  const text = metricText(kpi.unit, kpi.current, compact);
  const note = [kpi.current.note, kpi.code === "K01" || kpi.sourceRef === "meetings.show_rate" ? "Comparecimento = realizadas ÷ agendadas (não é o show rate do catálogo, que divide por realizadas + no-show)." : null].filter(Boolean).join("\n");
  return <span className={styles.kpiValue} data-state={kpi.current.state} data-tone={kpi.evaluation.tone} title={note || undefined}>
    {text}{kpi.current.state === "PARTIAL" ? <span className={styles.tag}>parcial</span> : null}
  </span>;
}

export function Notice() {
  const { notice, setNotice } = useRoadmap();
  if (!notice) return null;
  return <div className={styles.notice} data-kind={notice.kind} role={notice.kind === "error" ? "alert" : "status"}>
    <span>{notice.message}</span>
    <button aria-label="Fechar aviso" onClick={() => setNotice(null)} type="button">×</button>
  </div>;
}

export function Panel({ title, description, action, children, className, id }: Readonly<{ title: string; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; id?: string }>) {
  return <section aria-labelledby={id ? `${id}-title` : undefined} className={`${styles.panel} ${className ?? ""}`} id={id}>
    <header className={styles.panelHeader}><div><h2 id={id ? `${id}-title` : undefined}>{title}</h2>{description ? <p>{description}</p> : null}</div>{action}</header>
    {children}
  </section>;
}

/** Link para abrir o drawer de um item (código como T17, K09, M1, D-02). */
export function ItemLink({ code, children, className }: Readonly<{ code: string; children?: ReactNode; className?: string }>) {
  const { openItem } = useRoadmap();
  return <button className={`${styles.itemLink} ${className ?? ""}`} onClick={() => openItem(code)} type="button">{children ?? code}</button>;
}
