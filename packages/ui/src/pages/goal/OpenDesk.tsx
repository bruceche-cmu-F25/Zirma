/** A long-term thing's folder, open (docs/design/workbench.md §16.5; §16.17, V1; §16.19, 一主一旁). At the left,
 * the folder's side: whose folder it is, a row for each of its two places, its overview and its desk (the one shown
 * lit), its pages (the main lit, the page beside it saying 「旁边」), and under them the web pages and the
 * conversations the desk has had. Beside it one of the two places, each with its own address (modules.ts `thingPlace`):
 *
 * - its overview (Overview.tsx), which opening the folder shows first: where the thing stands, what the desk was
 *   left with, and the components of its workbench page as cards;
 * - its desk: in the top bar the names of what is in the middle (DeskTitle.tsx), and the middle, the whole width,
 *   which holds the work itself: the page being worked on (the main), and at most one thing beside it, a web page,
 *   another page or a conversation; each page in the notes' own editor (Notes' `part`), the seam between the two
 *   dragged to share the width (split.ts, §16.16).
 *
 * Where a thing goes is onDesk.ts's to say: a page from the side is the main, and what stood beside it last time comes
 * back with it; a link pressed in a page, a question asked under it, a link or a conversation from the side goes
 * beside; 「收起」 puts away what is beside. The app's ‹ › go back through what the middle showed before leaving the
 * page (PageBar.steps). The thing in use is the page's address, so the bar under it asks Zirma about that one; the
 * rest is kept on this device and is there again the next time.
 *
 * A web page is opened beside the work in the Mac app's browser pane (D4; WebSheet.tsx), and may have the whole middle
 * for a while (「放大」); elsewhere it is a card with the way to the user's browser. A phone shows the folder as
 * before, without a desk (§16.9).
 *
 * Zirma is asked from the one in use (§16.17 5; V2): the app's ask bar is at its foot (PageLine.placeAsk), saying
 * what a question there is about, a web page's eye in it. A question is a conversation on the desk (TalkSheet.tsx): it
 * comes beside, and the bar goes with it (onDesk.ts `asked`). Asked on the overview, the conversation opens at its
 * right, and the overview narrows; it does not go on the desk. */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { siteOf, type GoalDetail, type GoalSummary } from "@zirma/module-goals/types";
import type { Conversation } from "@zirma/protocol";
import type { NotesSnapshot } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { desktop } from "../../desktop.ts";
import { deskItem, deskPage, type ThingPlace } from "../../modules.ts";
import { Icon } from "../../shell/icons.tsx";
import { dragHandle } from "../../shell/layout.ts";
import type { PageBar } from "../../shell/page.ts";
import { Notes, notesShared, type NotesPart, type NotesShared } from "../note/Notes.tsx";
import { useWidgetWorld, WidgetWorldContext, type WidgetWorld } from "../note/widgets/world.ts";
import { Overview, type OverviewHands } from "./Overview.tsx";
import {
  arrived, asked, back, browsed, forgot, forward, fromOverview, goesOnAt, inUse, isTalk, isWeb, keepDesk, movedTo, putAway, readDesk, remembered, setAside, stillThere, talkOf, talkOn,
  talkThing, toBeside, toMain, turnTo, using, usingSheet, webAt, widened, type OnDesk, type Sheet,
} from "./onDesk.ts";
import { DeskTitle, nameOf, talkTitle, ThingGlyph } from "./DeskTitle.tsx";
import { TalkSheet, type DeskTalk, type KeepTalk } from "./TalkSheet.tsx";
import { draftKind, ThreadPage, threadDrafts, type ThreadPageKind } from "./ThreadPage.tsx";
import { WebEye } from "./WebEye.tsx";
import { WebSheet } from "./WebSheet.tsx";
import { keepShare, readShare, settle as settleShare, shareFor, STEP } from "./split.ts";
import "./desk.css";

const PAGE = "goal.home";
/** Under this width the desk shows one thing of two at a time, the one in use (§16.19 改成什么 8; desk.css
 * `@container desk`). */
const ONE_UNDER = 820;
/** How long a sheet the desk opened with waits for its page to be listed, before it is taken for gone. */
const UNSURE_MS = 5000;

/** What the notes' page takes besides the notes themselves (Goals.tsx `NotesProps`), handed on to every part. */
type ForNotes = Omit<Parameters<typeof Notes>[0], "snapshot" | "item" | "go" | "side" | "scope" | "part" | "covers" | "hidden">;

/** A page's id without the to-do an address may point at. */
const bare = (item: string) => { const hash = item.indexOf("#"); return hash === -1 ? item : item.slice(0, hash); };

type Change = (desk: OnDesk) => OnDesk;
type Words = string | { heading: string };

export function OpenDesk({ thing, goal, reload, sentence, where, notes, covers, hidden, side, bar, go, head, cards, reads, setReads, talk, conversations, forNotes }: {
  thing: GoalSummary;
  /** The thing as its files say it now, once read: its main thread, its two pages and whether they are written. */
  goal: GoalDetail | null;
  /** Reads the thing again (a draft agreed, a thread begun, a change asked). */
  reload(): void;
  /** What the thing is for, with its deadline, for its overview: empty while the user has not said. */
  sentence: string;
  /** What the address names: the overview, or the desk with the page in use, or none. */
  where: ThingPlace;
  notes: NotesSnapshot | undefined;
  covers: ReadonlySet<string>;
  /** The pages of long-term things, which the notes' own lists leave out: a page from outside the folder is shown
   * as it is on the notes' page. */
  hidden: ReadonlySet<string>;
  side: HTMLElement | null;
  /** The top bar's part that is the page's, where the names of what is in the middle go; null where there is none. */
  bar: PageBar | null;
  go(page: string, item?: string): void;
  /** Above the side's search: the way out of the folder, and whose it is. The rows to its two places come under the search. */
  head: ReactNode;
  /** The components of the thing's workbench page, as the overview's cards. A page opened from one goes on the desk,
   * beside the work. */
  cards(hands: OverviewHands & { onPage(page: string): void }): ReactNode;
  /** The sites Zirma may read on this desk (the goal's `reads:`), null until the goal is read; and the way to change
   * them, from a web page's bar. */
  reads: readonly string[] | null;
  setReads(next: string[]): void;
  /** What a conversation on the desk or the overview is drawn with. */
  talk: DeskTalk;
  /** Every conversation, for the names of the desk's. */
  conversations: readonly Conversation[] | undefined;
  forNotes: ForNotes;
}) {
  const named = where.web ?? where.talk ?? deskPage(thing, where);
  /** The overview or the main thread is shown, not the desk: what is out stays as it was left, and nothing of it is in
   * use here. */
  const over = !where.desk;
  /** The main thread is shown (docs/design/desk.md §4.1). */
  const onThread = !!where.thread;
  /** The main thread begun here a moment ago, before the thing is read again. */
  const [begun, setBegun] = useState<string | null>(null);
  const thread = goal?.thread ?? begun;
  /** The turns here that asked for a change to a draft, a moment ago, before the thing is read again. */
  const [changed, setChanged] = useState<ReadonlyArray<{ runId: string; request: string }>>([]);
  const [shared] = useState(notesShared);
  const [desk, setDesk] = useState<OnDesk>(() => (over ? readDesk(thing.id) : arrived(readDesk(thing.id), named)));
  // The address is where the thing in use is said: when it changes (from elsewhere, or by a part of this desk), the
  // desk follows it, and what it showed before is kept for ‹. The overview's address says nothing of the desk.
  const seen = over ? null : named;
  const [had, setHad] = useState<string | null>(seen);
  if (had !== seen) { setHad(seen); if (!over) setDesk((was) => remembered(was, arrived(was, named))); }
  const now = useRef({ desk, named, over, onThread, thing: thing.id });
  now.current = { desk, named, over, onThread, thing: thing.id };
  // The words a link pointed at (its heading), for the sheet its page opens in: brought into view once, then let go.
  const [flash, setFlash] = useState<{ page: string; words: Words } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(timer);
  }, [flash]);

  /** Where the seam between two sheets was left (split.ts): null while it has not been moved. */
  const [share, setShare] = useState<number | null>(() => readShare(thing.id));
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
  // While the desk is out the top bar is its: the names of what is in the middle stand where the page's name was.
  // Neither place is in the folder's colour (§16.17); the overview is a plain page of the app.
  useEffect(() => {
    if (!bar || over) return;
    bar.hold(true);
    return () => bar.hold(false);
  }, [bar, over]);

  /** A change to what is in the middle: drawn at once, and the address made to say which thing is now in use. `show`:
   * the desk is to be seen, from the overview too (a page from the side, a link on a card); otherwise a change made
   * while the overview shows (a page that left the notes) does not take it away. `step`: the view it replaces is kept
   * for ‹ (not for what the notes did by themselves). */
  const apply = useCallback((change: Change, show = false, step = true) => {
    const was = now.current, changed = change(was.desk), next = step ? remembered(was.desk, changed) : changed;
    if (next !== was.desk) { now.current = { ...was, desk: next }; setDesk(next); }
    if (was.over ? show : next !== was.desk && inUse(next) !== was.named) go(PAGE, deskItem(thing, inUse(next)));
  }, [go, thing]);

  useEffect(() => keepDesk(thing.id, desk), [thing.id, desk]);
  // The app's ‹ › go back through what the middle showed, then on to the page before (§16.19 改成什么 2).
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
      return stillThere(was, (page) => there(page) || Date.now() - (shared.known.get(page) ?? 0) < 5000, (one) => !waiting.has(one.key) || !late);
    }, false, false);
  }, [pages, covers, shared, apply]);
  useEffect(settle, [settle]);
  const settleNow = useRef(settle);
  settleNow.current = settle;
  useEffect(() => { const timer = setTimeout(() => settleNow.current(), UNSURE_MS + 100); return () => clearTimeout(timer); }, []);

  // Each sheet's way to save its words now: all of them, before a page is moved in the tree.
  const holds = useRef(new Map<number, () => Promise<void>>());
  const part = useMemo<NotesPart>(() => ({
    role: "side", shared,
    desk: {
      main: over ? null : desk.main?.page ?? null,
      beside: over || !desk.main ? null : desk.beside?.page ?? null,
      putBeside: (page) => apply((was) => toBeside(was, page), true),
    },
    sheets: {
      none: !desk.main && !desk.beside,
      flush: async () => { await Promise.all([...holds.current.values()].map((flush) => flush())); },
      moved: (from, to) => apply((was) => movedTo(was, from, to)),
    },
  }), [shared, desk, over, apply]);
  /** What the side asks for: a page from the tree is the main, and the desk is shown (§16.19 3.1). None named leaves the
   * middle as it is. */
  const sideGo = useCallback((page: string, item?: string) => {
    if (page !== "note.list") go(page, item);
    else if (item) apply((was) => toMain(was, bare(item)), true);
  }, [go, apply]);

  /** Opened from the work: a link in a page goes beside (§16.19 3.2), and the page being written stays in use; from a
   * card of the overview a page is the main (`fromOverview`). The thing's own cover is its overview. */
  const openBeside = useCallback((page: string, words?: Words) => {
    const id = bare(page);
    if (covers.has(id)) { if (id.startsWith(`${thing.folder}/`)) go(PAGE, `${thing.id}/o`); else go("note.list", id); return; }
    setFlash(words ? { page: id, words } : null);
    apply((was) => (now.current.over ? fromOverview : toBeside)(was, id), true);
  }, [apply, covers, go, thing.folder, thing.id]);
  /** A link pressed on a card or in a page, where the app's browser pane is: its page opens beside the work, where the
   * link leads (not where it was browsed to before). Elsewhere the link goes to the user's browser. */
  const openWeb = useCallback((url: string, name?: string) => {
    if (!desktop?.browser || !isWeb(url)) return false;
    apply((was) => (now.current.over ? fromOverview : toBeside)(browsed(forgot(was, url), url, url, name ?? ""), url), true);
    return true;
  }, [apply]);
  const outer = useWidgetWorld();
  const world = useMemo<WidgetWorld>(() => ({ ...outer, open: (page) => openBeside(page), openWeb }), [outer, openBeside, openWeb]);

  const titles = useMemo(() => new Map((pages ?? []).map((one) => [one.id, one] as const)), [pages]);
  // Side by side, unless the web page beside has the whole middle (「放大」): the main is then kept out of sight.
  const two = !!desk.main && !!desk.beside && !desk.wide;
  // How the two share the middle: as the seam was left, or as their kinds give it (a web page beside a page the more).
  const given = shareFor("page", desk.beside && isWeb(desk.beside.page) ? "web" : "page");
  const [dragged, setDragged] = useState<number | null>(null);
  const split = dragged ?? share ?? given;
  // Each sheet stays where it is in the document whichever side it stands on (its side is its `order`, 0 or 2, the
  // seam's 1 between): changing sides moves nothing, so no page loses its place or its cursor.
  const inOrder = useMemo(() => [desk.main, desk.beside].filter((one): one is Sheet => !!one).sort((a, b) => a.key - b.key), [desk.main, desk.beside]);

  const toDesk = useCallback(() => go(PAGE, deskItem(thing, inUse(now.current.desk))), [go, thing]);

  // Zirma, asked from the sheet in use (§16.17 5–7). The ask bar is drawn at that sheet's foot, or at the foot of the
  // conversation open at the overview's right; it says what a question there is about, and on a web page the Mac app
  // shows, it has the page's eye. A question goes on with the desk's conversation when it is asked under it, or under
  // the sheet it was about; otherwise it starts a new one, which the desk puts out (`asked`).
  const line = forNotes.line;
  const [askSlot, setAskSlot] = useState<HTMLDivElement | null>(null);
  /** The conversation open at the overview's right; none while it is the whole width. */
  const [overTalk, setOverTalk] = useState<string | null>(null);
  const used = over ? null : inUse(desk);
  const hint = onThread ? t(thread ? "ask.hint.more" : "ask.hint.thread") : over ? t(overTalk ? "ask.hint.more" : "ask.hint.thing")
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
  const slot = over && !overTalk && !onThread ? null : askSlot;
  const placeAsk = line?.placeAsk;
  useEffect(() => placeAsk?.({ slot, hint, extra: eye }), [placeAsk, slot, hint, eye]);
  const holdTalks = line?.holdTalks;
  const goesOn = onThread ? thread : over ? overTalk : goesOnAt(desk);
  // Only a conversation in sight is held, so its answers come with no card: put away, or the half of the middle not
  // shown on a narrow desk, its answers come as they would elsewhere.
  const inSight = !over && !!desk.beside && isTalk(desk.beside.page) && (width >= ONE_UNDER || desk.use === "beside");
  const holding = onThread ? thread : over ? overTalk : inSight ? talkOn(desk)?.id ?? null : null;
  // An answer to where a question went comes after it was sent: by then the user may have left this desk.
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  const ofThing = thing.id;
  useEffect(() => holdTalks?.({
    goesOn, holding,
    take: (id) => {
      if (gone.current || now.current.thing !== ofThing) return;
      // The first word on the main thread began it: it is the thread from now on (desk.md §4.1 1).
      if (now.current.onThread) { setBegun(id); reload(); } else if (now.current.over) setOverTalk(id); else apply((was) => asked(was, id));
    },
  }), [holdTalks, goesOn, holding, apply, ofThing, reload]);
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
  /** The thing's big picture and method by their pages (desk.md §3): each has a row of its own above the tree, which
   * leaves them out. */
  const ownPages = useMemo(() => ({ picture: goal?.pages.picture ?? null, route: goal?.pages.route ?? null }), [goal?.pages.picture, goal?.pages.route]);
  const leave = useMemo(() => new Set([ownPages.picture, ownPages.route].filter((one): one is string => !!one)), [ownPages]);
  /** The page whose draft the main thread is to bring into view, once it is drawn. */
  const [seek, setSeek] = useState<ThreadPageKind | null>(null);
  const sought = useCallback(() => setSeek(null), []);
  /** One of the two pages, from the side or the thread: once it has words, it is the main on the desk; before, the
   * main thread is where it is being worked out (§4.1 7), at its draft if one waits. */
  const toPage = useCallback((kind: ThreadPageKind) => {
    const page = ownPages[kind];
    if (page && goal?.written[kind]) apply((was) => toMain(was, page), true);
    else { setSeek(kind); go(PAGE, `${thing.id}/m`); }
  }, [ownPages, goal?.written, apply, go, thing.id]);
  /** Under the side's search, above the folder's pages, its places (desk.md §3): its main thread and its two pages,
   * which say 「还没有」 while they have no words; a rule; its overview and its desk. The one shown is lit: one of the
   * two pages while it is the main on the desk. Where the side is a drawer, it folds away as it goes. */
  const places = ({ tuck }: { tuck(): void }) => {
    const mainPage = over ? null : desk.main?.page ?? null;
    const onPage = (kind: ThreadPageKind) => !!ownPages[kind] && mainPage === ownPages[kind];
    const pageRow = (kind: ThreadPageKind, icon: "image" | "stairs", label: string) => {
      const none = !!goal && !goal.written[kind];
      return (
        <button type="button" className="gl-place" data-place={kind} data-none={none || undefined} aria-current={onPage(kind) ? "page" : undefined} onClick={() => { tuck(); toPage(kind); }}>
          <Icon name={icon} /><span>{label}</span>{none && <small className="gl-place-none">{t("ov.place.none")}</small>}
        </button>
      );
    };
    return (
      <nav className="gl-places" aria-label={t("ov.places")}>
        <button type="button" className="gl-place" data-place="thread" aria-current={onThread ? "page" : undefined} onClick={() => { tuck(); if (!onThread) go(PAGE, `${thing.id}/m`); }}>
          <Icon name="compass" /><span>{t("ov.place.thread")}</span>
        </button>
        {pageRow("picture", "image", t("ov.place.picture"))}
        {pageRow("route", "stairs", t("ov.place.route"))}
        <hr className="gl-places-rule" />
        <button type="button" className="gl-place" data-place="over" aria-current={over && !onThread ? "page" : undefined} onClick={() => { tuck(); if (!over || onThread) go(PAGE, `${thing.id}/o`); }}>
          <Icon name="gauge" /><span>{t("ov.place.over")}</span>
        </button>
        <button type="button" className="gl-place" data-place="desk" aria-current={!over && !onPage("picture") && !onPage("route") ? "page" : undefined} onClick={() => { tuck(); if (over) toDesk(); }}>
          <Icon name="desk" /><span>{t("ov.place.desk")}</span>
        </button>
      </nav>
    );
  };

  /** 「改一下」 on a draft of the thread (§4.1 4): the draft goes in the ask bar, which asks what should change; what is
   * said there goes to the draft, and a turn of the thread writes it again. */
  const changeDraft = useCallback((proposal: { id: string; title: string }, kind: ThreadPageKind) => {
    if (!line) return;
    line.attach({
      key: `draft:${proposal.id}`, label: t(kind === "picture" ? "thread.changing.picture" : "thread.changing.route"),
      placeholder: t(kind === "picture" ? "thread.changeSay.picture" : "thread.changeSay.route"),
      send: async (text) => {
        const runId = await line.revise(proposal.id, text, { id: proposal.id, title: proposal.title.slice(0, 200) });
        if (runId) setChanged((was) => [...was, { runId, request: text.trim() }]);
        reload();
      },
    });
  }, [line, reload]);
  const changing = line?.about?.startsWith("draft:") ? line.about.slice(6) : null;
  const drafts = useMemo(() => threadDrafts(forNotes.proposals, thread), [forNotes.proposals, thread]);
  // No draft of that page waits: the thread stays where it is (at its end, opened afresh).
  useEffect(() => { if (seek && forNotes.proposals && !drafts.some((one) => draftKind(one) === seek)) setSeek(null); }, [seek, drafts, forNotes.proposals]);
  // A draft that came or went (written, written again, agreed elsewhere) is the thing read again: what was agreed is
  // drawn from it.
  const draftKey = drafts.map((one) => one.id).join(" ");
  const seenDrafts = useRef(draftKey);
  useEffect(() => { if (seenDrafts.current !== draftKey) { seenDrafts.current = draftKey; reload(); } }, [draftKey, reload]);
  const revised = useMemo(() => [...(goal?.revised ?? []), ...changed], [goal?.revised, changed]);
  // A draft in the ask bar leaves it once the thread is left, or once the draft no longer waits (agreed elsewhere).
  const detach = line?.attach;
  const waits = !!changing && drafts.some((one) => one.id === changing);
  useEffect(() => { if (changing && (!onThread || !waits)) detach?.(null); }, [changing, onThread, waits, detach]);

  /** Under the folder's pages: the web pages and the conversations the desk has had, newest first; the one beside the
   * main says 「旁边」, one alone in the middle is lit. A press puts it beside, in use (§16.19 改成什么 4). */
  const after = ({ tuck }: { tuck(): void }) => {
    if (over || (!desk.links.length && !desk.talks.length)) return null;
    const row = (thing: string) => {
      const at = desk.beside?.page === thing, by = at && !!desk.main;
      return (
        <div key={thing} className="nt-node dk-side-row" data-current={(at && !desk.main) || undefined} data-talk={isTalk(thing) || undefined}><span className="nt-tw-space" />
          <button type="button" className="nt-node-main" title={isWeb(thing) ? webAt(desk, thing) : undefined} onClick={() => { tuck(); apply((was) => toBeside(was, thing, true), true); }}>
            <ThingGlyph thing={thing} known={undefined} /><span className="nt-name">{titleOf(thing)}</span>{by && <small className="nt-by">{t("desk.by")}</small>}
          </button>
        </div>
      );
    };
    return <>
      {desk.links.length > 0 && <><div className="nt-label">{t("desk.links")}</div>{desk.links.map(row)}</>}
      {desk.talks.length > 0 && <><div className="nt-label">{t("desk.talks")}</div>{desk.talks.map((id) => row(talkThing(id)))}</>}
    </>;
  };

  const talks = line?.talks;
  /** The thing's conversations to change to from a talk's head, while there are others than `current`; a pick opens it
   * where `open` puts it. */
  const othersThan = (current: string, open: (id: string) => void) =>
    talks?.list.some((one) => one.id !== current) ? { list: talks.list, current, open } : null;
  const home = ({ showPages, status }: { showPages(): void; status: ReactNode }): ReactNode => (where.land
    // Being opened: where it goes is known once the thing is read (Goals.tsx), a moment; the middle waits empty.
    ? <div className="ov" aria-busy="true" />
    : onThread
    ? (
      <ThreadPage thread={thread} written={goal?.written ?? { picture: false, route: false }} settled={goal?.settled ?? []} revised={revised} drafts={drafts}
        changing={changing} seek={seek} onSought={sought} foot={setAskSlot} talk={talk} line={line} onPlace={toPage} onChange={changeDraft} onAgreed={reload} />
    )
    : over
    ? (
      <WidgetWorldContext value={world}>
        <div className="ov-pair" data-talk={overTalk ? "" : undefined}>
          <Overview thing={thing} line={sentence} desk={desk} titles={titles} talkName={talkName} status={status} onResume={toDesk}
            talks={talks?.list.length ? { list: talks.list, current: overTalk, open: setOverTalk } : null}
            cards={(hands) => cards({ ...hands, onPage: openBeside })} />
          {overTalk && (
            <TalkSheet key={overTalk} id={overTalk} title={talkName(overTalk)} place={{ icon: "folder", text: thing.name }} talks={othersThan(overTalk, setOverTalk)}
              kind="overview" foot={setAskSlot} talk={talk} line={line} keep={keepOf(null)}
              end={<button type="button" className="nt-ib" onClick={() => setOverTalk(null)} aria-label={t("desk.talk.close")} title={t("desk.talk.close")}><Icon name="close" /></button>} />
          )}
        </div>
      </WidgetWorldContext>
    )
    : <WidgetWorldContext value={world}>
      <div className="dk" ref={sized}>
        {bar && createPortal(
          <DeskTitle desk={desk} titles={titles} talkName={talkName} onUse={(half) => apply((was) => using(was, half))} onPutAway={() => apply(putAway)}
            // With the side folded away, whose desk this is stands first, and is the way to its pages (§16.5).
            lead={!side && <button type="button" className="dk-chip" onClick={showPages} aria-label={t("notes.pages")} title={t("notes.pages")}><Icon name="folder" /><b>{thing.name}</b></button>} />,
          bar.host,
        )}
        {status}
        <div className="dk-body">
          <section className="dk-mid" aria-label={t("desk.middle")} data-n={two ? 2 : inOrder.length ? 1 : 0} data-wide={desk.wide || undefined} data-sizing={dragged !== null || undefined}
            style={two ? { "--share": split } as CSSProperties : undefined}>
            {inOrder.length
              ? inOrder.map((one) => {
                const at = one === desk.main ? 0 : 1, active = inUse(desk) === one.page && !(at === 0 && desk.wide);
                const foot = active ? setAskSlot : undefined;
                const onUse = () => apply((was) => usingSheet(was, one.key));
                if (isWeb(one.page)) {
                  const thingUrl = one.page;
                  return (
                    <WebSheet key={one.key} url={webAt(desk, thingUrl)} title={desk.web?.[thingUrl]?.title ?? ""} at={at} two={two} active={active} foot={foot} onUse={onUse}
                      onBrowsed={(url, title) => apply((was) => browsed(was, thingUrl, url, title), false, false)}
                      wide={desk.main && width >= ONE_UNDER ? { on: desk.wide, set: (on) => apply((was) => widened(was, on)) } : undefined} />
                  );
                }
                const conversation = talkOf(one.page);
                if (conversation) {
                  const about = desk.talk?.id === conversation ? desk.talk.about || null : null;
                  return (
                    <TalkSheet key={one.key} id={conversation} title={talkName(conversation)} kind="desk" foot={foot} talk={talk} line={line} keep={keepOf(about)}
                      place={about ? { icon: "page", text: `${thing.name} · ${titleOf(about)}` } : { icon: "folder", text: thing.name }}
                      talks={othersThan(conversation, (id) => apply((was) => toBeside(was, talkThing(id), true), true))}
                      sheet={{ at, two, active, onUse }} end={null} />
                  );
                }
                return (
                  <DeskSheet key={one.key} sheet={one} at={at} two={two} active={active} hidden={at === 0 && desk.wide} foot={foot} thing={thing} notes={notes} covers={covers} hiddenPages={hidden} shared={shared} flash={flash}
                    item={one.page === named ? (where.page ? `${thing.folder}/${where.page}` : where.note ?? one.page) : one.page}
                    go={go} apply={apply} beside={openBeside} holds={holds.current} forNotes={forNotes} />
                );
              })
              : <div className="dk-spread"><p className="dk-spread-none">{t("desk.spread.none")}</p></div>}
            {two && <Seam share={split} given={given} onMove={setDragged}
              onSet={(at) => { setDragged(null); setShare(at); keepShare(thing.id, at); }} />}
          </section>
        </div>
      </div>
    </WidgetWorldContext>);

  return (
    <Notes snapshot={notes} item={null} go={sideGo} side={side} covers={covers}
      scope={{ root: thing.folder, name: thing.name, head, under: places, after, home, leave }} part={part} {...forNotes} />
  );
}

/** The seam between two sheets (§16.16): dragged, it shares the middle between them, drawn to a third, the half and two
 * thirds; the arrows move it a step; a double press sets it back to what their kinds give. While it is dragged the
 * Mac app's browser pane steps aside (browserPlace.ts), and comes back at its new width. */
function Seam({ share, given, onMove, onSet }: { share: number; given: number; onMove(share: number | null): void; onSet(share: number | null): void }) {
  /** The room the two sheets share, and the left one's width now, measured from the middle the seam is in. */
  const measure = (seam: HTMLElement) => {
    const room = seam.parentElement!.getBoundingClientRect().width - seam.getBoundingClientRect().width;
    return { room, left: room * share };
  };
  const set = (at: number) => onSet(Math.abs(at - given) < 0.001 ? null : at);
  const last = useRef(share);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a seam that is dragged and focused; an <hr> takes neither
    <div className="dk-seam" role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label={t("desk.seam")} title={t("desk.seam.how")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}
      onPointerDown={(event) => {
        const { room, left } = measure(event.currentTarget);
        last.current = share;
        onMove(share);
        dragHandle(left, "right", (width) => { last.current = settleShare(width / room, room); onMove(last.current); }, () => set(last.current))(event);
      }}
      onDoubleClick={() => onSet(null)}
      onKeyDown={(event) => {
        const step = event.key === "ArrowLeft" ? -STEP : event.key === "ArrowRight" ? STEP : 0;
        if (!step) return;
        event.preventDefault();
        set(settleShare(share + step, measure(event.currentTarget).room));
      }}>
      <i />
    </div>
  );
}

/** A sheet in the middle: a page of the notes in the notes' own editor, with everything a page has. A press or a
 * key inside it makes it the one in use. A page of the folder is shown as the folder's (its path starts there, a new
 * page under it is made there); a page from outside it, as the notes show it. */
function DeskSheet({ sheet, at, two, active, hidden, foot, item, thing, notes, covers, hiddenPages, shared, flash, go, apply, beside, holds, forNotes }: {
  sheet: Sheet;
  /** Which side it stands on: 0 the left (the main), or alone; 1 the right. */
  at: number; two: boolean; active: boolean;
  /** Out of sight while the web page beside has the whole middle (「放大」): still there, its words and place kept. */
  hidden: boolean;
  /** In use: where the ask bar goes, at its foot. */
  foot?: (place: HTMLDivElement | null) => void;
  /** The page it shows, as the address names it when this is the one in use (it may point at a to-do on the page). */
  item: string;
  thing: GoalSummary; notes: NotesSnapshot | undefined; covers: ReadonlySet<string>; hiddenPages: ReadonlySet<string>; shared: NotesShared;
  flash: { page: string; words: Words } | null;
  go(page: string, item?: string): void;
  apply(change: Change): void;
  beside(page: string, words?: Words): void;
  holds: Map<number, () => Promise<void>>;
  forNotes: ForNotes;
}) {
  const key = sheet.key;
  /** What the page in this sheet asks for: another page of the notes is shown here in its place; leaving its page
   * (it was deleted, or its making taken back) puts the sheet aside. */
  const sheetGo = useCallback((page: string, to?: string) => {
    if (page !== "note.list") go(page, to);
    else if (to) apply((was) => turnTo(was, key, bare(to)));
    else apply((was) => setAside(was, key));
  }, [go, apply, key]);
  const use = useCallback(() => apply((was) => usingSheet(was, key)), [apply, key]);
  const hold = useCallback((flush: () => Promise<void>) => { holds.set(key, flush); return () => { if (holds.get(key) === flush) holds.delete(key); }; }, [holds, key]);
  const part = useMemo<NotesPart>(() => ({ role: "sheet", shared, active, beside, flash, hold }), [shared, active, beside, flash, hold]);
  const inside = sheet.page.startsWith(`${thing.folder}/`);
  const scope = useMemo(() => (inside ? { root: thing.folder, name: thing.name, head: null, home: null } : undefined), [inside, thing.folder, thing.name]);
  return (
    <div className="dk-sheet" data-use={active || undefined} data-side={two ? (at ? "right" : "left") : undefined} data-hidden={hidden || undefined} style={{ order: at * 2 } as CSSProperties}
      onPointerDownCapture={use} onFocusCapture={use}>
      <Notes snapshot={notes} item={item} go={sheetGo} side={null} covers={covers} hidden={inside ? undefined : hiddenPages} scope={scope} part={part} {...forNotes} />
      <div className="dk-ask" ref={foot} />
    </div>
  );
}
