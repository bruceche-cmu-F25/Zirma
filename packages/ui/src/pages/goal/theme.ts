/** What every part of an open theme is handed (docs/design/desk.md §17): its things and what can be done with one, the same
 * from its side, its overview and its middle. A thing pressed fills the middle; put beside, it makes two (onDesk.ts). What
 * the theme has is on its two lists (benchBook.ts): a page of its folder is its own without being on one. */
import { useMemo, useRef } from "react";
import { isOwn, type BenchItem, type GoalSummary, type GoalThings } from "@zirma/module-goals/types";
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
import type { ThingKind, Things } from "./names.tsx";
import { hasRoom, isPage, isTalk, isThing, isWeb, itemOf, itemsOf, MAIN_TALK, webThing, type OnDesk } from "./onDesk.ts";
import type { Pool } from "./ThingPick.tsx";

const NO_CLIPS: readonly Clip[] = [];
const NO_PAGES: readonly NotePage[] = [];

interface ThemeActs {
  /** Makes these the theme's: an address or a page from elsewhere goes on its list, before `before` or last. */
  keep(things: readonly string[], before?: string): void;
  /** Puts these at hand, which makes them the theme's too. */
  hand(things: readonly string[], before?: string): void;
  /** Off one of the lists; said, and it can be taken back, unless it is seen where it was pressed (`quiet`). Off the
   * theme's, it is not at hand either. */
  take(thing: string, list: ListOf, quiet?: boolean): void;
  /** A list in the order the user dragged it to. */
  sort(list: ListOf, things: readonly string[]): void;
}
export interface Theme extends ThemeActs {
  goal: GoalSummary;
  pool: Pool;
  making: Making;
  desk: OnDesk;
  /** What the theme has from outside its folder, and what is at hand. */
  lists: GoalThings;
  /** Whether a page is still in the notes. */
  there(page: string): boolean;
  /** Pressed: it fills the middle. */
  open(thing: string): void;
  /** 「放在旁边」, at the right of the only one out. */
  beside(thing: string): void;
}

/** Why a theme's lists could not be read, with the way to try again; null while they could. */
export type ListsFailed = { error: unknown; again(): void } | null;
/** What a theme has and can be given, and what can be done with that: what its desk (Inside.tsx) and a phone (OnPhone.tsx)
 * both draw from. `shared`: what the notes' parts there know together. `listed`: its lists are read; until then they are
 * empty. */
export function useThemeThings(goal: GoalSummary, { pages, covers, things, conversations, shared }: {
  pages: readonly NotePage[] | undefined; covers: ReadonlySet<string>; things: Things; conversations: readonly Conversation[] | undefined; shared: NotesShared;
}): { has: ThemeActs & Pick<Theme, "pool" | "making" | "lists">; listed: boolean; failed: ListsFailed } {
  const clips = snapshotOf(useWidgetWorld(), "link")?.clips ?? NO_CLIPS;
  const pool = useMemo<Pool>(() => ({
    things, clips, chats: pickChats(conversations ?? []),
    pages: (pages ?? NO_PAGES).filter((one) => one.file !== false && !one.zirma && !covers.has(one.id) && one.id !== goal.page),
  }), [things, clips, conversations, pages, covers, goal.page]);
  const making = useMaking(goal, shared);
  const { lists: read, failed: error, again } = useLists(goal), lists = read ?? NO_LISTS;
  const acts = useThemeActs(goal, lists, things.name);
  const has = useMemo(() => ({ ...acts, pool, making, lists }), [acts, pool, making, lists]);
  return { has, listed: !!read, failed: error ? { error, again } : null };
}

function useThemeActs(goal: GoalSummary, lists: GoalThings, nameOf: (thing: string) => string): ThemeActs {
  const tell = useTell();
  // The lists as they are when something is done, not as they were when the button was drawn.
  const now = useRef({ goal, lists, nameOf });
  now.current = { goal, lists, nameOf };
  const { id } = goal;
  return useMemo(() => {
    const at = (before?: string) => { const item = before === undefined ? null : itemOf(before); return item ? { before: item } : {}; };
    /** What came to the theme shows in its side. */
    const seen = (things: readonly string[]) => { for (const thing of things) if (!isTalk(thing)) unfoldGroup(id, isWeb(thing) ? "web" : "page"); };
    /** Where an item is on a list now, to put it back there. */
    const place = (list: ListOf, thing: string): { item: BenchItem; before?: BenchItem } | null => {
      const all = now.current.lists[list], nth = all.findIndex((one) => isThing(one, thing));
      return nth === -1 ? null : { item: all[nth], ...(all[nth + 1] ? { before: all[nth + 1] } : {}) };
    };
    return {
      keep(things, before) {
        doHere(id, { op: "goal.list_add", list: "kept", items: itemsOf(things).filter((one) => !isOwn(one, now.current.goal.folder)), ...at(before) });
        seen(things);
      },
      hand(things, before) {
        const come = things.filter((one) => !isTheirs(now.current, one));
        doHere(id, { op: "goal.list_add", list: "hand", items: itemsOf(things.filter((one) => !isTalk(one))), ...at(before) });
        seen(come);
      },
      take(thing, list, quiet = false) {
        const item = itemOf(thing);
        if (!item) return;
        const kept = list === "kept" ? place("kept", thing) : null, hand = place("hand", thing);
        doHere(id, { op: "goal.list_take", list, items: [item] });
        if (!quiet) tell.say({
          text: t(list === "kept" ? "theme.taken" : "atHand.taken", { name: now.current.nameOf(thing) }),
          undo: () => doHere(id, ...[["kept", kept] as const, ["hand", hand] as const].flatMap(([name, was]) => (was ? [{ op: "goal.list_add" as const, list: name, items: [was.item], ...(was.before ? { before: was.before } : {}) }] : []))),
        });
      },
      sort: (list, things) => doHere(id, { op: "goal.list_sort", list, items: itemsOf(things) }),
    };
  }, [id, tell]);
}

export const isAtHand = (theme: Pick<Theme, "lists">, thing: string): boolean => theme.lists.hand.some((one) => isThing(one, thing));
/** Whether a thing is the theme's: a page of its folder, its main thread, or on its list. */
export const isTheirs = ({ goal, lists }: Pick<Theme, "goal" | "lists">, thing: string): boolean =>
  thing === MAIN_TALK || (isPage(thing) && thing.startsWith(`${goal.folder}/`)) || lists.kept.some((one) => isThing(one, thing));
/** What can be done with a page or a link of the theme besides opening it, wherever it is listed. */
export function thingActs(theme: Theme, thing: string): RowAct[] {
  const at = isAtHand(theme, thing);
  return [
    ...(hasRoom(theme.desk, thing) ? [{ icon: "aside" as const, name: t("desk.beside"), run: () => theme.beside(thing) }] : []),
    ...(at ? [{ icon: "close" as const, name: t("atHand.take"), run: () => theme.take(thing, "hand") }]
      : itemOf(thing) ? [{ icon: "pin" as const, name: t("atHand.put"), run: () => theme.hand([thing]) }] : []),
  ];
}
/** What can be done with one the theme has from elsewhere, in its list of them: taken off it too. */
export const keptActs = (theme: Theme, thing: string): RowAct[] => [
  ...(isWeb(thing) || theme.there(thing) ? thingActs(theme, thing) : []),
  { icon: "close", name: t("theme.take"), run: () => theme.take(thing, "kept") },
];
/** How many a ＋ offers before any word is typed. */
const NEAR = 8;
/** What a theme could be given from elsewhere: the links or the notes it does not have, the latest first. */
export function nearby({ pool, goal, lists }: Pick<Theme, "pool" | "goal" | "lists">, kind: ThingKind): string[] {
  const all = kind === "web" ? pool.clips.map((one) => webThing(one.url)) : pool.pages.toSorted((a, b) => b.mtime - a.mtime).map((one) => one.id);
  return all.filter((one) => !isTheirs({ goal, lists }, one)).slice(0, NEAR);
}
