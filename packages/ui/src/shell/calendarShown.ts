/** The calendar's events as they are shown: the mirror's, with what is on its way to Google laid over them. Kept
 * here, outside the calendar's page, because another page says the same of an hour (the todo page: what a proposed
 * event runs into, docs/design/one-line.md 2.4), and the two must never disagree. No React here. */
import type { CalendarEvent, CalendarPending, CalendarSource, CalendarWhen } from "@zirma/module-calendar/types";
import { localDate } from "../time.ts";

export const same = (a: Pick<CalendarEvent, "account" | "id">, b: Pick<CalendarEvent, "account" | "id">) => a.account === b.account && a.id === b.id;

/** An event as the page draws it: one of the mirror's, one on its way to Google, the one being typed, or
 * words typed in the line under the page that Zirma is still reading (`reading`: at the top of today). */
export type Shown = CalendarEvent & { pending?: boolean; draft?: boolean; reading?: boolean; proposed?: { id: string; step: number; steps: number } };

/** When an event is, as the fields of an event. */
export const whenFields = (when: CalendarWhen) => "date" in when
  ? { allDay: true, startDate: when.date, endDate: when.endDate, start: undefined, end: undefined }
  : { allDay: false, start: when.start, end: when.end, startDate: localDate(new Date(when.start)), endDate: localDate(new Date(Math.max(Date.parse(when.start), Date.parse(when.end) - 1))) };

/** The mirror's events with the changes Google has not answered yet laid over them. */
export function withPending(events: readonly CalendarEvent[], pending: readonly CalendarPending[], sources: readonly CalendarSource[]): readonly Shown[] {
  if (!pending.length) return events;
  const shown: Shown[] = [...events];
  for (const change of pending) {
    if (change.removed) { const at = shown.findIndex((event) => same(event, change)); if (at >= 0) shown.splice(at, 1); continue; }
    const fields = {
      ...(change.title !== undefined ? { title: change.title } : {}), ...(change.location !== undefined ? { location: change.location || undefined } : {}),
      ...(change.when ? whenFields(change.when) : {}), ...(change.k ? { k: change.k } : {}), pending: true,
    };
    const index = shown.findIndex((event) => same(event, change));
    if (index >= 0) shown[index] = { ...shown[index], ...fields };
    else if (change.added && change.when) {
      const calendar = sources.find((source) => source.account === change.account)?.calendars.find((candidate) => candidate.id === change.calendarId);
      shown.push({ id: change.id, account: change.account, calendarId: change.calendarId, calendar: calendar?.name ?? "", title: "", attendees: 0, k: calendar?.k ?? "gray", editable: false, invited: false, ...whenFields(change.when), ...fields });
    }
  }
  return shown;
}
