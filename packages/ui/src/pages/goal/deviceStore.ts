/** What goal mode stores on this device only. A full or disabled localStorage must not turn a tab switch into a data loss. */
import { stored, store } from "../../stored.ts";

const pending = new Map<string, string | null>();
const listeners = new Set<() => void>();
export const unsaved = () => pending.size > 0;
export function onUnsaved(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function readValue(key: string): unknown {
  const text = pending.has(key) ? pending.get(key) : stored(key);
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}
export function writeValue(key: string, value: unknown): void {
  const text = value === null ? null : JSON.stringify(value);
  const before = unsaved();
  store(key, text);
  if (stored(key) !== text) pending.set(key, text);
  else pending.delete(key);
  if (before !== unsaved()) for (const listener of listeners) listener();
}
