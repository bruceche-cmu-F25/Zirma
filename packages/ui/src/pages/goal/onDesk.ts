/** What is in the middle of a thing's desk (docs/design/workbench.md §16.19, 一主一旁): the page being worked on (the
 * main, a page of the notes) and at most one thing beside it (a web page, another page, or a conversation with Zirma),
 * one of the two in use. There are no tabs and nothing to tidy: what the desk shows is all that is out.
 *
 * A thing here is a page of the notes, by its id; a web page, by the address it was taken out at (where it has been
 * browsed to since is kept in `web`, so the address stays the same while one browses); or a conversation, `talk:` and
 * its id (§16.17 6). The main is always a page, so the middle holds one web page at most, as the Mac app has one
 * browser pane (dev-terminal-browser.md §5). A web page or a conversation with no page beside it has the middle alone.
 *
 * Where a thing goes (§16.19 3):
 * 1. A page from the side is the main. What stood beside it last time comes back with it; with nothing remembered,
 *    what is beside stays. 「放在旁边」 in the side puts a page beside.
 * 2. A link in a page, a question asked under it, a link or a conversation from the side: beside, in place of what was.
 * 3. 「收起」 puts away what is beside. Put away after a question, a conversation leaves what stood beside before it.
 * 4. ‹ › go back to the view before, and forward again (`back`, `forward`): kept while the desk is open, not stored.
 *
 * Every change is a function from one state to the next; nothing here draws. Which thing is in use is also the page's
 * address (modules.ts `deskItem`), so Zirma is told about that one. Kept on this device (§16.8, §16.12 #6): it changes
 * many times a day, and is no part of the thing's own pages. */
import { isTalk, isWeb, talkOf, talkThing } from "../../modules.ts";
import { storedJson, storeJson } from "../../stored.ts";

export { isTalk, isWeb, talkOf, talkThing };

/** One of the two in the middle. Its key stays while it is there, whatever it shows: going to another page inside it,
 * or changing sides, redraws nothing. */
export interface Sheet { key: number; page: string }
/** Which of the two is meant: the main, or the thing beside it. */
export type Half = "main" | "beside";
/** What the middle shows, for ‹ ›. */
export interface View { main: string | null; beside: string | null; use: Half }

export interface OnDesk {
  /** The page being worked on; null with nothing in the middle, or a web page or a conversation alone there. */
  main: Sheet | null;
  /** The one thing beside it; alone in the middle when there is no main (never a page then). */
  beside: Sheet | null;
  /** Which of the two is in use: the ask bar is at its foot, and the address names it. */
  use: Half;
  /** What stood beside each page when it was last the main, to come back with it (§16.19 先按建议定的 2). */
  near: Readonly<Record<string, string>>;
  /** 「放大」: the web page beside has the whole middle; the main stays where it is, out of sight. */
  wide: boolean;
  /** The web pages opened on this desk, newest first: the side's 「链接」. */
  links: readonly string[];
  /** The conversations had on this desk, newest first, by id: the side's 「对话」. */
  talks: readonly string[];
  /** Where each web page has been browsed to since it was taken out, and that page's title. Absent: where it was. */
  web?: Readonly<Record<string, Browsed>>;
  /** The desk's conversation: the one a question goes on with (`goesOnAt`). */
  talk?: Readonly<TalkAsked>;
  /** The views before this one, oldest first, and the ones gone back from: ‹ › (not stored). */
  past: readonly View[];
  ahead: readonly View[];
}
export interface Browsed { url: string; title: string }
/** A conversation on the desk: what it was asked about (a thing on the desk, or "" for none), and what stood beside
 * before it came (`back`), for 「收起」. */
export interface TalkAsked { id: string; about: string; back: string | null }

/** No more rows than this in each of the side's 「链接」 and 「对话」: the oldest goes when another comes. */
export const KEPT_MAX = 8;
/** No more views than this to go back to. */
export const PAST_MAX = 30;
/** No more pages remembered with what stood beside them. */
const NEAR_MAX = 60;
export const EMPTY: OnDesk = { main: null, beside: null, use: "main", near: {}, wide: false, links: [], talks: [], past: [], ahead: [] };

let keys = 0;
const sheet = (page: string): Sheet => ({ key: ++keys, page });
const KEY = (goal: string) => `zirma.desk.${goal}`;
const names = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string" && !!one) : []);
/** A page of the notes: neither a web page nor a conversation. */
export const isPage = (thing: string): boolean => !isWeb(thing) && !isTalk(thing);
const first = (list: readonly string[], thing: string) => [thing, ...list.filter((one) => one !== thing)].slice(0, KEPT_MAX);

/** The thing in use; null when the middle is empty. */
export const inUse = (desk: OnDesk): string | null => (desk.use === "beside" ? desk.beside : desk.main)?.page ?? null;
/** The other of the two, when two are out. */
export const besideOf = (desk: OnDesk): string | null => (desk.main && desk.beside ? (desk.use === "main" ? desk.beside : desk.main).page : null);
/** Where a thing is in the middle, if it is there. */
export const halfOf = (desk: OnDesk, thing: string): Half | null => (desk.main?.page === thing ? "main" : desk.beside?.page === thing ? "beside" : null);
/** What the middle shows. */
export const viewOf = (desk: OnDesk): View => ({ main: desk.main?.page ?? null, beside: desk.beside?.page ?? null, use: desk.use });
const sameView = (a: OnDesk, b: OnDesk) => a.main?.page === b.main?.page && a.beside?.page === b.beside?.page;

/** The desk as its rules have it after any change: a page alone is the main; the one in use is one that is there; 「放大」
 * only for a web page beside a page; each page remembers what stands beside it; what is beside heads its list in the
 * side; the desk's conversation is the one beside, when one is; a web page's address is kept only while it is listed. */
function settled(desk: OnDesk): OnDesk {
  let { main, beside, use, near, links, talks, talk } = desk;
  if (!main && beside && isPage(beside.page)) [main, beside] = [beside, null];
  if (beside && main && beside.page === main.page) beside = null;
  if (use === "beside" && !beside) use = "main";
  else if (use === "main" && !main && beside) use = "beside";
  const wide = desk.wide && !!main && !!beside && isWeb(beside.page);
  if (main) {
    const { [main.page]: _was, ...rest } = near;
    const kept = Object.entries(beside ? { ...rest, [main.page]: beside.page } : rest);
    near = Object.fromEntries(kept.slice(-NEAR_MAX));
  }
  const by = beside?.page;
  if (by && isWeb(by) && links[0] !== by) links = first(links, by);
  const said = by ? talkOf(by) : null;
  if (said && talks[0] !== said) talks = first(talks, said);
  // A conversation beside that the desk has no word of (kept by an older version): what it was asked about is not
  // known, so it says nothing of it rather than guess.
  if (said && talk?.id !== said) talk = { id: said, about: "", back: null };
  const web = desk.web && Object.fromEntries(Object.entries(desk.web).filter(([thing]) => links.includes(thing)));
  const { web: _web, talk: _talk, ...rest } = desk;
  return { ...rest, main, beside, use, near, wide, links, talks, ...(web && Object.keys(web).length ? { web } : {}), ...(talk ? { talk } : {}) };
}

/** The middle with `main` and `beside` in it, `use` in use. A thing already out keeps its sheet, whichever side it is
 * on now; a new one takes the sheet of a thing that leaves (that half's first), else a new sheet. */
function put(desk: OnDesk, main: string | null, beside: string | null, use: Half, more: Partial<OnDesk> = {}): OnDesk {
  const out = [desk.main, desk.beside].filter((one): one is Sheet => !!one);
  const free = out.filter((one) => one.page !== main && one.page !== beside);
  const take = (thing: string | null, was: Sheet | null): Sheet | null => {
    if (thing === null) return null;
    const own = out.find((one) => one.page === thing);
    if (own) return own;
    const spare = was && free.includes(was) ? was : free[0];
    if (!spare) return sheet(thing);
    free.splice(free.indexOf(spare), 1);
    return { ...spare, page: thing };
  };
  const nextMain = take(main, desk.main);
  return settled({ ...desk, ...more, main: nextMain, beside: take(beside, desk.beside), use });
}

/** A page from the side (§16.19 3.1): it is the main, and in use. What stood beside it last time comes back with it;
 * with nothing remembered, what is beside stays, and the page beside pressed changes places with the main. A web page
 * or a conversation goes beside instead. */
export function toMain(desk: OnDesk, page: string): OnDesk {
  if (!isPage(page)) return toBeside(desk, page, true);
  if (desk.main?.page === page) return using(desk, "main");
  const remembered = desk.near[page];
  const kept = desk.beside?.page === page ? desk.main?.page ?? null : desk.beside?.page ?? null;
  return put(desk, page, remembered && remembered !== page ? remembered : kept, "main", { wide: false });
}

/** A link pressed in a page, or a link, a conversation or 「放在旁边」 in the side (§16.19 3.2): it goes beside, in place of
 * what was there. `use`: it is the one in use (opened to be looked at); otherwise the one in use stays so (a link pressed
 * while writing). With no main, a page is the main. */
export function toBeside(desk: OnDesk, thing: string, use = false): OnDesk {
  if (isTalk(thing)) return talkBack(desk, thing);
  const at = halfOf(desk, thing);
  if (at) return use && at !== desk.use ? settled({ ...desk, use: at }) : desk;
  if (!desk.main && isPage(thing)) return put(desk, thing, desk.beside?.page ?? null, "main");
  return put(desk, desk.main?.page ?? null, thing, use ? "beside" : desk.use);
}

/** Opened from a card of the overview: a page is the main, as from the side, since it is what the user went to the
 * desk for; a web page goes beside, in use. */
export const fromOverview = (desk: OnDesk, thing: string): OnDesk => (isPage(thing) ? toMain(desk, thing) : toBeside(desk, thing, true));

/** The sheet `key` shows another page (the user went on to it inside that sheet, or the page was renamed). When the
 * other one already shows that page, that one is only brought into use. A sheet no longer there: as from the side. */
export function turnTo(desk: OnDesk, key: number, page: string): OnDesk {
  const half: Half | null = desk.main?.key === key ? "main" : desk.beside?.key === key ? "beside" : null;
  if (!half) return toMain(desk, page);
  const other = half === "main" ? desk.beside : desk.main;
  if (other?.page === page) return settled({ ...desk, use: half === "main" ? "beside" : "main" });
  return settled({ ...desk, [half]: { ...desk[half]!, page }, use: half });
}

/** The sheet `key` leaves the middle (its page was deleted, or its making taken back). A page beside it is then the
 * main. */
export function setAside(desk: OnDesk, key: number): OnDesk {
  if (desk.beside?.key === key) return settled({ ...desk, beside: null, use: "main" });
  if (desk.main?.key === key) return settled({ ...desk, main: null, use: "beside" });
  return desk;
}

/** 「收起」 (§16.19 3.3): what is beside goes away and the main has the middle; a conversation leaves what stood beside
 * before it came. */
export function putAway(desk: OnDesk): OnDesk {
  if (!desk.beside) return desk;
  if (isTalk(desk.beside.page)) return folded(desk);
  return put(desk, desk.main?.page ?? null, null, "main");
}

/** The conversation beside is put away: what stood beside before the question comes back, as far as it is not the main. */
export function folded(desk: OnDesk): OnDesk {
  if (!desk.beside || !isTalk(desk.beside.page)) return desk;
  const back = desk.talk?.back;
  return put(desk, desk.main?.page ?? null, back && back !== desk.main?.page && !isTalk(back) ? back : null, "main");
}

/** 「放大」: the web page beside has the whole middle, or gives the main its half back. */
export const widened = (desk: OnDesk, wide: boolean): OnDesk => (desk.wide === wide ? desk : settled({ ...desk, wide, use: wide ? "beside" : desk.use }));

/** The one of the two that is in use. The main brought into use while the web page beside has the whole middle gets
 * its half back. */
export function using(desk: OnDesk, half: Half): OnDesk {
  if (!desk[half] || (desk.use === half && !(half === "main" && desk.wide))) return desk;
  return settled({ ...desk, use: half, wide: half === "main" ? false : desk.wide });
}
/** The sheet `key` is the one in use. */
export const usingSheet = (desk: OnDesk, key: number): OnDesk => (desk.main?.key === key ? using(desk, "main") : desk.beside?.key === key ? using(desk, "beside") : desk);

/** The web page `thing` was browsed to `url`, whose title is `title` (the pane says so as it goes). */
export function browsed(desk: OnDesk, thing: string, url: string, title: string): OnDesk {
  const was = desk.web?.[thing];
  if (!isWeb(thing) || (was ? was.url === url && was.title === title : url === thing && !title)) return desk;
  return { ...desk, web: { ...desk.web, [thing]: { url, title } } };
}
/** The web page `thing` is where it was taken out again: opened anew from a link. */
export function forgot(desk: OnDesk, thing: string): OnDesk {
  if (!desk.web?.[thing]) return desk;
  const { [thing]: _gone, ...rest } = desk.web;
  return { ...desk, web: rest };
}
/** Where the web page `thing` is now: the address it was browsed to, else the one it was taken out at. */
export const webAt = (desk: OnDesk, thing: string): string => desk.web?.[thing]?.url ?? thing;

/** The desk's conversation: its id and what it was asked about; null when there is none. */
export const talkOn = (desk: OnDesk): { id: string; about: string } | null => (desk.talk ? { id: desk.talk.id, about: desk.talk.about } : null);

/** The conversation a question asked under the one in use goes on with: the one in use, when it is a conversation; the
 * desk's own, when it was asked about the one in use; null for a new one. */
export function goesOnAt(desk: OnDesk): string | null {
  const used = inUse(desk);
  if (used !== null && isTalk(used)) return talkOf(used);
  return desk.talk && desk.talk.about === (used ?? "") ? desk.talk.id : null;
}

/** A question asked under the one in use went to the conversation `id` (§16.19 改成什么 6): it comes beside the page it
 * was asked under, in use, in place of what was there, which 「收起」 brings back. Asked under the page beside the main,
 * that page is the main now (its sheet moves, nothing is drawn again), and the main before is what 「收起」 brings
 * back. Asked under a web page beside, the conversation takes its place. Asked under the conversation itself, nothing
 * moves. */
export function asked(desk: OnDesk, id: string): OnDesk {
  const thing = talkThing(id), used = inUse(desk);
  if (used === thing) return desk;
  if (desk.beside?.page === thing) return settled({ ...desk, use: "beside" });
  if (desk.use === "beside" && desk.main && desk.beside && isPage(desk.beside.page)) {
    return put(desk, desk.beside.page, thing, "beside", { talk: { id, about: desk.beside.page, back: desk.main.page } });
  }
  return put(desk, desk.main?.page ?? null, thing, "beside", { talk: { id, about: used ?? "", back: desk.beside?.page ?? null } });
}

/** The conversation `thing` opened from the side, or named by the address: beside, in use, in place of what was there,
 * which 「收起」 brings back. The desk's own keeps what it was asked about; of another the desk does not know it, and
 * says nothing of it (it was maybe asked on another page, or another day). */
function talkBack(desk: OnDesk, thing: string): OnDesk {
  if (desk.beside?.page === thing) return desk.use === "beside" ? desk : settled({ ...desk, use: "beside" });
  const id = talkOf(thing)!;
  const back = desk.beside && !isTalk(desk.beside.page) ? desk.beside.page : null;
  const about = desk.talk?.id === id ? desk.talk.about : "";
  return put(desk, desk.main?.page ?? null, thing, "beside", { talk: { id, about, back } });
}

/** Nothing in the middle (the address `<id>/d`). */
export const laidOut = (desk: OnDesk): OnDesk => (desk.main || desk.beside ? put(desk, null, null, "main") : desk);

/** What the address says is in use (null: nothing in the middle): a thing already there is only brought into use; a
 * page comes as from the side; anything else goes beside, in use. */
export function arrived(desk: OnDesk, thing: string | null): OnDesk {
  if (thing === null) return laidOut(desk);
  const at = halfOf(desk, thing);
  return at ? using(desk, at) : toMain(desk, thing);
}

/** The view before this one (‹), and the one gone back from (›): each thing as far as it is still there. */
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
const shown = (desk: OnDesk, view: View): OnDesk => put(desk, view.main, view.beside, view.use, { wide: false });
/** `next` after `was`, with the view `was` showed kept to go back to, when the change showed another (not for ‹ › themselves). */
export function remembered(was: OnDesk, next: OnDesk): OnDesk {
  if (next === was || next.past !== was.past || sameView(was, next)) return next;
  return { ...next, past: [...was.past, viewOf(was)].slice(-PAST_MAX), ahead: [] };
}

/** A page moved or renamed, with the pages under it: what is out, and what is remembered, follows it. */
export function movedTo(desk: OnDesk, from: string, to: string): OnDesk {
  const now = (page: string) => (page === from ? to : page.startsWith(`${from}/`) ? to + page.slice(from.length) : page);
  const all = [desk.main?.page, desk.beside?.page, ...Object.keys(desk.near), ...Object.values(desk.near), desk.talk?.about, desk.talk?.back];
  if (!all.some((page) => page && now(page) !== page)) return desk;
  const sheetNow = (one: Sheet | null) => (one && { ...one, page: now(one.page) });
  return settled({
    ...desk, main: sheetNow(desk.main), beside: sheetNow(desk.beside),
    near: Object.fromEntries(Object.entries(desk.near).map(([page, by]) => [now(page), now(by)])),
    ...(desk.talk ? { talk: { ...desk.talk, about: now(desk.talk.about), back: desk.talk.back && now(desk.talk.back) } } : {}),
  });
}

/** Only what is still there (`has`): a page deleted, or moved from elsewhere, leaves the desk and is forgotten. A sheet
 * that `holds` stays whatever became of its page: it may hold words not saved yet, and says itself what happened to it
 * (the notes' own banner); or its page was made a moment ago and no list has it yet. A web page and a conversation are
 * in no list of the notes: they stay. */
export function stillThere(desk: OnDesk, has: (page: string) => boolean, holds: (sheet: Sheet) => boolean = () => false): OnDesk {
  const there = (page: string) => !isPage(page) || has(page);
  const keep = (one: Sheet | null) => (!one || there(one.page) || holds(one) ? one : null);
  const main = keep(desk.main), beside = keep(desk.beside);
  const near = Object.entries(desk.near).filter(([page, by]) => there(page) && there(by));
  if (main === desk.main && beside === desk.beside && near.length === Object.keys(desk.near).length) return desk;
  return settled({ ...desk, main, beside, use: desk.use === "beside" ? (beside ? "beside" : "main") : main ? "main" : "beside", near: Object.fromEntries(near) });
}

/* ── Kept on this device ── */

/** The thing in use, the one beside it, and what the desk's conversation was asked about, as last kept for `goal`,
 * read without setting a desk up: what a question from the desk says (page.tsx), and where its folder opens again. */
export const keptInUse = (goal: string): string | null => inUse(readDesk(goal));
export const keptBeside = (goal: string): string | null => besideOf(readDesk(goal));
export const keptTalkAbout = (goal: string): string | null => readDesk(goal).talk?.about || null;

/** The desk as it was left, read as carefully as anything kept in the browser. A desk kept before §16.19 (a row of tabs
 * and one or two of them in the middle) keeps what was in the middle: its page the main, the other beside. */
export function restored(kept: unknown): OnDesk {
  if (!kept || typeof kept !== "object") return EMPTY;
  const k = kept as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  let main: string | null, beside: string | null, use: Half, near: Record<string, string> = {}, links: string[], talks: string[], talk: TalkAsked | null = null;
  if ("mid" in k || "row" in k) {
    const middle = [...new Set(names(k.mid))].slice(0, 2);
    const row = names(k.row);
    main = middle.find(isPage) ?? null;
    beside = middle.find((one) => one !== main) ?? null;
    use = middle[k.use === 1 && middle.length === 2 ? 1 : 0] === beside && beside ? "beside" : "main";
    links = [...new Set([...middle, ...row].filter(isWeb))].slice(0, KEPT_MAX);
    talks = [...new Set([...middle, ...row].filter(isTalk).map((one) => talkOf(one)!))].slice(0, KEPT_MAX);
    const said = (k.talk ?? {}) as { about?: unknown; back?: unknown };
    const id = talks[0];
    if (id) talk = { id, about: text(said.about), back: names(said.back).find((one) => !isTalk(one) && one !== main) ?? null };
  } else {
    main = text(k.main) && isPage(text(k.main)) ? text(k.main) : null;
    beside = text(k.beside) && text(k.beside) !== main ? text(k.beside) : null;
    use = k.use === "beside" ? "beside" : "main";
    if (k.near && typeof k.near === "object") {
      for (const [page, by] of Object.entries(k.near as Record<string, unknown>)) if (isPage(page) && typeof by === "string" && by && by !== page) near[page] = by;
    }
    links = [...new Set(names(k.links).filter(isWeb))].slice(0, KEPT_MAX);
    talks = [...new Set(names(k.talks))].slice(0, KEPT_MAX);
    const said = (k.talk ?? {}) as { id?: unknown; about?: unknown; back?: unknown };
    if (text(said.id)) talk = { id: text(said.id), about: text(said.about), back: text(said.back) || null };
  }
  const been: Record<string, Browsed> = {};
  if (k.web && typeof k.web === "object") {
    for (const [thing, at] of Object.entries(k.web as Record<string, unknown>)) {
      const { url, title } = (at ?? {}) as { url?: unknown; title?: unknown };
      if (isWeb(thing) && typeof url === "string" && isWeb(url)) been[thing] = { url, title: text(title).slice(0, 300) };
    }
  }
  return settled({
    ...EMPTY, main: main ? sheet(main) : null, beside: beside ? sheet(beside) : null, use, near, wide: k.wide === true, links, talks,
    ...(Object.keys(been).length ? { web: been } : {}), ...(talk ? { talk } : {}),
  });
}
export const keptAs = (desk: OnDesk) => ({
  main: desk.main?.page ?? null, beside: desk.beside?.page ?? null, use: desk.use, near: desk.near, links: desk.links, talks: desk.talks,
  ...(desk.wide ? { wide: true } : {}), ...(desk.web && Object.keys(desk.web).length ? { web: desk.web } : {}), ...(desk.talk ? { talk: desk.talk } : {}),
});

export const readDesk = (goal: string): OnDesk => restored(storedJson(KEY(goal)));
export function keepDesk(goal: string, desk: OnDesk): void {
  storeJson(KEY(goal), keptAs(desk));
}
