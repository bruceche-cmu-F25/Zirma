/** How far along a long-term thing is, the row at the foot of its desk's small pieces (docs/design/workbench.md §16.5
 * 进度): a notch for each of its to-dos finished this week, how many that is, and how many days are left to its
 * deadline. Both are counted from what the user already did (a to-do ticked, here or on the Todos page) and what they
 * set (the deadline); nothing is filled in by hand, and nothing is said that is not known: with no deadline and
 * nothing finished this week there is no row.
 *
 * What it cannot say yet: rows of a table done (W4) and each day's record (D6) are not built, so the count is of
 * to-dos alone and the row does not open onto a log. The thing's pace is sittings a week, which nothing records yet,
 * so the notches are not measured against it. */
import { useEffect, useState, type CSSProperties } from "react";
import type { GoalHands, GoalSummary } from "@zirma/module-goals/types";
import { useClient } from "../../client.tsx";
import { quietly } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { Icon } from "../../shell/icons.tsx";
import { localDate } from "../../time.ts";
import { useBenchColumn, useWidgetWorld } from "../note/widgets/world.ts";
import { progressOf } from "./benchHands.ts";

/** The row is named by this among the pieces: which one is shown beside the rail. */
const KEY = "progress";
/** No more notches than this: past it the number says the rest. */
const NOTCHES = 12;

export function Progress({ goal }: { goal: Pick<GoalSummary, "id" | "deadline"> }) {
  const api = useClient();
  const world = useWidgetWorld();
  const column = useBenchColumn();
  const todos = snapshotOf(world, "todo");
  const [week, setWeek] = useState<number | null>(null);
  // Read when the desk opens, and again whenever the todo list changes (a to-do ticked here or anywhere).
  useEffect(() => {
    let live = true;
    void quietly(api.query<GoalHands & { error?: string }>("goal.hands", { id: goal.id }).then((found) => { if (live && !found.error) setWeek(found.doneThisWeek ?? 0); }), "refresh");
    return () => { live = false; };
  }, [api, goal.id, todos]);

  const said = progressOf(week, goal.deadline, todos?.today ?? localDate());
  if (!said) return null;
  const due = said.left === null ? null : said.left < 0 ? t("desk.progress.late", { n: -said.left }) : said.left === 0 ? t("desk.progress.today") : t("desk.progress.left", { n: said.left });
  const line = (
    <p className="dk-stat">
      {said.week > 0 && <span className="dk-tally" aria-hidden="true" style={{ "--n": Math.min(said.week, NOTCHES) } as CSSProperties} />}
      <b>{t("desk.progress.week", { n: said.week })}</b>
      {due && <span className="dk-due" data-late={said.left !== null && said.left < 0 ? "" : undefined}>{due}</span>}
    </p>
  );
  if (!column?.rail) return <section className="bw dk-progress" aria-label={t("desk.progress")} title={t("desk.progress.what")}>{line}</section>;
  const peeked = column.peek === KEY;
  return (
    <>
      <button type="button" className="bw-rb" aria-expanded={peeked} aria-label={`${t("desk.progress")} ${said.week}`} title={t("desk.progress")} onClick={() => column.setPeek(peeked ? null : KEY)}>
        <Icon name="tally" /><b>{said.week}</b>
      </button>
      {peeked && (
        <section className="bw dk-progress" data-peek="" aria-label={t("desk.progress")}>
          <header className="bw-head">
            <Icon name="tally" /><span className="bw-name">{t("desk.progress")}</span>
            <button type="button" className="bw-tool" onClick={() => column.setPeek(null)} aria-label={t("bench.col.shut")} title={t("bench.col.shut")}><Icon name="close" /></button>
          </header>
          {line}
        </section>
      )}
    </>
  );
}
