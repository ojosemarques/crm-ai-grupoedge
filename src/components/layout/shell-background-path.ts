"use client";

import { useEffect, useSyncExternalStore } from "react";

// An intercepted route modal changes the URL to the modal's route while the page behind it
// stays on screen; the shell highlights this path instead so navigation still shows that page.
let backgroundPath: string | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setBackgroundPath(value: string | null) {
  backgroundPath = value;
  for (const listener of listeners) listener();
}

export function useShellBackgroundPath() {
  return useSyncExternalStore(subscribe, () => backgroundPath, () => null);
}

export function useKeepShellOn(path: string | undefined) {
  useEffect(() => {
    if (!path) return;
    setBackgroundPath(path);
    return () => setBackgroundPath(null);
  }, [path]);
}
