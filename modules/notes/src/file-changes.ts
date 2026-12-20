/** File changes belonging to an open world transaction. An inner commit can still be
 * rolled back by its caller. The world runs these compensations in reverse order. */
import { lstatSync } from "node:fs";
import { operatorLog, type World } from "@zirma/module-kit";
import type { Library } from "./library.ts";

type Transaction = Pick<World, "inTx" | "onRollback">;
type Writer = Pick<Library, "save">;

/** Saves a page if the file is still the version `base` (null: no file yet), and never over another app's write: one
 * made before is left (null), and one made in the very instant of the swap, which `library.save` sets aside and
 * reports, is put back in place of ours (null too). The fingerprint of what was written, else. */
export function saveOrLeave(library: Writer, page: string, base: string | null, text: string, hooks?: { beforeSwap?: () => void }): string | null {
  const saved = library.save(page, base, text, hooks);
  if (saved.ok) return saved.fp;
  if (saved.written && saved.current) library.save(page, saved.written, saved.current.text);
  return null;
}

/** Only put back the version this write displaced, and only over the bytes it wrote. */
export function restoreOnRollback(world: Transaction, library: Writer, page: string, written: string, before: string): void {
  world.onRollback(() => {
    try {
      if (saveOrLeave(library, page, written, before) !== null) return;
    } catch (error) {
      operatorLog(`notes: could not restore [[${page}]] during rollback: ${String(error)}`);
      return;
    }
    operatorLog(`notes: [[${page}]] changed again before rollback, leaving it alone`);
  });
}

export function saveInTransaction(world: Transaction, library: Writer, page: string, read: { fp: string; text: string },
  after: string, hooks?: { beforeSwap?: () => void }): string | null {
  if (!world.inTx()) throw new Error("A page write needs a transaction");
  const written = saveOrLeave(library, page, read.fp, after, hooks);
  if (written !== null) restoreOnRollback(world, library, page, written, read.text);
  return written;
}

/** A folder can be a page without a Markdown file. Check the directory itself,
 * even when another app replaced it with a folder under the very same name. */
function folderId(library: Pick<Library, "folder">, id: string): string | null {
  const stat = lstatSync(library.folder(id), { throwIfNoEntry: false, bigint: true });
  return stat ? `${stat.dev}:${stat.ino}` : null;
}

/** Register before rewriting links. On rollback, links in child pages are restored at
 * their new paths before the whole subtree goes back. Never replace a recreated source. */
export function moveInTransaction(world: Transaction, library: Pick<Library, "read" | "move" | "folder">, from: string, to: string): void {
  if (!world.inTx()) throw new Error("A page move needs a transaction");
  const before = library.read(from)?.fp;
  const folder = folderId(library, from);
  library.move(from, to);
  world.onRollback(() => {
    try {
      if (library.read(to)?.fp === before && folderId(library, to) === folder) {
        library.move(to, from);
        return;
      }
    } catch {
      // A path may have been taken since the move. Keep both versions.
    }
    operatorLog(`notes: could not move [[${to}]] back to [[${from}]] during rollback`);
  });
}
