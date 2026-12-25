/** The middle of an open theme (docs/design/desk.md §17.4): one thing, or two side by side across a hairline, the one in
 * use with the ask bar at its foot; each in its own editor or pane with its own head (a page's title, a web page's address,
 * a conversation's name). It has no row of its own over them: a lone one's head has 「放在旁边」; with two out each head has
 * its ×, and no other button; in a middle too narrow for both, the one that shows has the names of the two, to turn to the
 * other; and with the side folded away, the one at the left has the way to it first.
 *
 * What is out is onDesk.ts's to say; this draws it and hands every change back (`apply`). A web page is the Mac app's
 * browser pane (WebSheet.tsx). The seam is dragged to share the width (split.ts), and kept for each two.
 *
 * While something is dragged over it (a row of the side, an address, files), it says where it can be let go: beside a lone
 * one, at its left or its right; with two out, in the place of either, and which that is. Over the main thread of a theme
 * that is only starting, which asks for what the user has already, it is taken into the theme and nothing opens. */
import { useCallback, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import type { NotesSnapshot } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { dragHandle } from "../../shell/layout.ts";
import type { ThingPlace } from "../../modules.ts";
import { Notes, type NotesPart, type NotesShared } from "../note/Notes.tsx";
import { dropped } from "./drag.ts";
import { ThingMark } from "./names.tsx";
import {
  browsed, canReplace, closed, halfOf, hasRoom, inUse, isWeb, keepPlace, MAIN_TALK, placed, placeOn, replaced, sameView, setAside, talkOf, using, usingSheet, webAt, type Half, type OnDesk, type Sheet,
} from "./onDesk.ts";
import type { NotePlace } from "../note/place.ts";
import { ThingPick } from "./ThingPick.tsx";
import { TalkSheet, type DeskTalk, type KeepTalk } from "./TalkSheet.tsx";
import { isTheirs, type Theme } from "./theme.ts";
import type { Middle } from "./useMiddle.ts";
import { WebSheet } from "./WebSheet.tsx";
import { boxIn, useZones, Zones, type Zone } from "./zones.tsx";
import { sheetFrame, type SheetPlace } from "./sheetFrame.ts";
import { keepShare, readShare, settle as settleShare, shareFor, STEP } from "./split.ts";
import "./desk.css";

/** Under this width the middle shows one of two at a time, the one in use (desk.css `@container desk`, which writes it
 * as 819.98px: a container query cannot read this). */
export const ONE_UNDER = 820;
/** The room left between a place to let something go and the ask bar at the foot of the sheet it is over. */
const ASK_GAP = 6;

export type Words = string | { heading: string };
/** What the notes' page takes besides the notes themselves (Goals.tsx `NotesProps`), handed on to every page. */
export type ForNotes = Omit<Parameters<typeof Notes>[0], "snapshot" | "item" | "go" | "side" | "scope" | "part" | "covers" | "hidden">;
/** What a conversation's sheet is drawn with, by the conversation. */
export interface TalkDrawn {
  /** What it is, as Zirma has it; null for a main thread not begun yet. */
  id: string | null;
  talks: Parameters<typeof TalkSheet>[0]["talks"];
  /** The main thread's own buttons. */
  tools?: ReactNode;
  keep: KeepTalk | null;
}

/** A page's id without the to-do an address may point at. */
export const bare = (item: string) => { const hash = item.indexOf("#"); return hash === -1 ? item : item.slice(0, hash); };

/** What stands for an address held over the middle, whose words cannot be read before it is let go: some web page. */
const SOME_ADDRESS = "https://address.invalid/";
const ALL_KINDS = ["talk", "page", "web"] as const;
/** What letting go over the middle does, once what was let go is known: it is only the theme's, it stands at a side of a
 * lone one, or it takes the place of one of two. */
type Way = { keep: true } | { side: Half } | { half: Half };

export function Desk({ theme, middle, shareKey, where, notes, covers, hiddenPages, shared, flash, width, lead, near, talk, line, talkOn, foot, go, follow, onReplaced, forNotes }: {
  theme: Theme;
  middle: Middle;
  /** Where the width of these two is kept (onDesk.ts `deskScope`). */
  shareKey: string;
  where: ThingPlace;
  notes: NotesSnapshot | undefined; covers: ReadonlySet<string>; hiddenPages: ReadonlySet<string>; shared: NotesShared;
  /** The words a link pointed at, for the page it opens: brought into view once. */
  flash: { page: string; words: Words } | null;
  /** The middle's own width. */
  width: number;
  /** First in the head of the one at the left: the way to the side, while it is folded away. */
  lead: ReactNode;
  /** What 「放在旁边」 offers first: the theme's own things. */
  near: readonly string[];
  talk: DeskTalk;
  line: ForNotes["line"];
  talkOn(sheet: Sheet): TalkDrawn;
  /** Where the ask bar goes: the foot of the one in use. */
  foot(place: HTMLDivElement | null): void;
  go(page: string, item?: string): void;
  /** A link pressed in a page: what it points at fills the middle. */
  follow(page: string, words?: Words): void;
  /** One of two gave its place to something dragged in: what the middle was, and is. */
  onReplaced(before: OnDesk, after: OnDesk): void;
  forNotes: ForNotes;
}) {
  const { goal, pool, making } = theme, { desk, apply, named, now } = middle, { things } = pool;
  const titleOf = useCallback((thing: string) => things.name(thing, desk.web), [things, desk.web]);
  const { left, right } = desk, two = !!left && !!right;
  const narrow = width < ONE_UNDER, used = inUse(desk);
  const kind = (one: Sheet | null) => (one && isWeb(one.page) ? "web" : "page");
  const given = shareFor(kind(left), kind(right));
  const [kept, setKept] = useState<{ key: string; share: number | null }>(() => ({ key: shareKey, share: readShare(shareKey) }));
  if (kept.key !== shareKey) setKept({ key: shareKey, share: readShare(shareKey) });
  const [dragged, setDragged] = useState<number | null>(null);
  const split = dragged ?? kept.share ?? given;
  // Each sheet stays where it is in the document whichever side it stands on (sheetFrame.ts).
  const inOrder = useMemo(() => [left, right].filter((one): one is Sheet => !!one).sort((a, b) => a.key - b.key), [left, right]);

  /** The two names, to turn to the other while only one shows. */
  const names = two && narrow && (
    <div className="dk-switch" role="group" aria-label={t("desk.switch")}>
      {(["left", "right"] as const).map((half) => {
        const { page } = desk[half]!;
        return (
          <button key={half} type="button" className="dk-switch-one" aria-pressed={desk.use === half} title={isWeb(page) ? webAt(desk, page) : titleOf(page)} onClick={() => apply((was) => using(was, half))}>
            <ThingMark thing={page} things={things} /><span>{titleOf(page)}</span>
          </button>
        );
      })}
    </div>
  );
  // 「放在旁边」, only while one thing is out.
  const lone = two ? null : left;
  const [picking, setPicking] = useState<HTMLElement | null>(null);
  if (picking && !lone) setPicking(null);
  const putWord = lone && (
    <button type="button" className="nt-ib dk-beside" onClick={(event) => setPicking(picking ? null : event.currentTarget)} aria-haspopup="dialog" aria-expanded={!!picking} aria-label={t("desk.beside")} title={t("desk.beside")}><Icon name="aside" /></button>
  );

  // Something is dragged over the middle: where it can go is drawn over it.
  const mid = useRef<HTMLElement>(null);
  const zones = useZones<Way>((held) => {
    // Files become pages of the notes: they can go anywhere a page can.
    const what = held === "files" ? "" : held === "address" ? SOME_ADDRESS : held.thing;
    if (what && halfOf(desk, what)) return [];
    const out: Zone<Way>[] = [];
    for (const element of mid.current!.querySelectorAll<HTMLElement>(":scope > .dk-sheet")) {
      const rect = element.getBoundingClientRect();
      const sheet = inOrder.find((one) => one.key === Number(element.dataset.key));
      // The other of two, in a middle too narrow for both, has no width.
      if (!rect.width || !sheet) continue;
      // The ask bar at its foot still takes a page into a question.
      const ask = element.querySelector<HTMLElement>(".dk-ask");
      const area = boxIn(mid, rect, ask?.offsetHeight ? ask.getBoundingClientRect().top - ASK_GAP : rect.bottom);
      if (lone?.page === MAIN_TALK && !goal.sentence && talkOn(lone).id === null) {
        if (!what || !isTheirs(theme, what)) out.push({ key: "keep", way: { keep: true }, label: t("desk.drop.keep", { name: goal.name }), icon: "plus", ...area });
        continue;
      }
      if (lone && hasRoom(desk, what)) {
        for (const side of ["left", "right"] as const) out.push({ key: side, way: { side }, label: t(side === "left" ? "desk.drop.left" : "desk.drop.right"), icon: "plus", ...area, left: area.left + (side === "right" ? area.width / 2 : 0), width: area.width / 2 });
        continue;
      }
      const half = sheet === left ? "left" : "right";
      // Two web pages cannot be out together: over a lone one, another takes its place.
      if (lone || canReplace(desk, half, what)) out.push({ key: half, way: lone ? { side: "right" } : { half }, label: t("desk.drop.swap", { name: titleOf(sheet.page) }), icon: "swap", ...area });
    }
    return out;
  });
  const letGo = (event: DragEvent<HTMLElement>, way: Way) => {
    setPicking(null);
    void dropped(event, making).then(([first, ...rest]) => {
      if (!first) return;
      // Whatever comes in is the theme's from then on; the rest of several is too, without being opened.
      theme.keep([first, ...rest].filter((one) => !isTheirs(theme, one)));
      if ("keep" in way) return;
      // An address or a file is saved first, and meanwhile the user may have gone on: it stands beside what the drop was
      // beside, or in the place of what it was let go on, and only while that is still out.
      const was = now();
      if (!sameView(was, desk)) return;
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
        // Two in a middle too narrow for both: only the one in use shows (desk.css), with the names of both.
        const leads = two && narrow ? active : at === 0;
        const start = leads && (lead || names) ? <>{lead}{names}</> : null;
        const end = two ? (
          <div className="dk-tools"><button type="button" className="nt-ib dk-close" onClick={() => apply((was) => closed(was, one.key))} aria-label={t("desk.close", { title: titleOf(one.page) })} title={t("desk.close", { title: titleOf(one.page) })}><Icon name="close" /></button></div>
        ) : <div className="dk-tools">{putWord}</div>;
        const place: SheetPlace = { key: one.key, at, two, active, onUse: () => apply((was) => usingSheet(was, one.key)) };
        if (isWeb(one.page)) {
          const thingUrl = one.page;
          return (
            <WebSheet key={one.key} url={webAt(desk, thingUrl)} title={titleOf(thingUrl)} sheet={place} foot={active ? foot : undefined} start={start} end={end}
              onKeep={isTheirs(theme, thingUrl) ? undefined : () => theme.keep([thingUrl])}
              onBrowsed={(url, title) => apply((was) => browsed(was, thingUrl, url, title), false)} />
          );
        }
        if (talkOf(one.page) !== null) {
          const drawn = talkOn(one), about = one.page !== MAIN_TALK && desk.talk?.id === drawn.id ? desk.talk?.about || null : null;
          return (
            <TalkSheet key={one.key} id={drawn.id} title={titleOf(one.page)} foot={active ? foot : undefined} talk={talk} line={line} keep={drawn.keep}
              place={about ? { icon: isWeb(about) ? "globe" : "page", text: titleOf(about) } : null} talks={drawn.talks}
              sheet={place} start={start} end={<>{drawn.tools}{end}</>} />
          );
        }
        return (
          <DeskSheet key={one.key} theme={theme} middle={middle} sheet={one} place={place} foot={active ? foot : undefined} top={start || end ? { start, end } : undefined} notes={notes} covers={covers} hiddenPages={hiddenPages} shared={shared} flash={flash}
            item={one.page === named ? (where.page ? `${goal.folder}/${where.page}` : where.note ?? one.page) : one.page} go={go} follow={follow} forNotes={forNotes} />
        );
      })}
      <Zones zones={zones} onLet={letGo} />
      {two && <Seam share={split} given={given} onMove={setDragged} onSet={(share) => { setDragged(null); setKept({ key: shareKey, share }); keepShare(shareKey, share); }} />}
      {picking && (
        <ThingPick by={picking} label={t("desk.beside")} kinds={ALL_KINDS} near={near} nearName={t("desk.pick.near")} has={(thing) => halfOf(desk, thing) !== null} pool={pool} making={making} blank
          onPick={([first, ...rest]) => { setPicking(null); theme.keep([first, ...rest].filter((one) => !isTheirs(theme, one))); if (first) theme.beside(first); }} onMade={theme.beside} onClose={() => setPicking(null)} />
      )}
    </section>
  );
}

/** The seam between two sheets: dragged, it shares the middle between them, drawn to a third, the half and two thirds;
 * the arrows move it a step; a double press sets it back to what their kinds give. While it is dragged the Mac app's
 * browser pane steps aside (browserPlace.ts), and comes back at its new width. */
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
function DeskSheet({ theme: { goal }, middle: { apply, moved, holds, now }, sheet, place, foot, top, item, notes, covers, hiddenPages, shared, flash, go, follow, forNotes }: {
  theme: Theme;
  middle: Middle;
  sheet: Sheet;
  place: SheetPlace;
  /** In use: where the ask bar goes, at its foot. */
  foot?: (place: HTMLDivElement | null) => void;
  /** The middle's own buttons, in the page's row. */
  top?: { start?: ReactNode; end?: ReactNode };
  /** The page it shows, as the address names it when this is the one in use (it may point at a to-do on the page). */
  item: string;
  notes: NotesSnapshot | undefined; covers: ReadonlySet<string>; hiddenPages: ReadonlySet<string>; shared: NotesShared;
  flash: { page: string; words: Words } | null;
  go(page: string, item?: string): void;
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
  // Each page opens where it was read and written in this theme (desk.md §3.2 step 2).
  const keeper = useMemo(() => ({ read: (page: string) => placeOn(goal.id, page), keep: (page: string, at: NotePlace) => keepPlace(goal.id, page, at) }), [goal.id]);
  const part = useMemo<NotesPart>(() => ({ role: "sheet", shared, active, beside: follow, flash, hold, moved, place: keeper }), [shared, active, follow, flash, hold, moved, keeper]);
  const inside = sheet.page.startsWith(`${goal.folder}/`);
  const scope = useMemo(() => (inside ? { root: goal.folder, name: goal.name, head: null, home: null } : undefined), [inside, goal.folder, goal.name]);
  return (
    <div className="dk-sheet" {...sheetFrame(place)}>
      <Notes snapshot={notes} item={item} go={sheetGo} side={null} top={top} covers={covers} hidden={inside ? undefined : hiddenPages} scope={scope} part={part} {...forNotes} />
      <div className="dk-ask" ref={foot} />
    </div>
  );
}
