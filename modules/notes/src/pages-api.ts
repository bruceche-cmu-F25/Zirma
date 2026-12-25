/** The notes' door for other modules (docs/design/notes-pages-api.md): making, saving, moving, deleting and restoring
 * a page, its history, the list of pages, and searching them. Each method does one whole thing, the index and the history included,
 * so a module built on the notes (goals keeps a goal as a folder of pages) never repeats the notes' own steps.
 * `createNotesModule` answers it; the home node hands the notes module to whoever needs it (cli.ts). */
import { ASSISTANT_ACTOR, type AssistantActor, type World } from "@zirma/module-kit";
import { createPage, movePage, savePage, trashPage, type SaveAnswer } from "./domain.ts";
import { listPages } from "./page-index.ts";
import { flipHistory, listHistory } from "./history.ts";
import type { Library } from "./library.ts";
import { searchPages } from "./search.ts";
import type { HistoryEntry, NotePage, SearchHit } from "./types.ts";

/** Who writes: the user, or Zirma (its writing is marked on the page and can be taken back by itself). */
export type Writer = "user" | AssistantActor;

export interface NotesPages {
  /** The library as it is now, made the first time it is asked for; for reading pages. */
  library(world: World): { library: Library; id: string };
  /** Every page in the index. */
  pages(world: World): NotePage[];
  /** Pages with every one of these words in their name or their text, the best first, at most `most`; each with the line
   * they were found in. */
  search(world: World, words: string, most?: number): SearchHit[];
  /** A page's history, the newest first. */
  history(world: World, page: string, most?: number): HistoryEntry[];
  /** A new page under `parent` (null: at the top), with a name no page there has yet. Answers its id and fingerprint. */
  create(world: World, input: { parent: string | null; title: string; text?: string; by?: Writer; why?: string }): { id: string; fp: string };
  /** Saves a page over the version `base` names: written, read into the index and kept in its history. Refused when
   * the file is no longer that version. `why` is the history's line for Zirma's change. `mark`: the proposal it carries
   * out, the user's yes to it, kept with the history entry so the yes can be taken back (`note.applied`). */
  save(world: World, input: { id: string; base: string | null; text: string; by?: Writer; why?: string; mark?: string }): SaveAnswer;
  /** Renames or moves a page and the pages under it; links follow. */
  move(world: World, input: { id: string; title?: string; parent?: string | null }): { id: string };
  /** Moves a page and the pages under it to the trash. Answers the history entry that puts it back. */
  trash(world: World, id: string): { entry: string | null };
  /** Puts back what a history entry took away. Refused (thrown, refusals.md §3.1) when it can no longer be: the page
   * changed there since, is gone, or another has its name. */
  restore(world: World, entry: string): { ok: true };
}

/** The door over a way to find each world's library (the notes module's own). */
export function notesPages(libraryOf: (world: World) => { library: Library; id: string }): NotesPages {
  return {
    library: libraryOf,
    pages: (world) => listPages(world),
    search: (world, words, most) => searchPages(world, words, { limit: most }),
    history: (world, page, most) => listHistory(world, page, most),
    create(world, input) {
      const { library } = libraryOf(world);
      const { id } = createPage(world, library, { parent: input.parent, title: input.title, text: input.text, actor: input.by, why: input.why });
      return { id, fp: library.read(id)?.fp ?? "" };
    },
    save(world, input) {
      const { library, id: libraryId } = libraryOf(world);
      const by = input.by ?? "user";
      const extra = input.mark ? { extra: { proposal: input.mark } } : {};
      return savePage(world, library, libraryId, { library: libraryId, id: input.id, base: input.base, text: input.text },
        by === ASSISTANT_ACTOR ? { summary: input.why ?? "", actor: by, ...extra } : input.mark ? { summary: "proposal.accepted", ...extra } : undefined);
    },
    move(world, input) {
      return { id: movePage(world, libraryOf(world).library, input).id };
    },
    trash(world, id) {
      trashPage(world, libraryOf(world).library, id);
      return { entry: listHistory(world, id).find((one) => one.kind === "delete" && !one.undone)?.id ?? null };
    },
    restore(world, entry) {
      return flipHistory(world, libraryOf(world).library, entry);
    },
  };
}
