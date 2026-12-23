/** A goal has one Home and a directory of desks. Keep the editor tree alive on page changes
 * within a desk. Switching desks saves the current sheets and mounts a fresh tree for the new scope. */
import { useTell } from "../../shell/Tell.tsx";
import { Preview } from "./Preview.tsx";
import { useDeskNav } from "./DeskNav.tsx";
import { idNow, putOnBench, saveBook } from "./benchBook.ts";
import { activate, activeRow, addDesk, deskScope, moveAcrossDesks, visited, newId, type Desks } from "./desks.ts";
import { useDeskBook } from "./useBenches.ts";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { siteOf, type BenchItem, type GoalDetail, type GoalSummary } from "@zirma/module-goals/types";
import type { Conversation } from "@zirma/protocol";
import type { NotesSnapshot } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { desktop } from "../../desktop.ts";
import { deskItem, deskPage, snapshotOf, type ThingPlace } from "../../modules.ts";
import { Icon } from "../../shell/icons.tsx";
import type { PageBar } from "../../shell/page.ts";
import { query } from "../../reads.ts";
import { useRead } from "../../useRead.ts";
import { Notes, notesShared, type NotesPart } from "../note/Notes.tsx";
import { useWidgetWorld, WidgetWorldContext, type WidgetWorld } from "../note/widgets/world.ts";
import { bare, Desk, ONE_UNDER, type Change, type ForNotes, type Words } from "./Desk.tsx";
import { Home, homePage, type HomeLink, type HomeTalk } from "./Home.tsx";
import { keptAddress, useAddLink, useCoverHolds, usePins } from "./homeCover.ts";
import type { Room } from "./PutBeside.tsx";
import {
  arrived, asked, back, browsed, forgot, forward, fromHome, goesOnAt, halfOf, hasDesk, inUse, intoUse, isTalk, isWeb, keepDesk, laidFrom, movedTo, nextTo, readDesk, remembered, replaceHalf, EMPTY, sidesOf, stillThere, talkOn,
  talkThing, thingsOn, toBeside, webAt, type OnDesk,
} from "./onDesk.ts";
import { nameOf, talkTitle } from "./names.tsx";
import { TalkSheet, type DeskTalk, type KeepTalk } from "./TalkSheet.tsx";
import { ThreadDraftsContext, useThreadDrafts, type ThreadPageKind } from "./ThreadDrafts.tsx";
import { WebEye } from "./WebEye.tsx";

const PAGE = "goal.home";
const NONE_SETTLED: GoalDetail["settled"] = [];
const NONE_REVISED: GoalDetail["revised"] = [];
/** How long a sheet the desk opened with waits for its page to be listed, before it is taken for gone. */
const UNSURE_MS = 5000;
/** How long a page made, renamed or moved here a moment ago counts as there while no list has it yet. */
const KNOWN_MS = 5000;
/** How long the words a link pointed at stay marked in the page it opened. */
const FLASH_MS = 4000;

export interface FolderActions {
  preview(page: string): void;
  leave(go: () => void): void;
}
interface InsideProps {
  actions: { current: FolderActions | null };
  thing: GoalSummary;
  /** Its main thread as the thing was last read (goal.detail): the conversation, the drafts agreed and the changes
   * asked in it, and its two pages; null until the thing is read. */
  main: Pick<GoalDetail, "thread" | "settled" | "revised" | "pages"> | null;
  /** Reads the thing again (a draft came, went, or was agreed). */
  reread(): void;
  /** What the thing is for, for its Home: empty while the user has not written it. */
  sentence: string;
  /** That the thing itself could not be read, with the way to try again, for its Home; null while it could. */
  problem: ReactNode;
  /** What the address names: the Home, or the Desk with the thing in use, or none. */
  where: ThingPlace;
  notes: NotesSnapshot | undefined;
  covers: ReadonlySet<string>;
  /** The pages of long-term things, which the notes' own lists leave out: a page from outside the folder is shown
   * as it is on the notes' page. */
  hidden: ReadonlySet<string>;
  side: HTMLElement | null;
  /** The top bar's part that is the page's, for ‹ › through what the Desk showed; null where there is none. */
  bar: PageBar | null;
  go(page: string, item?: string): void;
  /** Above the side's search: the way out of the folder, and whose it is. The rows to its two places come under the search. */
  head: ReactNode;
  /** The sites Zirma may read on this desk (the goal's `reads:`), null until the goal is read; and the way to change
   * them, from a web page's bar. */
  reads: readonly string[] | null;
  setReads(next: string[]): void;
  /** What a conversation on the Desk or the Home is drawn with. */
  talk: DeskTalk;
  /** Every conversation, for the names of the desk's. */
  conversations: readonly Conversation[] | undefined;
  forNotes: ForNotes;
}

export function Inside(props: InsideProps) {
  const { thing, where, go } = props;
  const tell = useTell();
  const book = useDeskBook(thing);
  // The desk to come, while the goal has none open: the id it is made by, another once that one is made.
  const next = useRef("");
  if (!next.current || book.rows.some((row) => row.id === next.current)) next.current = newId();
  const id = where.deskId ? idNow(thing.id, where.deskId) : book.last ?? next.current;
  const missing = !!where.deskId && !activeRow(book, id);
  useEffect(() => {
    if (missing) { tell.say({ text: t("desks.missing") }); go(PAGE, thing.id); }
  }, [missing, tell, go, thing.id]);
  const save = useCallback((next: Desks) => saveBook(thing.id, book, next), [thing.id, book]);
  // A legacy link or the first material opened on Home can start a desk without a naming dialog.
  const live = !where.desk || missing ? book : activeRow(book, id) ? activate(book, id) : addDesk(book, id, "");
  useEffect(() => { if (live !== book) save(live); }, [live, book, save]);
  const { waits, turn } = useLaidOut(props, id, missing);
  if (missing) return null;
  return <Workspace key={`${id}/${turn}`} {...props} id={id} book={live} save={save} waits={waits} />;
}

/** A desk this device never had open is laid out from what its workbench holds, before its middle is drawn. `waits`: that
 * is still being read; `turn`: another once it is laid out, to be drawn from there. Not read, the desk opens with
 * nothing on it, and is laid out another time. */
function useLaidOut({ thing, where, notes, go }: InsideProps, id: string, missing: boolean): { waits: boolean; turn: number } {
  const scope = deskScope(thing.id, id);
  // Once drawn it is the user's to lay out, also one with nothing on it yet.
  const drawn = useRef("");
  const theirs = !missing && drawn.current !== scope && !hasDesk(scope) && thing.benches.some((one) => one.id === id);
  const { data, failed } = useRead<{ items: BenchItem[] }>(theirs ? query("goal.bench", { id: thing.id, bench: id }) : null);
  const [turn, setTurn] = useState(0);
  const pages = notes?.pages;
  const bare = where.desk && deskPage(thing, where) === null && !where.web && !where.talk;
  useEffect(() => {
    if (!theirs || !data?.items.length || !pages) return;
    const desk = laidFrom(data.items, (page) => pages.some((one) => one.id === page));
    keepDesk(scope, desk);
    setTurn((n) => n + 1);
    // The address says what is in use, as for any desk.
    if (bare && inUse(desk)) go(PAGE, deskItem(thing, inUse(desk), where.deskId && id));
  }, [theirs, data, pages, scope, bare, go, thing, where.deskId, id]);
  const waits = theirs && !failed && (!data || !!data.items.length);
  if (!waits && !missing) drawn.current = scope;
  return { waits, turn };
}

function Workspace({ id, book, save, waits, actions, thing, main, reread, sentence, problem, where, notes, covers, hidden, side, bar, go, head, reads, setReads, talk, conversations, forNotes }: InsideProps & { id: string; book: Desks; save(next: Desks): void; waits: boolean }) {
  const scopeKey = deskScope(thing.id, id);
  /** The desk's part of an address: none while it is the goal's only one and was come to without it. */
  const routeId = !activeRow(book, id) || (book.rows.length <= 1 && !where.deskId) ? undefined : id;
  const named = where.web ?? where.talk ?? deskPage(thing, where);
  /** The Home is shown, not the Desk: what is out stays as it was left, and nothing of it is in use here. */
  const over = !where.desk;
  useEffect(() => visited(thing.id, over ? null : id), [thing.id, over, id]);
  const [shared] = useState(notesShared);
  const [desk, setDesk] = useState<OnDesk>(() => (over ? readDesk(scopeKey) : arrived(readDesk(scopeKey), named)));
  // The address is where the thing in use is said: when it changes (from elsewhere, or by a part of this desk), the
  // desk follows it, and what it showed before is kept for ‹. The Home's address says nothing of the desk.
  const seen = over ? null : named;
  const [had, setHad] = useState<string | null>(seen);
  if (had !== seen) { setHad(seen); if (!over) setDesk((was) => remembered(was, arrived(was, named))); }
  const now = useRef({ desk, named, over, thing: thing.id });
  now.current = { desk, named, over, thing: thing.id };
  // The words a link pointed at (its heading), for the sheet its page opens in: brought into view once, then let go.
  const [flash, setFlash] = useState<{ page: string; words: Words } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  const [width, setWidth] = useState(() => window.innerWidth);
  /** The desk's own width says whether two things can show side by side: not the window's (the folder's side stands
   * beside it, and Zirma's panel may be open). Measured as the desk is put on the page, before it is first seen, and
   * watched. */
  const sized = useCallback((desk: HTMLDivElement | null) => {
    if (!desk) return;
    setWidth(desk.getBoundingClientRect().width);
    const watcher = new ResizeObserver(([entry]) => { if (entry) setWidth(entry.contentRect.width); });
    watcher.observe(desk);
    return () => watcher.disconnect();
  }, []);
  /** A change to what is in the middle: drawn at once, and the address made to say which thing is now in use. `show`:
   * the desk is to be seen, from the Home too (a page from the side, a link on a card); otherwise a change made
   * while the Home shows (a page that left the notes) does not take it away. `step`: the view it replaces is kept
   * for ‹ (not for what the notes did by themselves). */
  const gone = useRef(false);
  const apply = useCallback((change: Change, show = false, step = true) => {
    if (gone.current) return;
    const was = now.current, changed = change(was.desk), next = step ? remembered(was.desk, changed) : changed;
    if (next !== was.desk) { now.current = { ...was, desk: next }; setDesk(next); }
    if (was.over ? show : next !== was.desk && inUse(next) !== was.named) go(PAGE, deskItem(thing, inUse(next), routeId));
  }, [go, thing, routeId]);

  // The layout is this device's; what is new on the desk is its workbench's too. What it had as it was opened was said
  // then. A desk with nothing on it yet is not kept: come to again, it is laid out from what was put on it elsewhere.
  const [said] = useState(() => new Set(thingsOn(readDesk(scopeKey))));
  useEffect(() => {
    const things = thingsOn(desk);
    if (things.length || hasDesk(scopeKey)) keepDesk(scopeKey, desk);
    const fresh = things.filter((one) => !said.has(one));
    if (!fresh.length) return;
    for (const one of fresh) said.add(one);
    putOnBench(thing, id, fresh);
  }, [scopeKey, desk, said, thing, id]);
  // The app's ‹ › go back through what the middle showed, then on to the page before.
  const stepBack = desk.past.length > 0, stepOn = desk.ahead.length > 0;
  useEffect(() => {
    if (!bar || over) return;
    bar.steps({ back: stepBack ? () => apply(back) : undefined, forward: stepOn ? () => apply(forward) : undefined });
    return () => bar.steps(null);
  }, [bar, over, stepBack, stepOn, apply]);

  // What is no longer in the notes leaves the desk. A sheet stays: it may hold words not saved yet, and says itself
  // what happened to its page. Only the sheets this desk opened with (as it was left, or as the address named) are let
  // go when their page is not there, and only after a moment: a page moved here a moment ago is named by the address
  // before any list has it.
  const pages = notes?.pages;
  const unsure = useRef<Set<number> | null>(null);
  unsure.current ??= new Set([desk.main, desk.beside].filter((one) => !!one).map((one) => one!.key));
  const since = useRef(Date.now());
  const settle = useCallback(() => {
    if (!pages) return;
    const waiting = unsure.current!;
    const there = (page: string) => pages.some((one) => one.id === page) && !covers.has(page);
    const late = Date.now() - since.current >= UNSURE_MS;
    apply((was) => {
      for (const one of [was.main, was.beside]) if (one && there(one.page)) waiting.delete(one.key);
      return stillThere(was, (page) => there(page) || Date.now() - (shared.known.get(page) ?? 0) < KNOWN_MS, (one) => !waiting.has(one.key) || !late);
    }, false, false);
  }, [pages, covers, shared, apply]);
  useEffect(settle, [settle]);
  const settleNow = useRef(settle);
  settleNow.current = settle;
  // Once the wait is over, a last look, in case no list came since (just after it, so it counts as late).
  useEffect(() => { const timer = setTimeout(() => settleNow.current(), UNSURE_MS + 100); return () => clearTimeout(timer); }, []);

  // Each sheet's way to save its words now: all of them, before a page is moved in the tree.
  const holds = useRef(new Map<number, () => Promise<boolean>>());
  const flushSheets = useCallback(async () =>
    (await Promise.all([...holds.current.values()].map(flush => flush()))).every(Boolean), []);
  /** A page moved or renamed, in the side or in a sheet: what is out follows it, and what ‹ › go back to. The same
   * view under a new name is no step to go back to. */
  const moved = useCallback((from: string, to: string) => {
    moveAcrossDesks(thing.id, book, scopeKey, from, to);
    apply((was) => movedTo(was, from, to), false, false);
  }, [apply, thing.id, book, scopeKey]);
  /** Whether a page of the tree can be laid on the Desk: a page with words, not a folder only, nor the folder's cover
   * (which is the Home). */
  const takes = useCallback((page: string) => { const known = notes?.pages.find((one) => one.id === page); return !!known && known.file !== false && !covers.has(page); }, [notes, covers]);
  const [preview, setPreview] = useState<string | null>(null);
  const inspect = useCallback((page: string) => {
    const layout = now.current.desk;
    if (inUse(layout) && !halfOf(layout, page)) setPreview(page);
    else apply(was => intoUse(was, page), true);
  }, [apply]);
  const alongside = useCallback((page: string) => {
    const layout = now.current.desk;
    if (layout.main && layout.beside) inspect(page);
    else apply(was => nextTo(was, page), true);
  }, [apply, inspect]);
  const part = useMemo<NotesPart>(() => ({
    role: "side", shared,
    // The same on the Home and the Desk: the side does not change as one goes between them (desk.md v0.6 §3.6).
    desk: {
      main: inUse(desk),
      ...(desk.main && desk.beside ? { sides: new Map(sidesOf(desk).map((one, at) => [one!.page, at ? "right" : "left"] as const)) } : {}),
      takes,
      putBeside: alongside,
    },
    sheets: {
      none: !desk.main && !desk.beside,
      flush: flushSheets,
      moved,
    },
  }), [shared, desk, takes, alongside, moved, flushSheets]);
  /** A newly created page opens for editing. An existing one can first be read without changing the desk. */
  const sideGo = useCallback((page: string, item?: string) => {
    if (page !== "note.list") go(page, item);
    else if (item && takes(bare(item)) && !shared.known.has(bare(item))) inspect(bare(item));
    else if (item) apply(was => intoUse(was, bare(item)), true);
  }, [go, apply, inspect, takes, shared]);

  /** Opened from the work: a link in a page goes beside, and the page being written stays in use; from the Home a page
   * takes the place of the one in use (`fromHome`). The thing's own cover is its Home. */
  const openBeside = useCallback((page: string, words?: Words) => {
    const id = bare(page);
    const bench = thing.benches.find((one) => one.page === id);
    if (bench) { go(PAGE, deskItem(thing, null, bench.id)); return; }
    if (covers.has(id)) { if (id.startsWith(`${thing.folder}/`)) go(PAGE, thing.id); else go("note.list", id); return; }
    setFlash(words ? { page: id, words } : null);
    apply((was) => (now.current.over ? fromHome : toBeside)(was, id), true);
  }, [apply, covers, go, thing]);
  /** A link pressed on a card or in a page, where the app's browser pane is: its page opens beside the work, where the
   * link leads (not where it was browsed to before). Elsewhere the link goes to the user's browser. */
  const openWeb = useCallback((url: string, name?: string) => {
    if (!desktop?.browser || !isWeb(url)) return false;
    apply((was) => (now.current.over ? fromHome : toBeside)(browsed(forgot(was, url), url, url, name ?? ""), url), true);
    return true;
  }, [apply]);
  const outer = useWidgetWorld();
  const world = useMemo<WidgetWorld>(() => ({ ...outer, open: (page) => openBeside(page), openWeb }), [outer, openBeside, openWeb]);

  const titles = useMemo(() => new Map((pages ?? []).map((one) => [one.id, one] as const)), [pages]);
  // Zirma, asked from the sheet in use. The ask bar is drawn at that sheet's foot, or at the foot of the conversation
  // open at the Home's right; it says what a question there is about, and on a web page the Mac app
  // shows, it has the page's eye. A question goes on with the desk's conversation when it is asked under it, or under
  // the sheet it was about; otherwise it starts a new one, which the desk puts out (`asked`).
  const line = forNotes.line;
  const [askSlot, setAskSlot] = useState<HTMLDivElement | null>(null);
  /** The conversation open at the Home's right. */
  const [overTalk, setOverTalk] = useState<string | null>(null);
  const used = over ? null : inUse(desk);
  const hint = over ? t(overTalk ? "ask.hint.more" : "ask.hint.thing")
    : used === null ? undefined : t(isTalk(used) ? "ask.hint.more" : isWeb(used) ? "ask.hint.web" : "ask.hint.page");
  const site = used !== null && isWeb(used) && desktop?.browser ? siteOf(webAt(desk, used)) : null;
  const sees = !!site && !!reads?.includes(site);
  // The eye goes to the ask bar, and the bar taking something new draws the app, this desk with it, again: so the eye
  // is new only when the site or whether Zirma reads it is. Made with the goal's `reads` and `setReads`, which come
  // anew as the app is drawn, it kept the desk drawing itself without end, until the Mac app's page ran out of memory.
  const readsNow = useRef({ reads, setReads });
  readsNow.current = { reads, setReads };
  const known = reads !== null;
  const eye = useMemo(() => (site && known
    ? <WebEye site={site} open={sees} set={(open) => {
      const { reads: kept, setReads: keep } = readsNow.current;
      if (kept) keep(open ? [...kept.filter((one) => one !== site), site] : kept.filter((one) => one !== site));
    }} />
    : undefined), [site, sees, known]);
  const slot = over && !overTalk ? null : askSlot;
  const placeAsk = line?.placeAsk;
  useEffect(() => placeAsk?.({ slot, hint, extra: eye }), [placeAsk, slot, hint, eye]);
  const holdTalks = line?.holdTalks;
  // On the Home a question goes on with the one open at its right; with none open, with the main thread, unless 「对话」's +
  // asked for a new conversation (`fresh`, until the next one opens there).
  const [fresh, setFresh] = useState(false);
  useEffect(() => { if (overTalk) setFresh(false); }, [overTalk]);
  const thread = main?.thread ?? null;
  const goesOn = over ? overTalk ?? (fresh ? null : thread) : goesOnAt(desk);
  // Only a conversation in sight is held, so its answers come with no card: put away, or the half of the middle not
  // shown (a narrow desk, or the other one 「专注」), its answers come as they would elsewhere.
  const inSight = !over && !!desk.beside && isTalk(desk.beside.page) && ((width >= ONE_UNDER && !desk.alone) || desk.use === "beside");
  const holding = over ? overTalk : inSight ? talkOn(desk)?.id ?? null : null;
  // An answer to where a question went comes after it was sent: by then the user may have left this desk.
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  const ofThing = thing.id;
  useEffect(() => holdTalks?.({
    goesOn, holding,
    take: (id) => {
      if (gone.current || now.current.thing !== ofThing) return;
      // On the Home it is the main thread from now on (the one asked there last): the thing is read again to know it.
      if (now.current.over) { setOverTalk(id); reread(); } else apply((was) => asked(was, id));
    },
  }), [holdTalks, goesOn, holding, apply, ofThing, reread]);
  const talkName = useCallback((id: string) => talkTitle(id, conversations, forNotes.runs), [conversations, forNotes.runs]);
  const titleOf = useCallback((one: string) => nameOf(one, titles.get(one), desk.web, talkName), [desk.web, titles, talkName]);
  const library = notes?.library.id;
  const yours = useMemo(() => (pages ?? []).filter((one) => one.file !== false && !one.zirma), [pages]);
  const coverId = useMemo(() => pages?.find((one) => one.file && one.parent === thing.folder && covers.has(one.id))?.id ?? null, [pages, thing.folder, covers]);
  /** Where 「记进笔记」 saves a conversation: as a page of the folder, read with what it was about (a page), else the
   * folder's cover. Nowhere while there is neither. */
  const keepOf = (about: string | null): KeepTalk | null => {
    const read = about && !isWeb(about) && !isTalk(about) && titles.has(about) ? [about] : coverId ? [coverId] : [];
    return library && read.length ? { library, pages: yours, reads: read, name: about && !isWeb(about) ? titleOf(about) : thing.name, parent: thing.folder } : null;
  };
  const talks = line?.talks;
  /** The thing's conversations to change to from a talk's head, while there are others than `current`; a pick opens it
   * where `open` puts it. */
  const othersThan = (current: string, open: (id: string) => void) =>
    talks?.list.some((one) => one.id !== current) ? { list: talks.list, current, open } : null;
  /** Home lists the folder’s own pages, explicitly saved links and conversations. */
  const cover = useCoverHolds(coverId);
  const coverLinks = cover.links;
  const rereadCover = cover.again;
  const wrote = useCallback(() => void rereadCover(), [rereadCover]);
  const addLink = useAddLink(thing.id, coverId, wrote);
  const pins = usePins(thing, coverId, wrote);
  /** The pages pinned on the Home, by id, in their order (desk.md v0.7 §3.1); one no longer in the folder is left out. */
  const pinnedPages = useMemo(() => cover.pages.map((target) => `${thing.folder}/${target}`), [cover.pages, thing.folder]);
  const ownPages = useMemo(() => {
    const mine = (pages ?? []).filter((one) => homePage(one, { folder: thing.folder, page: thing.page }, covers));
    const byId = new Map(mine.map((one) => [one.id, one] as const));
    const first = pinnedPages.flatMap((id) => byId.get(id) ?? []);
    const pinned = new Set(first.map((one) => one.id));
    return [...first, ...mine.filter((one) => !pinned.has(one.id)).sort((a, b) => b.mtime - a.mtime)];
  }, [pages, thing.folder, thing.page, covers, pinnedPages]);
  const homeLinks = useMemo<HomeLink[]>(() => {
    // Only saved links belong on Home. Browsing history stays on the desk.
    const out = [...coverLinks.filter(one => one.pin), ...coverLinks.filter(one => !one.pin)]
      .map(one => desk.web?.[one.url]?.title ? { ...one, name: titleOf(one.url) } : one);
    // Each with its site's icon where Links has kept one.
    const icons = new Map((snapshotOf(outer, "link")?.clips ?? []).flatMap((clip) => (clip.icon ? [[clip.url, clip.icon] as const] : [])));
    return out.map((one) => { const icon = icons.get(keptAddress(one.url)); return icon ? { ...one, icon } : one; });
  }, [desk, coverLinks, titleOf, outer]);
  /** A web page from the Home or the place beside a page: one the Desk has had comes back beside, where it was browsed
   * to, in use; a link of the cover opens beside where the app has the browser pane, in use; elsewhere in the user's
   * browser. */
  const openLink = useCallback((url: string) => {
    if (now.current.desk.links.includes(url)) apply((was) => toBeside(was, url, true), true);
    else if (desktop?.browser && isWeb(url)) apply((was) => toBeside(browsed(forgot(was, url), url, url, ""), url, true), true);
    else window.open(url, "_blank", "noopener");
  }, [apply]);
  const inspectLink = (url: string) => {
    if (desktop?.browser && isWeb(url) && inUse(desk) && !halfOf(desk, url)) setPreview(url);
    else openLink(url);
  };
  const focusLine = line?.focus;
  /** The Home's 「对话」: the conversations the Desk has had (one put away has no other way back), newest first, then
   * the thing's own that the Desk has not had. */
  const others = useMemo(() => new Map(book.rows.filter(row => row.id !== id).map(row => [row.id, readDesk(deskScope(thing.id, row.id))])), [book.rows, id, thing.id, pages]);
  const thingTalks = line?.talks.list;
  const homeTalks = useMemo<HomeTalk[]>(() => {
    const when = (id: string) => { const one = conversations?.find((talk) => talk.id === id); return one ? Date.parse(one.updatedAt) : 0; };
    const had = new Set([...desk.talks, ...[...others.values()].flatMap(layout => layout.talks)]);
    const out: HomeTalk[] = [...had].map((id) => ({ id, title: talkName(id), at: when(id) }));
    for (const one of thingTalks ?? []) if (!had.has(one.id)) out.push({ id: one.id, title: one.title, at: Date.parse(one.updatedAt) });
    return out;
  }, [desk.talks, others, thingTalks, conversations, talkName]);
  /** A conversation from the Home: one the Desk has had comes back beside, in use, and the Desk is shown; any other
   * opens at the Home's right. */
  const openTalkBeside = useCallback((id: string) => apply((was) => toBeside(was, talkThing(id), true), true), [apply]);
  const openTalk = useCallback((id: string) => {
    if (id !== thread && now.current.desk.talks.includes(id)) openTalkBeside(id);
    else setOverTalk(id);
  }, [openTalkBeside, thread]);

  const tell = useTell();
  const request = useRef(0);
  const leave = useCallback((go: () => void) => {
    const ticket = ++request.current;
    void flushSheets().then(saved => {
      if (gone.current || ticket !== request.current) return;
      if (!saved) { tell.say({ text: t("desks.draft") }); return; }
      go();
    }, error => tell.failed(error));
  }, [tell, flushSheets]);
  useEffect(() => {
    actions.current = { preview: inspect, leave };
    return () => { actions.current = null; };
  }, [actions, inspect, leave]);

  const visit = (next: Desks, key: string | null) => leave(() => {
    save(next);
    if (!key) { go(PAGE, thing.id); return; }
    const target = readDesk(deskScope(thing.id, key));
    go(PAGE, deskItem(thing, inUse(target), next.rows.length === 1 ? undefined : key));
  });
  const nav = useDeskNav({
    goal: thing.id, goalName: thing.name, bar, book, current: over ? null : id,
    startEmpty: () => go(PAGE, deskItem(thing, null)),
    names: key => {
      const layout = key === id ? desk : others.get(key)!;
      return sidesOf(layout).flatMap(one => one ? [nameOf(one.page, titles.get(one.page), layout.web, talkName)] : []);
    },
    update: (next, key) => {
      if (key === undefined || (!over && key === id)) { request.current++; save(next); }
      else visit(next, key);
    },
  });
  const previewCard = preview && (isWeb(preview) || takes(preview)) && (
    <Preview key={preview} desk={desk} target={preview} name={activeRow(book, id)?.name || t("thing.desk")} titleOf={titleOf} dismiss={() => setPreview(null)}
      place={to => {
        setPreview(null);
        if (to === "new") {
          const key = newId();
          keepDesk(deskScope(thing.id, key), intoUse(EMPTY, preview));
          visit(addDesk(book, key, titleOf(preview)), key);
        } else if (to === "add") {
          if (isWeb(preview)) openLink(preview);
          else apply(was => toBeside(was, preview, true), true);
        } else leave(() => apply(was => replaceHalf(was, to, preview), true));
      }} />
  );
  const places = ({ tuck }: { tuck(): void }) => (
    <nav className="gl-places" aria-label={t("thing.places")}>
      {nav.side(tuck)}
      {!!homeLinks.length && <details><summary>{t("desk.links")}</summary>{homeLinks.map(one =>
        <button type="button" key={one.url} onClick={() => { tuck(); inspectLink(one.url); }}>{one.name}</button>)}</details>}
      {!!homeTalks.length && <details><summary>{t("desk.talks")}</summary>{homeTalks.map(one =>
        <button type="button" key={one.id} onClick={() => { tuck(); if (over) openTalk(one.id); else openTalkBeside(one.id); }}>{one.title}</button>)}</details>}
    </nav>
  );

  /** The place beside a lone page on the Desk (desk.md v0.6 §6): the Home's notes, links and conversations, each put
   * beside the page, in use. */
  const room = useMemo<Room>(() => ({
    pages: ownPages, links: homeLinks, talks: homeTalks,
    page: (id) => apply((was) => toBeside(was, id, true), true),
    link: openLink,
    talk: openTalkBeside,
  }), [ownPages, homeLinks, homeTalks, apply, openLink, openTalkBeside]);

  const pinnedSets = useMemo(() => ({ notes: new Set(pinnedPages), links: new Set(coverLinks.filter((one) => one.pin).map((one) => one.url)) }), [pinnedPages, coverLinks]);

  /** Zirma's drafts in the main thread, for whichever talk sheet shows it; 「打开」 on an agreed one opens its page as a
   * page from the Home does. */
  const pageOf = main?.pages;
  const openKind = useCallback((kind: ThreadPageKind) => { const page = pageOf?.[kind]; if (page) openBeside(page); }, [pageOf, openBeside]);
  const drafts = useThreadDrafts({ thread, settled: main?.settled ?? NONE_SETTLED, revised: main?.revised ?? NONE_REVISED, proposals: forNotes.proposals, line, reread, open: openKind });

  const home = ({ showPages, status, newPage, dropFiles }: { showPages(): void; status: ReactNode; newPage(): void; dropFiles(files: readonly File[]): void }): ReactNode => {
    // The bar already names the folder. This button opens the pages drawer.
    const lead = !side && <button type="button" className="dk-chip" onClick={showPages} aria-label={t("notes.pages")} title={t("notes.pages")}><Icon name="folder" /><b>{bar ? t("notes.pages") : thing.name}</b></button>;
    return (
      <WidgetWorldContext value={world}>
        <ThreadDraftsContext value={drafts}>
        {over
          ? (
            <div className="hm-pair" data-talk={overTalk ? "" : undefined}>
              <Home thing={thing} line={sentence} problem={problem} out={(one) => halfOf(desk, one) !== null} status={status} lead={lead}
                notes={ownPages} links={homeLinks} talks={homeTalks}
                pinned={pinnedSets} onPin={pins.pin} onPinOrder={pins.order}
                onPage={inspect} onBeside={inUse(desk) ? alongside : undefined} onLink={inspectLink} onTalk={openTalk} onNewPage={newPage} onFiles={dropFiles} onAddLink={addLink}
                onNewTalk={() => { setOverTalk(null); setFresh(true); focusLine?.(); }} />
              {overTalk && (
                <TalkSheet key={overTalk} id={overTalk} title={talkName(overTalk)} place={{ icon: "folder", text: thing.name }} talks={othersThan(overTalk, setOverTalk)}
                  kind="home" foot={setAskSlot} talk={talk} line={line} keep={keepOf(null)}
                  end={<button type="button" className="nt-ib" onClick={() => setOverTalk(null)} aria-label={t("desk.talk.close")} title={t("desk.talk.close")}><Icon name="close" /></button>} />
              )}
            </div>
          )
          : !waits && <Desk scopeKey={scopeKey} thing={thing} desk={desk} named={named} where={where} notes={notes} covers={covers} hiddenPages={hidden} shared={shared} flash={flash}
            width={width} sized={sized} lead={lead} status={status} titles={titles} titleOf={titleOf} talkName={talkName} talk={talk} line={line} keepOf={keepOf}
            othersThan={othersThan} foot={setAskSlot} apply={apply} moved={moved} go={go} beside={openBeside} holds={holds.current} forNotes={forNotes} room={room} />}
        </ThreadDraftsContext>
      </WidgetWorldContext>
    );
  };

  return (
    <>{nav.top}{previewCard}<Notes snapshot={notes} item={null} go={sideGo} side={side} covers={covers}
      scope={{ root: thing.folder, name: thing.name, head, under: places, own: thing.page, home }} part={part} {...forNotes} /></>
  );
}
