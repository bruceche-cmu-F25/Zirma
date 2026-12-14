/** The small pieces of a thing's desk (docs/design/workbench.md §16.15, T2): the components of its workbench page,
 * drawn in the folder's side under its pages, in view while one works. Each folds to its head, one line; which are
 * folded is kept on this device like the rest of what is out (§16.8, onDesk.ts).
 *
 * Which pieces there are and in what order is the cover page's to say (「摆桌子」); this is only how they are looked
 * at. Nothing here draws. */
import { storedJson, storeJson } from "../../stored.ts";

export interface Pieces {
  /** The pieces folded to one line, by their keys (note/widgets/view.ts `Face.key`). */
  shut: readonly string[];
}

export const NO_PIECES: Pieces = { shut: [] };

/** A piece folded to one line, or unfolded. */
export function folded(pieces: Pieces, key: string, shut: boolean): Pieces {
  if (pieces.shut.includes(key) === shut) return pieces;
  return { shut: shut ? [...pieces.shut, key] : pieces.shut.filter((one) => one !== key) };
}

/* ── Kept on this device ── */

const KEY = (goal: string) => `zirma.desk-pieces.${goal}`;
/** No more keys than this are kept: a piece taken off the desk long ago leaves its key behind. */
const SHUT_MAX = 24;

/** The pieces as they were left, read as carefully as anything kept in the browser. What an earlier version kept
 * besides (its column put away, or kept wide) is let go: there is no column now. */
export function restoredPieces(kept: unknown): Pieces {
  if (!kept || typeof kept !== "object") return NO_PIECES;
  const { shut } = kept as { shut?: unknown };
  const keys = Array.isArray(shut) ? [...new Set(shut.filter((one): one is string => typeof one === "string" && !!one))].slice(-SHUT_MAX) : [];
  return { shut: keys };
}

export const readPieces = (goal: string): Pieces => restoredPieces(storedJson(KEY(goal)));
export function keepPieces(goal: string, pieces: Pieces): void {
  storeJson(KEY(goal), { shut: pieces.shut.slice(-SHUT_MAX) });
}
