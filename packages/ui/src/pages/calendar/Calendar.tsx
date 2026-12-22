/** The calendar page: today's agenda, a week of hours, or a month of days.
 *
 * The page puts its pieces together; each is beside it: the stretch of days shown (`usePeriod`), the events to
 * draw (`useEvents`), what is open over the page (`useEventCards`), dragging out a new event (`useStretch`) and
 * carrying one elsewhere (`useCarry`), and the views themselves (`WeekGrid`, `MonthGrid`, `agenda`).
 */
import { useMemo } from "react";
import type { CoreEvent, Proposal, Run } from "@zirma/protocol";
import type { CalendarSnapshot } from "@zirma/module-calendar/types";
import type { TodoSnapshot } from "@zirma/module-todo/types";
import { SourceBar } from "../../shell/SourceBar.tsx";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { PHONE, useMedia } from "../../shell/layout.ts";
import { TodayAgenda, WeekAgenda } from "./agenda.tsx";
import { CalendarBar } from "./CalendarBar.tsx";
import { CalendarPicker } from "./CalendarPicker.tsx";
import { DeleteAsk, EventCard, EventEditor } from "./cards.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { addDays, readingLines, shownEvents, targetsOf, timelineOf } from "./model.ts";
import { localDate } from "../../time.ts";
import { MonthGrid } from "./MonthGrid.tsx";
import { sayAbout } from "./say.ts";
import { useCarry } from "./useCarry.ts";
import { useEventCards } from "./useEventCards.ts";
import { useEvents } from "./useEvents.ts";
import { useHiddenCalendars } from "./useHiddenCalendars.ts";
import { usePeriod } from "./usePeriod.ts";
import { useStretch } from "./useStretch.ts";
import { WeekGrid } from "./WeekGrid.tsx";
import { useClient } from "../../client.tsx";
import { slipFor } from "../../shell/said.ts";
import { useSaidLine } from "../../shell/useSaid.ts";
import { useNow } from "../../shell/useNow.ts";
import "./calendar.css";

const NONE: never[] = [], NO_RECEIPTS = {};

export function Calendar({ snapshot, line, proposals = NONE, runs = NONE, receipts = NO_RECEIPTS, todos }: {
  snapshot: CalendarSnapshot | undefined; line?: PageLine; proposals?: readonly Proposal[];
  /** What Zirma is doing and the todos, to follow the lines typed under the page. */
  runs?: readonly Run[]; receipts?: Readonly<Record<string, CoreEvent[]>>; todos?: TodoSnapshot;
}) {
  const api = useClient();
  const today = snapshot?.today ?? localDate(new Date());
  const phone = useMedia(PHONE);
  const now = useNow(60_000);
  const sources = snapshot?.sources ?? [];
  const calendarCount = sources.reduce((sum, source) => sum + source.calendars.length, 0);
  const targets = targetsOf(sources);
  /** The days the mirror holds: an event outside them would not be seen again here. */
  const range = { from: snapshot?.from ?? addDays(today, -7), to: snapshot?.to ?? addDays(today, 35) };
  const inRange = (day: string) => day >= range.from && day <= range.to;

  const period = usePeriod(today);
  const { view, visible, first, last } = period;
  const outside = first > range.to || last < range.from;
  const { hidden, toggle } = useHiddenCalendars();
  const events = useEvents(snapshot, proposals);
  // What is typed in the line is put down at once, at the top of today, and Zirma reads it (one-line.md 2.8). Before a
  // calendar is connected the words are Zirma's, as anywhere. A todo list that is not one (its module's trouble) is
  // left alone: the calendar draws without it.
  const list = sources.length > 0 && Array.isArray(todos?.todos) ? todos.todos : undefined;
  const said = useSaidLine({ line: list ? line : undefined, runs, proposals, receipts, todos: list ?? NONE, calendar: snapshot, today: todos?.today ?? today, away: true });
  const reading = useMemo(() => readingLines(runs, list ?? NONE, said.reading, today), [runs, list, said.reading, today]);
  const cards = useEventCards({ events: events.all, targets, connected: sources.length > 0, inRange });
  const { draft, picked, removing } = cards;

  const { shown: drawn, draftK } = shownEvents(events.all, { draft, targets, hidden, first, last });
  const todayShown = visible.includes(today);
  const shown = todayShown ? [...reading, ...drawn] : drawn;
  /** Today alone, as hours: a phone's day view. */
  const dayGrid = phone && view === "today" && !outside && (sources.length > 0 || shown.length > 0);
  const timeline = timelineOf(shown, { single: dayGrid, first, last, now });
  const stretch = useStretch({ from: timeline.from, to: timeline.to, canPlace: cards.canPlace, place: cards.place });
  const carry = useCarry({ visible, inRange, events });

  /** From the button, or a day of the list: the coming hour today, nine on another day. */
  const add = (day?: string) => {
    const on = day ?? (today >= first && today <= last ? today : view === "month" && inRange(period.month) ? period.month : visible.find(inRange) ?? today);
    const at = on === today ? Math.min(23, new Date().getHours() + 1) * 60 : 9 * 60;
    cards.place(on, at, at + 60);
  };
  const changeable = !!picked && picked.editable && !picked.pending;

  return (
    <section className="calendar" aria-label={t("page.calendar")}>
      <SourceBar module="calendar" mark="google-calendar" sources={sources} notConnected={t("src.notConnected.cal")}>
        {calendarCount > 1 && <CalendarPicker sources={sources} hidden={hidden} onToggle={toggle} />}
      </SourceBar>
      <CalendarBar period={period} today={today} line={line} add={sources.length > 0 ? { disabled: outside || !!draft?.event, onAdd: () => add() } : undefined} />
      {cards.noWrite && <p className="cal-note"><span>{t("cal.noWrite")}</span><a href="#p=core.settings">{t("cal.noWrite.go")}</a></p>}
      {carry.error && <p className="cal-note" role="alert"><span>{carry.error}</span></p>}
      {(removing || draft || picked) && (
        <Pop onClose={cards.close}>
          {removing ? <DeleteAsk event={removing} onClose={cards.closeRemoving} onDeleted={(change) => { events.sent(change); cards.closePicked(); }} />
            : draft ? <EventEditor draft={draft} targets={targets} k={draftK} range={range} onChange={cards.setDraft} onClose={() => cards.setDraft(null)} onSaved={events.sent}
                onDelete={draft.event ? () => cards.askDelete(draft.event!) : undefined} />
            : picked && <EventCard event={picked} proposal={events.proposalFor(picked)} slip={slipFor(said, picked.proposed?.id)} onClose={cards.closePicked}
                onSay={line && changeable ? () => { cards.closePicked(); sayAbout(api, line, picked, today, events.sent); } : undefined}
                onEdit={changeable ? () => cards.edit(picked) : undefined} onDelete={changeable ? () => cards.askDelete(picked) : undefined} />}
        </Pop>
      )}

      {/* Where today is not drawn, or is only dots (a month in a narrow page), the words being read are said here. */}
      {reading.length > 0 && (!todayShown || view === "month") && (
        <p className="cal-note cal-reading" data-away={!todayShown || undefined}>
          {reading.map((one) => <span key={one.id}>{one.title} <span className="working-label" role="status">{t("todo.reading")}</span></span>)}
        </p>
      )}
      {view === "today" && !dayGrid && shown.length > 0 && <TodayAgenda events={shown} today={today} now={now} onOpen={cards.open} />}
      {view === "month" && sources.length > 0 && !visible.every(inRange) && <p className="cal-note quiet">{t("cal.unread")}</p>}
      {view === "month" && (
        <MonthGrid days={period.monthDays} month={period.month} today={today} events={shown} known={inRange} canAdd={cards.canPlace}
          onOpen={cards.open} onAdd={add} onDay={(day) => period.show("week", day)} />
      )}
      {(view === "week" || dayGrid) && (
        <WeekGrid period={period} single={dayGrid} today={today} now={now} timeline={timeline} empty={shown.length === 0}
          canPlace={cards.canPlace} stretch={stretch} carry={carry} onOpen={cards.open} />
      )}
      {view === "week" && <WeekAgenda days={period.days} events={shown} today={today} canPlace={cards.canPlace} onAdd={add} onOpen={cards.open} />}
      {!dayGrid && sources.length > 0 && view !== "month" && shown.length === 0 && <p className="quiet empty-list">{t(outside ? "cal.outside" : view === "today" ? "cal.emptyToday" : "cal.empty")}</p>}
    </section>
  );
}
