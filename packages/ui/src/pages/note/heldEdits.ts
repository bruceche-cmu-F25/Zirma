/** Words written on a page and not saved when its editor closed: back or forward, another module, the window shut
 * (#373). They stay in this window only, never in browser storage, and from here:
 * - they are saved without the page, once the home node takes them: tried again after growing pauses, and at once when
 *   the network comes back;
 * - they follow their page when it, or a page it is under, is renamed or moved, in any window (pageMoves.ts), and are
 *   saved where it is now;
 * - the window asks before it goes (a reload, a quit) while any are left (the Mac app turns that into its own question,
 *   packages/desktop/src/stay.ts);
 * - what became of them is told (`onNews`): not saved yet, not to be saved without the user, saved after all. The
 *   bottom line says it, with the page to open (useHeldEdits).
 * Opening the page again takes them back into its editor, which saves them itself. A page deleted meanwhile still opens
 * while words of it are held (`page`), to keep them as a new page.
 */
import type { Node as PmNode } from "prosemirror-model";
import { movedPath, type Move } from "@zirma/module-notes/moves";
import type { PageDetail } from "@zirma/module-notes/types";
import type { SaveAnswer } from "./addresses.ts";
import { movedPage, pageMoves } from "./pageMoves.ts";

export interface HeldEdit {
  /** The page as its editor had it, under the id it has now. Its `text` and `fp` are the file as the editor last read
   * or saved it: what the words stand on. */
  page: PageDetail;
  /** What the editor showed. */
  readonly doc: PmNode;
}

/** What became of a held edit. `held`: not saved when its page closed; tried again from here. `stuck`: not to be saved
 * without the user (the file changed elsewhere or was deleted, the notes moved, words that would not read back): the
 * page says what to do when it is opened. `saved`: saved after all, from here. */
export interface HeldNews { kind: "held" | "stuck" | "saved"; edit: HeldEdit }

/** Saves the page from here: saved, or `refused` when the notes said no (only the page, with the user, can settle
 * that); any other failure (not reached, broken, this browser locked) rejects, and is tried again later. */
export type Save = (body: { library: string; id: string; base: string | null; text: string }) => Promise<SaveAnswer | { refused: unknown }>;

/** How the editor's last save ended. Not saved: the file it stands on now, the page as it would be written (null when
 * the words would not read back), whether it stopped for the user, and how to save. */
export type Settled = { saved: true } | { saved: false; text: string; fp: string | null; write: string | null; stuck: boolean; save: Save };

interface Entry {
  edit: HeldEdit;
  /** The id the words were last sent to: another than the page's now, the page has moved since. */
  sentTo: string;
  write: string | null;
  /** How to save them; null until the closed editor's last save is known. */
  save: Save | null;
  tries: number;
  /** What was last said of them, so nothing is said twice, nor that words are saved after all when nobody was told
   * they were not. */
  said: HeldNews["kind"] | null;
  timer?: ReturnType<typeof setTimeout>;
  landing?: Promise<{ text: string; fp: string } | null>;
}

/** The pauses before each try from here: the last is kept for every try after it. */
export const PAUSES_MS: readonly number[] = [3_000, 10_000, 30_000, 60_000];

export class HeldEdits {
  /** By the edit, not by its page: a page can come to be where a deleted one was, with words of both held. */
  private readonly held = new Map<HeldEdit, Entry>();
  private readonly listeners = new Set<(news: HeldNews) => void>();
  private readonly pauses: readonly number[];

  constructor(pauses: readonly number[] = PAUSES_MS) {
    this.pauses = pauses;
  }

  /** An editor closes with words not saved, before its last save is known: opening the page now gets them. */
  hold(edit: HeldEdit): void {
    this.held.set(edit, { edit, sentTo: edit.page.id, write: null, save: null, tries: 0, said: null });
  }

  /** The closed editor's last save is known. Saved: let go. Not saved: tried from here, or kept for the user. Nothing,
   * if the page was opened again meanwhile and took the words back. */
  settle(edit: HeldEdit, settled: Settled): void {
    const entry = this.held.get(edit);
    if (!entry) return;
    if (settled.saved) { this.held.delete(edit); return; }
    edit.page = { ...edit.page, text: settled.text, fp: settled.fp };
    entry.write = settled.write;
    entry.save = settled.save;
    if (settled.write === null) { this.tell(entry, "stuck"); return; }
    // The page moved while that save was on its way: sent where the page is now.
    if (entry.sentTo !== edit.page.id) { void this.attempt(entry); return; }
    this.tell(entry, settled.stuck ? "stuck" : "held");
    if (!settled.stuck) this.later(entry);
  }

  /** A page was renamed or moved: the words held for it, and for the pages that went with it, are for where they are
   * now, and are sent there at once (a save sent to where a page no longer is, is refused). */
  moved(move: Move): void {
    for (const entry of this.held.values()) {
      const { edit } = entry;
      const to = movedPath(edit.page.id, move);
      if (to === null) continue;
      edit.page = movedPage(edit.page, to);
      // One on its way is sent again when it comes back refused (`attempt`).
      if (!entry.landing) { clearTimeout(entry.timer); void this.attempt(entry); }
    }
  }

  /** The page the words held last for this id are of, as it was: what there is to show of one that is no longer in
   * the notes. Null when none are held. */
  page(library: string, id: string): PageDetail | null {
    return this.find(library, id)?.edit.page ?? null;
  }

  /** An editor opens the page: the words go back into it and are no longer tried from here. `landed`: a save from here
   * already on its way when they were taken, and the file it wrote if it was written (the editor then stands on that). */
  take(library: string, id: string): { edit: HeldEdit; landed: Promise<{ text: string; fp: string } | null> } | null {
    const entry = this.find(library, id);
    if (!entry) return null;
    this.held.delete(entry.edit);
    clearTimeout(entry.timer);
    return { edit: entry.edit, landed: entry.landing ?? Promise.resolve(null) };
  }

  /** How many pages have words not saved. */
  get size(): number { return this.held.size; }

  onNews(listener: (news: HeldNews) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** The window this runs in: it asks before going while words are held, and tries again at once when back online. */
  watch(target: Pick<Window, "addEventListener">): void {
    target.addEventListener("beforeunload", (event) => {
      if (!this.held.size) return;
      event.preventDefault();
      event.returnValue = true;
    });
    target.addEventListener("online", () => {
      for (const entry of this.held.values()) {
        if (entry.timer === undefined) continue;
        clearTimeout(entry.timer);
        void this.attempt(entry);
      }
    });
  }

  private find(library: string, id: string): Entry | undefined {
    return [...this.held.values()].findLast(({ edit: { page } }) => page.library === library && page.id === id);
  }

  private tell(entry: Entry, kind: HeldNews["kind"]): void {
    if (entry.said === kind || (kind === "saved" && entry.said === null)) return;
    entry.said = kind;
    for (const listener of this.listeners) listener({ kind, edit: entry.edit });
  }

  private later(entry: Entry): void {
    entry.timer = setTimeout(() => void this.attempt(entry), this.pauses[Math.min(entry.tries, this.pauses.length - 1)]);
  }

  private async attempt(entry: Entry): Promise<void> {
    entry.timer = undefined;
    const { edit, save, write } = entry;
    if (this.held.get(edit) !== entry || !save || write === null) return;
    entry.tries += 1;
    const { library, id, fp } = edit.page;
    entry.sentTo = id;
    const sent = save({ library, id, base: fp, text: write })
      .then((answer): SaveAnswer | { refused: unknown } | { failed: unknown } => answer, (error: unknown) => ({ failed: error }));
    entry.landing = sent.then((answer) => ("ok" in answer ? { text: write, fp: answer.fp } : null));
    const answer = await sent;
    entry.landing = undefined;
    // Taken back by the page meanwhile: its editor heard how this ended through `landed`.
    if (this.held.get(edit) !== entry) return;
    if ("ok" in answer) {
      this.held.delete(edit);
      this.tell(entry, "saved");
      return;
    }
    // The page moved while this was on its way: sent where the page is now.
    if (edit.page.id !== id) { void this.attempt(entry); return; }
    // Failed in a way that may pass: again, after a longer pause.
    if ("failed" in answer) { this.tell(entry, "held"); this.later(entry); return; }
    // Refused: only the page, with the user, can settle it. Kept, and not tried again unless the page moves.
    this.tell(entry, "stuck");
  }
}

/** This window's held edits. */
export const heldEdits = new HeldEdits();
pageMoves.onMove((move) => heldEdits.moved(move));
if (typeof window !== "undefined") heldEdits.watch(window);
