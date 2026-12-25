/** The index of the library: what each page's file says that the lists, links and search need (its name, icon, first
 * line, words, links, the addresses it uses, what is put in it), read from the files and read back from here, and the
 * page a name names (notes.md 4.3; notes-seams.md §3.1). The files are the truth: every table here can be dropped and
 * built again from them. */
import { statSync } from "node:fs";
import { setImmediate as yieldToRequests } from "node:timers/promises";
import { recordDomainEvent, type Migration, type World } from "@zirma/module-kit";
import { isImageName, linkPage, pageRef, parsePage, readableBlock } from "./markdown/index.ts";
import { bornOf, fingerprint, type Library, LibraryError, parentOf, ZIRMA_DIR, type PageFile } from "./library.ts";
import type { Material, NotePage, PageDetail } from "./types.ts";
import { followPage } from "./follow.ts";
import { marksOf, pruneMarks } from "./marks.ts";
import { mediaKind, videoOf } from "./media.ts";
import { refsOf, writeRefs } from "./refs.ts";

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

/* ── Reading the files into it ── */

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
  // Its place among the pages beside it goes too: a new page by the same name later starts after them, by name. One
  // that went to the trash gets these back when it is put back (trash.ts `Places`).
  world.db.prepare("DELETE FROM note_order WHERE id = ?").run(id);
  world.db.prepare("DELETE FROM note_added WHERE id = ?").run(id);
  // The order chosen for the pages under it, on every device (level-orders.ts).
  world.db.prepare("DELETE FROM note_orders WHERE level = ?").run(id);
  world.db.prepare("DELETE FROM note_links WHERE page = ?").run(id);
  world.db.prepare("DELETE FROM note_refs WHERE page = ?").run(id);
  pruneMarks(world, id, null);
  if (row?.text_rowid != null) world.db.prepare("DELETE FROM note_text WHERE rowid = ?").run(row.text_rowid);
}

/* ── Which page a name names ── */

/** Which page a link's target names (Obsidian's rules, without guessing): a path names that page; a bare name names
 * the one page with that name, and nothing when two pages share it. Case does not matter. */
export function resolveTarget(target: string, pages: ReadonlyMap<string, string[]>, ids: ReadonlySet<string>, from?: string | null): string | null {
  const name = pageRef(target)?.path;
  return name ? resolvePath(name, pages, ids, from) : null;
}

/** The same for a name already taken apart: whatever marks are left in it are the page's own (`C# 入门`). */
function resolvePath(name: string, pages: ReadonlyMap<string, string[]>, ids: ReadonlySet<string>, from?: string | null): string | null {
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

/** The same for a path or a name taken as it is (`resolvePath`): one with a link's own marks in it. */
export function pathResolver(world: World): PageResolver {
  return resolverOf(indexedPages(world), resolvePath);
}

function indexedPages(world: World): NamedPage[] {
  return world.db.prepare("SELECT id, title FROM note_pages").all().map((row) => ({ id: row.id as string, title: row.title as string }));
}

function resolverOf(pages: readonly NamedPage[], resolve = resolveTarget): PageResolver {
  const byLower = new Map<string, string>();
  const byName = new Map<string, string[]>();
  for (const page of pages) {
    byLower.set(page.id.toLowerCase(), page.id);
    const key = page.title.toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), page.id.toLowerCase()]);
  }
  const ids = new Set(byLower.keys());
  return (target, from) => {
    const found = resolve(target, byName, ids, from);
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

/* ── Keeping it up to date ── */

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

/* ── Reading it back ── */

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
