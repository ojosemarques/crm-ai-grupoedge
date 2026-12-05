"use client";

import { IntentLink as Link } from "@/components/navigation/intent-link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";

import { AnalyticsChart } from "@/app/aquisicao/analytics-chart";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import type { getGrowthPlanService } from "@/modules/growth-plan/application/growth-plan-service";
import { badgeTone, dateLabel, formatMetric, formatValue, money, monthLabel, percent, toneLabel, unitMoney, type MetricView } from "./growth-plan-format";
import financeStyles from "./finance-workspace.module.css";
import styles from "./growth-plan-panel.module.css";

type Service = ReturnType<typeof getGrowthPlanService>;
type AnyScreen = Awaited<ReturnType<Service["screen"]>>;
type AnyForecast = Awaited<ReturnType<Service["forecast"]>>;
type ScreenData = Extract<AnyScreen, { semester: unknown }>;
type ForecastData = Extract<AnyForecast, { forecast: unknown }>;
type PlanData = NonNullable<ScreenData["plan"]>;
type Attainment = { attainmentBps: number | null; expected: number | null; tone: string; state: string } | null;

const statusLabels: Record<string, string> = { DRAFT: "Rascunho", PUBLISHED: "Publicado", RETIRED: "Retirado" };
const sectionLabels: Record<string, string> = { FUNNEL: "Funil", REVENUE: "Receitas", COSTS: "Custos", RESULT: "Resultado", TEAM: "Time e capacidade" };

function key() { return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`; }

function Panel({ title, description, action, children }: Readonly<{ title: string; description?: string; action?: ReactNode; children: ReactNode }>) {
  return <section className={financeStyles.panel}><header className={financeStyles.panelHeader}><div><h2>{title}</h2>{description ? <p>{description}</p> : null}</div>{action}</header>{children}</section>;
}

function Metric({ metric, format }: Readonly<{ metric: MetricView | null | undefined; format: string }>) {
  const text = formatMetric(format, metric);
  const body = <>{text}{metric?.state === "PARTIAL" ? <span className={styles.tag}>parcial</span> : null}{metric?.manual ? <span className={styles.tag}>manual</span> : null}</>;
  return <span title={metric?.note ?? undefined}>{metric?.href && metric.value !== null ? <Link href={metric.href}>{body}</Link> : body}</span>;
}

function Attain({ value }: Readonly<{ value: Attainment }>) {
  if (!value || value.attainmentBps === null) return <span className={styles.muted} title={value?.state === "NO_DENOMINATOR" ? "Sem base" : undefined}>—</span>;
  return <span className={styles.tone} data-tone={value.tone}>{percent(value.attainmentBps)}</span>;
}

function useCommand() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; message: string } | null>(null);
  async function send(payload: Record<string, unknown>, success: string) {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch("/api/growth-plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idempotencyKey: key(), ...payload }) });
      const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) throw new Error(body?.error?.message ?? "Não foi possível concluir a operação.");
      setNotice({ kind: "success", message: success }); router.refresh(); return true;
    } catch (error) { setNotice({ kind: "error", message: error instanceof Error ? error.message : "Falha inesperada." }); return false; }
    finally { setBusy(false); }
  }
  const view = notice ? <p className={notice.kind === "error" ? financeStyles.error : financeStyles.success} role={notice.kind === "error" ? "alert" : "status"}>{notice.message}</p> : null;
  return { busy, send, notice: view };
}

export function GrowthPlanPanel({ data, view }: Readonly<{ data: AnyScreen | AnyForecast; view: "metas" | "forecasting" }>) {
  const plan = data.plan;
  const query = plan ? `&plan=${plan.key}${plan.status !== "PUBLISHED" ? `&version=${plan.version}` : ""}` : "";
  return <div className={styles.root} data-testid="growth-plan-panel">
    <nav aria-label="Metas e Forecasting" className={styles.subtabs}>
      <Link aria-current={view === "metas" ? "page" : undefined} href={`/financeiro?section=metas-forecasting&view=metas${query}`}>Metas</Link>
      <Link aria-current={view === "forecasting" ? "page" : undefined} href={`/financeiro?section=metas-forecasting&view=forecasting${query}`}>Forecasting</Link>
    </nav>
    {!plan ? <NoPlan canManage={data.permissions.manage} /> : <>
      <PlanHeader data={data} plan={plan} view={view} />
      {view === "metas" && "semester" in data ? <MetasView data={data as ScreenData} plan={plan} /> : null}
      {view === "forecasting" && "forecast" in data && data.forecast ? <ForecastView data={data as ForecastData} plan={plan} /> : null}
    </>}
  </div>;
}

function NoPlan({ canManage }: Readonly<{ canManage: boolean }>) {
  const { busy, send, notice } = useCommand();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void send({ action: "CREATE_DRAFT", key: form.get("key"), name: form.get("name"), firstMonth: form.get("firstMonth"), monthCount: Number(form.get("monthCount")) }, "Rascunho criado.");
  }
  return <Panel title="Nenhum plano de crescimento" description="Crie um rascunho com as premissas do MAPA ou rode o seed do plano publicado.">
    {notice}
    {canManage ? <form className={styles.form} onSubmit={submit}>
      <label>Chave<input name="key" pattern="[a-z0-9][a-z0-9_-]{2,79}" required defaultValue="mapa-s2-2027" /></label>
      <label>Nome<input name="name" required defaultValue="MAPA S2 2027" /></label>
      <label>Primeiro mês<input name="firstMonth" type="month" required defaultValue="2027-07" /></label>
      <label>Meses<input name="monthCount" type="number" min={1} max={24} defaultValue={6} required /></label>
      <div className={styles.actions}><Button disabled={busy} type="submit">Criar rascunho</Button></div>
    </form> : <EmptyState compact title="Sem plano publicado" description="Peça a quem gerencia o plano para publicá-lo." />}
  </Panel>;
}

function PlanHeader({ data, plan, view }: Readonly<{ data: AnyScreen | AnyForecast; plan: PlanData; view: string }>) {
  const month = "month" in data ? data.month : null;
  return <section className={financeStyles.panel}>
    <div className={styles.planHeader}>
      <div>
        <h2 data-testid="growth-plan-title">{plan.name} · v{plan.version} · {statusLabels[plan.status]}{plan.publishedDate ? ` em ${dateLabel(plan.publishedDate)}` : ""}</h2>
        <p>{plan.description ?? ""} {plan.firstMonth && plan.lastMonth ? `Período: ${monthLabel(plan.firstMonth)} a ${monthLabel(plan.lastMonth)}.` : ""}</p>
        <div className={styles.planMeta}>
          {data.versions.length > 1 ? <span>Versões: {data.versions.map((item) => <Link key={item.id} href={`/financeiro?section=metas-forecasting&view=${view}&plan=${item.key}&version=${item.version}`}>v{item.version} ({statusLabels[item.status]})</Link>).reduce<ReactNode[]>((all, item, index) => index ? [...all, " · ", item] : [item], [])}</span> : null}
          {data.otherPlans.length > 1 ? <span>Planos: {data.otherPlans.map((item) => <Link key={item.key} href={`/financeiro?section=metas-forecasting&view=${view}&plan=${item.key}`}>{item.name}</Link>).reduce<ReactNode[]>((all, item, index) => index ? [...all, " · ", item] : [item], [])}</span> : null}
        </div>
      </div>
      {month ? <div className={styles.pace} data-testid="growth-plan-pace">
        <span>Ritmo de {monthLabel(month.month)}: <strong>{month.phase === "FUTURE" ? "mês ainda não começou" : `${month.elapsedBusinessDays} de ${month.businessDays} dias úteis`}</strong></span>
        <progress max={1} value={month.pace} aria-label="Dias úteis decorridos" />
        <small className={styles.muted}>{month.phase === "CURRENT" ? "Mês corrente: compara com a meta proporcional aos dias úteis decorridos." : month.phase === "CLOSED" ? "Mês fechado: compara com a meta cheia." : "Mês futuro: só a meta."}</small>
      </div> : null}
    </div>
    <details className={styles.details}><summary>Ver premissas do plano</summary>
      <div className={financeStyles.tableWrap}><table><thead><tr><th>Premissa</th><th>Valor</th><th>Observação</th></tr></thead><tbody>
        {plan.assumptions.map((item) => <tr key={item.key}><td>{item.label}<small>{item.key}</small></td><td>{assumptionText(item.valueKind, item.value)}</td><td>{item.note ?? "—"}</td></tr>)}
      </tbody></table></div>
      <Headcount plan={plan} />
    </details>
  </section>;
}

function assumptionText(kind: string, value: string) {
  if (kind === "BPS") return percent(Number(value));
  if (kind === "CENTS") return unitMoney(Number(value));
  return value;
}

function Headcount({ plan }: Readonly<{ plan: PlanData }>) {
  const roles: Record<string, string> = { CLOSER: "Vendedor", SDR: "Pré-vendas", CUSTOMER_SUCCESS: "Atendimento", DEV: "Dev" };
  const levels: Record<string, string> = { JUNIOR: "Júnior", PLENO: "Pleno", SENIOR: "Sênior", CURRENT: "Time atual" };
  return <div className={styles.grid2}>
    <div className={financeStyles.tableWrap}><table style={{ minWidth: 0 }}><caption className={styles.muted}>Tabela de salários</caption><thead><tr><th>Cargo</th><th>Nível</th><th className={financeStyles.number}>Salário</th><th className={financeStyles.number}>Bônus</th></tr></thead><tbody>
      {plan.salaryTable.map((row) => <tr key={`${row.role}-${row.level}`}><td>{roles[row.role]}</td><td>{levels[row.level]}</td><td className={financeStyles.number}>{money(row.monthlySalaryCents)}</td><td className={financeStyles.number}>{row.monthlyBonusCents ? money(row.monthlyBonusCents) : "—"}</td></tr>)}
    </tbody></table></div>
    <div className={financeStyles.tableWrap}><table style={{ minWidth: 0 }}><caption className={styles.muted}>Time planejado ({plan.firstMonth ? monthLabel(plan.firstMonth) : ""})</caption><thead><tr><th>Cargo</th><th>Qtd.</th><th>Início</th><th>Observação</th></tr></thead><tbody>
      {plan.headcount.filter((row) => row.month === plan.lastMonth).map((row, index) => <tr key={index}><td>{roles[row.role]} · {levels[row.level]}</td><td>{row.count}</td><td>{dateLabel(row.startsOn)}</td><td>{row.note ?? "—"}</td></tr>)}
    </tbody></table></div>
  </div>;
}

/* ---------------------------------- Metas ---------------------------------- */

function MetasView({ data, plan }: Readonly<{ data: ScreenData; plan: PlanData }>) {
  const month = data.month!;
  const [year, value] = month.month.split("-");
  return <>
    <nav aria-label="Meses do plano" className={styles.monthChips}>{plan.months.map((row) => { const [y, m] = row.month.split("-"); return <Link key={row.month} aria-current={row.month === month.month ? "page" : undefined} href={`/financeiro?section=metas-forecasting&view=metas&plan=${plan.key}${plan.status !== "PUBLISHED" ? `&version=${plan.version}` : ""}&month=${Number(m)}&year=${y}`}>{monthLabel(row.month)}</Link>; })}</nav>
    <section aria-label={`Resumo de ${month.month}`} className={styles.cards} data-testid="growth-plan-cards">
      {month.cards.map((card) => <article className={styles.card} key={card.key}>
        <span>{card.label}</span>
        <strong><Metric metric={card.actual} format={card.key === "cacCents" ? "UNIT_CENTS" : card.format} /></strong>
        <small>Meta {formatValue(card.key === "cacCents" ? "UNIT_CENTS" : card.format, card.target)}</small>
        <footer><Attain value={card.attainment} /><StatusBadge tone={badgeTone(card.attainment?.tone)}>{month.phase === "FUTURE" ? "Futuro" : toneLabel(card.attainment?.tone)}</StatusBadge></footer>
      </article>)}
    </section>
    <Funnel month={month} />
    <LineTable title="Receitas do mês" lines={month.lines.filter((line) => line.section === "REVENUE")} sources={{ soldAcvCents: "Anúncios / oportunidade", upfrontCents: "Pagamentos ligados ao contrato", upfrontShareBps: "Calculado", installmentsCents: "Financeiro", cashInCents: "Financeiro › Fluxo de Caixa", mrrCents: "Livro de receita (MRR)", activeCustomers: "Receita / clientes" }} />
    <LineTable title="Custos do mês" description="Realizado: despesas liquidadas agrupadas pelo mapeamento de categorias." lines={month.lines.filter((line) => line.section === "COSTS")} extra={month.unmapped.length ? <>
      <tr className={styles.sectionRow}><th colSpan={6}>Sem linha no plano (informativo, fora do total)</th></tr>
      {month.unmapped.map((item) => <tr key={item.categoryId}><td>{item.name}</td><td className={financeStyles.number}>—</td><td className={financeStyles.number}><Link href={month.links.expenses}>{money(item.amountCents)}</Link></td><td>—</td><td>—</td><td>Financeiro › Despesas</td></tr>)}
    </> : null} />
    <LineTable title="Resultado do mês" lines={month.lines.filter((line) => line.section === "RESULT")} />
    <TeamTable data={data} lines={month.lines.filter((line) => line.section === "TEAM")} />
    <Semester data={data} />
    <p className={financeStyles.info}>Período {dateLabel(`${year}-${value}-01`)}: cada número realizado abre a tela de origem já filtrada. {data.methods.acquisition}</p>
    <PlanAdmin data={data} plan={plan} />
    {data.permissions.mapping ? <CostMapping data={data} /> : null}
    {data.events.length ? <Panel title="Histórico do plano" description="Eventos append-only (criação, revisão, publicação, nova versão e retirada)."><ul className={styles.legend} style={{ display: "grid" }}>{data.events.map((event) => <li key={event.sequence}>#{event.sequence} · {event.type} · {dateLabel(event.occurredAt)} · {event.reason}</li>)}</ul></Panel> : null}
  </>;
}

type MonthData = NonNullable<ScreenData["month"]>;

function Funnel({ month }: Readonly<{ month: MonthData }>) {
  const max = Math.max(1, ...month.funnel.flatMap((row) => [row.target, row.actual?.value ?? 0]));
  const future = month.phase === "FUTURE";
  return <Panel title="Funil do mês" description={`Leads, agendados, realizados e contratos com a mesma contagem de Trabalho › Anúncios. Em cinza, Marketing › Aquisição (coorte).`}
    action={<span className={styles.legend}><span><i style={{ background: "var(--gp-plan)" }} />Meta</span><span><i style={{ background: "var(--gp-actual)" }} />Realizado</span></span>}>
    <div className={styles.funnelBars} data-testid="growth-plan-funnel">
      {month.funnel.map((row) => <div className={styles.funnelBar} key={row.key}>
        <strong>{row.label}</strong>
        <div>
          <div className={styles.barTrack} title={`Meta ${formatValue("COUNT", row.target)}`}><div className={styles.barPlan} style={{ width: `${row.target / max * 100}%` }} /></div>
          <div className={styles.barTrack} title={future ? "Mês futuro" : `Realizado ${formatMetric("COUNT", row.actual)}`}><div className={styles.barActual} style={{ width: `${Math.min(100, (row.actual?.value ?? 0) / max * 100)}%` }} /></div>
        </div>
        <span>{formatValue("COUNT", row.target)} meta · {future ? "—" : formatMetric("COUNT", row.actual)} real</span>
      </div>)}
    </div>
    <div className={financeStyles.tableWrap}><table>
      <thead><tr><th>Etapa</th><th className={financeStyles.number}>Meta</th><th className={financeStyles.number}>Realizado</th><th className={financeStyles.number}>% atingimento</th><th className={financeStyles.number}>Ritmo esperado hoje</th><th className={financeStyles.number}>Taxa meta</th><th className={financeStyles.number}>Taxa real</th><th className={financeStyles.number}>Custo por unidade (meta)</th><th className={financeStyles.number}>Custo por unidade (real)</th></tr></thead>
      <tbody>{month.funnel.map((row) => <tr key={row.key}>
        <td><strong>{row.label}</strong></td>
        <td className={financeStyles.number}>{formatValue("COUNT", row.target)}</td>
        <td className={financeStyles.number}>{future ? "—" : <Metric metric={row.actual} format="COUNT" />}{!future && row.cohort ? <span className={styles.cohort} title={row.cohort.note}>Aquisição (coorte): {formatMetric("COUNT", row.cohort)}</span> : null}</td>
        <td className={financeStyles.number}><Attain value={row.attainment} /></td>
        <td className={financeStyles.number}>{row.expectedToday === null ? "—" : formatValue("COUNT", row.expectedToday)}</td>
        <td className={financeStyles.number}>{row.targetRateBps === null ? "—" : percent(row.targetRateBps)}</td>
        <td className={financeStyles.number}>{row.actualRate ? <Metric metric={row.actualRate} format="BPS" /> : "—"}</td>
        <td className={financeStyles.number}>{row.key === "newContracts" ? <strong>{unitMoney(row.targetUnitCents)} (CAC)</strong> : unitMoney(row.targetUnitCents)}</td>
        <td className={financeStyles.number}>{future || !row.actualUnit ? "—" : <span className={styles.tone} data-tone={row.unitAttainment?.tone}><Metric metric={row.actualUnit} format="UNIT_CENTS" /></span>}</td>
      </tr>)}</tbody>
    </table></div>
    {!future ? <p className={styles.muted} style={{ fontSize: 10, marginTop: 10 }}>Gasto de mídia do mês: <Metric metric={month.mediaSpend} format="CENTS" />. Custos por etapa usam o gasto dividido pela quantidade da etapa.</p> : null}
  </Panel>;
}

function LineTable({ title, description, lines, sources = {}, extra }: Readonly<{ title: string; description?: string; lines: MonthData["lines"]; sources?: Record<string, string>; extra?: ReactNode }>) {
  return <Panel title={title} {...(description ? { description } : {})}>
    <div className={financeStyles.tableWrap}><table>
      <thead><tr><th>Linha</th><th className={financeStyles.number}>Meta</th><th className={financeStyles.number}>Realizado</th><th className={financeStyles.number}>% atingimento</th><th>Status</th><th>Fonte do realizado</th></tr></thead>
      <tbody>{lines.map((line) => <tr key={line.key}>
        <td><strong>{line.label}</strong></td>
        <td className={financeStyles.number}>{formatValue(line.format, line.target)}</td>
        <td className={financeStyles.number}>{line.actual ? <Metric metric={line.actual} format={line.format} /> : "—"}</td>
        <td className={financeStyles.number}><Attain value={line.attainment} /></td>
        <td>{line.attainment ? <StatusBadge tone={badgeTone(line.attainment.tone)}>{toneLabel(line.attainment.tone)}</StatusBadge> : <span className={styles.muted}>Futuro</span>}</td>
        <td><small>{sources[line.key] ?? (line.actual?.note ? line.actual.note.split(".")[0] : "—")}</small></td>
      </tr>)}{extra}</tbody>
    </table></div>
  </Panel>;
}

function TeamTable({ data, lines }: Readonly<{ data: ScreenData; lines: MonthData["lines"] }>) {
  const { busy, send, notice } = useCommand();
  const [editing, setEditing] = useState<string | null>(null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const raw = String(form.get("value") ?? "").trim();
    void send({ action: "SET_ACTUAL_OVERRIDE", planId: data.plan!.id, month: data.month!.month, metric: editing, value: raw === "" ? null : Number(raw), reason: form.get("reason") }, "Ajuste manual registrado.").then((ok) => ok && setEditing(null));
  }
  return <Panel title="Time e capacidade" description="Realizado da gestão de equipe; o ajuste manual fica auditado e marcado como manual.">
    {notice}
    <div className={financeStyles.tableWrap}><table>
      <thead><tr><th>Linha</th><th className={financeStyles.number}>Meta</th><th className={financeStyles.number}>Realizado</th><th className={financeStyles.number}>% atingimento</th><th>Ações</th></tr></thead>
      <tbody>{lines.map((line) => <tr key={line.key}>
        <td><strong>{line.label}</strong>{line.key === "heldPerCloserPerDay" ? <small>meta 4,5 (máximo 7)</small> : null}</td>
        <td className={financeStyles.number}>{formatValue(line.format, line.target)}</td>
        <td className={financeStyles.number}>{line.actual ? <Metric metric={line.actual} format={line.format} /> : "—"}</td>
        <td className={financeStyles.number}><Attain value={line.attainment} /></td>
        <td>{data.permissions.manage && ["closers", "sdrs", "customerSuccess"].includes(line.key) && data.month!.phase !== "FUTURE" ? <Button size="sm" variant="secondary" onClick={() => setEditing(line.key)}>Ajuste manual</Button> : "—"}</td>
      </tr>)}</tbody>
    </table></div>
    {editing ? <form className={styles.form} onSubmit={submit}>
      <label>Valor realizado ({lines.find((line) => line.key === editing)?.label}) — vazio remove o ajuste<input name="value" type="number" min={0} max={10000} /></label>
      <label>Motivo<input name="reason" required minLength={3} /></label>
      <div className={styles.actions}><Button disabled={busy} type="submit">Salvar ajuste</Button><Button disabled={busy} type="button" variant="secondary" onClick={() => setEditing(null)}>Cancelar</Button></div>
    </form> : null}
  </Panel>;
}

function Semester({ data }: Readonly<{ data: ScreenData }>) {
  const rows = data.semester!.rows;
  return <Panel title="Semestre num relance" description="Realizado em destaque e meta embaixo, com a cor do status. Meses futuros mostram só a meta.">
    <div className={financeStyles.tableWrap} data-testid="growth-plan-semester"><table>
      <thead><tr><th>Linha</th>{data.semester!.months.map((item) => <th className={financeStyles.number} key={item.month}>{monthLabel(item.month)}</th>)}<th className={financeStyles.number}>Semestre</th></tr></thead>
      <tbody>{rows.flatMap((row, index) => {
        const header = index === 0 || rows[index - 1]!.section !== row.section ? ([<tr className={styles.sectionRow} key={`section-${row.section}`}><th colSpan={data.semester!.months.length + 2}>{sectionLabels[row.section]}</th></tr>]) : [];
        return [...header, <tr key={row.key}>
          <td>{row.label}</td>
          {row.cells.map((cell) => <td className={`${financeStyles.number} ${styles.cell}`} key={cell.month} data-tone={cell.tone} data-future={cell.phase === "FUTURE" || undefined}>
            {cell.phase === "FUTURE" ? <strong>{formatValue(row.format, cell.target)}</strong> : <><strong><Metric metric={cell.actual} format={row.format} /></strong><small>meta {formatValue(row.format, cell.target)}</small></>}
          </td>)}
          <td className={`${financeStyles.number} ${styles.cell}`}>{row.total.actual !== null ? <><strong>{formatValue(row.format, row.total.actual)}</strong><small>meta {formatValue(row.format, row.total.target)}</small></> : <strong>{formatValue(row.format, row.total.target)}</strong>}</td>
        </tr>];
      })}</tbody>
    </table></div>
  </Panel>;
}

/* ------------------------------ Edição do plano ----------------------------- */

const editableMonthKeys = ["businessDays", "closers", "sdrs", "customerSuccess", "leads", "meetingsScheduled", "meetingsHeld", "newContracts", "activeCustomers", "soldAcvCents", "upfrontCents", "installmentsCents", "cashInCents", "adSpendCents", "payrollCents", "commissionsCents", "officeCents", "infraCents", "aiCents", "taxCents", "totalCostCents", "profitCents", "proLaboreCents", "cashEndCents", "mrrCents"] as const;

function PlanAdmin({ data, plan }: Readonly<{ data: ScreenData; plan: PlanData }>) {
  const { busy, send, notice } = useCommand();
  const draft = plan.status === "DRAFT";
  if (!data.permissions.manage && !data.permissions.publish) return null;
  const reasoned = (action: string, success: string) => { const reason = window.prompt("Informe o motivo:"); if (reason && reason.trim().length >= 3) void send({ action, planId: plan.id, expectedRevision: plan.revision, reason: reason.trim() }, success); };
  function saveAssumptions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const assumptions = plan.assumptions.flatMap((item) => { const value = String(form.get(item.key) ?? "").trim(); return value && value !== item.value ? [{ key: item.key, value }] : []; });
    if (!assumptions.length) return;
    void send({ action: "UPDATE_DRAFT", planId: plan.id, expectedRevision: plan.revision, assumptions }, "Premissas salvas.");
  }
  function saveMonths(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const months = plan.months.map((row) => ({ month: row.month, holidays: row.holidays, ...Object.fromEntries(editableMonthKeys.map((field) => { const raw = String(form.get(`${row.month}:${field}`) ?? ""); const parsed = Number(raw.replace(/\./g, "").replace(",", ".")); return [field, field.endsWith("Cents") ? Math.round(parsed * 100) : Math.round(parsed)]; })) }));
    void send({ action: "UPDATE_DRAFT", planId: plan.id, expectedRevision: plan.revision, months }, "Metas mensais salvas.");
  }
  return <Panel title="Edição do plano" description={draft ? "Rascunho: premissas e metas editáveis. Publicar exige permissão e motivo." : "O plano publicado não muda. Crie uma nova versão para editar."}
    action={<div className={styles.actions}>
      {draft && data.permissions.manage ? <Button disabled={busy} size="sm" variant="secondary" onClick={() => void send({ action: "RECALCULATE_TARGETS", planId: plan.id, expectedRevision: plan.revision }, "Metas recalculadas pelas premissas.")}>Recalcular metas pelas premissas</Button> : null}
      {draft && data.permissions.publish ? <Button disabled={busy} size="sm" onClick={() => reasoned("PUBLISH", "Plano publicado.")}>Publicar</Button> : null}
      {plan.status === "PUBLISHED" && data.permissions.publish ? <Button disabled={busy} size="sm" variant="secondary" onClick={() => reasoned("NEW_VERSION", "Nova versão criada em rascunho.")}>Nova versão</Button> : null}
      {plan.status === "PUBLISHED" && data.permissions.publish ? <Button disabled={busy} size="sm" variant="secondary" onClick={() => reasoned("RETIRE", "Plano retirado.")}>Retirar</Button> : null}
    </div>}>
    {notice}
    {draft && data.permissions.manage ? <>
      <details className={styles.details}><summary>Editar premissas</summary>
        <form className={styles.form} onSubmit={saveAssumptions}>
          {plan.assumptions.map((item) => <label key={item.key}>{item.label} <small className={styles.muted}>({item.valueKind === "BPS" ? "basis points" : item.valueKind === "CENTS" ? "centavos" : item.valueKind === "INTEGER" ? "inteiro" : "texto"})</small><input name={item.key} defaultValue={item.value} /></label>)}
          <div className={styles.actions}><Button disabled={busy} type="submit">Salvar premissas</Button></div>
        </form>
      </details>
      <details className={styles.details}><summary>Editar metas mensais</summary>
        <form onSubmit={saveMonths}>
          <div className={financeStyles.tableWrap}><table><thead><tr><th>Linha</th>{plan.months.map((row) => <th key={row.month}>{monthLabel(row.month)}</th>)}</tr></thead><tbody>
            {editableMonthKeys.map((field) => <tr key={field}><td>{field}{field.endsWith("Cents") ? <small>R$</small> : null}</td>{plan.months.map((row) => <td key={row.month}><input className={styles.tableInput} name={`${row.month}:${field}`} defaultValue={field.endsWith("Cents") ? (row[field] / 100).toFixed(2).replace(".", ",") : String(row[field])} inputMode="decimal" /></td>)}</tr>)}
          </tbody></table></div>
          <div className={styles.actions} style={{ marginTop: 12 }}><Button disabled={busy} type="submit">Salvar metas</Button></div>
        </form>
      </details>
    </> : null}
  </Panel>;
}

function CostMapping({ data }: Readonly<{ data: ScreenData }>) {
  const { busy, send, notice } = useCommand();
  const [changes, setChanges] = useState<Record<string, string>>({});
  const labels = data.costLineLabels as Record<string, string>;
  const rows = data.costMapping;
  function save() {
    const mappings = rows.flatMap((row) => {
      const next = changes[row.categoryId] ?? (row.line && !row.confirmed ? row.line : undefined);
      if (next === undefined) return [];
      return [{ categoryId: row.categoryId, line: next === "" ? null : next }];
    });
    if (!mappings.length) return;
    void send({ action: "UPDATE_COST_MAPPING", mappings }, "Mapeamento de custos salvo.").then((ok) => ok && setChanges({}));
  }
  return <Panel title="Mapeamento de custos" description="Liga cada categoria do Financeiro a uma linha de custo do plano. Categorias sem linha aparecem em “Sem linha no plano”. Salvar confirma as sugestões exibidas."
    action={<Button disabled={busy} size="sm" onClick={save}>Salvar mapeamento</Button>}>
    {notice}
    <div className={financeStyles.tableWrap}><table>
      <thead><tr><th>Categoria</th><th>Linha do plano</th><th>Situação</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.categoryId}>
        <td><strong>{row.name}</strong><small>{row.key}</small></td>
        <td><select aria-label={`Linha do plano para ${row.name}`} value={changes[row.categoryId] ?? row.line ?? ""} onChange={(event) => setChanges((current) => ({ ...current, [row.categoryId]: event.target.value }))}>
          <option value="">Sem linha no plano</option>
          {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></td>
        <td>{row.line ? row.confirmed ? <StatusBadge tone="success">Confirmado</StatusBadge> : <StatusBadge tone="warning">Sugerido — confirmar</StatusBadge> : row.suggested ? <small>Sugestão: {labels[row.suggested]}</small> : <small>—</small>}</td>
      </tr>)}</tbody>
    </table></div>
  </Panel>;
}

/* -------------------------------- Forecasting ------------------------------- */

type ForecastBody = NonNullable<ForecastData["forecast"]>;

function ForecastView({ data, plan }: Readonly<{ data: ForecastData; plan: PlanData }>) {
  const forecast = data.forecast!;
  const months = plan.months.map((row) => row.month);
  return <>
    <section className={styles.verdict} data-verdict={forecast.verdict} data-testid="growth-plan-verdict">
      <strong>{forecast.verdictLabel}</strong>
      {forecast.deciders.map((item) => { const line = forecast.lines.find((entry) => entry.key === item.key)!; return <div key={item.key}><span className={styles.muted}>{item.label}{item.key === "cashEndCents" ? " (fim do semestre)" : " (semestre)"}</span><strong>{formatValue(line.format, item.projected)} projetado</strong><small>plano {formatValue(line.format, item.plan)} · {item.attainmentBps === null ? "—" : percent(item.attainmentBps)}</small></div>; })}
    </section>
    <p className={financeStyles.info}>Projeção: meses fechados = realizado; mês corrente = realizado ÷ dias úteis decorridos × dias úteis do mês; meses futuros = motor do plano com as taxas reais de {forecast.rateMonths.map(monthLabel).join(" e ")} ({Object.keys(forecast.realRates).length ? "taxas sem base mantêm a premissa" : "sem base real: mantém as premissas"}) e {forecast.realClosers ? `${forecast.realClosers.count} vendedores realizados` : "o time planejado"} mais as contratações planejadas. Parcelas da base: {forecast.receivablesSource === "CRM" ? "A Pagar / Receber do CRM" : "valores do plano"}.</p>
    <div className={styles.grid2}>
      <Panel title="Caixa no fim de cada mês" description="Plano × projeção"><AnalyticsChart label="Caixa no fim do mês: plano e projeção" formatValue={(value) => money(value * 100)} series={[{ key: "plan", label: "Plano", color: "var(--gp-plan)" }, { key: "projection", label: "Projeção", color: "var(--gp-projection)" }]} points={months.map((month, index) => ({ label: monthLabel(month), values: { plan: lineOf(forecast, "cashEndCents").plan[index]! / 100, projection: lineOf(forecast, "cashEndCents").projected[index]! / 100 } }))} /></Panel>
      <Panel title="Contratos novos por mês" description="Plano × realizado × projeção"><GroupedBars months={months} series={[{ label: "Plano", color: "var(--gp-plan)", values: lineOf(forecast, "newContracts").plan }, { label: "Realizado", color: "var(--gp-actual)", values: lineOf(forecast, "newContracts").actual.map((item) => item?.value ?? null) }, { label: "Projeção", color: "var(--gp-projection)", values: lineOf(forecast, "newContracts").projected }]} format={(value) => formatValue("COUNT", value)} /></Panel>
      <Panel title="Custos por linha, por mês" description="Projeção empilhada"><StackedBars months={months} series={(["adSpendCents", "payrollCents", "commissionsCents", "officeCents", "infraCents", "aiCents", "taxCents"] as const).map((key, index) => ({ label: lineOf(forecast, key).label, color: ["var(--gp-plan)", "var(--gp-actual)", "var(--gp-projection)", "var(--gp-s4)", "var(--gp-s5)", "var(--gp-s6)", "var(--gp-s7)"][index]!, values: lineOf(forecast, key).projected }))} /></Panel>
      <Panel title="Funil semestral" description="Plano × projeção"><FunnelCompare forecast={forecast} /></Panel>
    </div>
    <ForecastTable forecast={forecast} months={months} />
    <Levers forecast={forecast} />
    <Snapshots data={data} />
  </>;
}

function lineOf(forecast: ForecastBody, key: string) { return forecast.lines.find((line) => line.key === key)!; }

type BarSeries = { label: string; color: string; values: readonly (number | null)[] };

function Legend({ series }: Readonly<{ series: readonly { label: string; color: string }[] }>) {
  return <div className={styles.legend}>{series.map((item) => <span key={item.label}><i style={{ background: item.color }} />{item.label}</span>)}</div>;
}

function GroupedBars({ months, series, format }: Readonly<{ months: readonly string[]; series: readonly BarSeries[]; format: (value: number) => string }>) {
  const max = Math.max(1, ...series.flatMap((item) => item.values.map((value) => value ?? 0)));
  const width = 720, height = 240, top = 16, bottom = 214, left = 44, slot = (width - left) / months.length, bar = Math.min(18, (slot - 16) / series.length - 2);
  return <><Legend series={series} /><svg className={styles.svg} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Contratos novos por mês">
    {[0, 0.5, 1].map((step) => <g key={step}><line x1={left} x2={width} y1={bottom - (bottom - top) * step} y2={bottom - (bottom - top) * step} strokeDasharray="3 5" /><text x={left - 6} y={bottom - (bottom - top) * step + 4} textAnchor="end">{format(max * step)}</text></g>)}
    {months.map((month, index) => <g key={month}>
      {series.map((item, position) => { const value = item.values[index]; if (value === null || value === undefined) return null; const h = value / max * (bottom - top); const x = left + index * slot + (slot - series.length * (bar + 2)) / 2 + position * (bar + 2); return <rect key={item.label} data-hover x={x} y={bottom - h} width={bar} height={Math.max(h, 0)} rx={3} fill={item.color}><title>{`${monthLabel(month)} · ${item.label}: ${format(value)}`}</title></rect>; })}
      <text x={left + index * slot + slot / 2} y={height - 6} textAnchor="middle">{monthLabel(month)}</text>
    </g>)}
  </svg></>;
}

function StackedBars({ months, series }: Readonly<{ months: readonly string[]; series: readonly BarSeries[] }>) {
  const totals = months.map((_, index) => series.reduce((sum, item) => sum + (item.values[index] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const width = 720, height = 240, top = 16, bottom = 214, left = 64, slot = (width - left) / months.length, bar = Math.min(48, slot - 24);
  return <><Legend series={series} /><svg className={styles.svg} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Custos projetados por linha e mês">
    {[0, 0.5, 1].map((step) => <g key={step}><line x1={left} x2={width} y1={bottom - (bottom - top) * step} y2={bottom - (bottom - top) * step} strokeDasharray="3 5" /><text x={left - 6} y={bottom - (bottom - top) * step + 4} textAnchor="end">{money(max * step)}</text></g>)}
    {months.map((month, index) => { let y = bottom; return <g key={month}>
      {series.map((item) => { const value = item.values[index] ?? 0; const h = value / max * (bottom - top); y -= h; return h > 0 ? <rect key={item.label} data-hover x={left + index * slot + (slot - bar) / 2} y={y} width={bar} height={Math.max(0, h - 2)} fill={item.color}><title>{`${monthLabel(month)} · ${item.label}: ${money(value)}`}</title></rect> : null; })}
      <text x={left + index * slot + slot / 2} y={height - 6} textAnchor="middle">{monthLabel(month)}</text>
    </g>; })}
  </svg></>;
}

function FunnelCompare({ forecast }: Readonly<{ forecast: ForecastBody }>) {
  const keys = ["leads", "meetingsScheduled", "meetingsHeld", "newContracts"] as const;
  const max = Math.max(1, ...keys.flatMap((key) => [lineOf(forecast, key).semester.plan, lineOf(forecast, key).semester.projected]));
  return <><Legend series={[{ label: "Plano", color: "var(--gp-plan)" }, { label: "Projeção", color: "var(--gp-projection)" }]} />
    <div className={styles.funnelBars}>{keys.map((key) => { const line = lineOf(forecast, key); return <div className={styles.funnelBar} key={key}>
      <strong>{line.label}</strong>
      <div><div className={styles.barTrack} title={`Plano ${formatValue("COUNT", line.semester.plan)}`}><div className={styles.barPlan} style={{ width: `${line.semester.plan / max * 100}%` }} /></div><div className={styles.barTrack} title={`Projeção ${formatValue("COUNT", line.semester.projected)}`}><div className={styles.barPlan} style={{ background: "var(--gp-projection)", width: `${line.semester.projected / max * 100}%` }} /></div></div>
      <span>{formatValue("COUNT", line.semester.plan)} plano · {formatValue("COUNT", line.semester.projected)} projeção</span>
    </div>; })}</div></>;
}

function ForecastTable({ forecast, months }: Readonly<{ forecast: ForecastBody; months: readonly string[] }>) {
  return <Panel title="Forecast semestral por linha" description="Plano, realizado e projeção mês a mês; desvio = projeção − plano.">
    <div className={financeStyles.tableWrap} data-testid="growth-plan-forecast-table"><table>
      <thead><tr><th>Linha</th><th>Série</th>{months.map((month) => <th className={financeStyles.number} key={month}>{monthLabel(month)}</th>)}<th className={financeStyles.number}>Semestre</th></tr></thead>
      <tbody>{forecast.lines.flatMap((line) => [
        <tr key={`${line.key}-plan`}><td rowSpan={4}><strong>{line.label}</strong></td><td>Plano</td>{line.plan.map((value, index) => <td className={financeStyles.number} key={index}>{formatValue(line.format, value)}</td>)}<td className={financeStyles.number}>{formatValue(line.format, line.semester.plan)}</td></tr>,
        <tr key={`${line.key}-actual`}><td>Realizado</td>{line.actual.map((value, index) => <td className={financeStyles.number} key={index}>{value ? <Metric metric={value} format={line.format} /> : <span className={styles.muted}>—</span>}</td>)}<td className={financeStyles.number}>{line.semester.actualToDate === null ? "—" : formatValue(line.format, line.semester.actualToDate)}</td></tr>,
        <tr key={`${line.key}-projection`}><td>Projeção</td>{line.projected.map((value, index) => <td className={financeStyles.number} key={index}>{formatValue(line.format, value)}</td>)}<td className={financeStyles.number}><strong>{formatValue(line.format, line.semester.projected)}</strong></td></tr>,
        <tr key={`${line.key}-deviation`}><td>Desvio</td>{line.deviation.map((value, index) => <td className={financeStyles.number} key={index}><span className={styles.tone} data-tone={deviationTone(line.kind, value)}>{formatValue(line.format, value)}{line.deviationBps[index] !== null ? ` (${percent(line.deviationBps[index]!)})` : ""}</span></td>)}<td className={financeStyles.number}><span className={styles.tone} data-tone={deviationTone(line.kind, line.semester.deviation)}>{formatValue(line.format, line.semester.deviation)}{line.semester.deviationBps !== null ? ` (${percent(line.semester.deviationBps)})` : ""}</span></td></tr>,
      ])}</tbody>
    </table></div>
  </Panel>;
}

function deviationTone(kind: string, value: number) {
  if (kind === "NEUTRAL" || Math.abs(value) < 1) return "NEUTRAL";
  const good = kind === "COST" ? value < 0 : value > 0;
  return good ? "GREEN" : "RED";
}

function Levers({ forecast }: Readonly<{ forecast: ForecastBody }>) {
  return <Panel title="Onde mexer" description={`Efeito no semestre se a taxa real chegar à meta (base: ${formatValue("COUNT", forecast.baseline.contracts)} contratos, CAC ${forecast.baseline.cacCents === null ? "—" : unitMoney(forecast.baseline.cacCents)}).`}>
    <div className={financeStyles.tableWrap}><table>
      <thead><tr><th>Alavanca</th><th className={financeStyles.number}>Plano</th><th className={financeStyles.number}>Real</th><th className={financeStyles.number}>Efeito nos contratos do semestre</th><th className={financeStyles.number}>Efeito no CAC</th></tr></thead>
      <tbody>{forecast.levers.map((lever) => <tr key={lever.key}>
        <td><strong>{lever.label}</strong></td>
        <td className={financeStyles.number}>{lever.format === "CENTS" ? unitMoney(lever.plan) : `${percent(lever.plan)}${lever.key === "annualChurnBps" ? " ao ano" : ""}`}</td>
        <td className={financeStyles.number}>{lever.real === null ? <span title="Sem base nos últimos 2 meses fechados">Sem base</span> : lever.format === "CENTS" ? unitMoney(lever.real) : percent(lever.real)}</td>
        <td className={financeStyles.number}>{lever.contractsEffect === null ? "—" : `${lever.contractsEffect > 0 ? "+" : ""}${formatValue("COUNT", lever.contractsEffect)}`}</td>
        <td className={financeStyles.number}>{lever.cacEffectCents === null ? "—" : `${lever.cacEffectCents > 0 ? "+" : ""}${unitMoney(lever.cacEffectCents)}`}</td>
      </tr>)}</tbody>
    </table></div>
  </Panel>;
}

function Snapshots({ data }: Readonly<{ data: ForecastData }>) {
  const { busy, send, notice } = useCommand();
  const snapshots = data.snapshots;
  const [left, setLeft] = useState(snapshots[1]?.id ?? "");
  const [right, setRight] = useState(snapshots[0]?.id ?? "");
  const pair = useMemo(() => [snapshots.find((item) => item.id === left), snapshots.find((item) => item.id === right)] as const, [left, right, snapshots]);
  const labels: Record<string, string> = { newContracts: "Contratos novos (semestre)", cashInCents: "Total que entra no caixa (semestre)", cashEndCents: "Caixa no fim do semestre" };
  const format = (key: string, value: number | undefined) => value === undefined ? "—" : key === "newContracts" ? formatValue("COUNT", value) : money(value);
  return <Panel title="Snapshots do forecast" description="Fotografias imutáveis da projeção. Há um snapshot automático no 1º dia útil de cada mês."
    action={data.permissions.manage ? <Button disabled={busy} size="sm" onClick={() => void send({ action: "FREEZE_FORECAST", planId: data.plan!.id }, "Forecast de hoje congelado.")}>Congelar forecast de hoje</Button> : null}>
    {notice}
    {!snapshots.length ? <EmptyState compact title="Nenhum snapshot" description="Congele o forecast para comparar depois." /> : <>
      <div className={financeStyles.tableWrap}><table>
        <thead><tr><th>Data</th><th>Origem</th><th>Veredito</th>{Object.values(labels).map((label) => <th className={financeStyles.number} key={label}>{label}</th>)}</tr></thead>
        <tbody>{snapshots.map((item) => <tr key={item.id}><td>{dateLabel(item.asOfDate)}</td><td>{item.trigger === "AUTOMATIC" ? "Automático" : "Manual"}{item.note ? <small>{item.note}</small> : null}</td><td>{item.verdict ?? "—"}</td>{Object.keys(labels).map((key) => <td className={financeStyles.number} key={key}>{format(key, item.deciders.find((decider) => decider.key === key)?.projected)}</td>)}</tr>)}</tbody>
      </table></div>
      {snapshots.length > 1 ? <>
        <div className={styles.form}>
          <label>Comparar<select value={left} onChange={(event) => setLeft(event.target.value)}>{snapshots.map((item) => <option key={item.id} value={item.id}>{dateLabel(item.asOfDate)} · {item.trigger === "AUTOMATIC" ? "auto" : "manual"}</option>)}</select></label>
          <label>com<select value={right} onChange={(event) => setRight(event.target.value)}>{snapshots.map((item) => <option key={item.id} value={item.id}>{dateLabel(item.asOfDate)} · {item.trigger === "AUTOMATIC" ? "auto" : "manual"}</option>)}</select></label>
        </div>
        {pair[0] && pair[1] ? <div className={financeStyles.tableWrap}><table>
          <thead><tr><th>Linha</th><th className={financeStyles.number}>{dateLabel(pair[0].asOfDate)}</th><th className={financeStyles.number}>{dateLabel(pair[1].asOfDate)}</th><th className={financeStyles.number}>Diferença</th></tr></thead>
          <tbody>{Object.entries(labels).map(([key, label]) => { const a = pair[0]!.deciders.find((item) => item.key === key)?.projected; const b = pair[1]!.deciders.find((item) => item.key === key)?.projected; return <tr key={key}><td>{label}</td><td className={financeStyles.number}>{format(key, a)}</td><td className={financeStyles.number}>{format(key, b)}</td><td className={financeStyles.number}>{a === undefined || b === undefined ? "—" : format(key, b - a)}</td></tr>; })}</tbody>
        </table></div> : null}
      </> : null}
    </>}
  </Panel>;
}
