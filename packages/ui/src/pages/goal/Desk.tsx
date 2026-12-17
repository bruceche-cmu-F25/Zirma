/** A long-term thing's Desk (docs/design/desk.md v0.3 §6, §14): where the work is done. One page, or two side by side
 * across a hairline, the one in use a shade lighter with the ask bar at its foot; each in its own editor or pane with
 * its own head (a page's title, a web page's address, a conversation's name). Above them, only while there is
 * something to do with the two, a quiet strip: at its right 「对调」, 「专注」 and 「收起」; at its left, while only one
 * of the two shows (「专注」, or a desk too narrow for both), the names of both, to turn to the other. With the
 * folder's side folded away, the strip starts with the folder's name, the way to its pages.
 *
 * What is out is onDesk.ts's to say; this draws it and hands every change back (`apply`). A question asked under a
 * page borrows the place beside it (TalkSheet.tsx), and 「收起」 gives back what stood there. A web page is the Mac
 * app's browser pane (WebSheet.tsx). The seam is dragged to share the width (split.ts), and kept per thing. */
import { useCallback, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage, NotesSnapshot } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { dragHandle } from "../../shell/layout.ts";
import type { ThingPlace } from "../../modules.ts";
import { Notes, type NotesPart, type NotesShared } from "../note/Notes.tsx";
import { ThingGlyph } from "./names.tsx";
import {
  browsed, focused, inUse, isWeb, putAway, setAside, swapped, talkOf, talkThing, toBeside, turnTo, using, usingSheet, webAt, type Half, type OnDesk, type Sheet,
} from "./onDesk.ts";
import { TalkSheet, type DeskTalk, type KeepTalk } from "./TalkSheet.tsx";
import { WebSheet } from "./WebSheet.tsx";
import { keepShare, readShare, settle as settleShare, shareFor, STEP } from "./split.ts";
import "./desk.css";

/** Under this width the desk shows one of two at a time, the one in use (desk.css `@container desk`). */
export const ONE_UNDER = 820;

export type Change = (desk: OnDesk) => OnDesk;
export type Words = string | { heading: string };
/** What the notes' page takes besides the notes themselves (Goals.tsx `NotesProps`), handed on to every page. */
export type ForNotes = Omit<Parameters<typeof Notes>[0], "snapshot" | "item" | "go" | "side" | "scope" | "part" | "covers" | "hidden">;
/** The thing's conversations to change to from a talk's head. */
type Others = Parameters<typeof TalkSheet>[0]["talks"];

/** A page's id without the to-do an address may point at. */
export const bare = (item: string) => { const hash = item.indexOf("#"); return hash === -1 ? item : item.slice(0, hash); };

export function Desk({ thing, desk, named, where, notes, covers, hiddenPages, shared, flash, width, sized, lead, status, titles, titleOf, talkName, talk, line, keepOf, othersThan, foot, apply, go, beside, holds, forNotes }: {
  thing: GoalSummary;
  desk: OnDesk;
  /** What the address names, and the address itself: a page in use may be shown at a to-do on it. */
  named: string | null; where: ThingPlace;
  notes: NotesSnapshot | undefined; covers: ReadonlySet<string>; hiddenPages: ReadonlySet<string>; shared: NotesShared;
  /** The words a link pointed at, for the page it opens: brought into view once. */
  flash: { page: string; words: Words } | null;
  /** The desk's own width, and the way it is measured. */
  width: number; sized(element: HTMLDivElement | null): (() => void) | undefined;
  /** First in the head of the page at the left: the folder's name, while its side is folded away. */
  lead: ReactNode;
  status: ReactNode;
  titles: ReadonlyMap<string, NotePage>;
  titleOf(thing: string): string;
  talkName(id: string): string;
  talk: DeskTalk;
  line: ForNotes["line"];
  keepOf(about: string | null): KeepTalk | null;
  othersThan(current: string, open: (id: string) => void): Others;
  /** Where the ask bar goes: the foot of the one in use. */
  foot(place: HTMLDivElement | null): void;
  apply(change: Change, show?: boolean, step?: boolean): void;
  go(page: string, item?: string): void;
  beside(page: string, words?: Words): void;
  holds: Map<number, () => Promise<void>>;
  forNotes: ForNotes;
}) {
  const both = !!desk.main && !!desk.beside;
  const narrow = width < ONE_UNDER;
  const two = both && !desk.alone;
  const used = inUse(desk);
  // Which stands at the left: the main, unless the two were swapped.
  const left = desk.flip ? desk.beside : desk.main, right = desk.flip ? desk.main : desk.beside;
  const kind = (one: Sheet | null) => (one && isWeb(one.page) ? "web" : "page");
  const given = shareFor(kind(left), kind(right));
  const [share, setShare] = useState<number | null>(() => readShare(thing.id));
  const [dragged, setDragged] = useState<number | null>(null);
  const split = dragged ?? share ?? given;
  // Each sheet stays where it is in the document whichever side it stands on (its side is its `order`, 0 or 2, the
  // seam's 1 between): changing sides moves nothing, so no page loses its place or its cursor.
  const inOrder = useMemo(() => [desk.main, desk.beside].filter((one): one is Sheet => !!one).sort((a, b) => a.key - b.key), [desk.main, desk.beside]);
  const halfOf = (one: Sheet): Half => (one === desk.main ? "main" : "beside");

  /** The two names, to turn to the other while only one shows. */
  const names = both && (desk.alone || narrow) && (
    <div className="dk-switch" role="group" aria-label={t("desk.switch")}>
      {[left!, right!].map((one) => (
        <button key={one.key} type="button" className="dk-switch-one" aria-pressed={used === one.page} data-talk={talkOf(one.page) ? "" : undefined}
          title={isWeb(one.page) ? webAt(desk, one.page) : titleOf(one.page)} onClick={() => apply((was) => using(was, halfOf(one)))}>
          <ThingGlyph thing={one.page} known={titles.get(one.page)} /><span>{titleOf(one.page)}</span>
        </button>
      ))}
    </div>
  );
  const tools = both && (
    <div className="dk-tools">
      {two && !narrow && <button type="button" className="nt-ib" onClick={() => apply(swapped)} aria-label={t("desk.swap")} title={t("desk.swap")}><Icon name="swap" /></button>}
      {!narrow && (
        <button type="button" className="nt-ib" aria-pressed={desk.alone} onClick={() => apply((was) => focused(was, !was.alone))}
          aria-label={t(desk.alone ? "desk.unfocus" : "desk.focus")} title={t(desk.alone ? "desk.unfocus" : "desk.focus")}>
          <Icon name={desk.alone ? "narrow" : "wide"} />
        </button>
      )}
      <button type="button" className="dk-off" onClick={() => apply(putAway)} title={t("desk.putAway.what", { title: titleOf(desk.beside!.page) })}>
        <Icon name="close" /><span>{t("desk.putAway")}</span>
      </button>
    </div>
  );

  return (
    <div className="dk" ref={sized}>
      {/* No row of the desk's own over the pages (desk.md §14; the user, 2026-12-16: 「这一层bar感觉有点违和」): its
          buttons stand in the heads of the pages that show. Only an empty desk has the folder's name over it. */}
      {!inOrder.length && lead && <div className="dk-strip">{lead}</div>}
      {status}
      <div className="dk-body">
        <section className="dk-mid" aria-label={t("desk.middle")} data-n={two ? 2 : inOrder.length ? 1 : 0} data-alone={desk.alone && both ? "" : undefined} data-sizing={dragged !== null || undefined}
          style={two ? { "--share": split } as CSSProperties : undefined}>
          {inOrder.length
            ? inOrder.map((one) => {
              const at = one === left ? 0 : 1, active = used === one.page;
              // 「专注」: the other is kept, out of sight.
              const hidden = desk.alone && both && !active;
              // The desk's buttons: the folder's name and the two names in the head of the page at the left of what
              // shows, 对调, 专注 and 收起 in the head of the page at its right; one page showing (alone, focused, or
              // on a desk too narrow for two: desk.css) has both.
              const apart = two && !narrow;
              const shows = apart || !both || active;
              const start = shows && (!apart || at === 0) ? (lead || names ? <>{lead}{names}</> : null) : null;
              const end = shows && (!apart || at === 1) ? tools || null : null;
              const onUse = () => apply((was) => usingSheet(was, one.key));
              if (isWeb(one.page)) {
                const thingUrl = one.page;
                return (
                  <WebSheet key={one.key} url={webAt(desk, thingUrl)} title={desk.web?.[thingUrl]?.title ?? ""} at={at} two={two} active={active} hidden={hidden} foot={active ? foot : undefined} onUse={onUse} start={start} end={end}
                    onBrowsed={(url, title) => apply((was) => browsed(was, thingUrl, url, title), false, false)} />
                );
              }
              const conversation = talkOf(one.page);
              if (conversation) {
                const about = desk.talk?.id === conversation ? desk.talk.about || null : null;
                return (
                  <TalkSheet key={one.key} id={conversation} title={talkName(conversation)} kind="desk" foot={active ? foot : undefined} talk={talk} line={line} keep={keepOf(about)}
                    place={about ? { icon: "page", text: `${thing.name} · ${titleOf(about)}` } : { icon: "folder", text: thing.name }}
                    talks={othersThan(conversation, (id) => apply((was) => toBeside(was, talkThing(id), true), true))}
                    sheet={{ at, two, active, hidden, onUse }} start={start} end={end} />
                );
              }
              return (
                <DeskSheet key={one.key} sheet={one} at={at} two={two} active={active} hidden={hidden} foot={active ? foot : undefined} top={start || end ? { start, end } : undefined} thing={thing} notes={notes} covers={covers} hiddenPages={hiddenPages} shared={shared} flash={flash}
                  item={one.page === named ? (where.page ? `${thing.folder}/${where.page}` : where.note ?? one.page) : one.page}
                  go={go} apply={apply} beside={beside} holds={holds} forNotes={forNotes} />
              );
            })
            : <div className="dk-spread"><p className="dk-spread-none">{t("desk.spread.none")}</p></div>}
          {two && <Seam share={split} given={given} onMove={setDragged}
            onSet={(at) => { setDragged(null); setShare(at); keepShare(thing.id, at); }} />}
        </section>
      </div>
    </div>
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

/** A page of the notes on the desk, in the notes' own editor, with everything a page has. A press or a key inside it
 * makes it the one in use. A page of the folder is shown as the folder's (its path starts there, a new page under it
 * is made there); a page from outside it, as the notes show it. */
function DeskSheet({ sheet, at, two, active, hidden, foot, top, item, thing, notes, covers, hiddenPages, shared, flash, go, apply, beside, holds, forNotes }: {
  sheet: Sheet;
  /** Which side it stands on: 0 the left, or alone; 1 the right. */
  at: number; two: boolean; active: boolean;
  /** Out of sight while the other has the whole middle (「专注」): still there, its words and place kept. */
  hidden: boolean;
  /** In use: where the ask bar goes, at its foot. */
  foot?: (place: HTMLDivElement | null) => void;
  /** The desk's own buttons, in the page's row. */
  top?: { start?: ReactNode; end?: ReactNode };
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
      <Notes snapshot={notes} item={item} go={sheetGo} side={null} top={top} covers={covers} hidden={inside ? undefined : hiddenPages} scope={scope} part={part} {...forNotes} />
      <div className="dk-ask" ref={foot} />
    </div>
  );
}
