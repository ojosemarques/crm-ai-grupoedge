"use client";

import { milestoneStatusLabels, triggerStateLabels, type MilestoneStatus, type TriggerState } from "@/modules/roadmap/domain/roadmap-contracts";

import { ChartLegendKpi, KpiChart, Quadrant, Tinted } from "./roadmap-charts";
import { useDialogs } from "./roadmap-dialogs";
import { Badge, dateLabel, formatUnit, ItemLink, KpiValue, Panel, useRoadmap } from "./roadmap-ui";
import styles from "./roadmap.module.css";

const milestoneTone: Readonly<Record<MilestoneStatus, "success" | "danger" | "warning" | "neutral">> = { ATINGIDO: "success", NAO_ATINGIDO: "danger", PARCIAL: "warning", PENDENTE: "neutral" };
const triggerTone: Readonly<Record<TriggerState, "success" | "danger" | "neutral" | "info">> = { ACELERAR: "success", SEGURAR: "danger", NEUTRO: "info", SEM_BASE: "neutral" };

export function GoalsView() {
  const { data, canManage, openItem, kpi } = useRoadmap();
  const dialogs = useDialogs();
  return <>
    <Panel action={canManage ? <button className={styles.button} data-size="sm" onClick={() => dialogs({ kind: "create", entityType: "MILESTONE" })} type="button">Novo marco</button> : null}
      description="Cada marco é uma data com critérios. Critério ligado a KPI se avalia sozinho; os outros, na revisão." id="rm-milestones" title="Marcos">
      <div className={styles.milestoneTrack}>{data.milestones.map((milestone) => <article className={styles.milestoneCard} data-next={milestone.id === data.nextMilestoneId} key={milestone.id}>
        <header><ItemLink code={milestone.code} /><Badge tone={milestoneTone[milestone.status as MilestoneStatus] ?? "neutral"}>{milestoneStatusLabels[milestone.status as MilestoneStatus] ?? milestone.status}</Badge></header>
        <h3>{milestone.title}</h3>
        <span className={`${styles.small} ${styles.muted}`}>{dateLabel(milestone.date)} · {milestone.daysLeft >= 0 ? `faltam ${milestone.daysLeft} dias` : `há ${-milestone.daysLeft} dias`}</span>
        <ul className={styles.criteria}>{milestone.criteria.map((criterion) => <li key={criterion.id}><span className={styles.check} data-met={String(criterion.met)}>{criterion.met === true ? "✓" : criterion.met === false ? "✗" : "?"}</span><span className={styles.small}>{criterion.text}{criterion.auto ? <span className={styles.tag}>auto</span> : null}</span></li>)}</ul>
        {canManage ? <button className={styles.button} data-size="sm" onClick={() => dialogs({ kind: "review", milestone })} type="button">Revisar marco</button> : null}
      </article>)}</div>
    </Panel>

    <Panel action={<ChartLegendKpi />} description="Realizado × meta mês a mês. Verde ≥ 100% do esperado hoje, amarelo ≥ 80%, vermelho abaixo. Indisponível nunca vira zero." id="rm-kpis" title="Metas (KPIs)">
      {data.objectives.map((objective) => {
        const own = data.kpis.filter((item) => item.objectiveId === objective.id);
        if (!own.length) return null;
        return <Tinted as="section" className={styles.objectiveBlock ?? ""} color={objective.color} key={objective.id}>
          <h3>{objective.emoji} {objective.code} · {objective.title}</h3>
          <div className={styles.kpiGrid}>{own.map((item) => <article className={styles.kpiPanel} key={item.id}>
            <header><h4><ItemLink code={item.code} /> {item.label}</h4><KpiValue kpi={item} /></header>
            <KpiChart baseline={item.baselineValue} history={item.history} label={`${item.code} realizado contra a meta`} target={item.targetValue} targets={item.targets} unit={item.unit} />
            <div className={styles.kpiFacts}>
              <span>Esperado hoje: <b>{formatUnit(item.unit, item.evaluation.expected)}</b></span>
              <span>Meta: <b>{formatUnit(item.unit, item.targetValue)}</b> até {dateLabel(item.targetDate)}</span>
              <span>Base: <b>{formatUnit(item.unit, item.baselineValue)}</b></span>
              <span>{item.sourceLabel}</span>
            </div>
            {canManage && item.source === "MANUAL" ? <button className={styles.button} data-size="sm" onClick={() => dialogs({ kind: "reading", kpi: item })} type="button">Lançar leitura</button> : null}
          </article>)}</div>
        </Tinted>;
      })}
      {canManage ? <div><button className={styles.button} data-size="sm" onClick={() => dialogs({ kind: "create", entityType: "KPI" })} type="button">Nova meta (KPI)</button></div> : null}
    </Panel>

    <div className={styles.grid2}>
      <Panel description="Onde cada iniciativa cai: impacto (vertical) contra esforço (horizontal)." id="rm-quadrant" title="Impacto × esforço">
        <Quadrant initiatives={data.initiatives} onOpen={openItem} />
      </Panel>
      <Panel description="Regras de acelerar ou segurar cada frente. O estado é manual: diga o que os números mostram." id="rm-triggers" title="Gatilhos">
        <ul className={styles.list}>{data.triggers.map((trigger) => <li key={trigger.id}>
          <div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={trigger.code} />{trigger.front}</span>
            {canManage ? <button className={styles.button} data-size="sm" onClick={() => dialogs({ kind: "trigger", trigger })} type="button"><Badge tone={triggerTone[trigger.state as TriggerState] ?? "neutral"}>{triggerStateLabels[trigger.state as TriggerState] ?? trigger.state}</Badge> mudar</button>
              : <Badge tone={triggerTone[trigger.state as TriggerState] ?? "neutral"}>{triggerStateLabels[trigger.state as TriggerState] ?? trigger.state}</Badge>}
          </div>
          {trigger.accelerateRule ? <span className={styles.small}>🚀 {trigger.accelerateRule}</span> : null}
          {trigger.holdRule ? <span className={styles.small}>✋ {trigger.holdRule}</span> : null}
          <div className={styles.listMeta}>{trigger.stateNote ? <span>{trigger.stateNote}</span> : null}{trigger.kpiIds.map((id) => { const entry = kpi(id); return entry ? <span key={id}>{entry.code}: <KpiValue compact kpi={entry} /></span> : null; })}</div>
        </li>)}</ul>
      </Panel>
    </div>
  </>;
}
