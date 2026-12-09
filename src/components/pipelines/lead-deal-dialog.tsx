"use client";

import { type FormEvent, useState } from "react";

import { AccessibleDialog } from "@/components/ui/accessible-dialog";
import { Button } from "@/components/ui/button";

export type LeadDealDefaults = Readonly<{
  valueCents: string | null;
  expectedCloseAt: string | null;
  summary: string | null;
  returnAt: string | null;
}>;

export type LeadDealPayload = Readonly<{
  returnAt: string;
  valueCents: number;
  expectedCloseDate: string | null;
  summary: string;
}>;

const inputClass = "mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm";

function localParts(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function centsToInput(value: string | null): string {
  if (!value) return "";
  return (Number(value) / 100).toFixed(2);
}

/** Lê e valida os campos da negociação. Retorna a mensagem de erro quando algo falta. */
export function readLeadDealForm(form: FormData): LeadDealPayload | string {
  const returnAt = String(form.get("dealReturnAt") ?? "").trim();
  const valueRaw = String(form.get("dealValue") ?? "").trim().replace(",", ".");
  const expectedCloseDate = String(form.get("dealExpectedCloseDate") ?? "").trim();
  const summary = String(form.get("dealSummary") ?? "").trim();
  if (!returnAt) return "Informe a data de retorno.";
  const value = Number(valueRaw);
  if (!valueRaw || !Number.isFinite(value) || value <= 0) return "Informe o valor previsto em reais.";
  if (summary.length < 3) return "Descreva o resumo ou motivo da negociação.";
  return { returnAt, valueCents: Math.round(value * 100), expectedCloseDate: expectedCloseDate || null, summary };
}

/** Campos obrigatórios para Proposta e Em negociação: data de retorno, valor previsto e resumo. */
export function LeadDealFields({
  defaults,
  timeZone,
  now,
}: Readonly<{
  defaults: LeadDealDefaults | null;
  timeZone: string;
  now: Date;
}>) {
  const today = localParts(now, timeZone);
  const existingReturn = defaults?.returnAt && new Date(defaults.returnAt) > now
    ? localParts(new Date(defaults.returnAt), timeZone)
    : null;
  const existingClose = defaults?.expectedCloseAt && new Date(defaults.expectedCloseAt) > now
    ? localParts(new Date(defaults.expectedCloseAt), timeZone).date
    : "";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-medium">Data de retorno *
        <input
          className={inputClass}
          defaultValue={existingReturn ? `${existingReturn.date}T${existingReturn.time}` : ""}
          min={`${today.date}T00:00`}
          name="dealReturnAt"
          required
          type="datetime-local"
        />
        <span className="mt-1 block text-xs font-normal text-muted-foreground">Vira a próxima ação do lead e aparece na agenda do responsável.</span>
      </label>
      <label className="text-sm font-medium">Valor previsto (R$) *
        <input
          className={inputClass}
          defaultValue={centsToInput(defaults?.valueCents ?? null)}
          inputMode="decimal"
          min="0.01"
          name="dealValue"
          placeholder="6500,00"
          required
          step="0.01"
          type="number"
        />
      </label>
      <label className="text-sm font-medium">Previsão de fechamento
        <input className={inputClass} defaultValue={existingClose} min={today.date} name="dealExpectedCloseDate" type="date" />
        <span className="mt-1 block text-xs font-normal text-muted-foreground">Usada na previsão de receita por mês.</span>
      </label>
      <label className="text-sm font-medium sm:col-span-2">Resumo / motivo *
        <textarea
          className={`${inputClass} min-h-24`}
          defaultValue={defaults?.summary ?? ""}
          maxLength={2000}
          minLength={3}
          name="dealSummary"
          placeholder="O que foi proposto, objeções, condições combinadas e o que falta para fechar"
          required
        />
      </label>
    </div>
  );
}

export function LeadDealDialog({
  title,
  description,
  submitLabel,
  defaults,
  timeZone,
  onDismiss,
  onSubmit,
}: Readonly<{
  title: string;
  description: string;
  submitLabel: string;
  defaults: LeadDealDefaults | null;
  timeZone: string;
  onDismiss: () => void;
  onSubmit: (deal: LeadDealPayload) => Promise<string | null>;
}>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => new Date());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const deal = readLeadDealForm(new FormData(event.currentTarget));
    if (typeof deal === "string") {
      setError(deal);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const failure = await onSubmit(deal);
      if (failure) setError(failure);
    } finally {
      setPending(false);
    }
  }

  return (
    <AccessibleDialog busy={pending} className="max-h-[90vh] max-w-2xl overflow-y-auto" labelledBy="lead-deal-title" onDismiss={onDismiss}>
      <form className="grid gap-4" onSubmit={submit}>
        <header>
          <h2 className="text-lg font-semibold" id="lead-deal-title">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </header>
        {error ? <p className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</p> : null}
        <LeadDealFields defaults={defaults} now={now} timeZone={timeZone} />
        <div className="flex justify-end gap-2">
          <Button disabled={pending} onClick={onDismiss} type="button" variant="secondary">Cancelar</Button>
          <Button disabled={pending} type="submit">{pending ? "Salvando…" : submitLabel}</Button>
        </div>
      </form>
    </AccessibleDialog>
  );
}
