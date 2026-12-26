/** What every part of an open goal is handed (docs/design/desk.md §17): its items and what can be done with one, the same
 * from its side, its overview and its middle. An item pressed fills the middle; put beside, it makes two (middle.ts). What
 * the goal has is on its two lists (benchBook.ts): a page of its folder is its own without being on one. */
import { useMemo, useRef } from "react";
import { isOwn, type BenchItem, type GoalSummary, type GoalItems } from "@zirma/module-goals/types";
import type { Clip } from "@zirma/module-links/types";
import type { NotePage } from "@zirma/module-notes/types";
import type { Conversation } from "@zirma/protocol";
import { t } from "../../i18n/index.ts";
import { useTell } from "../../shell/Tell.tsx";
import { snapshotOf } from "../../modules.ts";
import { pickChats } from "../note/chats.ts";
import type { NotesShared } from "../note/Notes.tsx";
import type { RowAct } from "../note/NoteTree.tsx";
import { useWidgetWorld } from "../note/widgets/world.ts";
import { doHere, NO_LISTS, type ListOf } from "./benchBook.ts";
import { unfoldGroup } from "./folds.ts";
import { useLists } from "./lists.ts";
import { useMaking, type Making } from "./making.ts";
import type { ItemKind, ItemInfo } from "./names.tsx";
import { hasRoom, isPage, isChat, isItem, isWeb, entryOf, entriesOf, THREAD_ITEM, webItem, type MiddleState } from "./middle.ts";
import type { Pool } from "./ItemPick.tsx";

const NO_CLIPS: readonly Clip[] = [];
const NO_PAGES: readonly NotePage[] = [];

interface OpenGoalActs {
  /** Makes these the goal's: an address or a page from elsewhere goes on its list, before `before` or last. */
  keep(items: readonly string[], before?: string): void;
  /** Puts these at hand, which makes them the goal's too. */
  hand(items: readonly string[], before?: string): void;
  /** Off one of the lists; said, and it can be taken back, unless it is seen where it was pressed (`quiet`). Off the
   * goal's, it is not at hand either. */
  take(item: string, list: ListOf, quiet?: boolean): void;
  /** A list in the order the user dragged it to. */
  sort(list: ListOf, items: readonly string[]): void;
}
export interface OpenGoal extends OpenGoalActs {
  goal: GoalSummary;
  pool: Pool;
  making: Making;
  middle: MiddleState;
  /** What the goal has from outside its folder, and what is at hand. */
  lists: GoalItems;
  /** Whether a page is still in the notes. */
  there(page: string): boolean;
  /** Pressed: it fills the middle. */
  open(item: string): void;
  /** 「放在旁边」, at the right of the only one out. */
  beside(item: string): void;
}

/** Why a goal's lists could not be read, with the way to try again; null while they could. */
export type ListsFailed = { error: unknown; again(): void } | null;
/** What a goal has and can be given, and what can be done with that: what the open goal (Inside.tsx) and a phone (OnPhone.tsx)
 * both draw from. `shared`: what the notes' parts there know together. `listed`: its lists are read; until then they are
 * empty. */
export function useGoalItems(goal: GoalSummary, { pages, covers, info, conversations, shared }: {
  pages: readonly NotePage[] | undefined; covers: ReadonlySet<string>; info: ItemInfo; conversations: readonly Conversation[] | undefined; shared: NotesShared;
}): { has: OpenGoalActs & Pick<OpenGoal, "pool" | "making" | "lists">; listed: boolean; failed: ListsFailed } {
  const clips = snapshotOf(useWidgetWorld(), "link")?.clips ?? NO_CLIPS;
  const pool = useMemo<Pool>(() => ({
    info, clips, chats: pickChats(conversations ?? []),
    pages: (pages ?? NO_PAGES).filter((one) => one.file !== false && !one.zirma && !covers.has(one.id) && one.id !== goal.page),
  }), [info, clips, conversations, pages, covers, goal.page]);
  const making = useMaking(goal, shared);
  const { lists: read, failed: error, again } = useLists(goal), lists = read ?? NO_LISTS;
  const acts = useOpenGoalActs(goal, lists, info.name);
  const has = useMemo(() => ({ ...acts, pool, making, lists }), [acts, pool, making, lists]);
  return { has, listed: !!read, failed: error ? { error, again } : null };
}

function useOpenGoalActs(goal: GoalSummary, lists: GoalItems, nameOf: (item: string) => string): OpenGoalActs {
  const tell = useTell();
  // The lists as they are when something is done, not as they were when the button was drawn.
  const now = useRef({ goal, lists, nameOf });
  now.current = { goal, lists, nameOf };
  const { id } = goal;
  return useMemo(() => {
    const at = (before?: string) => { const entry = before === undefined ? null : entryOf(before); return entry ? { before: entry } : {}; };
    /** What came to the goal shows in its side. */
    const seen = (items: readonly string[]) => { for (const item of items) if (!isChat(item)) unfoldGroup(id, isWeb(item) ? "web" : "page"); };
    /** Where an item is on a list now, to put it back there. */
    const place = (list: ListOf, item: string): { entry: BenchItem; before?: BenchItem } | null => {
      const all = now.current.lists[list], nth = all.findIndex((one) => isItem(one, item));
      return nth === -1 ? null : { entry: all[nth], ...(all[nth + 1] ? { before: all[nth + 1] } : {}) };
    };
    return {
      keep(items, before) {
        doHere(id, { op: "goal.list_add", list: "kept", items: entriesOf(items).filter((one) => !isOwn(one, now.current.goal.folder)), ...at(before) });
        seen(items);
      },
      hand(items, before) {
        const come = items.filter((one) => !isTheirs(now.current, one));
        doHere(id, { op: "goal.list_add", list: "hand", items: entriesOf(items.filter((one) => !isChat(one))), ...at(before) });
        seen(come);
      },
      take(item, list, quiet = false) {
        const entry = entryOf(item);
        if (!entry) return;
        const kept = list === "kept" ? place("kept", item) : null, hand = place("hand", item);
        doHere(id, { op: "goal.list_take", list, items: [entry] });
        if (!quiet) tell.say({
          text: t(list === "kept" ? "theme.taken" : "atHand.taken", { name: now.current.nameOf(item) }),
          undo: () => doHere(id, ...[["kept", kept] as const, ["hand", hand] as const].flatMap(([name, was]) => (was ? [{ op: "goal.list_add" as const, list: name, items: [was.entry], ...(was.before ? { before: was.before } : {}) }] : []))),
        });
      },
      sort: (list, items) => doHere(id, { op: "goal.list_sort", list, items: entriesOf(items) }),
    };
  }, [id, tell]);
}

export const isAtHand = (opened: Pick<OpenGoal, "lists">, item: string): boolean => opened.lists.hand.some((one) => isItem(one, item));
/** Whether an item is the goal's: a page of its folder, its main thread, or on its list. */
export const isTheirs = ({ goal, lists }: Pick<OpenGoal, "goal" | "lists">, item: string): boolean =>
  item === THREAD_ITEM || (isPage(item) && item.startsWith(`${goal.folder}/`)) || lists.kept.some((one) => isItem(one, item));
/** What can be done with a page or a link of the goal besides opening it, wherever it is listed. */
export function itemActs(opened: OpenGoal, item: string): RowAct[] {
  const at = isAtHand(opened, item);
  return [
    ...(hasRoom(opened.middle, item) ? [{ icon: "aside" as const, name: t("desk.beside"), run: () => opened.beside(item) }] : []),
    ...(at ? [{ icon: "close" as const, name: t("atHand.take"), run: () => opened.take(item, "hand") }]
      : entryOf(item) ? [{ icon: "pin" as const, name: t("atHand.put"), run: () => opened.hand([item]) }] : []),
  ];
}
/** What can be done with one the goal has from elsewhere, in its list of them: taken off it too. */
export const keptActs = (opened: OpenGoal, item: string): RowAct[] => [
  ...(isWeb(item) || opened.there(item) ? itemActs(opened, item) : []),
  { icon: "close", name: t("theme.take"), run: () => opened.take(item, "kept") },
];
/** How many a ＋ offers before any word is typed. */
const NEAR = 8;
/** What a goal could be given from elsewhere: the links or the notes it does not have, the latest first. */
export function nearby({ pool, goal, lists }: Pick<OpenGoal, "pool" | "goal" | "lists">, kind: ItemKind): string[] {
  const all = kind === "web" ? pool.clips.map((one) => webItem(one.url)) : pool.pages.toSorted((a, b) => b.mtime - a.mtime).map((one) => one.id);
  return all.filter((one) => !isTheirs({ goal, lists }, one)).slice(0, NEAR);
}
