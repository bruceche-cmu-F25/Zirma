/** What a device sees of the notes. */

export interface NotePage {
  /** The page's path in the library without `.md`: `手冲/V60 参数`. */
  id: string;
  /** The file name: a page's title is its file name (notes.md 4.3). */
  title: string;
  parent: string | null;
  /** False for a folder with no page of its own. */
  file: boolean;
  /** In Zirma's layer (`zirma_notes/`). */
  zirma: boolean;
  /** A line icon's name (`cup`), from the page's properties. */
  icon: string | null;
  /** The page's first words. */
  first: string;
  mtime: number;
  /** When it was added to the library (ms), for the order "newest first". */
  created: number;
  /** Where the user put it among the pages beside it (dragged in the tree); null when never placed: after those, by name. */
  rank?: number | null;
  /** What is put in the page besides words, for the small marks beside it in a list; absent when nothing is. */
  materials?: Material[];
}

/** A kind of thing put in a page: a PDF, a video (a file, or one on a site), a recording, a picture. */
export type Material = "pdf" | "video" | "audio" | "image";

export interface NotesSnapshot {
  library: { id: string; root: string; error: string | null };
  pages: NotePage[];
  /** Zirma's suggestions waiting for the user, by page (notes-two-layers.md 4.5). */
  suggestions?: Array<{ id: string; page: string }>;
  /** Zirma's latest change to one of its pages, for "Zirma updated …" with Undo. */
  kept?: { page: string; entry: string; at: string } | null;
  /** Whether Zirma keeps its layer, when its daily pass is, and whether a pass is running now. */
  compile: { enabled: boolean; time: string; running: boolean };
  /** Pages being tidied, or just tidied (docs/design/notes-zirma.md 2.2): the line at the top of each. */
  tidy?: TidyState[];
  /** Batches of files put on a page (notes-study.md 4). */
  batches?: BatchState[];
  /** Conversations being saved as a page, or just saved (规整, notes-study.md 5.3). */
  connects?: ConnectState[];
  /** Whether a page was ever tidied: before the first time, the button says what it sends to the model. */
  tidied?: boolean;
  /** How many deleted pages can be put back (query `note.deleted`). */
  deleted?: number;
  /** The ways to start a page the user keeps (starters.ts): offered on an empty page and above the input. */
  starters?: string[];
  /** How each device orders each level of pages (level-orders.ts): a device reads its own rows. */
  orders?: LevelOrder[];
}

/** How the pages beside each other can be ordered: where the user dragged them, by name, first added first, last
 * written in first. */
export const PAGE_ORDERS = ["place", "name", "added", "modified"] as const;
export type PageOrder = (typeof PAGE_ORDERS)[number];

/** One device's order for one level: `""` the user's pages at the top, `zirma_notes` Zirma's at the top, a page's id
 * the pages under it, `*` every level not given its own. */
export interface LevelOrder { device: string; level: string; order: PageOrder }

/** Changed pages carry their position in the new list, so the device can keep its exact sort order. */
export interface NotesSnapshotPatch {
  snapshot: Omit<NotesSnapshot, "pages">;
  upsert: Array<{ at: number; page: NotePage }>;
  remove: string[];
}

/** A conversation about some pages being saved as a page of the user's (notes-study.md 5.3): `running` while its run
 * works, `done` with the page it made (`dropped`: lines left out for naming no source), `failed` when the run ended
 * without writing. */
export interface ConnectState {
  id: string; conversation: string; title: string; state: "running" | "done" | "failed" | "closed"; page: string | null; dropped: number;
  /** Put into a page that exists (「整理进这一页」), not made a page of its own. */
  into?: boolean;
}

/** One tidying of a page the user asked for, as a device shows it. `running`: the model has the page (`run` can be
 * stopped). `done`: written (`changed` false: it needed no change); `entry` is the change in the page's history.
 * `held`: finished, but the user had changed the page meanwhile, so it waits for their yes. `failed`: it ended
 * without writing. */
export interface TidyState {
  id: string;
  page: string;
  run: string | null;
  state: "running" | "done" | "held" | "failed";
  entry?: string | null;
  changed?: boolean;
  /** Merged into the user's own notes (notes-study.md 3): the file's path in the library, or `pasted` for words just
   * pasted in; `own`, how many lines of the user's the page had; `altered` (held only), how many of them the result
   * changed or lost, which is why it waits. */
  material?: string;
  pasted?: boolean;
  own?: number;
  altered?: number;
  /** The held result has citations that could not be resolved. */
  sourceProblem?: boolean;
  /** `explain`: a file explained on a page of its own (notes-study.md 4.4); then `altered` (held) counts the lines
   * that still had no source. */
  mode?: "explain";
}

/** A batch of files put on a page, one page each (notes-study.md 4), as a device shows it on that page. `finished`:
 * how many files are done with, whatever came of them; `current`: the one being worked on (its run can be stopped).
 * `made`: pages made; `tidied`: pages of the user's merged into; `unread`: scans and the like, given a page unread;
 * `held`: merges waiting for the user's look; `pages`: every page it made or merged into. */
export interface BatchState {
  id: string;
  page: string;
  state: "running" | "stopped" | "done";
  total: number;
  finished: number;
  current: { title: string; page: string | null; run: string | null } | null;
  made: number;
  tidied: number;
  unread: number;
  failed: number;
  held: number;
  pages: string[];
  /** Each file in the queue, in order: what it is called, its page once there is one, whether it is merged into a page
   * of the user's, and where it stands (with why, when it failed). */
  items: Array<{ title: string; file: string; page: string | null; merge: boolean; status: "waiting" | "working" | "done" | "held" | "failed" | "kept"; why?: "gone" | "page" | "run"; undo?: "done" | "conflict" }>;
}

/** A batch taken back: how many pages went, and the files that could not be taken back (changed since), by title. */
export type UndoBatchAnswer = { ok: true; pages: number; conflicts: string[] };

/** What POST /api/notes/tidy answers. `web_off`: the page is only a web address and the web is switched off. */
export type TidyStart =
  | { ok: true; id: string }
  | { ok: false; reason: "library" | "gone" | "changed" | "zirma" | "empty" | "web_off" | "unreadable" | "unread" };

/** What a device shows of a page of Zirma's: its lines with numbered sources, the source pages in order, when it was
 * brought up to date, and whether it was changed outside Zirma (then Zirma leaves it alone until the user decides). */
export interface KeptDetail {
  state: "ok" | "edited";
  updated: string | null;
  sections: Array<{ heading: string | null; lines: Array<{ index: number; text: string; refs: number[] }> }>;
  /** Numbered from 1 in the order they first appear. `page` is the user's page, when the source is one. */
  sources: Array<{ page: string | null; label: string }>;
}

/** One of Zirma's suggestions, waiting for the user's yes or no. */
export interface Suggestion {
  id: string;
  page: string;
  /** `edit`: change words in the page; `move`: put the page under another; `remember`: a fact about the user from
   * outside the notes, for the page about them. */
  kind: "edit" | "move" | "remember";
  find: string | null;
  replace: string | null;
  /** For a move: the page to go under; "" for the top. */
  under: string | null;
  reason: string;
  sources: Array<{ page: string | null; label: string }>;
  at: string;
}

export interface PageDetail extends NotePage {
  /** The library this was read from: a save names it, and is refused in another. */
  library: string;
  text: string;
  /** The text's fingerprint: the first save's `base`. Null for a page with nothing written. */
  fp: string | null;
  /** Pages that link here, Zirma's after the user's. */
  mentions: NotePage[];
  /** For a page of Zirma's: its lines and sources. */
  kept?: KeptDetail | null;
  /** Zirma's suggestions waiting on this page. */
  suggestions?: Suggestion[];
  /** The blocks of the user's page that Zirma wrote and nobody changed since, by fingerprint (notes-agent.md §3.7). */
  marks?: PageMark[];
}

/** One block Zirma wrote on a page (marks.ts): which history entry wrote it, and the turn it came from. */
export interface PageMark {
  /** The block's fingerprint (`blockPrint`). */
  fp: string;
  entry: string;
  run: string | null;
  /** The conversation the user can open; null for a write of a job's (tidying, an import). */
  conversation: string | null;
  at: string;
}

/** A page in the library's trash that can be put back: deleted (its `delete` step in the history), or taken back
 * after it was made (an undone `create`: a batch's undo too). Putting it back is that step undone, or (`redo`) done
 * again. `when`: when it went to the trash. */
export interface DeletedPage { entry: string; page: string; title: string; when: string; redo: boolean; zirma: boolean }

/** A page found by words, and its line with the most of them. `some`: no page had every word, and this one has some. */
export interface SearchHit { id: string; title: string; line: string; some?: true }

export interface HistoryEntry {
  id: string;
  page: string;
  at: string;
  actor: "user" | "alfred";
  kind: "edit" | "create" | "rename" | "delete" | "links" | "adopt";
  summary: string;
  lines: Array<{ k: "add" | "del"; text: string }>;
  extra: Record<string, string>;
  undone: boolean;
  undoable: boolean;
  /** For a change of Zirma's: the turn it came from, and the conversation the user can open (null for a job's). */
  run?: string | null;
  conversation?: string | null;
}

/** How the lines about facts under a reply stand now (query `note.memory`; docs/design/memory.md 4.3). */
export interface MemoryStates {
  /** A change to the page about the user, by its history entry: still in place or taken back, and whether that can
   * be flipped from here (the texts are kept for a month). Absent when there is no such entry. */
  entries: Record<string, { undone: boolean; can: boolean }>;
  /** A fact that was asked first, by its suggestion: where it stands, and the change a yes made. */
  suggestions: Record<string, { state: "open" | "accepted" | "declined" | "stale"; entry: string | null; undone: boolean; can: boolean }>;
}

/** The line icons a page can take, by name (notes-two-layers.md 4.2). */
export const PAGE_ICONS = [
  "doc", "book", "cup", "map", "calendar", "person", "star", "flag", "bulb", "leaf", "flask", "code", "home", "heart", "compass", "palette", "music", "chat",
] as const;
export type PageIcon = (typeof PAGE_ICONS)[number];

/** What a folder's cover page is called (docs/design/workbench.md §4.1) when Zirma makes one, in the user's
 * language; one made in the other language (or by hand) is read the same. */
export const BENCH_NAMES = { zh: "工作台", en: "Workbench" } as const;
const BENCH_TITLES: ReadonlySet<string> = new Set(Object.values(BENCH_NAMES).map((name) => name.toLowerCase()));
/** Whether a page of this name is a folder's cover. */
export const isBenchName = (title: string): boolean => BENCH_TITLES.has(title.trim().toLowerCase());

/** The operations a device may ask of the notes module (POST /api/ops/<name>). Saving a page's text is not one of
 * them: it is POST /api/notes/save. */
export const NOTE_OPS = [
  "note.create", "note.move", "note.order", "note.sort", "note.delete", "note.discard", "note.icon", "note.undo", "note.library", "note.edit",
  "note.reject", "note.adopt", "note.return", "note.suggestion", "note.compile",
  "note.tidy_close", "note.tidy_apply", "note.tidy_undo", "note.rules",
  "note.batch_stop", "note.batch_go", "note.batch_undo", "note.batch_close", "note.batch_retry", "note.files_trash",
  "note.connect_close", "note.put", "note.append", "note.bring",
] as const;
export type NoteOp = (typeof NOTE_OPS)[number];

/** What a web address put in a page is shown with (cards.ts): read from the web once by the home node and kept by
 * address. `off`: not read and not to be, the user does not let Zirma read the web. `icon` and `cover` name the
 * module's files (GET /api/modules/note/files/<name>). */
export interface NoteCard {
  url: string;
  state: "read" | "failed" | "off";
  title?: string;
  site?: string;
  description?: string;
  icon?: string;
  cover?: string;
}
