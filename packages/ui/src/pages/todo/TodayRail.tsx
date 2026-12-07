/** Today beside the list: how much of today's work is done, the next deadline, and the hours left between calendar
 * events. On a phone it folds under today's heading, which then carries the progress. */
import { t } from "../../i18n/index.ts";
import { md, span, weekdayName } from "./days.ts";
import { localTime, pad2 } from "../../time.ts";
import { dueLabel, dueTime, ofToday, restOfToday, type Item } from "./model.ts";
import type { ViewProps } from "./parts.tsx";

/** Open work carried into today and work completed today, including tasks spanning several days. */
export function TodayProgress({ all, today, hideEmpty }: { all: Item[]; today: string; hideEmpty?: boolean }) {
  const todays = ofToday(all, today);
  if (hideEmpty && !todays.length) return null;
  const doneN = todays.filter((todo) => todo.done).length;
  const ring = 2 * Math.PI * 24;
  return (
    <span className="todo-progress">
      <svg viewBox="0 0 56 56" aria-hidden="true"><circle className="bg" cx="28" cy="28" r="24" /><circle className="fg" cx="28" cy="28" r="24" strokeDasharray={ring} strokeDashoffset={ring * (1 - (todays.length ? doneN / todays.length : 0))} transform="rotate(-90 28 28)" /></svg>
      <span>{t("todo.doneToday", { done: doneN, total: todays.length })}</span>
    </span>
  );
}

export function TodayRail({ open, all, today, now, areas, events, inHeading }: ViewProps & { inHeading?: boolean }) {
  const { next, nowMin, from, to, busy, frees, free, deadlines } = restOfToday(open, events, today, now);
  const height = Math.max(160, Math.min(320, (to - from) / 3));
  const y = (minute: number) => ((minute - from) / (to - from)) * height;
  const nextLeft = next ? (dueTime(next)! - now) / 60_000 : 0;

  return (
      <aside className="todo-rail" aria-label={t("todo.g.today")}>
        {!inHeading && <div className="todo-panel todo-panel-today">
          <h4>{t("todo.g.today")} · {md(today)} {weekdayName(today)}</h4>
          <TodayProgress all={all} today={today} />
        </div>}
        {next && (
          <div className="todo-panel" data-k={nextLeft <= 180 ? "now" : "warm"}>
            <h4>{t("todo.nextDeadline")}</h4>
            {!inHeading && <p className="todo-big">{t("todo.left", { span: span(nextLeft) })}</p>}
            <p className="todo-next-what">{dueLabel(next, today)} · {next.title}</p>
            {next.due === today && <p className="quiet">{t("todo.freeBefore", { span: span(free) })}</p>}
          </div>
        )}
        <div className="todo-panel todo-panel-tl">
          <h4>{t("todo.restOfToday")}<span>{t("todo.calAndDeadlines")}</span></h4>
          <div className="todo-tl" style={{ height }}>
            {Array.from({ length: Math.floor((to - from) / 120) + 1 }, (_, index) => from + index * 120).map((minute) => (
              <div className="hr" key={minute} style={{ top: y(minute) }}><span>{pad2(Math.floor(minute / 60) % 24)}:00</span></div>
            ))}
            {frees.filter(([a, b]) => b - a >= 30).map(([a, b]) => <div className="free" key={a} style={{ top: y(a) + 1, height: y(b) - y(a) - 3 }}>{t("todo.free", { span: span(b - a) })}</div>)}
            {busy.map(({ event, a, b }) => <div className="ev" key={event.id} data-k={event.k} style={{ top: y(a), height: Math.max(14, y(b) - y(a) - 2) }}>{localTime(event.start!)} {event.title}</div>)}
            {deadlines.map(({ todo, minute }) => <div className="dl" key={todo.id} data-k={areas.find((area) => area.id === todo.area)?.k ?? "gray"} style={{ top: y(minute) }}><span>{todo.at} {todo.title}</span></div>)}
            <div className="now-line" style={{ top: y(nowMin) }} />
          </div>
        </div>
      </aside>
  );
}
