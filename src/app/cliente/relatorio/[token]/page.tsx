import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getRelationshipService } from "@/modules/relationship/application/relationship-service";

import styles from "../../public.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { follow: false, index: false }, title: "Relatório da semana" };

/** Relatório semanal aberto pelo cliente (link com token, sem login). */
export default async function PublicReportPage({ params }: Readonly<{ params: Promise<{ token: string }> }>) {
  const { token } = await params;
  const report = await getRelationshipService().publicReport(token);
  if (!report) notFound();
  const html = report.body.split("\n").map((line, index) => {
    const parts = line.split(/(\*[^*]+\*)/g).map((part, partIndex) => part.startsWith("*") && part.endsWith("*") && part.length > 2 ? <strong key={partIndex}>{part.slice(1, -1)}</strong> : part);
    return <span key={index}>{parts}{"\n"}</span>;
  });
  return <main className={styles.page}>
    <article className={styles.card}>
      <p className={styles.brand}>Politizai · relatório semanal</p>
      <div className={styles.report}>{html}</div>
    </article>
    <p className={styles.footer}>Relatório gerado pela equipe Politizai.</p>
  </main>;
}
