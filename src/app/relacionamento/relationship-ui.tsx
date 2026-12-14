"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { healthLabels, itemKindLabels, itemStatusLabels, openItemStatuses, phaseLabels, renderMessage, type Health, type ItemKind, type ItemStatus, type RelationshipPhase } from "@/modules/relationship/domain/relationship-rules";
import { workspaceDateAt, workspaceLocalDateTimeAt } from "@/shared/core/time/workspace-time";

import styles from "./relationship.module.css";
import type { Client, Item, RelationshipScreen } from "./relationship-types";

export { styles };

// ---------------------------------------------------------------------------------------------------------
// Formatação (sempre no fuso do workspace)
// ---------------------------------------------------------------------------------------------------------
const weekdays = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

export function localDay(iso: string | null | undefined, timeZone: string) {
  return iso ? workspaceDateAt(new Date(iso), timeZone) : null;
}
export function dayLabel(localDate: string | null | undefined, withYear = false) {
  if (!localDate) return "—";
  return withYear ? `${localDate.slice(8, 10)}/${localDate.slice(5, 7)}/${localDate.slice(0, 4)}` : `${localDate.slice(8, 10)}/${localDate.slice(5, 7)}`;
}
export function dateText(iso: string | null | undefined, timeZone: string, withYear = false) {
  return dayLabel(localDay(iso, timeZone), withYear);
}
export function dateTimeText(iso: string | null | undefined, timeZone: string) {
  if (!iso) return "—";
  const local = workspaceLocalDateTimeAt(new Date(iso), timeZone);
  const weekday = weekdays[new Date(`${local.slice(0, 10)}T12:00:00Z`).getUTCDay()];
  return `${weekday} ${dayLabel(local.slice(0, 10))} ${local.slice(11, 16)}`;
}
export function inputDateTime(iso: string | null | undefined, timeZone: string) {
  return iso ? workspaceLocalDateTimeAt(new Date(iso), timeZone) : "";
}
export function inputDate(iso: string | null | undefined, timeZone: string) {
  return iso ? workspaceDateAt(new Date(iso), timeZone) : "";
}
export function relativeDue(iso: string | null | undefined, data: RelationshipScreen) {
  const day = localDay(iso, data.timeZone);
  if (!day) return "sem prazo";
  const diff = Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${data.today}T12:00:00Z`)) / 86_400_000);
  if (diff === 0) return "hoje";
  if (diff === 1) return "amanhã";
  if (diff === -1) return "ontem";
  if (diff < 0) return `${-diff} dias atrás`;
  if (diff < 7) return `${weekdays[new Date(`${day}T12:00:00Z`).getUTCDay()]} ${dayLabel(day)}`;
  return dayLabel(day);
}
export function daysSince(iso: string | null | undefined, data: RelationshipScreen) {
  const day = localDay(iso, data.timeZone);
  if (!day) return null;
  return Math.round((Date.parse(`${data.today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000);
}
export function isOpen(item: Pick<Item, "status">) {
  return openItemStatuses.includes(item.status as ItemStatus);
}
export function isLate(item: Pick<Item, "status" | "dueAt">, now: string) {
  return isOpen(item) && Boolean(item.dueAt) && Date.parse(item.dueAt!) < Date.parse(now);
}
/** Dia D relativo à integração: D-2, D0, D+7. */
export function dLabel(client: Pick<Client, "integratedAt" | "integrationAt">, data: RelationshipScreen) {
  const anchor = client.integratedAt ?? client.integrationAt;
  const since = daysSince(anchor, data);
  if (since === null) return null;
  return since === 0 ? "D0" : since > 0 ? `D+${since}` : `D${since}`;
}

// ---------------------------------------------------------------------------------------------------------
// Selos
// ---------------------------------------------------------------------------------------------------------
type Tone = "neutral" | "success" | "warning" | "danger" | "info";
export function Badge({ tone = "neutral", children, title }: Readonly<{ tone?: Tone; children: ReactNode; title?: string | undefined }>) {
  return <span className={styles.badge} data-tone={tone} title={title}>{children}</span>;
}
const healthTone: Readonly<Record<Health, Tone>> = { HEALTHY: "success", ATTENTION: "warning", RISK: "danger", UNKNOWN: "neutral" };
const healthIcon: Readonly<Record<Health, string>> = { HEALTHY: "●", ATTENTION: "▲", RISK: "■", UNKNOWN: "○" };
export function HealthBadge({ health, suggested, reasons }: Readonly<{ health: string; suggested?: string | null; reasons?: readonly string[] }>) {
  const value = (health in healthLabels ? health : "UNKNOWN") as Health;
  const hint = suggested && suggested !== value ? `Sugestão automática: ${healthLabels[suggested as Health] ?? suggested}${reasons?.length ? ` (${reasons.join("; ")})` : ""}` : reasons?.length ? reasons.join("; ") : undefined;
  return <Badge tone={healthTone[value]} title={hint}>{healthIcon[value]} {healthLabels[value]}{suggested && suggested !== value ? " *" : ""}</Badge>;
}
export function PhaseBadge({ phase }: Readonly<{ phase: string }>) {
  return <span className={styles.badge} data-tone="neutral" data-phase={phase}><span className={styles.phaseDot} />{phaseLabels[phase as RelationshipPhase] ?? phase}</span>;
}
const statusTone: Readonly<Record<ItemStatus, Tone>> = { OPEN: "neutral", IN_PROGRESS: "info", WAITING_CLIENT: "warning", DONE: "success", SKIPPED: "neutral", CANCELLED: "neutral" };
export function StatusBadge({ status }: Readonly<{ status: string }>) {
  return <Badge tone={statusTone[status as ItemStatus] ?? "neutral"}>{itemStatusLabels[status as ItemStatus] ?? status}</Badge>;
}
const kindTone: Readonly<Record<ItemKind, Tone>> = { DO: "neutral", ASK_CLIENT: "warning", MEETING: "info", DELIVERY: "success", DEMAND: "danger" };
export function KindBadge({ kind }: Readonly<{ kind: string }>) {
  return <Badge tone={kindTone[kind as ItemKind] ?? "neutral"}>{itemKindLabels[kind as ItemKind] ?? kind}</Badge>;
}

// ---------------------------------------------------------------------------------------------------------
// Contexto: dados da tela, comandos e navegação por URL
// ---------------------------------------------------------------------------------------------------------
type Notice = Readonly<{ kind: "success" | "error" | "warning" | "info"; message: string }>;
type RunResult = Readonly<{ ok: boolean; result?: Record<string, unknown> | undefined }>;
type Ctx = Readonly<{
  data: RelationshipScreen;
  busy: boolean;
  notice: Notice | null;
  setNotice: (notice: Notice | null) => void;
  run: (payload: Record<string, unknown>, success?: string) => Promise<RunResult>;
  setQuery: (patch: Record<string, string | null>) => void;
  openClient: (id: string | null) => void;
  copy: (text: string, label?: string) => Promise<void>;
  messageFor: (client: Client, template: string) => string;
}>;
const RelationshipContext = createContext<Ctx | null>(null);

export function useRelationship() {
  const value = useContext(RelationshipContext);
  if (!value) throw new Error("RelationshipProvider ausente.");
  return value;
}

function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function RelationshipProvider({ data, children }: Readonly<{ data: RelationshipScreen; children: ReactNode }>) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const run = useCallback(async (payload: Record<string, unknown>, success?: string): Promise<RunResult> => {
    setBusy(true);
    try {
      const response = await fetch("/api/relationship", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idempotencyKey: newKey(), ...payload }) });
      const body = await response.json().catch(() => null) as { result?: Record<string, unknown>; error?: { message?: string } } | null;
      if (!response.ok) {
        setNotice({ kind: "error", message: body?.error?.message ?? "Não foi possível salvar. Tente de novo." });
        return { ok: false };
      }
      if (success) setNotice({ kind: "success", message: success });
      router.refresh();
      return { ok: true, result: body?.result };
    } catch {
      setNotice({ kind: "error", message: "Sem conexão com o servidor. Tente de novo." });
      return { ok: false };
    } finally {
      setBusy(false);
    }
  }, [router]);

  const setQuery = useCallback((patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams?.toString() ?? "");
    for (const [name, value] of Object.entries(patch)) {
      if (value === null || value === "") next.delete(name);
      else next.set(name, value);
    }
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [pathname, router, searchParams]);

  const openClient = useCallback((id: string | null) => setQuery({ cliente: id }), [setQuery]);

  const copy = useCallback(async (text: string, label = "Texto copiado. Cole no grupo do WhatsApp.") => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ kind: "success", message: label });
    } catch {
      setNotice({ kind: "warning", message: "O navegador bloqueou a cópia. Selecione o texto e copie manualmente." });
    }
  }, []);

  const messageFor = useCallback((client: Client, template: string) => renderMessage(template, {
    cliente: client.name,
    responsavel: client.ownerName ?? data.me.name,
    vendedor: client.sellerName,
    data_integracao: client.integrationAt ? dateTimeText(client.integrationAt, data.timeZone) : null,
    link_formulario: client.formLinkActive ? "(link do formulário: gere em Formulário na ficha)" : null,
    plano_30: client.plan30, plano_60: client.plan60, plano_90: client.plan90,
  }), [data.me.name, data.timeZone]);

  const value = useMemo(() => ({ data, busy, notice, setNotice, run, setQuery, openClient, copy, messageFor }), [data, busy, notice, run, setQuery, openClient, copy, messageFor]);
  return <RelationshipContext.Provider value={value}>{children}</RelationshipContext.Provider>;
}

export function NoticeBar() {
  const { notice, setNotice } = useRelationship();
  if (!notice) return null;
  return <div className={styles.notice} data-kind={notice.kind} role={notice.kind === "error" ? "alert" : "status"}>
    <span>{notice.message}</span>
    <button type="button" aria-label="Fechar aviso" onClick={() => setNotice(null)}>×</button>
  </div>;
}

export function MemberSelect({ value, onChange, allowEmpty = true, label = "Responsável", id }: Readonly<{ value: string | null; onChange: (value: string | null) => void; allowEmpty?: boolean; label?: string; id?: string }>) {
  const { data } = useRelationship();
  return <select id={id} aria-label={label} className={styles.select} value={value ?? ""} onChange={(event) => onChange(event.target.value || null)}>
    {allowEmpty ? <option value="">Sem responsável</option> : null}
    {data.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
  </select>;
}
