/** The small pieces beside the work on a thing's desk (docs/design/workbench.md §16.5; D3): how their column stands.
 * Wide, they are cards one under another, in view while one works. With two things side by side in the middle the
 * column narrows by itself to a rail of icons and counts, unless the user keeps it wide; a desk narrower than
 * `RAIL_UNDER` always has the rail (§16.14: measured so that one page in the middle still has about 600px). The whole column can be put away, which leaves a handle at the desk's edge.
 * One button at the end of the row over the middle does all three (`turned`). Each piece folds to one line.
 *
 * Which pieces there are and in what order is the cover page's to say (「摆桌子」); this is only how they are looked
 * at, kept on this device like the rest of what is out (§16.8, onDesk.ts). Nothing here draws. */
import { storedJson, storeJson } from "../../stored.ts";

export interface Pieces {
  /** The whole column is put away. */
  away: boolean;
  /** Kept wide beside two things. Let go when the middle is back to one: it is wide by itself then (`settled`). */
  wide: boolean;
  /** The pieces folded to one line, by their keys (note/widgets/view.ts `Face.key`). */
  shut: readonly string[];
}

export const NO_PIECES: Pieces = { away: false, wide: false, shut: [] };

/** A desk narrower than this (px) has the rail whatever is in its middle: what is left of it beside the wide column
 * (288px, a gap and the desk's edges) would be less than a page needs, about 600px. So a 1180px window with the
 * sidebar open (a 956px desk) still has the column wide beside one page. */
export const RAIL_UNDER = 920;

/** How the column is drawn: wide, a rail of icons and counts, or put away. */
export type ColumnAs = "full" | "rail" | "away";

/** What a desk gives the column to stand in: two things side by side in its middle, or a desk too narrow. */
export interface Room { two: boolean; narrow: boolean }

export function columnAs(pieces: Pieces, room: Room): ColumnAs {
  if (pieces.away) return "away";
  return room.narrow || (room.two && !pieces.wide) ? "rail" : "full";
}

/** The button at the end of the row, pressed. Put away: the column comes back. A rail beside two things: it is kept
 * wide. Wide, or a rail on a narrow desk (which cannot be wide): it is put away. */
export function turned(pieces: Pieces, room: Room): Pieces {
  const as = columnAs(pieces, room);
  if (as === "away") return { ...pieces, away: false };
  if (as === "rail" && !room.narrow) return { ...pieces, wide: true };
  return { ...pieces, away: true };
}

/** The middle is back to one thing, or none: the column is wide again by itself, and the next time two are side by
 * side it gives way again. */
export const settled = (pieces: Pieces, two: boolean): Pieces => (!two && pieces.wide ? { ...pieces, wide: false } : pieces);

/** A piece folded to one line, or unfolded. */
export function folded(pieces: Pieces, key: string, shut: boolean): Pieces {
  if (pieces.shut.includes(key) === shut) return pieces;
  return { ...pieces, shut: shut ? [...pieces.shut, key] : pieces.shut.filter((one) => one !== key) };
}

/* ── Kept on this device ── */

const KEY = (goal: string) => `zirma.desk-pieces.${goal}`;
/** No more keys than this are kept: a piece taken off the desk long ago leaves its key behind. */
const SHUT_MAX = 24;

/** The column as it was left, read as carefully as anything kept in the browser. */
export function restoredPieces(kept: unknown): Pieces {
  if (!kept || typeof kept !== "object") return NO_PIECES;
  const { away, wide, shut } = kept as { away?: unknown; wide?: unknown; shut?: unknown };
  const keys = Array.isArray(shut) ? [...new Set(shut.filter((one): one is string => typeof one === "string" && !!one))].slice(-SHUT_MAX) : [];
  return { away: away === true, wide: wide === true, shut: keys };
}

export const readPieces = (goal: string): Pieces => restoredPieces(storedJson(KEY(goal)));
export function keepPieces(goal: string, pieces: Pieces): void {
  storeJson(KEY(goal), { away: pieces.away, wide: pieces.wide, shut: pieces.shut.slice(-SHUT_MAX) });
}
