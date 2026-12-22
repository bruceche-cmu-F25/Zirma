/** What repeats every week, by weekday, Monday first: the shape of a week, not a list of dates. What is on every day
 * is said once, above the days. Its next time is marked, and can be ticked off on its day. */
import type { Area } from "@zirma/protocol";
import { Linked } from "../../markdown/Linked.tsx";
import { t } from "../../i18n/index.ts";
import { weekdayOf } from "../../shell/days.ts";
import { dueLabel, type Item, type OnError } from "./model.ts";
import { Check } from "./parts.tsx";

export function Week({ todos, today, areas, onOpen, onError }: { todos: Item[]; today: string; areas: Area[]; onOpen(id: string): void; onError: OnError }) {
  const names = t("todo.weekdays").split(",");
  const now = weekdayOf(today);
  const byAt = (a: Item, b: Item) => (a.source?.repeat?.at ?? "").localeCompare(b.source?.repeat?.at ?? "") || a.title.localeCompare(b.title);
  const daily = todos.filter((todo) => todo.source!.repeat!.days.length >= 7).sort(byAt);
  const some = todos.filter((todo) => todo.source!.repeat!.days.length < 7);
  const row = (todo: Item, next: boolean) => (
    <li key={todo.id} className="week-row" data-k={areas.find((area) => area.id === todo.area)?.k} data-next={next || undefined} onClick={() => onOpen(todo.id)}>
      {next ? <Check todo={todo} today={today} onError={onError} /> : <span className="week-dot" aria-hidden="true" />}
      {todo.source?.repeat?.at && <span className="week-at">{todo.source.repeat.at}</span>}
      <span className="week-title"><Linked text={todo.title} /></span>
      {next && <span className="due">{dueLabel(todo, today)}</span>}
    </li>
  );
  return (
    <div className="todo-week">
      {daily.length > 0 && (
        <section className="week-day" data-daily aria-label={t("todo.rep.daily")}>
          <h3>{t("todo.rep.daily")}</h3>
          <ul>{daily.map((todo) => row(todo, true))}</ul>
        </section>
      )}
      {[1, 2, 3, 4, 5, 6, 0].map((day) => {
        const items = some.filter((todo) => todo.source!.repeat!.days.includes(day)).sort(byAt);
        return (
          <section className="week-day" key={day} data-today={day === now || undefined} data-empty={items.length ? undefined : true} aria-label={names[day]}>
            <h3>{names[day]}</h3>
            <ul>{items.map((todo) => row(todo, !!todo.due && weekdayOf(todo.due) === day))}</ul>
          </section>
        );
      })}
    </div>
  );
}
