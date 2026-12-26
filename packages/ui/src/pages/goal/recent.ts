/** 「最近」 (docs/design/desk.md §17.1): the views gone back to in one press, as this device last had them. A view is a
 * workbench, or what is open in a goal with no workbench's name: two items side by side, or one by itself. A goal has
 * one of the second kind, its latest, and pressing it shows just that (`<goal>/d`); only its overview seen is no view. */
import type { GoalSummary } from "@zirma/module-goals/types";
import { itemAddress } from "../../modules.ts";
import { benchesNow, type Bench } from "./benchBook.ts";
import { recentBenches } from "./benches.ts";
import { benchOfPair, isPage, readMiddle, itemFrom, type MiddleState } from "./middle.ts";

/** How many are listed. */
const RECENT = 5;

export interface View {
  goal: GoalSummary;
  /** Its workbench, when it has a name. */
  bench: Bench | null;
  /** What is in it, the left one first. */
  items: readonly string[];
  /** What the pages of the web in it were called when last seen. */
  web: MiddleState["web"];
  /** Its address. */
  address: string;
}

/** What a goal goes back to: what is still open in it, else what was open last. */
const lastOf = (middle: MiddleState): readonly string[] =>
  (middle.left ? [middle.left.page, middle.right?.page] : middle.last ?? []).filter((one): one is string => !!one);

/** The latest first. `has`: a page of the notes is there; a view with none of its items left is not one. */
export function recentViews(goals: readonly GoalSummary[], has: (page: string) => boolean, most = RECENT): View[] {
  const views: View[] = [], seen = new Set<string>();
  for (const { goal: key, id } of recentBenches()) {
    const goal = goals.find((one) => one.id === key && one.state === "active");
    if (!goal || views.length === most) continue;
    const rows = benchesNow(goal).filter((row) => !row.archived), middle = readMiddle(goal.id);
    const bench = id === null ? null : rows.find((row) => row.id === id);
    if (bench === undefined) continue;
    const items = (bench ? bench.items.map(itemFrom) : lastOf(middle)).filter((one) => !isPage(one) || has(one));
    if (!bench && (!items.length || benchOfPair([items[0]!, items[1] ?? null], rows))) continue;
    const address = itemAddress(goal, null, bench?.id);
    if (seen.has(address)) continue;
    seen.add(address);
    views.push({ goal, bench, items, web: middle.web, address });
  }
  return views;
}
