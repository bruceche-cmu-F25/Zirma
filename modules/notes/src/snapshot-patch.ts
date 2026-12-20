/** The notes directory as a change from the revision a device already holds (notes.md 4.3). The home node works
 * the change out with `diffNotes`; the device applies it with `applyNotesPatch`. Both live here so one test can check
 * that applying a change to the old directory gives exactly the new one. No Node imports: devices load this file. */
import type { NotePage, NotesSnapshot, NotesSnapshotPatch } from "./types.ts";

/** Past this many changed or removed pages, the whole directory is cheaper to send and to apply. */
const MAX_CHANGES = 128;

/** Most updates change one page's first line or time. A library switch or a large change sends a new directory. */
export function diffNotes(before: NotesSnapshot, after: NotesSnapshot): NotesSnapshotPatch | null {
  if (before.library.id !== after.library.id) return null;
  const { pages, ...snapshot } = after;
  const previous = new Map(before.pages.map((page) => [page.id, page]));
  const upsert: NotesSnapshotPatch["upsert"] = [];
  for (const [at, page] of pages.entries()) {
    const old = previous.get(page.id);
    previous.delete(page.id);
    if (!old || !samePage(old, page)) upsert.push({ at, page });
    if (upsert.length > MAX_CHANGES) return null;
  }
  if (upsert.length + previous.size > MAX_CHANGES) return null;
  return { snapshot, upsert, remove: [...previous.keys()] };
}

/** Pages not named in the change keep their order; changed ones go in at their place in the new list. */
export function applyNotesPatch(before: NotesSnapshot, changes: NotesSnapshotPatch): NotesSnapshot {
  if (!changes.remove.length && !changes.upsert.length) return { ...changes.snapshot, pages: before.pages };
  const replaced = new Set(changes.remove);
  for (const { page } of changes.upsert) replaced.add(page.id);
  const pages = before.pages.filter((page) => !replaced.has(page.id));
  for (const { at, page } of changes.upsert) pages.splice(at, 0, page);
  return { ...changes.snapshot, pages };
}

/** Every field, not a list of them: a field added to `NotePage` later is compared without anyone remembering to. A
 * list of plain values (a page's `materials`) is the same when its items are; any other field that is not a plain
 * value (an object) never counts as the same, so the page is sent again. */
function samePage(a: NotePage, b: NotePage): boolean {
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((key) => Object.hasOwn(y, key) && sameValue(x[key], y[key]));
}

function sameValue(x: unknown, y: unknown): boolean {
  if (x === y) return true;
  return Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((item, i) => item === y[i] && (item === null || typeof item !== "object"));
}
