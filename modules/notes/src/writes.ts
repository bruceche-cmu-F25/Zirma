/** The one place the notes change page files (docs/design/notes-seams.md §3.2): save, make, trash, put back, move,
 * set aside and remove, each inside a world transaction, each knowing how to go back when that transaction is rolled
 * back, so a step that fails halfway never leaves the files apart from the history and the index. `Library` only
 * reads; the files themselves change here and nowhere else.
 *
 * Another app writing a page in the very instant a save swaps it in is the one race the disk leaves (research 3.4
 * rule 5). There is one answer to it (notes-seams.md §9 #1): the other app's version stays in the file, and this save
 * counts as not written. The editor merges and saves again; a write of Zirma's fails like any write of a page changed
 * elsewhere. */
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { acceptingProposal, getProposal, operatorLog, ProposalStateError, type World } from "@zirma/module-kit";
import { fingerprint, LibraryError, TRASH_DIR, VERSIONS_DIR, type Library } from "./library.ts";

/** A page's text and its fingerprint, as the file holds it now. */
type Held = { text: string; fp: string };

/** What a save did: written (the new fingerprint), or not, and then what the file holds now (null: no file). */
export type Saved = { written: string } | { left: Held | null };

export interface PageWrites {
  /** Writes the page if its file is still the version `base` names (null: no file yet). Written: its new fingerprint.
   * Not written, because the file changed since it was read or another app wrote it in the very instant: what the
   * file holds now, which this save never replaces (null: there is no file). */
  save(page: string, base: string | null, text: string): Saved;
  /** A new page's file; refused (`exists`) when the name is taken. Rolled back: removed while it is as written. */
  create(page: string, text: string): void;
  /** Moves a page and the pages under it (`pageOnly`: the page alone) to the trash; answers where. Rolled back: put
   * back. */
  trash(page: string, options?: { pageOnly?: boolean }): string;
  /** Puts back what the trash holds at `place`. Rolled back: into the same place again. */
  restore(page: string, place: string): void;
  /** Renames or moves a page with its folder of pages. Rolled back: moved back, unless the page changed meanwhile. */
  move(from: string, to: string): void;
  /** Moves a page's file aside into `.trash/.versions/`, kept but no longer a page; answers where. Rolled back: put
   * back while nothing took its place. */
  setAside(page: string): string;
  /** Removes a page's file that holds nothing worth keeping, and its folder if empty. Rolled back: written again. */
  remove(page: string): void;
}

/** The writes of one transaction. Only inside `world.tx`: anywhere else it throws, so no page file changes apart
 * from the rest of what a step does. */
export function pageWrites(world: World, library: Library): PageWrites {
  if (!world.inTx()) throw new Error("Page files are written inside a world transaction");
  const files = new PageFiles(library);
  /** `action` when the transaction rolls back; it may find the page changed since, and then leaves it. */
  const onRollback = (page: string, action: () => boolean) => world.onRollback(() => {
    try {
      if (action()) return;
      operatorLog(`notes: [[${page}]] changed again before the rollback; left as it is`);
    } catch (error) {
      operatorLog(`notes: could not put [[${page}]] back during the rollback: ${String(error)}`);
    }
  });
  return {
    save(page, base, text) {
      const proposal = acceptingProposal();
      const pending = proposal && base !== null && world.path !== ":memory:"
        ? prepareEdit(world, library, proposal, page, fingerprint(text)) : null;
      const swap = files.swap(page, base, text, pending);
      if ("refused" in swap) return { left: swap.refused };
      if ("displaced" in swap) return { left: swap.displaced };
      const { written, was } = swap;
      if (!pending) onRollback(page, () => (was === null ? files.removeIfHeld(page, written) : "written" in files.swap(page, written, was)));
      return { written };
    },
    create(page, text) {
      if (existsSync(library.file(page)) || existsSync(library.folder(page))) throw new LibraryError("exists", `A page is already called ${titleOf(page)}`);
      const swap = files.swap(page, null, text);
      if (!("written" in swap)) throw new LibraryError("exists", `A page is already called ${titleOf(page)}`);
      onRollback(page, () => files.removeIfHeld(page, swap.written));
    },
    trash(page, options = {}) {
      const place = files.trash(page, options);
      onRollback(page, () => {
        if (existsSync(library.file(page)) || existsSync(library.folder(page))) return false;
        files.restore(page, place);
        return true;
      });
      return place;
    },
    restore(page, place) {
      files.restore(page, place);
      onRollback(page, () => { files.trash(page, {}, place); return true; });
    },
    move(from, to) {
      const before = library.read(from)?.fp;
      const folder = files.folderId(from);
      files.move(from, to);
      onRollback(to, () => {
        // A page changed since, or a folder another app put in its place, is not moved back over: both are kept.
        if (library.read(to)?.fp !== before || files.folderId(to) !== folder) return false;
        files.move(to, from);
        return true;
      });
    },
    setAside(page) {
      const aside = files.setAside(page);
      onRollback(page, () => {
        if (existsSync(library.file(page))) return false;
        renameSync(join(library.root, aside), library.file(page));
        return true;
      });
      return aside;
    },
    remove(page) {
      const read = library.read(page);
      files.remove(page);
      if (read) onRollback(page, () => "written" in files.swap(page, null, read.text));
    },
  };
}

const titleOf = (id: string) => id.slice(id.lastIndexOf("/") + 1);

/** The files themselves, with nothing kept for a rollback: only `pageWrites` uses these. */
class PageFiles {
  private readonly library: Library;
  constructor(library: Library) {
    this.library = library;
  }

  /**
   * The new text into the page's file if the file is still the version `base` names (null: no file yet). It goes to
   * a temporary file first and is renamed into place, so nobody reads half a page; the file it replaces is moved aside
   * first and compared once more. If that file was not `base` (another app wrote it in the instant), it goes back in
   * place of ours: `displaced`. `was`: the text a write replaced (null: there was no file).
   */
  swap(id: string, base: string | null, text: string, pending: PendingFiles | null = null): { written: string; was: string | null } | { refused: Held | null } | { displaced: Held | null } {
    const path = this.library.file(id);
    const current = this.library.read(id);
    if ((base === null && current) || (base !== null && current?.fp !== base)) return { refused: current ? { text: current.text, fp: current.fp } : null };
    mkdirSync(dirname(path), { recursive: true });
    const temporary = pending?.temporary ?? join(dirname(path), `.${randomBytes(6).toString("hex")}.zirma-saving`);
    let aside: string | null = null;
    try {
      writeFileSync(temporary, text, { flush: !!pending });
      this.library.beforeSwap?.(id);
      if (existsSync(path)) {
        aside = pending?.original ?? this.versionPath(id);
        mkdirSync(dirname(aside), { recursive: true });
        renameSync(path, aside);
      }
    } catch (error) {
      // Not written (the disk is full): the page is as it was, and a save tried again and again leaves no half file
      // each time. A prepared one is its record's to clear (`prepareEdit`).
      if (!pending) rmSync(temporary, { force: true });
      throw error;
    }
    renameSync(temporary, path);
    const written = fingerprint(text);
    if (aside) {
      const was = readFileSync(aside, "utf8");
      if (fingerprint(was) !== base) {
        renameSync(aside, path);
        return { displaced: { text: was, fp: fingerprint(was) } };
      }
      if (!pending) unlinkSync(aside);
      return { written, was };
    }
    // The file was there when read and is gone now: another app removed it in the instant, and that stays so.
    if (base !== null) {
      unlinkSync(path);
      return { displaced: null };
    }
    return { written, was: null };
  }

  /** Removes the page's file while it still holds `fp`. */
  removeIfHeld(id: string, fp: string): boolean {
    if (this.library.read(id)?.fp !== fp) return false;
    this.remove(id);
    return true;
  }

  /** Moves a page (its file and its folder of sub-pages) to a new id: a rename, a move, or both. If the second of the
   * two moves fails, the first is undone, so a page is never left half moved. */
  move(from: string, to: string): void {
    if (from === to) return;
    if (to.startsWith(`${from}/`)) throw new LibraryError("bad_name", "A page cannot go inside itself");
    const file = this.library.file(from), folder = this.library.folder(from);
    const hasFile = existsSync(file), hasFolder = existsSync(folder) && lstatSync(folder).isDirectory();
    if (!hasFile && !hasFolder) throw new LibraryError("not_found", `No page ${from}`);
    const toFile = this.library.file(to), toFolder = this.library.folder(to);
    // The same name in another case is the same page on macOS: renaming to it is allowed.
    const sameIgnoringCase = from.toLowerCase() === to.toLowerCase();
    // Even case-only changes must not overwrite a different entry on a case-sensitive volume.
    const taken = (source: string, target: string) => existsSync(target) &&
      (!sameIgnoringCase || !existsSync(source) || realpathSync(source) !== realpathSync(target));
    if (taken(file, toFile) || taken(folder, toFolder)) throw new LibraryError("exists", `A page is already called ${titleOf(to)}`);
    mkdirSync(dirname(toFile), { recursive: true });
    if (hasFile) renameSync(file, toFile);
    if (hasFolder) {
      try { renameSync(folder, toFolder); } catch (error) {
        if (hasFile) renameSync(toFile, file);
        throw error;
      }
    }
  }

  /** What tells a page's folder apart from another under the same name (one another app put in its place). */
  folderId(id: string): string | null {
    const stat = lstatSync(this.library.folder(id), { throwIfNoEntry: false, bigint: true });
    return stat ? `${stat.dev}:${stat.ino}` : null;
  }

  /** Moves a page and its sub-pages into `.trash/<when>/` (or `place`, to put back what was taken out of it). */
  trash(id: string, options: { pageOnly?: boolean } = {}, place = join(TRASH_DIR, `${new Date().toISOString().replace(/[:.]/g, "-")} ${randomBytes(3).toString("hex")}`)): string {
    const into = join(this.library.root, place);
    const file = this.library.file(id), folder = this.library.folder(id);
    const hasFile = existsSync(file), hasFolder = existsSync(folder);
    if (!hasFile && (!hasFolder || options.pageOnly)) throw new LibraryError("not_found", `No page ${id}`);
    // Page-only undo leaves descendants in place. Removing an empty folder also keeps the normal restore path usable.
    if (options.pageOnly && hasFolder) rmdirSync(folder);
    mkdirSync(into, { recursive: true });
    const name = titleOf(id);
    if (hasFile) renameSync(file, join(into, `${name}.md`));
    if (hasFolder && !options.pageOnly) renameSync(folder, join(into, name));
    return place;
  }

  /** Puts a trashed page back where it was. Refuses if a page took its name since. */
  restore(id: string, place: string): void {
    const from = join(this.library.root, place);
    if (!place.startsWith(TRASH_DIR) || place.includes("..")) throw new LibraryError("outside", "Not in the trash");
    const name = titleOf(id);
    const file = join(from, `${name}.md`), folder = join(from, name);
    if (!existsSync(file) && !existsSync(folder)) throw new LibraryError("not_found", "It is no longer in the trash");
    if (existsSync(this.library.file(id)) || existsSync(this.library.folder(id))) throw new LibraryError("exists", `A page is already called ${name}`);
    mkdirSync(dirname(this.library.file(id)), { recursive: true });
    if (existsSync(file)) renameSync(file, this.library.file(id));
    if (existsSync(folder)) renameSync(folder, this.library.folder(id));
    rmSync(from, { recursive: true, force: true });
  }

  /** Moves a page's file aside into `.trash/.versions/`. Returns where, inside the library. */
  setAside(id: string): string {
    const to = this.versionPath(id);
    mkdirSync(dirname(to), { recursive: true });
    renameSync(this.library.file(id), to);
    return relative(this.library.root, to);
  }

  /** Removes a page's file, and its folder if empty. */
  remove(id: string): void {
    rmSync(this.library.file(id), { force: true });
    try { if (!readdirSync(this.library.folder(id)).length) rmSync(this.library.folder(id), { recursive: true }); } catch { /* no folder */ }
  }

  private versionPath(id: string): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    return join(this.library.root, VERSIONS_DIR, `${id.replace(/\//g, " ∕ ")} ${stamp} ${randomBytes(3).toString("hex")}.md`);
  }
}

/** A proposed edit can be one of several writes under one SQLite decision. Keep the actual file displaced by
 * each swap until the outer transaction ends. The record beside the database names it, without copying the
 * page's words. Publish that record before moving either file. Recovery runs in reverse write order, as a
 * proposal can bring lines to a page and edit the same page again. */
interface EditRecord { root: string; proposal: string; page: string; written: string }
interface PendingFiles { original: string; temporary: string; record: string }
let sequence = 0;
const recordsDir = (world: World) => world.path + ".note-writes";

function pendingFiles(world: World, library: Library, page: string, key: string): PendingFiles {
  const prefix = join(dirname(library.file(page)), "." + key);
  return { original: prefix + ".zirma-original", temporary: prefix + ".zirma-saving", record: join(recordsDir(world), key + ".json") };
}

function prepareEdit(world: World, library: Library, proposal: string, page: string, written: string): PendingFiles {
  const key = String(++sequence).padStart(12, "0") + "-" + randomBytes(12).toString("hex");
  const files = pendingFiles(world, library, page, key);
  const entry: EditRecord = { root: realpathSync(library.root), proposal, page, written };
  mkdirSync(recordsDir(world), { recursive: true, mode: 0o700 });
  const draft = files.record + ".tmp";
  writeFileSync(draft, JSON.stringify(entry), { flag: "wx", mode: 0o600, flush: true });
  renameSync(draft, files.record);

  // A released savepoint can still roll back with its parent. Only an outer commit lets us discard the original.
  const finish = (committed: boolean) => {
    off();
    try { finishEdit(library, entry, files, committed); }
    catch (error) { operatorLog("notes: leaving a pending edit for recovery: " + String(error)); }
  };
  const off = world.onCommit(() => finish(true));
  world.onRollback(() => finish(false));
  return files;
}

function finishEdit(library: Library, entry: EditRecord, files: PendingFiles, committed: boolean): void {
  const { original, temporary, record } = files;
  if (committed) rmSync(original, { force: true });
  else if (existsSync(original)) {
    const target = library.file(entry.page);
    // Put our version back in its temporary place. If interrupted here, the same two files remain as in
    // the original swap, between the two renames. Check the displaced bytes again to protect a concurrent edit.
    if (library.read(entry.page)?.fp === entry.written) renameSync(target, temporary);
    if (!existsSync(target) && existsSync(temporary)) {
      const ours = fingerprint(readFileSync(temporary, "utf8")) === entry.written;
      renameSync(ours ? original : temporary, target);
    }
    // An external edit or deletion after our swap wins. Leave the pre-edit file available for recovery.
    if (existsSync(original)) operatorLog("notes: page changed during recovery, earlier version kept at " + original);
  }
  rmSync(temporary, { force: true });
  rmSync(record, { force: true });
}

/** The record in a file, or null if it is not one (the disk lost part of it). */
function readRecord(path: string): EditRecord | null {
  let entry: Partial<EditRecord> | null;
  try { entry = JSON.parse(readFileSync(path, "utf8")); }
  catch (error) { if (error instanceof SyntaxError) return null; throw error; }
  const whole = [entry?.root, entry?.proposal, entry?.page, entry?.written].every((one) => typeof one === "string");
  return whole ? entry as EditRecord : null;
}

/** Whether the database kept a write: null if it does not have the proposal (it was put back from an older copy).
 * A write whose swap never finished, or that left nothing to put back, needs no answer from it. */
function committedEdit(world: World, entry: EditRecord, files: PendingFiles): boolean | null {
  if (existsSync(files.temporary) || !existsSync(files.original)) return false;
  try { return getProposal(world, entry.proposal).state === "executed"; }
  catch (error) { if (error instanceof ProposalStateError) return null; throw error; }
}

/** Called before the library is used after a restart. SQLite either kept the decision and all its history,
 * or rolled them back. Return the paths to reindex, including any files changed elsewhere in the meantime.
 *
 * No record keeps the notes from opening. One that nothing can settle is set aside under another name, with the
 * page and its earlier version left as they are: numbers start over with each process, so a record left in line
 * could come before a newer one for the same page. One that failed (a folder that cannot be written now) stays in
 * line for the next start, and so do the earlier writes to its page, which can only be undone after it. */
export function recoverEdits(world: World, library: Library): string[] {
  const dir = recordsDir(world);
  if (world.path === ":memory:" || !existsSync(dir)) return [];
  const root = realpathSync(library.root);
  const pages = new Set<string>();
  const failed = new Set<string>();
  for (const name of readdirSync(dir).sort().reverse()) {
    const match = /^(\d{12}-[a-f0-9]{24})\.json(\.tmp)?$/.exec(name);
    if (!match) continue;
    const path = join(dir, name);
    let page: string | null = null;
    try {
      if (match[2]) { unlinkSync(path); continue; }
      const entry = readRecord(path);
      if (!entry) {
        renameSync(path, path + ".kept");
        operatorLog(`notes: a pending edit's record cannot be read, its page is left as it is: ${path}.kept`);
        continue;
      }
      if (entry.root !== root || failed.has(entry.page)) continue;
      page = entry.page;
      const files = pendingFiles(world, library, page, match[1]);
      const committed = committedEdit(world, entry, files);
      if (committed === null) {
        renameSync(path, path + ".kept");
        operatorLog(`notes: a pending edit's proposal is not in the database, its page is left as it is, earlier version kept at ${files.original}`);
      } else finishEdit(library, entry, files, committed);
      pages.add(page);
    } catch (error) {
      if (page !== null) failed.add(page);
      operatorLog("notes: leaving a pending edit for the next start: " + String(error));
    }
  }
  return [...pages];
}
