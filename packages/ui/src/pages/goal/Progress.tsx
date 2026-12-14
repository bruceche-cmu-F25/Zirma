/** How far along a long-term thing is, a card on its overview (docs/design/workbench.md §16.5 进度, §16.17): the steps
 * of its route done, as a bar, and a notch for each of its to-dos finished this week, with how many that is. Both are
 * counted from what the user already did (a step ticked on the route, a to-do ticked here or on the Todos page);
 * nothing is filled in by hand, and nothing is said that is not known: with no route and nothing finished this week
 * there is no card. How many days are left to the deadline is in the overview's head (Overview.tsx).
 *
 * What it cannot say yet: the route's steps have no days, so the bar is not a ruler to the deadline with milestones on
 * it, as the sketch drew it; rows of a table done (W4) and each day's record (D6) are not built, so the count is of
 * to-dos alone and the card does not open onto a log. The thing's pace is sittings a week, which nothing records yet,
 * so the notches are not measured against it. */
import { useEffect, useState, type CSSProperties } from "react";
import type { GoalHands, GoalSummary } from "@zirma/module-goals/types";
import { useClient } from "../../client.tsx";
import { quietly } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { Icon } from "../../shell/icons.tsx";
import { useWidgetWorld } from "../note/widgets/world.ts";
import { progressOf } from "./benchHands.ts";

/** No more notches than this: past it the number says the rest. */
const NOTCHES = 12;

export function Progress({ goal }: { goal: Pick<GoalSummary, "id" | "hue" | "stages"> }) {
  const api = useClient();
  const world = useWidgetWorld();
  const todos = snapshotOf(world, "todo");
  const [week, setWeek] = useState<number | null>(null);
  // Read when the overview opens, and again whenever the todo list changes (a to-do ticked here or anywhere).
  useEffect(() => {
    let live = true;
    void quietly(api.query<GoalHands & { error?: string }>("goal.hands", { id: goal.id }).then((found) => { if (live && !found.error) setWeek(found.doneThisWeek ?? 0); }), "refresh");
    return () => { live = false; };
  }, [api, goal.id, todos]);

  const said = progressOf(week, goal.stages);
  if (!said) return null;
  const { route } = said;
  return (
    <section className="ov-card ov-progress" data-k={goal.hue} aria-label={t("desk.progress")} title={t("desk.progress.what")}>
      <p className="ov-label"><Icon name="tally" />{t("desk.progress")}</p>
      {route && (
        <>
          <p className="ov-route-n"><b>{route.done}</b><span>{t("desk.progress.route", { all: route.all })}</span></p>
          <span className="ov-route" aria-hidden="true"><i style={{ width: `${(route.done / route.all) * 100}%` }} /></span>
        </>
      )}
      <p className="ov-week">
        {said.week > 0 && <span className="ov-tally" aria-hidden="true" style={{ "--n": Math.min(said.week, NOTCHES) } as CSSProperties} />}
        <b>{t("desk.progress.week", { n: said.week })}</b>
      </p>
    </section>
  );
}
