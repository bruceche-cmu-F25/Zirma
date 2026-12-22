/** What the todo page reads from a todo and the days around it: when it is due, where it came from, which day or
 * lane it goes under, and what is left of today. Nothing here draws; the page's parts draw what these return. */
import type { Area } from "@zirma/protocol";
import type { CalendarEvent } from "@zirma/module-calendar/types";
import { isDayOff, type TodoSnapshot } from "@zirma/module-todo/types";
import { getAssistant, t } from "../../i18n/index.ts";
import { addDays, between, dayWord, md, minuteOf, parse, toSunday, weekdayName } from "../../shell/days.ts";
import { localDate } from "../../time.ts";
import { calendarAccountOf, calendarName } from "../../calendarName.ts";

export type Item = TodoSnapshot["todos"][number];
export type OnError = (problem: unknown) => void;

/* ── When ── */

/** When it is due as a short line: "Today 21:00", "11/23 – 12/4". */
export function dueLabel(todo: Item, today: string): string | null {
  if (!todo.due) return null;
  if (todo.startDate && todo.startDate !== todo.due) return `${md(todo.startDate)} – ${md(todo.due)}`;
  return `${dayWord(todo.due, today)}${todo.at ? ` ${todo.at}` : ""}`;
}

/** The minute it is due: its hour, or the end of its day. */
export function dueTime(todo: Item): number | null {
  if (!todo.due) return null;
  const day = parse(todo.due);
  if (todo.at) { const [h, m] = todo.at.split(":").map(Number); day.setHours(h, m); } else day.setDate(day.getDate() + 1);
  return day.getTime();
}

/** The days a todo is put on in one tap, with their words: today, tomorrow, and next week's Monday (not on a Sunday,
 * when that is tomorrow). */
export function quickDays(today: string): Array<[string, string]> {
  const tomorrow = addDays(today, 1), monday = addDays(today, toSunday(today) + 1);
  const days: Array<[string, string]> = [[today, t("todo.today")], [tomorrow, t("todo.tomorrow")]];
  if (monday !== tomorrow) days.push([monday, t("todo.nextWeekday", { day: weekdayName(monday) })]);
  return days;
}

/** A todo counts on a day: a range running that day counts on it, else its due day. */
export const runsOn = (todo: Item, date: string) => !!todo.due && (todo.startDate ? todo.startDate <= date && todo.due >= date : todo.due === date);
export const byHour = (a: Item, b: Item) => (a.at ?? "99").localeCompare(b.at ?? "99") || a.title.localeCompare(b.title);
export const byDue = (a: Item, b: Item) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || byHour(a, b);

/* ── What repeats ── */

type Repeat = NonNullable<NonNullable<Item["source"]>["repeat"]>;
const mondayFirst = (day: number) => (day + 6) % 7;
export function repeatLabel(repeat: Repeat): string {
  const names = t("todo.rep.days").split(",");
  const days = [...repeat.days].sort((a, b) => mondayFirst(a) - mondayFirst(b)).map((day) => names[day]).join(t("todo.rep.join"));
  return `${repeat.days.length >= 7 ? t("todo.rep.daily") : t("todo.rep.weekly", { days })}${repeat.at ? ` ${repeat.at}` : ""}`;
}

/** The next time of something that repeats can be ticked off only once its day has come (the server says so too):
 * ticking one brings the time after it, so a tick ahead would look like nothing happened and use up the days to come. */
export const notYet = (todo: Item, today: string) => !!todo.source?.repeat && !todo.done && !!todo.due && (todo.startDate ?? todo.due) > today;

/** Days in a row the times of a repeating todo were done, up to the one before its next time. */
export function streakOf(todo: Item, all: Item[]): number {
  const repeat = todo.source?.repeat;
  if (!repeat || repeat.days.length < 7 || !todo.due) return 0;
  const done = new Set(all.filter((other) => other.done && other.source?.ref === todo.source!.ref && other.due).map((other) => other.due!));
  let n = 0;
  for (let day = addDays(todo.due, -1); done.has(day); day = addDays(day, -1)) n++;
  return n;
}

/* ── Where it came from ── */

/** Who put it on the list: the calendar, mail (picked out by Zirma), a note, Zirma in a conversation, or the user. */
export type Origin = "calendar" | "mail" | "note" | "zirma" | "you";
export const originOf = (todo: Item): Origin => todo.source?.kind ?? (todo.changedBy?.kind === "todo.added" ? "zirma" : "you");
export const addedDay = (todo: Item) => localDate(new Date(todo.createdAt));
/** The notes page's item for a note's to-do: its page and, after `#`, which to-do there (`note:<library>:<page>#…`). */
export const noteItem = (ref: string) => ref.replace(/^note:[^:]+:/, "");

/** How long somebody's own todo has waited; a calendar's todo was put there by a date, not left. */
export function waited(todo: Item, today: string): number {
  const origin = originOf(todo);
  if (todo.done || todo.suggested || todo.source?.repeat || (origin !== "you" && origin !== "zirma")) return 0;
  return Math.max(0, between(addedDay(todo), today));
}
/** Days of waiting after which the list says so. */
export const STALE_DAYS = 7;

/** The calendar a todo came from, by the name it has on screen. */
const calendarLabel = (todo: Item) => calendarName(todo.source!.label, calendarAccountOf(todo.source!.ref));
export function originShort(todo: Item): string {
  const origin = originOf(todo);
  if (origin === "calendar") return calendarLabel(todo);
  if (origin === "mail") return t("todo.src.mail");
  if (origin === "note") return todo.source!.label;
  if (origin === "zirma") return getAssistant();
  return t("todo.from.you");
}
export function originLong(todo: Item): string {
  const origin = originOf(todo);
  if (origin === "calendar") return t("todo.from.calendar", { name: calendarLabel(todo) });
  if (origin === "mail") return t("todo.from.mail", { subject: todo.source!.label });
  if (origin === "note") return t("todo.from.note", { title: todo.source!.label });
  return t(origin === "zirma" ? "todo.from.zirma" : "todo.from.youLong");
}

/* ── The calendar beside it ── */

export interface DayOff { from: string; to: string; title: string }

/** The days off the calendar has, named by one of the user's words: each once (the same day off in two calendars is
 * one), in order. */
export function daysOffIn(events: CalendarEvent[], words: readonly string[]): DayOff[] {
  const seen = new Set<string>();
  return events.filter((event) => isDayOff(event, words)).map((event) => ({ from: event.startDate, to: event.endDate, title: event.title.trim() }))
    .filter((off) => { const key = `${off.from}|${off.to}|${off.title}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .sort((a, b) => a.from.localeCompare(b.from));
}
export const offOn = (daysOff: DayOff[], date: string) => daysOff.filter((off) => off.from <= date && off.to >= date);
/** The events with an hour that start on a day, less the ones the user said no to. */
export const timedOn = (events: CalendarEvent[], date: string) => events.filter((event) => !event.allDay && event.start && event.startDate === date && event.response !== "declined");

/* ── Groups ── */

/** The chips that filter by area: all, each area with something open (and the one being looked at), and "no area"
 * once some open todos have one and some do not. */
export function areaChips(areas: Area[], open: Item[], filter: string): Array<{ id: string; label: string; k?: string; count: number }> {
  const used = areas.filter((area) => open.some((todo) => todo.area === area.id) || filter === area.id);
  return [
    { id: "all", label: t("common.all"), count: open.length },
    ...used.map((area) => ({ id: area.id, label: area.name, k: area.k, count: open.filter((todo) => todo.area === area.id).length })),
    ...(open.some((todo) => !todo.area) && used.length ? [{ id: "none", label: t("todo.noAreaChip"), k: "gray", count: open.filter((todo) => !todo.area).length }] : []),
  ];
}

/** The list's groups, by key: "late", each of the next fourteen days by its date, "later" after them, and "any" for
 * what has no day. A range running today is today's; one that starts later is under its first day. */
export function dayGroups(todos: Item[], today: string): Map<string, Item[]> {
  const groups = new Map<string, Item[]>();
  const put = (key: string, todo: Item) => groups.set(key, [...(groups.get(key) ?? []), todo]);
  for (const todo of todos) {
    if (!todo.due) put("any", todo);
    else if (todo.startDate && todo.startDate <= today && todo.due >= today) put(today, todo);
    else if (todo.due < today) put("late", todo);
    else if (between(today, todo.startDate ?? todo.due) > 13) put("later", todo);
    else put(todo.startDate ?? todo.due, todo);
  }
  return groups;
}

/** A column of the board. */
export interface Lane {
  id: "today" | "tomorrow" | "week" | "later" | "any";
  name: string;
  /** Its date or dates, beside the name. */
  sub: string;
  /** The day a card dropped on it is moved to; "" (no day) for "any time". */
  to: string;
  /** The days it covers, for the days off it shows; none for "any time". */
  days: { from: string; until: string } | null;
  test(todo: Item): boolean;
}

/** Today (with what is late), tomorrow, the rest of this week (when there is one), later, and any time. */
export function lanesFor(today: string): Lane[] {
  const end = toSunday(today);
  const first = (todo: Item) => todo.startDate ?? todo.due!;
  const tomorrow = addDays(today, 1), week = addDays(today, 2), later = addDays(today, Math.max(end, 1) + 1);
  const thisWeek: Lane[] = end >= 2 ? [{
    id: "week", name: t("todo.g.week"), sub: `${md(week)} – ${md(addDays(today, end))}`, to: week, days: { from: week, until: addDays(today, end) },
    test: (todo) => !!todo.due && between(today, first(todo)) >= 2 && between(today, first(todo)) <= end,
  }] : [];
  return [
    { id: "today", name: t("todo.today"), sub: md(today), to: today, days: { from: today, until: today }, test: (todo) => !!todo.due && (todo.due <= today || (!!todo.startDate && todo.startDate <= today)) },
    { id: "tomorrow", name: t("todo.tomorrow"), sub: md(tomorrow), to: tomorrow, days: { from: tomorrow, until: tomorrow }, test: (todo) => !!todo.due && between(today, first(todo)) === 1 },
    ...thisWeek,
    { id: "later", name: t("todo.g.later"), sub: t("todo.from", { date: md(later) }), to: later, days: { from: later, until: "9999" }, test: (todo) => !!todo.due && between(today, first(todo)) > Math.max(end, 1) },
    { id: "any", name: t("todo.g.someday"), sub: "", to: "", days: null, test: (todo) => !todo.due },
  ];
}

/** Each todo in the first lane that takes it, by due day. */
export function fillLanes(lanes: Lane[], todos: Item[]): Array<{ lane: Lane; items: Item[] }> {
  const seen = new Set<string>();
  return lanes.map((lane) => {
    const items = todos.filter((todo) => !seen.has(todo.id) && lane.test(todo)).sort(byDue);
    items.forEach((todo) => seen.add(todo.id));
    return { lane, items };
  });
}

/** The days off that fall on a lane's days. */
export const laneDaysOff = (lane: Lane, daysOff: DayOff[]) => lane.days ? daysOff.filter((off) => off.from <= lane.days!.until && off.to >= lane.days!.from) : [];

/* ── Today ── */

/** Today's own work, for how much of it is done: what is open and runs today or is late, and what was done today. */
export const ofToday = (all: Item[], today: string) => all.filter((todo) => !todo.suggested && !todo.archivedAt
  && (todo.done ? (todo.completedAt ? localDate(new Date(todo.completedAt)) === today : todo.due === today) : runsOn(todo, today) || (!!todo.due && todo.due < today)));

/** The rest of today from this hour, in minutes of the day: the next deadline, the timed events still ahead, the free
 * stretches between them up to that deadline when it is today's (else to midnight), and today's deadlines from this
 * hour on (one that passed earlier is the list's to tell, as late). */
export function restOfToday(open: Item[], events: CalendarEvent[], today: string, now: number) {
  const next = open.filter((todo) => todo.at && (dueTime(todo) ?? 0) > now).sort((a, b) => dueTime(a)! - dueTime(b)!)[0];
  const nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const from = Math.max(0, Math.floor(nowMin / 60) * 60), to = 24 * 60;
  const busy = timedOn(events, today).filter((event) => event.end && minuteOf(event.end) > nowMin && localDate(new Date(event.end)) === today || (event.end && localDate(new Date(event.end)) > today))
    .map((event) => ({ event, a: Math.max(minuteOf(event.start!), from), b: localDate(new Date(event.end!)) > today ? to : minuteOf(event.end!) }))
    .sort((p, q) => p.a - q.a);
  const minuteDue = (todo: Item) => minuteOf(new Date(dueTime(todo)!).toISOString());
  const deadline = next && next.due === today ? minuteDue(next) : to;
  const frees: Array<[number, number]> = [];
  let cursor = nowMin;
  for (const { a, b } of busy) { if (a > cursor && cursor < deadline) frees.push([cursor, Math.min(a, deadline)]); cursor = Math.max(cursor, b); }
  if (deadline > cursor) frees.push([cursor, deadline]);
  const free = frees.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
  const deadlines = open.filter((todo) => todo.at && todo.due === today).map((todo) => ({ todo, minute: minuteDue(todo) })).filter(({ minute }) => minute >= from);
  return { next, nowMin, from, to, busy, frees, free, deadlines };
}
