/** 「接下来」 on a theme's overview (docs/design/desk.md §17.2): the to-dos put on the theme, the todo list's own, so one
 * ticked or added here is ticked or added there. At most five, the rest behind 「还有 3 件」, unfolded in place. What waits on
 * someone else is not here. A day the user gave one is said after it, quietly, and stays as quiet once it has passed. */
import { useState, type FormEvent } from "react";
import type { GoalSummary } from "@zirma/module-goals/types";
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { CheckMark } from "../../shell/CheckMark.tsx";
import { Icon } from "../../shell/icons.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { useAct } from "../../shell/Tell.tsx";
import { useWidgetWorld } from "../note/widgets/world.ts";
import { dueWord, useAddTodo, useTick } from "./goalTodos.ts";
import { useHands } from "./lists.ts";

/** How many show before the rest is unfolded. */
const SHOWN = 5;

export function NextUp({ goal }: { goal: GoalSummary }) {
  const act = useAct();
  const today = snapshotOf(useWidgetWorld(), "todo")?.today ?? null;
  const { data: hands, failed, again } = useHands(goal.id);
  const { ticked, tick } = useTick(again), putOn = useAddTodo(goal.id);
  const [all, setAll] = useState(false);
  const [said, setSaid] = useState("");
  /** Said here, until the list has them. */
  const [coming, setComing] = useState<readonly string[]>([]);

  const add = act(async (title: string) => {
    setComing((was) => [...was, title]);
    try {
      await putOn(title);
      setAll(true);
      await again();
    } catch (error) { setSaid((now) => now || title); throw error; } finally { setComing((was) => was.toSpliced(was.indexOf(title), 1)); }
  });
  const submit = (event: FormEvent) => { event.preventDefault(); const title = said.trim(); if (title) { setSaid(""); void add(title); } };

  const mine = hands?.mine ?? [], more = mine.length - SHOWN;
  return (
    <section data-k="blue" aria-label={t("over.next")}>
      <h2 className="ov-h">{t("over.next")}</h2>
      {!hands && failed ? <ReadFailed error={failed} retry={again} /> : null}
      {(all ? mine : mine.slice(0, SHOWN)).map((todo) => (
        <button type="button" key={todo.id} className="ov-todo" role="checkbox" aria-checked={ticked.has(todo.id)} disabled={ticked.has(todo.id)} onClick={() => tick(todo)}>
          <span className="check" aria-hidden="true" aria-checked={ticked.has(todo.id)} data-pop={ticked.has(todo.id) || undefined}><CheckMark /></span>
          <span className="ov-todo-name">{todo.title}</span>
          {todo.due && <small>{dueWord(todo.due, today)}</small>}
        </button>
      ))}
      {coming.map((title, nth) => <div key={`${nth}/${title}`} className="ov-todo"><span className="check" aria-hidden="true" /><span className="ov-todo-name">{title}</span></div>)}
      {!all && more > 0 && <button type="button" className="ov-more-line" onClick={() => setAll(true)}>{t("over.next.more", { n: more })}</button>}
      {hands && (
        <form className="ov-todo ov-todo-add" onSubmit={submit}><Icon name="plus" />
          <input value={said} maxLength={500} placeholder={t("over.next.add")} aria-label={t("over.next.add")} autoComplete="off" onChange={(event) => setSaid(event.target.value)} />
        </form>
      )}
    </section>
  );
}
