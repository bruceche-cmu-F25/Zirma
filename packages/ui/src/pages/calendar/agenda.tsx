/** Events as a list: today's, and a week's days one under another. */
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { dayLabel, inGrid, noticeItem, type Shown } from "./model.ts";
import { localTime } from "../../time.ts";

/** Words typed in the line under the page, at the top of today while Zirma reads them (one-line.md 2.8). Not a button:
 * there is nothing to open yet. */
export const ReadingChip = ({ event }: { event: Shown }) => (
  <div className="cal-reads" title={event.title}><span>{event.title}</span><small className="working-label" role="status">{t("todo.reading")}</small></div>
);

function AgendaEvent({ event, time, past, status, onOpen }: {
  event: Shown; time: string; past?: boolean; status?: "current" | "next"; onOpen(event: Shown): void;
}) {
  return (
    <button type="button" className="agenda-ev" data-k={event.k} data-declined={event.response === "declined" || undefined}
      data-pending={event.pending || undefined} data-draft={event.draft || undefined} data-proposed={!!event.proposed || undefined}
      data-notice-item={noticeItem(event)} data-past={past || undefined} data-status={status} onClick={() => onOpen(event)}>
      <span className="mark" data-k={event.k} /><time>{time}</time>
      <span className="agenda-title">{event.title}</span>
      {status && <small className="agenda-status">{t(`cal.status.${status}`)}</small>}
    </button>
  );
}

export function timeOnDay(event: Shown, day: string) {
  if (event.allDay || !event.start || !event.end) return t("cal.allDay");
  const start = event.startDate < day ? "00:00" : localTime(event.start);
  const end = event.endDate > day || localTime(event.end) === "00:00" ? "24:00" : localTime(event.end);
  return `${start}–${end}`;
}

export function TodayAgenda({ events, today, now, onOpen }: { events: Shown[]; today: string; now: number; onOpen(event: Shown): void }) {
  const sorted = events.filter((event) => !event.reading).sort((a, b) => Number(b.allDay) - Number(a.allDay)
    || (a.start && b.start ? Date.parse(a.start) - Date.parse(b.start) : a.title.localeCompare(b.title)));
  const scheduled = sorted.filter((event) => !event.allDay && event.start && event.end && event.response !== "declined" && !event.draft && !event.proposed);
  const current = new Set(scheduled.filter((event) => Date.parse(event.start!) <= now && now < Date.parse(event.end!)));
  const next = current.size === 0 ? scheduled.find((event) => Date.parse(event.start!) > now) : undefined;
  return (
    <ol className="agenda agenda-today">
      {events.filter((event) => event.reading).map((event) => <li key={event.id}><ReadingChip event={event} /></li>)}
      {sorted.map((event) => {
        return (
          <li key={`${event.account}|${event.id}`}>
            <AgendaEvent event={event} time={timeOnDay(event, today)} past={!event.draft && !!event.end && Date.parse(event.end) <= now}
              status={current.has(event) ? "current" : event === next ? "next" : undefined} onOpen={onOpen} />
          </li>
        );
      })}
    </ol>
  );
}

/** Narrow screens: the week as a list of days. */
export function WeekAgenda({ days, events, today, canPlace, onAdd, onOpen }: {
  days: string[]; events: Shown[]; today: string;
  canPlace(day: string): boolean; onAdd(day: string): void; onOpen(event: Shown): void;
}) {
  return (
    <ol className="agenda">
      {days.map((day) => {
        const todays = events.filter((event) => event.startDate <= day && event.endDate >= day);
        return (
          <li key={day} data-today={day === today || undefined}>
            <h3>
              {dayLabel(day, { weekday: "short", month: "short", day: "numeric" })}
              {canPlace(day) && <button type="button" className="icon-btn" onClick={() => onAdd(day)} aria-label={t("cal.addOn", { day: dayLabel(day, { month: "short", day: "numeric" }) })}><Icon name="plus" /></button>}
            </h3>
            {todays.length === 0 ? <p className="quiet small">—</p> : todays.map((event) => event.reading ? <ReadingChip key={event.id} event={event} /> : (
              <AgendaEvent key={`${event.account}|${event.id}`} event={event} time={inGrid(event) ? localTime(event.start!) : t("cal.allDay")} onOpen={onOpen} />
            ))}
          </li>
        );
      })}
    </ol>
  );
}
