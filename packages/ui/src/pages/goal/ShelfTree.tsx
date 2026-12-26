/** Every goal as a tree, in the shelf's side (docs/design/desk.md §17.1; the user, 2026-12-24): the ones in no group,
 * then the groups with theirs, as they stand on the shelf, and under a goal its workbenches. Each row leads straight to
 * what it names: the shelf, a group's place on it, a goal's overview, a workbench as it was left. The whole of it is
 * folded until the user unfolds it, for the page beside it shows the same folders; unfolded once, it stays so. */
import type { GoalSummary } from "@zirma/module-goals/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { benchesNow } from "./benchBook.ts";
import type { FindTo, Shelved } from "./Find.tsx";
import { useFolds } from "./folds.ts";
import { BenchMark, benchName, GoalMark } from "./names.tsx";
import { SideKids, SideRow } from "./Side.tsx";
import { useBooksVersion } from "./useBenches.ts";

export function ShelfTree({ shelved: { goals, rows, icons }, to, current, onAll, onGroup }: {
  shelved: Shelved; to: FindTo;
  /** The shelf is the page beside it. */
  current: boolean;
  onAll(): void;
  /** To a group's place on the shelf. */
  onGroup(group: string): void;
}) {
  useBooksVersion();
  const { bench: open } = to;
  const folds = useFolds(), byId = new Map(goals.map((goal) => [goal.id, goal]));
  const goalRows = (goal: GoalSummary, depth: number) => {
    const benches = open ? benchesNow(goal).filter((row) => !row.archived) : [], fold = benches.length ? folds(`theme:${goal.id}`, false) : null;
    return [
      <SideRow key={goal.id} depth={depth} {...fold} mark={<GoalMark icon={icons.get(goal.id) ?? null} hue={goal.hue} />} name={goal.name} onOpen={() => to.goal(goal)} />,
      ...(fold?.open ? benches.map((row) => <SideRow key={`${goal.id}/${row.id}`} depth={depth + 1} mark={<BenchMark hue={goal.hue} />} name={benchName(row)} onOpen={() => open?.(goal, row.id)} />) : []),
    ];
  };
  const groupRows = (ids: readonly string[], depth: number) => ids.flatMap((id) => { const goal = byId.get(id); return goal ? goalRows(goal, depth) : []; });
  const all = goals.some((goal) => goal.state === "active") ? folds("all", false) : null;
  return (
    <>
      <SideRow {...all} mark={<span className="gl-mark"><Icon name="folder" /></span>} name={t("shelf.all")} current={current} onOpen={onAll} />
      {all?.open && <SideKids>{rows.flatMap(({ group, ids }) => {
        if (group === null) return groupRows(ids, 0);
        const fold = ids.length ? folds(`group:${group}`, true) : null;
        // A group is only a name the user gave: a row with no icon, as Links' categories are.
        return [<SideRow key={`group:${group}`} depth={0} {...fold} name={group} onOpen={() => onGroup(group)} />, ...(fold?.open ? groupRows(ids, 1) : [])];
      })}</SideKids>}
    </>
  );
}
