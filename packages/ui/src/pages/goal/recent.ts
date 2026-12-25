/** 「最近」 (docs/design/desk.md §17.1): the views gone back to in one press, as this device last had them. A view is a
 * workbench, or what is open in a theme with no workbench's name: two things side by side, or one by itself. A theme has
 * one of the second kind, its latest, and pressing it shows just that (`<goal>/d`); only its overview seen is no view. */
import type { GoalSummary } from "@zirma/module-goals/types";
import { deskItem } from "../../modules.ts";
import { benchesNow, type Bench } from "./benchBook.ts";
import { recentDesks } from "./desks.ts";
import { benchOfPair, isPage, readDesk, thingOf, type OnDesk } from "./onDesk.ts";

/** How many are listed. */
const RECENT = 5;

export interface View {
  goal: GoalSummary;
  /** Its workbench, when it has a name. */
  bench: Bench | null;
  /** What is in it, the left one first. */
  things: readonly string[];
  /** What the pages of the web in it were called when last seen. */
  web: OnDesk["web"];
  /** Its address. */
  item: string;
}

/** What a theme goes back to: what is still open in it, else what was open last. */
const lastOf = (desk: OnDesk): readonly string[] =>
  (desk.left ? [desk.left.page, desk.right?.page] : desk.last ?? []).filter((one): one is string => !!one);

/** The latest first. `has`: a page of the notes is there; a view with none of its things left is not one. */
export function recentViews(goals: readonly GoalSummary[], has: (page: string) => boolean, most = RECENT): View[] {
  const views: View[] = [], seen = new Set<string>();
  for (const { goal: key, id } of recentDesks()) {
    const goal = goals.find((one) => one.id === key && one.state === "active");
    if (!goal || views.length === most) continue;
    const rows = benchesNow(goal).filter((row) => !row.archived), desk = readDesk(goal.id);
    const bench = id === null ? null : rows.find((row) => row.id === id);
    if (bench === undefined) continue;
    const things = (bench ? bench.items.map(thingOf) : lastOf(desk)).filter((one) => !isPage(one) || has(one));
    if (!bench && (!things.length || benchOfPair([things[0]!, things[1] ?? null], rows))) continue;
    const item = deskItem(goal, null, bench?.id);
    if (seen.has(item)) continue;
    seen.add(item);
    views.push({ goal, bench, things, web: desk.web, item });
  }
  return views;
}
