import { useEffect, useRef, useState } from "react";
import { intlLocale, t } from "../../i18n/index.ts";
import { ReadingChip } from "./agenda.tsx";
import { parse, inGrid, noticeItem, type Shown } from "./model.ts";
import { localTime } from "../../time.ts";

const MONTH_HEAD = 32, MONTH_ROW = 22;

/** A month as weeks of days: each day's events by name, as many as its box has room for, and how many more there
 * are. A day's number opens its week; an empty part of the day starts a new event on it. In a narrow page a day is
 * its number over a dot per colour, and the whole of it opens its week. */
export function MonthGrid({ days, month, today, events, known, canAdd, onOpen, onAdd, onDay }: {
  days: string[]; month: string; today: string; events: Shown[];
  known(day: string): boolean; canAdd(day: string): boolean; onOpen(event: Shown): void; onAdd(day: string): void; onDay(day: string): void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(3);
  const weeks = days.length / 7;
  useEffect(() => {
    const element = body.current;
    if (!element) return;
    const measure = () => setRoom(Math.max(2, Math.floor((element.clientHeight / weeks - MONTH_HEAD) / MONTH_ROW)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [weeks]);
  const label = (day: string, options: Intl.DateTimeFormatOptions) => parse(day).toLocaleDateString(intlLocale(), options);
  return (
    <div className="month-grid">
      <div className="mo-head">{days.slice(0, 7).map((day) => <span key={day}>{label(day, { weekday: "short" })}</span>)}</div>
      <div className="mo-body" ref={body}>
        {days.map((day) => {
          const todays = events.filter((event) => event.startDate <= day && event.endDate >= day);
          const fits = todays.length > room ? room - 1 : todays.length;
          const whole = label(day, { month: "short", day: "numeric" });
          return (
            <div key={day} className="mo-cell" data-today={day === today || undefined} data-past={day < today || undefined} data-other={!day.startsWith(month.slice(0, 7)) || undefined}
              data-weekend={parse(day).getDay() % 6 === 0 || undefined} data-unread={!known(day) || undefined} data-open={canAdd(day) || undefined}
              onClick={(click) => {
                if (click.target !== click.currentTarget) return;
                // In a narrow page (the dots are what shows) a day is one thing to tap.
                if (click.currentTarget.querySelector<HTMLElement>(".mo-dots")?.offsetParent) onDay(day);
                else if (canAdd(day)) onAdd(day);
              }}>
              <button type="button" className="mo-day" onClick={() => onDay(day)} aria-label={t("cal.openDay", { day: whole })}>{day.endsWith("-01") ? whole : parse(day).getDate()}</button>
              {todays.slice(0, fits).map((event) => event.reading ? <ReadingChip key={event.id} event={event} /> : inGrid(event) ? (
                <button type="button" key={event.id} className="mo-ev" data-k={event.k} data-declined={event.response === "declined" || undefined}
                  data-pending={event.pending || undefined} data-draft={event.draft || undefined} data-proposed={!!event.proposed || undefined} data-notice-item={noticeItem(event)} onClick={() => onOpen(event)}>
                  <span className="mark" data-k={event.k} /><time>{localTime(event.start!)}</time><span>{event.title}</span>
                </button>
              ) : (
                <button type="button" key={event.id} className="ev ev-chip" data-k={event.k} data-declined={event.response === "declined" || undefined}
                  data-pending={event.pending || undefined} data-draft={event.draft || undefined} data-proposed={!!event.proposed || undefined} data-notice-item={noticeItem(event)} onClick={() => onOpen(event)}>{event.title}</button>
              ))}
              {todays.length > fits && <button type="button" className="mo-more" onClick={() => onDay(day)}>{t("cal.more", { n: todays.length - fits })}</button>}
              <span className="mo-dots" aria-hidden="true">{[...new Set(todays.map((event) => event.k))].slice(0, 4).map((k) => <span key={k} className="mark" data-k={k} />)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
