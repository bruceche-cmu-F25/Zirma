import type { NotesSnapshot, NotesSnapshotPatch } from "@zirma/module-notes/types";
import type { StateResponse } from "@zirma/protocol";
import { shared } from "./share.ts";

function patchNotes(before: NotesSnapshot, changes: NotesSnapshotPatch): NotesSnapshot {
  if (!changes.remove.length && !changes.upsert.length) return { ...changes.snapshot, pages: before.pages };
  const replaced = new Set(changes.remove);
  for (const { page } of changes.upsert) replaced.add(page.id);
  const pages = before.pages.filter((page) => !replaced.has(page.id));
  for (const { at, page } of changes.upsert) pages.splice(at, 0, page);
  return { ...changes.snapshot, pages };
}

/** The state just read, made of the last one's objects wherever they say the same (share.ts), and with the module
 * snapshots the home node left out because this device already holds them. When nothing but the place in the event
 * log moved, it is the last state itself, so nothing is drawn again. */
export function mergeState(before: StateResponse | null, next: StateResponse): StateResponse {
  const { modulePatches, ...received } = next;
  if (!before) return received;
  const modules = { ...received.modules };
  for (const id of Object.keys(next.revisions ?? {})) if (!(id in modules) && id in before.modules) modules[id] = before.modules[id];
  const note = modulePatches?.note;
  if (note && !Object.hasOwn(received.modules, "note") && before.modules.note && before.revisions?.note === note.from) {
    modules.note = patchNotes(before.modules.note as NotesSnapshot, note.changes as NotesSnapshotPatch);
  }
  // `cursor` is only where to start following events from, once, when the app opens.
  return shared(before, { ...received, modules, cursor: before.cursor });
}

/** The revisions of the snapshots a state holds, to ask for the next one with. */
export function heldRevisions(state: StateResponse | null): Record<string, string> | undefined {
  if (!state?.revisions) return undefined;
  return Object.fromEntries(Object.entries(state.revisions).filter(([id]) => id in state.modules));
}
