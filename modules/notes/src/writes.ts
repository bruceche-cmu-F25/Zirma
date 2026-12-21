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
import { operatorLog, type World } from "@zirma/module-kit";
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
      const swap = files.swap(page, base, text);
      if ("refused" in swap) return { left: swap.refused };
      if ("displaced" in swap) return { left: swap.displaced };
      const { written, was } = swap;
      onRollback(page, () => (was === null ? files.removeIfHeld(page, written) : "written" in files.swap(page, written, was)));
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
  swap(id: string, base: string | null, text: string): { written: string; was: string | null } | { refused: Held | null } | { displaced: Held | null } {
    const path = this.library.file(id);
    const current = this.library.read(id);
    if ((base === null && current) || (base !== null && current?.fp !== base)) return { refused: current ? { text: current.text, fp: current.fp } : null };
    mkdirSync(dirname(path), { recursive: true });
    const temporary = join(dirname(path), `.${randomBytes(6).toString("hex")}.zirma-saving`);
    writeFileSync(temporary, text);
    this.library.beforeSwap?.(id);
    let aside: string | null = null;
    if (existsSync(path)) {
      aside = this.versionPath(id);
      mkdirSync(dirname(aside), { recursive: true });
      renameSync(path, aside);
    }
    renameSync(temporary, path);
    const written = fingerprint(text);
    if (aside) {
      const was = readFileSync(aside, "utf8");
      if (fingerprint(was) !== base) {
        renameSync(aside, path);
        return { displaced: { text: was, fp: fingerprint(was) } };
      }
      unlinkSync(aside);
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
