"use client";

import { FormEvent, useState } from "react";

import { LeadDealDialog, LeadDealFields, readLeadDealForm, type LeadDealPayload } from "@/components/pipelines/lead-deal-dialog";
import { Button } from "@/components/ui/button";
import type { LeadPipelineState } from "@/modules/pipelines/domain/pre-sales-pipeline-contracts";

async function readResult(response: Response) {
  const body = (await response.json().catch(() => ({}))) as { error?: { message?: string }; result?: unknown };
  if (!response.ok) throw new Error(body.error?.message ?? "Não foi possível alterar a etapa.");
  return body.result;
}

export function LeadStageWorkspace({
  pipeline,
  timeZone,
  onUpdated,
  onCommitted,
}: Readonly<{
  pipeline: LeadPipelineState;
  timeZone: string;
  onUpdated: (pipeline: LeadPipelineState) => void;
  onCommitted: () => Promise<void>;
}>) {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Readonly<{ kind: "success" | "error"; message: string }> | null>(null);
  const [targetStageId, setTargetStageId] = useState("");
  const [dealDialogOpen, setDealDialogOpen] = useState(false);
  const [now] = useState(() => new Date());
  const targetOption = pipeline.transitions.find((option) => option.stageId === targetStageId) ?? null;
  const inDealStage = pipeline.currentStageCode === "PROPOSAL" || pipeline.currentStageCode === "NEGOTIATION";
  const formatDateTime = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone }).format(new Date(value));
  const formatDay = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone }).format(new Date(value));
  const money = (cents: string) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);

  async function reloadState() {
    const currentResponse = await fetch(`/api/leads/${pipeline.leadId}/stage`, { cache: "no-store" });
    const current = (await readResult(currentResponse)) as LeadPipelineState;
    onUpdated(current);
    await onCommitted();
    return current;
  }

  async function updateDeal(deal: LeadDealPayload): Promise<string | null> {
    try {
      const response = await fetch(`/api/leads/${pipeline.leadId}/deal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedUpdatedAt: pipeline.updatedAt, deal }),
      });
      await readResult(response);
      await reloadState();
      setDealDialogOpen(false);
      setNotice({ kind: "success", message: "Negociação atualizada." });
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "Falha inesperada.";
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const deal = targetOption?.requiresDealDetails ? readLeadDealForm(form) : undefined;
    if (typeof deal === "string") {
      setNotice({ kind: "error", message: deal });
      return;
    }
    setPending(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/leads/${pipeline.leadId}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetStageId: String(form.get("targetStageId") ?? ""),
          expectedUpdatedAt: pipeline.updatedAt,
          reason: String(form.get("reason") ?? ""),
          origin: "LEAD_CARD",
          managerCorrection: form.get("managerCorrection") === "on",
          confirmed: form.get("confirmed") === "on",
          disqualificationReasonId: String(form.get("disqualificationReasonId") ?? "") || null,
          ...(deal ? { deal } : {}),
        }),
      });
      await readResult(response);
      const current = await reloadState();
      setNotice({ kind: "success", message: `Etapa atualizada para ${current.currentStageName}.` });
      formElement.reset();
      setTargetStageId("");
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Falha inesperada." });
    } finally {
      setPending(false);
    }
  }

  return (
    <article className="surface-panel scroll-mt-4 p-5" id="alterar-etapa">
      <h2 className="text-lg font-semibold">Etapa de pré-vendas</h2>
      <p className="mt-2 text-sm">Atual: <strong>{pipeline.currentStageName}</strong></p>
      <p className="mt-1 text-xs text-muted-foreground">
        Entrada nesta etapa: {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone }).format(new Date(pipeline.stageEnteredAt))}
      </p>
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <span className="rounded border px-2 py-1">Próxima ação: {pipeline.hasNextAction ? "presente" : "ausente"}</span>
        <span className="rounded border px-2 py-1">PACTO: {pipeline.pactoReady ? "validado" : "incompleto"}</span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Esses dados e as tarefas pendentes são informativos e não bloqueiam a mudança de etapa.</p>
      {inDealStage ? (
        <section aria-label="Dados da negociação" className="mt-4 rounded-md border bg-muted/30 p-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-semibold">Negociação</h3>
            {pipeline.canWrite ? <Button onClick={() => setDealDialogOpen(true)} size="sm" type="button" variant="secondary">Atualizar</Button> : null}
          </div>
          <dl className="mt-2 grid gap-2 sm:grid-cols-2">
            <div><dt className="text-xs text-muted-foreground">Data de retorno</dt><dd className={pipeline.deal.returnAt && new Date(pipeline.deal.returnAt) < now ? "font-medium text-destructive" : "font-medium"}>{pipeline.deal.returnAt ? formatDateTime(pipeline.deal.returnAt) : "Não agendada"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Valor previsto</dt><dd className="font-medium">{pipeline.deal.valueCents ? money(pipeline.deal.valueCents) : "Não informado"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Previsão de fechamento</dt><dd className="font-medium">{pipeline.deal.expectedCloseAt ? formatDay(pipeline.deal.expectedCloseAt) : "Não informada"}</dd></div>
            <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Resumo / motivo</dt><dd className="whitespace-pre-line">{pipeline.deal.summary ?? "Não informado"}</dd></div>
          </dl>
        </section>
      ) : null}
      {pipeline.canWrite ? (
        <form className="mt-4 grid gap-4" onSubmit={submit}>
          {pipeline.canCorrect ? <label className="flex items-center gap-2 text-sm"><input name="managerCorrection" type="checkbox" /> Correção gerencial</label> : null}
          <label className="text-sm">Etapa de destino
            <select className="mt-1 w-full rounded-md border bg-background px-3 py-2" name="targetStageId" onChange={(event) => setTargetStageId(event.target.value)} required value={targetStageId}>
              <option value="">Selecione</option>
              {pipeline.transitions.map((option) => <option disabled={!option.allowed} key={option.stageId} value={option.stageId}>{option.name}{option.allowed ? "" : ` — ${option.blockReason}`}</option>)}
            </select>
          </label>
          {targetOption?.requiresDealDetails ? (
            <div className="rounded-md border bg-muted/30 p-3">
              <p className="mb-3 text-sm font-medium">Dados da negociação</p>
              <LeadDealFields defaults={pipeline.deal} now={now} timeZone={timeZone} />
            </div>
          ) : null}
          <label className="text-sm">Motivo (opcional)<textarea className="mt-1 min-h-20 w-full rounded-md border bg-background px-3 py-2" name="reason" /></label>
          <label className="text-sm">Motivo de desqualificação
            <select className="mt-1 w-full rounded-md border bg-background px-3 py-2" name="disqualificationReasonId"><option value="">Não se aplica</option>{pipeline.disqualificationReasons.map((reason) => <option key={reason.id} value={reason.id}>{reason.name}</option>)}</select>
          </label>
          <label className="flex items-start gap-2 text-sm"><input name="confirmed" type="checkbox" /><span>Confirmo quando a etapa for sensível ou a mudança for uma correção gerencial.</span></label>
          <ul className="space-y-1 text-xs text-muted-foreground">{pipeline.transitions.filter((option) => option.blockReason).map((option) => <li key={option.stageId}>{option.name}: {option.blockReason}</li>)}</ul>
          <Button disabled={pending} type="submit">{pending ? "Alterando…" : "Alterar etapa"}</Button>
        </form>
      ) : <p className="mt-4 rounded border border-dashed p-3 text-sm text-muted-foreground">Sem permissão para alterar a etapa deste lead.</p>}
      {dealDialogOpen ? <LeadDealDialog
        defaults={pipeline.deal}
        description="Atualize a data de retorno, o valor previsto e o resumo. O retorno anterior agendado é substituído."
        onDismiss={() => setDealDialogOpen(false)}
        onSubmit={updateDeal}
        submitLabel="Salvar negociação"
        timeZone={timeZone}
        title={`Atualizar negociação · ${pipeline.currentStageName}`}
      /> : null}
      {notice ? <p className={`mt-4 rounded border p-3 text-sm ${notice.kind === "error" ? "border-red-300 bg-red-50 text-red-950" : "border-emerald-300 bg-emerald-50 text-emerald-950"}`} role={notice.kind === "error" ? "alert" : "status"}>{notice.message}</p> : null}
    </article>
  );
}
