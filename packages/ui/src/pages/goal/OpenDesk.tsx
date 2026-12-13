/** A long-term thing's folder open on its desk (docs/design/workbench.md §16.5; D2, D3). At the left, the folder's
 * side: whose desk it is and its pages, each row saying where its page is. Beside it the desk: a row of slips for
 * what is out, and under it the middle, which holds the work itself: one page, or two side by side, each in the
 * notes' own editor (Notes' `part`); with nothing in the middle, what is out is laid out there, each thing a small
 * picture of itself. At the right of the middle, the small pieces one looks at while working (the components of the
 * thing's workbench page: its to-dos, its links, a quick note), there whatever is in the middle: a column of cards,
 * which narrows by itself to a rail of icons and counts when two things are side by side or the desk is narrow, can
 * be kept wide, and can be put away (pieces.ts; Cover.tsx draws it).
 *
 * Where a page goes is decided by where it was opened from (onDesk.ts): from the side or the row it comes to the
 * middle; from the work itself (a link in a page) it goes beside, and the page being written does not move. A slip or
 * a row of the side can be dragged onto either half. The page in use is the page's address, so the bar under the page
 * asks Zirma about that one; the rest of what is out is kept on this device and is there again the next time.
 *
 * A web page is one of the things out too (D4; WebSheet.tsx): in the Mac app a link pressed in the small pieces opens
 * beside the work in the app's browser pane, and the middle holds one web page at most (onDesk.ts). A table comes
 * with its own cut (W4); a phone shows the folder as before, without a desk (§16.9). */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage, NotesSnapshot } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { desktop } from "../../desktop.ts";
import { deskItem, deskPage, type ThingPlace } from "../../modules.ts";
import { Icon } from "../../shell/icons.tsx";
import { DRAG_PAGE } from "../../shell/pagePick.ts";
import { Notes, notesShared, type NotesPart, type NotesShared } from "../note/Notes.tsx";
import { WHERE } from "../note/NoteTree.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { PageGlyph } from "../note/pageIcons.tsx";
import { dayOf } from "../note/notesModel.ts";
import { BenchColumnContext, useWidgetWorld, WidgetWorldContext, type BenchColumn, type WidgetWorld } from "../note/widgets/world.ts";
import type { CoverMode, PiecesHands } from "./Cover.tsx";
import {
  arrived, browsed, forgot, inUse, isWeb, keepDesk, laidOut, movedTo, readDesk, setAside, stillThere, swapped, takenOff, toBeside, toMiddle, toSide, turnTo, using, webAt, whereOf,
  type OnDesk, type Sheet,
} from "./onDesk.ts";
import { WebSheet } from "./WebSheet.tsx";
import { columnAs, folded, keepPieces, RAIL_UNDER, readPieces, settled, turned, type Pieces } from "./pieces.ts";
import "./desk.css";

const PAGE = "goal.home";
/** A web page dragged from its slip: not a page of the notes, which the tree and the pages take. */
const DRAG_WEB = "application/x-zirma-web";
/** How long a sheet the desk opened with waits for its page to be listed, before it is taken for gone. */
const UNSURE_MS = 5000;

/** What the notes' page takes besides the notes themselves (Goals.tsx `NotesProps`), handed on to every part. */
type ForNotes = Omit<Parameters<typeof Notes>[0], "snapshot" | "item" | "go" | "side" | "scope" | "part" | "covers" | "hidden" | "head">;

/** A page's id without the to-do an address may point at. */
const bare = (item: string) => { const hash = item.indexOf("#"); return hash === -1 ? item : item.slice(0, hash); };

type Change = (desk: OnDesk) => OnDesk;
type Words = string | { heading: string };

export function OpenDesk({ thing, where, notes, covers, hidden, side, go, head, pieces: drawPieces, reads, setReads, forNotes }: {
  thing: GoalSummary;
  /** What the address names: the page in use, or none (the workbench). */
  where: ThingPlace;
  notes: NotesSnapshot | undefined;
  covers: ReadonlySet<string>;
  /** The pages of long-term things, which the notes' own lists leave out: a page from outside the folder is shown
   * as it is on the notes' page. */
  hidden: ReadonlySet<string>;
  side: HTMLElement | null;
  go(page: string, item?: string): void;
  /** Above the tree: the way out of the folder, and whose it is. */
  head: ReactNode;
  /** The small pieces beside the middle: the components of the thing's workbench page, drawn as the desk says they
   * stand. A page opened from one goes beside the work. */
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

  // The small pieces: how their column stands (kept on this device), which one is shown beside the rail, and what
  // is being done to the workbench page itself (arranged by hand, or looked at as the page it is).
  const [pieces, setPieces] = useState<Pieces>(() => readPieces(thing.id));
  const [peek, setPeek] = useState<string | null>(null);
  const [mode, setMode] = useState<CoverMode>(null);
  const [narrow, setNarrow] = useState(() => window.innerWidth < RAIL_UNDER);
  /** The desk's own width says whether the column has room: not the window's (the folder's side stands beside it,
   * and Zirma's panel may be open). Measured as the desk is put on the page, before it is first seen, and watched. */
  const sized = useCallback((desk: HTMLDivElement | null) => {
    if (!desk) return;
    setNarrow(desk.getBoundingClientRect().width < RAIL_UNDER);
    const watcher = new ResizeObserver(([entry]) => { if (entry) setNarrow(entry.contentRect.width < RAIL_UNDER); });
    watcher.observe(desk);
    return () => watcher.disconnect();
  }, []);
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
    desk: { where: (page) => whereOf(desk, page), beside: (page) => apply((was) => toBeside(was, page)), out: desk.row.length, laidOut: !desk.mid.length },
    sheets: {
      none: !desk.mid.length,
      flush: async () => { await Promise.all([...holds.current.values()].map((flush) => flush())); },
      moved: (from, to) => apply((was) => movedTo(was, from, to)),
    },
  }), [shared, desk, apply]);
  /** What the side asks for: a page from the tree comes to the middle; 「工作台」 lays the bench out. */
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
    // Pressed in the piece shown beside the rail: that piece has done its work, and would lie over the page.
    setPeek(null);
    return true;
  }, [apply]);
  const outer = useWidgetWorld();
  const world = useMemo<WidgetWorld>(() => ({ ...outer, open: (page) => openBeside(page), openWeb }), [outer, openBeside, openWeb]);

  // A page dragged over the middle (a slip, a row of the side): the half it is over takes it.
  const [over, setOver] = useState<0 | 1 | null>(null);
  const takes = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes(DRAG_PAGE) || event.dataTransfer.types.includes(DRAG_WEB);
  const half = (event: DragEvent<HTMLElement>): 0 | 1 => { const box = event.currentTarget.getBoundingClientRect(); return event.clientX < box.left + box.width / 2 ? 0 : 1; };

  const titles = useMemo(() => new Map((pages ?? []).map((one) => [one.id, one] as const)), [pages]);
  const two = desk.mid.length === 2;
  // Back to one thing in the middle, the column is wide by itself again.
  useEffect(() => { if (!two) setPieces((was) => settled(was, false)); }, [two]);
  const room = useMemo(() => ({ two, narrow }), [two, narrow]);
  const as = columnAs(pieces, room);
  const rail = as === "rail" && mode === null;
  // The piece shown beside the rail stays until a press elsewhere (a card it opened over the page is its own).
  const peeked = rail ? peek : null;
  useEffect(() => {
    if (!peeked) return;
    const away = (down: PointerEvent) => { if (!(down.target as Element | null)?.closest?.(".dk-col, .ev-pop, .tell")) setPeek(null); };
    const pressed = (press: KeyboardEvent) => { if (press.key === "Escape" && !press.isComposing && !document.querySelector(".ev-pop")) setPeek(null); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", pressed);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", pressed); };
  }, [peeked]);
  const column = useMemo<BenchColumn>(() => ({
    rail, peek: peeked, setPeek, shut: new Set(pieces.shut), fold: (key, shut) => setPieces((was) => folded(was, key, shut)),
  }), [rail, peeked, pieces.shut]);
  // The workbench page looked at as it is written has the middle's place: a page brought to the middle (from the
  // side, the row, a link) takes it back.
  const inMiddle = desk.mid.map((one) => one.page).join("\n");
  useEffect(() => { setMode((was) => (was === "source" ? null : was)); }, [inMiddle]);
  /** The button at the end of the row: what a press does now, in words. */
  const turnTitle = t(as === "away" ? "desk.pieces.back" : as === "rail" && !narrow ? "desk.pieces.wide" : "desk.pieces.away");
  const turn = () => { setPeek(null); setPieces((was) => turned(was, room)); };
  // Each sheet stays where it is in the document whichever side it stands on (its side is its `order`): changing
  // sides moves nothing, so no page loses its place or its cursor.
  const inOrder = useMemo(() => [...desk.mid].sort((a, b) => a.key - b.key), [desk.mid]);

  const home = ({ showPages, status }: { showPages(): void; status: ReactNode }): ReactNode => (
    <WidgetWorldContext value={world}>
      <div className="dk" data-k={thing.hue} ref={sized}>
        <div className="dk-row">
          {/* With the side folded away, whose desk this is stands here, and is the way to its pages (§16.5). */}
          {!side && <button type="button" className="dk-chip" onClick={showPages} aria-label={t("notes.pages")} title={t("notes.pages")}><Icon name="folder" /><b>{thing.name}</b></button>}
          <span className="dk-label" id="dk-out">{t("desk.out")}</span>
          <ul className="dk-slips" aria-labelledby="dk-out">
            {desk.row.map((page) => (
              <Slip key={page} page={page} known={titles.get(page)} web={desk.web?.[page]?.title} where={whereOf(desk, page)} use={page === inUse(desk)} onOpen={() => apply((was) => toMiddle(was, page))} onOff={() => apply((was) => takenOff(was, page))} />
            ))}
            {!desk.row.length && <li className="dk-none">{t("desk.none")}</li>}
          </ul>
          {/* The small pieces: put away, kept wide beside two things, or brought back (pieces.ts `turned`). */}
          {mode === null && <button type="button" className="nt-ib dk-turn" onClick={turn} aria-label={turnTitle} title={turnTitle}><Icon name="panel" /></button>}
        </div>
        {status}
        <div className="dk-body" data-cover={mode ?? undefined} data-pieces={as}>
          <section className="dk-mid" aria-label={t("desk.middle")} data-n={desk.mid.length}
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
                      onUse={() => apply((was) => using(was, one.key))} onBrowsed={(url, title) => apply((was) => browsed(was, thingUrl, url, title))} onReads={setReads}
                      tools={<SheetTools two={two} sheet={one.key} apply={apply} />} />
                  );
                }
                return (
                  <DeskSheet key={one.key} sheet={one} at={at} two={two} active={at === desk.use} thing={thing} notes={notes} covers={covers} hidden={hidden} shared={shared} flash={flash}
                    item={one.page === named ? (where.page ? `${thing.folder}/${where.page}` : where.note ?? one.page) : one.page}
                    go={go} apply={apply} beside={openBeside} holds={holds.current} forNotes={forNotes} />
                );
              })
              : <Spread row={desk.row} titles={titles} web={desk.web} onOpen={(page) => apply((was) => toMiddle(was, page))} />}
            {over !== null && <div className="dk-drop" data-side={over} aria-hidden="true" />}
          </section>
          <BenchColumnContext value={column}>
            {drawPieces({ as, mode, setMode, narrow, onPage: openBeside })}
          </BenchColumnContext>
          {as === "away" && mode === null && <button type="button" className="dk-pull" onClick={turn} title={turnTitle}>{t("desk.pieces")}</button>}
        </div>
      </div>
    </WidgetWorldContext>
  );

  return (
    <Notes snapshot={notes} item={null} go={sideGo} side={side} covers={covers}
      scope={{ root: thing.folder, name: thing.name, head, home }} part={part} {...forNotes} />
  );
}

/** With nothing in the middle, what is out on the desk is laid out there (§16.5 「工作台」): each thing a small picture
 * of itself, its name, its first words and when it was last changed. A press brings it to the middle; it can be
 * dragged onto either half, as its slip can. With nothing out, the desk says how a page comes to it. */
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
                <button type="button" className="dk-mini" data-web onClick={() => onOpen(page)} draggable title={at?.url ?? page} onDragStart={(event) => dragWeb(event, page)}>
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
              <button type="button" className="dk-mini" onClick={() => onOpen(page)} draggable title={title}
                onDragStart={(event) => { event.dataTransfer.setData(DRAG_PAGE, page); event.dataTransfer.effectAllowed = "copyMove"; }}>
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

/** One of the things out on the desk, in the row over the middle: its icon and its name. Pressed, it comes to the
 * middle; dragged, it can be put on either half; the small cross at its corner takes it off the desk (the page itself
 * stays where it is). */
/** A web page dragged: onto a half of the middle, or as its address into a page. */
function dragWeb(event: DragEvent<HTMLElement>, url: string) {
  event.dataTransfer.setData(DRAG_WEB, url);
  event.dataTransfer.setData("text/uri-list", url);
  event.dataTransfer.setData("text/plain", url);
  event.dataTransfer.effectAllowed = "copyMove";
}

function Slip({ page, known, web, where, use, onOpen, onOff }: {
  page: string; known: NotePage | undefined;
  /** A web page's title as last seen. */
  web: string | undefined;
  where: ReturnType<typeof whereOf>;
  /** Its page is the one in use: on a desk too narrow for two, the one that shows. */
  use: boolean;
  onOpen(): void; onOff(): void;
}) {
  const site = isWeb(page);
  const title = site ? web || hostOf(page) : known?.title ?? page.slice(page.lastIndexOf("/") + 1);
  const there = !!where && where !== "out";
  return (
    <li className="dk-slip" data-where={where ?? undefined} data-use={use || undefined} draggable
      onDragStart={(event) => { if (site) dragWeb(event, page); else { event.dataTransfer.setData(DRAG_PAGE, page); event.dataTransfer.effectAllowed = "copyMove"; } }}>
      <button type="button" className="dk-slip-main" onClick={onOpen} aria-pressed={there} title={site ? page : title}>
        {site ? <Icon name="globe" /> : <PageGlyph name={known?.icon} size={14} />}<span className="dk-slip-name">{title}</span>
        {(where === "left" || where === "right") && <span className="nt-where" data-where={where} role="img" aria-label={t(WHERE[where])} />}
      </button>
      <button type="button" className="dk-slip-off" onClick={onOff} aria-label={t("desk.off", { title })} title={t("desk.off", { title })}><Icon name="close" /></button>
    </li>
  );
}

/** The desk's buttons on a sheet in the middle: to the other side (with two out), and 「先放一边」. */
function SheetTools({ two, sheet, apply }: { two: boolean; sheet: number; apply(change: Change): void }) {
  return (
    <span className="dk-tools">
      {two && <button type="button" className="nt-ib" onClick={() => apply(swapped)} aria-label={t("desk.swap")} title={t("desk.swap")}><Icon name="swap" /></button>}
      <button type="button" className="nt-ib" onClick={() => apply((was) => setAside(was, sheet))} aria-label={t("desk.aside")} title={t("desk.aside")}><Icon name="aside" /></button>
    </span>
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
  const tools = useMemo(() => <SheetTools two={two} sheet={key} apply={apply} />, [two, apply, key]);
  const part = useMemo<NotesPart>(() => ({ role: "sheet", shared, active, beside, flash, hold, tools }), [shared, active, beside, flash, hold, tools]);
  const inside = sheet.page.startsWith(`${thing.folder}/`);
  const scope = useMemo(() => (inside ? { root: thing.folder, name: thing.name, head: null, home: null } : undefined), [inside, thing.folder, thing.name]);
  return (
    <div className="dk-sheet" data-use={active || undefined} data-side={two ? (at ? "right" : "left") : undefined} style={{ order: at } as CSSProperties}
      onPointerDownCapture={use} onFocusCapture={use}>
      <Notes snapshot={notes} item={item} go={sheetGo} side={null} covers={covers} hidden={inside ? undefined : hidden} scope={scope} part={part} {...forNotes} />
    </div>
  );
}
