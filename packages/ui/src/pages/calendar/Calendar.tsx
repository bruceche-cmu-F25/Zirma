/** The calendar page: today's agenda, a week of hours, or a month of days.
 *
 * The page puts its pieces together; each is beside it: the stretch of days shown (`usePeriod`), the events to
 * draw (`useEvents`), what is open over the page (`useEventCards`), dragging out a new event (`useStretch`) and
 * carrying one elsewhere (`useCarry`), and the views themselves (`WeekGrid`, `MonthGrid`, `agenda`).
 */
import type { Proposal } from "@zirma/protocol";
import type { CalendarSnapshot } from "@zirma/module-calendar/types";
import { SourceBar } from "../../shell/SourceBar.tsx";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { PHONE, useMedia } from "../../shell/layout.ts";
import { TodayAgenda, WeekAgenda } from "./agenda.tsx";
import { CalendarBar } from "./CalendarBar.tsx";
import { CalendarPicker } from "./CalendarPicker.tsx";
import { DeleteAsk, EventCard, EventEditor } from "./cards.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { addDays, shownEvents, targetsOf, timelineOf } from "./model.ts";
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
import { useNow } from "../../shell/useNow.ts";
import "./calendar.css";

export function Calendar({ snapshot, line, proposals }: { snapshot: CalendarSnapshot | undefined; line?: PageLine; proposals?: readonly Proposal[] }) {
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
  const cards = useEventCards({ events: events.all, targets, connected: sources.length > 0, inRange });
  const { draft, picked, removing } = cards;

  const { shown, draftK } = shownEvents(events.all, { draft, targets, hidden, first, last });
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
            : picked && <EventCard event={picked} proposal={events.proposalFor(picked)} onClose={cards.closePicked}
                onSay={line && changeable ? () => { cards.closePicked(); sayAbout(api, line, picked, today, events.sent); } : undefined}
                onEdit={changeable ? () => cards.edit(picked) : undefined} onDelete={changeable ? () => cards.askDelete(picked) : undefined} />}
        </Pop>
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
