/** What is out on a thing's desk (docs/design/workbench.md §16.5; D2): the things taken out, in the order they were
 * (the row of slips over the middle), and the one or two of them in the middle, left then right, one of which is the
 * one in use. A thing here is a page of the notes, by its id; a web page and a table come with their own cuts.
 *
 * Where a thing goes is decided by where it was opened from (§16.5 「从哪点开，决定放哪」): from the work itself (a
 * link in a page) it goes beside what is in use, which does not move; from the side or the row it comes to the
 * middle, in place of what is not in use. Every change is a function from one state to the next; nothing here draws.
 * Which thing is in use is also the page's address (modules.ts `deskItem`), so Zirma is told about that one.
 *
 * Kept on this device (§16.8, §16.12 #6): it changes many times a day, and is no part of the thing's own pages. */
import { storedJson, storeJson } from "../../stored.ts";

/** One of the things in the middle. Its key stays while it is there, whatever it shows: going to another page inside
 * it, or changing sides, redraws nothing. */
export interface Sheet { key: number; page: string }

export interface OnDesk {
  /** Taken out, oldest first: the order never changes because one was pressed (§16.5 「位置不动」). */
  row: readonly string[];
  /** In the middle: none (the workbench is laid out instead), one, or two side by side. */
  mid: readonly Sheet[];
  /** Which of `mid` is in use. */
  use: number;
}

/** No more slips than this: the one taken out longest ago, and not in the middle, leaves when another comes. */
export const ROW_MAX = 7;
export const EMPTY: OnDesk = { row: [], mid: [], use: 0 };

let keys = 0;
const sheet = (page: string): Sheet => ({ key: ++keys, page });
const KEY = (goal: string) => `zirma.desk.${goal}`;
const names = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string" && !!one) : []);

/** The thing in use; null when the middle is empty. */
export const inUse = (desk: OnDesk): string | null => desk.mid[desk.use]?.page ?? null;
/** The thing beside the one in use, when two are out side by side. */
export const beside = (desk: OnDesk): string | null => (desk.mid.length === 2 ? desk.mid[1 - desk.use]!.page : null);

/** Where a thing is, for the mark on its row in the side and on its slip: in the middle (which half, when there are
 * two), out on the desk but not in the middle, or put away (null). */
export type Where = "mid" | "left" | "right" | "out";
export function whereOf(desk: OnDesk, page: string): Where | null {
  const at = desk.mid.findIndex((one) => one.page === page);
  if (at !== -1) return desk.mid.length === 1 ? "mid" : at === 0 ? "left" : "right";
  return desk.row.includes(page) ? "out" : null;
}

/** The row with `page` in it: where it was, else at the end. */
function taken(row: readonly string[], page: string, mid: readonly Sheet[]): readonly string[] {
  if (row.includes(page)) return row;
  const next = [...row, page];
  while (next.length > ROW_MAX) {
    const oldest = next.findIndex((one) => one !== page && !mid.some((there) => there.page === one));
    if (oldest === -1) break;
    next.splice(oldest, 1);
  }
  return next;
}
const withMid = (desk: OnDesk, mid: readonly Sheet[], use: number, page?: string): OnDesk => ({ row: page ? taken(desk.row, page, mid) : desk.row, mid, use: Math.max(0, Math.min(use, mid.length - 1)) });

/** `page` opened from the side or from the row: it comes to the middle and is the one in use. Alone there, the one
 * thing is changed for it; of two, the one not in use is. */
export function toMiddle(desk: OnDesk, page: string): OnDesk {
  const at = desk.mid.findIndex((one) => one.page === page);
  if (at !== -1) return at === desk.use ? desk : { ...desk, use: at };
  if (!desk.mid.length) return withMid(desk, [sheet(page)], 0, page);
  const into = desk.mid.length === 1 ? 0 : 1 - desk.use;
  return withMid(desk, desk.mid.map((one, side) => (side === into ? { ...one, page } : one)), into, page);
}

/** `page` opened from the work itself, or sent beside from its row in the side: it goes next to the thing in use,
 * which stays where it is and stays in use. With nothing in the middle it is simply opened. */
export function toBeside(desk: OnDesk, page: string): OnDesk {
  if (!desk.mid.length) return toMiddle(desk, page);
  if (desk.mid.some((one) => one.page === page)) return desk;
  if (desk.mid.length === 1) return withMid(desk, [desk.mid[0]!, sheet(page)], 0, page);
  const into = 1 - desk.use;
  return withMid(desk, desk.mid.map((one, side) => (side === into ? { ...one, page } : one)), desk.use, page);
}

/** `page` dropped on the left half (0) or the right (1). What was in use stays in use while it is still there. */
export function toSide(desk: OnDesk, page: string, side: 0 | 1): OnDesk {
  const used = desk.mid[desk.use]?.key;
  const from = desk.mid.findIndex((one) => one.page === page);
  let mid: Sheet[];
  if (!desk.mid.length) mid = [sheet(page)];
  else if (desk.mid.length === 1) {
    if (from === 0) return desk;
    mid = side === 0 ? [sheet(page), desk.mid[0]!] : [desk.mid[0]!, sheet(page)];
  } else if (from === side) return desk;
  // Already on the other half: the two change places.
  else if (from !== -1) mid = [desk.mid[1]!, desk.mid[0]!];
  else mid = desk.mid.map((one, at) => (at === side ? { ...one, page } : one));
  const still = mid.findIndex((one) => one.key === used);
  return withMid(desk, mid, still === -1 ? mid.findIndex((one) => one.page === page) : still, page);
}

/** The sheet `key` shows another page (the user went on to it inside that sheet, or the page was renamed). When the
 * other sheet already shows that page, that one is only brought into use. A sheet no longer there: opened as from
 * the side. */
export function turnTo(desk: OnDesk, key: number, page: string): OnDesk {
  const at = desk.mid.findIndex((one) => one.key === key);
  if (at === -1) return toMiddle(desk, page);
  const other = desk.mid.findIndex((one) => one.page === page);
  if (other !== -1) return { ...desk, use: other };
  return withMid(desk, desk.mid.map((one) => (one.key === key ? { ...one, page } : one)), at, page);
}

/** 「先放一边」: the sheet leaves the middle; its slip stays in the row. */
export function setAside(desk: OnDesk, key: number): OnDesk {
  const at = desk.mid.findIndex((one) => one.key === key);
  if (at === -1) return desk;
  const used = desk.mid[desk.use]!.key;
  const mid = desk.mid.filter((one) => one.key !== key);
  return withMid(desk, mid, Math.max(0, mid.findIndex((one) => one.key === used)));
}

/** The two in the middle change sides; the one in use is still the one in use. */
export const swapped = (desk: OnDesk): OnDesk => (desk.mid.length === 2 ? { ...desk, mid: [desk.mid[1]!, desk.mid[0]!], use: 1 - desk.use } : desk);

/** Taken off the desk: out of the row and out of the middle. The thing itself is where it was. */
export function takenOff(desk: OnDesk, page: string): OnDesk {
  const at = desk.mid.findIndex((one) => one.page === page);
  const cleared = at === -1 ? desk : setAside(desk, desk.mid[at]!.key);
  return { ...cleared, row: cleared.row.filter((one) => one !== page) };
}

/** 「工作台」: nothing in the middle; what is out stays in the row. */
export const laidOut = (desk: OnDesk): OnDesk => (desk.mid.length ? { ...desk, mid: [], use: 0 } : desk);

/** The sheet `key` is the one in use. */
export function using(desk: OnDesk, key: number): OnDesk {
  const at = desk.mid.findIndex((one) => one.key === key);
  return at === -1 || at === desk.use ? desk : { ...desk, use: at };
}

/** What the address says is in use (null: nothing in the middle): a thing already in the middle is brought into
 * use, any other comes to the middle as from the side. */
export const arrived = (desk: OnDesk, page: string | null): OnDesk => (page === null ? laidOut(desk) : toMiddle(desk, page));

/** A page moved or renamed, with the pages under it: what is out follows it. */
export function movedTo(desk: OnDesk, from: string, to: string): OnDesk {
  const now = (page: string) => (page === from ? to : page.startsWith(`${from}/`) ? to + page.slice(from.length) : page);
  if (![...desk.row, ...desk.mid.map((one) => one.page)].some((page) => now(page) !== page)) return desk;
  return { row: [...new Set(desk.row.map(now))], mid: desk.mid.map((one) => ({ ...one, page: now(one.page) })), use: desk.use };
}

/** Only what is still there (`has`): a page deleted, or moved from elsewhere, leaves the desk. A sheet in the middle
 * that `holds` stays whatever became of its page: it may hold words not saved yet, and says itself what happened to
 * its page (the notes' own banner); or its page was made a moment ago and no list has it yet. */
export function stillThere(desk: OnDesk, has: (page: string) => boolean, holds: (sheet: Sheet) => boolean = () => false): OnDesk {
  const mid = desk.mid.filter((one) => has(one.page) || holds(one));
  const stays = (page: string) => has(page) || mid.some((one) => one.page === page);
  if (mid.length === desk.mid.length && desk.row.every(stays)) return desk;
  const used = desk.mid[desk.use]?.key;
  return { row: desk.row.filter(stays), mid, use: Math.max(0, mid.findIndex((one) => one.key === used)) };
}

/** The page beside the one in use as it was last kept for `goal`, read without setting a desk up: what a question
 * from the desk says is open next to its page. */
export function keptBeside(goal: string): string | null {
  const kept = storedJson(KEY(goal));
  if (!kept || typeof kept !== "object") return null;
  const { mid, use } = kept as { mid?: unknown; use?: unknown };
  const middle = [...new Set(names(mid))].slice(0, 2);
  return middle.length === 2 ? middle[use === 1 ? 0 : 1]! : null;
}
/** The page in use as it was last kept for `goal`: where its folder opens again. */
export function keptInUse(goal: string): string | null {
  const kept = storedJson(KEY(goal));
  if (!kept || typeof kept !== "object") return null;
  const { mid, use } = kept as { mid?: unknown; use?: unknown };
  const middle = [...new Set(names(mid))].slice(0, 2);
  return middle[use === 1 && middle.length === 2 ? 1 : 0] ?? null;
}

/* ── Kept on this device ── */

/** The desk as it was left, read as carefully as anything kept in the browser: a thing in the middle is in the row,
 * nothing twice, two in the middle at most. */
export function restored(kept: unknown): OnDesk {
  if (!kept || typeof kept !== "object") return EMPTY;
  const { row, mid, use } = kept as { row?: unknown; mid?: unknown; use?: unknown };
  const middle = [...new Set(names(mid))].slice(0, 2);
  const out = [...new Set([...names(row), ...middle])];
  while (out.length > ROW_MAX) {
    const oldest = out.findIndex((page) => !middle.includes(page));
    if (oldest === -1) break;
    out.splice(oldest, 1);
  }
  return { row: out, mid: middle.map(sheet), use: use === 1 && middle.length === 2 ? 1 : 0 };
}
export const keptAs = (desk: OnDesk) => ({ row: desk.row, mid: desk.mid.map((one) => one.page), use: desk.use });

export const readDesk = (goal: string): OnDesk => restored(storedJson(KEY(goal)));
export function keepDesk(goal: string, desk: OnDesk): void {
  storeJson(KEY(goal), keptAs(desk));
}
