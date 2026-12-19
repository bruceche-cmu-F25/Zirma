import assert from "node:assert/strict";
import { test } from "node:test";
import type { Proposal, Run } from "@zirma/protocol";
import type { CalendarEvent } from "@zirma/module-calendar/types";
import { setLocale } from "@zirma/words/dict";
import type { Item } from "../src/pages/todo/model.ts";
import { landedTodo, NOTHING_SAID, saidOf, slipWhen, toldText } from "../src/pages/todo/said.ts";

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
const add = (title: string, when: unknown) => ({ op: "calendar.add", input: { title, when }, preview: title });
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
  ], todos, events);
  assert.deepEqual([...said.slips].map(([id, slip]) => [id, slip.proposal.id, slip.clash]), [["a", "p1", ["组会", "羽毛球"]], ["v", "p2", []]]);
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
