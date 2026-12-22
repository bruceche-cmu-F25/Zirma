/** What the notes module's parts share: its options, the library a world has open, and what a device or a tool learns
 * when a library rule refuses something. index.ts makes one for each module and hands it to the ops and queries
 * (ops.ts), the model's tools and what a run is told about them (tools.ts), and the work in the background (jobs.ts). */
import { orElse, Refused, type RefusalCode, savedLocale, type World } from "@zirma/module-kit";
import { libraryRow, type LibraryRow } from "./domain.ts";
import { Library, LibraryError, type LibraryErrorCode } from "./library.ts";
import { clearSubjectPages, ensureAbout, mergeAbout } from "./layer.ts";
import { followOutside, type Move } from "./follow.ts";
import type { ReadPdf, ReadWeb } from "./material.ts";
import type { ReadCard } from "./cards.ts";
import { indexOne } from "./page-index.ts";
import { recoverEdits } from "./writes.ts";

export interface NotesOptions {
  /** Where a new install keeps its notes: `~/Documents/notes` for the installed app; a development or trial node
   * keeps its own, next to its world, so it never writes into the user's real notes. */
  defaultRoot: string;
  /** A page moved or was renamed (with the pages under it when `under`), in any way, inside that transaction: the
   * home node lets the todo list follow (todo sources). The same move can be told more than once (one made in Zirma
   * is seen again when the folder is read), so following it twice must change nothing. A throw takes back only
   * what it changed: the page still moves (follow.ts). */
  onMoved?(world: World, move: Move): void;
  /** Opens a PDF and gives its text page by page: the PDFs put in pages are read with it, so Zirma can search and
   * read them (notes-study.md 6). Without one, only text files are read. */
  readPdf?: ReadPdf;
  /** Reads a web page (the home node's careful reader): a web card asked about is kept as a text file
   * (notes-interaction.md §7.3). Without one, nothing is kept and Zirma reads the address itself. */
  readWeb?: ReadWeb;
  /** Looks a web address up for its card (the home node's careful reader): its title, its site's icon, a video's
   * cover (notes-interaction.md §3.2). Without one, an address in a page is shown as the address. */
  readCard?: ReadCard;
}

/** The library a world has open: its folder, its id (a save made in another library is refused), and its row. */
export interface OpenLibrary { library: Library; id: string; row: LibraryRow }

/** What the notes module's ops, queries, tools and jobs share. */
export interface NotesContext {
  readonly options: NotesOptions;
  /** The library as it is now: nothing is made. The first time after a start, proposed edits that were cut off
   * halfway are finished or taken back (writes.ts, recoverEdits). */
  open(world: World): OpenLibrary;
  /** The library, made if it is the default one and not there yet (the first time the notes are opened), with the
   * page about the user in the user's language and Zirma's old pages on subjects cleared, each once per start. */
  ready(world: World): OpenLibrary;
}

/** The empty page about the user, named in the user's language: not before one is saved (a node starts before the
 * app first opens and saves the language it finds), so a Chinese user does not get "About you". */
export const aboutWhenLocale = (world: World, library: Library): boolean => {
  const locale = savedLocale(world);
  if (locale) ensureAbout(world, library, locale);
  return !!locale;
};

export function notesContext(options: NotesOptions): NotesContext {
  /** Each world's library whose cut-off edits were looked after (recoverEdits): once per start. */
  const recovered = new WeakMap<World, string>();
  const open = (world: World): OpenLibrary => {
    const row = libraryRow(world, options.defaultRoot);
    const library = new Library(row.root);
    if (recovered.get(world) !== row.library && library.exists()) {
      const pages = recoverEdits(world, library);
      recovered.set(world, row.library);
      if (pages.length) world.tx(() => { for (const page of pages) indexOne(world, library, page); });
    }
    return { library, id: row.library, row };
  };
  /** The default library of each world once it was made, with its page about the user: not on every call again. */
  const made = new WeakMap<World, string>();
  /** Each world's library whose pages about the user were made one (mergeAbout): once per start, in any folder. */
  const merged = new WeakMap<World, string>();
  /** Each world's library looked at for Zirma's old pages on subjects (clearSubjectPages): once per start. */
  const cleared = new WeakMap<World, string>();
  const ready = (world: World): OpenLibrary => {
    // Every way to move a page starts here, with the library: from now on each move in this world reaches `onMoved`.
    if (options.onMoved) followOutside(world, options.onMoved);
    const found = open(world);
    if (found.row.root === options.defaultRoot && made.get(world) !== found.row.root) {
      found.library.ensure();
      if (aboutWhenLocale(world, found.library)) made.set(world, found.row.root);
    }
    const locale = merged.get(world) === found.row.root ? null : savedLocale(world);
    if (locale) {
      mergeAbout(world, found.library, locale);
      merged.set(world, found.row.root);
    }
    if (cleared.get(world) !== found.row.root) {
      orElse("notes: clear Zirma's old pages on subjects", () => clearSubjectPages(world, found.library), []);
      cleared.set(world, found.row.root);
    }
    return found;
  };
  return { options, open, ready };
}

/** A library rule's reason, as the shared one a device is told (refusals.md §3.1). */
const LIBRARY_REFUSAL: Record<LibraryErrorCode, RefusalCode> = { not_found: "missing", exists: "exists", bad_name: "invalid", outside: "invalid", not_empty: "state" };

/** A library rule's no, as the module says no: `Refused`, by its shared reason, in the rule's own words. Anything else
 * thrown is handed back as it is. */
export function asRefused(error: unknown): unknown {
  return error instanceof LibraryError ? new Refused(LIBRARY_REFUSAL[error.code], error.message) : error;
}

/** What `run` answers; a library rule's no is thrown as the module's (`asRefused`). Every op, query and route of the
 * notes goes through it. */
export function refusing<T>(run: () => T): T {
  try { return run(); } catch (error) { throw asRefused(error); }
}
