/** Where a page goes when it is renamed or moved: its id is its path, so it and every page under it get another one.
 * The home node moves what it keeps by a page's path (follow.ts); a device moves what it holds by one, from the events
 * that tell of the move. No Node imports: devices load this file. */

/** A page that moved from one path to another. `under`: the pages under it moved with it, as they do when it is
 * renamed or moved in Zirma; false when only this one page is known to have moved (a file seen moved in the folder,
 * a page of Zirma's taken by the user). */
export interface Move { from: string; to: string; under: boolean }

/** Where a path is after the move, or null when the move does not touch it. */
export function movedPath(path: string, move: Move): string | null {
  if (path === move.from) return move.to;
  if (move.under && path.startsWith(`${move.from}/`)) return move.to + path.slice(move.from.length);
  return null;
}

/** The move an event of the notes tells of (history.ts): a page renamed or moved, or that taken back or done again.
 * Null for any other event. */
export function moveOf(event: { kind: string; payload: Record<string, unknown> }): Move | null {
  if (event.kind !== "note.renamed" && event.kind !== "note.undone" && event.kind !== "note.redone") return null;
  const { from, to } = event.payload;
  return typeof from === "string" && typeof to === "string" ? { from, to, under: true } : null;
}
