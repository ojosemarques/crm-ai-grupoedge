"use client";

import { decisionStatusLabels, decisionStatuses, riskLevelLabels, riskStatusLabels, type DecisionStatus, type RiskLevel, type RiskStatus } from "@/modules/roadmap/domain/roadmap-contracts";

import { useDialogs } from "./roadmap-dialogs";
import { Badge, dateLabel, ItemLink, Panel, useRoadmap } from "./roadmap-ui";
import styles from "./roadmap.module.css";

const levels: readonly RiskLevel[] = ["ALTA", "MEDIA", "BAIXA"];
const weight: Readonly<Record<RiskLevel, number>> = { ALTA: 3, MEDIA: 2, BAIXA: 1 };

export function DecisionsView() {
  const { data, canManage, initiative, objective } = useRoadmap();
  const dialogs = useDialogs();
  const openRisks = data.risks.filter((risk) => risk.status === "ABERTO" || risk.status === "ACONTECEU");
  return <>
    <Panel action={canManage ? <button className={styles.button} data-variant="primary" onClick={() => dialogs({ kind: "create", entityType: "DECISION" })} type="button">Nova decisão</button> : null}
      description="O que precisa ser decidido, por quem e até quando. Decidir pode mudar status e horizonte das iniciativas ligadas." id="rm-decisions" title="Decisões">
      <div className={styles.kanban}>{decisionStatuses.map((status) => {
        const list = data.decisions.filter((item) => item.status === status).sort((left, right) => Number(right.overdue) - Number(left.overdue) || (left.dueDate ?? "9").localeCompare(right.dueDate ?? "9"));
        return <section className={styles.kanbanCol} key={status}>
          <header><span>{decisionStatusLabels[status as DecisionStatus]}</span><span className={styles.muted}>{list.length}</span></header>
          {list.map((decision) => <article className={styles.miniCard} data-overdue={decision.overdue} key={decision.id}>
            <div className={styles.listRow}><ItemLink code={decision.code} />{decision.overdue ? <Badge tone="danger">Atrasada</Badge> : decision.dueDate ? <span className={`${styles.small} ${styles.muted}`}>até {dateLabel(decision.dueDate)}</span> : null}</div>
            <p>{decision.title}</p>
            <div className={styles.cardMeta}>{decision.ownerLabel ? <span>{decision.ownerLabel}</span> : null}{decision.initiativeIds.length ? <span>trava {decision.initiativeIds.map((id) => initiative(id)?.code).filter(Boolean).join(", ")}</span> : null}{decision.objectiveIds.length ? <span>{decision.objectiveIds.map((id) => objective(id)?.code).filter(Boolean).join(", ")}</span> : null}</div>
            {decision.outcome ? <p className={`${styles.small} ${styles.muted}`}>→ {decision.outcome}</p> : null}
            {canManage && status === "ABERTA" ? <button className={styles.button} data-size="sm" onClick={() => dialogs({ kind: "decide", decision })} type="button">Decidir</button> : null}
          </article>)}
        </section>;
      })}</div>
    </Panel>

    <div className={styles.grid2}>
      <Panel description="Riscos abertos por gravidade e probabilidade. Clique para abrir." id="rm-matrix" title="Matriz de riscos">
        <div className={styles.matrix}>
          <div className={styles.matrixAxis} />
          {levels.slice().reverse().map((level) => <div className={styles.matrixAxis} key={level}>Prob. {riskLevelLabels[level].toLowerCase()}</div>)}
          {levels.map((severity) => <MatrixRow key={severity} risks={openRisks} severity={severity} />)}
        </div>
        <p className={`${styles.small} ${styles.muted}`}>Sem probabilidade informada conta como média.</p>
      </Panel>
      <Panel action={canManage ? <button className={styles.button} data-size="sm" onClick={() => dialogs({ kind: "create", entityType: "RISK" })} type="button">Novo risco</button> : null} id="rm-risks" title={`Riscos (${data.risks.length})`}>
        <ul className={styles.list}>{[...data.risks].sort((left, right) => weight[right.severity as RiskLevel] - weight[left.severity as RiskLevel]).map((risk) => <li key={risk.id}>
          <div className={styles.listRow}><span className={styles.listTitle}><ItemLink code={risk.code} />{risk.title}</span>
            <span className={styles.actions}><Badge tone={risk.severity === "ALTA" ? "danger" : risk.severity === "MEDIA" ? "warning" : "neutral"}>{riskLevelLabels[risk.severity as RiskLevel]}</Badge><Badge>{riskStatusLabels[risk.status as RiskStatus]}</Badge></span></div>
          {risk.mitigation ? <span className={styles.small}>🛡 {risk.mitigation}</span> : null}
          {risk.objectiveIds.length ? <span className={`${styles.small} ${styles.muted}`}>{risk.objectiveIds.map((id) => objective(id)?.code).filter(Boolean).join(", ")}</span> : null}
        </li>)}</ul>
      </Panel>
    </div>
  </>;
}

function MatrixRow({ severity, risks }: Readonly<{ severity: RiskLevel; risks: ReturnType<typeof useRoadmap>["data"]["risks"] }>) {
  return <>
    <div className={styles.matrixAxis}>Gravidade {riskLevelLabels[severity].toLowerCase()}</div>
    {levels.slice().reverse().map((likelihood) => {
      const cell = risks.filter((risk) => risk.severity === severity && ((risk.likelihood as RiskLevel | null) ?? "MEDIA") === likelihood);
      const sum = weight[severity] + weight[likelihood];
      const heat = sum >= 6 ? 3 : sum >= 5 ? 2 : sum >= 4 ? 1 : 0;
      return <div className={styles.matrixCell} data-heat={String(heat)} key={likelihood}>{cell.map((risk) => <ItemLink code={risk.code} key={risk.id} />)}</div>;
    })}
  </>;
}
