/** The calendar page's words: days and hours as text, an event as the page draws it, the event being typed, and how
 * events sit side by side. No React here. */
import type { Proposal } from "@zirma/protocol";
import type { CalendarEvent, CalendarPending, CalendarSource, CalendarWhen } from "@zirma/module-calendar/types";
import { intlLocale, t } from "../../i18n/index.ts";

export const HOUR = 48;
export const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const parse = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (day: string, n: number) => { const date = parse(day); date.setDate(date.getDate() + n); return ymd(date); };
/** Weeks start on Monday. */
export const mondayOf = (day: string) => addDays(day, -((parse(day).getDay() + 6) % 7));
export const firstOf = (day: string) => `${day.slice(0, 8)}01`;
export const addMonths = (first: string, n: number) => { const date = parse(first); return ymd(new Date(date.getFullYear(), date.getMonth() + n, 1)); };
export const hhmm = (iso: string) => { const date = new Date(iso); return `${pad(date.getHours())}:${pad(date.getMinutes())}`; };
export const minutesOf = (iso: string) => { const date = new Date(iso); return date.getHours() * 60 + date.getMinutes(); };
export const key = (event: Pick<CalendarEvent, "account" | "calendarId">) => `${event.account}|${event.calendarId}`;
export const same = (a: Pick<CalendarEvent, "account" | "id">, b: Pick<CalendarEvent, "account" | "id">) => a.account === b.account && a.id === b.id;
export const clock = (minutes: number) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
export const minutesIn = (time: string) => { const [h, m] = time.split(":").map(Number); return h * 60 + m; };
export const dayDiff = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
export const instant = (day: string, time: string) => { const date = parse(day); date.setHours(0, minutesIn(time)); return date; };

/** An event as the page draws it: one of the mirror's, one on its way to Google, or the one being typed. */
export type Shown = CalendarEvent & { pending?: boolean; draft?: boolean; proposed?: { id: string; step: number; steps: number } };

/** What Zirma proposes to add or move, drawn where it would land: an open proposal's calendar steps as events of
 * their own, dashed until the user says yes (on the event itself, or in the inbox). */
export function proposedEvents(proposals: readonly Proposal[], sources: CalendarSource[]): Shown[] {
  return proposals.flatMap((proposal) => proposal.state !== "open" || proposal.stale || proposal.revising ? [] : proposal.steps.flatMap((step, n): Shown[] => {
    if (step.op !== "calendar.add" && step.op !== "calendar.move") return [];
    const input = step.input as { account?: string; calendarId?: string; calendar?: string; title?: string; when?: CalendarWhen };
    if (!input?.account || !input.calendarId || !input.title || !input.when) return [];
    const calendar = sources.find((source) => source.account === input.account)?.calendars.find((candidate) => candidate.id === input.calendarId);
    return [{
      id: `proposal:${proposal.id}:${n}`, account: input.account, calendarId: input.calendarId, calendar: input.calendar ?? calendar?.name ?? "", title: input.title,
      attendees: 0, k: calendar?.k ?? "gray", editable: false, invited: false, ...whenFields(input.when), proposed: { id: proposal.id, step: n, steps: proposal.steps.length },
    }];
  }));
}

/** When an event is, as the fields of an event. */
export const whenFields = (when: CalendarWhen) => "date" in when
  ? { allDay: true, startDate: when.date, endDate: when.endDate, start: undefined, end: undefined }
  : { allDay: false, start: when.start, end: when.end, startDate: ymd(new Date(when.start)), endDate: ymd(new Date(Math.max(Date.parse(when.start), Date.parse(when.end) - 1))) };

/** The mirror's events with the changes Google has not answered yet laid over them. */
export function withPending(events: CalendarEvent[], pending: CalendarPending[], sources: CalendarSource[]): Shown[] {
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

/** An event being typed: a new one, or one of the user's being changed. Times are the fields' own text. */
export interface Draft {
  event?: CalendarEvent;
  account: string;
  calendarId: string;
  title: string;
  allDay: boolean;
  /** The first day; `endDate` is the last day of a whole-day event. */
  date: string;
  endDate: string;
  start: string;
  end: string;
  /** The days a timed event runs past its first, when that is more than an end after midnight (rare; kept as it is). */
  span: number;
  location: string;
  /** Null while an event's notes have not been read: then they are left alone. `notesWere`: as they were read. */
  notes: string | null;
  notesWere: string;
}

export function draftOf(event: CalendarEvent): Draft {
  const timed = !event.allDay && !!event.start;
  const start = timed ? hhmm(event.start!) : "09:00", end = timed ? hhmm(event.end!) : "10:00";
  const days = timed ? dayDiff(event.startDate, ymd(new Date(event.end!))) : 0;
  return {
    event, account: event.account, calendarId: event.calendarId, title: event.title, allDay: !timed, date: event.startDate, endDate: event.endDate,
    start, end, span: days === 1 && end <= start ? 0 : days, location: event.location ?? "", notes: null, notesWere: "",
  };
}

/** Null while the fields do not make an event (a time half typed). An end at or before the start is the next day's. */
export function draftWhen(draft: Draft): CalendarWhen | null {
  if (!draft.date) return null;
  if (draft.allDay) return { date: draft.date, endDate: draft.endDate >= draft.date ? draft.endDate : draft.date };
  if (!/^\d\d:\d\d$/.test(draft.start) || !/^\d\d:\d\d$/.test(draft.end)) return null;
  const start = instant(draft.date, draft.start), end = instant(addDays(draft.date, draft.span || (draft.end <= draft.start ? 1 : 0)), draft.end);
  return end > start ? { start: start.toISOString(), end: end.toISOString() } : null;
}

export const eventWhen = (event: CalendarEvent): CalendarWhen => event.allDay || !event.start ? { date: event.startDate, endDate: event.endDate } : { start: event.start, end: event.end! };
export const sameWhen = (a: CalendarWhen, b: CalendarWhen) => "date" in a
  ? "date" in b && a.date === b.date && a.endDate === b.endDate
  : !("date" in b) && Date.parse(a.start) === Date.parse(b.start) && Date.parse(a.end) === Date.parse(b.end);

/** A calendar the user may add to. */
export interface Target { account: string; id: string; name: string; k: string }

/** An event that can be picked up and put down at another time on the week's grid: one made here in Zirma (by the
 * user or by Zirma: its id says so, modules/calendar newEventId), or one Zirma proposes and the user has not
 * answered yet; with a time, within one day, and settled. One that came from Google keeps to its editor, where
 * moving it says who will be told. */
export const movable = (event: Shown) => !event.pending && !event.draft && !event.allDay && !!event.start && !!event.end && event.startDate === event.endDate
  && (!!event.proposed || (event.editable && !event.recurring && event.attendees <= 1 && /^(isocline|alfred)/.test(event.id.slice(event.calendarId.length + 1))));
/** In the grid: a timed event within one day. The rest (all-day, across midnight) go in the row above it. */
export const inGrid = (event: CalendarEvent) => !event.allDay && !!event.start && event.startDate === event.endDate;

/** Side by side when they overlap: each event's lane and how many lanes its cluster needs. */
export function lanes<E extends CalendarEvent>(events: E[]): Array<{ event: E; lane: number; of: number }> {
  const sorted = [...events].sort((a, b) => a.start!.localeCompare(b.start!) || b.end!.localeCompare(a.end!));
  const placed: Array<{ event: E; lane: number; of: number }> = [];
  let cluster: typeof placed = [], ends: string[] = [], clusterEnd = "";
  const close = () => { for (const item of cluster) item.of = ends.length; cluster = []; ends = []; };
  for (const event of sorted) {
    if (cluster.length && event.start! >= clusterEnd) close();
    let lane = ends.findIndex((end) => end <= event.start!);
    if (lane < 0) { lane = ends.length; ends.push(event.end!); } else ends[lane] = event.end!;
    clusterEnd = cluster.length ? (event.end! > clusterEnd ? event.end! : clusterEnd) : event.end!;
    const item = { event, lane, of: 1 };
    cluster.push(item);
    placed.push(item);
  }
  close();
  return placed;
}

export const whenText = (event: CalendarEvent) => event.allDay || !event.start
  ? `${event.startDate}${event.endDate !== event.startDate ? ` – ${event.endDate}` : ""} · ${t("cal.allDay")}`
  : `${parse(event.startDate).toLocaleDateString(intlLocale(), { weekday: "short", month: "short", day: "numeric" })} ${hhmm(event.start)} – ${hhmm(event.end!)}`;

export const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) => parse(day).toLocaleDateString(intlLocale(), options);

/** Where a new event may go: the calendars the user may change, their main one first. */
export const targetsOf = (sources: CalendarSource[]): Target[] => sources.flatMap((source) => source.canWrite
  ? source.calendars.filter((calendar) => calendar.writable).map((calendar) => ({ account: source.account, id: calendar.id, name: calendar.name, k: calendar.k })) : []);

/** The events to draw between two days: the event being typed in place of the one it changes (or as one more), and
 * none of a calendar the user has hidden. In the order the page reads them. */
export function shownEvents(events: Shown[], { draft, targets, hidden, first, last }: {
  draft: Draft | null; targets: Target[]; hidden: ReadonlySet<string>; first: string; last: string;
}): { shown: Shown[]; draftK: string } {
  const when = draft ? draftWhen(draft) : null;
  const target = draft && targets.find((one) => one.account === draft.account && one.id === draft.calendarId);
  const draftK = draft?.event?.k ?? target?.k ?? "gray";
  const drawn: Shown[] = draft && when
    ? [...events.filter((event) => !draft.event || !same(event, draft.event)), {
        ...(draft.event ?? { id: "draft", account: draft.account, calendarId: draft.calendarId, calendar: target?.name ?? "", attendees: 0, k: draftK, editable: false, invited: false }),
        title: draft.title.trim() || t("cal.newEvent"), location: draft.location.trim() || undefined, ...whenFields(when), draft: true,
      }]
    : events;
  const shown = drawn.filter((event) => (event.draft || event.proposed || !hidden.has(key(event))) && event.endDate >= first && event.startDate <= last)
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || Number(inGrid(a)) - Number(inGrid(b)) || (a.start ?? "").localeCompare(b.start ?? ""));
  return { shown, draftK };
}

/** The hours drawn, and which events sit in them. */
export interface Timeline {
  /** Events with a place among the hours, and those in the row above them. */
  timed: Shown[];
  banner: Shown[];
  /** The first hour drawn and the one after the last. */
  from: number;
  to: number;
  hours: number[];
  /** Minutes into the day an event is drawn from and to (cut at the page's first and last day). */
  startMinute(event: Shown): number;
  endMinute(event: Shown): number;
}

/** Eight to eight at least, and wider when an event (or, on the single day, the hour it is now) needs it. */
export function timelineOf(shown: Shown[], { single, first, last, now }: { single: boolean; first: string; last: string; now: number }): Timeline {
  // On a single day, timed events that cross midnight occupy just the hours they cover today.
  const onTimeline = single ? (event: Shown) => !event.allDay && !!event.start && !!event.end : inGrid;
  const timed = shown.filter(onTimeline);
  const startMinute = (event: Shown) => event.startDate < first ? 0 : minutesOf(event.start!);
  const endMinute = (event: Shown) => event.endDate > last ? 1440 : minutesOf(event.end!) || 1440;
  const hour = new Date(now).getHours();
  const from = Math.min(8, single ? hour : 8, ...timed.map((event) => Math.floor(startMinute(event) / 60)));
  const to = Math.max(20, single ? hour + 1 : 20, ...timed.map((event) => Math.ceil(endMinute(event) / 60)));
  return { timed, banner: shown.filter((event) => !onTimeline(event)), from, to, hours: Array.from({ length: to - from }, (_, index) => from + index), startMinute, endMinute };
}

/** A quarter of an hour: what a drag on the grid moves by. */
export const snap = (minute: number) => Math.round(minute / 15) * 15;
