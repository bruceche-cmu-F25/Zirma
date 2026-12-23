/** Local-only desk data. A full or disabled localStorage must not turn a tab switch into a data loss. */
import { stored, store } from "../../stored.ts";

const pending = new Map<string, string | null>();
const listeners = new Set<() => void>();
export const unsaved = () => pending.size > 0;
/** What is kept under `key` is on this device's disk as it was last written, not only in this window. */
export const isWritten = (key: string) => !pending.has(key);
export function onUnsaved(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function readValue(key: string): unknown {
  const text = pending.has(key) ? pending.get(key) : stored(key);
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}
// A directory must never claim the import succeeded while part of a layout
// lives only in memory. Retry its pending entries first, including positions.
export function writeValue(key: string, value: unknown, dependsOn: string[] = []): void {
  const text = value === null ? null : JSON.stringify(value);
  const before = unsaved();
  let blocked = false;
  if (dependsOn.length) for (const [item, data] of pending) {
    if (!dependsOn.some(prefix => item.startsWith(prefix))) continue;
    store(item, data);
    if (stored(item) === data) pending.delete(item);
    else blocked = true;
  }
  if (!blocked) store(key, text);
  if (blocked || stored(key) !== text) pending.set(key, text);
  else pending.delete(key);
  if (before !== unsaved()) for (const listener of listeners) listener();
}
