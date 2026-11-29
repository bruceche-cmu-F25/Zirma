/** How the lines about facts under a reply stand now (docs/design/memory.md 4.3). A receipt was recorded when the
 * reply was written; since then the user may have taken the fact back, put it back, or answered "note this?", on
 * the line or on the notes' page. The lines on screen say which changes and suggestions they show; one query reads
 * them all, again whenever something about the notes was recorded (App.tsx). */
import { useEffect, useSyncExternalStore } from "react";
import type { MemoryStates } from "@zirma/module-notes/types";
import type { Client } from "../../api.ts";
import { useClient } from "../../client.tsx";

/** What of the home node's client the lines are read with. */
type Reader = Pick<Client, "query">;

type EntryState = MemoryStates["entries"][string];
type AskState = MemoryStates["suggestions"][string];

/** `null`: read, and there is no such change or suggestion any more. */
const known = { entries: new Map<string, EntryState | null>(), suggestions: new Map<string, AskState | null>() };
const shown = { entries: new Map<string, number>(), suggestions: new Map<string, number>() };
const listeners = new Set<() => void>();
let version = 0;
let timer: number | undefined;
let reading = false;
let again = false;

async function read(api: Reader): Promise<void> {
  if (reading) { again = true; return; }
  const entries = [...shown.entries.keys()].slice(-200), suggestions = [...shown.suggestions.keys()].slice(-200);
  if (!entries.length && !suggestions.length) return;
  reading = true;
  try {
    const now = await api.query<MemoryStates>("note.memory", { entries, suggestions });
    for (const id of entries) known.entries.set(id, now.entries[id] ?? null);
    for (const id of suggestions) known.suggestions.set(id, now.suggestions[id] ?? null);
    version++;
    for (const listener of listeners) listener();
  } catch {
    // Not reachable just now: the lines stay as they were, and the next event or action reads again.
  } finally {
    reading = false;
    if (again) { again = false; void read(api); }
  }
}

/** Read the lines on screen again, soon: something about the notes changed. */
export function refreshMemory(api: Reader): void {
  if (timer !== undefined) return;
  timer = window.setTimeout(() => { timer = undefined; void read(api); }, 80);
}

function useShown<T>(kind: "entries" | "suggestions", id: string | null): T | null | undefined {
  const api = useClient();
  useEffect(() => {
    if (!id) return;
    const counts = shown[kind];
    counts.set(id, (counts.get(id) ?? 0) + 1);
    if (!known[kind].has(id)) refreshMemory(api);
    return () => {
      const left = (counts.get(id) ?? 1) - 1;
      if (left > 0) counts.set(id, left); else counts.delete(id);
    };
  }, [kind, id]);
  useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => version);
  return id ? known[kind].get(id) as T | null | undefined : null;
}

/** A change to the page about the user: in place or taken back. Undefined until read; null when it is gone. */
export const useEntryState = (entry: string | null) => useShown<EntryState>("entries", entry);
/** A fact that was asked first: waiting, taken, or declined. */
export const useAskState = (suggestion: string | null) => useShown<AskState>("suggestions", suggestion);
