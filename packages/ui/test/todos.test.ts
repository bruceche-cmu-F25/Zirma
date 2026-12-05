import assert from "node:assert/strict";
import { test } from "node:test";
import type { CalendarEvent } from "@zirma/module-calendar/types";
import { setLocale } from "@zirma/words/dict";
import { dayWord } from "../src/pages/todo/days.ts";
import {
  areaChips, dayGroups, daysOffIn, dueLabel, dueTime, fillLanes, laneDaysOff, lanesFor, notYet, quickDays, restOfToday, streakOf, waited, type Item,
} from "../src/pages/todo/model.ts";

/** A Tuesday: this week runs to Sunday the 29th. */
const TODAY = "2026-11-24";
const todo = (id: string, extra: Partial<Item> = {}): Item => ({ id, title: id, done: false, createdAt: "2026-11-24T08:00:00", revision: `r-${id}`, ...extra });
const event = (id: string, extra: Partial<CalendarEvent>): CalendarEvent => ({
  id, account: "me@example.com", calendarId: "c", calendar: "Personal", title: id, allDay: false, startDate: TODAY, endDate: TODAY,
  attendees: 1, k: "teal", editable: true, invited: false, ...extra,
});
const daily = { kind: "calendar" as const, ref: "cal:gym", label: "Personal", repeat: { days: [0, 1, 2, 3, 4, 5, 6], at: "07:00" } };

test("a day is said by how far it is: today, tomorrow, this week's and next week's weekdays, then the date", () => {
  setLocale("en");
  assert.equal(dayWord(TODAY, TODAY), "Today");
  assert.equal(dayWord("2026-11-25", TODAY), "Tomorrow");
  assert.equal(dayWord("2026-11-21", TODAY), "Overdue · 11/21");
  assert.equal(dayWord("2026-11-29", TODAY), "Sun");
  assert.equal(dayWord("2026-11-30", TODAY), "Mon", "under a week away is its weekday, even past Sunday");
  assert.equal(dayWord("2026-12-01", TODAY), "Next Tue");
  assert.equal(dayWord("2026-12-07", TODAY), "12/7");
});

test("when a todo is due: its day and hour, a range by its two dates, and the minute it falls due", () => {
  setLocale("en");
  assert.equal(dueLabel(todo("a", { due: "2026-11-25", at: "09:30" }), TODAY), "Tomorrow 09:30");
  assert.equal(dueLabel(todo("b", { startDate: "2026-11-23", due: "2026-11-27" }), TODAY), "11/23 – 11/27");
  assert.equal(dueLabel(todo("c"), TODAY), null);
  assert.equal(dueTime(todo("d", { due: TODAY, at: "15:00" })), new Date(2026, 10, 24, 15, 0).getTime());
  assert.equal(dueTime(todo("e", { due: TODAY })), new Date(2026, 10, 25).getTime(), "a day without an hour is due when it ends");
});

test("what repeats daily counts its streak back from the day before its next time, and is ticked only on its day", () => {
  const next = todo("gym", { due: "2026-11-25", source: daily });
  const done = (due: string) => todo(`gym-${due}`, { due, done: true, source: daily });
  assert.equal(streakOf(next, [next, done("2026-11-24"), done("2026-11-23"), done("2026-11-21")]), 2, "a day missed ends it");
  assert.equal(streakOf(todo("choir", { due: "2026-11-25", source: { ...daily, repeat: { days: [1, 3] } } }), [done("2026-11-24")]), 0, "only daily ones");
  assert.equal(notYet(next, TODAY), true);
  assert.equal(notYet(next, "2026-11-25"), false);
});

test("only the user's own and Zirma's todos say how long they have waited", () => {
  assert.equal(waited(todo("old", { createdAt: "2026-11-10T09:00:00" }), TODAY), 14);
  assert.equal(waited(todo("cal", { createdAt: "2026-11-10T09:00:00", source: { kind: "calendar", ref: "cal:x", label: "Personal" } }), TODAY), 0);
  assert.equal(waited(todo("done", { createdAt: "2026-11-10T09:00:00", done: true }), TODAY), 0);
});

test("the list groups late, each of the next two weeks' days, later, and any time; a running range is today's", () => {
  const groups = dayGroups([
    todo("late", { due: "2026-11-21" }), todo("running", { startDate: "2026-11-23", due: "2026-11-27" }), todo("fri", { due: "2026-11-27" }),
    todo("starts", { startDate: "2026-11-26", due: "2026-11-30" }), todo("far", { due: "2026-12-08" }), todo("any"),
  ], TODAY);
  const ids = (key: string) => groups.get(key)?.map((one) => one.id);
  assert.deepEqual(ids("late"), ["late"]);
  assert.deepEqual(ids(TODAY), ["running"]);
  assert.deepEqual(ids("2026-11-26"), ["starts"], "under its first day");
  assert.deepEqual(ids("2026-11-27"), ["fri"]);
  assert.deepEqual(ids("later"), ["far"], "fourteen days on");
  assert.deepEqual(ids("any"), ["any"]);
});

test("the board's lanes: today with what is late, tomorrow, the rest of the week when there is one, later, any time", () => {
  setLocale("en");
  const lanes = lanesFor(TODAY);
  assert.deepEqual(lanes.map((lane) => [lane.id, lane.to, lane.days]), [
    ["today", TODAY, { from: TODAY, until: TODAY }],
    ["tomorrow", "2026-11-25", { from: "2026-11-25", until: "2026-11-25" }],
    ["week", "2026-11-26", { from: "2026-11-26", until: "2026-11-29" }],
    ["later", "2026-11-30", { from: "2026-11-30", until: "9999" }],
    ["any", "", null],
  ]);
  assert.deepEqual(lanesFor("2026-11-28").map((lane) => lane.id), ["today", "tomorrow", "later", "any"], "a Saturday has no rest of the week");
  assert.equal(lanesFor("2026-11-29").find((lane) => lane.id === "later")!.to, "2026-12-01", "on a Sunday, later starts after tomorrow");

  const filled = fillLanes(lanes, [todo("late", { due: "2026-11-21" }), todo("range", { startDate: "2026-11-25", due: "2026-11-27" }), todo("sat", { due: "2026-11-28" }), todo("dec", { due: "2026-12-03" }), todo("any")]);
  assert.deepEqual(filled.map(({ lane, items }) => [lane.id, items.map((one) => one.id)]), [
    ["today", ["late"]], ["tomorrow", ["range"]], ["week", ["sat"]], ["later", ["dec"]], ["any", ["any"]],
  ]);
  const holiday = [{ from: "2026-11-27", to: "2026-11-27", title: "Holiday" }];
  assert.deepEqual(laneDaysOff(lanes[2], holiday), holiday);
  assert.deepEqual(laneDaysOff(lanes[1], holiday), []);
  assert.deepEqual(laneDaysOff(lanes[4], holiday), []);
  const running = todo("running", { startDate: "2026-11-23", due: "2026-11-27" });
  assert.deepEqual(lanes.filter((lane) => lane.test(running)).map((lane) => lane.id), ["today"], "a card is in one lane: dropped back there, it keeps its days");
});

test("the rest of today: free stretches between events, up to the next deadline when it is today's", () => {
  const now = new Date(2026, 10, 24, 10, 0).getTime();
  const events = [
    event("meeting", { start: "2026-11-24T11:00:00", end: "2026-11-24T12:00:00" }),
    event("hours", { start: "2026-11-24T16:00:00", end: "2026-11-24T17:30:00" }),
    event("declined", { start: "2026-11-24T13:00:00", end: "2026-11-24T14:00:00", response: "declined" }),
    event("over", { start: "2026-11-24T08:00:00", end: "2026-11-24T09:00:00" }),
  ];
  const rest = restOfToday([todo("review", { due: TODAY, at: "15:00" }), todo("later", { due: "2026-11-25", at: "09:30" })], events, TODAY, now);
  assert.equal(rest.next?.id, "review");
  assert.deepEqual(rest.busy.map(({ event: one }) => one.id), ["meeting", "hours"], "neither declined nor over");
  assert.deepEqual(rest.frees, [[600, 660], [720, 900]]);
  assert.equal(rest.free, 240);
  assert.equal(restOfToday([], events, TODAY, now).free, 60 + 240 + 390, "with no deadline today, to midnight");

  const deadlines = restOfToday([todo("passed", { due: TODAY, at: "08:30" }), todo("this-hour", { due: TODAY, at: "10:00" }), todo("review", { due: TODAY, at: "15:00" })], [], TODAY, now + 20 * 60_000).deadlines;
  assert.deepEqual(deadlines.map(({ todo: one, minute }) => [one.id, minute]), [["this-hour", 600], ["review", 900]], "one that passed before this hour is the list's, as late");
});

test("one tap puts a todo on today, tomorrow or next Monday; on a Sunday next Monday is tomorrow, so it is said once", () => {
  setLocale("en");
  assert.deepEqual(quickDays(TODAY), [[TODAY, "Today"], ["2026-11-25", "Tomorrow"], ["2026-11-30", "Next Mon"]]);
  assert.deepEqual(quickDays("2026-11-29"), [["2026-11-29", "Today"], ["2026-11-30", "Tomorrow"]]);
});

test("days off come from all-day events named by the user's words, each once, in order", () => {
  const off = daysOffIn([
    event("b", { allDay: true, title: "Spring break ", startDate: "2026-12-01", endDate: "2026-12-05" }),
    event("a", { allDay: true, title: "Holiday", startDate: "2026-11-27", endDate: "2026-11-27" }),
    event("a2", { allDay: true, title: "Holiday", startDate: "2026-11-27", endDate: "2026-11-27", calendarId: "other" }),
    event("timed", { title: "Holiday party", start: "2026-11-27T18:00:00", end: "2026-11-27T20:00:00" }),
  ], ["holiday", "break"]);
  assert.deepEqual(off, [{ from: "2026-11-27", to: "2026-11-27", title: "Holiday" }, { from: "2026-12-01", to: "2026-12-05", title: "Spring break" }]);
});

test("the area chips: each area in use, and no area only beside some that have one", () => {
  setLocale("en");
  const areas = [{ id: "w", name: "Work", k: "blue", sample: false }, { id: "h", name: "Home", k: "green", sample: false }];
  assert.deepEqual(areaChips(areas, [todo("a", { area: "w" }), todo("b")], "all").map((chip) => [chip.id, chip.count]), [["all", 2], ["w", 1], ["none", 1]]);
  assert.deepEqual(areaChips(areas, [todo("a"), todo("b")], "all").map((chip) => chip.id), ["all"]);
  assert.deepEqual(areaChips(areas, [todo("a")], "h").map((chip) => chip.id), ["all", "h", "none"], "the area being looked at stays, with nothing open in it");
});
