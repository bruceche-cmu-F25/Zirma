/** How two sheets side by side share the middle (docs/design/desk.md §17.4). A web page beside a page is
 * the bigger one, since a site is laid out for a wide window and a page reads well narrower; two of a kind share it
 * evenly. The seam between them can be dragged: it is drawn to a third, the half and two thirds, and leaves each
 * sheet room to be read. Where it was left is stored on this device, one place for each workbench and one for a goal's
 * two with no name, until it is set back.
 *
 * The share is the left sheet's part of the room the two have (the middle less the seam). Nothing here draws. */
import { readValue as storedJson, writeValue as storeJson } from "./deviceStore.ts";

export type SheetKind = "page" | "web";

/** The left sheet's share when both are of a kind. */
export const EVEN = 0.5;
/** A web page's share beside a page. */
export const WEB_SHARE = 0.6;
/** Where the seam is drawn to. */
export const SNAPS: readonly number[] = [1 / 3, 1 / 2, 2 / 3];
/** The least a sheet is let be, in pixels: a page's line still reads, a web page's bar still has its address. */
export const LEAST_SHEET = 300;
/** How near a snap, in pixels, the seam is drawn onto it. */
const PULL = 14;
/** One press of an arrow on the seam. */
export const STEP = 0.05;

/** The share a pair is given before the seam is moved. */
export function shareFor(left: SheetKind, right: SheetKind): number {
  if (left === right) return EVEN;
  return left === "web" ? WEB_SHARE : 1 - WEB_SHARE;
}

/** The bounds a share keeps in a room this wide, so neither sheet is narrower than LEAST_SHEET. */
export function bounds(room: number): [number, number] {
  const least = room > 0 ? Math.min(EVEN, LEAST_SHEET / room) : EVEN;
  return [least, 1 - least];
}

/** Where the seam settles for a share asked in a room this wide: inside the bounds, and onto a snap near enough. */
export function settle(share: number, room: number): number {
  const [low, high] = bounds(room);
  const inside = Math.min(high, Math.max(low, Number.isFinite(share) ? share : EVEN));
  for (const snap of SNAPS) if (snap >= low && snap <= high && Math.abs(inside - snap) * room <= PULL) return snap;
  return inside;
}

/* ── Stored on this device ── */

const KEY = (goal: string) => `zirma.desk-split.${goal}`;

/** A share as it was stored, read as carefully as anything stored in the browser: null when none was, or it is not one. */
export function restoredShare(stored: unknown): number | null {
  return typeof stored === "number" && Number.isFinite(stored) && stored > 0 && stored < 1 ? stored : null;
}

export const readShare = (goal: string): number | null => restoredShare(storedJson(KEY(goal)));
/** Stores where the seam was left; null sets the two back to the share their pair is given. */
export function storeShare(goal: string, share: number | null): void {
  if (share === null) storeJson(KEY(goal), null);
  else storeJson(KEY(goal), Math.round(share * 1000) / 1000);
}
