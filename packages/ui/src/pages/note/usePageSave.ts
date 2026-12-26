/** Saving the page being written (docs/research/notes-editor.md 3.1, 3.4): a moment after typing stops, the blocks
 * not changed are copied from the file and the changed ones written, and only when the result reads back as what is
 * shown. One save is on its way at a time, each from the version the last one left. A file changed elsewhere is
 * never written over: its changes are brought in beside the user's when they touch other blocks (merge.ts), else the
 * user chooses (SaveBanner). A page renamed or moved elsewhere while it is written is saved where it is now
 * (pageMoves.ts). Words not saved when the page closes are held in this window (heldEdits.ts). */
import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import type { Node as PmNode } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";
import { assignSources, blanksBefore, compose, parsePage, type ParsedPage } from "@zirma/module-notes/markdown";
import { movedPath } from "@zirma/module-notes/moves";
import type { PageDetail } from "@zirma/module-notes/types";
import type { ApiError } from "../../api.ts";
import { blocksToDoc, docToBlocks } from "./schema.ts";
import { changedPage, notesReason, type SaveAnswer, saveRefused, useNotesAddresses } from "./addresses.ts";
import { changedRuns, mergeBlocks } from "./merge.ts";
import { heldEdits, type HeldEdit, type Save } from "./heldEdits.ts";
import { movedPage, pageMoves } from "./pageMoves.ts";

export type SaveState =
  | { kind: "saved" }
  | { kind: "saving" }
  /** The words would not read back as shown: not saved; they are still here, and can go to a new page. */
  | { kind: "unsaved" }
  /** The file changed elsewhere since: what is there now (null: the page is gone). */
  | { kind: "changed"; current: { text: string; fp: string } | null }
  /** The notes moved to another folder while this page was open. */
  | { kind: "library" }
  /** The save failed (the home node not reached or broken, this browser locked, the file not writable): not written;
   * the words are still here, and the next change (or Retry) tries again. */
  | { kind: "failed"; error: unknown };

/** The version of the file the page stands on, and how its saving goes: one on its way (`busy`), another wanted
 * after it (`again`), or none tried until the user chooses (`stuck`). */
export interface Standing { parsed: ParsedPage; text: string; fp: string | null; busy: boolean; again: boolean; stuck: boolean }

export const standingOn = (text: string, fp: string | null): Standing => ({ parsed: parsePage(text), text, fp, busy: false, again: false, stuck: false });

/** A change brought into the editor from the file (its changes made elsewhere, merge.ts): not the user's typing, so
 * not in their ⌘Z and not a reason to save. */
export const ELSEWHERE = "zirma-elsewhere";

/** A block of the page as text, to compare it with another. */
const blockKey = (node: PmNode) => JSON.stringify(node.toJSON());
const blocksOf = (doc: PmNode) => { const out: PmNode[] = []; doc.forEach((node) => out.push(node)); return out; };
const docOf = (parsed: ParsedPage) => blocksToDoc(parsed.blocks.map((source) => source.block), blanksBefore(parsed));

/** The file changed elsewhere since this page read it: its changes are put into the editor where they touch none of
 * the user's (merge.ts), as one step outside ⌘Z, the cursor staying in its words, and the page then stands on that
 * version of the file. False, with nothing changed, when they touch the same blocks: the user chooses (SaveBanner). */
function bringIn(editor: EditorView, current: Standing, theirs: { text: string; fp: string }): boolean {
  const theirsParsed = parsePage(theirs.text);
  const base = blocksOf(docOf(current.parsed)), mine = blocksOf(editor.state.doc), elsewhere = blocksOf(docOf(theirsParsed));
  const taken = mergeBlocks(base.map(blockKey), mine.map(blockKey), elsewhere.map(blockKey));
  if (!taken?.length) return false;
  const merged = taken.map((one) => (one.side === "mine" ? mine : elsewhere)[one.at]);
  const runs = changedRuns(mine.map(blockKey), merged.map(blockKey));
  if (!runs) return false;
  // Where each of the editor's blocks starts; the runs come last first, so each place still holds when its turn comes.
  const starts = [0];
  for (const node of mine) starts.push(starts[starts.length - 1] + node.nodeSize);
  const tr = editor.state.tr;
  for (const run of runs) tr.replaceWith(starts[run.from], starts[run.to], merged.slice(run.withFrom, run.withTo));
  editor.dispatch(tr.setMeta("addToHistory", false).setMeta(ELSEWHERE, true));
  current.text = theirs.text;
  current.fp = theirs.fp;
  current.parsed = theirsParsed;
  return true;
}

export interface PageSave {
  /** The version the page stands on now: it moves with every save. */
  readonly page: RefObject<Standing>;
  /** Saves now (before leaving the page, changing its icon). False if the latest edit is still unsaved. */
  flush(): Promise<boolean>;
  /** The words changed: saved a moment after the typing stops. */
  changed(): void;
  /** Whether there are words not saved yet. */
  dirty(): boolean;
  /** The page stands on this version of the file now, saved (EditorHandle.load). */
  standOn(text: string, fp: string | null): void;
  /** What changed elsewhere, put into the editor (EditorHandle.follow). False when it could not be put in place. */
  follow(theirs: { text: string; fp: string }): boolean;
  /** The user kept these words as a separate page: only later edits are held when it closes. */
  copied(doc: PmNode | null): void;
  /** The page closes and `editor` with it: words not saved yet are held in this window, and saved from there if this
   * last save does not get through (heldEdits.ts). */
  close(editor: EditorView): void;
}

export function usePageSave({ detail, readOnly, view, onState, onMerged }: {
  detail: PageDetail;
  readOnly: boolean;
  view: RefObject<EditorView | null>;
  onState(state: SaveState): void;
  /** The page's file changed elsewhere while it was written in, and those changes were brought in beside the user's
   * (they touched other blocks); the page is saved again with both. */
  onMerged?(): void;
}): PageSave {
  const notes = useNotesAddresses();
  const page = useRef<Standing>(standingOn(detail.text, detail.fp));
  const timer = useRef<number | undefined>(undefined);
  const settled = useRef<Array<(saved: boolean) => void>>([]);
  const kept = useRef<PmNode | null>(null);
  const report = useRef(onState);
  report.current = onState;
  const merged = useRef(onMerged);
  merged.current = onMerged;
  /** The page's id now. It follows a move from the moment this window hears of it, before the page drawn does. */
  const where = useRef(detail.id);

  const dirty = () => {
    const editor = view.current;
    if (!editor || readOnly) return false;
    const current = page.current;
    const composed = compose(current.parsed, assignSources(current.parsed, docToBlocks(editor.state.doc)));
    return !composed.ok || composed.text !== current.text;
  };

  const flush = async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    const current = page.current;
    const editor = view.current;
    if (readOnly) return true;
    if (!editor || current.stuck) return false;
    if (current.busy) { current.again = true; return new Promise((resolve) => settled.current.push(resolve)); }
    const sent = editor.state.doc;
    const blocks = docToBlocks(sent);
    const composed = compose(current.parsed, assignSources(current.parsed, blocks));
    if (!composed.ok) { report.current({ kind: "unsaved" }); return false; }
    if (composed.text === current.text) { report.current({ kind: "saved" }); return true; }
    current.busy = true;
    report.current({ kind: "saving" });
    const sentTo = where.current;
    // Saved; refused by the notes, which only the user can settle; or failed, which a later save may get past
    // (`saveRefused`).
    let answer: SaveAnswer | { refused: ApiError } | { failed: unknown };
    try {
      answer = await notes.save({ library: detail.library, id: sentTo, base: current.fp, text: composed.text });
    } catch (error) {
      answer = saveRefused(error) ? { refused: error } : { failed: error };
    }
    current.busy = false;
    if (view.current !== editor || page.current !== current) {
      // An unmounted editor must not report a late failure or merge into the next page. What it wrote is still noted:
      // words of it held after it closed stand on that version (heldEdits.ts).
      if ("ok" in answer && answer.ok) { current.fp = answer.fp; current.text = composed.text; current.parsed = parsePage(composed.text); }
      const saved = "ok" in answer && answer.ok && editor.state.doc === sent;
      for (const resolve of settled.current.splice(0)) resolve(saved);
      return saved;
    }
    if ("failed" in answer) report.current({ kind: "failed", error: answer.failed });
    else if ("ok" in answer) {
      current.fp = answer.fp;
      current.text = composed.text;
      current.parsed = parsePage(composed.text);
      // Typing during a slow save may still be inside the debounce interval when navigation resumes.
      if (editor.state.doc !== sent) current.again = true;
      else report.current({ kind: "saved" });
    } else if (where.current !== sentTo) {
      // The page moved while this was on its way: saved again at once, where it is now.
      current.again = true;
    } else {
      const now = changedPage(answer.refused);
      if (now && bringIn(editor, current, now)) {
        // What changed elsewhere is in the editor now, beside the user's words, and the page stands on that version:
        // saved again at once, on top of it.
        current.again = true;
        merged.current?.();
      } else {
        // Not written: nothing more is tried until the user chooses.
        current.stuck = true;
        report.current(now !== undefined ? { kind: "changed", current: now } : { kind: notesReason(answer.refused) === "library" ? "library" : "unsaved" });
      }
    }
    let saved = "ok" in answer && answer.ok;
    if (current.again && !current.stuck) { current.again = false; saved = await flush(); }
    for (const resolve of settled.current.splice(0)) resolve(saved);
    return saved;
  };

  /** The page is somewhere else now: a save refused where it was is made again there. */
  const goTo = useEffectEvent((id: string) => {
    if (id === where.current) return;
    where.current = id;
    if (!page.current.stuck) return;
    page.current.stuck = false;
    void flush();
  });
  useEffect(() => goTo(detail.id), [detail.id]);
  useEffect(() => pageMoves.onMove((move) => goTo(movedPath(where.current, move) ?? where.current)), []);

  return {
    page,
    flush,
    dirty,
    changed() {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), 700);
    },
    standOn(text, fp) {
      page.current = standingOn(text, fp);
      report.current({ kind: "saved" });
    },
    follow: (theirs) => !!view.current && bringIn(view.current, page.current, theirs),
    copied(doc) { kept.current = doc; },
    close(editor) {
      const current = page.current;
      if (kept.current === editor.state.doc || !(current.busy || dirty())) return;
      // Held in this window, and saved from there if this last save does not get through (heldEdits.ts).
      const edit: HeldEdit = { page: { ...movedPage(detail, where.current), text: current.text, fp: current.fp }, doc: editor.state.doc };
      // A refused save is handed over as such (`Save`): the held edit then waits for the user.
      const save: Save = (body) => notes.save(body).catch((error: unknown) => {
        if (!saveRefused(error)) throw error;
        return { refused: error };
      });
      heldEdits.hold(edit);
      void flush().then((saved) => {
        if (saved) { heldEdits.settle(edit, { saved: true }); return; }
        const composed = compose(current.parsed, assignSources(current.parsed, docToBlocks(edit.doc)));
        heldEdits.settle(edit, { saved: false, text: current.text, fp: current.fp, write: composed.ok ? composed.text : null, stuck: current.stuck, save });
      });
    },
  };
}
