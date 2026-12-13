/** A long-term thing's folder open on its desk (docs/design/workbench.md §16.5; D2, D3; §16.15, T1, T2). At the left,
 * the folder's side: whose desk it is, its pages (the one in use lit), and under them the small pieces one looks at
 * while working, there whatever is in the middle (the components of the thing's workbench page: its to-dos, its
 * links, a quick note; each folds to its head, pieces.ts; Cover.tsx draws them), then how far along it is. Beside it
 * the desk, the folder opened: in the top bar a tab for each thing out (DeskTabs.tsx), and the page under it in the
 * folder's colour; there the middle, the whole width, which holds the work itself: one page, or two side by side,
 * each in the notes' own editor (Notes' `part`), the seam between them dragged to share the width (split.ts,
 * §16.16); with nothing in the middle, what is out is laid out there, each thing
 * a small picture of itself.
 *
 * Where a page goes is decided by where it was opened from (onDesk.ts): from the side or a tab it comes to the
 * middle; from the work itself (a link in a page, one of the pieces) it goes beside, and the page being written does
 * not move. A tab or a row of the side can be dragged onto either half. The page in use is the page's address, so the bar under the page
 * asks Zirma about that one; the rest of what is out is kept on this device and is there again the next time.
 *
 * A web page is one of the things out too (D4; WebSheet.tsx): in the Mac app a link pressed in the small pieces opens
 * beside the work in the app's browser pane, and the middle holds one web page at most (onDesk.ts). A table comes
 * with its own cut (W4); a phone shows the folder as before, without a desk (§16.9). */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { GoalSummary } from "@zirma/module-goals/types";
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
import { BenchColumnContext, useWidgetWorld, WidgetWorldContext, type BenchColumn, type WidgetWorld } from "../note/widgets/world.ts";
import type { CoverMode, PiecesHands } from "./Cover.tsx";
import {
  arrived, browsed, forgot, inUse, isWeb, keepDesk, laidOut, movedTo, readDesk, setAside, stillThere, toBeside, toMiddle, toSide, turnTo, using, webAt,
  type OnDesk, type Sheet,
} from "./onDesk.ts";
import { DeskTabs, DRAG_WEB, dragThing } from "./DeskTabs.tsx";
import { WebSheet } from "./WebSheet.tsx";
import { folded, keepPieces, readPieces, type Pieces } from "./pieces.ts";
import { keepShare, readShare, settle as settleShare, shareFor, STEP } from "./split.ts";
import "./desk.css";

const PAGE = "goal.home";
/** At this width and under, the desk shows one thing of two at a time (desk.css `@container desk`). */
const ONE_UNDER = 700;
/** How long a sheet the desk opened with waits for its page to be listed, before it is taken for gone. */
const UNSURE_MS = 5000;

/** What the notes' page takes besides the notes themselves (Goals.tsx `NotesProps`), handed on to every part. */
type ForNotes = Omit<Parameters<typeof Notes>[0], "snapshot" | "item" | "go" | "side" | "scope" | "part" | "covers" | "hidden" | "head">;

/** A page's id without the to-do an address may point at. */
const bare = (item: string) => { const hash = item.indexOf("#"); return hash === -1 ? item : item.slice(0, hash); };

type Change = (desk: OnDesk) => OnDesk;
type Words = string | { heading: string };

export function OpenDesk({ thing, where, notes, covers, hidden, side, bar, go, head, pieces: drawPieces, reads, setReads, forNotes }: {
  thing: GoalSummary;
  /** What the address names: the page in use, or none (the workbench). */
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
  /** Above the tree: the way out of the folder, and whose it is. */
  head: ReactNode;
  /** The small pieces, in the side under the folder's pages: the components of the thing's workbench page. A page
   * opened from one goes beside the work. */
  pieces(hands: PiecesHands): ReactNode;
  /** The sites Zirma may read on this desk (the goal's `reads:`), null until the goal is read; and the way to change
   * them, from a web page's bar. */
  reads: readonly string[] | null;
  setReads(next: string[]): void;
  forNotes: ForNotes;
}) {
  const named = where.web ?? deskPage(thing, where);
  const [shared] = useState(notesShared);
  const [desk, setDesk] = useState<OnDesk>(() => arrived(readDesk(thing.id), named));
  // The address is where the page in use is said: when it changes (from elsewhere, or by a part of this desk), the
  // desk follows it.
  const [seen, setSeen] = useState(named);
  if (seen !== named) { setSeen(named); setDesk((was) => arrived(was, named)); }
  const now = useRef({ desk, named });
  now.current = { desk, named };
  // The words a link pointed at (its heading), for the sheet its page opens in: brought into view once, then let go.
  const [flash, setFlash] = useState<{ page: string; words: Words } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(timer);
  }, [flash]);

  // The small pieces: which are folded (kept on this device), and what is being done to the workbench page itself
  // (arranged by hand, or looked at as the page it is).
  const [pieces, setPieces] = useState<Pieces>(() => readPieces(thing.id));
  /** Where the seam between two sheets was left (split.ts): null while it has not been moved. */
  const [share, setShare] = useState<number | null>(() => readShare(thing.id));
  const [mode, setMode] = useState<CoverMode>(null);
  const [width, setWidth] = useState(() => window.innerWidth);
  /** Under the tabs, beside the side: what lies over the desk (the cover's history) is put here. */
  const [body, setBody] = useState<HTMLDivElement | null>(null);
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
  // The folder is open in its colour while the desk is out: the top bar is its, and the page under it its board.
  useEffect(() => {
    if (!bar) return;
    bar.hold(thing.hue);
    return () => bar.hold(null);
  }, [bar, thing.hue]);
  useEffect(() => keepPieces(thing.id, pieces), [thing.id, pieces]);

  /** A change to what is out: drawn at once, and the address made to say which page is now in use. */
  const apply = useCallback((change: Change) => {
    const next = change(now.current.desk);
    if (next === now.current.desk) return;
    now.current = { ...now.current, desk: next };
    setDesk(next);
    if (inUse(next) !== now.current.named) go(PAGE, deskItem(thing, inUse(next)));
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
    desk: { use: inUse(desk), beside: (page) => apply((was) => toBeside(was, page)) },
    sheets: {
      none: !desk.mid.length,
      flush: async () => { await Promise.all([...holds.current.values()].map((flush) => flush())); },
      moved: (from, to) => apply((was) => movedTo(was, from, to)),
    },
  }), [shared, desk, apply]);
  /** What the side asks for: a page from the tree comes to the middle; with none named, the desk is spread out. */
  const sideGo = useCallback((page: string, item?: string) => {
    if (page !== "note.list") go(page, item);
    else if (item) apply((was) => toMiddle(was, bare(item)));
    else apply(laidOut);
  }, [go, apply]);

  /** Opened from the work: a link in a page, a door or a to-do on the bench. It goes beside what is in use. */
  const openBeside = useCallback((page: string, words?: Words) => {
    const id = bare(page);
    if (covers.has(id)) { if (id.startsWith(`${thing.folder}/`)) apply(laidOut); else go("note.list", id); return; }
    setFlash(words ? { page: id, words } : null);
    apply((was) => toBeside(was, id));
  }, [apply, covers, go, thing.folder]);
  /** A link pressed in the small pieces, where the app's browser pane is: its page opens beside the work, where the
   * link leads (not where it was browsed to before). Elsewhere the link goes to the user's browser. */
  const openWeb = useCallback((url: string, name?: string) => {
    if (!desktop?.browser || !isWeb(url)) return false;
    apply((was) => toBeside(browsed(forgot(was, url), url, url, name ?? ""), url));
    return true;
  }, [apply]);
  const outer = useWidgetWorld();
  const world = useMemo<WidgetWorld>(() => ({ ...outer, open: (page) => openBeside(page), openWeb }), [outer, openBeside, openWeb]);

  // A page dragged over the middle (a slip, a row of the side): the half it is over takes it.
  const [over, setOver] = useState<0 | 1 | null>(null);
  const takes = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes(DRAG_PAGE) || event.dataTransfer.types.includes(DRAG_WEB);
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
  const column = useMemo<BenchColumn>(() => ({
    shut: new Set(pieces.shut), fold: (key, shut) => setPieces((was) => folded(was, key, shut)),
  }), [pieces.shut]);
  // The workbench page looked at as it is written has the middle's place: a page brought to the middle (from the
  // side, the row, a link) takes it back.
  const inMiddle = desk.mid.map((one) => one.page).join("\n");
  useEffect(() => { setMode((was) => (was === "source" ? null : was)); }, [inMiddle]);
  // The small pieces, with what they read and how they stand: in the side, or, as the page it is (「原文」), in the
  // middle's place. What one of them opens is to be seen: where the side is a drawer, it folds away first (the side's
  // `tuck`, the latest one it handed over).
  const tucks = useRef<() => void>(() => undefined);
  const fromPiece = useCallback((page: string) => { tucks.current(); openBeside(page); }, [openBeside]);
  const sideWorld = useMemo<WidgetWorld>(() => ({
    ...world, open: fromPiece, openWeb: (url, name) => { const opened = openWeb(url, name); if (opened) tucks.current(); return opened; },
  }), [world, fromPiece, openWeb]);
  const piecesHere = (tuck: () => void) => {
    tucks.current = tuck;
    return (
      <WidgetWorldContext value={sideWorld}>
        <BenchColumnContext value={column}>{drawPieces({ mode, setMode, onPage: fromPiece, over: body })}</BenchColumnContext>
      </WidgetWorldContext>
    );
  };
  // Each sheet stays where it is in the document whichever side it stands on (its side is its `order`, 0 or 2, the
  // seam's 1 between): changing sides moves nothing, so no page loses its place or its cursor.
  const inOrder = useMemo(() => [...desk.mid].sort((a, b) => a.key - b.key), [desk.mid]);

  const home = ({ showPages, status }: { showPages(): void; status: ReactNode }): ReactNode => (
    <WidgetWorldContext value={world}>
      <div className="dk" data-k={thing.hue} ref={sized}>
        {bar && createPortal(
          <DeskTabs desk={desk} titles={titles} cramped={width <= ONE_UNDER} apply={apply}
            // With the side folded away, whose desk this is stands first, and is the way to its pages (§16.5).
            lead={!side && <button type="button" className="dk-chip" onClick={showPages} aria-label={t("notes.pages")} title={t("notes.pages")}><Icon name="folder" /><b>{thing.name}</b></button>} />,
          bar.host,
        )}
        {status}
        <div className="dk-body" ref={setBody} data-cover={mode === "source" ? "source" : undefined}>
          <section className="dk-mid" aria-label={t("desk.middle")} data-n={desk.mid.length} data-sizing={dragged !== null || undefined}
            style={two ? { "--share": split } as CSSProperties : undefined}
            onDragOverCapture={(event) => {
              if (!takes(event)) return;
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = "move";
              const at = half(event);
              if (at !== over) setOver(at);
            }}
            onDragLeave={(event) => { if (over !== null && !event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null); }}
            onDropCapture={(event) => {
              if (!takes(event)) return;
              event.preventDefault();
              event.stopPropagation();
              const page = event.dataTransfer.getData(DRAG_PAGE) || event.dataTransfer.getData(DRAG_WEB), at = half(event);
              setOver(null);
              if (page && !covers.has(page)) apply((was) => toSide(was, page, at));
            }}>
            {desk.mid.length
              ? inOrder.map((one) => {
                const at = desk.mid.indexOf(one);
                if (isWeb(one.page)) {
                  const thingUrl = one.page;
                  return (
                    <WebSheet key={one.key} url={webAt(desk, thingUrl)} title={desk.web?.[thingUrl]?.title ?? ""} at={at} two={two} active={at === desk.use} reads={reads}
                      onUse={() => apply((was) => using(was, one.key))} onBrowsed={(url, title) => apply((was) => browsed(was, thingUrl, url, title))} onReads={setReads} />
                  );
                }
                return (
                  <DeskSheet key={one.key} sheet={one} at={at} two={two} active={at === desk.use} thing={thing} notes={notes} covers={covers} hidden={hidden} shared={shared} flash={flash}
                    item={one.page === named ? (where.page ? `${thing.folder}/${where.page}` : where.note ?? one.page) : one.page}
                    go={go} apply={apply} beside={openBeside} holds={holds.current} forNotes={forNotes} />
                );
              })
              : <Spread row={desk.row} titles={titles} web={desk.web} onOpen={(page) => apply((was) => toMiddle(was, page))} />}
            {two && <Seam share={split} given={given} onMove={setDragged}
              onSet={(at) => { setDragged(null); setShare(at); keepShare(thing.id, at); }} />}
            {over !== null && <div className="dk-drop" data-side={over} aria-hidden="true" />}
          </section>
          {/* Kept drawn while 「原文」 has its place: a sheet may hold words not saved yet. */}
          {mode === "source" && piecesHere(() => undefined)}
        </div>
      </div>
    </WidgetWorldContext>
  );

  return (
    <Notes snapshot={notes} item={null} go={sideGo} side={side} covers={covers}
      scope={{ root: thing.folder, name: thing.name, head, home, pieces: mode === "source" ? null : ({ tuck }) => piecesHere(tuck) }} part={part} {...forNotes} />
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
function Spread({ row, titles, web, onOpen }: { row: readonly string[]; titles: ReadonlyMap<string, NotePage>; web: OnDesk["web"]; onOpen(page: string): void }) {
  if (!row.length) return <div className="dk-spread"><p className="dk-spread-none">{t("desk.spread.none")}</p></div>;
  return (
    <div className="dk-spread">
      <ul className="dk-laid" aria-label={t("desk.out")}>
        {row.map((page) => {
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
function DeskSheet({ sheet, at, two, active, item, thing, notes, covers, hidden, shared, flash, go, apply, beside, holds, forNotes }: {
  sheet: Sheet;
  /** Which side it stands on: 0 the left, or alone; 1 the right. */
  at: number; two: boolean; active: boolean;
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
    </div>
  );
}
