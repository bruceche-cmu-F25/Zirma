/** The list (view A): the next two weeks as a strip, how full each day is and the days off, then the todos day by
 * day, each with its hour. */
import type { ReactNode } from "react";
import { Linked } from "../../markdown/Linked.tsx";
import { t } from "../../i18n/index.ts";
import { addDays, dayWord, md, weekdayName } from "../../shell/days.ts";
import { localTime } from "../../time.ts";
import { byDue, byHour, dayGroups, offOn, runsOn, timedOn, type Item } from "./model.ts";
import { Countdown, Icon, KeepDrop, Lead, Meta, Slip, type TodayHeading, type ViewProps } from "./parts.tsx";

export function ByDay({ open, suggested, all, today, now, areas, fresh, leaving, onLeave, daysOff, events, onOpen, onError, phone, todayHeading }: ViewProps & { todayHeading?: TodayHeading }) {
  const days = Array.from({ length: 14 }, (_, index) => addDays(today, index));
  const groups = dayGroups([...open, ...suggested], today);
  const dated = days.filter((date) => groups.has(date) || offOn(daysOff, date).length || date === today);
  const jump = (date: string) => document.getElementById(`todo-day-${date}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const row = (todo: Item) => {
    const late = !!todo.due && todo.due < today && !(todo.startDate && todo.startDate <= today);
    const at = todo.at ?? null;
    const sub = todo.startDate && todo.startDate !== todo.due ? t("todo.range") : late ? md(todo.due!) : todo.due && !at ? t("todo.allDay") : "";
    const area = areas.find((candidate) => candidate.id === todo.area);
    return (
      <li key={todo.id} className="todo" data-k={area?.k} data-suggested={todo.suggested || undefined} data-fresh={fresh.has(`todo:${todo.id}`) || undefined} data-leaving={leaving.has(todo.id) || undefined}
        onClick={() => onOpen(todo.id)}>
        {/* A phone has no room for a column of hours: the hour leads the facts under the title, with how long is left. */}
        {!phone && <span className="todo-at">{at}{sub && <small>{sub}</small>}</span>}
        <Lead todo={todo} today={today} onError={onError} onLeave={onLeave} />
        <span className="todo-body">
          <span className="todo-title"><span className="todo-strike"><Linked text={todo.title} /></span></span>
          <Meta todo={todo} today={today} all={all} areas={areas} hour={phone ? at : null}>{phone && <Countdown todo={todo} now={now} />}</Meta>
          {todo.suggested && <KeepDrop todo={todo} onError={onError} />}
          <Slip todo={todo} today={today} onError={onError} />
        </span>
        {!phone && <span className="todo-end"><Countdown todo={todo} now={now} /></span>}
      </li>
    );
  };
  const section = (key: string, head: ReactNode, items: Item[], extra?: { today?: boolean; late?: boolean; empty?: string }) => (
    <section key={key} id={`todo-day-${key}`} className="todo-day" data-today={extra?.today || undefined} data-late={extra?.late || undefined}>
      {extra?.today && todayHeading ? todayHeading(head) : <div className="todo-day-head">{head}</div>}
      {items.length > 0 ? <ul>{items.map(row)}</ul> : extra?.empty && <p className="quiet todo-day-empty">{extra.empty}</p>}
    </section>
  );

  return (
    <div className="todo-byday">
      <div className="todo-strip" role="group" aria-label={t("todo.twoWeeks")}>
        {days.map((date, index) => {
          const on = open.filter((todo) => runsOn(todo, date) || (index === 0 && !!todo.due && todo.due < today));
          const off = offOn(daysOff, date);
          return (
            <button type="button" key={date} className="todo-cell" onClick={() => jump(date)} data-today={index === 0 || undefined} data-off={off.length > 0 || undefined}
              data-far={index >= 7 || undefined} title={[`${md(date)} ${weekdayName(date)}`, ...off.map((x) => x.title), on.length ? t("todo.nOpen", { n: on.length }) : ""].filter(Boolean).join("\n")}>
              <span className="wd">{index === 0 ? t("todo.today") : weekdayName(date)}</span>
              <span className="d">{Number(date.slice(8))}</span>
              <span className="dots">
                {on.slice(0, 6).map((todo) => <i key={todo.id} data-k={areas.find((area) => area.id === todo.area)?.k} data-hour={todo.at ? true : undefined} />)}
                {on.length > 6 && <i />}
              </span>
              {off.length > 0 && <span className="off">{off[0].title}</span>}
            </button>
          );
        })}
      </div>

      {groups.has("late") && section("late", <h3>{t("todo.g.late")}<span className="count">{groups.get("late")!.length}</span></h3>, groups.get("late")!.sort(byDue), { late: true })}
      {dated.map((date) => {
        const off = offOn(daysOff, date);
        const busy = timedOn(events, date);
        return section(date, (
          <>
            <h3>{dayWord(date, today)}</h3>
            <span className="date">{md(date)} {weekdayName(date)}</span>
            {off.map((x) => <span className="ctx" key={x.title}><Icon name="off" />{x.title}</span>)}
            {busy.length > 0 && <span className="cal-n" title={busy.map((event) => `${localTime(event.start!)} ${event.title}`).join("\n")}><Icon name="cal" />{t("todo.events", { n: busy.length })}</span>}
          </>
        ), (groups.get(date) ?? []).sort(byHour), { today: date === today, empty: date === today ? t("todo.todayClear") : undefined });
      })}
      {groups.has("later") && section("later", <h3>{t("todo.g.afterTwoWeeks")}<span className="count">{groups.get("later")!.length}</span></h3>, groups.get("later")!.sort(byDue))}
      {groups.has("any") && section("any", <h3>{t("todo.g.someday")}<span className="count">{groups.get("any")!.length}</span></h3>, groups.get("any")!)}
    </div>
  );
}
