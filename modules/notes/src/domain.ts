/** The notes module's rules: which library is open, the index of it (pages, links, words), saving a page, and each
 * page's history (notes.md 4.3, 4.4; notes-two-layers.md 4.2, 4.6). The files are the truth; every table here can
 * be dropped and built again from them, except the history, which is Zirma's record of who changed what. */
import { randomBytes } from "node:crypto";
import { statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { setImmediate as yieldToRequests } from "node:timers/promises";
import { ASSISTANT_ACTOR, type AssistantActor, localDate, newId, recordDomainEvent, type Migration, type World } from "@zirma/module-kit";
import { findTask, isImageName, linkPage, pageRef, parsePage, readableBlock, setProperty, taskRef, type ParsedPage } from "./markdown/index.ts";
import { bornOf, fingerprint, idOf, inZirma, Library, LibraryError, parentOf, safeName, ZIRMA_DIR, type PageFile } from "./library.ts";
import type { DeletedPage, HistoryEntry, Material, NotePage, PageDetail, SearchHit } from "./types.ts";
import { pageWrites } from "./writes.ts";
import { followPage } from "./follow.ts";
import { addReject, addSkip, keptRow, noteKept, removeReject, removeSkip } from "./layer-store.ts";
import { addedLines } from "./kept-format.ts";
import { markAgain, marksOf, pruneMarks, zirmaWrote, type WrittenFrom } from "./marks.ts";
import { mediaKind, videoOf } from "./media.ts";
import { refsOf, writeRefs } from "./refs.ts";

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

export const INDEX_MIGRATIONS: Migration[] = [{
  id: "note:12",
  sql: `
ALTER TABLE note_pages ADD COLUMN text_rowid INTEGER;
UPDATE note_pages SET text_rowid = words.rowid FROM note_text AS words WHERE note_pages.id = words.id;
ALTER TABLE note_library ADD COLUMN links_pending INTEGER NOT NULL DEFAULT 0;
`,
}];

/** What is put in each page besides words (a PDF, a video, a recording, a picture), for the small marks beside a page
 * in a list (notes-interaction.md §4.1). Part of the index, told from the page's own text when it is read; every
 * page is read once more to tell it: with no fingerprint and a size no file has, the next pass takes each page for
 * changed and reads it again. */
export const MATERIALS_MIGRATIONS: Migration[] = [{
  id: "note:19",
  sql: `
ALTER TABLE note_pages ADD COLUMN materials TEXT;
UPDATE note_pages SET fp = NULL, size = -1 WHERE file = 1;
`,
}];

/** When each page was first added (ms), for the order "by date added". The disk's own birth time is not enough: a
 * save by Zirma writes a new file, and some file systems keep none. So the first time the index sees a page is kept
 * here, by the page's path, and follows the page when it moves (follow.ts); it is not part of the index, which is read
 * again from the files. Pages indexed before this table take the earlier of their file's birth time and their first
 * change in the history (fillCreated). */
export const CREATED_MIGRATIONS: Migration[] = [{
  id: "note:13",
  sql: "CREATE TABLE note_added (id TEXT PRIMARY KEY NOT NULL, at REAL NOT NULL) STRICT;",
}];

/** Saves of one page close together by the same hand are one change in its history (autosave writes every second). */
const EDIT_WINDOW_MS = 10 * 60_000;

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

/* ── The index ── */

/** `refs`: the web addresses and conversations the page uses (refs.ts). */
interface Indexed { icon: string | null; first: string; body: string; links: Array<{ target: string; embed: boolean }>; materials: Material[]; refs: string[] }

/** The kinds, in the order they are said. */
const MATERIALS: readonly Material[] = ["pdf", "video", "audio", "image"];
/** A picture or a video put in by its address: `![](https://…)`, kept as written. */
const PICTURED = /^!\[(?:\\.|[^\\\]])*\]\(\s*(?:<([^<>\n]+)>|([^)\s>]+))/;

/** What one embedded thing is: a file of the notes by its name, or an address. Null for a page embedded in a page. */
function materialOf(name: string): Material | null {
  if (/\.pdf$/i.test(name)) return "pdf";
  if (isImageName(name)) return "image";
  return mediaKind(name);
}

function readIndexed(text: string): Indexed {
  const page = parsePage(text);
  const words = page.blocks.map((source) => readableBlock(source.block)).filter((line) => line.trim());
  const links: Indexed["links"] = [];
  const found = new Set<Material>();
  for (const { block } of page.blocks) {
    if (!("content" in block)) continue;
    for (const run of block.content) {
      if (run.t === "wiki") {
        links.push({ target: run.target, embed: !!run.embed });
        const kind = run.embed ? materialOf(linkPage(run.target)) : null;
        if (kind) found.add(kind);
      } else if (run.t === "atom") {
        const pictured = PICTURED.exec(run.raw);
        const address = pictured?.[1] ?? pictured?.[2];
        if (address) found.add(videoOf(address) ? "video" : materialOf(address.split(/[?#]/)[0]) ?? "image");
      }
    }
  }
  return {
    icon: page.front?.props.icon || null, first: (words[0] ?? "").replace(/\s+/g, " ").slice(0, 200), body: words.join("\n"), links,
    materials: MATERIALS.filter((kind) => found.has(kind)),
    refs: refsOf(page.blocks.flatMap(({ block }) => ("content" in block ? block.content : []))),
  };
}

/** When a page was added: the earlier of its file's birth time and its first change in the history, which moves
 * with the page when it is renamed or moved. */
function addedAt(world: World, file: PageFile): number {
  const first = world.db.prepare("SELECT min(at) AS at FROM note_history WHERE page = ?").get(file.id)?.at as string | null | undefined;
  const at = first ? Date.parse(first) : NaN;
  return Number.isFinite(at) && at < file.born ? at : file.born;
}

/** Keeps the full-text row addressable by rowid. FTS cannot seek to its unindexed id column. A page seen for the first
 * time is given its time added; once given, it stays (a later save writes a new file with a new birth time). */
function writeIndexed(world: World, file: PageFile, text: string | null): boolean {
  const { db } = world;
  const found = text === null ? null : readIndexed(text);
  const row = db.prepare(`INSERT INTO note_pages (id, title, parent, file, zirma, icon, first, fp, mtime, size, materials) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET title = excluded.title, parent = excluded.parent, file = excluded.file, zirma = excluded.zirma, icon = excluded.icon,
      first = excluded.first, fp = excluded.fp, mtime = excluded.mtime, size = excluded.size, materials = excluded.materials RETURNING text_rowid`)
    .get(file.id, file.title, file.parent, file.file ? 1 : 0, file.zirma ? 1 : 0, found?.icon ?? null, found?.first ?? "", text === null ? null : fingerprint(text), file.mtime, file.size,
      found?.materials.length ? found.materials.join(",") : null)!;
  if (!db.prepare("SELECT 1 FROM note_added WHERE id = ?").get(file.id)) db.prepare("INSERT INTO note_added (id, at) VALUES (?, ?)").run(file.id, addedAt(world, file));
  if (text !== null) pruneMarks(world, file.id, text);
  const textRow = row.text_rowid as number | null;
  if (found && textRow === null) {
    const inserted = db.prepare("INSERT INTO note_text (id, title, body) VALUES (?, ?, ?)").run(file.id, file.title, found.body);
    db.prepare("UPDATE note_pages SET text_rowid = ? WHERE id = ?").run(inserted.lastInsertRowid, file.id);
  } else if (found) {
    db.prepare("UPDATE note_text SET title = ?, body = ? WHERE rowid = ?").run(file.title, found.body, textRow);
  } else if (textRow !== null) {
    db.prepare("DELETE FROM note_text WHERE rowid = ?").run(textRow);
    db.prepare("UPDATE note_pages SET text_rowid = NULL WHERE id = ?").run(file.id);
  }

  writeRefs(world, file.id, found?.refs ?? []);
  const old = db.prepare("SELECT target, embed FROM note_links WHERE page = ? ORDER BY rowid").all(file.id);
  const links = found?.links ?? [];
  if (old.length === links.length && links.every((link, i) => link.target === old[i].target && Number(link.embed) === old[i].embed)) return false;
  db.prepare("DELETE FROM note_links WHERE page = ?").run(file.id);
  const insert = db.prepare("INSERT INTO note_links (page, target, embed) VALUES (?, ?, ?)");
  for (const link of links) insert.run(file.id, link.target, Number(link.embed));
  return true;
}

function dropIndexed(world: World, id: string): void {
  const row = world.db.prepare("DELETE FROM note_pages WHERE id = ? RETURNING text_rowid").get(id);
  // Its place among the pages beside it goes too: a new page by the same name later starts after them, by name.
  world.db.prepare("DELETE FROM note_order WHERE id = ?").run(id);
  world.db.prepare("DELETE FROM note_added WHERE id = ?").run(id);
  // The order chosen for the pages under it, on every device (level-orders.ts).
  world.db.prepare("DELETE FROM note_orders WHERE level = ?").run(id);
  world.db.prepare("DELETE FROM note_links WHERE page = ?").run(id);
  world.db.prepare("DELETE FROM note_refs WHERE page = ?").run(id);
  pruneMarks(world, id, null);
  if (row?.text_rowid != null) world.db.prepare("DELETE FROM note_text WHERE rowid = ?").run(row.text_rowid);
}

/** Which page a link's target names (Obsidian's rules, without guessing): a path names that page; a bare name names
 * the one page with that name, and nothing when two pages share it. Case does not matter. */
export function resolveTarget(target: string, pages: ReadonlyMap<string, string[]>, ids: ReadonlySet<string>, from?: string | null): string | null {
  const name = pageRef(target)?.path;
  if (!name) return null;
  const lower = name.toLowerCase();
  if (name.includes("/")) {
    if (ids.has(lower)) return lower;
    const ending = [...ids].filter((id) => id.endsWith(`/${lower}`));
    return ending.length === 1 ? ending[0] : null;
  }
  const named = pages.get(lower) ?? [];
  if (named.length === 1) return named[0];
  // Two pages of the same name: the one in the linking page's own folder, as Obsidian takes it; else not guessed.
  const folder = from ? (from.includes("/") ? from.slice(0, from.lastIndexOf("/")).toLowerCase() : "") : null;
  if (folder === null) return null;
  const here = named.filter((id) => (id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : "") === folder);
  return here.length === 1 ? here[0] : null;
}

/** Which page a link's target names from the page `from` (`resolveTarget`), among the pages the index holds now: the
 * page's id as it is written, or null. */
export type PageResolver = (target: string, from?: string | null) => string | null;

/** A page as a name can name it: its id (its path) and its name. */
export interface NamedPage { id: string; title: string }

export function pageResolver(world: World): PageResolver {
  return resolverOf(indexedPages(world));
}

function indexedPages(world: World): NamedPage[] {
  return world.db.prepare("SELECT id, title FROM note_pages").all().map((row) => ({ id: row.id as string, title: row.title as string }));
}

function resolverOf(pages: readonly NamedPage[]): PageResolver {
  const byLower = new Map<string, string>();
  const byName = new Map<string, string[]>();
  for (const page of pages) {
    byLower.set(page.id.toLowerCase(), page.id);
    const key = page.title.toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), page.id.toLowerCase()]);
  }
  const ids = new Set(byLower.keys());
  return (target, from) => {
    const found = resolveTarget(target, byName, ids, from);
    return found ? byLower.get(found) ?? null : null;
  };
}

/** The page a name names, as a tool or the model gives it (docs/design/notes-seams.md §3.1): the name taken apart
 * (`pageRef`: `[[path#heading|alias]]`, `![[path]]`, `path.md`, `/path`), then the page with that path, case aside, or
 * the page it was renamed or moved to since, else the one page a link by that name names (`resolveTarget`). Among
 * `pages` when given (the user's own, say), else among all. Null when there is none, or the name does not say which. */
export function pageIn(world: World, name: string, pages?: readonly NamedPage[]): string | null {
  const ref = pageRef(name);
  if (!ref) return null;
  const among = pages ?? indexedPages(world);
  const lower = ref.path.toLowerCase();
  const exact = among.find((page) => page.id.toLowerCase() === lower);
  if (exact) return exact.id;
  const moved = currentPage(world, ref.path);
  if (moved && among.some((page) => page.id === moved)) return moved;
  return resolverOf(among)(ref.path);
}

/** Where a page is now, when it was renamed or moved since (it, or a page it is under): followed through the notes'
 * history, renames taken back left out. The id itself while it is still a page; null when it is gone. */
export function currentPage(world: World, id: string): string | null {
  if (getPage(world, id)) return id;
  let now = id;
  const renames = world.db.prepare("SELECT extra FROM note_history WHERE kind = 'rename' AND undone = 0 ORDER BY at, rowid").all();
  for (const row of renames) {
    const { from, to } = JSON.parse(row.extra as string) as { from: string; to: string };
    if (now === from) now = to;
    else if (now.startsWith(`${from}/`)) now = `${to}${now.slice(from.length)}`;
  }
  return now !== id && getPage(world, now) ? now : null;
}

function resolveLinks(world: World, pages?: readonly string[]): void {
  const resolve = pageResolver(world);
  const update = world.db.prepare("UPDATE note_links SET resolved = ? WHERE rowid = ?");
  const links = pages
    ? pages.flatMap((id) => world.db.prepare("SELECT rowid, page, target, resolved FROM note_links WHERE page = ?").all(id))
    : world.db.prepare("SELECT rowid, page, target, resolved FROM note_links").all();
  for (const link of links) {
    const id = resolve(link.target as string, link.page as string);
    if (id !== link.resolved) update.run(id, link.rowid as number);
  }
}

/** Reads what changed in the library into the index: new and changed files (by time and size, then fingerprint),
 * pages gone, and pages moved (a path gone and another with the same fingerprint appearing in the same pass is a
 * move, and the page's history moves with it). Returns how many pages changed. */
export function indexLibrary(world: World, library: Library, announce = false): number {
  if (!library.exists()) throw new LibraryError("not_found", "The notes folder is not there");
  const files = library.list();
  const known = indexedFiles(world);
  const seen = new Set(files.map((file) => file.id));
  const gone = [...known.keys()].filter((id) => !seen.has(id));
  let changed = 0;
  world.tx(() => {
    const goneByFp = new Map<string, string>();
    for (const id of gone) {
      const fp = known.get(id)!.fp;
      if (fp) goneByFp.set(fp, id);
    }
    fillCreated(world, files);
    for (const file of files) {
      const was = known.get(file.id);
      if (sameTimes(file, was)) continue;
      const text = file.file ? library.read(file.id)?.text ?? null : null;
      if (was && text !== null && was.fp === fingerprint(text) && (was.file === 1) === file.file) {
        world.db.prepare("UPDATE note_pages SET mtime = ?, size = ? WHERE id = ?").run(file.mtime, file.size, file.id);
        continue;
      }
      if (!was && text !== null) {
        const movedFrom = goneByFp.get(fingerprint(text));
        if (movedFrom) {
          // Only this file is known to have moved: pages under it are matched one by one, as they are seen.
          followPage(world, { from: movedFrom, to: file.id, under: false });
          goneByFp.delete(fingerprint(text));
        }
      }
      writeIndexed(world, file, text);
      changed++;
    }
    for (const id of gone) { dropIndexed(world, id); changed++; }
    if (changed || linksPending(world)) finishLinks(world);
    // Read from the folder (another app, a sync service): devices learn of it through the event, and read again.
    if (changed && announce) recordDomainEvent(world, { kind: "note.indexed", subject: "note:library", payload: { changed } });
  });
  return changed;
}

const INDEX_SLICE_MS = 20;
const INDEX_SLICE_PAGES = 32;
const linksPending = (world: World) => world.db.prepare("SELECT links_pending FROM note_library WHERE one = 1").get()?.links_pending === 1;

function finishLinks(world: World): void {
  resolveLinks(world);
  world.db.prepare("UPDATE note_library SET links_pending = 0 WHERE links_pending = 1").run();
}

function currentFile(library: Library, id: string): PageFile | null {
  try {
    const stats = statSync(library.file(id));
    if (!stats.isFile()) return null;
    const zirma = id.startsWith(`${ZIRMA_DIR}/`);
    const parent = parentOf(id);
    return { id, title: id.split("/").pop()!, parent: zirma && parent === ZIRMA_DIR ? null : parent, file: true, zirma, mtime: stats.mtimeMs, born: bornOf(stats), size: stats.size };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

interface IndexedFile { file: number; fp: string | null; mtime: number; size: number }

function indexedFiles(world: World): Map<string, IndexedFile> {
  const rows = world.db.prepare("SELECT id, file, fp, mtime, size FROM note_pages").all() as unknown as Array<IndexedFile & { id: string }>;
  return new Map(rows.map((row) => [row.id, row]));
}

function indexStamp(world: World, id: string): IndexedFile | undefined {
  return world.db.prepare("SELECT file, fp, mtime, size FROM note_pages WHERE id = ?").get(id) as IndexedFile | undefined;
}

function sameTimes(file: PageFile, indexed?: IndexedFile): boolean {
  return !!indexed && indexed.mtime === file.mtime && indexed.size === file.size && indexed.file === Number(file.file);
}

/** Pages indexed before they had a time added are given one, once (addedAt), whether or not their file changed. */
function fillCreated(world: World, files: readonly PageFile[]): void {
  const missing = new Set(world.db.prepare("SELECT id FROM note_pages p WHERE NOT EXISTS (SELECT 1 FROM note_added a WHERE a.id = p.id)").all().map((row) => row.id as string));
  if (!missing.size) return;
  const set = world.db.prepare("INSERT INTO note_added (id, at) VALUES (?, ?)");
  for (const file of files) if (missing.has(file.id)) set.run(file.id, addedAt(world, file));
}

/** Background imports do short transactions. The dirty flag lets a later pass repair links after an interruption.
 * Moves and removals still use one pass so a lost path and its replacement can be matched before applying either. */
export async function syncLibrary(world: World, library: Library, libraryId: string, signal: AbortSignal): Promise<boolean> {
  const active = () => !signal.aborted && world.db.isOpen && world.db.prepare("SELECT library FROM note_library WHERE one = 1").get()?.library === libraryId;
  if (!active()) return false;
  if (!library.exists()) throw new LibraryError("not_found", "The notes folder is not there");
  const files = library.list();
  const known = indexedFiles(world);
  const seen = new Set(files.map((file) => file.id));
  if ([...known.keys()].some((id) => !seen.has(id))) {
    indexLibrary(world, library, true);
    return true;
  }
  world.tx(() => fillCreated(world, files));
  const todo = files.filter((file) => !sameTimes(file, known.get(file.id)));
  let changed = 0;
  let next = 0;
  while (next < todo.length) {
    if (!active()) return false;
    const end = performance.now() + INDEX_SLICE_MS;
    const stopAt = Math.min(next + INDEX_SLICE_PAGES, todo.length);
    world.tx(() => {
      let needsLinks = false;
      do {
        const listed = todo[next++];
        // A foreground operation can run between slices. Only index what is still on disk, and compare again to
        // what is indexed now, so a save in that window cannot be overwritten by the old scan.
        const disk = currentFile(library, listed.id);
        if (!disk && (listed.file || !statSync(library.folder(listed.id), { throwIfNoEntry: false })?.isDirectory())) continue;
        const file = disk ?? listed;
        const before = indexStamp(world, file.id);
        if (sameTimes(file, before)) continue;
        const text = file.file ? library.read(file.id)?.text ?? null : null;
        if (file.file && text === null) continue;
        if (before && text !== null && before.fp === fingerprint(text) && before.file === 1) {
          world.db.prepare("UPDATE note_pages SET mtime = ?, size = ? WHERE id = ?").run(file.mtime, file.size, file.id);
          continue;
        }
        if (writeIndexed(world, file, text) || !before) needsLinks = true;
        changed++;
      } while (next < stopAt && performance.now() < end);
      if (needsLinks) world.db.prepare("UPDATE note_library SET links_pending = 1 WHERE links_pending = 0").run();
    });
    if (next < todo.length) await yieldToRequests();
  }
  if (!active()) return false;
  if (changed || linksPending(world)) world.tx(() => {
    if (linksPending(world)) finishLinks(world);
    recordDomainEvent(world, { kind: "note.indexed", subject: "note:library", payload: { changed } });
  });
  return true;
}

/** Indexes named files from the watcher. Other changes need a scan to find moves and folders made or removed. */
export function tryIndexFiles(world: World, library: Library, ids: readonly string[]): number | null {
  if (!ids.length || ids.length > 50) return null;
  const files: Array<{ file: PageFile; before: IndexedFile | undefined }> = [];
  for (const id of ids) {
    const file = currentFile(library, id);
    if (!file) return null;
    const before = indexStamp(world, id);
    if (!before && file.parent && !indexStamp(world, file.parent)) return null;
    if (!sameTimes(file, before)) files.push({ file, before });
  }
  if (!files.length) return 0;
  world.tx(() => {
    const outgoing: string[] = [];
    for (const { file } of files) {
      if (writeIndexed(world, file, library.read(file.id)?.text ?? null)) outgoing.push(file.id);
    }
    if (files.some(({ before }) => !before)) resolveLinks(world);
    else if (outgoing.length) resolveLinks(world, outgoing);
    recordDomainEvent(world, { kind: "note.indexed", subject: "note:library", payload: { changed: files.length } });
  });
  return files.length;
}

export function indexFiles(world: World, library: Library, ids: readonly string[]): number {
  return tryIndexFiles(world, library, ids) ?? indexLibrary(world, library, true);
}

/** Replaces the index of one page. An existing file keeps its name, so only its own outbound links may change. */
export function indexOne(world: World, library: Library, id: string): void {
  const current = currentFile(library, id);
  if (current && indexStamp(world, id)?.file === 1) {
    if (writeIndexed(world, current, library.read(id)?.text ?? null)) resolveLinks(world, [id]);
    return;
  }
  const file = library.list().find((page) => page.id === id);
  if (!file) dropIndexed(world, id);
  else writeIndexed(world, file, file.file ? library.read(id)?.text ?? null : null);
  resolveLinks(world);
}

/* ── Reading ── */

const toPage = (row: Record<string, unknown>): NotePage => ({
  id: row.id as string, title: row.title as string, parent: (row.parent as string | null) ?? null, file: row.file === 1, zirma: row.zirma === 1,
  icon: (row.icon as string | null) ?? null, first: row.first as string, mtime: Math.round(row.mtime as number),
  created: Math.round((row.created as number | null) ?? (row.mtime as number)),
  ...(row.materials ? { materials: (row.materials as string).split(",") as Material[] } : {}),
});

export function listPages(world: World): NotePage[] {
  return world.db.prepare("SELECT p.*, o.rank AS rank, a.at AS created FROM note_pages p LEFT JOIN note_order o ON o.id = p.id LEFT JOIN note_added a ON a.id = p.id ORDER BY lower(p.title), p.id").all()
    .map((row) => ({ ...toPage(row), rank: (row.rank as number | null) ?? null }));
}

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

export function getPage(world: World, id: string): NotePage | null {
  const row = world.db.prepare("SELECT p.*, a.at AS created FROM note_pages p LEFT JOIN note_added a ON a.id = p.id WHERE p.id = ?").get(id);
  return row ? toPage(row) : null;
}

export function pageDetail(world: World, library: Library, libraryId: string, id: string): PageDetail {
  const page = getPage(world, id);
  const read = library.read(id);
  if (!page && !read) throw new LibraryError("not_found", `No page ${id}`);
  const mentions = world.db.prepare(`SELECT DISTINCT p.* FROM note_links l JOIN note_pages p ON p.id = l.page WHERE l.resolved = ? AND l.page != ? ORDER BY p.zirma, lower(p.title)`)
    .all(id, id).map(toPage);
  return {
    ...(page ?? { id, title: id.split("/").pop()!, parent: parentOf(id), file: !!read, zirma: id.startsWith(`${ZIRMA_DIR}/`), icon: null, first: "", mtime: read?.mtime ?? 0, created: read?.mtime ?? 0 }),
    library: libraryId,
    text: read?.text ?? "",
    fp: read?.fp ?? null,
    mentions,
    marks: marksOf(world, id),
  };
}

/* ── Searching ── */

/** A full-text table made with the trigram tokenizer, as `searchText` searches it: the columns its words are in,
 * bm25's weight for every column in order (unindexed ones too), the column whose words are counted when bm25 cannot
 * rank, and `title`, the column that names a row, when it has one. */
export interface TextTable { name: string; columns: readonly string[]; weights: readonly number[]; body: string; title?: string }

/** Pages' titles and words (note_text). */
const PAGE_TEXT: TextTable = { name: "note_text", columns: ["title", "body"], weights: [0, 4, 1], body: "body", title: "title" };

/** Up to eight words, as typed; the same word twice is one. */
function queryWords(query: string): string[] {
  const words = new Map<string, string>();
  for (const word of query.trim().split(/\s+/)) if (word && !words.has(asciiLower(word))) words.set(asciiLower(word), word);
  return [...words.values()].slice(0, 8);
}

/** Lower case as SQLite's lower() has it (ASCII only), so words compared in SQL agree with what is asked. */
const asciiLower = (text: string) => text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
/** Long enough for the trigram index; shorter words ("会议") are a plain match (research 3.4: trigrams cannot find them). */
const indexed = (word: string) => [...word].length >= 3;
const phrase = (word: string) => `"${word.replace(/"/g, '""')}"`;
const likeOf = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

type Param = string | number;
interface Part { sql: string; params: Param[] }

/**
 * The rows of a full-text table that have the query's words, best first, at most `limit`. They are put in order
 * before the limit, so the best are never left out: rows named by the whole query first, then rows with more of the
 * words in their name, then by bm25 (by how often the words occur when every word is too short for the index).
 * Every word must be found; with `some`, when no row has them all, rows with any of them are given instead, those
 * with more of the words first, and `all` says so. Null for a query with no words.
 */
export function searchText(world: World, table: TextTable, query: string, options: { select: string; where?: Part; limit: number; some?: boolean }): { rows: Array<Record<string, unknown>>; words: string[]; all: boolean } | null {
  const words = queryWords(query);
  if (!words.length) return null;
  const lower = words.map(asciiLower);
  const { name, columns, title, body } = table;
  const like = (word: string): Part => ({ sql: `(${columns.map((column) => `${column} LIKE ? ESCAPE '\\'`).join(" OR ")})`, params: columns.map(() => likeOf(word)) });
  // Named by the whole query, then more of the words in the name.
  const named: Part = title
    ? { sql: `lower(${title}) = ? DESC, ${lower.map(() => `(instr(lower(${title}), ?) > 0)`).join(" + ")} DESC, `, params: [lower.join(" "), ...lower] }
    : { sql: "", params: [] };
  const often: Part = { sql: `${lower.map((word) => `(length(lower(${body})) - length(replace(lower(${body}), ?, ''))) / ${[...word].length}.0`).join(" + ")} DESC`, params: lower };
  const tail = `${title ? `lower(${title}), ` : ""}${name}.rowid LIMIT ?`;
  const run = (sql: string, params: Param[]) => world.db.prepare(sql).all(...params, options.limit) as Array<Record<string, unknown>>;

  // Every word: the long ones as one query of the index, so bm25 can rank by them; the short ones matched plainly.
  const long = words.filter(indexed);
  const where: Part[] = [
    ...(long.length ? [{ sql: `${name} MATCH ?`, params: [long.map(phrase).join(" AND ")] }] : []),
    ...words.filter((word) => !indexed(word)).map(like),
    ...(options.where ? [options.where] : []),
  ];
  const rank: Part = long.length ? { sql: `bm25(${name}, ${table.weights.join(", ")})`, params: [] } : often;
  const rows = run(`SELECT ${options.select} FROM ${name} WHERE ${where.map((one) => one.sql).join(" AND ")} ORDER BY ${named.sql}${rank.sql}, ${tail}`,
    [...where.flatMap((one) => one.params), ...named.params, ...rank.params]);
  if (rows.length || !options.some || words.length < 2) return { rows, words, all: true };

  // Any word: each found on its own, rows counted by how many of the words they have.
  const each: Part[] = words.map((word) => {
    const found = indexed(word) ? { sql: `${name} MATCH ?`, params: [phrase(word)] } : like(word);
    return { sql: `SELECT rowid AS r FROM ${name} WHERE ${found.sql}`, params: found.params };
  });
  const some = run(`WITH hit AS (${each.map((one) => one.sql).join(" UNION ALL ")}), seen AS (SELECT r, count(*) AS n FROM hit GROUP BY r)
    SELECT ${options.select} FROM seen JOIN ${name} ON ${name}.rowid = seen.r${options.where ? ` WHERE ${options.where.sql}` : ""}
    ORDER BY seen.n DESC, ${named.sql}${often.sql}, ${tail}`,
  [...each.flatMap((one) => one.params), ...(options.where?.params ?? []), ...named.params, ...often.params]);
  return { rows: some, words, all: false };
}

/** The line of a text with the most of the words, for showing where they were found; "" when none has any. */
export function bestLine(text: string, words: readonly string[]): string {
  const lower = words.map((word) => word.toLowerCase());
  let best = "", most = 0;
  for (const line of text.split("\n")) {
    const said = line.toLowerCase();
    const n = lower.filter((word) => said.includes(word)).length;
    if (n > most) { best = line; most = n; }
    if (most === lower.length) break;
  }
  return best.trim();
}

/** Words searched for in the titles and words of pages, the best first (`searchText`); within `pages` when given. */
export function searchPages(world: World, query: string, options: { limit?: number; pages?: ReadonlySet<string>; some?: boolean } = {}): SearchHit[] {
  const found = searchText(world, PAGE_TEXT, query, {
    select: "id, title, body", limit: options.limit ?? 20, some: options.some,
    where: options.pages ? { sql: "id IN (SELECT value FROM json_each(?))", params: [JSON.stringify([...options.pages])] } : undefined,
  });
  if (!found) return [];
  return found.rows.map((row) => ({
    id: row.id as string, title: row.title as string, line: bestLine(row.body as string, found.words).slice(0, 240), ...(found.all ? {} : { some: true as const }),
  }));
}

/* ── Writing ── */

export type SaveAnswer =
  /** `entry`: the page's history entry the save went into, when it was asked to stand alone (a change said yes to). */
  | { ok: true; fp: string; entry?: string | null }
  | { ok: false; reason: "library" }
  | { ok: false; reason: "changed"; current: { text: string; fp: string } | null }
  | { ok: false; reason: "zirma" };

/** Zirma's layer is written by Zirma's own task, never by a save from the editor (notes-two-layers.md 4.4: the
 * boundary is the library service's, by path). */

/**
 * A save from the editor (research 3.4): refused when it was made in another library, refused when the file is not
 * the version it was made from or another app wrote it in the very instant (the answer carries the file as it is
 * now, which the editor merges with its own and saves again), else written, read into the index, and kept in the
 * page's history, all as one.
 */
export function savePage(world: World, library: Library, libraryId: string, input: { library: string; id: string; base: string | null; text: string }, history?: { summary: string; extra?: Record<string, unknown>; actor?: "user" | AssistantActor }): SaveAnswer {
  if (input.library !== libraryId) return { ok: false, reason: "library" };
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

/** Whether a page's words are none at all: nothing but its properties and white space. */
const bodyIsEmpty = (text: string) => !text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/, "").trim();

/** One change to a page's words in its history. The user's saves close together are one change; Zirma's each stand
 * alone, so each can be taken back by itself, and each is recorded with where it came from (marks.ts; `from` when that
 * is not the turn acting now). Returns the entry's id. */
export function recordEdit(world: World, page: string, before: string, after: string, actor: "user" | AssistantActor, summary = "", extra?: Record<string, unknown>, from?: WrittenFrom): string | null {
  if (before === after) return null;
  const now = new Date();
  const last = world.db.prepare("SELECT * FROM note_history WHERE page = ? ORDER BY at DESC, rowid DESC LIMIT 1").get(page);
  if (actor === "user" && !summary && !extra && last && !last.summary && !last.extra && last.kind === "edit" && last.actor === actor && !last.undone && last.after === before && now.getTime() - Date.parse(last.at as string) < EDIT_WINDOW_MS) {
    world.db.prepare("UPDATE note_history SET after = ?, at = ? WHERE id = ?").run(after, now.toISOString(), last.id as string);
    return last.id as string;
  }
  const id = newId();
  world.db.prepare("INSERT INTO note_history (id, page, at, actor, kind, summary, before, after, extra) VALUES (?, ?, ?, ?, 'edit', ?, ?, ?, ?)")
    .run(id, page, now.toISOString(), actor, summary, before, after, extra ? JSON.stringify(extra) : null);
  if (actor === ASSISTANT_ACTOR) zirmaWrote(world, { page, entry: id, before, after, from });
  // Zirma's change says which entry it is and what it was, so the page it was made from can say so and offer to take
  // it back (notes-agent.md §3.3: 「Zirma 起草了这一页 · 撤回」 when the page had no words before).
  const said = actor === ASSISTANT_ACTOR ? { entry: id, summary, ...(bodyIsEmpty(before) ? { drafted: true } : {}) } : {};
  recordDomainEvent(world, { kind: "note.edited", subject: `note:${page}`, actor, payload: { page, ...said } });
  return id;
}

export function recordStep(world: World, page: string, kind: "create" | "rename" | "delete" | "links" | "adopt", extra: Record<string, unknown>, texts: { before?: string; after?: string } = {}, actor: "user" | AssistantActor = "user", from?: WrittenFrom): string {
  const id = newId();
  world.db.prepare("INSERT INTO note_history (id, page, at, actor, kind, before, after, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, page, new Date().toISOString(), actor, kind, texts.before ?? null, texts.after ?? null, JSON.stringify(extra));
  // Zirma's words in a new page are its writing; its other steps (a rename) only say which turn took them.
  if (actor === ASSISTANT_ACTOR) zirmaWrote(world, { page, entry: id, before: texts.before ?? null, after: kind === "create" ? texts.after ?? null : null, from });
  recordDomainEvent(world, { kind: `note.${kind === "links" ? "links_updated" : kind === "create" ? "created" : kind === "rename" ? "renamed" : kind === "adopt" ? "adopted" : "deleted"}`, subject: `note:${page}`, actor, payload: { page, ...extra } });
  return id;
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

/** Pages whose links name `id` change those links to `to` (notes.md 4.4 #5): only links that would no longer find
 * the page. Each page is one save with its own fingerprint; a page that is being changed elsewhere is skipped and
 * reported, never written over. */
function linkingPages(world: World, id: string): string[] {
  return world.db.prepare("SELECT DISTINCT page FROM note_links WHERE resolved = ?").all(id).map((row) => row.page as string);
}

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
export function discardPage(world: World, library: Library, id: string): { ok: true } | { ok: false; reason: "changed" | "gone" } {
  if (inZirma(id)) return { ok: false, reason: "changed" };
  const rows = world.db.prepare("SELECT * FROM note_history WHERE page = ?").all(id);
  const read = library.read(id);
  if (!read) return { ok: false, reason: "gone" };
  const made = rows.length === 1 && rows[0].kind === "create" && rows[0].undone === 0 ? rows[0] : null;
  if (!made || made.after !== read.text || library.list().some((page) => page.parent === id)) return { ok: false, reason: "changed" };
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

/* ── History ── */

/** The lines one change took out and put in, for showing (a short line diff of the two versions). */
export function changedLines(before: string, after: string, most = 12): Array<{ k: "add" | "del"; text: string }> {
  const a = before.split(/\r?\n/), b = after.split(/\r?\n/);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const out: Array<{ k: "add" | "del"; text: string }> = [];
  for (const line of a.slice(head, a.length - tail)) if (line.trim()) out.push({ k: "del", text: line });
  for (const line of b.slice(head, b.length - tail)) if (line.trim()) out.push({ k: "add", text: line });
  return out.slice(0, most);
}

export function listHistory(world: World, page: string, most = 50): HistoryEntry[] {
  return world.db.prepare("SELECT * FROM note_history WHERE page = ? ORDER BY at DESC, rowid DESC LIMIT ?").all(page, most).map((row) => ({
    id: row.id as string, page: row.page as string, at: row.at as string, actor: row.actor as "user" | AssistantActor, kind: row.kind as HistoryEntry["kind"],
    summary: row.summary as string, undone: row.undone === 1,
    lines: row.kind === "edit" || row.kind === "links" ? changedLines((row.before as string | null) ?? "", (row.after as string | null) ?? "") : [],
    extra: row.extra ? JSON.parse(row.extra as string) : {},
    // Undo needs the texts; past the time they are kept, an entry is only a record.
    undoable: row.kind === "edit" || row.kind === "links" || row.kind === "create" || row.kind === "adopt" ? row.before !== null || row.after !== null : true,
    ...(row.actor === ASSISTANT_ACTOR ? { run: (row.run_id as string | null) ?? null, conversation: (row.conversation_id as string | null) ?? null } : {}),
  }));
}

/** `to` in `current` swapped back to `from`: the whole file when it is still exactly `to`, else just the lines the
 * change touched, when they are still there, once. Null when they are not: the page changed there since. */
export function swapBack(current: string, from: string, to: string): string | null {
  if (current === to) return from;
  let head = 0;
  while (head < from.length && head < to.length && from[head] === to[head]) head++;
  let tail = 0;
  while (tail < from.length - head && tail < to.length - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
  // Whole lines, with one line of context on each side so a pure insertion or removal has something to find.
  let start = to.lastIndexOf("\n", head - 1);
  start = start <= 0 ? 0 : to.lastIndexOf("\n", start - 1) + 1;
  const toEnd = to.length - tail;
  let end = to.indexOf("\n", toEnd);
  end = end === -1 ? to.length : to.indexOf("\n", end + 1) === -1 ? to.length : to.indexOf("\n", end + 1);
  const fromEnd = from.length - (to.length - end);
  const toPart = to.slice(start, end), fromPart = from.slice(start, fromEnd);
  if (!toPart) return null;
  const at = current.indexOf(toPart);
  if (at === -1 || current.indexOf(toPart, at + 1) !== -1) return null;
  return current.slice(0, at) + fromPart + current.slice(at + toPart.length);
}

export type UndoAnswer = { ok: true } | { ok: false; reason: "changed" | "gone" | "exists" | "not_undoable" };

/** Takes one change back, or puts it back again (`redo`). Only the lines it changed are touched, and only while they
 * are still as it left them (notes-two-layers.md 4.6). */
export function flipHistory(world: World, library: Library, entryId: string, redo = false): UndoAnswer {
  const row = world.db.prepare("SELECT * FROM note_history WHERE id = ?").get(entryId);
  if (!row) throw new LibraryError("not_found", "No such change");
  if ((row.undone === 1) !== redo) return { ok: true };
  const page = row.page as string;
  const extra = row.extra ? JSON.parse(row.extra as string) as Record<string, string> : {};
  const before = row.before as string | null, after = row.after as string | null;
  const mark = () => world.tx(() => {
    world.db.prepare("UPDATE note_history SET undone = ? WHERE id = ?").run(redo ? 0 : 1, entryId);
    recordDomainEvent(world, { kind: redo ? "note.redone" : "note.undone", subject: `note:${page}`, payload: { entry: entryId, page } });
  });
  try {
    switch (row.kind) {
      case "edit": case "links": {
        if (before === null || after === null) return { ok: false, reason: "not_undoable" };
        const read = library.read(page);
        if (!read) return { ok: false, reason: "gone" };
        const next = redo ? swapBack(read.text, after, before) : swapBack(read.text, before, after);
        if (next === null) return { ok: false, reason: "changed" };
        // The file is written with the rest of it, or not at all (writes.ts): another app's write in the same moment
        // stays and the change is said not to fit, instead of going in unrecorded.
        const written = world.tx(() => {
          const saved = pageWrites(world, library).save(page, read.fp, next);
          if ("left" in saved) return null;
          const fp = saved.written;
          indexOne(world, library, page);
          if (redo) markAgain(world, row);
          if (inZirma(page)) {
            noteKept(world, page, next, fp);
            const store = { ...extra } as Record<string, unknown>;
            // A line the user removed and then put back is no longer one they said no to; removed again, it is.
            if (typeof store.words === "string") {
              if (!redo && typeof store.reject === "number") { removeReject(world, store.reject); delete store.reject; }
              if (redo) store.reject = addReject(world, page, store.words, (store.sources as string[] | undefined) ?? []);
            }
            // Zirma's change taken back: what it added is not added again (notes-two-layers.md 4.6).
            if (row.actor === ASSISTANT_ACTOR) {
              if (!redo) store.rejects = addedLines(before, after).map((line) => addReject(world, page, line.words, line.sources));
              else { for (const reject of (store.rejects as number[] | undefined) ?? []) removeReject(world, reject); delete store.rejects; }
            }
            world.db.prepare("UPDATE note_history SET extra = ? WHERE id = ?").run(JSON.stringify(store), entryId);
          }
          mark();
          return fp;
        });
        return written === null ? { ok: false, reason: "changed" } : { ok: true };
      }
      case "create": {
        if (!redo) {
          const read = library.read(page);
          if (!read) return { ok: false, reason: "gone" };
          if (after !== null && read.text !== after) return { ok: false, reason: "changed" };
          world.tx(() => {
            const place = pageWrites(world, library).trash(page);
            world.db.prepare("UPDATE note_history SET extra = ? WHERE id = ?").run(JSON.stringify({ ...extra, place }), entryId);
            indexLibrary(world, library);
            if (inZirma(page)) addSkip(world, page.split("/").pop()!, "deleted");
            mark();
          });
        } else {
          if (!extra.place) return { ok: false, reason: "gone" };
          world.tx(() => {
            pageWrites(world, library).restore(page, extra.place);
            indexLibrary(world, library);
            if (inZirma(page)) removeSkip(world, page.split("/").pop()!);
            mark();
          });
        }
        return { ok: true };
      }
      case "delete": {
        world.tx(() => {
          const writes = pageWrites(world, library);
          if (!redo) writes.restore(page, extra.place);
          else world.db.prepare("UPDATE note_history SET extra = ? WHERE id = ?").run(JSON.stringify({ ...extra, place: writes.trash(page) }), entryId);
          indexLibrary(world, library);
          if (extra.skip) { if (redo) addSkip(world, extra.skip, "deleted"); else removeSkip(world, extra.skip); }
          mark();
        });
        return { ok: true };
      }
      case "rename": {
        const [now, back] = redo ? [extra.from, extra.to] : [extra.to, extra.from];
        world.tx(() => {
          pageWrites(world, library).move(now, back);
          followPage(world, { from: now, to: back, under: true });
          indexLibrary(world, library);
          mark();
        });
        return { ok: true };
      }
      case "adopt": {
        // Taking a page of Zirma's back to Zirma: the file goes back to its place and its words to Zirma's, while
        // the user's copy is still exactly as it was taken. Doing it again takes it once more.
        const [here, there, now, back] = redo ? [extra.from, extra.to, before, after] : [extra.to, extra.from, after, before];
        if (now === null || back === null) return { ok: false, reason: "not_undoable" };
        const read = library.read(here);
        if (!read) return { ok: false, reason: "gone" };
        if (read.text !== now) return { ok: false, reason: "changed" };
        if (library.read(there)) return { ok: false, reason: "exists" };
        world.tx(() => {
          const writes = pageWrites(world, library);
          writes.create(there, back);
          writes.remove(here);
          followPage(world, { from: here, to: there, under: false });
          if (redo) addSkip(world, extra.from.split("/").pop()!, "adopted");
          else { noteKept(world, there, back, fingerprint(back)); removeSkip(world, extra.from.split("/").pop()!); }
          indexLibrary(world, library);
          mark();
        });
        return { ok: true };
      }
    }
  } catch (error) {
    if (error instanceof LibraryError) return { ok: false, reason: error.code === "exists" ? "exists" : error.code === "not_found" ? "gone" : "changed" };
    throw error;
  }
  return { ok: false, reason: "not_undoable" };
}

/** When something went to the trash, from the name `trash` gave its folder there (`.trash/2026-12-05T10-11-12-123Z …`). */
function trashedAt(place: string): string | null {
  const found = /(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3})Z/.exec(place);
  return found ? `${found[1]}:${found[2]}:${found[3]}.${found[4]}Z` : null;
}

/** The pages in the trash that can be put back, the last to go there first: those still in it. */
export function deletedPages(world: World, library: Library, most = 50): DeletedPage[] {
  const rows = world.db.prepare(`SELECT id, page, at, kind, extra FROM note_history
    WHERE ((kind = 'delete' AND undone = 0) OR (kind = 'create' AND undone = 1)) AND json_extract(extra, '$.place') IS NOT NULL`).all();
  const out: DeletedPage[] = [];
  for (const row of rows) {
    const place = JSON.parse(row.extra as string).place as string;
    if (!library.inTrash(place)) continue;
    const page = row.page as string;
    out.push({ entry: row.id as string, page, title: page.split("/").pop()!, when: trashedAt(place) ?? (row.at as string), redo: row.kind === "create", zirma: inZirma(page) });
  }
  return out.sort((a, b) => b.when.localeCompare(a.when)).slice(0, most);
}

/** Undo texts older than `days` are let go: the entry stays as a record (notes-two-layers.md §9 #3). */
export function pruneHistory(world: World, days = 30): void {
  const before = new Date(Date.now() - days * 86_400_000).toISOString();
  world.tx((db) => db.prepare("UPDATE note_history SET before = NULL, after = NULL WHERE at < ? AND (before IS NOT NULL OR after IS NOT NULL)").run(before));
}

/* ── For Zirma's tools ── */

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

/** The history entries changes said yes to went into, by the mark each was proposed with: what the page offers to
 * take back after a yes. An entry names the one step it carried out (`proposal`: applyEdit) or every step it did in
 * one write (`proposals`: lines brought to a page together, offer.ts), so several marks may give the same entry.
 * Null for a step that wrote nothing: not applied (yet), or what it would bring was already on the page. */
export function appliedEntries(world: World, marks: readonly string[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  const find = world.db.prepare(`SELECT id FROM note_history WHERE json_extract(extra, '$.proposal') = ?
    OR EXISTS (SELECT 1 FROM json_each(note_history.extra, '$.proposals') WHERE value = ?) ORDER BY at DESC, rowid DESC LIMIT 1`);
  for (const mark of new Set(marks)) out[mark] = (find.get(mark, mark)?.id as string | undefined) ?? null;
  return out;
}

export type { ParsedPage };
export { idOf };

/* ── To-dos and the todo list ── */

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
  const body = parsed.body.slice(0, at) + (checked ? "[x]" : "[ ]") + parsed.body.slice(at + 3);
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

