/** Days as columns of hours: the week, or today alone on a phone. Events sit at their hours, side by side when they
 * overlap; the ones without hours (all day, across midnight) are in a row above. An empty hour starts a new event
 * (useStretch), and an event made in Zirma can be carried elsewhere (useCarry). */
import { useEffect, useRef } from "react";
import { t } from "../../i18n/index.ts";
import { ReadingChip, timeOnDay } from "./agenda.tsx";
import { HOUR, clock, dayLabel, lanes, mondayOf, movable, noticeItem, parse, same, type Shown, type Timeline } from "./model.ts";
import { localTime, pad2 } from "../../time.ts";
import type { Carry } from "./useCarry.ts";
import type { Period } from "./usePeriod.ts";
import type { Stretch } from "./useStretch.ts";

const weekend = (day: string) => parse(day).getDay() % 6 === 0 || undefined;
const eventKey = (event: Shown) => `${event.account}|${event.id}`;
const lengthOf = (event: Shown) => Date.parse(event.end!) - Date.parse(event.start!);

export function WeekGrid({ period, single, today, now, timeline, empty, canPlace, stretch, carry, onOpen }: {
  period: Pick<Period, "view" | "week" | "days" | "visible">;
  /** One day only (today, on a phone): events that cross midnight are drawn for the hours they cover. */
  single: boolean;
  today: string; now: number; timeline: Timeline;
  /** Nothing is on the page. */
  empty: boolean;
  canPlace(day: string): boolean;
  stretch: Stretch; carry: Carry;
  onOpen(event: Shown): void;
}) {
  const { view, week, days, visible } = period;
  const { timed, banner, from, hours, startMinute, endMinute } = timeline;
  const scroller = useRef<HTMLDivElement>(null);
  // Open on the morning, or on now when it is later.
  useEffect(() => {
    const at = single || week === mondayOf(today) ? Math.max(from, new Date().getHours() - 1) : Math.max(from, 8);
    if (scroller.current) scroller.current.scrollTop = (at - from) * HOUR;
  }, [week, from, today, view, single]);

  const top = (minute: number) => (minute - from * 60) / 60 * HOUR;
  const nowDate = new Date(now);
  const nowTop = top(nowDate.getHours() * 60 + nowDate.getMinutes());
  const chipProps = (event: Shown) => ({
    "data-k": event.k, "data-declined": event.response === "declined" || undefined, "data-pending": event.pending || undefined,
    "data-draft": event.draft || undefined, "data-proposed": !!event.proposed || undefined, "data-notice-item": noticeItem(event),
  });

  return (
    <div className="week-grid" data-single-day={single || undefined} ref={scroller}>
      <div className="wk-top">
        {view === "week" && <div className="wk-head">
          <span />
          {days.map((day) => (
            <div key={day} className="wk-day" data-today={day === today || undefined} data-weekend={weekend(day)}>
              {dayLabel(day, { weekday: "short" })}<b>{parse(day).getDate()}</b>
            </div>
          ))}
        </div>}
        {single && empty && <p className="cal-note quiet">{t("cal.emptyToday")}</p>}
        {banner.length > 0 && (
          <div className="wk-allday">
            <span>{t("cal.allDay")}</span>
            {visible.map((day) => (
              <div key={day}>
                {banner.filter((event) => event.startDate <= day && event.endDate >= day).map((event) => event.reading ? <ReadingChip key={event.id} event={event} /> : (
                  <button type="button" key={eventKey(event)} className="ev ev-chip" {...chipProps(event)} onClick={() => onOpen(event)}>{event.title}</button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="wk-body" style={{ height: hours.length * HOUR }}>
        <div className="wk-gutter">{hours.map((hour) => <div key={hour}>{pad2(hour)}:00</div>)}</div>
        {visible.map((day) => (
          <div key={day} className="wk-col" data-today={day === today || undefined} data-weekend={weekend(day)}
            data-open={canPlace(day) || undefined} {...stretch.column(day)}>
            {lanes(single ? timed : timed.filter((event) => event.startDate === day)).map(({ event, lane, of }) => {
              const start = startMinute(event), end = endMinute(event);
              const length = single ? end - start : lengthOf(event) / 60_000;
              const time = single || event.draft ? timeOnDay(event, day) : localTime(event.start!);
              return (
                <button type="button" key={eventKey(event)} className="ev" {...chipProps(event)} data-past={(!event.draft && Date.parse(event.end!) < now) || undefined}
                  data-movable={movable(event) || undefined} data-carried={(carry.now && same(carry.now.event, event)) || undefined} {...carry.handle(event)}
                  title={event.pending ? t("cal.pending") : undefined} onClick={() => { if (!carry.endedHere()) onOpen(event); }}
                  style={{ top: top(start), height: Math.max(18, length / 60 * HOUR - 2), left: `calc(${(lane / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 4px)` }}>
                  {event.title}<small>{time}{!event.draft && event.location && ` · ${event.location}`}</small>
                </button>
              );
            })}
            {carry.now?.day === day && (
              <div className="ev ev-carry" data-k={carry.now.event.k} data-proposed={!!carry.now.event.proposed || undefined}
                style={{ top: top(carry.now.start), height: Math.max(18, lengthOf(carry.now.event) / 3_600_000 * HOUR - 2), left: 2, right: 2 }}>
                {carry.now.event.title}<small>{clock(carry.now.start)}–{clock(carry.now.start + lengthOf(carry.now.event) / 60_000)}</small>
              </div>
            )}
            {stretch.now?.day === day && (
              <div className="ev ev-stretch" style={{ top: top(stretch.now.from), height: Math.max(10, (stretch.now.to - stretch.now.from) / 60 * HOUR - 2), left: 2, right: 2 }}>
                <small>{clock(stretch.now.from)}–{clock(stretch.now.to)}</small>
              </div>
            )}
            {day === today && nowTop >= 0 && nowTop <= hours.length * HOUR && <div className="wk-now" style={{ top: nowTop }} />}
          </div>
        ))}
      </div>
    </div>
  );
}
