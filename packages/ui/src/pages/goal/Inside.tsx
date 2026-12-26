/** An open theme (docs/design/desk.md §17): its side (ThemeSide.tsx), and beside it its overview (Overview.tsx) or what is
 * open, one thing or two side by side (Desk.tsx, useMiddle.ts). This holds what they share: what the theme has and what it
 * is called, its workbenches, its main thread, and where a question in the ask bar goes. Another theme is another one of
 * these; within one, nothing is drawn anew that stays open. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MAIN_THREAD, sameUrl, siteOf, type GoalDetail, type GoalSummary } from "@zirma/module-goals/types";
import type { NotePage, NotesSnapshot } from "@zirma/module-notes/types";
import type { Conversation } from "@zirma/protocol";
import { t } from "../../i18n/index.ts";
import type { ThingPlace } from "../../modules.ts";
import { Icon } from "../../shell/icons.tsx";
import type { PageBar } from "../../shell/page.ts";
import type { PageTalk } from "../../shell/pageTalks.ts";
import { useTell } from "../../shell/Tell.tsx";
import { Notes, notesShared, type NotesPart, type SideTree } from "../note/Notes.tsx";
import { useWidgetWorld, WidgetWorldContext, type WidgetWorld } from "../note/widgets/world.ts";
import { useBenchActs } from "./benchActs.ts";
import { doHere, withMain, type Bench } from "./benchBook.ts";
import { bare, Desk, ONE_UNDER, type ForNotes, type TalkDrawn, type Words } from "./Desk.tsx";
import { visited } from "./desks.ts";
import { holdThing } from "./drag.ts";
import { useGoalOp } from "./goalOp.ts";
import { ownPage, useTalksIn } from "./lists.ts";
import { MainClock } from "./MainClock.tsx";
import type { Things } from "./names.tsx";
import {
  asked, benchOfPair, benchOut, besideOf, browsed, cleared, deskScope, filled, forgot, goesOnAt, halfOf, hasRoom, inUse, isAnswer, isPage, isTalk, isThing, isWeb, itemOf, itemsOf,
  laid, MAIN_TALK, pairOf, placed, stillThere, talkOf, talkThing, thingOf, turned, webAt, webThing, type OnDesk, type Sheet,
} from "./onDesk.ts";
import { Overview } from "./Overview.tsx";
import type { DeskTalk, KeepTalk } from "./TalkSheet.tsx";
import { ThemeBar } from "./ThemeBar.tsx";
import { resultsSeen, seeResults } from "./seen.ts";
import { ThemeSide } from "./ThemeSide.tsx";
import { isTheirs, thingActs, useThemeThings, type Theme } from "./theme.ts";
import { ThreadContext, type Thread } from "./thread.ts";
import { useThreadDrafts, type ThreadPageKind } from "./ThreadDrafts.tsx";
import { Results, resultsBetween, ThreadTurn, useResults } from "./ThreadTurn.tsx";
import { useBenches } from "./useBenches.ts";
import { useMiddle } from "./useMiddle.ts";
import { WebEye } from "./WebEye.tsx";
import { hasPanes, paneOf, usePanesClosed } from "./webPanes.ts";

const NONE_SETTLED: GoalDetail["settled"] = [];
const NONE_REVISED: GoalDetail["revised"] = [];
const NONE_LISTED: GoalDetail["listed"] = [];
const NO_PAGES: readonly NotePage[] = [];
/** How long the words a link pointed at stay marked in the page it opened. */
const FLASH_MS = 4000;

/** What the rest of the goals page asks of the theme that is open. */
export interface FolderActions {
  /** Shows a thing of it. */
  show(thing: string): void;
  /** Goes elsewhere, once what is open here has its words saved. */
  leave(go: () => void): void;
}

export function Inside({ actions, refresh, thing: goal, main, reread, problem, where, notes, covers, hidden, things, side, bar, go, settings, onAll, reads, setReads, talk, conversations, forNotes }: {
  actions: { current: FolderActions | null };
  refresh(): void;
  thing: GoalSummary;
  /** Its main thread as the theme was last read (goal.detail): the conversation, the drafts and lists agreed and the
   * changes asked in it, and its pages; null until the theme is read. */
  main: Pick<GoalDetail, "thread" | "settled" | "revised" | "listed" | "pages"> | null;
  /** Reads the theme again (its main thread is another, a draft came, went, or was agreed). */
  reread(): void;
  /** That the theme itself could not be read, with the way to try again; null while it could. */
  problem: ReactNode;
  /** What the address names. */
  where: ThingPlace;
  notes: NotesSnapshot | undefined;
  covers: ReadonlySet<string>;
  /** The pages of themes, which the notes' own lists leave out: a page from outside the folder is shown as it is on the
   * notes' page. */
  hidden: ReadonlySet<string>;
  /** What everything the app has is called. */
  things: Things;
  side: HTMLElement | null;
  bar: PageBar | null;
  go(page: string, item?: string): void;
  /** The theme's own card, at the top of its side; and the way back to every theme. */
  settings: ReactNode;
  onAll(): void;
  /** The sites Zirma may read in this theme, null until it is read; and the way to change them, from the eye in the bar. */
  reads: readonly string[] | null;
  setReads(next: string[]): void;
  talk: DeskTalk;
  /** Every conversation: what they are called, and which can be put beside a page. */
  conversations: readonly Conversation[] | undefined;
  forNotes: ForNotes;
}) {
  const tell = useTell(), op = useGoalOp();
  const line = forNotes.line;
  const [shared] = useState(notesShared);
  const pages = notes?.pages;

  /* ── Its main thread ── */
  const read = main?.thread ?? null;
  /** The main thread begun here (`id`), or to begin with the next question (null), until the theme read again says so. */
  const [begun, setBegun] = useState<{ was: string | null; id: string | null } | null>(null);
  const thread = begun && begun.was === read ? begun.id : read;

  /* ── What is open ── */
  const middle = useMiddle({ goal, thread, where, pages, covers, shared, bar, go });
  const { desk, apply, arrive, there, moved, flush, leave, now } = middle;
  const used = inUse(desk), other = besideOf(desk);
  const rows = withMain(useBenches(goal), thread);
  const out = benchOut(desk, rows);
  // What is open is a view to go back to from the shelf (recent.ts); its overview is not.
  const openId = out?.id ?? null, some = used !== null;
  useEffect(() => { if (some) visited(goal.id, openId); }, [goal.id, openId, some]);

  /* ── What it has ── */
  const { has, listed: hasLists, failed } = useThemeThings(goal, { pages, covers, things, conversations, shared }), { pool, lists } = has;
  usePanesClosed(goal.id, desk, useMemo(() => (hasLists ? (thing: string) => isTheirs({ goal, lists }, thing) : null), [hasLists, goal, lists]));
  const benchActs = useBenchActs(goal);

  /* ── Opening ── */
  // The words a link pointed at (its heading), for the page it opens: brought into view once, then let go.
  const [flash, setFlash] = useState<{ page: string; words: Words } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);
  /** Pressed: it fills the middle. A web page only where the app has a pane for it, or where its card is out already;
   * elsewhere it opens in the user's browser. */
  const open = useCallback((thing: string) => {
    if (isWeb(thing) && !hasPanes && halfOf(now(), thing) === null) window.open(thing, "_blank", "noopener");
    else apply((was) => filled(was, thing));
  }, [apply, now]);
  const beside = useCallback((thing: string) => apply((was) => (hasRoom(was, thing) ? placed(was, thing) : filled(was, thing))), [apply]);
  const home = useCallback(() => leave(() => apply(cleared)), [leave, apply]);
  const openBench = useCallback((bench: Pick<Bench, "items">) => apply((was) => laid(was, bench.items.map(thingOf), there)), [apply, there]);
  /** A page named by something here (a link in a page, a conversation, a row of the tree): it fills the middle; the
   * overview's own page is the overview, and a workbench's is that workbench. */
  const follow = useCallback((item: string, words?: Words) => {
    const page = bare(item), bench = goal.benches.find((one) => one.page === page), row = bench && rows.find((one) => one.id === bench.id);
    if (row) { openBench(row); return; }
    if (covers.has(page)) { if (page.startsWith(`${goal.folder}/`)) home(); else go("note.list", page); return; }
    setFlash(words ? { page, words } : null);
    apply((was) => filled(was, page));
  }, [goal, rows, openBench, covers, home, go, apply]);
  /** A link pressed in a page, where the app has panes: it opens where the link leads, not where that page was browsed to
   * before. Elsewhere the link goes to the user's browser. */
  const openWeb = useCallback((url: string, name?: string) => {
    if (!hasPanes || !isWeb(url)) return false;
    const thing = webThing(url);
    if (!sameUrl(webAt(now(), thing), url)) paneOf(goal.id, thing)?.go(url);
    apply((was) => filled(browsed(forgot(was, thing), thing, url, name ?? ""), thing));
    return true;
  }, [apply, now, goal.id]);
  useEffect(() => {
    actions.current = { show: (thing) => (isPage(thing) ? follow(thing) : open(thing)), leave };
    return () => { actions.current = null; };
  }, [actions, follow, open, leave]);

  // An address of a workbench, or of what was open last: laid out, and the address then says what is in use.
  const named = middle.named;
  useEffect(() => {
    if (!where.desk || (named && !where.deskId) || !pages) return;
    const bench = where.deskId && rows.find((one) => one.id === where.deskId);
    if (bench) arrive((was) => { const both = laid(was, bench.items.map(thingOf), there); return named && halfOf(both, named) ? { ...both, use: halfOf(both, named)! } : both; });
    else if (!where.deskId) arrive((was) => (was.left ? was : laid(was, was.last ?? [], there)));
    else if (named) arrive((was) => filled(was, named));
    else { tell.say({ text: t("desks.missing") }); arrive(cleared); }
  }, [where.desk, where.deskId, named, pages, rows, arrive, there, tell]);

  /* ── Two side by side ── */
  const pair = pairOf(desk);
  const answer = [desk.left, desk.right].some((one) => one && isAnswer(desk, one.page));
  const called = pair && !out && !answer && itemsOf(pair).length === 2 ? things.name(pair.findLast(isPage) ?? pair[0], desk.web) : null;
  /** Something dragged in took the place of one of an open workbench's two: the workbench is those two from then on. */
  const onReplaced = (before: OnDesk, after: OnDesk) => {
    const bench = benchOut(before, rows), next = pairOf(after);
    if (!bench || !next || itemsOf(next).length < 2) return;
    doHere(goal.id, { op: "goal.bench_hold", bench: bench.id, items: next.map((thing) => bench.items.find((item) => isThing(item, thing)) ?? itemOf(thing)!) });
    tell.say({
      text: t("bench.changed", { name: bench.name || t("thing.desk") }),
      undo: () => {
        doHere(goal.id, { op: "goal.bench_hold", bench: bench.id, items: [...bench.items] });
        apply((was) => (pairOf(was)?.join() === next.join() ? { ...laid(was, bench.items.map(thingOf), there), use: before.use } : was));
      },
    });
  };

  const theme = useMemo<Theme>(() => ({ ...has, goal, desk, there, open, beside }), [has, goal, desk, there, open, beside]);
  /** What the theme has, what is at hand first: its main thread, its pages (the latest first), what it has from elsewhere. */
  const all = useMemo(() => [...new Set([
    MAIN_TALK, ...lists.hand.map(thingOf),
    ...(pages ?? NO_PAGES).filter((one) => ownPage(one, goal, covers)).sort((a, b) => b.mtime - a.mtime).map((one) => one.id),
    ...lists.kept.map(thingOf),
  ])].filter((one) => !isPage(one) || there(one)), [lists, pages, goal, covers, there]);

  /* ── Conversations ── */
  const cover = main?.pages.overview ?? null;
  // The main thread is the conversation about the theme's cover: opened in a folder without one, it is given one.
  const coverless = !!main && !cover && (used === MAIN_TALK || other === MAIN_TALK);
  useEffect(() => { if (coverless) op("goal.page", { id: goal.id, which: "overview" }).then(reread, (error: unknown) => tell.failed(error)); }, [coverless, op, goal.id, reread, tell]);
  const idOf = (thing: string) => (thing === MAIN_TALK ? thread : talkOf(thing));
  const begunIn = useTalksIn(goal.id);
  /** The theme's conversations, its main thread first, then the latest: begun in it, or put in it before. */
  const talks = useMemo<PageTalk[]>(() => {
    const at = (id: string) => conversations?.find((one) => one.id === id)?.updatedAt ?? "";
    const held = [...lists.kept, ...rows.flatMap((row) => row.items)].flatMap((item) => (item.kind === "chat" && item.id !== MAIN_THREAD ? [item.id] : []));
    const others = [...new Set([...begunIn.map((one) => one.id), ...held])].filter((id) => id !== thread);
    return [{ id: MAIN_THREAD, title: t("theme.main"), how: "asked", updatedAt: (thread && at(thread)) || "" }, ...others.map((id): PageTalk => ({ id, title: things.name(talkThing(id)), how: "asked", updatedAt: begunIn.find((one) => one.id === id)?.updatedAt ?? at(id) })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))];
  }, [conversations, lists.kept, rows, begunIn, thread, things]);
  const library = notes?.library.id;
  /** Where 「记进笔记」 saves a conversation: as a page of the folder, read with what it was about (a page), else with the
   * overview. Nowhere while there is neither. */
  const keepOf = (about: string | null): KeepTalk | null => {
    const from = about && isPage(about) && things.page(about) ? about : cover;
    return library && from ? { library, pages: pool.pages, reads: [from], name: about && isPage(about) ? things.name(about) : goal.name, parent: goal.folder } : null;
  };
  const talkOn = ({ key, page }: Sheet): TalkDrawn => {
    const isMain = page === MAIN_TALK, id = idOf(page);
    return {
      id, keep: keepOf(!isMain && desk.talk?.id === id ? desk.talk?.about ?? null : null),
      talks: talks.length > 1 || (isMain && thread) ? {
        list: talks, current: isMain ? MAIN_THREAD : id, open: (one) => apply((was) => turned(was, key, talkThing(one))),
        ...(isMain && thread ? { freshName: t("theme.main.anew"), fresh: () => { setBegun({ was: read, id: null }); line?.focus(); } } : {}),
      } : null,
      tools: isMain ? <MainClock goal={goal.id} onChange={() => go("core.automations")} /> : undefined,
    };
  };
  const pageOf = main?.pages;
  const openKind = useCallback((kind: ThreadPageKind) => { const page = pageOf?.[kind]; if (page) follow(page); }, [pageOf, follow]);
  const { proposals } = forNotes, listed = main?.listed ?? NONE_LISTED;
  const drafts = useThreadDrafts({ thread, settled: main?.settled ?? NONE_SETTLED, revised: main?.revised ?? NONE_REVISED, proposals, line, reread, open: openKind });
  const results = useResults(goal.id), latest = results.at(-1)?.at ?? "", mainOut = used === MAIN_TALK || other === MAIN_TALK;
  useEffect(() => { if (mainOut && latest) seeResults(goal.id, latest); }, [mainOut, latest, goal.id]);
  const mainThread = useMemo<Thread>(() => ({
    id: thread, said: drafts.said,
    // A new theme is asked what it is for; one that has said so, or has started its thread over, only where it is.
    blank: <>
      {goal.sentence ? <p>{t("theme.main.ask", { name: goal.name })}</p> : <p><b>{t("theme.main.first", { name: goal.name })}</b><br />{t("theme.main.first.drop")}</p>}
      <Results results={resultsBetween(results, "", undefined)} open={open} />
    </>,
    under: (turn) => <><ThreadTurn turn={turn} theme={theme} proposals={proposals} listed={listed} results={results} reread={reread} />{drafts.under(turn.run.id)}</>,
  }), [thread, drafts, goal.sentence, goal.name, results, open, theme, proposals, listed, reread]);

  /* ── The ask bar ── */
  // It is drawn at the foot of the one in use, and says what a question there is about; on a web page the Mac app shows, it
  // has the page's eye. On the overview, and in the main thread, a question goes to the main thread; under anything else,
  // to the last conversation about it, or a new one, which opens beside it (`asked`).
  const [askSlot, setAskSlot] = useState<HTMLDivElement | null>(null);
  const toMain = used === null || used === MAIN_TALK;
  const hint = t(used === null || (used === MAIN_TALK && !thread) ? "ask.hint.thing" : isTalk(used) ? "ask.hint.more" : isWeb(used) ? "ask.hint.web" : "ask.hint.page");
  const site = used !== null && isWeb(used) && hasPanes ? siteOf(webAt(desk, used)) : null;
  const sees = !!site && !!reads?.includes(site);
  // The eye goes to the ask bar, and the bar taking something new draws the app, this theme with it, again: so the eye is
  // new only when the site or whether Zirma reads it is. Made with `reads` and `setReads`, which come anew as the app is
  // drawn, it kept the theme drawing itself without end, until the Mac app's page ran out of memory.
  const readsNow = useRef({ reads, setReads });
  readsNow.current = { reads, setReads };
  const readsKnown = reads !== null;
  const eye = useMemo(() => (site && readsKnown
    ? <WebEye site={site} open={sees} set={(see) => {
      const { reads: kept, setReads: keep } = readsNow.current;
      if (kept) keep(see ? [...kept.filter((one) => one !== site), site] : kept.filter((one) => one !== site));
    }} />
    : undefined), [site, sees, readsKnown]);
  const placeAsk = line?.placeAsk, holdTalks = line?.holdTalks;
  useEffect(() => placeAsk?.({ slot: used === null ? null : askSlot, hint, extra: eye }), [placeAsk, used, askSlot, hint, eye]);
  // Asked on the overview: the bar is drawn anew at the foot of the main thread, which comes in its place. The cursor goes
  // there too, for the next words, once the bar is (a frame or two from now).
  // A new theme starts in its main thread, with its line to answer.
  const writesOn = useRef(where.talk === MAIN_TALK && !goal.sentence), focusBar = line?.focus;
  useEffect(() => {
    if (!askSlot || !writesOn.current) return;
    writesOn.current = false;
    requestAnimationFrame(() => focusBar?.());
  }, [askSlot, focusBar]);
  const [width, setWidth] = useState(() => window.innerWidth);
  // Only a conversation in sight is held, so its answers come with no card: put away, or the one of the two not shown in a
  // narrow window, its answers come as they would elsewhere.
  const goesOn = toMain ? thread : goesOnAt(desk);
  const seen = [used, width >= ONE_UNDER ? other : null].find((one) => one !== null && isTalk(one));
  const holding = seen ? idOf(seen) : null;
  useEffect(() => holdTalks?.({
    goesOn, holding,
    take: (id) => {
      if (!toMain) { apply((was) => (inUse(was) === used ? asked(was, id) : was)); return; }
      if (id !== thread) { setBegun({ was: read, id }); reread(); }
      writesOn.current = used === null;
      apply((was) => (inUse(was) === null ? filled(was, MAIN_TALK) : was));
    },
  }), [holdTalks, goesOn, holding, toMain, used, thread, read, reread, apply]);

  /* ── Drawn ── */
  /** The middle's own width says whether two things can show side by side: not the window's (the side stands beside it, and
   * Zirma's panel may be open). Measured as it is put on the page, before it is first seen, and watched. */
  const sized = useCallback((box: HTMLDivElement | null) => {
    if (!box) return;
    setWidth(box.getBoundingClientRect().width);
    const watcher = new ResizeObserver(([entry]) => { if (entry) setWidth(entry.contentRect.width); });
    watcher.observe(box);
    return () => watcher.disconnect();
  }, []);
  const tree = useMemo<SideTree>(() => ({
    used: used !== null && isPage(used) ? used : null, beside: other !== null && isPage(other) ? other : null,
    acts: (page) => thingActs(theme, page.id),
    carry: (event, page) => holdThing(event, page.id, page.title),
    // Asked before a page is renamed, moved or deleted from the side: a sheet that cannot save its words stops that.
    flush: async () => { const saved = await flush(); if (!saved) tell.say({ text: t("desks.draft") }); return saved; },
    moved, removed: (page) => apply((was) => stillThere(was, (one) => one !== page && !one.startsWith(`${page}/`)), false),
  }), [used, other, theme, flush, moved, apply, tell]);
  const empty = used === null;
  // The page the theme's own facts are kept in (its sentence, its colour) is said by the overview, not listed.
  const unlisted = useMemo(() => new Set([...covers, goal.page]), [covers, goal.page]);
  const part = useMemo<NotesPart>(() => ({ role: "side", shared, empty, tree }), [shared, empty, tree]);
  const within = useCallback((page: string, item?: string) => { if (page !== "note.list") go(page, item); else if (item) follow(item); }, [go, follow]);
  const outer = useWidgetWorld();
  const world = useMemo<WidgetWorld>(() => ({ ...outer, open: (page) => follow(page), openWeb }), [outer, follow, openWeb]);
  const icon = (cover && pages?.find((one) => one.id === cover)?.icon) || null;
  const fresh = !mainOut && ((!!thread && !!conversations?.find((one) => one.id === thread)?.unreadReplyId) || latest > resultsSeen(goal.id));
  const last = desk.last && !benchOfPair(desk.last, rows.filter((one) => !one.archived)) ? desk.last : null;
  return (
    <ThreadContext value={mainThread}>
      <WidgetWorldContext value={world}>
        <ThemeBar bar={bar} name={goal.name} icon={icon} hue={goal.hue} bench={out ? out.name || t("thing.desk") : null} called={called} onKeep={(name) => { if (pair) benchActs.keep(name, pair); }} />
        <Notes snapshot={notes} item={null} go={within} side={side} covers={unlisted} part={part} {...forNotes}
          scope={{
            root: goal.folder, name: goal.name, head: null,
            side: (folder) => <ThemeSide theme={theme} folder={folder} fresh={fresh} settings={settings} onHome={home} onAll={onAll} />,
            home: ({ showPages, status }) => {
              const lead = !side && <button type="button" className="dk-chip" onClick={showPages} title={t("desk.side")}><Icon name="list" /><b>{t("desk.side")}</b></button>;
              return (
                <div ref={sized} className="dk">
                  {empty ? (
                    <Overview theme={theme} refresh={refresh} cover={cover} icon={icon} near={all.filter((one) => !isTalk(one))} failed={failed}
                      problem={problem} start={lead} status={status} work={{ last, benches: rows, acts: benchActs, onLast: () => apply((was) => laid(was, was.last ?? [], there)), onBench: openBench }} />
                  ) : <>
                    {status}
                    <Desk theme={theme} middle={middle} shareKey={deskScope(goal.id, out?.id)} where={where} notes={notes} covers={covers} hiddenPages={hidden} shared={shared} flash={flash} width={width}
                      lead={lead} near={all.filter((one) => halfOf(desk, one) === null)} talk={talk} line={line} talkOn={talkOn} foot={setAskSlot} go={go} follow={follow} onReplaced={onReplaced} forNotes={forNotes} />
                  </>}
                </div>
              );
            },
          }} />
      </WidgetWorldContext>
    </ThreadContext>
  );
}
