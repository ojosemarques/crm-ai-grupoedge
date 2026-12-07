"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";

import { DialogsProvider, useDialogs } from "./roadmap-dialogs";
import { RoadmapDrawer } from "./roadmap-drawer";
import { Badge, dateLabel, Notice, roadmapBase, RoadmapProvider, useRoadmap, type RoadmapData } from "./roadmap-ui";
import styles from "./roadmap.module.css";
import { DecisionsView } from "./view-decisions";
import { GoalsView } from "./view-goals";
import { InitiativesView } from "./view-initiatives";
import { MapView } from "./view-map";
import { TimelineView } from "./view-timeline";

export type RoadmapView = "mapa" | "iniciativas" | "linha-do-tempo" | "metas" | "decisoes";

const tabs: readonly Readonly<{ view: RoadmapView; label: string; href: string }>[] = [
  { view: "mapa", label: "Mapa", href: roadmapBase },
  { view: "iniciativas", label: "Iniciativas", href: `${roadmapBase}/iniciativas` },
  { view: "linha-do-tempo", label: "Linha do tempo", href: `${roadmapBase}/linha-do-tempo` },
  { view: "metas", label: "Metas e marcos", href: `${roadmapBase}/metas` },
  { view: "decisoes", label: "Decisões e riscos", href: `${roadmapBase}/decisoes` },
];

export function RoadmapWorkspace({ data, view, initialItem, initialSubview }: Readonly<{ data: RoadmapData; view: RoadmapView; initialItem: string | null; initialSubview: string | null }>) {
  return <RoadmapProvider data={data} initialItem={initialItem}>
    <div className={styles.root}>
      <DialogsProvider>
        <Header view={view} />
        <Notice />
        {view === "mapa" ? <MapView /> : null}
        {view === "iniciativas" ? <InitiativesView initialSubview={initialSubview} /> : null}
        {view === "linha-do-tempo" ? <TimelineView /> : null}
        {view === "metas" ? <GoalsView /> : null}
        {view === "decisoes" ? <DecisionsView /> : null}
        <RoadmapDrawer />
      </DialogsProvider>
    </div>
  </RoadmapProvider>;
}

function Header({ view }: Readonly<{ view: RoadmapView }>) {
  const { data, canManage, canApprove } = useRoadmap();
  const dialogs = useDialogs();
  const router = useRouter();
  const roadmap = data.roadmap;
  const query = (href: string) => {
    const current = data.versions.find((item) => item.id === roadmap.id);
    const latest = data.versions.find((item) => item.key === roadmap.key);
    return current && latest && current.id !== latest.id ? `${href}?key=${roadmap.key}&version=${roadmap.version}` : href;
  };
  const exportUrl = `/api/roadmap/export?roadmapId=${roadmap.id}`;
  const otherVersions = data.versions.filter((item) => item.key === roadmap.key);
  return <section className={styles.header}>
    <div className={styles.headerTop}>
      <div className={styles.headerTitle}>
        <h2>{roadmap.title}</h2>
        <div className={styles.headerMeta}>
          <Badge tone={roadmap.status === "APPROVED" ? "success" : roadmap.status === "DRAFT" ? "warning" : "neutral"}>{roadmap.statusLabel} · v{roadmap.version}</Badge>
          <span className={styles.muted}>{dateLabel(roadmap.periodStart)} a {dateLabel(roadmap.periodEnd)}{roadmap.focusLabel ? ` · foco ${roadmap.focusLabel}` : ""}</span>
          {roadmap.approvedAt ? <span className={styles.muted}>Aprovado em {dateLabel(roadmap.approvedDate)}{roadmap.approvedBy ? ` por ${roadmap.approvedBy}` : ""}</span> : null}
          {roadmap.approvedAt && roadmap.changesSinceApproval > 0 ? <button className={styles.itemLink} onClick={() => dialogs({ kind: "compare" })} type="button">{roadmap.changesSinceApproval} {roadmap.changesSinceApproval === 1 ? "mudança" : "mudanças"} desde a aprovação</button> : null}
          {roadmap.growthPlan ? <span className={styles.muted}>Realizado lido do {roadmap.growthPlan.name}</span> : <Badge tone="warning">Sem MAPA publicado</Badge>}
          {otherVersions.length > 1 ? <label className={styles.muted}>Versão{" "}
            <select aria-label="Versão do roadmap" className={styles.inlineInput} onChange={(event) => router.push(`${roadmapBase}?key=${roadmap.key}&version=${event.target.value}`)} value={roadmap.version}>
              {otherVersions.map((item) => <option key={item.id} value={item.version}>v{item.version} · {item.status === "APPROVED" ? "aprovada" : item.status === "DRAFT" ? "rascunho" : "retirada"}</option>)}
            </select></label> : null}
        </div>
        {roadmap.vision ? <p className={styles.vision}>{roadmap.vision}</p> : null}
      </div>
      <div className={styles.actions}>
        {canApprove && (roadmap.status === "DRAFT" || roadmap.changesSinceApproval > 0) ? <button className={styles.button} data-variant="primary" onClick={() => dialogs({ kind: "approve" })} type="button">Aprovar</button> : null}
        {canManage ? <button className={styles.button} onClick={() => dialogs({ kind: "snapshot" })} type="button">Congelar snapshot</button> : null}
        {data.snapshots.length ? <button className={styles.button} onClick={() => dialogs({ kind: "compare" })} type="button">Comparar</button> : null}
        <button className={styles.button} onClick={() => window.print()} type="button">Exportar PDF</button>
        <a className={styles.button} download href={exportUrl}>Exportar JSON</a>
        {canApprove ? <button className={styles.button} onClick={() => dialogs({ kind: "import" })} type="button">Importar JSON</button> : null}
      </div>
    </div>
    <nav aria-label="Visões do roadmap" className={styles.subnav}>
      {tabs.map((tab) => <Link aria-current={tab.view === view ? "page" : undefined} href={query(tab.href)} key={tab.view}>{tab.label}</Link>)}
    </nav>
  </section>;
}
