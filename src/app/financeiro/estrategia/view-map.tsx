"use client";

import { horizonLabels, triggerStateLabels } from "@/modules/roadmap/domain/roadmap-contracts";

import { AreaStatusBars, Burnup, Funnel, Ring, Sparkline, StatusDonut } from "./roadmap-charts";
import { Badge, dateLabel, formatUnit, HealthBadge, ItemLink, KpiValue, Panel, percent, ProgressBar, StatusPill, useRoadmap, useTint, type Kpi, type Objective } from "./roadmap-ui";
import styles from "./roadmap.module.css";

export function MapView() {
  const { data, kpi, initiative } = useRoadmap();
  const featured = data.kpis.filter((item) => item.featured);
  const focus = data.focus.map((id) => initiative(id)).filter((item) => item !== undefined);
  const catchUp = data.catchUp.initiatives.map((id) => initiative(id)).filter((item) => item !== undefined);
  const lateDecisions = data.decisions.filter((item) => data.catchUp.decisions.includes(item.id));
  const holdTriggers = data.triggers.filter((item) => data.catchUp.triggers.includes(item.id));
  const highRisks = data.risks.filter((item) => data.catchUp.risks.includes(item.id));
  const next = data.milestones.find((item) => item.id === data.nextMilestoneId) ?? null;
  const funnel = data.charts.funnel;
  return <>
    <div className={styles.strip}>
      <StripColumn hint="de onde partimos" items={featured} mode="baseline" title="Onde estávamos" />
      <span aria-hidden="true" className={styles.stripArrow}>→</span>
      <StripColumn hint={`hoje, ${dateLabel(data.today)}`} items={featured} mode="current" title="Onde estamos" />
      <span aria-hidden="true" className={styles.stripArrow}>→</span>
      <StripColumn hint="onde queremos chegar" items={featured} mode="target" title="Metas" />
    </div>

    <section aria-label="Objetivos" className={styles.objectives}>{data.objectives.map((objective) => <ObjectiveCard key={objective.id} objective={objective} />)}</section>

    <div className={styles.grid2}>
      <Panel description="Até 7 iniciativas do horizonte Agora, críticas primeiro." id="rm-focus" title="Foco da semana">
        {focus.length ? <ol className={styles.list}>{focus.map((item) => <li key={item.id}>
          <div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={item.code} />{item.title}{item.critical ? <Badge tone="danger">crítico</Badge> : null}</span><HealthBadge compact health={item.health} reasons={item.healthReasons} /></div>
          <div className={styles.listMeta}><StatusPill status={item.status} /><span>{item.ownerLabel ?? "Sem responsável"}</span><span>até {dateLabel(item.endDate)}</span></div>
          {item.nextStep ? <span className={styles.small}>→ {item.nextStep}</span> : null}
        </li>)}</ol> : <p className={styles.muted}>Nada no horizonte Agora.</p>}
      </Panel>
      <Panel description="O que está vermelho, atrasado ou pedindo decisão." id="rm-catchup" title="Correr atrás">
        {catchUp.length + lateDecisions.length + holdTriggers.length + highRisks.length === 0 ? <p className={styles.muted}>Nada vermelho agora. 🎉</p> : null}
        {catchUp.length ? <ul className={styles.list}>{catchUp.slice(0, 8).map((item) => <li key={item.id}>
          <div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={item.code} />{item.title}</span><StatusPill compact status={item.status} /></div>
          <ul className={styles.reasons}>{item.healthReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </li>)}</ul> : null}
        {catchUp.length > 8 ? <p className={`${styles.small} ${styles.muted}`}>+{catchUp.length - 8} iniciativas em vermelho na aba Iniciativas.</p> : null}
        {lateDecisions.length ? <><p className={styles.subhead}>Decisões atrasadas</p><ul className={styles.list}>{lateDecisions.map((item) => <li key={item.id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={item.code} />{item.title}</span><span className={styles.overdue}>prazo {dateLabel(item.dueDate)}</span></div></li>)}</ul></> : null}
        {holdTriggers.length ? <><p className={styles.subhead}>Gatilhos em segurar</p><ul className={styles.list}>{holdTriggers.map((item) => <li key={item.id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={item.code} />{item.front}</span><Badge tone="danger">{triggerStateLabels.SEGURAR}</Badge></div></li>)}</ul></> : null}
        {highRisks.length ? <><p className={styles.subhead}>Riscos altos abertos</p><ul className={styles.list}>{highRisks.map((item) => <li key={item.id}><div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={item.code} />{item.title}</span></div></li>)}</ul></> : null}
      </Panel>
    </div>

    {next ? <Panel description={next.ifMissed ? `Se não bater: ${next.ifMissed}` : undefined} id="rm-next" title={`Próximo marco: ${next.code} · ${next.title}`}>
      <div className={styles.milestoneHero}>
        <div className={styles.countdown}><strong>{Math.max(0, next.daysLeft)}</strong><span>dias · {dateLabel(next.date)}</span></div>
        <ul className={styles.criteria}>{next.criteria.map((criterion) => {
          const linked = criterion.kpiId ? kpi(criterion.kpiId) : undefined;
          return <li key={criterion.id}><span className={styles.check} data-met={String(criterion.met)}>{criterion.met === true ? "✓" : criterion.met === false ? "✗" : "?"}</span><span>{criterion.text}{linked ? <> · <ItemLink code={linked.code} /> <KpiValue compact kpi={linked} /></> : null}</span></li>;
        })}</ul>
      </div>
    </Panel> : null}

    <div className={styles.grid2}>
      <Panel description="Todas as iniciativas, menos as arquivadas." id="rm-status" title="Status das iniciativas"><StatusDonut counts={data.charts.statusCounts} /></Panel>
      <Panel description="Onde está o trabalho e em que pé." id="rm-areas" title="Área × status"><AreaStatusBars rows={data.charts.areaStatus} /></Panel>
    </div>
    <div className={styles.grid2}>
      <Panel description="Entregues (rodando ou concluídas) contra o planejado pela data de fim." id="rm-burnup" title="Burn-up"><Burnup data={data.charts.burnup} /></Panel>
      <Panel description={funnel ? `${funnel.monthLabel} até hoje × meta do ${funnel.planName}` : "Sem MAPA publicado: o funil aparece quando houver plano."} id="rm-funnel" title="Funil do mês">
        {funnel ? <Funnel steps={funnel.rows.map((row) => ({ key: row.key, label: row.label, actual: row.actual.state === "VALUE" || row.actual.state === "ZERO" || row.actual.state === "PARTIAL" ? row.actual.value : null, target: row.target === null ? null : Number(row.target) }))} title="Funil do mês contra o MAPA" /> : <p className={styles.muted}>Indisponível.</p>}
        {funnel?.planStarts && funnel.planStarts > funnel.month ? <p className={`${styles.small} ${styles.muted}`}>O MAPA começa em {funnel.planStarts}; antes disso não há meta mensal.</p> : null}
      </Panel>
    </div>
  </>;
}

function StripColumn({ title, hint, items, mode }: Readonly<{ title: string; hint: string; items: readonly Kpi[]; mode: "baseline" | "current" | "target" }>) {
  return <section className={styles.stripCol}>
    <header><h3>{title}</h3><span>{hint}</span></header>
    {items.map((item) => <div className={styles.kpiCard} key={item.id}>
      <span><ItemLink code={item.code} /> {item.label}</span>
      <div className={styles.kpiCardRow}>
        {mode === "current" ? <strong><KpiValue compact kpi={item} /></strong> : <strong>{formatUnit(item.unit, mode === "baseline" ? item.baselineValue : item.targetValue, true)}</strong>}
        {mode === "current" ? <Sparkline label={`Evolução de ${item.code}`} values={item.history.map((point) => point.value)} /> : null}
      </div>
      <small>{mode === "baseline" ? dateLabel(item.baselineDate) : mode === "target" ? `até ${dateLabel(item.targetDate)}` : item.evaluation.expected !== null ? `esperado hoje: ${formatUnit(item.unit, item.evaluation.expected, true)}` : item.current.periodLabel ?? ""}</small>
    </div>)}
  </section>;
}

function ObjectiveCard({ objective }: Readonly<{ objective: Objective }>) {
  const { kpi, openItem } = useRoadmap();
  const tint = useTint(objective.color);
  return <article className={styles.card} onClick={() => openItem(objective.code)} onKeyDown={(event) => { if (event.key === "Enter") openItem(objective.code); }} ref={tint} role="button" tabIndex={0}>
    <div className={styles.objectiveHead}>
      <div><span className={styles.objectiveCode}>{objective.emoji} {objective.code}</span><h3>{objective.title}</h3>{objective.problem ? <p>{objective.problem}</p> : null}</div>
      <Ring bps={objective.progressBps ?? 0} color={objective.color} label={`${percent(objective.progressBps)} das iniciativas de ${objective.code} feito`} />
    </div>
    <div className={styles.miniBars}>{objective.kpiIds.slice(0, 4).map((id) => {
      const item = kpi(id); if (!item) return null;
      return <div className={styles.miniBar} key={id}>
        <div><span>{item.code} {item.label}</span><KpiValue compact kpi={item} /></div>
        <ProgressBar bps={item.evaluation.progressBps ?? 0} color={item.evaluation.tone === "GREEN" ? "var(--rm-green)" : item.evaluation.tone === "YELLOW" ? "var(--rm-yellow)" : item.evaluation.tone === "RED" ? "var(--rm-red)" : "var(--rm-muted)"} label={`${item.code}: ${percent(item.evaluation.progressBps)} do caminho até a meta`} />
      </div>;
    })}</div>
    <div className={styles.healthCounts}>
      <span>🔴 {objective.healthCounts.RED}</span><span>🟡 {objective.healthCounts.YELLOW}</span><span>🟢 {objective.healthCounts.GREEN}</span><span>⚪ {objective.healthCounts.NO_DATE}</span><span>✔ {objective.healthCounts.DONE}</span>
    </div>
    <div className={styles.objectiveFoot}>{objective.nextMilestone ? `Próximo marco: ${objective.nextMilestone.code} em ${objective.nextMilestone.daysLeft} dias (${dateLabel(objective.nextMilestone.date)})` : `${objective.initiativeCount} iniciativas · ${horizonLabels.AGORA} → ${horizonLabels.DEPOIS}`}</div>
  </article>;
}
