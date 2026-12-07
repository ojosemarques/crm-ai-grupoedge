"use client";

import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import type { FathomLeadTranscripts, FathomRecordingView } from "@/modules/fathom/application/fathom-service";
import { FathomSummaryMarkdown } from "@/modules/fathom/ui/fathom-summary-markdown";

const methodLabels: Readonly<Record<string, string>> = {
  MEET_URL: "Link do Meet",
  SCHEDULE: "Horário da agenda",
  LEAD_NAME: "Nome do lead",
  MANUAL: "Vínculo manual",
};

function formatDateTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(value))
    : "Sem horário";
}

function formatSeconds(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 1 ? `${minutes} min` : `${seconds}s`;
}

function playbackUrl(recording: FathomRecordingView, seconds: number) {
  if (!recording.fathomUrl || !/^https:\/\/fathom\.video\//.test(recording.fathomUrl)) return null;
  return `${recording.fathomUrl}?timestamp=${seconds}`;
}

function SpeakerShare({ recording }: Readonly<{ recording: FathomRecordingView }>) {
  const seller = recording.speakers.filter((speaker) => speaker.role === "SELLER").reduce((sum, speaker) => sum + speaker.share, 0);
  const client = Math.max(0, Math.round((100 - seller) * 10) / 10);
  return (
    <div className="space-y-1.5">
      <div aria-hidden="true" className="flex h-2 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
        <span className="bg-primary" style={{ width: `${seller}%` }} />
        <span className="bg-emerald-500" style={{ width: `${client}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Vendedor {seller.toFixed(0)}%</span> · <span className="font-medium text-foreground">Cliente {client.toFixed(0)}%</span> do tempo de fala
      </p>
    </div>
  );
}

function TranscriptLines({ recording }: Readonly<{ recording: FathomRecordingView }>) {
  const [query, setQuery] = useState("");
  const [onlyRole, setOnlyRole] = useState<"ALL" | "SELLER" | "CLIENT">("ALL");
  const lines = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("pt-BR");
    return recording.transcript.filter((line) =>
      (onlyRole === "ALL" || line.role === onlyRole) && (!term || line.text.toLocaleLowerCase("pt-BR").includes(term)),
    );
  }, [onlyRole, query, recording.transcript]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="Buscar na transcrição"
          className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar palavra na call…"
          value={query}
        />
        <select aria-label="Filtrar por quem falou" className="h-9 rounded-md border bg-background px-2 text-sm" onChange={(event) => setOnlyRole(event.target.value as typeof onlyRole)} value={onlyRole}>
          <option value="ALL">Todos</option>
          <option value="SELLER">Só vendedor</option>
          <option value="CLIENT">Só cliente</option>
        </select>
      </div>
      <ol className="max-h-[32rem] space-y-2 overflow-y-auto pr-1">
        {lines.map((line, index) => {
          const href = playbackUrl(recording, line.seconds);
          return (
            <li className={`rounded-lg border p-2.5 text-sm ${line.role === "SELLER" ? "border-primary/20 bg-primary/5" : "border-emerald-500/20 bg-emerald-500/5"}`} key={`${line.seconds}-${index}`}>
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                {href
                  ? <a className="font-mono text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-primary" href={href} rel="noreferrer" target="_blank" title="Ouvir este trecho no Fathom">{line.timestamp}</a>
                  : <span className="font-mono text-muted-foreground">{line.timestamp}</span>}
                <span className="font-semibold">{line.speaker}</span>
                <span className="text-muted-foreground">{line.role === "SELLER" ? "Vendedor" : "Cliente"}</span>
              </div>
              <p className="whitespace-pre-wrap leading-relaxed">{line.text}</p>
            </li>
          );
        })}
        {lines.length === 0 ? <li className="text-sm text-muted-foreground">Nenhum trecho encontrado.</li> : null}
      </ol>
    </div>
  );
}

function RecordingCard({ recording, defaultOpen }: Readonly<{ recording: FathomRecordingView; defaultOpen: boolean }>) {
  const [open, setOpen] = useState(defaultOpen);
  const [section, setSection] = useState<"summary" | "transcript" | "steps">("summary");
  return (
    <article className="surface-panel surface-panel--soft p-4 sm:p-5">
      <button aria-expanded={open} className="flex w-full flex-wrap items-start justify-between gap-3 text-left" onClick={() => setOpen((value) => !value)} type="button">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold">{recording.title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatDateTime(recording.recordingStartAt ?? recording.scheduledStartAt)}
            {recording.durationMinutes !== null ? ` · ${recording.durationMinutes} min` : ""}
            {recording.sellerName ? ` · ${recording.sellerName}` : ""}
            {` · ${recording.transcript.length} falas`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {recording.matchMethod ? <StatusBadge tone="info">{methodLabels[recording.matchMethod] ?? recording.matchMethod}</StatusBadge> : null}
          <span aria-hidden="true" className="text-muted-foreground">{open ? "▴" : "▾"}</span>
        </div>
      </button>

      {open ? (
        <div className="mt-4 space-y-4">
          <SpeakerShare recording={recording} />
          <div className="flex flex-wrap gap-2 text-xs">
            {recording.speakers.map((speaker) => (
              <span className="rounded-full border px-2.5 py-1" key={speaker.name}>
                <span className="font-medium">{speaker.name}</span> · {speaker.role === "SELLER" ? "vendedor" : "cliente"} · {speaker.lines} falas · {formatSeconds(speaker.seconds)}
              </span>
            ))}
          </div>
          <div aria-label="Conteúdo da call" className="flex gap-1 border-b" role="tablist">
            {([
              ["summary", "Resumo da call"],
              ["transcript", "Transcrição completa"],
              ["steps", `Próximos passos (${recording.actionItems.length})`],
            ] as const).map(([key, label]) => (
              <button
                aria-selected={section === key}
                className={`border-b-2 px-3 py-2 text-sm font-medium ${section === key ? "border-primary text-foreground" : "border-transparent text-muted-foreground"}`}
                key={key}
                onClick={() => setSection(key)}
                role="tab"
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
          {section === "summary" ? (
            recording.summaryMarkdown
              ? <FathomSummaryMarkdown markdown={recording.summaryMarkdown} />
              : <p className="text-sm text-muted-foreground">O Fathom ainda não enviou o resumo desta call.</p>
          ) : null}
          {section === "transcript" ? <TranscriptLines recording={recording} /> : null}
          {section === "steps" ? (
            recording.actionItems.length > 0 ? (
              <ul className="space-y-2 text-sm">
                {recording.actionItems.map((item, index) => (
                  <li className="rounded-lg border p-2.5" key={`${item.description}-${index}`}>
                    <p>{item.description}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.assignee ? `${item.assignee} · ` : ""}{item.timestamp ?? ""}{item.completed ? " · concluído" : ""}
                    </p>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Nenhum próximo passo identificado.</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {recording.fathomUrl ? <a className="text-sm font-medium text-primary underline-offset-2 hover:underline" href={recording.fathomUrl} rel="noreferrer" target="_blank">Assistir gravação no Fathom</a> : null}
          </div>
        </div>
      ) : null}
    </article>
  );
}

/** Aba "Transcrição" do card do lead: calls de vendas gravadas pelo Fathom. */
export function LeadTranscriptsPanel({ leadId }: Readonly<{ leadId: string }>) {
  const [state, setState] = useState<{ status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: FathomLeadTranscripts }>({ status: "loading" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    fetch(`/api/leads/${leadId}/transcripts`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { result?: FathomLeadTranscripts; error?: { message?: string } } | null;
        if (!response.ok || !body?.result) throw new Error(body?.error?.message ?? "Não foi possível carregar as transcrições.");
        if (active) setState({ status: "ready", data: body.result });
      })
      .catch((error: unknown) => {
        if (active) setState({ status: "error", message: error instanceof Error ? error.message : "Falha ao carregar." });
      });
    return () => {
      active = false;
    };
  }, [leadId, reload]);

  if (state.status === "loading") return <p className="text-sm text-muted-foreground">Carregando transcrições…</p>;
  if (state.status === "error") {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <span>{state.message}</span>
        <Button onClick={() => { setState({ status: "loading" }); setReload((value) => value + 1); }} size="sm" type="button" variant="secondary">Tentar de novo</Button>
      </div>
    );
  }
  const { recordings, canSeeAll } = state.data;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Calls de vendas gravadas pelo Fathom e vinculadas automaticamente a este lead.{canSeeAll ? "" : " Você vê apenas as suas calls."}
        </p>
        <a className="text-sm font-medium text-primary underline-offset-2 hover:underline" href="/agenda/transcricoes">Calls sem lead</a>
      </div>
      {recordings.length === 0
        ? <p className="surface-panel surface-panel--soft p-5 text-sm text-muted-foreground">Nenhuma call transcrita para este lead ainda.</p>
        : recordings.map((recording) => <RecordingCard defaultOpen={false} key={recording.id} recording={recording} />)}
    </div>
  );
}
