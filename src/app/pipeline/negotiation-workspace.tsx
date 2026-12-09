"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import styles from "@/app/email-agente/prospecting-workspace.module.css";
import { LeadDealDialog, type LeadDealPayload } from "@/components/pipelines/lead-deal-dialog";
import { Button } from "@/components/ui/button";
import type { NegotiationScreen } from "@/modules/pipelines/application/negotiation-workspace-service";
import type { NegotiationQueueItem } from "@/modules/pipelines/domain/negotiation-summary";

function money(cents: string | null) {
  if (cents === null) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
}

function monthLabel(month: string) {
  const [year, value] = month.split("-").map(Number) as [number, number];
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, value - 1, 15)));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const returnTone: Readonly<Record<NegotiationQueueItem["returnStatus"], { label: string; color: string; background: string }>> = {
  OVERDUE: { label: "Atrasado", color: "var(--destructive)", background: "color-mix(in srgb, var(--destructive) 10%, transparent)" },
  MISSING: { label: "Sem retorno", color: "var(--destructive)", background: "color-mix(in srgb, var(--destructive) 10%, transparent)" },
  TODAY: { label: "Hoje", color: "var(--warning, #b45309)", background: "color-mix(in srgb, var(--warning, #b45309) 12%, transparent)" },
  UPCOMING: { label: "Agendado", color: "var(--muted-foreground)", background: "transparent" },
};

export function NegotiationWorkspace({
  screen,
  basePath,
}: Readonly<{
  screen: NegotiationScreen;
  basePath: string;
}>) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [editing, setEditing] = useState<NegotiationQueueItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { summary } = screen;
  const formatDateTime = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: screen.timeZone }).format(new Date(value));
  const formatDay = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: screen.timeZone }).format(new Date(value));

  async function saveDeal(item: NegotiationQueueItem, deal: LeadDealPayload): Promise<string | null> {
    const response = await fetch(`/api/leads/${item.leadId}/deal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deal }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!response.ok) return body.error?.message ?? "Não foi possível atualizar a negociação.";
    setEditing(null);
    setNotice(`Negociação de ${item.fullName} atualizada.`);
    startRefresh(() => router.refresh());
    return null;
  }

  return (
    <div>
      {!screen.dealStagesConfigured ? (
        <p className="mb-4 rounded-md border p-3 text-sm text-muted-foreground" role="status">
          A etapa Em negociação ainda não está configurada neste pipeline. Os totais consideram apenas as etapas disponíveis.
        </p>
      ) : null}
      <form action={basePath} className={styles.filters} method="get" style={{ marginBottom: "1rem" }}>
        <input name="view" type="hidden" value="negotiation" />
        <label>Fechamentos do mês
          <select defaultValue={screen.month} name="month" onChange={(event) => event.currentTarget.form?.requestSubmit()}>
            {screen.monthOptions.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
          </select>
        </label>
        <label>Responsável
          <select defaultValue={screen.owner} name="owner" onChange={(event) => event.currentTarget.form?.requestSubmit()}>
            <option value="">Todos</option>
            {screen.ownerOptions.map((owner) => <option key={owner.value} value={owner.value}>{owner.label}</option>)}
          </select>
        </label>
        <noscript><button className={styles.button} type="submit">Aplicar</button></noscript>
      </form>

      <div className={styles.grid}>
        <article className={styles.card}>
          <h3>Em aberto</h3>
          <div className={styles.metric}>{money(summary.open.valueCents)}</div>
          <p>{summary.open.count} negócio(s) em Proposta + Em negociação</p>
        </article>
        <article className={styles.card}>
          <h3>Proposta</h3>
          <div className={styles.metric}>{money(summary.proposal.valueCents)}</div>
          <p>{summary.proposal.count} negócio(s)</p>
        </article>
        <article className={styles.card}>
          <h3>Em negociação</h3>
          <div className={styles.metric}>{money(summary.negotiation.valueCents)}</div>
          <p>{summary.negotiation.count} negócio(s)</p>
        </article>
        <article className={styles.card}>
          <h3>Fechado em {monthLabel(screen.month).toLowerCase()}</h3>
          <div className={styles.metric}>{money(summary.won.valueCents)}</div>
          <p>{summary.won.count} venda(s) · {summary.lost.count} perdida(s) na negociação{summary.winRatePercent === null ? "" : ` · taxa de fechamento ${summary.winRatePercent}%`}</p>
        </article>
        <article className={styles.card}>
          <h3>Retornos</h3>
          <div className={styles.metric} style={{ color: summary.overdueReturns + summary.missingReturns > 0 ? "var(--destructive)" : undefined }}>{summary.overdueReturns + summary.missingReturns}</div>
          <p>{summary.overdueReturns} atrasado(s) · {summary.missingReturns} sem retorno · {summary.todayReturns} para hoje</p>
        </article>
      </div>

      {notice ? <p className="feedback-banner mt-4 rounded-md border p-3 text-sm" data-tone="success" role="status">{notice}</p> : null}

      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <div>
            <h2>Clientes perto do fechamento</h2>
            <p>Ordenados pela data de retorno. Atrasados e sem retorno aparecem primeiro.{summary.missingValue > 0 ? ` ${summary.missingValue} sem valor previsto.` : ""}</p>
          </div>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Retorno</th><th>Lead</th><th>Etapa</th><th>Valor previsto</th><th>Previsão de fechamento</th><th>Resumo / motivo</th><th>Responsável</th><th>Ação</th></tr></thead>
            <tbody>
              {summary.queue.map((item) => {
                const tone = returnTone[item.returnStatus];
                return (
                  <tr key={item.leadId} style={{ background: tone.background }}>
                    <td>
                      <span className={styles.status} style={{ borderColor: tone.color, color: tone.color }}>{tone.label}</span>
                      <div style={{ marginTop: ".3rem", fontWeight: 650 }}>{item.returnAt ? formatDateTime(item.returnAt) : "—"}</div>
                      {item.returnAt && !item.returnIsDealTask ? <div className="text-xs text-muted-foreground">próxima tarefa do lead</div> : null}
                    </td>
                    <td>
                      <Link className={styles.link} href={`/leads/${item.leadId}/historico`}>{item.fullName}</Link>
                      {item.organizationName ? <div className="text-xs text-muted-foreground">{item.organizationName}</div> : null}
                    </td>
                    <td>{item.stageName}<div className="text-xs text-muted-foreground">há {item.daysInStage} dia(s)</div></td>
                    <td style={{ fontWeight: 650, whiteSpace: "nowrap" }}>{item.valueCents ? money(item.valueCents) : <span style={{ color: "var(--destructive)" }}>Não informado</span>}</td>
                    <td>{item.expectedCloseAt ? formatDay(item.expectedCloseAt) : "—"}</td>
                    <td style={{ maxWidth: "22rem", whiteSpace: "pre-line" }}>{item.summary ?? "—"}</td>
                    <td>{item.ownerName}</td>
                    <td>{screen.canWrite ? <Button onClick={() => setEditing(item)} size="sm" type="button" variant="secondary">Atualizar</Button> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {summary.queue.length === 0 ? <p className={styles.empty}>Nenhum negócio em Proposta ou Em negociação.</p> : null}
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <div><h2>Previsão por mês</h2><p>Soma do valor previsto dos negócios em aberto pela previsão de fechamento.</p></div>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Mês previsto</th><th>Negócios</th><th>Valor previsto</th></tr></thead>
            <tbody>
              {summary.forecastByMonth.map((row) => (
                <tr key={row.month ?? "none"}><td>{row.month ? monthLabel(row.month) : "Sem previsão de fechamento"}</td><td>{row.count}</td><td>{money(row.valueCents)}</td></tr>
              ))}
            </tbody>
          </table>
          {summary.forecastByMonth.length === 0 ? <p className={styles.empty}>Sem negócios em aberto.</p> : null}
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <div><h2>Fechados em {monthLabel(screen.month).toLowerCase()}</h2><p>Leads que entraram em Cliente no mês. Valor da venda registrada ou, sem ela, o valor previsto.</p></div>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Data</th><th>Lead</th><th>Valor</th><th>Responsável</th></tr></thead>
            <tbody>
              {summary.wonDeals.map((deal) => (
                <tr key={deal.leadId}><td>{formatDay(deal.closedAt)}</td><td><Link className={styles.link} href={`/leads/${deal.leadId}/historico`}>{deal.fullName}</Link></td><td>{money(deal.valueCents)}</td><td>{deal.ownerName}</td></tr>
              ))}
            </tbody>
          </table>
          {summary.wonDeals.length === 0 ? <p className={styles.empty}>Nenhuma venda fechada neste mês.</p> : null}
        </div>
      </section>

      {editing ? <LeadDealDialog
        defaults={{ valueCents: editing.valueCents, expectedCloseAt: editing.expectedCloseAt, summary: editing.summary, returnAt: editing.returnIsDealTask ? editing.returnAt : null }}
        description={`${editing.fullName} · ${editing.stageName}. O retorno anterior agendado é substituído pelo novo.`}
        onDismiss={() => setEditing(null)}
        onSubmit={(deal) => saveDeal(editing, deal)}
        submitLabel="Salvar negociação"
        timeZone={screen.timeZone}
        title="Atualizar negociação"
      /> : null}
    </div>
  );
}
