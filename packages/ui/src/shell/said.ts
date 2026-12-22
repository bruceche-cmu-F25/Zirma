/** What a page shows of the lines typed under it (useSaid.ts, docs/design/one-line.md 2.2, 2.8): which todos Zirma is
 * reading, the event that waits for a tap, and what the line at the window's foot says once a line has been read.
 * The todo page, Today and the calendar share it. Nothing drawn and nothing asked of the home node here. */
import type { Proposal, Run } from "@zirma/protocol";
import type { CalendarEvent, CalendarPending, CalendarSource } from "@zirma/module-calendar/types";
import type { TodoSnapshot } from "@zirma/module-todo/types";
import { t } from "../i18n/index.ts";
import { standing } from "./ask.ts";
import { withPending } from "./calendarShown.ts";
import { startSaid } from "./read.ts";
import { localDate, localTime } from "../time.ts";
import { dayWord, md, weekdayName } from "./days.ts";

type Item = TodoSnapshot["todos"][number];

/** An event Zirma proposes for a line typed here (one-line.md 2.4): when it is, what already in the calendar it runs
 * into, and how its start stands against the words (said outright, guessed, or the rules cannot tell). `known`: the
 * calendar has been read for its day and every account's last read went through, so "nothing in the way" can be said
 * of it. `alone`: the proposal is this one event, once, and nothing else, so the row's one line says all a yes would
 * do; any other proposal is shown step by step before it is decided. `made`: the event it will be in the calendar
 * once accepted, to take it back. On the row of its todo it waits for one tap; one that is `plain` needs none. */
export interface Slip { proposal: Proposal; when: EventWhen; clash: string[]; start: "said" | "guessed" | "unsure"; known: boolean; alone: boolean; made?: { account: string; id: string } }
type EventWhen = { start: string; end: string } | { date: string; endDate?: string };
/** What a page knows of the calendar (its snapshot, or nothing where none is connected). */
export interface CalendarSeen { events: readonly CalendarEvent[]; pending?: readonly CalendarPending[]; sources?: readonly CalendarSource[]; from?: string; to?: string }
const NO_CALENDAR: CalendarSeen = { events: [] };
/** What the rows show of the lines being read: the todos Zirma is reading now, the slips by todo, the todos whose
 * event is in the calendar (or on its way there), and the proposals this window is writing in by itself, which no
 * page asks about (by id). */
export interface Said { reading: ReadonlySet<string>; slips: ReadonlyMap<string, Slip>; inCalendar: ReadonlySet<string>; writing: ReadonlySet<string> }
const NONE: ReadonlySet<string> = new Set();
export const NOTHING_SAID: Said = { reading: NONE, slips: new Map(), inCalendar: NONE, writing: NONE };

/** The todo a run's message was put down as, when it was. */
export function landedTodo(run: Pick<Run, "context">): string | null {
  const picked = run.context?.selection;
  return picked?.action === "landed" && picked.id.startsWith("todo:") ? picked.id.slice("todo:".length) : null;
}

/** The todo a proposed event belongs to: the one on its day at its hour (the todo list makes or moves one as the
 * event is proposed), told from another at the same time by its name. */
function eventTodo(event: { title?: string; when: EventWhen }, todos: readonly Item[]): string | undefined {
  const day = "start" in event.when ? localDate(event.when.start) : event.when.endDate ?? event.when.date;
  const at = "start" in event.when ? localTime(event.when.start) : undefined;
  const there = todos.filter((todo) => !todo.done && todo.due === day && (todo.at ?? undefined) === at);
  return (there.find((todo) => todo.title === event.title) ?? there[0])?.id;
}

/** The calendar's events as the calendar page shows them: with what is on its way to Google laid over them (added,
 * moved, removed), so both pages say the same of an hour. */
const shownEvents = (calendar: CalendarSeen): readonly CalendarEvent[] => withPending(calendar.events, calendar.pending ?? [], calendar.sources ?? []);

/** "Nothing in the way" can be said of a day: it is inside what was read, and the last read of every account went
 * through. After a read that failed, what is here is an older calendar, and says nothing of now. */
function readFor(calendar: CalendarSeen, day: string): boolean {
  if (!calendar.from || !calendar.to || day < calendar.from || day > calendar.to) return false;
  return !!calendar.sources?.length && calendar.sources.every((source) => !!source.syncedAt && !source.error && !source.reconnect);
}

/** The names of what is already in the calendar during an event with hours (not what the user declined). */
function clashing(when: EventWhen, events: readonly CalendarEvent[]): string[] {
  if (!("start" in when)) return [];
  const from = Date.parse(when.start), to = Date.parse(when.end);
  return [...new Set(events.filter((event) => !event.allDay && event.response !== "declined" && event.start && event.end && Date.parse(event.start) < to && Date.parse(event.end) > from).map((event) => event.title))];
}

/** When a slip's event is, as the row says it: "Sat 9:00–13:00". */
export function slipWhen(when: EventWhen, today: string): string {
  if (!("start" in when)) return `${dayWord(when.date, today)} · ${t("todo.allDay")}`;
  return `${dayWord(localDate(when.start), today)} ${localTime(when.start)}–${localTime(when.end)}`;
}

/** Why a slip waits for a tap, a reason each: its hour is a guess, or something is in the calendar then. */
export function slipReasons(slip: Slip): string[] {
  return [
    ...(slip.start === "guessed" && "start" in slip.when ? [t("todo.slip.guessed", { time: localTime(slip.when.start) })] : []),
    ...(slip.clash.length ? [t("todo.slip.clash", { names: slip.clash.map((name) => t("todo.slip.name", { name })).join(t("todo.slip.and")) })] : []),
  ];
}

/** The slip of a proposal, where the proposal is one a line typed under a page led to. */
export const slipFor = (said: Said, proposalId: string | undefined): Slip | undefined =>
  proposalId ? [...said.slips.values()].find((slip) => slip.proposal.id === proposalId) : undefined;

/** Said plainly (one-line.md 2.4): the words name the event's day and hour outright, the calendar is known for that
 * day and has nothing then, and the proposal is that one event and nothing else. It goes into the calendar without
 * a tap; anything short of this waits for one. */
export function plain(slip: Slip): boolean {
  return slip.alone && slip.start === "said" && slip.known && slip.clash.length === 0 && !slip.proposal.stale;
}

/** The todos whose event is in the calendar: one of the same name starting on the todo's day at its hour, there
 * already or on its way. A todo the calendar made itself says so otherwise (its origin). */
function withEvent(todos: readonly Item[], calendar: CalendarSeen): Set<string> {
  const starts = new Set<string>();
  const key = (title: string, start: string) => `${localDate(start)} ${localTime(start)} ${title}`;
  for (const event of calendar.events) if (!event.allDay && event.start) starts.add(key(event.title, event.start));
  // An event added and taken back before Google heard of it is listed twice: as added, and as removed.
  const gone = new Set((calendar.pending ?? []).filter((change) => change.removed).map((change) => change.id));
  for (const change of calendar.pending ?? []) if (change.added && !gone.has(change.id) && change.title && change.when && "start" in change.when) starts.add(key(change.title, change.when.start));
  return new Set(todos.filter((todo) => !todo.done && !todo.source && todo.due && todo.at && starts.has(`${todo.due} ${todo.at} ${todo.title}`)).map((todo) => todo.id));
}

/** What the rows show, from the runs and proposals the home node lists. */
export function saidOf(runs: readonly Run[], proposals: readonly Proposal[], todos: readonly Item[], calendar: CalendarSeen = NO_CALENDAR): Said {
  const reading = new Set<string>(), slips = new Map<string, Slip>(), landed = new Map<string, string>();
  const events = shownEvents(calendar);
  for (const run of runs) {
    const todo = landedTodo(run);
    if (!todo) continue;
    landed.set(run.id, todo);
    if (standing(run) === "busy") reading.add(todo);
  }
  for (const proposal of proposals) {
    const from = proposal.runId ? landed.get(proposal.runId) : undefined;
    if (!from || proposal.state !== "open" || proposal.quiet) continue;
    const event = proposal.steps.find((step) => step.op === "calendar.add")?.input as { title?: string; when?: EventWhen; account?: string; calendarId?: string; eventId?: string; repeat?: unknown } | undefined;
    if (!event?.when) continue;
    const { when } = event;
    // The words are kept on the todo the line landed as, with the day they were typed.
    const typed = todos.find((todo) => todo.id === from);
    const day = "start" in when ? localDate(when.start) : when.date;
    const start = typed?.said && "start" in when
      ? startSaid(typed.said, localDate(typed.createdAt), { day, start: localTime(when.start), end: localTime(when.end) }) : "unsure";
    slips.set(eventTodo({ ...event, when }, todos) ?? from, {
      proposal, when, clash: clashing(when, events), start,
      known: readFor(calendar, day), alone: proposal.steps.length === 1 && !event.repeat,
      ...(event.account && event.calendarId && event.eventId ? { made: { account: event.account, id: `${event.calendarId}:${event.eventId}` } } : {}),
    });
  }
  const inCalendar = withEvent(todos, calendar);
  return reading.size || slips.size || inCalendar.size ? { reading, slips, inCalendar, writing: NONE } : NOTHING_SAID;
}

/** Where a todo is now, in a few words: "today", "Sat 9:00", "later". */
function whereWord(todo: Item, today: string): string {
  if (!todo.due) return t("todo.g.someday");
  const day = dayWord(todo.due, today);
  // A bare date says its weekday too: "12/27 Sun".
  const said = day === md(todo.due) ? `${day} ${weekdayName(todo.due)}` : day;
  return todo.at ? `${said} ${todo.at}` : said;
}
const short = (title: string) => ([...title].length > 24 ? `${[...title].slice(0, 23).join("")}…` : title);
/** What the line at the foot says once Zirma has read: where the one todo went, or how many were put down. `written`:
 * one of them went into the calendar too. `away`: they are todos and nothing else, said on a page that does not show
 * todos (the calendar), so it says that is where they are (one-line.md 2.8). */
export function toldText(added: readonly Item[], today: string, { written = false, away = false } = {}): string {
  const put = added.length === 1 ? t("said.put", { title: short(added[0].title), where: whereWord(added[0], today) }) : t("said.put.n", { n: added.length });
  return written ? t("said.written", { put }) : away ? t("said.inTodos", { put }) : put;
}
