/** The to-dos in the pages and the todo list that mirrors them: which boxes a save ticked or unticked, and ticking
 * one in its page when the user finished or reopened it on the todo list. */
import { recordDomainEvent, type World } from "@zirma/module-kit";
import { findTask, parsePage, taskBox, taskRef } from "./markdown/index.ts";
import { inZirma, type Library } from "./library.ts";
import { pageWrites } from "./writes.ts";
import { indexOne } from "./page-index.ts";
import { recordEdit } from "./history.ts";

/** The to-dos whose box changed between two versions of a page, by their todo ref: what the todo list mirrors. */
export function taskChanges(libraryId: string, page: string, before: string, after: string): Array<{ ref: string; checked: boolean }> {
  const boxes = (text: string) => {
    const blocks = parsePage(text).blocks.map((source) => source.block);
    const out = new Map<string, boolean>();
    blocks.forEach((block, i) => { const ref = taskRef(libraryId, page, blocks, i); if (ref && block.kind === "item") out.set(ref, !!block.checked); });
    return out;
  };
  const was = boxes(before), now = boxes(after);
  return [...now].filter(([ref, checked]) => was.has(ref) && was.get(ref) !== checked).map(([ref, checked]) => ({ ref, checked }));
}

/** Ticks or unticks one to-do in its page because the user finished or reopened it on the todo list: only the box in
 * that line changes, the page's history says so, and nothing is written when the box is already so, when the to-do
 * is not found by its words, or when the page is not in this library. */
export function setTaskChecked(world: World, library: Library, libraryId: string, ref: string, checked: boolean): boolean {
  const found = /^note:([^:]+):(.+)#([0-9a-f]+):(\d+)$/.exec(ref);
  if (!found || found[1] !== libraryId || inZirma(found[2])) return false;
  const [, , page, key, nth] = found;
  const read = library.read(page);
  if (!read) return false;
  const parsed = parsePage(read.text);
  const index = findTask(parsed.blocks.map((source) => source.block), key, Number(nth));
  if (index === -1) return false;
  const source = parsed.blocks[index];
  if (source.block.kind !== "item" || !!source.block.checked === checked) return false;
  const box = /\[[ xX]\]/.exec(source.marker ?? "");
  if (!box) return false;
  const at = source.start + box.index;
  const body = parsed.body.slice(0, at) + taskBox(checked) + parsed.body.slice(at + 3);
  const text = (parsed.bom ? "\uFEFF" : "") + body;
  // Written with its record, or not at all (writes.ts): another app's write in the same moment stays.
  return world.tx(() => {
    if ("left" in pageWrites(world, library).save(page, read.fp, text)) return false;
    indexOne(world, library, page);
    recordEdit(world, page, read.text, text, "user", checked ? "todo.done" : "todo.reopened");
    recordDomainEvent(world, { kind: "note.saved", subject: `note:${page}`, actor: "user", payload: { page } });
    return true;
  });
}
