/** The middle of an open goal (docs/design/desk.md §17.4): one item, or two side by side across a hairline, the one in
 * use with the ask bar at its foot; each in its own editor or pane with its own head (a page's title, a web page's address,
 * a conversation's name). It has no row of its own over them: a lone one's head has 「放在旁边」; with two out each head has
 * its ×, and no other button; in a middle too narrow for both, the one that shows has the names of the two, to turn to the
 * other; and with the side folded away, the one at the left has the way to it first.
 *
 * What is out is middle.ts's to say; this draws it and hands every change back (`apply`). A web page is a
 * browser pane of the Mac app (WebSheet.tsx). The seam is dragged to share the width (split.ts), and stored for each two.
 *
 * While something is dragged over it (a row of the side, an address, files), it says where it can be let go: beside a lone
 * one, at its left or its right; with two out, in the place of either, and which that is. Over the main thread of a goal
 * that is only starting, which asks for what the user has already, it is taken into the goal and nothing opens. */
import { useCallback, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import type { NotesSnapshot } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { dragHandle } from "../../shell/layout.ts";
import type { GoalPlace } from "../../modules.ts";
import { Notes, type NotesPart, type NotesShared } from "../note/Notes.tsx";
import { dropped } from "./drag.ts";
import { ItemMark } from "./names.tsx";
import {
  browsed, closed, halfOf, inUse, isWeb, storePlace, THREAD_ITEM, placed, placeOn, replaced, sameView, setAside, chatOf, using, usingSheet, webAt, type Half, type MiddleState, type Sheet,
} from "./middle.ts";
import type { NotePlace } from "../note/place.ts";
import { ItemPick } from "./ItemPick.tsx";
import { ChatSheet, type SheetChat, type ChatToNotes } from "./ChatSheet.tsx";
import { isTheirs, type OpenGoal } from "./openGoal.ts";
import type { Middle } from "./useMiddle.ts";
import { paneOf } from "./webPanes.ts";
import { WebSheet } from "./WebSheet.tsx";
import { boxIn, useZones, Zones, type Zone } from "./zones.tsx";
import { sheetFrame, type SheetPlace } from "./sheetFrame.ts";
import { storeShare, readShare, settle as settleShare, shareFor, STEP } from "./split.ts";
import "./middle.css";

/** Under this width the middle shows one of two at a time, the one in use (middle.css `@container desk`, which writes it
 * as 819.98px: a container query cannot read this). */
export const ONE_UNDER = 820;
/** The room left between a place to let something go and the ask bar at the foot of the sheet it is over. */
const ASK_GAP = 6;

export type Words = string | { heading: string };
/** What the notes' page takes besides the notes themselves (Goals.tsx `NotesProps`), handed on to every page. */
export type ForNotes = Omit<Parameters<typeof Notes>[0], "snapshot" | "item" | "go" | "side" | "scope" | "part" | "covers" | "hidden">;
/** What a conversation's sheet is drawn with, by the conversation. */
export interface ChatDrawn {
  /** What it is, as Zirma has it; null for a main thread not begun yet. */
  id: string | null;
  chats: Parameters<typeof ChatSheet>[0]["chats"];
  /** The main thread's own buttons. */
  tools?: ReactNode;
  toNotes: ChatToNotes | null;
}

/** A page's id without the to-do an address may point at. */
export const bare = (address: string) => { const hash = address.indexOf("#"); return hash === -1 ? address : address.slice(0, hash); };

const ALL_KINDS = ["chat", "page", "web"] as const;
/** What letting go over the middle does, once what was let go is known: it is only the goal's, it stands at a side of a
 * lone one, or it takes the place of one of two. */
type Way = { keep: true } | { side: Half } | { half: Half };

export function MiddleSheets({ opened, middle, shareKey, where, notes, covers, hiddenPages, shared, flash, width, lead, near, chat, line, chatOn, foot, go, follow, onReplaced, forNotes }: {
  opened: OpenGoal;
  middle: Middle;
  /** Where the width of these two is stored (middle.ts `middleScope`). */
  shareKey: string;
  where: GoalPlace;
  notes: NotesSnapshot | undefined; covers: ReadonlySet<string>; hiddenPages: ReadonlySet<string>; shared: NotesShared;
  /** The words a link pointed at, for the page it opens: brought into view once. */
  flash: { page: string; words: Words } | null;
  /** The middle's own width. */
  width: number;
  /** First in the head of the one at the left: the way to the side, while it is folded away. */
  lead: ReactNode;
  /** What 「放在旁边」 offers first: the goal's own items. */
  near: readonly string[];
  chat: SheetChat;
  line: ForNotes["line"];
  chatOn(sheet: Sheet): ChatDrawn;
  /** Where the ask bar goes: the foot of the one in use. */
  foot(place: HTMLDivElement | null): void;
  go(page: string, address?: string): void;
  /** A link pressed in a page: what it points at fills the middle. */
  follow(page: string, words?: Words): void;
  /** One of two gave its place to something dragged in: what the middle was, and is. */
  onReplaced(before: MiddleState, after: MiddleState): void;
  forNotes: ForNotes;
}) {
  const { goal, pool, making } = opened, { state, apply, named, now } = middle, { info } = pool;
  const titleOf = useCallback((item: string) => info.name(item, state.web), [info, state.web]);
  const { left, right } = state, two = !!left && !!right;
  const narrow = width < ONE_UNDER, used = inUse(state);
  const kind = (one: Sheet | null) => (one && isWeb(one.page) ? "web" : "page");
  const given = shareFor(kind(left), kind(right));
  const [stored, setStored] = useState<{ key: string; share: number | null }>(() => ({ key: shareKey, share: readShare(shareKey) }));
  if (stored.key !== shareKey) setStored({ key: shareKey, share: readShare(shareKey) });
  const [dragged, setDragged] = useState<number | null>(null);
  const split = dragged ?? stored.share ?? given;
  // Each sheet stays where it is in the document whichever side it stands on (sheetFrame.ts).
  const inOrder = useMemo(() => [left, right].filter((one): one is Sheet => !!one).sort((a, b) => a.key - b.key), [left, right]);

  /** The two names, to turn to the other while only one shows. */
  const names = two && narrow && (
    <div className="dk-switch" role="group" aria-label={t("desk.switch")}>
      {(["left", "right"] as const).map((half) => {
        const { page } = state[half]!;
        return (
          <button key={half} type="button" className="dk-switch-one" aria-pressed={state.use === half} title={isWeb(page) ? webAt(state, page) : titleOf(page)} onClick={() => apply((was) => using(was, half))}>
            <ItemMark item={page} info={info} /><span>{titleOf(page)}</span>
          </button>
        );
      })}
    </div>
  );
  // 「放在旁边」, only while one item is out.
  const lone = two ? null : left;
  const [picking, setPicking] = useState<HTMLElement | null>(null);
  if (picking && !lone) setPicking(null);
  const putWord = lone && (
    <button type="button" className="nt-ib dk-beside" onClick={(event) => setPicking(picking ? null : event.currentTarget)} aria-haspopup="dialog" aria-expanded={!!picking} aria-label={t("desk.beside")} title={t("desk.beside")}><Icon name="aside" /></button>
  );

  // Something is dragged over the middle: where it can go is drawn over it.
  const mid = useRef<HTMLElement>(null);
  const zones = useZones<Way>((held) => {
    // An address or files held over the page cannot be read before they are let go.
    const what = typeof held === "string" ? null : held.item;
    if (what && halfOf(state, what)) return [];
    const out: Zone<Way>[] = [];
    for (const element of mid.current!.querySelectorAll<HTMLElement>(":scope > .dk-sheet")) {
      const rect = element.getBoundingClientRect();
      const sheet = inOrder.find((one) => one.key === Number(element.dataset.key));
      // The other of two, in a middle too narrow for both, has no width.
      if (!rect.width || !sheet) continue;
      // The ask bar at its foot still takes a page into a question.
      const ask = element.querySelector<HTMLElement>(".dk-ask");
      const area = boxIn(mid, rect, ask?.offsetHeight ? ask.getBoundingClientRect().top - ASK_GAP : rect.bottom);
      if (lone?.page === THREAD_ITEM && !goal.sentence && chatOn(lone).id === null) {
        if (!what || !isTheirs(opened, what)) out.push({ key: "keep", way: { keep: true }, label: t("desk.drop.keep", { name: goal.name }), icon: "plus", ...area });
        continue;
      }
      if (lone) {
        for (const side of ["left", "right"] as const) out.push({ key: side, way: { side }, label: t(side === "left" ? "desk.drop.left" : "desk.drop.right"), icon: "plus", ...area, left: area.left + (side === "right" ? area.width / 2 : 0), width: area.width / 2 });
        continue;
      }
      const half = sheet === left ? "left" : "right";
      out.push({ key: half, way: { half }, label: t("desk.drop.swap", { name: titleOf(sheet.page) }), icon: "swap", ...area });
    }
    return out;
  });
  const letGo = (event: DragEvent<HTMLElement>, way: Way) => {
    setPicking(null);
    void dropped(event, making).then(([first, ...rest]) => {
      if (!first) return;
      // Whatever comes in is the goal's from then on; the rest of several is too, without being opened.
      opened.keep([first, ...rest].filter((one) => !isTheirs(opened, one)));
      if ("keep" in way) return;
      // An address or a file is saved first, and meanwhile the user may have gone on: it stands beside what the drop was
      // beside, or in the place of what it was let go on, and only while that is still out.
      const was = now();
      if (!sameView(was, state)) return;
      const next = "side" in way ? placed(was, first, way.side) : replaced(was, way.half, first);
      if (next === was) return;
      apply(() => next);
      if ("half" in way) onReplaced(was, next);
    });
  };

  return (
    <section ref={mid} className="dk-mid" aria-label={t("desk.middle")} data-dropping={zones.length ? "" : undefined} data-n={inOrder.length} data-sizing={dragged !== null || undefined}
      style={two ? { "--share": split } as CSSProperties : undefined}>
      {inOrder.map((one) => {
        const at = one === left ? 0 : 1, active = used === one.page;
        // Two in a middle too narrow for both: only the one in use shows (middle.css), with the names of both.
        const leads = two && narrow ? active : at === 0;
        const start = leads && (lead || names) ? <>{lead}{names}</> : null;
        const end = two ? (
          <div className="dk-tools"><button type="button" className="nt-ib dk-close" onClick={() => apply((was) => closed(was, one.key))} aria-label={t("desk.close", { title: titleOf(one.page) })} title={t("desk.close", { title: titleOf(one.page) })}><Icon name="close" /></button></div>
        ) : <div className="dk-tools">{putWord}</div>;
        const place: SheetPlace = { key: one.key, at, two, active, onUse: () => apply((was) => usingSheet(was, one.key)) };
        if (isWeb(one.page)) {
          const webPage = one.page;
          return (
            <WebSheet key={`${one.key} ${webPage}`} pane={paneOf(goal.id, webPage)} url={webAt(state, webPage)} title={titleOf(webPage)} sheet={place} foot={active ? foot : undefined} start={start} end={end}
              onKeep={isTheirs(opened, webPage) ? undefined : () => opened.keep([webPage])}
              onBrowsed={(url, title) => apply((was) => browsed(was, webPage, url, title), false)} />
          );
        }
        if (chatOf(one.page) !== null) {
          const drawn = chatOn(one), about = one.page !== THREAD_ITEM && state.chat?.id === drawn.id ? state.chat?.about || null : null;
          return (
            <ChatSheet key={one.key} id={drawn.id} title={titleOf(one.page)} foot={active ? foot : undefined} chat={chat} line={line} toNotes={drawn.toNotes}
              place={about ? { icon: isWeb(about) ? "globe" : "page", text: titleOf(about) } : null} chats={drawn.chats}
              sheet={place} start={start} end={<>{drawn.tools}{end}</>} />
          );
        }
        return (
          <OneSheet key={one.key} opened={opened} middle={middle} sheet={one} place={place} foot={active ? foot : undefined} top={start || end ? { start, end } : undefined} notes={notes} covers={covers} hiddenPages={hiddenPages} shared={shared} flash={flash}
            address={one.page === named ? (where.page ? `${goal.folder}/${where.page}` : where.note ?? one.page) : one.page} go={go} follow={follow} forNotes={forNotes} />
        );
      })}
      <Zones zones={zones} onLet={letGo} />
      {two && <Seam share={split} given={given} onMove={setDragged} onSet={(share) => { setDragged(null); setStored({ key: shareKey, share }); storeShare(shareKey, share); }} />}
      {picking && (
        <ItemPick by={picking} label={t("desk.beside")} kinds={ALL_KINDS} near={near} nearName={t("desk.pick.near")} has={(item) => halfOf(state, item) !== null} pool={pool} making={making} blank
          onPick={([first, ...rest]) => { setPicking(null); opened.keep([first, ...rest].filter((one) => !isTheirs(opened, one))); if (first) opened.beside(first); }} onMade={opened.beside} onClose={() => setPicking(null)} />
      )}
    </section>
  );
}

/** The seam between two sheets: dragged, it shares the middle between them, drawn to a third, the half and two thirds;
 * the arrows move it a step; a double press sets it back to what their kinds give. While it is dragged a
 * picture stands in for a web page (browserPlace.ts), which comes back at its new width. */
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

/** A page of the notes in the middle, in the notes' own editor, with everything a page has. A press or a key inside it
 * makes it the one in use. A page of the folder is shown as the folder's (its path starts there, a new page under it
 * is made there); a page from outside it, as the notes show it. */
function OneSheet({ opened: { goal }, middle: { apply, moved, holds, now }, sheet, place, foot, top, address, notes, covers, hiddenPages, shared, flash, go, follow, forNotes }: {
  opened: OpenGoal;
  middle: Middle;
  sheet: Sheet;
  place: SheetPlace;
  /** In use: where the ask bar goes, at its foot. */
  foot?: (place: HTMLDivElement | null) => void;
  /** The middle's own buttons, in the page's row. */
  top?: { start?: ReactNode; end?: ReactNode };
  /** The page it shows, as the address names it when this is the one in use (it may point at a to-do on the page). */
  address: string;
  notes: NotesSnapshot | undefined; covers: ReadonlySet<string>; hiddenPages: ReadonlySet<string>; shared: NotesShared;
  flash: { page: string; words: Words } | null;
  go(page: string, address?: string): void;
  follow(page: string, words?: Words): void;
  forNotes: ForNotes;
}) {
  const key = sheet.key;
  /** What the page in this sheet asks for: another page of the notes fills the middle, but the page it became (renamed,
   * moved: `moved` said so) is here already; leaving its page (it was deleted, or its making taken back) puts the sheet
   * aside. */
  const sheetGo = useCallback((page: string, to?: string) => {
    if (page !== "note.list") go(page, to);
    else if (to) { if (halfOf(now(), bare(to)) === null) follow(bare(to)); }
    else apply((was) => setAside(was, key));
  }, [go, follow, apply, now, key]);
  const hold = useCallback((flush: () => Promise<boolean>) => { holds.set(key, flush); return () => { if (holds.get(key) === flush) holds.delete(key); }; }, [holds, key]);
  const active = place.active;
  // Each page opens where it was read and written in this goal (desk.md §3.2 step 2).
  const placeStore = useMemo(() => ({ read: (page: string) => placeOn(goal.id, page), keep: (page: string, at: NotePlace) => storePlace(goal.id, page, at) }), [goal.id]);
  const part = useMemo<NotesPart>(() => ({ role: "sheet", shared, active, beside: follow, flash, hold, moved, place: placeStore }), [shared, active, follow, flash, hold, moved, placeStore]);
  const inside = sheet.page.startsWith(`${goal.folder}/`);
  const scope = useMemo(() => (inside ? { root: goal.folder, name: goal.name, head: null, home: null } : undefined), [inside, goal.folder, goal.name]);
  return (
    <div className="dk-sheet" {...sheetFrame(place)}>
      <Notes snapshot={notes} item={address} go={sheetGo} side={null} top={top} covers={covers} hidden={inside ? undefined : hiddenPages} scope={scope} part={part} {...forNotes} />
      <div className="dk-ask" ref={foot} />
    </div>
  );
}
