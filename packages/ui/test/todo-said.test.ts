import assert from "node:assert/strict";
import { test } from "node:test";
import type { Proposal, Run } from "@zirma/protocol";
import type { CalendarEvent, CalendarSource } from "@zirma/module-calendar/types";
import { readingLines } from "../src/pages/calendar/model.ts";
import { setLocale } from "@zirma/words/dict";
import type { Item } from "../src/pages/todo/model.ts";
import { landedTodo, NOTHING_SAID, plain, saidOf, slipWhen, toldText } from "../src/shell/said.ts";

/** A Friday. */
const TODAY = "2026-12-18";
const todo = (id: string, extra: Partial<Item> = {}): Item => ({ id, title: id, done: false, createdAt: "2026-12-18T08:00:00", revision: `r-${id}`, ...extra });
const run = (id: string, state: Run["state"], context: Run["context"]): Run => ({
  id, requestId: id, conversationId: `c-${id}`, goal: "x", profile: "assistant", state, createdAt: "", updatedAt: "", attempt: 1, leaseOwner: null, leaseUntil: null,
  cancelRequested: false, outcome: null, request: null, context, automationId: null,
});
const landed = (todoId: string) => ({ view: "todo.list", selection: { id: `todo:${todoId}`, action: "landed" as const } });
const at = (local: string) => new Date(local).toISOString();
const proposal = (id: string, runId: string, steps: Proposal["steps"], extra: Partial<Proposal> = {}): Proposal => ({
  id, state: "open", title: "", summary: "", steps, subjects: [], openedSeq: 1, runId, conversationId: null, createdAt: "", updatedAt: "", expiresAt: "", decidedAt: null, outcome: null, ...extra,
});
const add = (title: string, when: unknown, extra: object = {}) => ({ op: "calendar.add", input: { account: "me@example.com", calendarId: "c", eventId: `ev${title.length}`, title, when, ...extra }, preview: title });
/** One account, as its last read went (one that went through, unless said otherwise). */
const source = (extra: Partial<CalendarSource> = {}): CalendarSource => ({ account: "me@example.com", syncedAt: "2026-12-18T08:00:00", error: null, reconnect: false, canWrite: true, calendars: [], ...extra } as CalendarSource);
/** The calendar as read from the 1st to the end of January. */
const seen = (events: CalendarEvent[] = [], pending: object[] = [], sources: CalendarSource[] = [source()]) => ({ events, pending: pending as never, sources, from: "2026-11-24", to: "2027-02-07" });
const busy = (title: string, start: string, end: string): CalendarEvent => ({
  id: title, account: "me@example.com", calendarId: "c", calendar: "Personal", title, allDay: false, startDate: start.slice(0, 10), endDate: end.slice(0, 10), start: at(start), end: at(end),
  attendees: 1, k: "teal", editable: true, invited: false,
});

test("a todo is being read while the run its line went to is still going, and only then", () => {
  assert.equal(landedTodo(run("r", "running", landed("a"))), "a");
  assert.equal(landedTodo(run("r", "running", { view: "todo.list", selection: { id: "todo:a" } })), null, "picked and asked about is not put down");
  assert.equal(landedTodo(run("r", "running", { view: "note.list", selection: { id: "手冲", action: "landed" } })), null, "another page's thing");
  const said = saidOf([run("r1", "running", landed("a")), run("r2", "queued", landed("b")), run("r3", "completed", landed("c")), run("r4", "running", null)], [], []);
  assert.deepEqual([...said.reading].sort(), ["a", "b"]);
  assert.equal(saidOf([run("r3", "completed", landed("c"))], [], []), NOTHING_SAID, "nothing going: the same nothing each time");
});

test("the event proposed for a line waits on the row of its todo, with what it runs into", () => {
  const runs = [run("r1", "completed", landed("a")), run("r2", "completed", landed("b")), run("r9", "completed", { view: "todo.list" })];
  const brunch = add("吃早茶", { start: at("2026-12-19T09:00"), end: at("2026-12-19T13:00") });
  const visa = add("面签", { start: at("2026-12-20T10:00"), end: at("2026-12-20T11:00") });
  const todos = [todo("a", { title: "吃早茶", due: "2026-12-19", at: "09:00" }), todo("b", { title: "写周报", due: TODAY }), todo("v", { title: "面签", due: "2026-12-20", at: "10:00" })];
  const events = [busy("组会", "2026-12-19T10:00", "2026-12-19T11:00"), busy("羽毛球", "2026-12-19T11:00", "2026-12-19T12:00"), busy("晚饭", "2026-12-19T18:00", "2026-12-19T19:00")];
  const said = saidOf(runs, [
    proposal("p1", "r1", [brunch]),
    // Two things in one line: the event's slip is on the event's todo, not on the one the line landed as.
    proposal("p2", "r2", [visa]),
    // Not from a line put down, decided already, or shown only where its module shows it: no slip.
    proposal("p3", "r9", [brunch]), proposal("p4", "r1", [brunch], { state: "declined" }), proposal("p5", "r1", [brunch], { quiet: true }),
    proposal("p6", "r1", [{ op: "mail.send", input: {}, preview: "" }]),
  ], todos, seen(events));
  assert.deepEqual([...said.slips].map(([id, slip]) => [id, slip.proposal.id, slip.clash]), [["a", "p1", ["组会", "羽毛球"]], ["v", "p2", []]]);
  assert.deepEqual(said.slips.get("a")!.made, { account: "me@example.com", id: "c:ev3" }, "the event it will be, to take it back");
  // Its todo went meanwhile: the slip stays with the todo the line landed as.
  assert.deepEqual([...saidOf(runs, [proposal("p2", "r2", [visa])], todos.slice(0, 2)).slips.keys()], ["b"]);

  setLocale("zh");
  assert.equal(slipWhen(said.slips.get("a")!.when, TODAY), "明天 09:00–13:00");
  assert.equal(slipWhen({ date: "2026-12-20" }, TODAY), "周日 · 全天");
  setLocale("en");
  assert.equal(slipWhen(said.slips.get("a")!.when, TODAY), "Tomorrow 09:00–13:00");
});

test("once read, the line at the foot says where the todo is, or how many were put down", () => {
  setLocale("zh");
  assert.equal(toldText([todo("a", { title: "吃早茶", due: "2026-12-19", at: "09:00" })], TODAY), "「吃早茶」记在明天 09:00");
  assert.equal(toldText([todo("a", { title: "取快递", due: TODAY })], TODAY), "「取快递」记在今天");
  assert.equal(toldText([todo("a", { title: "整理相册" })], TODAY), "「整理相册」记在以后再说");
  assert.equal(toldText([todo("a", { title: "面试", due: "2027-01-08", at: "14:30" })], TODAY), "「面试」记在1/8 周五 14:30");
  assert.equal(toldText([todo("a", { title: "把去年所有的发票都按月份整理出来交给会计核对一遍再存档", due: TODAY })], TODAY), "「把去年所有的发票都按月份整理出来交给会计核对一…」记在今天");
  assert.equal(toldText([todo("a"), todo("b")], TODAY), "记下 2 件");
  setLocale("en");
  assert.equal(toldText([todo("a", { title: "Call the landlord", due: "2026-12-19", at: "16:00" })], TODAY), "“Call the landlord” → Tomorrow 16:00");
});

test("an event goes straight into the calendar only when the words said its day and hour, the calendar is known then and nothing is in the way", () => {
  const typed = (id: string, said: string, extra: Partial<Item> = {}) => todo(id, { title: said, said, due: TODAY, ...extra });
  const meeting = add("和李雷开会", { start: at("2026-12-19T15:00"), end: at("2026-12-19T16:00") });
  const slipFor = (words: string, step: ReturnType<typeof add>, calendar = seen(), extra: Partial<Proposal> = {}) =>
    saidOf([run("r1", "completed", landed("a"))], [proposal("p1", "r1", [step], extra)], [typed("a", words)], calendar).slips.get("a")!;

  const said = slipFor("明天下午3点和李雷开会", meeting);
  assert.deepEqual([said.start, said.known, said.clash, plain(said)], ["said", true, [], true]);
  // Something is there then; or the user declined it, which is nothing in the way.
  const busyThen = busy("组会", "2026-12-19T15:30", "2026-12-19T16:30");
  assert.equal(plain(slipFor("明天下午3点和李雷开会", meeting, seen([busyThen]))), false);
  assert.equal(plain(slipFor("明天下午3点和李雷开会", meeting, seen([{ ...busyThen, response: "declined" }]))), true);
  // The hour is a guess, or the rules read another time.
  const dinner = slipFor("明天晚上和阿杰吃饭", add("和阿杰吃饭", { start: at("2026-12-19T18:30"), end: at("2026-12-19T20:00") }));
  assert.deepEqual([dinner.start, plain(dinner)], ["guessed", false]);
  assert.equal(plain(slipFor("后天下午3点和李雷开会", meeting)), false);
  // The calendar has not been read for that day (past what the mirror holds), or there is no calendar to know.
  const far = slipFor("3月8号下午3点复查", add("复查", { start: at("2027-03-08T15:00"), end: at("2027-03-08T16:00") }));
  assert.deepEqual([far.start, far.known, plain(far)], ["said", false, false]);
  assert.equal(plain(slipFor("明天下午3点和李雷开会", meeting, { events: [] })), false);
  // The last read of an account did not go through (or it must be connected again, or was never read): what is here
  // is an older calendar, and an empty hour in it is not known to be empty.
  for (const stale of [{ error: "sync failed" }, { reconnect: true }, { syncedAt: null }]) {
    const old = slipFor("明天下午3点和李雷开会", meeting, seen([], [], [source(), source({ account: "work@example.com", ...stale })]));
    assert.deepEqual([old.known, plain(old)], [false, false], JSON.stringify(stale));
  }
  assert.equal(slipFor("明天下午3点和李雷开会", meeting, seen([], [], [])).known, false, "no account read at all");
  // What is on its way to Google counts as the calendar page shows it: an event added then, one moved into the hour,
  // and not one taken out of it.
  const mine = { account: "me@example.com", calendarId: "c" };
  const gym = slipFor("明天下午3点和李雷开会", meeting, seen([], [{ id: "c:x", ...mine, added: true, title: "健身", when: { start: at("2026-12-19T15:00"), end: at("2026-12-19T16:00") } }]));
  assert.deepEqual([gym.clash, plain(gym)], [["健身"], false]);
  const elsewhere = { ...busy("组会", "2026-12-19T10:00", "2026-12-19T11:00"), id: "c:z" };
  const moved = slipFor("明天下午3点和李雷开会", meeting, seen([elsewhere], [{ id: "c:z", ...mine, added: false, when: { start: at("2026-12-19T15:30"), end: at("2026-12-19T16:30") } }]));
  assert.deepEqual([moved.clash, plain(moved)], [["组会"], false]);
  const removed = slipFor("明天下午3点和李雷开会", meeting, seen([{ ...busyThen, id: "c:z" }], [{ id: "c:z", ...mine, added: false, removed: true }]));
  assert.deepEqual([removed.clash, plain(removed)], [[], true]);
  // A time the words give as what it is due by is not when it is, whatever hour the model proposed.
  const due = slipFor("明天下午3点前交报告", add("交报告", meeting.input.when));
  assert.deepEqual([due.start, plain(due)], ["unsure", false]);
  // It repeats, it comes with another step, or something it touches changed since: one tap, as before. The first two
  // are more than the row's one line says (`alone`), so the row lists every step before the tap.
  assert.equal(said.alone, true);
  const weekly = slipFor("明天下午3点和李雷开会", add("和李雷开会", meeting.input.when, { repeat: { every: "week" } }));
  assert.deepEqual([weekly.alone, plain(weekly)], [false, false]);
  const two = saidOf([run("r1", "completed", landed("a"))], [proposal("p1", "r1", [meeting, add("另一个", { date: "2026-12-20" })])], [typed("a", "明天下午3点和李雷开会")], seen()).slips.get("a")!;
  assert.deepEqual([two.alone, plain(two)], [false, false]);
  assert.equal(plain(slipFor("明天下午3点和李雷开会", meeting, seen(), { stale: true })), false);
  // The words are read from the day they were typed, not from today.
  const yesterday = saidOf([run("r1", "completed", landed("a"))], [proposal("p1", "r1", [meeting])], [typed("a", "后天下午3点和李雷开会", { createdAt: "2026-12-17T21:00:00" })], seen()).slips.get("a")!;
  assert.equal(yesterday.start, "said");
});

test("a todo whose event is in the calendar, or on its way there, says so", () => {
  const todos = [
    todo("a", { title: "和李雷开会", due: "2026-12-19", at: "15:00" }), todo("b", { title: "面签", due: "2026-12-20", at: "10:00" }),
    todo("c", { title: "和李雷开会", due: "2026-12-20", at: "15:00" }), todo("d", { title: "组会", due: "2026-12-19", at: "10:00", source: { kind: "calendar", ref: "calendar:x", label: "Personal" } }),
    todo("e", { title: "交报告", due: "2026-12-19" }),
  ];
  const said = saidOf([], [], todos, seen(
    [busy("和李雷开会", "2026-12-19T15:00", "2026-12-19T16:00"), busy("组会", "2026-12-19T10:00", "2026-12-19T11:00")],
    [{ id: "c:x", account: "me@example.com", calendarId: "c", added: true, title: "面签", when: { start: at("2026-12-20T10:00"), end: at("2026-12-20T11:00") } },
      { id: "c:y", account: "me@example.com", calendarId: "c", added: true, title: "和李雷开会", when: { start: at("2026-12-20T15:00"), end: at("2026-12-20T16:00") } },
      { id: "c:y", account: "me@example.com", calendarId: "c", added: false, removed: true }],
  ));
  assert.deepEqual([...said.inCalendar].sort(), ["a", "b"], "there or on its way; not one taken back, not the calendar's own todo, not a todo with no hour");
  setLocale("zh");
  assert.equal(toldText([todos[0]], TODAY, { written: true }), "「和李雷开会」记在明天 15:00，也进了日历");
  setLocale("en");
  assert.equal(toldText([todos[0]], TODAY, { written: true }), "“和李雷开会” → Tomorrow 15:00, and in the calendar");
});

test("the calendar puts the lines typed under it at the top of today while they are read, and no other page's", () => {
  const onCalendar = { ...landed("a"), view: "calendar.week" };
  const runs = [run("r1", "running", onCalendar), run("r2", "running", landed("b")), run("r3", "completed", { ...landed("c"), view: "calendar.week" })];
  const todos = [todo("a"), todo("b"), todo("c")];
  const lines = readingLines(runs, todos, saidOf(runs, [], todos).reading, TODAY);
  assert.deepEqual(lines.map((line) => [line.title, line.startDate, line.reading]), [["a", TODAY, true]]);
});

test("on a page without todos, a line that was only a todo says it is in Todos", () => {
  setLocale("zh");
  assert.equal(toldText([todo("a", { title: "取快递", due: TODAY })], TODAY, { away: true }), "「取快递」记在今天，在待办里");
  assert.equal(toldText([todo("a", { title: "开会", due: TODAY, at: "15:00" })], TODAY, { written: true, away: true }), "「开会」记在今天 15:00，也进了日历");
});
