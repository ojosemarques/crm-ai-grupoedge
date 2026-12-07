"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { FathomRecordingView } from "@/modules/fathom/application/fathom-service";

type UnmatchedScreen = Readonly<{
  canSeeAll: boolean;
  accounts: readonly Readonly<{ key: string; memberId: string; apiConfigured: boolean; webhookConfigured: boolean }>[];
  syncStates: readonly Readonly<{ sellerKey: string; lastSuccessAt: string | null; lastError: string | null }>[];
  recordings: readonly FathomRecordingView[];
}>;

type LeadOption = Readonly<{ id: string; title: string; context: string }>;

const reasonLabels: Readonly<Record<string, string>> = {
  NO_CANDIDATE: "Nenhuma reunião ou lead do vendedor neste horário",
  AMBIGUOUS_SCHEDULE: "Mais de uma reunião no mesmo horário",
  AMBIGUOUS_LEAD_NAME: "Mais de um lead com nome parecido",
};

function formatDateTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(value))
    : "Sem horário";
}

async function post(body: unknown) {
  const response = await fetch("/api/integrations/fathom/recordings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => null) as { result?: unknown; error?: { message?: string } } | null;
  if (!response.ok) throw new Error(json?.error?.message ?? "Falha ao salvar.");
  return json?.result;
}

function LeadPicker({ onPick, disabled }: Readonly<{ onPick: (lead: LeadOption) => void; disabled: boolean }>) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<LeadOption[]>([]);
  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`/api/search?q=${encodeURIComponent(query.trim())}`, { cache: "no-store", signal: controller.signal })
        .then((response) => response.json())
        .then((body: { result?: { groups?: { type: string; items: LeadOption[] }[] } }) => {
          setOptions(body.result?.groups?.find((group) => group.type === "LEAD")?.items ?? []);
        })
        .catch(() => undefined);
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  return (
    <div className="space-y-2">
      <input
        aria-label="Buscar lead"
        className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
        disabled={disabled}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Buscar lead por nome, e-mail ou telefone…"
        value={query}
      />
      {query.trim().length >= 2 && options.length > 0 ? (
        <ul className="max-h-48 overflow-y-auto rounded-md border text-sm">
          {options.map((option) => (
            <li key={option.id}>
              <button className="w-full px-3 py-2 text-left hover:bg-[var(--surface-subtle)]" disabled={disabled} onClick={() => onPick(option)} type="button">
                <span className="font-medium">{option.title}</span> <span className="text-muted-foreground">· {option.context}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function UnmatchedTranscriptsWorkspace({ initial }: Readonly<{ initial: UnmatchedScreen }>) {
  const [screen, setScreen] = useState(initial);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function reload() {
    const response = await fetch("/api/integrations/fathom/recordings", { cache: "no-store" });
    const body = await response.json() as { result?: UnmatchedScreen };
    if (body.result) setScreen(body.result);
  }

  async function run(id: string, body: unknown, success: string) {
    setPendingId(id);
    setNotice(null);
    try {
      const result = await post(body);
      if (id === "sync" && result && typeof result === "object") {
        const counts = result as { fetched: number; matched: number; unmatched: number; ignored: number };
        setNotice(`${counts.fetched} calls lidas do Fathom: ${counts.matched} vinculadas, ${counts.unmatched} sem lead e ${counts.ignored} ignoradas (sem cliente/no-show).`);
      } else {
        setNotice(success);
      }
      await reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao salvar.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="grid gap-4">
      {screen.canSeeAll ? (
        <section className="surface-panel surface-panel--soft flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <div className="space-y-1">
            <p className="font-medium">Contas Fathom conectadas</p>
            <p className="text-muted-foreground">
              {screen.accounts.length === 0 ? "Nenhuma conta configurada." : screen.accounts.map((account) => {
                const state = screen.syncStates.find((item) => item.sellerKey === account.key);
                const status = state?.lastError ? `erro: ${state.lastError}` : state?.lastSuccessAt ? `sincronizado ${formatDateTime(state.lastSuccessAt)}` : "aguardando 1ª sincronização";
                return `${account.key} (${status})`;
              }).join(" · ")}
            </p>
          </div>
          <Button disabled={pendingId !== null} onClick={() => void run("sync", { action: "SYNC" }, "")} size="sm" type="button" variant="secondary">
            {pendingId === "sync" ? "Importando…" : "Importar últimos 7 dias"}
          </Button>
        </section>
      ) : null}
      {notice ? <p className="text-sm text-muted-foreground" role="status">{notice}</p> : null}
      {screen.recordings.length === 0 ? (
        <p className="surface-panel surface-panel--soft p-5 text-sm text-muted-foreground">Todas as calls gravadas estão vinculadas a um lead.</p>
      ) : screen.recordings.map((recording) => (
        <article className="surface-panel surface-panel--soft grid gap-3 p-4 sm:p-5" key={recording.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-semibold">{recording.title}</h2>
              <p className="text-xs text-muted-foreground">
                {formatDateTime(recording.recordingStartAt ?? recording.scheduledStartAt)}
                {recording.durationMinutes !== null ? ` · ${recording.durationMinutes} min` : ""}
                {recording.sellerName ? ` · ${recording.sellerName}` : ""}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Falaram: {recording.speakers.map((speaker) => `${speaker.name} (${speaker.role === "SELLER" ? "vendedor" : "cliente"})`).join(", ") || "—"}
              </p>
              {recording.ignoredReason ? <p className="mt-1 text-xs text-muted-foreground">Motivo: {reasonLabels[recording.ignoredReason] ?? recording.ignoredReason}</p> : null}
            </div>
            {recording.fathomUrl ? <a className="text-sm font-medium text-primary hover:underline" href={recording.fathomUrl} rel="noreferrer" target="_blank">Abrir no Fathom</a> : null}
          </div>
          {recording.transcript.length > 0 ? (
            <ul className="space-y-1 rounded-md bg-[var(--surface-subtle)] p-3 text-xs">
              {recording.transcript.map((line, index) => (
                <li key={index}><span className="font-mono text-muted-foreground">{line.timestamp}</span> <span className="font-semibold">{line.speaker}:</span> {line.text}</li>
              ))}
            </ul>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-start">
            <LeadPicker disabled={pendingId !== null} onPick={(lead) => void run(recording.id, { action: "LINK", recordingId: recording.id, leadId: lead.id }, `Call vinculada a ${lead.title}.`)} />
            <Button disabled={pendingId !== null} onClick={() => void run(recording.id, { action: "IGNORE", recordingId: recording.id }, "Call descartada.")} size="sm" type="button" variant="secondary">Descartar</Button>
          </div>
        </article>
      ))}
    </div>
  );
}
