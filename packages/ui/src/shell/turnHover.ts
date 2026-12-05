/** The reply pointed at in Zirma's panel (notes-agent.md §3.2): the page lights the blocks that reply wrote. One
 * value for the whole window, so the panel and the page need not know each other. */
import { useSyncExternalStore } from "react";

let pointed: string | null = null;
const listeners = new Set<() => void>();

/** The panel: the pointer is over this run's turn (null: over none). */
export function pointTurn(runId: string | null): void {
  if (pointed === runId) return;
  pointed = runId;
  for (const listener of listeners) listener();
}

/** The page: the run pointed at now. */
export function useTurnPointed(): string | null {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => pointed, () => null);
}
