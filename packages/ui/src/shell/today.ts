/** 今天 (the Today page): what deserves the user's attention now, read from the home node's state. It stores nothing
 * and asks no model: these are the facts (docs/design/today-and-inbox.md, 3.2). Zirma's judgement (which letter may
 * need a reply, what to start with, a time for a todo without one) is a later layer on top.
 *   next     the event going on, or the next one today, with the way in (its call, its place)
 *   turned   in the evening, once nothing with an hour is left today, the page is about tomorrow (`ahead`)
 *   waiting  the first few things that wait on the user; the rest come up on the page when asked
 *   rows     today on one line of time: events, and todos due at an hour
 *   loose    todos for today with no hour
 *   overdue  the first few todos whose day has gone by (`late` counts them all)
 *   mail     how many letters came today, and the unread ones a person wrote (codes and sign-in notices are counted apart)
 *   doing    what Zirma is running now, and the automation that fires next
 *   done     what finished and has not been looked at
 * `todayLine` lays these out as the page draws them: rows of one shape, in the page's groups (3.1d): what waits,
 * today by the hour, todos with no hour, letters, links, tomorrow.
 */
import type { CalendarEvent } from "@zirma/module-calendar/types";
import type { Clip } from "@zirma/module-links/types";
import type { MailMessage } from "@zirma/module-mail/types";
import type { Todo } from "@zirma/module-todo/types";
import type { Run, StateResponse } from "@zirma/protocol";
import { runIs } from "@zirma/protocol";
import { automationTitle, whenText } from "./automationText.ts";
import { addDays, localDate, localTime, pad2 } from "../time.ts";
import { t } from "@zirma/words/dict";
import { inboxItems, type InboxItem } from "./inbox.ts";
import { readSections } from "@zirma/words/sections";
import { snapshotOf } from "../modules.ts";

const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
const toMinute = (at: string) => { const [h, m] = at.split(":").map(Number); return h * 60 + (m || 0); };

/** An event today, with its instants worked out once. */
export interface TodayEvent {
  event: CalendarEvent;
  startMs: number;
  endMs: number;
  /** "10:00" and "11:00" on this device's clock. */
  at: string;
  until: string;
}

export type TodayRow =
  | ({ kind: "event"; minute: number; past: boolean; now: boolean } & TodayEvent)
  /** A todo due at an hour today: `past` means the hour has gone by and it is still open. */
  | { kind: "todo"; minute: number; past: boolean; at: string; todo: Todo; k: string | null };

export interface TodayDone {
  key: string;
  title: string;
  sub: string;
  at: string;
  /** Where it is read: the item of a result Zirma told (opened in its card), else its conversation; a told result
   * says which conversation it came from too. */
  inbox?: string;
  conversationId?: string;
  session: boolean;
}

/** One day as the page draws it: what covers the whole day, what has an hour, and the todos for it without one. */
export interface TodayDay {
  date: string;
  allDay: CalendarEvent[];
  rows: TodayRow[];
  loose: Array<{ todo: Todo; k: string | null }>;
}

export interface TodayModel {
  /** The instant this was worked out for. */
  now: number;
  /** The home node's local date. */
  date: string;
  part: "morning" | "afternoon" | "evening";
  calendar: "none" | "error" | "ok";
  /** Going on now; the next one today; and, when today has nothing left, tomorrow's first. */
  current?: TodayEvent;
  next?: TodayEvent;
  tomorrow?: TodayEvent;
  allDay: CalendarEvent[];
  rows: TodayRow[];
  loose: Array<{ todo: Todo; k: string | null }>;
  late: number;
  /** The first few of them, the one whose day went by last first, with how many days ago that was. */
  overdue: Array<{ todo: Todo; k: string | null; days: number }>;
  /** Evening, and nothing with an hour is left today: the page turns to tomorrow, and today folds into a line. */
  turned: boolean;
  /** Tomorrow, drawn the same way. */
  ahead: TodayDay;
  /** How many events with an hour today had, for "today's 3 are over". */
  passed: number;
  /** Today's todos still open, those due at an hour first: what the evening must not lose sight of. */
  unfinished: Array<{ todo: Todo; k: string | null; at?: string }>;
  /** `count`: everything waiting; `top`: the first few, each thing once. */
  waiting: { count: number; top: InboxItem[] };
  /** `rows`: unread letters a person wrote; `machine`: unread ones a system sent (a code, a sign-in notice). */
  mail: { state: "none" | "sendOnly" | "error" | "ok"; today: number; unread: number; rows: MailMessage[]; machine: number };
  doing: Array<{ run: Run; title: string; sub: string; session: boolean }>;
  upcoming?: { name: string; when: string };
  /** All of it, the newest first: the page names the first few and counts the rest. */
  done: TodayDone[];
  /** Saved links the user filed under one of their topics and has not looked at yet, newest first, with the topic's
   * name and its area's colour. No area is special (docs/design/user-defined.md §2.2). */
  study: Array<{ clip: Clip; topic: string; k: string | null }>;
  /** What a result in sections said to start with, when one came today (a morning brief, or any automation the user
   * set to sections): its lead, the automation's name, and where it is read whole. The newest one, if several. */
  advice?: { text: string; name: string; k: string; at: string; automationId: string; inbox?: string };
}

const TOP = 3, MAIL_ROWS = 4, STUDY_ROWS = 2, OVERDUE_ROWS = 3;
/** Whole days from one date to a later one. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** A letter no person wrote and nobody answers: a one-time code, a sign-in or security notice, a no-reply sender.
 * Plain rules on the sender and the first words, so it is a fact about the letter, not a judgement of its worth. */
export function machineMail(message: Pick<MailMessage, "fromEmail" | "subject" | "snippet">): boolean {
  if (/^(no-?reply|do-?not-?reply|notifications?|alerts?|mailer-daemon|security)[^@]*@/i.test(message.fromEmail)) return true;
  const words = `${message.subject} ${message.snippet.slice(0, 160)}`;
  return /\b(verification|one[- ]time|security|login|sign[- ]?in) code\b|验证码|校验码|\bsign(ing)? in to\b|\bnew (sign[- ]?in|login|device)\b|unrecognized device|登录提醒|新设备登录|password reset|reset your password|重置密码|\b(confirm|verify) your (email|account)\b/i.test(words);
}

function timed(event: CalendarEvent): TodayEvent {
  const startMs = Date.parse(event.start!), endMs = Date.parse(event.end ?? event.start!);
  return { event, startMs, endMs, at: localTime(new Date(startMs)), until: localTime(new Date(endMs)) };
}

const NONE: ReadonlySet<string> = new Set();

/** `keep`: todos just ticked off on the page, by id. They stay on the day though done, for the moment the page takes
 * to say so (Today.tsx LEAVE_MS). */
export function todayModel(state: StateResponse, now: number = Date.now(), keep: ReadonlySet<string> = NONE): TodayModel {
  const calendar = snapshotOf(state, "calendar");
  const todos = snapshotOf(state, "todo");
  const mail = snapshotOf(state, "mail");
  const links = snapshotOf(state, "link");
  const date = calendar?.today ?? todos?.today ?? localDate(now);
  const hour = new Date(now).getHours();
  const areaK = (id?: string) => state.areas?.find((area) => area.id === id)?.k ?? null;

  // The calendar: an invitation turned down is not on the day.
  const mine = (calendar?.events ?? []).filter((event) => event.response !== "declined");
  const hasHour = (event: CalendarEvent, day: string) => !event.allDay && !!event.start && event.startDate === day;
  // Todos: Zirma's suggestions are not the user's yet, and one mirrored from the calendar is already there as its event.
  const open = (todos?.todos ?? []).filter((todo) => (!todo.done || keep.has(todo.id)) && !todo.suggested && !todo.archivedAt && todo.source?.kind !== "calendar");
  const isFor = (todo: Todo, day: string) => todo.due === day || todo.plannedOn === day || (!!todo.startDate && !!todo.due && todo.startDate <= day && todo.due >= day);
  const here = localDate(now);

  /** A day as the page draws it. `current`: the event going on, which only today has. */
  const dayOf = (day: string): { day: TodayDay; events: TodayEvent[]; current?: TodayEvent } => {
    const touching = mine.filter((event) => event.startDate <= day && event.endDate >= day);
    const events = touching.filter((event) => hasHour(event, day)).map(timed).sort((a, b) => a.startMs - b.startMs);
    const current = events.find((event) => event.startMs <= now && event.endMs > now);
    const todays = open.filter((todo) => isFor(todo, day));
    const atHour = todays.filter((todo) => todo.at && todo.due === day);
    const nowMinute = day === here ? minuteOf(now) : day < here ? 24 * 60 : -1;
    const rows: TodayRow[] = [
      ...events.map((event): TodayRow => ({ kind: "event", minute: minuteOf(event.startMs), past: event.endMs <= now, now: event === current, ...event })),
      ...atHour.map((todo): TodayRow => ({ kind: "todo", minute: toMinute(todo.at!), past: toMinute(todo.at!) <= nowMinute, at: todo.at!, todo, k: areaK(todo.area) })),
    ].sort((a, b) => a.minute - b.minute || Number(a.kind === "todo") - Number(b.kind === "todo"));
    return {
      events, current,
      day: { date: day, rows, allDay: touching.filter((event) => !hasHour(event, day)), loose: todays.filter((todo) => !atHour.includes(todo)).map((todo) => ({ todo, k: areaK(todo.area) })) },
    };
  };
  const today = dayOf(date), ahead = dayOf(addDays(date, 1));
  const { events, current } = today;
  const overdue = open.filter((todo) => !!todo.due && todo.due < date && !isFor(todo, date)).sort((a, b) => b.due!.localeCompare(a.due!));
  const { rows } = today.day;
  const next = events.find((event) => event.startMs > now);
  const tomorrow = current || next ? undefined : ahead.events[0];
  const part = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  // A todo due at an hour still to come keeps the evening on today.
  const turned = part === "evening" && !current && !next && !rows.some((row) => !row.past);

  // What waits: a task stuck on an answer first, the longest wait first; then the rest as inboxItems orders them.
  const decide = inboxItems(state).filter((item) => item.kind === "decide");
  const stuck = decide.filter((item) => item.run).sort((a, b) => a.at.localeCompare(b.at));
  const waiting = [...stuck, ...decide.filter((item) => !item.run)];
  // The same thing said twice (a proposal and its newer versions) is one row here.
  const said = new Set<string>();
  const distinct = waiting.filter((item) => { const words = `${item.title}\n${item.summary}`; return !said.has(words) && !!said.add(words); });

  const sources = mail?.sources ?? [];
  const arrived = (mail?.messages ?? []).filter((message) => message.inInbox !== false && localDate(Date.parse(message.receivedAt)) === date);
  const unread = arrived.filter((message) => message.unread && message.category === "primary")
    .sort((a, b) => Number(b.important) - Number(a.important) || b.receivedAt.localeCompare(a.receivedAt));
  const written = unread.filter((message) => !machineMail(message));

  // One row a conversation: its newest run that is still going.
  const seen = new Set<string>();
  const doing = state.runs.filter((run) => runIs(run.state, "going") && !seen.has(run.conversationId) && !!seen.add(run.conversationId)).map((run) => {
    const conversation = state.conversations.find((candidate) => candidate.id === run.conversationId);
    const automation = state.automations?.find((candidate) => candidate.id === run.automationId);
    const title = (automation ? automationTitle(automation) : conversation?.title) || run.goal.slice(0, 80);
    return { run, title, sub: automation || run.goal === title ? "" : run.goal.slice(0, 120), session: !!conversation?.projectId };
  });
  const soonest = (state.automations ?? []).filter((automation) => automation.enabled && automation.nextAt).sort((a, b) => a.nextAt!.localeCompare(b.nextAt!))[0];

  // Finished and not looked at: a result the user asked to be told about, and any reply still unread.
  const results = inboxItems(state).filter((item) => item.kind === "result" && item.notice?.kind !== "outbound");
  // Today's newest result in sections, by its lead: the model's judgement of where to start, said once at the top.
  const advice = (state.automations ?? [])
    .filter((automation) => automation.layout === "sections" && automation.lastRun?.state === "completed" && automation.lastRun.reply
      && localDate(Date.parse(automation.lastRun.at)) === date)
    .sort((a, b) => b.lastRun!.at.localeCompare(a.lastRun!.at))
    .map((automation) => {
      const read = readSections(automation.lastRun!.reply!);
      const text = read.sections.length ? read.lead.map((row) => row.text).join(" ").trim() : "";
      const item = results.find((result) => result.runId === automation.lastRun!.id);
      return text ? { text, name: automationTitle(automation), k: automation.k ?? "zirma", at: localTime(automation.lastRun!.at), automationId: automation.id, ...(item ? { inbox: item.id } : {}) } : null;
    }).find(Boolean) ?? undefined;

  // The one at the top is not also among what has just finished.
  const done: TodayDone[] = [
    ...results.filter((item) => !advice?.inbox || item.id !== advice.inbox).map((item): TodayDone => ({ key: item.id, title: item.edition?.name ?? item.title, sub: item.summary, at: item.at, inbox: item.id,
      ...(item.conversationId ? { conversationId: item.conversationId } : {}),
      session: !!state.conversations.find((conversation) => conversation.id === item.conversationId)?.projectId })),
    ...state.conversations.filter((conversation) => conversation.unreadReplyId && !results.some((item) => item.conversationId === conversation.id))
      .map((conversation): TodayDone => ({ key: `c:${conversation.id}`, title: conversation.title, sub: conversation.lastGoal && conversation.lastGoal !== conversation.title ? conversation.lastGoal : "",
        at: conversation.updatedAt, conversationId: conversation.id, session: !!conversation.projectId })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return {
    now, date, part, ...(advice ? { advice } : {}),
    study: (links?.clips ?? []).flatMap((clip) => {
      const topic = clip.state !== "seen" && clip.topicId ? links?.topics.find((each) => each.id === clip.topicId) : undefined;
      return topic ? [{ clip, topic: topic.name, k: areaK(topic.area) }] : [];
    }).slice(0, STUDY_ROWS),
    calendar: !calendar?.sources?.length ? "none" : calendar.sources.some((source) => source.error) ? "error" : "ok",
    current, next, tomorrow,
    allDay: today.day.allDay,
    rows,
    loose: today.day.loose,
    late: overdue.length,
    overdue: overdue.slice(0, OVERDUE_ROWS).map((todo) => ({ todo, k: areaK(todo.area), days: daysBetween(todo.due!, date) })),
    turned, ahead: ahead.day, passed: events.length,
    unfinished: [...rows.flatMap((row) => (row.kind === "todo" ? [{ todo: row.todo, k: row.k, at: row.at }] : [])), ...today.day.loose],
    waiting: { count: waiting.length, top: distinct.slice(0, TOP) },
    mail: {
      state: !sources.length ? "none" : !sources.some((source) => source.canRead !== false) ? "sendOnly" : sources.some((source) => source.error) ? "error" : "ok",
      today: arrived.length, unread: unread.length, rows: written.slice(0, MAIL_ROWS), machine: unread.length - written.length,
    },
    doing,
    upcoming: soonest ? { name: automationTitle(soonest), when: whenText(soonest.nextAt!, now) } : undefined,
    done,
  };
}

export type TodayFocus =
  | { kind: "event"; event: TodayEvent; imminent: boolean }
  /** The next thing is a todo due at an hour. */
  | { kind: "todo"; todo: Todo; at: string }
  | { kind: "decision"; item: InboxItem }
  | { kind: "summary" };

/** What is still to come today and has an hour, in order: a todo that is also an event is that event. */
const comingUp = (model: TodayModel) => model.rows.filter((row) => !row.past && !(row.kind === "event" ? row.now : eventOf(model, row.todo, row.at)));

/** A decision can be handled now. The calendar takes the lead when its event is underway or starts within 15 minutes. */
export function todayFocus(model: TodayModel): TodayFocus {
  const event = model.current ?? model.next;
  const imminent = !!event && event.startMs - model.now <= 15 * 60_000;
  const decision = model.waiting.top[0];
  if (event && imminent) return { kind: "event", event, imminent };
  if (decision) return { kind: "decision", item: decision };
  const first = comingUp(model)[0];
  if (first?.kind === "todo") return { kind: "todo", todo: first.todo, at: first.at };
  return event ? { kind: "event", event, imminent } : { kind: "summary" };
}

/** One row of the page. Whatever it is, it is drawn the same way: when · what kind · what it is · the way in. */
export type LineRow =
  | { key: string; kind: "wait"; item: InboxItem }
  /** `at` absent: it covers the whole day. `through`: and goes on past that day, to this date. */
  | { key: string; kind: "event"; event: CalendarEvent; at?: string; until?: string; through?: string; past: boolean; now: boolean }
  /** `late`: due at an hour that has gone by, and still open. `guess`: it has no hour, and this one is free
   * (`after`: right after this event); nothing is written until the user says so. `block`: the user's calendar
   * already holds an hour for it, an event of the same name, and the two are one row. `overdue`: its day went by
   * this many days ago. */
  | { key: string; kind: "todo"; todo: Todo; k: string | null; at?: string; late: boolean; guess?: string; after?: string; block?: CalendarEvent; overdue?: number }
  | { key: string; kind: "mail"; message: MailMessage }
  | { key: string; kind: "link"; clip: Clip; topic: string; k: string | null };

/** The page's rows by group (docs/design/today-and-inbox.md, 3.1d): what waits on the user; today by the hour; todos
 * with no hour; letters; links; tomorrow. A group with nothing in it is not drawn. */
export interface TodayLine {
  /** Today's events that are over: folded into one line. Once the evening has turned to tomorrow, that includes
   * what covered the whole of today and ends with it. */
  past: LineRow[];
  /** The first few things waiting on the user (`moreWaiting` more come up on the page when asked). */
  wait: LineRow[];
  moreWaiting: number;
  /** Today by the hour: what covers the whole day, then what is on or still to come, a todo due at an hour
   * included (one past its hour too). Only hours that are real: an hour that is merely free is not on it. */
  ahead: LineRow[];
  /** Today's todos with no hour, the first few of them with a free half hour offered (`guess`), then the first few
   * overdue ones (`moreOverdue` beyond them). */
  todos: LineRow[];
  moreOverdue: number;
  /** Unread letters marked important, written by a person. */
  mail: LineRow[];
  /** Links saved under a topic and not looked at yet. */
  links: LineRow[];
  /** Tomorrow: all of it once the evening has turned to it, else its first few (`moreTomorrow` beyond them).
   * Something that runs over both days is said once: under today by day, under tomorrow once today is over. */
  tomorrow: LineRow[];
  moreTomorrow: number;
}

const LINE_MAIL = 3, LINE_TOMORROW = 3;
/** Suggested hours: for the first few todos without one, half an hour each, between these hours of the day. */
const GUESSES = 3, SLOT = 30, GUESS_FROM = 9 * 60, GUESS_TO = 21 * 60;
const hourText = (minute: number) => `${pad2(Math.floor(minute / 60))}:${pad2(minute % 60)}`;
const named = (title: string) => title.trim().toLowerCase();

/** A todo and an event of the same name at the same hour (an event said in the line under a page has its todo): the
 * event still to come is the same thing as that todo, drawn once. */
const eventOf = (day: Pick<TodayDay, "rows">, todo: Todo, at: string) =>
  day.rows.find((other) => other.kind === "event" && !other.past && other.at === at && named(other.event.title) === named(todo.title));

export function todayLine(model: TodayModel): TodayLine {
  const rowsOf = (day: Pick<TodayDay, "date" | "allDay" | "rows" | "loose">) => ({
    allDay: day.allDay.map((event): LineRow => ({ key: `${day.date}:e:${event.account}:${event.id}`, kind: "event", event, past: false, now: false,
      ...(event.endDate > day.date ? { through: event.endDate } : {}) })),
    timed: day.rows.flatMap((row): LineRow[] => {
      if (row.kind === "event") {
        const asTodo = day.rows.some((other) => other.kind === "todo" && eventOf(day, other.todo, other.at) === row);
        return asTodo ? [] : [{ key: `${day.date}:e:${row.event.account}:${row.event.id}`, kind: "event", event: row.event, at: row.at, until: row.until, past: row.past, now: row.now }];
      }
      const block = eventOf(day, row.todo, row.at);
      return [{ key: `${day.date}:t:${row.todo.id}`, kind: "todo", todo: row.todo, k: row.k, at: row.at, late: row.past && !block, ...(block?.kind === "event" ? { block: block.event } : {}) }];
    }),
    loose: day.loose.map(({ todo, k }): LineRow => ({ key: `${day.date}:t:${todo.id}`, kind: "todo", todo, k, late: false })),
  });
  const over = (row: LineRow) => row.kind === "event" && row.past;
  const today = rowsOf(model), next = rowsOf(model.ahead);
  const same = (a: LineRow, b: LineRow) => a.kind === "event" && b.kind === "event" && a.event.account === b.event.account && a.event.id === b.event.id;
  /** Covers today and tomorrow both. */
  const goesOn = (row: LineRow) => next.allDay.some((other) => same(row, other));
  const wholeDay = model.turned ? [] : today.allDay;

  // A todo without an hour whose name is an event still to come today: the calendar already says when. One row.
  const coming = today.timed.filter((row) => row.kind === "event" && !row.past);
  const blocked = new Set<LineRow>();
  const loose = today.loose.map((row): LineRow => {
    const block = row.kind === "todo" ? coming.find((other) => other.kind === "event" && !blocked.has(other) && named(other.event.title) === named(row.todo.title)) : undefined;
    if (row.kind !== "todo" || block?.kind !== "event") return row;
    blocked.add(block);
    return { ...row, at: block.at, block: block.event };
  });
  // The rest get an hour suggested while the day has room: the first free half hours from now on.
  const minuteOfRow = (row: LineRow) => (row.kind === "event" || row.kind === "todo") && row.at ? toMinute(row.at) : -1;
  const busy: Array<[number, number]> = coming.flatMap((row): Array<[number, number]> => (row.kind === "event" && row.at ? [[toMinute(row.at), row.until && row.until > row.at ? toMinute(row.until) : 24 * 60]] : []));
  for (const row of today.timed) if (row.kind === "todo" && row.at) busy.push([toMinute(row.at), row.block?.end ? toMinute(localTime(row.block.end)) || 24 * 60 : toMinute(row.at) + SLOT]);
  let from = Math.max(GUESS_FROM, Math.ceil((minuteOf(model.now) + 10) / SLOT) * SLOT), guesses = 0;
  const placed = loose.map((row): LineRow => {
    if (model.turned || row.kind !== "todo" || row.at || guesses >= GUESSES) return row;
    for (let start = from; start + SLOT <= GUESS_TO; start += SLOT) {
      if (busy.some(([a, b]) => start < b && start + SLOT > a)) continue;
      busy.push([start, start + SLOT]);
      from = start + SLOT;
      guesses++;
      const before = coming.find((other) => other.kind === "event" && other.until === hourText(start));
      return { ...row, guess: hourText(start), ...(before?.kind === "event" ? { after: before.event.title } : {}) };
    }
    return row;
  });
  // A todo whose hour is an event's is on the day at that hour; the rest, offered an hour or not, stay with the todos.
  const hasHour = (row: LineRow) => row.kind === "todo" && !!row.at;
  const timed = [...today.timed.filter((row) => !over(row) && !blocked.has(row)), ...placed.filter(hasHour)]
    .map((row, index) => ({ row, index, minute: minuteOfRow(row) }))
    .sort((a, b) => a.minute - b.minute || a.index - b.index).map(({ row }) => row);
  const tomorrow = [...next.allDay.filter((row) => !wholeDay.some((other) => same(row, other))), ...next.timed, ...next.loose];
  const shown = model.turned ? tomorrow : tomorrow.slice(0, LINE_TOMORROW);
  return {
    past: [...(model.turned ? today.allDay.flatMap((row): LineRow[] => (row.kind === "event" && !goesOn(row) ? [{ ...row, past: true }] : [])) : []), ...today.timed.filter(over)],
    wait: model.waiting.top.map((item): LineRow => ({ key: `w:${item.id}`, kind: "wait", item })),
    moreWaiting: model.waiting.count - model.waiting.top.length,
    ahead: [...wholeDay, ...timed],
    todos: [
      ...placed.filter((row) => !hasHour(row)),
      ...model.overdue.map(({ todo, k, days }): LineRow => ({ key: `o:${todo.id}`, kind: "todo", todo, k, late: false, overdue: days })),
    ],
    moreOverdue: model.late - model.overdue.length,
    mail: model.mail.rows.filter((message) => message.important).slice(0, LINE_MAIL).map((message): LineRow => ({ key: `m:${message.account}|${message.id}`, kind: "mail", message })),
    links: model.study.map(({ clip, topic, k }): LineRow => ({ key: `l:${clip.id}`, kind: "link", clip, topic, k })),
    tomorrow: shown,
    moreTomorrow: tomorrow.length - shown.length,
  };
}

/** A day as a strip of hours, in the first block (today-and-inbox.md 3.1d): what has an hour, and where now is. Today;
 * tomorrow once the evening has turned to it. In minutes of the day. */
export interface DayStrip {
  /** The strip is tomorrow's: there is no now on it. */
  tomorrow: boolean;
  /** The hours the strip runs over: 08:00 to 22:00, wider when something or now lies outside them. */
  from: number;
  to: number;
  now: number | null;
  /** Events with an hour that day. `past`: over. `now`: going on. */
  blocks: Array<{ key: string; a: number; b: number; k: string | null; title: string; at: string; past: boolean; now: boolean }>;
  /** Todos due at an hour that day; one that is also an event is that event's block. */
  marks: Array<{ key: string; minute: number; k: string | null; title: string; at: string; past: boolean }>;
  /** Something is still to come after what the sentence at the top names (its row is under the strip). */
  more: boolean;
}

const STRIP_FROM = 8 * 60, STRIP_TO = 22 * 60, DAY_END = 24 * 60;

/** The strip. A day with nothing on it is an empty one, as long as the calendar can say so; without one, nothing. */
export function dayStrip(model: TodayModel): DayStrip | null {
  const day: TodayDay = model.turned ? model.ahead : model;
  if (!day.rows.length && model.calendar !== "ok") return null;
  const now = model.turned ? null : minuteOf(model.now);
  const rows = day.rows.filter((row) => row.kind === "event" || !eventOf(day, row.todo, row.at));
  const blocks = rows.flatMap((row) => {
    if (row.kind !== "event") return [];
    // An event that runs past midnight is drawn to the end of its day.
    const b = localDate(row.endMs) > day.date ? DAY_END : Math.max(row.minute + 15, minuteOf(row.endMs));
    return [{ key: `${row.event.account}:${row.event.id}`, a: row.minute, b: Math.min(DAY_END, b), k: row.event.k ?? null, title: row.event.title, at: row.at, past: row.past, now: row.now }];
  });
  const marks = rows.flatMap((row) => (row.kind === "todo" ? [{ key: row.todo.id, minute: row.minute, k: row.k, title: row.todo.title, at: row.at, past: row.past }] : []));
  const starts = [...(now === null ? [] : [now]), ...blocks.map((block) => block.a), ...marks.map((mark) => mark.minute)];
  const ends = [...(now === null ? [] : [Math.min(DAY_END, now + 60)]), ...blocks.map((block) => block.b), ...marks.map((mark) => mark.minute + 30)];
  // The sentence names the event going on, or one of what is to come, unless something waiting on the user has its
  // place.
  const focus = todayFocus(model), coming = model.turned ? rows : comingUp(model);
  const said = focus.kind === "event" ? coming.findIndex((row) => row.kind === "event" && row.event.id === focus.event.event.id) : focus.kind === "todo" ? 0 : -1;
  return {
    tomorrow: model.turned, now, blocks, marks,
    from: Math.min(STRIP_FROM, Math.floor(Math.min(...starts) / 60) * 60),
    to: Math.min(DAY_END, Math.max(STRIP_TO, Math.ceil(Math.max(...ends) / 60) * 60)),
    more: coming.length > said + 1,
  };
}

/** How wide words are drawn, roughly: a Chinese character is two, a letter one. */
export const widthOf = (text: string) => [...text].reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1), 0);

/** What a thing was asked for, in a few words, to name it inside a sentence: its first line, cut at `width`. */
export function shortly(text: string, width = 28): string {
  const line = text.trim().split("\n")[0].trim();
  let used = 0, kept = "";
  for (const char of line) {
    used += widthOf(char);
    if (used > width) return `${kept.trimEnd()}…`;
    kept += char;
  }
  return kept;
}

/** Past this an ask is a paragraph, not a headline. */
const ASK_WIDTH = 170;

/** A task's question, in two: what it asks (its last sentences that end in a question mark) and why (what comes before
 * and after). A question in one sentence is all ask. No ask that can stand as a headline: null. */
export function askOf(question: string): { ask: string; why: string } | null {
  // A full stop ends a sentence only before a space: file names and addresses have them inside.
  const sentences = (question.trim().match(/[\s\S]*?(?:[。！？!?]+[」』”"’)）]*|\.(?=\s)|\n+|$)/g) ?? []).filter((part) => part.trim());
  const asks = (sentence: string | undefined) => !!sentence && /[？?][」』”"’)）]*\s*$/.test(sentence);
  let end = sentences.length;
  while (end > 0 && !asks(sentences[end - 1])) end--;
  let start = end;
  while (start > 0 && asks(sentences[start - 1])) start--;
  const whole = sentences.length === 1;
  const ask = (whole ? question : sentences.slice(start, end).join("")).trim();
  if (!ask || widthOf(ask) > ASK_WIDTH) return null;
  return { ask, why: whole ? "" : [...sentences.slice(0, start), ...sentences.slice(end)].join("").trim() };
}

/** "1 小时 50 分", "25 分钟": how long until something, in whole minutes. */
export function untilText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000)), h = Math.floor(minutes / 60), m = minutes % 60;
  if (!h) return t("today.left.m", { m });
  return m ? t("today.left.hm", { h, m }) : t("today.left.h", { h });
}

/** The page's one line, in the top bar: the day by its counts. The page's own first sentence says what is next, so
 * this does not say it again. Also what Zirma hears with a question asked from here. */
export function todaySummary(state: StateResponse, now: number = Date.now()): string {
  const model = todayModel(state, now);
  const parts = [
    model.calendar === "none" ? t("today.noCalendar") : model.passed ? t("today.sum.events", { n: model.passed }) : t("today.sum.noEvents"),
    ...(model.unfinished.length ? [t("today.sum.todos", { n: model.unfinished.length })] : []),
    ...(model.waiting.count ? [t("today.sum.waiting", { n: model.waiting.count })] : []),
  ];
  return parts.join(" · ");
}
