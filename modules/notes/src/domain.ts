/** The notes module's rules for the library and its pages: which library is open, and every change to a page
 * (saving, making, moving, deleting, the order beside its neighbours, a change of Zirma's the user said yes to), each
 * written with its index and history as one (notes.md 4.3, 4.4; notes-two-layers.md 4.2). The index is
 * page-index.ts, searching it search.ts, each page's history history.ts, the to-dos the todo list mirrors tasks.ts. */
import { randomBytes } from "node:crypto";
import { isAbsolute, resolve } from "node:path";
import { type AssistantActor, localDate, recordDomainEvent, Refused, type Migration, type World } from "@zirma/module-kit";
import { linkPage, parsePage, setProperty } from "./markdown/index.ts";
import { inZirma, type Library, LibraryError, parentOf, safeName } from "./library.ts";
import { pageWrites } from "./writes.ts";
import { followPage } from "./follow.ts";
import { addSkip, keptRow, noteKept } from "./layer-store.ts";
import type { WrittenFrom } from "./marks.ts";
import { indexLibrary, indexOne } from "./page-index.ts";
import { recordEdit, recordStep } from "./history.ts";

export const MIGRATIONS: Migration[] = [{
  id: "note:1",
  sql: `
CREATE TABLE note_library (
  one INTEGER PRIMARY KEY NOT NULL CHECK (one = 1),
  root TEXT NOT NULL,
  library TEXT NOT NULL,
  error TEXT,
  scanned_at TEXT
) STRICT;
CREATE TABLE note_pages (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  parent TEXT,
  file INTEGER NOT NULL,
  zirma INTEGER NOT NULL,
  icon TEXT,
  first TEXT NOT NULL DEFAULT '',
  fp TEXT,
  mtime REAL NOT NULL,
  size INTEGER NOT NULL
) STRICT;
CREATE TABLE note_links (
  page TEXT NOT NULL,
  target TEXT NOT NULL,
  resolved TEXT,
  embed INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX note_links_page ON note_links(page);
CREATE INDEX note_links_resolved ON note_links(resolved);
CREATE VIRTUAL TABLE note_text USING fts5(id UNINDEXED, title, body, tokenize = 'trigram');
CREATE TABLE note_history (
  id TEXT PRIMARY KEY NOT NULL,
  page TEXT NOT NULL,
  at TEXT NOT NULL,
  actor TEXT NOT NULL CHECK (actor IN ('user', 'alfred')),
  kind TEXT NOT NULL CHECK (kind IN ('edit', 'create', 'rename', 'delete', 'links')),
  summary TEXT NOT NULL DEFAULT '',
  before TEXT,
  after TEXT,
  extra TEXT,
  undone INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX note_history_page ON note_history(page, at);
`,
}];

/** Where the user put each page among the pages beside it, by dragging it in the tree. Kept here, not in the pages'
 * files, so other apps that open the folder see it as it was. A page without a place comes after those with one, by
 * name; a folder nobody has reordered stays by name. */
export const ORDER_MIGRATIONS: Migration[] = [{
  id: "note:4",
  sql: "CREATE TABLE note_order (id TEXT PRIMARY KEY NOT NULL, rank INTEGER NOT NULL) STRICT;",
}];

/* ── The library ── */

export interface LibraryRow { root: string; library: string; error: string | null }

/** The open library: the one in settings, else the default (made the first time it is asked for). */
export function libraryRow(world: World, defaultRoot: string): LibraryRow {
  const row = world.db.prepare("SELECT root, library, error FROM note_library WHERE one = 1").get();
  if (row) return { root: row.root as string, library: row.library as string, error: (row.error as string | null) ?? null };
  return world.tx((db) => {
    const again = db.prepare("SELECT root, library, error FROM note_library WHERE one = 1").get();
    if (again) return { root: again.root as string, library: again.library as string, error: (again.error as string | null) ?? null };
    const library = randomBytes(8).toString("hex");
    db.prepare("INSERT INTO note_library (one, root, library) VALUES (1, ?, ?)").run(defaultRoot, library);
    return { root: defaultRoot, library, error: null };
  });
}

/** Points the notes at another folder. The old folder is left as it is; the index is built again from the new one,
 * and the library gets a new id so a late save meant for the old one is refused (research 3.4 rule 1). */
export function setLibrary(world: World, root: string): LibraryRow {
  const path = resolve(root);
  if (!isAbsolute(root) && !root.startsWith("~")) throw new LibraryError("bad_name", "The folder needs a full path");
  const library = randomBytes(8).toString("hex");
  world.tx((db) => {
    db.prepare("INSERT INTO note_library (one, root, library) VALUES (1, ?, ?) ON CONFLICT(one) DO UPDATE SET root = excluded.root, library = excluded.library, error = NULL, scanned_at = NULL, links_pending = 0").run(path, library);
    db.prepare("DELETE FROM note_pages").run();
    db.prepare("DELETE FROM note_links").run();
    db.prepare("DELETE FROM note_refs").run();
    db.prepare("DELETE FROM note_text").run();
    db.prepare("DELETE FROM note_order").run();
    recordDomainEvent(world, { kind: "note.library_set", subject: "note:library", payload: { library } });
  });
  return { root: path, library, error: null };
}

/** What the last pass over the folder found wrong (a LibraryError code), or null once it was read again. Putting the
 * error down touches the row only when there was one. */
export function setLibraryError(world: World, error: string | null): void {
  const at = new Date().toISOString();
  world.tx((db) => (error === null
    ? db.prepare("UPDATE note_library SET error = NULL, scanned_at = ? WHERE one = 1 AND error IS NOT NULL").run(at)
    : db.prepare("UPDATE note_library SET error = ?, scanned_at = ? WHERE one = 1").run(error, at)));
}

/* ── Changing pages ── */

/** Puts the user's pages under `parent` in this order (the tree's drag). Ids that are not the user's pages directly
 * under it are left out; the pages not named keep their place, after these. */
export function orderPages(world: World, input: { parent: string | null; ids: string[] }): { ok: true; ids: string[] } {
  if (input.parent && inZirma(input.parent)) throw new LibraryError("bad_name", "Zirma's pages are Zirma's");
  const here = new Set(world.db.prepare("SELECT id FROM note_pages WHERE parent IS ? AND zirma = 0").all(input.parent).map((row) => row.id as string));
  const ids = [...new Set(input.ids)].filter((id) => here.has(id));
  world.tx((db) => {
    const put = db.prepare("INSERT INTO note_order (id, rank) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET rank = excluded.rank");
    ids.forEach((id, rank) => put.run(id, rank));
  });
  return { ok: true, ids };
}

export type SaveAnswer =
  /** `entry`: the page's history entry the save went into, when it was asked to stand alone (a change said yes to). */
  | { ok: true; fp: string; entry?: string | null }
  | { ok: false; reason: "library" }
  | { ok: false; reason: "changed"; current: { text: string; fp: string } | null }
  | { ok: false; reason: "zirma" };

/**
 * A save from the editor (research 3.4): refused when it was made in another library, refused when the file is not
 * the version it was made from or another app wrote it in the very instant (the answer carries the file as it is
 * now, which the editor merges with its own and saves again), else written, read into the index, and kept in the
 * page's history, all as one.
 */
export function savePage(world: World, library: Library, libraryId: string, input: { library: string; id: string; base: string | null; text: string }, history?: { summary: string; extra?: Record<string, unknown>; actor?: "user" | AssistantActor }): SaveAnswer {
  if (input.library !== libraryId) return { ok: false, reason: "library" };
  // Zirma's layer is written by Zirma's own task, never by a save from the editor (notes-two-layers.md 4.4: the
  // boundary is the library service's, by path).
  if (inZirma(input.id)) return { ok: false, reason: "zirma" };
  const before = library.read(input.id);
  return world.tx(() => {
    const saved = pageWrites(world, library).save(input.id, input.base, input.text);
    // Written or not, the index reads the file as it is now.
    indexOne(world, library, input.id);
    if ("left" in saved) return { ok: false, reason: "changed", current: saved.left };
    // A change said yes to is an entry of its own (named by `history`), so it can be taken back by itself.
    const entry = recordEdit(world, input.id, before?.text ?? "", input.text, history?.actor ?? "user", history?.summary, history?.extra);
    return history ? { ok: true, fp: saved.written, entry } : { ok: true, fp: saved.written };
  });
}

/** A new page: at the top of the user's layer unless a parent is named, with a name no page there has yet. */
export function createPage(world: World, library: Library, input: { parent?: string | null; title: string; text?: string; body?: string; actor?: "user" | AssistantActor; why?: string; from?: WrittenFrom }): { id: string } {
  if (input.parent && inZirma(input.parent)) throw new LibraryError("bad_name", "Zirma's pages are Zirma's");
  const id = library.freeName(input.parent ?? null, input.title);
  // `body`: words a new page starts with, under the usual properties (a link kept as a note, links-notes.md §3).
  const text = input.text ?? `---\ncreated: ${localDate()}\n---\n${input.body ?? ""}`;
  world.tx(() => {
    pageWrites(world, library).create(id, text);
    indexOne(world, library, id);
    recordStep(world, id, "create", { id, ...(input.why ? { why: input.why } : {}) }, { after: text }, input.actor ?? "user", input.from);
  });
  return { id };
}

/** The pages with a link that finds `id`. */
function linkingPages(world: World, id: string): string[] {
  return world.db.prepare("SELECT DISTINCT page FROM note_links WHERE resolved = ?").all(id).map((row) => row.page as string);
}

/** Pages whose links name `from` change those links to `to` (notes.md 4.4 #5): only links that would no longer find
 * the page. Each page is one save with its own fingerprint; a page that is being changed elsewhere is skipped and
 * reported, never written over. */
function relink(world: World, library: Library, from: string, to: string, pages: readonly string[]): { changed: string[]; skipped: string[] } {
  const titleTo = to.split("/").pop()!;
  const othersNamed = world.db.prepare("SELECT count(*) AS n FROM note_pages WHERE lower(title) = lower(?) AND id != ? AND id != ?").get(titleTo, from, to)!.n as number;
  const changed: string[] = [], skipped: string[] = [];
  for (const page of pages) {
    if (page === from) continue;
    const read = library.read(page);
    if (!read) continue;
    const parsed = parsePage(read.text);
    const edits: Array<{ start: number; end: number; text: string }> = [];
    for (const source of parsed.blocks) {
      const { block } = source;
      if (!("content" in block)) continue;
      const slice = parsed.body.slice(source.start, source.end);
      let at = 0;
      for (const run of block.content) {
        if (run.t !== "wiki") continue;
        const found = slice.indexOf(run.raw, at);
        if (found === -1) continue;
        at = found + run.raw.length;
        const name = linkPage(run.target);
        const pointsHere = name.toLowerCase() === from.toLowerCase() || name.toLowerCase() === from.split("/").pop()!.toLowerCase() || from.toLowerCase().endsWith(`/${name.toLowerCase()}`);
        if (!pointsHere) continue;
        const short = !name.includes("/") && !othersNamed;
        const target = (short ? titleTo : to) + run.target.slice(linkPage(run.target).length === run.target.length ? run.target.length : run.target.search(/[#^]/));
        const raw = `${run.embed ? "!" : ""}[[${target}${run.alias !== undefined ? `|${run.alias}` : ""}]]`;
        if (raw !== run.raw) edits.push({ start: source.start + found, end: source.start + found + run.raw.length, text: raw });
      }
    }
    if (!edits.length) continue;
    let body = parsed.body;
    for (const edit of edits.sort((a, b) => b.start - a.start)) body = body.slice(0, edit.start) + edit.text + body.slice(edit.end);
    const text = (parsed.bom ? "\uFEFF" : "") + body;
    const saved = pageWrites(world, library).save(page, read.fp, text);
    if ("left" in saved) { skipped.push(page); continue; }
    const written = saved.written;
    // A page of Zirma's that followed a rename is still as Zirma left it.
    if (inZirma(page) && keptRow(world, page)?.fp === read.fp) noteKept(world, page, text, written);
    indexOne(world, library, page);
    recordStep(world, page, "links", { from, to }, { before: read.text, after: text });
    changed.push(page);
  }
  return { changed, skipped };
}

/** Renames and/or moves a page with its sub-pages; links that would lose it follow (notes.md 4.4 #5). */
export function movePage(world: World, library: Library, input: { id: string; title?: string; parent?: string | null; actor?: "user" | AssistantActor }): { id: string; changed: string[]; skipped: string[] } {
  if (inZirma(input.id)) throw new LibraryError("bad_name", "Zirma's pages are Zirma's; make one yours first");
  const title = input.title !== undefined ? safeName(input.title) : input.id.split("/").pop()!;
  if (!title) throw new LibraryError("bad_name", "A page needs a name");
  const parent = input.parent !== undefined ? input.parent : parentOf(input.id);
  if (parent && inZirma(parent)) throw new LibraryError("bad_name", "Zirma's pages are Zirma's");
  const to = parent ? `${parent}/${title}` : title;
  if (to === input.id) return { id: to, changed: [], skipped: [] };
  // Which pages link here is read before the move: after it, their links no longer find the page.
  const linking = linkingPages(world, input.id).map((page) => (page === input.id || page.startsWith(`${input.id}/`) ? to + page.slice(input.id.length) : page));
  return world.tx(() => {
    pageWrites(world, library).move(input.id, to);
    // The page, and every page under it, keep what is kept by their paths under the new ones.
    followPage(world, { from: input.id, to, under: true });
    indexLibrary(world, library);
    recordStep(world, to, "rename", { from: input.id, to }, {}, input.actor ?? "user");
    return { id: to, ...relink(world, library, input.id, to, linking) };
  });
}

/** Moves a page and its sub-pages to the library's trash. */
export function trashPage(world: World, library: Library, id: string, options?: { pageOnly?: boolean }): { place: string } {
  return world.tx(() => {
    const place = pageWrites(world, library).trash(id, options);
    indexLibrary(world, library);
    // A page of Zirma's the user deleted: Zirma does not keep that subject again (notes-two-layers.md 4.4).
    if (inZirma(id)) addSkip(world, id.split("/").pop()!, "deleted");
    recordStep(world, id, "delete", { place, ...(inZirma(id) ? { skip: id.split("/").pop()! } : {}) });
    return { place };
  });
}

/** A page made here a moment ago and left as it was made (no words, no other change, no pages under it) is not
 * kept: opening "new page" or following a link to a page that is not there should not leave empty files behind.
 * Removed outright, not to the trash: there is nothing in it. Anything else about it keeps it. */
export function discardPage(world: World, library: Library, id: string): { ok: true } {
  const kept = () => new Refused("changed", "The page is no longer as it was made; it is kept");
  if (inZirma(id)) throw kept();
  const rows = world.db.prepare("SELECT * FROM note_history WHERE page = ?").all(id);
  const read = library.read(id);
  if (!read) throw new Refused("missing", "The page is gone");
  const made = rows.length === 1 && rows[0].kind === "create" && rows[0].undone === 0 ? rows[0] : null;
  if (!made || made.after !== read.text || library.list().some((page) => page.parent === id)) throw kept();
  world.tx(() => {
    pageWrites(world, library).remove(id);
    world.db.prepare("DELETE FROM note_history WHERE page = ?").run(id);
    indexLibrary(world, library);
    recordDomainEvent(world, { kind: "note.discarded", subject: `note:${id}`, payload: { page: id } });
  });
  return { ok: true };
}

/** Sets or removes the page's icon (by name, `icon: cup`): one line at the top of the file changes. */
export function setIcon(world: World, library: Library, libraryId: string, input: { id: string; icon: string | null }): SaveAnswer {
  const read = library.read(input.id);
  if (!read) throw new LibraryError("not_found", `No page ${input.id}`);
  return savePage(world, library, libraryId, { library: libraryId, id: input.id, base: read.fp, text: setProperty(read.text, "icon", input.icon) });
}

/* ── Changes of Zirma's said yes to ── */

type Edit = { id: string; find: string; replace: string; mark?: string };

function replaced(text: string, edit: Edit): string | null {
  const at = text.indexOf(edit.find);
  if (!edit.find || at === -1 || text.indexOf(edit.find, at + 1) !== -1) return null;
  return text.slice(0, at) + edit.replace + text.slice(at + edit.find.length);
}

/** The changes one yes makes to one page (`note.edit` groups them by page), as one write of it: each replacement is
 * made on the one before's result before the file is touched, and each keeps its own history entry (one undo per
 * mark), all in the proposal's transaction. A refused save throws, so none of those entries survive it, nor the
 * other pages the yes changed. */
export function applyProposedEdits(world: World, library: Library, edits: Edit[]): void {
  if (!world.inTx()) throw new Error("Proposed edits need the proposal transaction");
  const page = edits[0].id;
  if (edits.some((edit) => edit.id !== page)) throw new Error("Changes to one page at a time");
  if (inZirma(page)) throw new Error("Zirma's own pages are not changed by a proposal");
  const read = library.read(page);
  if (!read) throw new LibraryError("not_found", `No page ${page}`);
  let text = read.text;
  for (const edit of edits) {
    const next = replaced(text, edit);
    if (next === null) throw new Error("The page changed where this edit was to go");
    recordEdit(world, page, text, next, "user", "proposal.accepted", edit.mark ? { proposal: edit.mark } : {});
    text = next;
  }
  if ("left" in pageWrites(world, library).save(page, read.fp, text)) throw new Error("Not saved: changed");
  indexOne(world, library, page);
}

/** A change of Zirma's to a page's words, applied once the user said yes: one asked for in a conversation (`note_edit`,
 * a proposal, `mark` naming it) or one the notes' tidying suggested (decideSuggestion). The words it named are
 * replaced if they are still in the page exactly once; otherwise it no longer fits and nothing is written. Written as
 * an entry of its own in the page's history (`history`), so it can be taken back by itself
 * (docs/design/notes-suggestions.md S1). */
export function applyEdit(world: World, library: Library, libraryId: string, input: Edit,
  history: { summary: string; extra: Record<string, unknown> } = { summary: "proposal.accepted", extra: input.mark ? { proposal: input.mark } : {} }): SaveAnswer | { ok: false; reason: "stale" } {
  const read = library.read(input.id);
  if (!read) throw new LibraryError("not_found", `No page ${input.id}`);
  const text = replaced(read.text, input);
  if (text === null) return { ok: false, reason: "stale" };
  return savePage(world, library, libraryId, { library: libraryId, id: input.id, base: read.fp, text }, history);
}
