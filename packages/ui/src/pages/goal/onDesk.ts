/** What is in the middle of an open theme (docs/design/desk.md §17.4): nothing, which is its overview; one thing, which
 * fills it; or two side by side, one of them in use. A thing is a page of the notes, by its id; a web page, by the
 * address it was opened at (where it has been browsed to since is kept in `web`, so the address stays the same while one
 * browses); or a conversation, `talk:` and its id, of which the theme's main thread is `talk:main`. Any pairing but two
 * web pages, as the Mac app has one browser pane (§17.10, until its step 4).
 *
 * One rule says where a thing goes: pressed, it fills the middle, and what was there gives way (`filled`); let go at a
 * side, or put beside, it makes two (`placed`), or takes the place of one of two (`replaced`). And:
 * - A question about a page opens its answer beside it. What stood there gives way, and is back once the conversation is
 *   closed (`asked`, `closed`).
 * - ‹ › go back to the view before, and forward again (`back`, `forward`): kept while the theme is open, not stored.
 *
 * A workbench is only a name for two things side by side (§17.4): one is open whenever its two are what is out
 * (`benchOut`), however they came to be. `last` is 「上次」: the last two side by side, else the last thing open.
 *
 * Every change is a function from one state to the next; nothing here draws. Which thing is in use is also the page's
 * address (modules.ts `deskItem`), so Zirma is told about that one. Kept on this device: it changes many times a day,
 * and is no part of the theme's own pages. */
import { canName, rowUrl, sameItem, type BenchItem } from "@zirma/module-goals/types";
import { isTalk, isWeb, MAIN_TALK, talkOf, talkThing } from "../../modules.ts";
import type { NotePlace } from "../note/place.ts";
import { readValue, writeValue } from "./deskStore.ts";

export { isTalk, isWeb, MAIN_TALK, talkOf, talkThing };

/** One of the two in the middle. Its key stays while it is there, whatever it shows and whichever side it is on: going to
 * another page inside it draws nothing anew. */
export interface Sheet { key: number; page: string }
/** Which of the two. The only one out is the left one. */
export type Half = "left" | "right";
/** Two things, the left one first, or one. */
export type Pair = readonly [string, string | null];
/** What the middle shows, for ‹ ›. */
export interface View { left: string | null; right: string | null; use: Half }

export interface OnDesk {
  /** The left one, and the only one when one is out; null on the overview. */
  left: Sheet | null;
  right: Sheet | null;
  /** Which of the two is in use: the ask bar is at its foot, and the address names it. */
  use: Half;
  last: Pair | null;
  /** Where each web page has been browsed to since it was opened, and that page's title. Absent: where it was. */
  web?: Readonly<Record<string, Browsed>>;
  talk?: Readonly<TalkAsked>;
  /** The views before this one, oldest first, and the ones gone back from: ‹ › (not stored). */
  past: readonly View[];
  ahead: readonly View[];
}
interface Browsed { url: string; title: string }
/** The conversation last asked for about a thing here: a question about that thing goes on with it (`goesOnAt`).
 * `gave`: what gave way for it, while it is out beside that thing. */
interface TalkAsked { id: string; about: string; gave?: string }

/** Where no more web pages than this were browsed to is kept: the oldest goes when another comes. */
export const KEPT_MAX = 8;
/** No more views than this to go back to. */
const PAST_MAX = 30;
export const EMPTY: OnDesk = { left: null, right: null, use: "left", last: null, past: [], ahead: [] };

let keys = 0;
const sheet = (page: string): Sheet => ({ key: ++keys, page });
/** A page of the notes: neither a web page nor a conversation. */
export const isPage = (thing: string): boolean => !isWeb(thing) && !isTalk(thing);
/** Two that cannot be out together: two web pages. */
const clash = (a: string, b: string): boolean => isWeb(a) && isWeb(b);
const otherHalf = (half: Half): Half => (half === "left" ? "right" : "left");
const both = (desk: OnDesk) => !!desk.left && !!desk.right;

/** The thing in use; null on the overview. */
export const inUse = (desk: OnDesk): string | null => desk[desk.use]?.page ?? null;
/** The other of the two, when two are out. */
export const besideOf = (desk: OnDesk): string | null => (both(desk) ? desk[otherHalf(desk.use)]!.page : null);
/** Where a thing is in the middle, if it is there. */
export const halfOf = (desk: OnDesk, thing: string): Half | null => (desk.left?.page === thing ? "left" : desk.right?.page === thing ? "right" : null);
/** The half the sheet `key` is. */
const halfAt = (desk: OnDesk, key: number): Half | null => (desk.left?.key === key ? "left" : desk.right?.key === key ? "right" : null);
const viewOf = (desk: OnDesk): View => ({ left: desk.left?.page ?? null, right: desk.right?.page ?? null, use: desk.use });
/** Whether both show the same, whichever of the two is in use. */
export const sameView = (a: OnDesk, b: OnDesk): boolean => a.left?.page === b.left?.page && a.right?.page === b.right?.page;

/** The conversation out beside what it was asked about: a question, not one of two things put side by side (§17.4). */
export const isAnswer = (desk: OnDesk, thing: string): boolean => both(desk) && !!desk.talk && talkOf(thing) === desk.talk.id;
/** The two put side by side, left then right: an answer counts as what gave way for it, or as nothing. */
function putOf(desk: OnDesk): (string | null)[] {
  return [desk.left, desk.right].map((one) => (!one ? null : isAnswer(desk, one.page) ? desk.talk!.gave ?? null : one.page));
}
/** The two put side by side; null while there are not two. */
export function pairOf(desk: OnDesk): readonly [string, string] | null {
  const [left, right] = putOf(desk);
  return left && right ? [left, right] : null;
}

/** The desk as its rules have it after any change: one alone is the left one; two that cannot be out together are not;
 * the one in use is one that is there. Another conversation of the theme's being out, the one asked for is forgotten.
 * And what is out is 「上次」 from now on, unless it is one alone after two; the main thread alone is none, as its row is
 * always in the side. */
function settled(desk: OnDesk): OnDesk {
  let { left, right, use, last } = desk;
  if (!left && right) [left, right, use] = [right, null, "left"];
  if (left && right && (left.page === right.page || clash(left.page, right.page))) right = null;
  if (!right) use = "left";
  const { talk: asked, ...rest } = desk;
  const talks = [left, right].flatMap((one) => (one && one.page !== MAIN_TALK && talkOf(one.page)) || []);
  let talk = asked && (!talks.length || talks.includes(asked.id)) ? asked : undefined;
  if (talk?.gave && !(right && talks.length)) talk = { id: talk.id, about: talk.about };
  const next: OnDesk = { ...rest, left, right, use, ...(talk ? { talk } : {}) };
  const pair = pairOf(next), one = putOf(next).find((put) => put !== null);
  if (pair) last = pair;
  else if (one && one !== MAIN_TALK && !last?.[1]) last = [one, null];
  return { ...next, last: last && desk.last && last[0] === desk.last[0] && last[1] === desk.last[1] ? desk.last : last };
}

/** The middle with these in it. A thing already out keeps its sheet, whichever half it is now; a new one takes the sheet
 * of a thing that leaves (that half's first), else a new sheet. */
function put(desk: OnDesk, left: string, right: string | null, use: Half): OnDesk {
  const out = [desk.left, desk.right].filter((one): one is Sheet => !!one);
  const free = out.filter((one) => one.page !== left && one.page !== right);
  const take = (thing: string, was: Sheet | null): Sheet => {
    const own = out.find((one) => one.page === thing);
    if (own) return own;
    const spare = was && free.includes(was) ? was : free[0];
    if (!spare) return sheet(thing);
    free.splice(free.indexOf(spare), 1);
    return { key: spare.key, page: thing };
  };
  const first = take(left, desk.left);
  return settled({ ...desk, left: first, right: right === null ? null : take(right, desk.right), use });
}

/** A thing pressed: it fills the middle, and what was there gives way. */
export const filled = (desk: OnDesk, thing: string): OnDesk => (desk.left?.page === thing && !desk.right ? desk : put(desk, thing, null, "left"));
/** The overview: nothing is out. */
export const cleared = (desk: OnDesk): OnDesk => (desk.left ? settled({ ...desk, left: null, right: null }) : desk);

/** Whether a thing can take the place of one of two. */
export function canReplace(desk: OnDesk, half: Half, thing: string): boolean {
  return both(desk) && !halfOf(desk, thing) && !clash(desk[otherHalf(half)]!.page, thing);
}
/** A thing in the place of one of the two, in use there; the other stays as it is. */
export const replaced = (desk: OnDesk, half: Half, thing: string): OnDesk =>
  (canReplace(desk, half, thing) ? settled({ ...desk, [half]: { key: desk[half]!.key, page: thing }, use: half }) : desk);

/** Whether a thing can go beside the only one out: not where the two cannot be out together. */
export const hasRoom = (desk: OnDesk, thing: string): boolean => !!desk.left && !desk.right && desk.left.page !== thing && !clash(desk.left.page, thing);
/** A thing let go at one side of the only one out, or put beside it (「放在旁边」: at its right), in use there. Where the
 * two cannot be out together it fills the middle. */
export function placed(desk: OnDesk, thing: string, side: Half = "right"): OnDesk {
  if (!hasRoom(desk, thing)) return filled(desk, thing);
  const there = desk.left!.page;
  return side === "left" ? put(desk, thing, there, "left") : put(desk, there, thing, "right");
}

/** The sheet `key` turned to another of the theme's conversations, chosen in its head: only that sheet changes. An
 * answer's place in the middle stays an answer's. */
export function turned(desk: OnDesk, key: number, thing: string): OnDesk {
  const half = halfAt(desk, key), was = half && desk[half]!.page;
  if (!half || !was) return filled(desk, thing);
  if (halfOf(desk, thing)) return using(desk, halfOf(desk, thing)!);
  const id = thing === MAIN_TALK ? null : talkOf(thing);
  return settled({ ...desk, [half]: { key, page: thing }, use: half, ...(id && isAnswer(desk, was) ? { talk: { ...desk.talk!, id } } : {}) });
}

/** The sheet `key` leaves the middle (its page was deleted, or its making taken back). The other then has it. */
export function setAside(desk: OnDesk, key: number): OnDesk {
  const half = halfAt(desk, key);
  return half ? settled({ ...desk, [half]: null, use: otherHalf(half) }) : desk;
}
/** One of the two closed by the user: the other fills the middle. An answer gives back what gave way for it. */
export function closed(desk: OnDesk, key: number): OnDesk {
  const half = halfAt(desk, key);
  if (!half || !both(desk)) return desk;
  const gave = isAnswer(desk, desk[half]!.page) ? desk.talk!.gave : undefined;
  return gave && canReplace(desk, half, gave) ? using(replaced(desk, half, gave), otherHalf(half)) : setAside(desk, key);
}

/** The one of the two that is in use. */
export const using = (desk: OnDesk, half: Half): OnDesk => (!desk[half] || desk.use === half ? desk : settled({ ...desk, use: half }));
/** The sheet `key` is the one in use. */
export function usingSheet(desk: OnDesk, key: number): OnDesk {
  const half = halfAt(desk, key);
  return half ? using(desk, half) : desk;
}

/** The web page `thing` was browsed to `url`, whose title is `title` (the pane says so as it goes). */
export function browsed(desk: OnDesk, thing: string, url: string, title: string): OnDesk {
  const was = desk.web?.[thing];
  if (!isWeb(thing) || (was ? was.url === url && was.title === title : url === thing && !title)) return desk;
  const rest = Object.entries(desk.web ?? {}).filter(([one]) => one !== thing);
  return { ...desk, web: Object.fromEntries([...rest, [thing, { url, title }]].slice(-KEPT_MAX)) };
}
/** The web page `thing` is where it was first opened again: opened anew from a link. */
export function forgot(desk: OnDesk, thing: string): OnDesk {
  if (!desk.web?.[thing]) return desk;
  const { [thing]: _gone, ...rest } = desk.web;
  return { ...desk, web: rest };
}
/** Where the web page `thing` is now: the address it was browsed to, else the one it was opened at. */
export const webAt = (desk: OnDesk, thing: string): string => desk.web?.[thing]?.url ?? thing;

/** The conversation a question asked under the one in use goes on with: the one in use, when it is a conversation; the
 * last one asked about the one in use; null for a new one. */
export function goesOnAt(desk: OnDesk): string | null {
  const used = inUse(desk);
  if (used !== null && isTalk(used)) return talkOf(used);
  return desk.talk && desk.talk.about === used ? desk.talk.id : null;
}
/** A question asked under the one in use went to the conversation `id` (§6.1): it opens beside what it was asked about,
 * in use, and what gave way for it comes back when it is closed. Asked under a conversation, that one's sheet turns to
 * `id` when it is another one now, and nothing else moves. */
export function asked(desk: OnDesk, id: string): OnDesk {
  const thing = talkThing(id), used = inUse(desk), there = otherHalf(desk.use);
  if (used === null) return filled(desk, thing);
  if (used === thing || used === MAIN_TALK) return desk;
  if (isTalk(used)) return turned(desk, desk[desk.use]!.key, thing);
  const stood = desk[there]?.page;
  const gave = !stood || stood === thing ? undefined : isAnswer(desk, stood) ? desk.talk!.gave : stood;
  const talk: TalkAsked = { id, about: used, ...(gave ? { gave } : {}) };
  if (stood === thing) return using({ ...desk, talk: { ...talk, ...(desk.talk?.gave ? { gave: desk.talk.gave } : {}) } }, there);
  return settled({ ...desk, talk, [there]: stood ? { key: desk[there]!.key, page: thing } : sheet(thing), use: there });
}

/** What the address says is in use, or a page gone to from inside another: a thing already there is brought into use;
 * anything else fills the middle. */
export function arrived(desk: OnDesk, thing: string | null): OnDesk {
  if (thing === null) return cleared(desk);
  const half = halfOf(desk, thing);
  return half ? using(desk, half) : filled(desk, thing);
}
/** Two opened together, the left one first (a workbench, 「上次」). What is not there any more (`has`) is left out. */
export function laid(desk: OnDesk, pair: readonly (string | null)[], has: (page: string) => boolean): OnDesk {
  const [first, second] = pair.filter((one): one is string => !!one && (!isPage(one) || has(one)));
  if (!first) return desk;
  return second && !clash(first, second) ? put(desk, first, second, "left") : filled(desk, first);
}

/** The view before this one (‹), and the one gone back from (›). Kept up as pages are renamed or deleted (`movedTo`,
 * `stillThere`), so each shows what is still there. */
export function back(desk: OnDesk): OnDesk {
  const to = desk.past.at(-1);
  if (!to) return desk;
  return { ...shown(desk, to), past: desk.past.slice(0, -1), ahead: [viewOf(desk), ...desk.ahead].slice(0, PAST_MAX) };
}
export function forward(desk: OnDesk): OnDesk {
  const to = desk.ahead[0];
  if (!to) return desk;
  return { ...shown(desk, to), past: [...desk.past, viewOf(desk)].slice(-PAST_MAX), ahead: desk.ahead.slice(1) };
}
/** The middle as `view` has it. */
const shown = (desk: OnDesk, { left, right, use }: View): OnDesk => (left ? put(desk, left, right, use) : cleared(desk));
/** `next` after `was`, with the view `was` showed kept to go back to, when the change showed another (not for ‹ › themselves). */
export function remembered(was: OnDesk, next: OnDesk): OnDesk {
  if (next === was || next.past !== was.past || sameView(was, next)) return next;
  return { ...next, past: [...was.past, viewOf(was)].slice(-PAST_MAX), ahead: [] };
}

/** A page's id once `from` is `to`: its own, or that of a page under it. */
const nowAt = (from: string, to: string) => (page: string) => (page === from ? to : page.startsWith(`${from}/`) ? to + page.slice(from.length) : page);
/** Everything a desk names: what is out, and what it remembers. */
export const everyThing = (desk: OnDesk): string[] =>
  [desk.left?.page, desk.right?.page, desk.talk?.about, desk.talk?.gave, ...desk.last ?? [], ...[...desk.past, ...desk.ahead].flatMap((view) => [view.left, view.right])].filter((thing): thing is string => !!thing);
/** A page moved or renamed, with the pages under it: what is out, and what is remembered, follows it. */
export function movedTo(desk: OnDesk, from: string, to: string): OnDesk {
  const now = nowAt(from, to), maybe = (page: string | null) => page && now(page);
  if (!everyThing(desk).some((page) => now(page) !== page)) return desk;
  const view = (one: View): View => ({ ...one, left: maybe(one.left), right: maybe(one.right) });
  const { talk } = desk;
  return settled({
    ...desk, left: desk.left && { ...desk.left, page: now(desk.left.page) }, right: desk.right && { ...desk.right, page: now(desk.right.page) },
    last: desk.last && [now(desk.last[0]), maybe(desk.last[1])],
    ...(talk ? { talk: { ...talk, about: now(talk.about), ...(talk.gave ? { gave: now(talk.gave) } : {}) } } : {}),
    past: desk.past.map(view), ahead: desk.ahead.map(view),
  });
}

/** Only what is still there (`has`): a page deleted, or moved from elsewhere, leaves the desk and is forgotten. A sheet
 * that `holds` stays whatever became of its page: it may hold words not saved yet, and says itself what happened to it
 * (the notes' own banner); or its page was made a moment ago and no list has it yet. A web page and a conversation are
 * in no list of the notes: they stay. */
export function stillThere(desk: OnDesk, has: (page: string) => boolean, holds: (sheet: Sheet) => boolean = () => false): OnDesk {
  const there = (page: string | null) => page === null || !isPage(page) || has(page);
  const keep = (one: Sheet | null) => (one && (there(one.page) || holds(one)) ? one : null);
  const left = keep(desk.left), right = keep(desk.right), out = (page: string | null) => left?.page === page || right?.page === page;
  // A view that showed a page no longer there is none to go back to.
  const seen = (view: View) => there(view.left) && there(view.right);
  const past = desk.past.filter(seen), ahead = desk.ahead.filter(seen);
  const lost = desk.last?.some((one) => !there(one) && !out(one)), gone = !there(desk.talk?.gave ?? null);
  if (left === desk.left && right === desk.right && past.length === desk.past.length && ahead.length === desk.ahead.length && !lost && !gone) return desk;
  const [first, second] = (desk.last ?? []).filter((one): one is string => !!one && (there(one) || out(one)));
  const talk = gone ? { id: desk.talk!.id, about: desk.talk!.about } : desk.talk;
  return settled({ ...desk, left, right, use: (desk.use === "left" ? left : right) ? desk.use : otherHalf(desk.use), last: first ? [first, second ?? null] : null, talk, past, ahead });
}

/* ── Workbenches ── */

/** The workbench whose two these are, the left one at the left; one in use before one archived. */
export function benchOut<Row extends { archived: boolean; items: readonly BenchItem[] }>(desk: OnDesk, rows: readonly Row[]): Row | null {
  const pair = pairOf(desk);
  return pair && benchOfPair(pair, rows);
}
export function benchOfPair<Row extends { archived: boolean; items: readonly BenchItem[] }>([left, right]: Pair, rows: readonly Row[]): Row | null {
  const its = right === null ? [] : rows.filter(({ items }) => items.length === 2 && isThing(items[0], left) && isThing(items[1], right));
  return its.find((row) => !row.archived) ?? its[0] ?? null;
}

/** A thing as a page of the notes names it; null for one no page can (an address with a blank in it, a file named in
 * another app with a mark in its name that a link reads as its own). */
export function itemOf(thing: string): BenchItem | null {
  const talk = talkOf(thing);
  if (talk !== null) return /^[A-Za-z0-9_-]{1,64}$/.test(talk) ? { kind: "chat", id: talk } : null;
  if (isWeb(thing)) return /^\S{1,8000}$/.test(thing) ? { kind: "web", url: thing } : null;
  return thing.length <= 1000 && canName(thing) ? { kind: "page", page: thing } : null;
}
/** A web page as a thing here: its address as a page of the notes can say it, which is how the home node's lists name it.
 * Every address that comes in is made this. */
export const webThing = rowUrl;
export const itemsOf = (things: readonly (string | null)[]): BenchItem[] => things.flatMap((thing) => (thing === null ? [] : itemOf(thing) ?? []));
/** What an item is here. */
export const thingOf = (item: BenchItem): string => (item.kind === "page" ? item.page : item.kind === "web" ? item.url : talkThing(item.id));
/** Whether an item is this thing, however its address was written. */
export const isThing = (item: BenchItem, thing: string): boolean => { const one = itemOf(thing); return !!one && sameItem(item, one); };

/* ── Kept on this device ── */

/** Where a theme's middle, its reading places and the width of two unnamed ones are kept (`now`, which is no workbench's
 * id); a workbench's own width is kept under its id. */
export const deskScope = (goal: string, bench: string | null = null): string => `${goal}/${bench ?? "now"}`;
const KEY = (scope: string) => `zirma.desk.${scope}`;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const names = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string" && !!one) : []);

/** Where web pages were browsed to, as it was kept. */
function browsedIn(kept: unknown): Record<string, Browsed> {
  const out: [string, Browsed][] = [];
  for (const [thing, at] of Object.entries(kept && typeof kept === "object" ? kept : {})) {
    const { url, title } = (at ?? {}) as { url?: unknown; title?: unknown };
    if (isWeb(thing) && typeof url === "string" && isWeb(url)) out.push([thing, { url, title: text(title).slice(0, 300) }]);
  }
  return Object.fromEntries(out.slice(-KEPT_MAX));
}
/** The middle as it was left, read as carefully as anything kept in the browser. */
export function restored(kept: unknown): OnDesk {
  if (!kept || typeof kept !== "object") return EMPTY;
  const k = kept as Record<string, unknown>, saved = (page: unknown) => (text(page) ? sheet(text(page)) : null);
  const said = (k.talk ?? {}) as Record<string, unknown>, [first, second] = names(k.last), web = browsedIn(k.web);
  return settled({
    ...EMPTY, left: saved(k.left), right: saved(k.right), use: k.use === "right" ? "right" : "left", last: first ? [first, second ?? null] : null,
    ...(Object.keys(web).length ? { web } : {}),
    ...(text(said.id) ? { talk: { id: text(said.id), about: text(said.about), ...(text(said.gave) ? { gave: text(said.gave) } : {}) } } : {}),
  });
}
export const keptAs = ({ left, right, use, last, web, talk }: OnDesk) => ({
  left: left?.page ?? null, right: right?.page ?? null, use, ...(last ? { last } : {}), ...(web && Object.keys(web).length ? { web } : {}), ...(talk ? { talk } : {}),
});

/** A theme's middle, as this device last had it. */
export const readDesk = (goal: string): OnDesk => restored(readValue(KEY(deskScope(goal))));
export const keepDesk = (goal: string, desk: OnDesk): void => writeValue(KEY(deskScope(goal)), keptAs(desk));
/** What is in use there, what is out beside it, and what the conversation in use was asked about: read by the workspace's
 * page to say what is open (page.tsx), without the desk itself. */
export const keptInUse = (goal: string): string | null => inUse(readDesk(goal));
export const keptBeside = (goal: string): string | null => besideOf(readDesk(goal));
export function keptTalkAbout(goal: string): string | null {
  const desk = readDesk(goal), used = inUse(desk);
  return used && desk.talk && talkOf(used) === desk.talk.id ? desk.talk.about : null;
}

/** Where each page was read and written in this theme (desk.md §3.2 step 2): kept apart for each theme, so a page read
 * in one does not move it in another. The pages most lately left, at most `PLACES`. */
const PLACES_KEY = (goal: string) => `${KEY(deskScope(goal))}.places`;
const PLACES = 60;
const isAt = (value: unknown): value is { block: number; print: string | null } => {
  const at = value as { block?: unknown; print?: unknown } | null;
  return !!at && typeof at === "object" && Number.isInteger(at.block) && (at.print === null || typeof at.print === "string");
};
function placeFrom(value: unknown): NotePlace | null {
  const kept = value as { top?: unknown; caret?: unknown } | null;
  if (!kept || typeof kept !== "object" || !isAt(kept.top) || typeof (kept.top as { dy?: unknown }).dy !== "number") return null;
  const top = kept.top as NotePlace["top"];
  const caret = isAt(kept.caret) && Number.isInteger((kept.caret as { at?: unknown }).at) ? kept.caret as NonNullable<NotePlace["caret"]> : undefined;
  return { top: { block: top.block, print: top.print, dy: top.dy }, ...(caret ? { caret: { block: caret.block, print: caret.print, at: caret.at } } : {}) };
}
const placesOf = (goal: string): [string, unknown][] => {
  const kept = readValue(PLACES_KEY(goal));
  return Array.isArray(kept) ? kept.filter((one): one is [string, unknown] => Array.isArray(one) && typeof one[0] === "string") : [];
};
const keepPlaces = (goal: string, places: readonly [string, unknown][]) => writeValue(PLACES_KEY(goal), places.slice(0, PLACES));
export function placeOn(goal: string, page: string): NotePlace | null {
  const one = placesOf(goal).find(([id]) => id === page);
  return one ? placeFrom(one[1]) : null;
}
export const keepPlace = (goal: string, page: string, place: NotePlace): void =>
  keepPlaces(goal, [[page, place], ...placesOf(goal).filter(([id]) => id !== page)]);
/** A page moved or renamed, with the pages under it: where each was read goes with it (as `movedTo` does for the desk). */
export function placesMoved(goal: string, from: string, to: string): void {
  const kept = placesOf(goal), now = nowAt(from, to);
  if (kept.some(([id]) => now(id) !== id)) keepPlaces(goal, kept.map(([id, place]) => [now(id), place]));
}
