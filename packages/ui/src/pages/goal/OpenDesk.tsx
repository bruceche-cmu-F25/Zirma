/** A long-term thing's folder, open (docs/design/workbench.md §16.5; D2, D3; §16.15, T1; §16.17, V1). At the left,
 * the folder's side: whose folder it is, a row for each of its two places, its overview and its desk (the one shown
 * lit, the desk with how many things are out on it), and its pages (on the desk, the one in use lit). Beside it one
 * of the two places, each with its own address (modules.ts `thingPlace`):
 *
 * - its overview (Overview.tsx), which opening the folder shows first: where the thing stands, what the desk was
 *   left with, and the components of its workbench page as cards;
 * - its desk, the folder opened: in the top bar a tab for each thing out (DeskTabs.tsx), shaped as a folder's, on the
 *   page's own colour (no folder colour, §16.17); there the middle, the whole width, which holds the work itself: one page, or two side by side,
 *   each in the notes' own editor (Notes' `part`), the seam between them dragged to share the width (split.ts,
 *   §16.16); with nothing in the middle, what is out is laid out there, each thing a small picture of itself.
 *
 * Where a page goes is decided by where it was opened from (onDesk.ts): from the side or a tab it comes to the
 * middle, and the desk is shown; from the work itself (a link in a page, a card of the overview) it goes beside, and
 * the page being written does not move. A tab or a row of the side can be dragged onto either half. The page in use is the page's address, so the bar under the page
 * asks Zirma about that one; the rest of what is out is kept on this device and is there again the next time.
 *
 * A web page is one of the things out too (D4; WebSheet.tsx): in the Mac app a link pressed on a card opens beside
 * the work in the app's browser pane, and the middle holds one web page at most (onDesk.ts). A table comes
 * with its own cut (W4); a phone shows the folder as before, without a desk (§16.9).
 *
 * Zirma is asked from the sheet in use (§16.17 5; V2): the app's ask bar is at its foot (PageLine.placeAsk), saying
 * what a question there is about, a web page's eye in it. A question is a conversation on the desk (TalkSheet.tsx): it
 * comes in beside the sheet it asked about, and the bar goes with it; 「收进标签」 puts it back into its tab and the
 * middle as it was (onDesk.ts `asked`, `folded`). Asked on the overview, the conversation opens at its right, and the
 * overview narrows; it does not go on the desk. */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { siteOf, type GoalSummary } from "@zirma/module-goals/types";
import type { Conversation } from "@zirma/protocol";
import type { NotePage, NotesSnapshot } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { desktop } from "../../desktop.ts";
import { deskItem, deskPage, type ThingPlace } from "../../modules.ts";
import { Icon } from "../../shell/icons.tsx";
import { dragHandle } from "../../shell/layout.ts";
import type { PageBar } from "../../shell/page.ts";
import { DRAG_PAGE } from "../../shell/pagePick.ts";
import { Notes, notesShared, type NotesPart, type NotesShared } from "../note/Notes.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { PageGlyph } from "../note/pageIcons.tsx";
import { dayOf } from "../note/notesModel.ts";
import { useWidgetWorld, WidgetWorldContext, type WidgetWorld } from "../note/widgets/world.ts";
import { Overview, type OverviewHands } from "./Overview.tsx";
import {
  arrived, asked, browsed, folded, forgot, fromOverview, goesOnAt, inUse, isTalk, isWeb, keepDesk, laidOut, movedTo, readDesk, setAside, stillThere, talkOf, talkOn, toBeside,
  toMiddle, toSide, turnTo, using, webAt, type OnDesk, type Sheet,
} from "./onDesk.ts";
import { DeskTabs, DRAG_TALK, DRAG_WEB, dragThing, nameOf, talkTitle } from "./DeskTabs.tsx";
import { TalkSheet, type DeskTalk, type KeepTalk } from "./TalkSheet.tsx";
import { WebEye } from "./WebEye.tsx";
import { WebSheet } from "./WebSheet.tsx";
import { keepShare, readShare, settle as settleShare, shareFor, STEP } from "./split.ts";
import "./desk.css";

const PAGE = "goal.home";
/** At this width and under, the desk shows one thing of two at a time (desk.css `@container desk`). */
const ONE_UNDER = 700;
/** How long a sheet the desk opened with waits for its page to be listed, before it is taken for gone. */
const UNSURE_MS = 5000;

/** What the notes' page takes besides the notes themselves (Goals.tsx `NotesProps`), handed on to every part. */
type ForNotes = Omit<Parameters<typeof Notes>[0], "snapshot" | "item" | "go" | "side" | "scope" | "part" | "covers" | "hidden">;

/** A page's id without the to-do an address may point at. */
const bare = (item: string) => { const hash = item.indexOf("#"); return hash === -1 ? item : item.slice(0, hash); };

type Change = (desk: OnDesk) => OnDesk;
type Words = string | { heading: string };

export function OpenDesk({ thing, sentence, where, notes, covers, hidden, side, bar, go, head, cards, reads, setReads, talk, conversations, forNotes }: {
  thing: GoalSummary;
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
  /** The top bar's part that is the page's, where the tabs go; null where there is no top bar. */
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
  /** Every conversation, for the name of the desk's on its tab. */
  conversations: readonly Conversation[] | undefined;
  forNotes: ForNotes;
}) {
  const named = where.web ?? where.talk ?? deskPage(thing, where);
  /** The overview is shown, not the desk: what is out stays as it was left, and nothing of it is in use here. */
  const over = !where.desk;
  const [shared] = useState(notesShared);
  const [desk, setDesk] = useState<OnDesk>(() => (over ? readDesk(thing.id) : arrived(readDesk(thing.id), named)));
  // The address is where the page in use is said: when it changes (from elsewhere, or by a part of this desk), the
  // desk follows it. The overview's address says nothing of the desk.
  const seen = over ? null : named;
  const [had, setHad] = useState<string | null>(seen);
  if (had !== seen) { setHad(seen); if (!over) setDesk((was) => arrived(was, named)); }
  const now = useRef({ desk, named, over, thing: thing.id });
  now.current = { desk, named, over, thing: thing.id };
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
  // While the desk is out the top bar is its: its tabs stand where the page's name was. Neither place is in the
  // folder's colour (§16.17); the overview is a plain page of the app.
  useEffect(() => {
    if (!bar || over) return;
    bar.hold(true);
    return () => bar.hold(false);
  }, [bar, over]);

  /** A change to what is out: drawn at once, and the address made to say which page is now in use. `show`: the desk
   * is to be seen, from the overview too (a page from the side, a link on a card); otherwise a change made while the
   * overview shows (a page that left the notes) does not take it away. */
  const apply = useCallback((change: Change, show = false) => {
    const was = now.current, next = change(was.desk);
    if (next !== was.desk) { now.current = { ...was, desk: next }; setDesk(next); }
    if (was.over ? show : next !== was.desk && inUse(next) !== was.named) go(PAGE, deskItem(thing, inUse(next)));
  }, [go, thing]);

  useEffect(() => keepDesk(thing.id, desk), [thing.id, desk]);

  // What is no longer in the notes leaves the desk. A slip goes at once. A sheet stays: it may hold words not saved
  // yet, and says itself what happened to its page. Only the sheets this desk opened with (as it was left, or as the
  // address named) are let go when their page is not there, and only after a moment: a page moved here a moment ago
  // is named by the address before any list has it.
  const pages = notes?.pages;
  const unsure = useRef<Set<number> | null>(null);
  unsure.current ??= new Set(desk.mid.map((one) => one.key));
  const since = useRef(Date.now());
  const settle = useCallback(() => {
    if (!pages) return;
    const waiting = unsure.current!;
    const there = (page: string) => pages.some((one) => one.id === page) && !covers.has(page);
    const late = Date.now() - since.current >= UNSURE_MS;
    apply((was) => {
      for (const one of was.mid) if (there(one.page)) waiting.delete(one.key);
      return stillThere(was, (page) => there(page) || Date.now() - (shared.known.get(page) ?? 0) < 5000, (one) => !waiting.has(one.key) || !late);
    });
  }, [pages, covers, shared, apply]);
  useEffect(settle, [settle]);
  const settleNow = useRef(settle);
  settleNow.current = settle;
  useEffect(() => { const timer = setTimeout(() => settleNow.current(), UNSURE_MS + 100); return () => clearTimeout(timer); }, []);

  // Each sheet's way to save its words now: all of them, before a page is moved in the tree.
  const holds = useRef(new Map<number, () => Promise<void>>());
  const part = useMemo<NotesPart>(() => ({
    role: "side", shared,
    desk: { use: over ? null : inUse(desk), beside: (page) => apply((was) => toBeside(was, page), true) },
    sheets: {
      none: !desk.mid.length,
      flush: async () => { await Promise.all([...holds.current.values()].map((flush) => flush())); },
      moved: (from, to) => apply((was) => movedTo(was, from, to)),
    },
  }), [shared, desk, over, apply]);
  /** What the side asks for: a page from the tree comes to the middle, and the desk is shown; with none named, the
   * desk is spread out (on the desk: the overview is left as it is). */
  const sideGo = useCallback((page: string, item?: string) => {
    if (page !== "note.list") go(page, item);
    else if (item) apply((was) => toMiddle(was, bare(item)), true);
    else if (!now.current.over) apply(laidOut);
  }, [go, apply]);

  /** Opened from the work: a link in a page, a card of the overview. It goes on the desk, beside what is in use; from
   * the overview it is then the one in use (`fromOverview`). The thing's own cover is its overview. */
  const openBeside = useCallback((page: string, words?: Words) => {
    const id = bare(page);
    if (covers.has(id)) { if (id.startsWith(`${thing.folder}/`)) go(PAGE, thing.id); else go("note.list", id); return; }
    setFlash(words ? { page: id, words } : null);
    apply((was) => (now.current.over ? fromOverview : toBeside)(was, id), true);
  }, [apply, covers, go, thing.folder, thing.id]);
  /** A link pressed on a card, where the app's browser pane is: its page opens on the desk beside the work, where the
   * link leads (not where it was browsed to before). Elsewhere the link goes to the user's browser. */
  const openWeb = useCallback((url: string, name?: string) => {
    if (!desktop?.browser || !isWeb(url)) return false;
    apply((was) => (now.current.over ? fromOverview : toBeside)(browsed(forgot(was, url), url, url, name ?? ""), url), true);
    return true;
  }, [apply]);
  const outer = useWidgetWorld();
  const world = useMemo<WidgetWorld>(() => ({ ...outer, open: (page) => openBeside(page), openWeb }), [outer, openBeside, openWeb]);

  // A page dragged over the middle (a slip, a row of the side): the half it is over takes it.
  const [target, setTarget] = useState<0 | 1 | null>(null);
  const takes = (event: DragEvent<HTMLElement>) => [DRAG_PAGE, DRAG_WEB, DRAG_TALK].some((kind) => event.dataTransfer.types.includes(kind));
  const half = (event: DragEvent<HTMLElement>): 0 | 1 => {
    // With two sheets, each half is a sheet, wherever the seam stands.
    const seam = event.currentTarget.querySelector(":scope > .dk-seam")?.getBoundingClientRect();
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientX < (seam ? seam.left + seam.width / 2 : box.left + box.width / 2) ? 0 : 1;
  };

  const titles = useMemo(() => new Map((pages ?? []).map((one) => [one.id, one] as const)), [pages]);
  const two = desk.mid.length === 2;
  // How the two share the middle: as the seam was left, or as their kinds give it.
  const kind = (at: number) => (isWeb(desk.mid[at]?.page ?? "") ? "web" as const : "page" as const);
  const given = shareFor(kind(0), kind(1));
  const [dragged, setDragged] = useState<number | null>(null);
  const split = dragged ?? share ?? given;
  // Each sheet stays where it is in the document whichever side it stands on (its side is its `order`, 0 or 2, the
  // seam's 1 between): changing sides moves nothing, so no page loses its place or its cursor.
  const inOrder = useMemo(() => [...desk.mid].sort((a, b) => a.key - b.key), [desk.mid]);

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
  const hint = over ? t(overTalk ? "ask.hint.more" : "ask.hint.thing")
    : used === null ? undefined : t(isTalk(used) ? "ask.hint.more" : isWeb(used) ? "ask.hint.web" : "ask.hint.page");
  const site = used !== null && isWeb(used) && desktop?.browser ? siteOf(webAt(desk, used)) : null;
  const sees = !!site && !!reads?.includes(site);
  const eye = useMemo(() => (site && reads
    ? <WebEye site={site} open={sees} set={(open) => setReads(open ? [...reads.filter((one) => one !== site), site] : reads.filter((one) => one !== site))} />
    : undefined), [site, sees, reads, setReads]);
  const slot = over && !overTalk ? null : askSlot;
  const placeAsk = line?.placeAsk;
  useEffect(() => placeAsk?.({ slot, hint, extra: eye }), [placeAsk, slot, hint, eye]);
  const holdTalks = line?.holdTalks;
  const goesOn = over ? overTalk : goesOnAt(desk);
  // Only a conversation in sight is held, so its answers come with no card: folded into its tab, or the half of the
  // middle not shown on a narrow desk, its answers come as they would elsewhere.
  const inSight = !over && desk.mid.some((one, at) => isTalk(one.page) && (width > ONE_UNDER || at === desk.use));
  const holding = over ? overTalk : inSight ? talkOn(desk)?.id ?? null : null;
  // An answer to where a question went comes after it was sent: by then the user may have left this desk.
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  const ofThing = thing.id;
  useEffect(() => holdTalks?.({
    goesOn, holding,
    take: (id) => {
      if (gone.current || now.current.thing !== ofThing) return;
      if (now.current.over) setOverTalk(id); else apply((was) => asked(was, id));
    },
  }), [holdTalks, goesOn, holding, apply, ofThing]);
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
  /** Under the side's search, above the folder's pages: its two places, the one shown lit. The desk says how many
   * things are out on it. Where the side is a drawer, it folds away as it goes. */
  const places = ({ tuck }: { tuck(): void }) => (
    <nav className="gl-places" aria-label={t("ov.places")}>
      <button type="button" className="gl-place" aria-current={over ? "page" : undefined} onClick={() => { tuck(); if (!over) go(PAGE, thing.id); }}>
        <Icon name="gauge" /><span>{t("ov.place.over")}</span>
      </button>
      <button type="button" className="gl-place" aria-current={over ? undefined : "page"} onClick={() => { tuck(); if (over) toDesk(); }}>
        <Icon name="desk" /><span>{t("ov.place.desk")}</span>{desk.row.length > 0 && <small>{desk.row.length}</small>}
      </button>
    </nav>
  );

  const talks = line?.talks;
  const home = ({ showPages, status }: { showPages(): void; status: ReactNode }): ReactNode => (over
    ? (
      <WidgetWorldContext value={world}>
        <div className="ov-pair" data-talk={overTalk ? "" : undefined}>
          <Overview thing={thing} line={sentence} desk={desk} titles={titles} talkName={talkName} status={status} onResume={toDesk}
            talks={talks?.list.length ? { list: talks.list, current: overTalk, open: setOverTalk } : null}
            cards={(hands) => cards({ ...hands, onPage: openBeside })} />
          {overTalk && (
            <TalkSheet key={overTalk} id={overTalk} about={thing.name} kind="overview" foot={setAskSlot} talk={talk} line={line} keep={keepOf(null)}
              end={<button type="button" className="nt-ib" onClick={() => setOverTalk(null)} aria-label={t("desk.talk.close")} title={t("desk.talk.close")}><Icon name="close" /></button>} />
          )}
        </div>
      </WidgetWorldContext>
    )
    : <WidgetWorldContext value={world}>
      <div className="dk" ref={sized}>
        {bar && createPortal(
          <DeskTabs desk={desk} titles={titles} cramped={width <= ONE_UNDER} apply={apply} talkName={talkName}
            // With the side folded away, whose desk this is stands first, and is the way to its pages (§16.5).
            lead={!side && <button type="button" className="dk-chip" onClick={showPages} aria-label={t("notes.pages")} title={t("notes.pages")}><Icon name="folder" /><b>{thing.name}</b></button>} />,
          bar.host,
        )}
        {status}
        <div className="dk-body">
          <section className="dk-mid" aria-label={t("desk.middle")} data-n={desk.mid.length} data-sizing={dragged !== null || undefined}
            style={two ? { "--share": split } as CSSProperties : undefined}
            onDragOverCapture={(event) => {
              if (!takes(event)) return;
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = "move";
              const at = half(event);
              if (at !== target) setTarget(at);
            }}
            onDragLeave={(event) => { if (target !== null && !event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(null); }}
            onDropCapture={(event) => {
              if (!takes(event)) return;
              event.preventDefault();
              event.stopPropagation();
              const page = event.dataTransfer.getData(DRAG_PAGE) || event.dataTransfer.getData(DRAG_WEB) || event.dataTransfer.getData(DRAG_TALK), at = half(event);
              setTarget(null);
              if (page && !covers.has(page)) apply((was) => toSide(was, page, at));
            }}>
            {desk.mid.length
              ? inOrder.map((one) => {
                const at = desk.mid.indexOf(one), active = at === desk.use;
                const foot = active ? setAskSlot : undefined;
                if (isWeb(one.page)) {
                  const thingUrl = one.page;
                  return (
                    <WebSheet key={one.key} url={webAt(desk, thingUrl)} title={desk.web?.[thingUrl]?.title ?? ""} at={at} two={two} active={active} foot={foot}
                      onUse={() => apply((was) => using(was, one.key))} onBrowsed={(url, title) => apply((was) => browsed(was, thingUrl, url, title))} />
                  );
                }
                const conversation = talkOf(one.page);
                if (conversation) {
                  const about = desk.talk?.about || null;
                  return (
                    <TalkSheet key={one.key} id={conversation} about={about ? titleOf(about) : ""} kind="desk" foot={foot} talk={talk} line={line} keep={keepOf(about)}
                      sheet={{ at, two, active, onUse: () => apply((was) => using(was, one.key)) }}
                      end={<button type="button" className="nt-ib" onClick={() => apply(folded)} aria-label={t("desk.talk.fold")} title={t("desk.talk.fold")}><Icon name="tuck" /></button>} />
                  );
                }
                return (
                  <DeskSheet key={one.key} sheet={one} at={at} two={two} active={active} foot={foot} thing={thing} notes={notes} covers={covers} hidden={hidden} shared={shared} flash={flash}
                    item={one.page === named ? (where.page ? `${thing.folder}/${where.page}` : where.note ?? one.page) : one.page}
                    go={go} apply={apply} beside={openBeside} holds={holds.current} forNotes={forNotes} />
                );
              })
              : <Spread row={desk.row} titles={titles} web={desk.web} talkName={talkName} onOpen={(page) => apply((was) => toMiddle(was, page))} />}
            {two && <Seam share={split} given={given} onMove={setDragged}
              onSet={(at) => { setDragged(null); setShare(at); keepShare(thing.id, at); }} />}
            {target !== null && <div className="dk-drop" data-side={target} aria-hidden="true" />}
          </section>
        </div>
      </div>
    </WidgetWorldContext>);

  return (
    <Notes snapshot={notes} item={null} go={sideGo} side={side} covers={covers}
      scope={{ root: thing.folder, name: thing.name, head, under: places, home }} part={part} {...forNotes} />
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

/** With nothing in the middle, what is out on the desk is laid out there (§16.5 「工作台」): each thing a small picture
 * of itself, its name, its first words and when it was last changed. A press brings it to the middle; it can be
 * dragged onto either half, as its tab can. With nothing out, the desk says how a page comes to it. */
function Spread({ row, titles, web, talkName, onOpen }: {
  row: readonly string[]; titles: ReadonlyMap<string, NotePage>; web: OnDesk["web"];
  /** A conversation's name: its first question. */
  talkName(id: string): string;
  onOpen(page: string): void;
}) {
  if (!row.length) return <div className="dk-spread"><p className="dk-spread-none">{t("desk.spread.none")}</p></div>;
  return (
    <div className="dk-spread">
      <ul className="dk-laid" aria-label={t("desk.out")}>
        {row.map((page) => {
          const conversation = talkOf(page);
          if (conversation) {
            const name = talkName(conversation);
            return (
              <li key={page}>
                <button type="button" className="dk-mini" data-talk onClick={() => onOpen(page)} draggable title={name} onDragStart={(event) => dragThing(event, page)}>
                  <span className="dk-mini-face"><b>{name}</b><span>{t("desk.talk")}</span></span>
                  <span className="dk-mini-name"><Icon name="chat" /><span>{name}</span></span>
                </button>
              </li>
            );
          }
          if (isWeb(page)) {
            const at = web?.[page], title = at?.title || hostOf(page);
            return (
              <li key={page}>
                <button type="button" className="dk-mini" data-web onClick={() => onOpen(page)} draggable title={at?.url ?? page} onDragStart={(event) => dragThing(event, page)}>
                  <span className="dk-mini-face"><b>{title}</b><span>{hostOf(at?.url ?? page)}</span></span>
                  <span className="dk-mini-name"><Icon name="globe" /><span>{title}</span></span>
                </button>
              </li>
            );
          }
          const known = titles.get(page);
          const title = known?.title ?? page.slice(page.lastIndexOf("/") + 1);
          return (
            <li key={page}>
              <button type="button" className="dk-mini" onClick={() => onOpen(page)} draggable title={title} onDragStart={(event) => dragThing(event, page)}>
                <span className="dk-mini-face"><b>{title}</b>{known?.first && <span>{known.first}</span>}</span>
                <span className="dk-mini-name"><PageGlyph name={known?.icon} size={13} /><span>{title}</span>{known && <small>{dayOf(known.mtime).at}</small>}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A sheet in the middle: a page of the notes in the notes' own editor, with everything a page has. A press or a
 * key inside it makes it the one in use. A page of the folder is shown as the folder's (its path starts there, a new
 * page under it is made there); a page from outside it, as the notes show it. */
function DeskSheet({ sheet, at, two, active, foot, item, thing, notes, covers, hidden, shared, flash, go, apply, beside, holds, forNotes }: {
  sheet: Sheet;
  /** Which side it stands on: 0 the left, or alone; 1 the right. */
  at: number; two: boolean; active: boolean;
  /** In use: where the ask bar goes, at its foot. */
  foot?: (place: HTMLDivElement | null) => void;
  /** The page it shows, as the address names it when this is the one in use (it may point at a to-do on the page). */
  item: string;
  thing: GoalSummary; notes: NotesSnapshot | undefined; covers: ReadonlySet<string>; hidden: ReadonlySet<string>; shared: NotesShared;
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
  const use = useCallback(() => apply((was) => using(was, key)), [apply, key]);
  const hold = useCallback((flush: () => Promise<void>) => { holds.set(key, flush); return () => { if (holds.get(key) === flush) holds.delete(key); }; }, [holds, key]);
  const part = useMemo<NotesPart>(() => ({ role: "sheet", shared, active, beside, flash, hold }), [shared, active, beside, flash, hold]);
  const inside = sheet.page.startsWith(`${thing.folder}/`);
  const scope = useMemo(() => (inside ? { root: thing.folder, name: thing.name, head: null, home: null } : undefined), [inside, thing.folder, thing.name]);
  return (
    <div className="dk-sheet" data-use={active || undefined} data-side={two ? (at ? "right" : "left") : undefined} style={{ order: at * 2 } as CSSProperties}
      onPointerDownCapture={use} onFocusCapture={use}>
      <Notes snapshot={notes} item={item} go={sheetGo} side={null} covers={covers} hidden={inside ? undefined : hidden} scope={scope} part={part} {...forNotes} />
      <div className="dk-ask" ref={foot} />
    </div>
  );
}
