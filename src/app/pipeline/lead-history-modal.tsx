"use client";

import { useRouter } from "next/navigation";
import { useCallback, type ReactNode } from "react";

import { useKeepShellOn } from "@/components/layout/shell-background-path";
import { AccessibleDialog } from "@/components/ui/accessible-dialog";
import styles from "@/app/pipeline/lead-history-modal.module.css";

export function LeadHistoryModal({
  children,
  closeLabel = "Fechar ficha e voltar ao pipeline",
  refreshOnClose = false,
  backgroundPath,
  compact = false,
}: Readonly<{
  children: ReactNode;
  closeLabel?: string;
  refreshOnClose?: boolean;
  /** Page left visible behind the modal; keeps it highlighted in the navigation. */
  backgroundPath?: string;
  /** Leaves the page behind visible around the modal. */
  compact?: boolean;
}>) {
  const router = useRouter();
  useKeepShellOn(backgroundPath);
  const close = useCallback(() => {
    router.back();
    if (refreshOnClose) window.setTimeout(() => router.refresh(), 0);
  }, [refreshOnClose, router]);

  return (
    <AccessibleDialog
      backdropClassName={styles.backdrop ?? ""}
      className={`${styles.dialog ?? ""} ${compact ? styles.compact ?? "" : ""}`}
      labelledBy="pipeline-lead-history-title"
      onDismiss={close}
    >
      <header className={styles.toolbar}>
        <h2 className="sr-only" id="pipeline-lead-history-title">Ficha completa do lead</h2>
        <p>Ficha completa do lead</p>
        <button aria-label={closeLabel} onClick={close} type="button">×</button>
      </header>
      <div className={styles.content}>{children}</div>
    </AccessibleDialog>
  );
}
