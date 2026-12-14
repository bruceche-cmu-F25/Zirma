/** What is out on a goal's desk, as folder tabs in the app's top bar (docs/design/workbench.md §16.15; T1; §16.17:
 * no folder colour). The page draws them in the bar's own part (PageProps.bar) and holds the bar; the tab of what is
 * in the middle rises out of the bar into the page, the page's own colour, shaped as a folder's tab (goals.css
 * .gl-f-tab), and the rest stand back on the bar, a shade of it. A tab pressed comes to the middle;
 * dragged, it goes on the half it is dropped on; its cross, there under the pointer, takes it off the desk. With the
 * last one in the middle taken off, the rest are laid out on the page (OpenDesk.tsx Spread), and no tab rises. They
 * stand in the order they were taken out. Those that find no room go behind 「···」 at the end, never one in the
 * middle. A conversation with Zirma out on the desk (§16.17 6) is named by its first question, its icon Zirma's. */
import { useCallback, useLayoutEffect, useState, type DragEvent, type ReactNode } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import type { Run } from "@zirma/protocol";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { DRAG_PAGE } from "../../shell/pagePick.ts";
import { Select } from "../../shell/Select.tsx";
import { hostOf } from "../note/widgets/where.ts";
import { PageGlyph } from "../note/pageIcons.tsx";
import { inUse, isWeb, talkOf, takenOff, toMiddle, whereOf, type OnDesk } from "./onDesk.ts";

type Change = (desk: OnDesk) => OnDesk;

/** The narrowest a tab gets before the last of them go behind 「···」, and the width of 「···」 (the same numbers as
 * desk.css `.dk-tab`). */
export const TAB_MIN = 132;
const TAB_ICON = 40;

/** How many of the tabs stand in the bar, given the room the list has: all of them while each can keep its narrowest
 * width; else as many as fit beside 「···」. */
export function tabsShown(n: number, room: number): number {
  if (room <= 0 || n * TAB_MIN <= room) return n;
  return Math.max(0, Math.floor((room - TAB_ICON) / TAB_MIN));
}

/** Which of the things out stand in the bar: in their order, every one in the middle first kept, then the others while
 * there is room. */
export function inBar(row: readonly string[], up: ReadonlySet<string>, room: number): string[] {
  const fits = tabsShown(row.length, room);
  if (fits >= row.length) return [...row];
  let left = Math.max(0, fits - row.filter((page) => up.has(page)).length);
  return row.filter((page) => up.has(page) || left-- > 0);
}

/** A conversation's name on the desk: its title as the list of conversations has it (its first question, until it is
 * given a better one), as in 「N 段对话」; before the list has it, its first question as asked; while neither is known,
 * 「和 Zirma 说」. */
export function talkTitle(id: string, conversations: readonly { id: string; title: string }[] | undefined, runs: readonly Run[] | undefined): string {
  const titled = conversations?.find((one) => one.id === id)?.title.replace(/\s+/g, " ").trim();
  if (titled) return titled;
  let first: Run | undefined;
  for (const run of runs ?? []) if (run.conversationId === id && (!first || run.createdAt < first.createdAt)) first = run;
  const asked = first?.goal.replace(/\s+/g, " ").trim();
  return asked || t("desk.talk");
}

/** A thing out on the desk by its name, wherever it is said (its tab, the overview's 「接着」, what a conversation is
 * about): a web page by its title as last seen, else the site it is at now; a conversation by its title (`talkName`);
 * a page by its title, else the last part of its path. */
export function nameOf(page: string, known: NotePage | undefined, web: OnDesk["web"], talkName: (id: string) => string): string {
  if (isWeb(page)) return web?.[page]?.title || hostOf(web?.[page]?.url ?? page);
  const talk = talkOf(page);
  if (talk) return talkName(talk);
  return known?.title ?? page.slice(page.lastIndexOf("/") + 1);
}

/** A thing dragged from its tab: onto a half of the middle; a web page also as its address, into a page. */
export function dragThing(event: DragEvent<HTMLElement>, page: string) {
  if (talkOf(page)) event.dataTransfer.setData(DRAG_TALK, page);
  else if (isWeb(page)) {
    event.dataTransfer.setData(DRAG_WEB, page);
    event.dataTransfer.setData("text/uri-list", page);
    event.dataTransfer.setData("text/plain", page);
  } else event.dataTransfer.setData(DRAG_PAGE, page);
  event.dataTransfer.effectAllowed = "copyMove";
}

/** A web page dragged on the desk (its tab, its small picture). */
export const DRAG_WEB = "application/x-zirma-web";
/** A conversation dragged on the desk: only onto a half of the middle. */
export const DRAG_TALK = "application/x-zirma-talk";

export function DeskTabs({ desk, titles, talkName, cramped, apply, lead }: {
  desk: OnDesk;
  titles: ReadonlyMap<string, NotePage>;
  /** A conversation's name: its first question. */
  talkName(id: string): string;
  /** The desk shows one thing at a time (too narrow for two): of two in the middle, only the one in use rises. */
  cramped: boolean;
  apply(change: Change): void;
  /** Before the tabs. */
  lead?: ReactNode;
}) {
  const [room, setRoom] = useState(0);
  const [list, setList] = useState<HTMLUListElement | null>(null);
  useLayoutEffect(() => {
    if (!list) return;
    setRoom(list.getBoundingClientRect().width);
    const watcher = new ResizeObserver(([entry]) => { if (entry) setRoom(entry.contentRect.width); });
    watcher.observe(list);
    return () => watcher.disconnect();
  }, [list]);

  const use = inUse(desk);
  const rises = useCallback((page: string) => {
    const where = whereOf(desk, page);
    return !!where && where !== "out" && (!cramped || page === use);
  }, [desk, cramped, use]);
  const up = new Set(desk.row.filter(rises));
  const shown = inBar(desk.row, up, room);
  const behind = desk.row.filter((page) => !shown.includes(page));

  return (
    <div className="dk-tabs">
      {lead}
      <ul className="dk-tablist" ref={setList} aria-label={t("desk.out")}>
        {shown.map((page) => {
          const title = nameOf(page, titles.get(page), desk.web, talkName);
          const where = whereOf(desk, page);
          return (
            <li key={page} className="dk-tab" data-talk={talkOf(page) ? "" : undefined} data-where={where ?? undefined} data-up={up.has(page) || undefined} data-use={page === use || undefined} draggable
              onDragStart={(event) => dragThing(event, page)}>
              <i className="dk-tab-foot" aria-hidden="true" />
              <button type="button" className="dk-tab-main" onClick={() => apply((was) => toMiddle(was, page))} aria-pressed={!!where && where !== "out"} title={isWeb(page) ? page : title}>
                {isWeb(page) ? <Icon name="globe" /> : talkOf(page) ? <Icon name="chat" /> : <PageGlyph name={titles.get(page)?.icon} size={15} />}<span className="dk-tab-name">{title}</span>
              </button>
              <button type="button" className="dk-tab-off" onClick={() => apply((was) => takenOff(was, page))} aria-label={t("desk.off", { title })} title={t("desk.off", { title })}><Icon name="close" /></button>
            </li>
          );
        })}
        {behind.length > 0 && (
          <li className="dk-tab dk-tab-more">
            <Select label={t("desk.more", { n: behind.length })} title={t("desk.more", { n: behind.length })} value="" className="dk-tab-main"
              options={behind.map((page) => ({ value: page, label: nameOf(page, titles.get(page), desk.web, talkName) }))} onChange={(page) => apply((was) => toMiddle(was, page))}>
              <Icon name="more" />
            </Select>
          </li>
        )}
        {!desk.row.length && <li className="dk-none">{t("desk.none")}</li>}
      </ul>
    </div>
  );
}
