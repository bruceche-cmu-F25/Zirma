/** What is out on a thing's desk (docs/design/workbench.md §16.5; D2): the things taken out, in the order they were
 * (the row of slips over the middle), and the one or two of them in the middle, left then right, one of which is the
 * one in use. A thing here is a page of the notes, by its id, or a web page, by the address it was taken out at (D4:
 * where it has been since is kept beside, so its slip and the address stay the same while one browses), or a
 * conversation with Zirma (`talk:` and its id, §16.17 6); a table comes with its own cut. The Mac app has one browser
 * pane, so the middle holds one web page at most: another one brought there takes its place, never a page's
 * (dev-terminal-browser.md §5). The desk holds one conversation: a new one takes its place.
 *
 * A question asked under the sheet in use (§16.17 5, 6) is a conversation on the desk: it comes in beside the sheet it
 * asked about, which stays, and is the one in use; anything else in the middle goes back to its tab. 「收进标签」 puts
 * the middle back as it was before the question. A question asked under that same sheet again goes on with it;
 * under another, it starts a new one, which takes the old one's place.
 *
 * Where a thing goes is decided by where it was opened from (§16.5 「从哪点开，决定放哪」): from the work itself (a
 * link in a page) it goes beside what is in use, which does not move; from the side or the row it comes to the
 * middle, in place of what is not in use. Every change is a function from one state to the next; nothing here draws.
 * Which thing is in use is also the page's address (modules.ts `deskItem`), so Zirma is told about that one.
 *
 * Kept on this device (§16.8, §16.12 #6): it changes many times a day, and is no part of the thing's own pages. */
import { isTalk, isWeb, talkOf, talkThing } from "../../modules.ts";
import { storedJson, storeJson } from "../../stored.ts";

export { isTalk, isWeb, talkOf, talkThing };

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
  /** Where each web page out has been browsed to since it was taken out, and that page's title: the folder opens
   * again at the last address (§16.5). Absent: where it was taken out. */
  web?: Readonly<Record<string, Browsed>>;
  /** The desk's conversation (its `talk:` thing is in the row): what it was asked about, a thing out on the desk or ""
   * for none, and what was in the middle before it came (`back`, which was in use), for 「收进标签」. */
  talk?: Readonly<TalkAsked>;
}
export interface Browsed { url: string; title: string }
export interface TalkAsked { about: string; back: readonly string[]; use: number }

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
const withMid = (desk: OnDesk, mid: readonly Sheet[], use: number, page?: string): OnDesk => ({ ...desk, row: page ? taken(desk.row, page, mid) : desk.row, mid, use: Math.max(0, Math.min(use, mid.length - 1)) });

/** Where in the middle a web page other than `page` is, when `page` is a web page too: the one it takes the place of. */
const otherWeb = (desk: OnDesk, page: string): number => (isWeb(page) ? desk.mid.findIndex((one) => one.page !== page && isWeb(one.page)) : -1);
/** The web page `page` takes the place of the one at `at` in the middle (the same sheet, which keeps its key). */
const inPlace = (desk: OnDesk, page: string, at: number, use: number): OnDesk => withMid(desk, desk.mid.map((one, side) => (side === at ? { ...one, page } : one)), use, page);

/** `page` opened from the side or from the row: it comes to the middle and is the one in use. Alone there, the one
 * thing is changed for it; of two, the one not in use is. A web page takes the place of the web page there. */
export function toMiddle(desk: OnDesk, page: string): OnDesk {
  const at = desk.mid.findIndex((one) => one.page === page);
  if (at !== -1) return at === desk.use ? desk : { ...desk, use: at };
  if (isTalk(page)) return talkBack(desk, page);
  const web = otherWeb(desk, page);
  if (web !== -1) return inPlace(desk, page, web, web);
  if (!desk.mid.length) return withMid(desk, [sheet(page)], 0, page);
  const into = desk.mid.length === 1 ? 0 : 1 - desk.use;
  return withMid(desk, desk.mid.map((one, side) => (side === into ? { ...one, page } : one)), into, page);
}

/** `page` opened from the work itself, or sent beside from its row in the side: it goes next to the thing in use,
 * which stays where it is and stays in use. With nothing in the middle it is simply opened. */
export function toBeside(desk: OnDesk, page: string): OnDesk {
  if (!desk.mid.length) return toMiddle(desk, page);
  if (desk.mid.some((one) => one.page === page)) return desk;
  const web = otherWeb(desk, page);
  if (web !== -1) return inPlace(desk, page, web, desk.use);
  if (desk.mid.length === 1) return withMid(desk, [desk.mid[0]!, sheet(page)], 0, page);
  const into = 1 - desk.use;
  return withMid(desk, desk.mid.map((one, side) => (side === into ? { ...one, page } : one)), desk.use, page);
}

/** Opened from a card of the overview (§16.17 3): it goes on the desk beside what was in use there, as from the work,
 * and is the one in use, since it is what the user went to the desk for. */
export function fromOverview(desk: OnDesk, page: string): OnDesk {
  const next = toBeside(desk, page);
  const at = next.mid.findIndex((one) => one.page === page);
  return at === -1 || at === next.use ? next : { ...next, use: at };
}

/** `page` dropped on the left half (0) or the right (1). What was in use stays in use while it is still there. A web
 * page first sends the web page in the middle aside, so that what else is there makes room on the other half. */
export function toSide(desk: OnDesk, page: string, side: 0 | 1): OnDesk {
  const web = otherWeb(desk, page);
  if (web !== -1) return toSide(setAside(desk, desk.mid[web]!.key), page, side);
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

/** Taken off the desk: out of the row and out of the middle. The thing itself is where it was; a web page forgets
 * where it was browsed to. */
export function takenOff(desk: OnDesk, page: string): OnDesk {
  const at = desk.mid.findIndex((one) => one.page === page);
  const cleared = at === -1 ? desk : setAside(desk, desk.mid[at]!.key);
  const off = forgot({ ...cleared, row: cleared.row.filter((one) => one !== page) }, page);
  if (!isTalk(page) || !off.talk) return off;
  const { talk: _gone, ...rest } = off;
  return rest;
}

/** The web page `thing` was browsed to `url`, whose title is `title` (the pane says so as it goes). */
export function browsed(desk: OnDesk, thing: string, url: string, title: string): OnDesk {
  const was = desk.web?.[thing];
  if (!isWeb(thing) || (was ? was.url === url && was.title === title : url === thing && !title)) return desk;
  return { ...desk, web: { ...desk.web, [thing]: { url, title } } };
}
/** The web page `thing` is where it was taken out again: opened anew from a link, or taken off the desk. */
export function forgot(desk: OnDesk, thing: string): OnDesk {
  if (!desk.web?.[thing]) return desk;
  const { [thing]: _gone, ...rest } = desk.web;
  return { ...desk, web: rest };
}
/** Where the web page `thing` is now: the address it was browsed to, else the one it was taken out at. */
export const webAt = (desk: OnDesk, thing: string): string => desk.web?.[thing]?.url ?? thing;

/** The desk's conversation: its id and what it was asked about; null when there is none. */
export function talkOn(desk: OnDesk): { id: string; about: string } | null {
  const thing = desk.row.find(isTalk);
  return thing ? { id: talkOf(thing)!, about: desk.talk?.about ?? "" } : null;
}

/** The conversation a question asked under the sheet in use goes on with: the desk's own, when it is that sheet or was
 * asked about it; null for a new one. */
export function goesOnAt(desk: OnDesk): string | null {
  const used = inUse(desk), talk = talkOn(desk);
  if (!talk) return null;
  if (used !== null && isTalk(used)) return talkOf(used);
  return talk.about === (used ?? "") ? talk.id : null;
}

/** A question asked under the sheet in use went to the conversation `id` (§16.17 6). The conversation comes in beside
 * that sheet and is in use; whatever else was in the middle goes back to its tab, remembered for 「收进标签」. Asked
 * under the conversation itself, nothing moves. Another conversation out takes this one in its place in the row. */
export function asked(desk: OnDesk, id: string): OnDesk {
  const thing = talkThing(id), used = inUse(desk);
  if (used === thing) return desk;
  const about = used !== null && isTalk(used) ? desk.talk?.about ?? "" : used ?? "";
  const other = desk.row.find((one) => isTalk(one) && one !== thing);
  const row = other ? desk.row.map((one) => (one === other ? thing : one)) : taken(desk.row, thing, desk.mid);
  const here = desk.mid.find((one) => one.page === about);
  const talk = desk.mid.find((one) => one.page === thing || one.page === other) ?? sheet(thing);
  const mid = here ? [here, { ...talk, page: thing }] : [{ ...talk, page: thing }];
  // What the middle was before: kept while the same conversation is gone on with from another sheet of it.
  const before = desk.talk && talkOn(desk)?.id === id && desk.mid.some((one) => one.page === thing)
    ? { back: desk.talk.back, use: desk.talk.use }
    : { back: desk.mid.map((one) => one.page).filter((one) => !isTalk(one)), use: desk.use };
  return { ...desk, row, mid, use: mid.length - 1, talk: { about, ...before } };
}

/** The conversation `thing` opened from its tab, or named by the address (§16.17 6 「点了它就回来」): it comes back
 * beside what it was asked about while that is still out, else beside the sheet in use (or the one the conversation it
 * takes the place of stood beside), and is the one in use; what
 * else was in the middle goes back to its tab and is what 「收进标签」 puts back next time. One this desk does not hold
 * (an address from elsewhere) takes the place of the one it holds, as about the sheet it comes beside. */
function talkBack(desk: OnDesk, thing: string): OnDesk {
  const old = desk.row.find((one) => isTalk(one) && one !== thing);
  const ours = !old && desk.row.includes(thing) && !!desk.talk;
  const was = ours ? desk.talk!.about : "";
  const row = old ? desk.row.map((one) => (one === old ? thing : one)) : taken(desk.row, thing, desk.mid);
  const used = desk.mid[desk.use];
  const here = was && row.includes(was)
    ? desk.mid.find((one) => one.page === was) ?? sheet(was)
    : used && !isTalk(used.page) ? used : desk.mid.find((one) => !isTalk(one.page));
  const talk = { ...(desk.mid.find((one) => one.page === old) ?? sheet(thing)), page: thing };
  const mid = here ? [here, talk] : [talk];
  const back = desk.mid.filter((one) => !isTalk(one.page));
  const before = { back: back.map((one) => one.page), use: Math.max(0, back.findIndex((one) => one === used)) };
  return { ...desk, row, mid, use: mid.length - 1, talk: { about: here?.page ?? was, ...before } };
}

/** 「收进标签」: the conversation leaves the middle for its tab, and the middle is as it was before the question, as far
 * as those things are still out. */
export function folded(desk: OnDesk): OnDesk {
  const at = desk.mid.findIndex((one) => isTalk(one.page));
  if (at === -1) return desk;
  const back = (desk.talk?.back ?? []).filter((one) => desk.row.includes(one)).slice(0, 2);
  const mid = back.map((page) => desk.mid.find((one) => one.page === page) ?? sheet(page));
  const used = desk.talk && desk.talk.use < mid.length ? desk.talk.use : 0;
  return { ...desk, mid, use: mid.length ? used : 0 };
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
  return { ...desk, row: [...new Set(desk.row.map(now))], mid: desk.mid.map((one) => ({ ...one, page: now(one.page) })) };
}

/** Only what is still there (`has`): a page deleted, or moved from elsewhere, leaves the desk. A sheet in the middle
 * that `holds` stays whatever became of its page: it may hold words not saved yet, and says itself what happened to
 * its page (the notes' own banner); or its page was made a moment ago and no list has it yet. A web page and a
 * conversation are in no list of the notes: they stay. */
export function stillThere(desk: OnDesk, has: (page: string) => boolean, holds: (sheet: Sheet) => boolean = () => false): OnDesk {
  const there = (page: string) => isWeb(page) || isTalk(page) || has(page);
  const mid = desk.mid.filter((one) => there(one.page) || holds(one));
  const stays = (page: string) => there(page) || mid.some((one) => one.page === page);
  if (mid.length === desk.mid.length && desk.row.every(stays)) return desk;
  const used = desk.mid[desk.use]?.key;
  return { ...desk, row: desk.row.filter(stays), mid, use: Math.max(0, mid.findIndex((one) => one.key === used)) };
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
/** What the desk's conversation was asked about, as last kept for `goal` (a page or a web page out on it): what a
 * question from that conversation's sheet is about. */
export function keptTalkAbout(goal: string): string | null {
  const kept = storedJson(KEY(goal));
  if (!kept || typeof kept !== "object") return null;
  const { talk } = kept as { talk?: { about?: unknown } };
  return typeof talk?.about === "string" && talk.about ? talk.about : null;
}

/* ── Kept on this device ── */

/** The desk as it was left, read as carefully as anything kept in the browser: a thing in the middle is in the row,
 * nothing twice, two in the middle at most and one web page of them, one conversation on the whole desk, and where a
 * web page was browsed to, or what the conversation was asked about, only for one still out. */
export function restored(kept: unknown): OnDesk {
  if (!kept || typeof kept !== "object") return EMPTY;
  const { row, mid, use, web, talk } = kept as { row?: unknown; mid?: unknown; use?: unknown; web?: unknown; talk?: unknown };
  const first = [...names(mid), ...names(row)].find(isTalk);
  const one = (page: string) => !isTalk(page) || page === first;
  const middle = [...new Set(names(mid))].filter((page, at, all) => one(page) && (!isWeb(page) || all.findIndex(isWeb) === at)).slice(0, 2);
  const out = [...new Set([...names(row), ...middle])].filter(one);
  while (out.length > ROW_MAX) {
    const oldest = out.findIndex((page) => !middle.includes(page));
    if (oldest === -1) break;
    out.splice(oldest, 1);
  }
  const been: Record<string, Browsed> = {};
  if (web && typeof web === "object") {
    for (const [thing, at] of Object.entries(web as Record<string, unknown>)) {
      const { url, title } = (at ?? {}) as { url?: unknown; title?: unknown };
      if (out.includes(thing) && isWeb(thing) && typeof url === "string" && isWeb(url)) been[thing] = { url, title: typeof title === "string" ? title.slice(0, 300) : "" };
    }
  }
  const said = (talk ?? {}) as { about?: unknown; back?: unknown; use?: unknown };
  const talked: TalkAsked | null = first && out.includes(first) ? {
    about: typeof said.about === "string" ? said.about : "",
    back: [...new Set(names(said.back))].filter((page) => !isTalk(page)).slice(0, 2),
    use: said.use === 1 ? 1 : 0,
  } : null;
  return { row: out, mid: middle.map(sheet), use: use === 1 && middle.length === 2 ? 1 : 0, ...(Object.keys(been).length ? { web: been } : {}), ...(talked ? { talk: talked } : {}) };
}
export const keptAs = (desk: OnDesk) => ({
  row: desk.row, mid: desk.mid.map((one) => one.page), use: desk.use, ...(desk.web && Object.keys(desk.web).length ? { web: desk.web } : {}),
  ...(desk.talk && talkOn(desk) ? { talk: desk.talk } : {}),
});

export const readDesk = (goal: string): OnDesk => restored(storedJson(KEY(goal)));
export function keepDesk(goal: string, desk: OnDesk): void {
  storeJson(KEY(goal), keptAs(desk));
}
