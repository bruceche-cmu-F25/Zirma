/** Days as columns of hours: the week, or today alone on a phone. All 24 hours are there to scroll through, and the
 * page opens on the working day. Events sit at their hours, side by side when they overlap; the ones without hours
 * (all day, across midnight) are in a row above. An empty hour starts a new event (useStretch), and an event made in
 * Zirma can be carried elsewhere (useCarry). */
import { useLayoutEffect, useRef } from "react";
import { t } from "../../i18n/index.ts";
import { ReadingChip, timeOnDay } from "./agenda.tsx";
import { HOUR, clock, dayLabel, lanes, movable, noticeItem, parse, same, type Shown, type Timeline } from "./model.ts";
import { localTime, pad2 } from "../../time.ts";
import type { Carry } from "./useCarry.ts";
import type { Period } from "./usePeriod.ts";
import type { Stretch } from "./useStretch.ts";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** Left above the hour the page opens on, so its label is whole. */
const LABEL = 8;
const top = (minute: number) => minute / 60 * HOUR;
const weekend = (day: string) => parse(day).getDay() % 6 === 0 || undefined;
const eventKey = (event: Shown) => `${event.account}|${event.id}`;
const lengthOf = (event: Shown) => Date.parse(event.end!) - Date.parse(event.start!);

export function WeekGrid({ period, single, today, now, timeline, empty, canPlace, stretch, carry, onOpen }: {
  period: Pick<Period, "view" | "days" | "visible">;
  /** One day only (today, on a phone): events that cross midnight are drawn for the hours they cover. */
  single: boolean;
  today: string; now: number; timeline: Timeline;
  /** Nothing is on the page. */
  empty: boolean;
  canPlace(day: string): boolean;
  stretch: Stretch; carry: Carry;
  onOpen(event: Shown): void;
}) {
  const { view, days, visible } = period;
  const { timed, banner, opens, startMinute, endMinute } = timeline;
  const scroller = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null);
  // Opened on its first hour, or an hour before now when now would be out of sight from there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when other days are opened; an event added, moved or typed does not scroll the page
  useLayoutEffect(() => {
    const grid = scroller.current;
    if (!grid) return;
    const open = () => {
      if (!grid.clientHeight) return false;
      // The space at its foot is kept clear of what floats over the page (the phone's dock).
      const fits = (grid.clientHeight - (head.current?.offsetHeight ?? 0) - Number.parseFloat(getComputedStyle(grid).paddingBottom)) / HOUR;
      const hour = new Date().getHours();
      const at = visible.includes(today) && (hour < opens || hour + 1 > opens + fits) ? hour - 1 : opens;
      grid.scrollTop = at * HOUR - LABEL;
      return true;
    };
    if (open()) return;
    // A narrow page shows the list instead (calendar.css): the grid is opened once there is room for it.
    const room = new ResizeObserver(() => { if (open()) room.disconnect(); });
    room.observe(grid);
    return () => room.disconnect();
  }, [visible[0], single]);

  const nowDate = new Date(now);
  const nowTop = top(nowDate.getHours() * 60 + nowDate.getMinutes());
  const chipProps = (event: Shown) => ({
    "data-k": event.k, "data-declined": event.response === "declined" || undefined, "data-pending": event.pending || undefined,
    "data-draft": event.draft || undefined, "data-proposed": !!event.proposed || undefined, "data-notice-item": noticeItem(event),
  });

  return (
    <div className="week-grid" data-single-day={single || undefined} ref={scroller}>
      <div className="wk-top" ref={head}>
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
      <div className="wk-body" style={{ height: 24 * HOUR }}>
        <div className="wk-gutter">{HOURS.map((hour) => <div key={hour}>{pad2(hour)}:00</div>)}</div>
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
            {day === today && <div className="wk-now" style={{ top: nowTop }} />}
          </div>
        ))}
      </div>
    </div>
  );
}
