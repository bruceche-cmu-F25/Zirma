/** Words written on a page and not saved when its editor closed: back or forward, another module, the window shut
 * (#373). They stay in this window only, never in browser storage, and from here:
 * - they are saved without the page, once the home node takes them: tried again after growing pauses, and at once when
 *   the network comes back;
 * - the window asks before it goes (a reload, a quit) while any are left (the Mac app turns that into its own question,
 *   packages/desktop/src/stay.ts);
 * - what became of them is told (`onNews`): not saved yet, not to be saved without the user, saved after all. The
 *   bottom line says it, with the page to open (useHeldEdits).
 * Opening the page again takes them back into its editor, which saves them itself.
 */
import type { Node as PmNode } from "prosemirror-model";
import type { SaveAnswer } from "./addresses.ts";

export interface HeldEdit {
  readonly key: string;
  readonly library: string;
  readonly id: string;
  readonly title: string;
  /** What the editor showed. */
  readonly doc: PmNode;
  /** The file as the editor last read or saved it, and its version: what the words stand on. */
  text: string;
  fp: string | null;
}

/** What became of a held edit. `held`: not saved when its page closed; tried again from here. `stuck`: not to be saved
 * without the user (the file changed elsewhere, the notes moved, words that would not read back): the page says what
 * to do when it is opened. `saved`: saved after all, from here. */
export interface HeldNews { kind: "held" | "stuck" | "saved"; edit: HeldEdit }

/** Saves the page from here: saved, or `refused` when the home node said no (only the page, with the user, can settle
 * that); a request that failed on the way (not reached, broken) rejects, and is tried again later. */
export type Save = (body: { library: string; id: string; base: string | null; text: string }) => Promise<SaveAnswer | { refused: unknown }>;

/** How the editor's last save ended. Not saved: the file it stands on now, the page as it would be written (null when
 * the words would not read back), whether it stopped for the user, and how to save. */
export type Settled = { saved: true } | { saved: false; text: string; fp: string | null; write: string | null; stuck: boolean; save: Save };

interface Entry { edit: HeldEdit; write: string | null; save: Save | null; tries: number; timer?: ReturnType<typeof setTimeout>; landing?: Promise<{ text: string; fp: string } | null> }

/** The pauses before each try from here: the last is kept for every try after it. */
export const PAUSES_MS: readonly number[] = [3_000, 10_000, 30_000, 60_000];

export class HeldEdits {
  private readonly held = new Map<string, Entry>();
  private readonly listeners = new Set<(news: HeldNews) => void>();
  private readonly pauses: readonly number[];

  constructor(pauses: readonly number[] = PAUSES_MS) {
    this.pauses = pauses;
  }

  /** An editor closes with words not saved, before its last save is known: opening the page now gets them. */
  hold(edit: HeldEdit): void {
    const was = this.held.get(edit.key);
    if (was) clearTimeout(was.timer);
    this.held.set(edit.key, { edit, write: null, save: null, tries: 0 });
  }

  /** The closed editor's last save is known. Saved: let go. Not saved: tried from here, or kept for the user. Nothing,
   * if the page was opened again meanwhile and took the words back. */
  settle(edit: HeldEdit, settled: Settled): void {
    const entry = this.held.get(edit.key);
    if (!entry || entry.edit !== edit) return;
    if (settled.saved) { this.held.delete(edit.key); return; }
    edit.text = settled.text;
    edit.fp = settled.fp;
    entry.write = settled.write;
    entry.save = settled.save;
    const stuck = settled.stuck || settled.write === null;
    this.tell({ kind: stuck ? "stuck" : "held", edit });
    if (!stuck) this.later(entry);
  }

  /** An editor opens the page: the words go back into it and are no longer tried from here. `landed`: a save from here
   * already on its way when they were taken, and the file it wrote if it was written (the editor then stands on that). */
  take(key: string): { edit: HeldEdit; landed: Promise<{ text: string; fp: string } | null> } | null {
    const entry = this.held.get(key);
    if (!entry) return null;
    this.held.delete(key);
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

  private tell(news: HeldNews): void {
    for (const listener of this.listeners) listener(news);
  }

  private later(entry: Entry): void {
    entry.timer = setTimeout(() => void this.attempt(entry), this.pauses[Math.min(entry.tries, this.pauses.length - 1)]);
  }

  private async attempt(entry: Entry): Promise<void> {
    entry.timer = undefined;
    const { edit, save, write } = entry;
    if (this.held.get(edit.key) !== entry || !save || write === null) return;
    entry.tries += 1;
    const sent = save({ library: edit.library, id: edit.id, base: edit.fp, text: write })
      .then((answer): SaveAnswer | { refused: unknown } | { failed: unknown } => answer, (error: unknown) => ({ failed: error }));
    entry.landing = sent.then((answer) => ("ok" in answer ? { text: write, fp: answer.fp } : null));
    const answer = await sent;
    entry.landing = undefined;
    // Taken back by the page meanwhile: its editor heard how this ended through `landed`.
    if (this.held.get(edit.key) !== entry) return;
    // Not reached, or broken on the way (said when the page closed): again, after a longer pause.
    if ("failed" in answer) { this.later(entry); return; }
    if ("ok" in answer) {
      this.held.delete(edit.key);
      this.tell({ kind: "saved", edit });
      return;
    }
    // Refused: only the page, with the user, can settle it. Kept, and not tried again.
    entry.save = null;
    this.tell({ kind: "stuck", edit });
  }
}

/** This window's held edits. */
export const heldEdits = new HeldEdits();
if (typeof window !== "undefined") heldEdits.watch(window);
