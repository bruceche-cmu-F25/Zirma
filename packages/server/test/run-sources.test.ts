import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claimNextRun, CORE_MIGRATIONS, createAutomation, deleteAutomation, finishRun, openWorld, runAutomationNow } from "@zirma/core";
import { composeHistory, composePrompt } from "@zirma/engine-pi";
import { calendarModule } from "@zirma/module-calendar";
import { mailModule } from "@zirma/module-mail";
import { todoModule } from "@zirma/module-todo";
import { readSources } from "../src/source-reads.ts";
import { sourcesToday, runSources } from "../src/run-sources.ts";

const date = "2026-11-20", timezone = "America/Los_Angeles";
/** The modules that read a run's sources from their own tools. */
const MODULES = [calendarModule, todoModule, mailModule];
test("brief sources use the edition day, keep actual due tasks and opened mail, and distinguish unreadable from empty", () => {
  const day = (text: string) => ({ name: "calendar_list", args: {}, text });
  const tasks = (lines: string[]) => ({ name: "todo_list", args: {}, text: `Today is ${date} (user's local date).\n${lines.join("\n")}` });
  const mail = { name: "mail_read", args: { id: "msg" }, text: "From: Example <a@example.test>\nTo: B\nDate: today\nSubject: FYI\n\nprivate body" };
  const learn = { id: "learn", name: "Learning", k: "violet" as const, sample: true };
  const result = readSources(date, timezone, [
    day("Thu 2026-11-19\n  10:00–11:30 Yesterday [past]\nFri 2026-11-20\n  …–01:00 Continuing [a]\n  all day Event (fall) [b]\nSat 2026-11-21: nothing"),
    tasks(["[ ] task7  Homework (part A) [area: learn] (due today) (by 12:00)", "[ ] old  Call (in progress) (overdue, was due 2026-11-17)",
      "[ ] range  Read (2026-11-18 – 2026-11-20)", "[ ] done-soon  Later (due tomorrow)", "[x] past  Done (was due 2026-11-16)",
      "[ ] maybe  Proposed (due today) (your suggestion; the user has not kept it yet)", "[ ] track  Open-ended (planned 2026-11-20, not a deadline)"]),
    mail, mail, { name: "mail_read", args: { id: "other" }, text: "No such message" },
  ], [learn], MODULES);
  assert.deepEqual(result, {
    date, timezone,
    calendar: [{ id: "a", title: "Continuing", allDay: false, start: null, end: "01:00" }, { id: "b", title: "Event (fall)", allDay: true, start: null, end: null }],
    todos: [{ id: "task7", title: "Homework (part A)", due: date, at: "12:00", overdue: false, area: learn },
      { id: "old", title: "Call", due: "2026-11-17", overdue: true }, { id: "range", title: "Read", due: date, overdue: false }],
    mail: [{ id: "msg", from: "Example <a@example.test>", subject: "FYI" }],
  });
  assert.deepEqual(readSources(date, timezone, [day("Fri 2026-11-20: nothing"), tasks(["No open todos."]), { name: "mail_list", args: {}, text: "No mail matches." }], [], MODULES),
    { date, timezone, calendar: [], todos: [], mail: [] });
  assert.deepEqual(readSources(date, timezone, [day("Fri 2026-11-20: nothing\nCould not read a@example.test just now (offline); this may be out of date."),
    tasks(["Unknown format"]), { name: "mail_list", args: {}, text: "The user's mail is not connected." }], [], MODULES), { date, timezone, calendar: null, todos: null, mail: null });
  // Each module reads only its own tools' results; a module that is not here reads nothing, and its entry is absent.
  const todosOnly = readSources(date, timezone, [day("Fri 2026-11-20: nothing"), tasks(["No open todos."])], [], [todoModule]);
  assert.deepEqual(todosOnly, { date, timezone, todos: [] });
});

test("a completed automation run reads only its actual transcript branch, prompt, tool calls and final reply, also after its rule is deleted", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "alfred-brief-sources-"));
  const world = openWorld(join(dir, "world.sqlite"), CORE_MIGRATIONS);
  t.after(() => world.close());
  const time = (ms: number) => Date.parse("2026-11-20T15:30:00.000Z") + ms;
  const stamp = (ms: number) => new Date(time(ms)).toISOString();
  const schedule = { at: "07:30", days: [5] };
  const rule = createAutomation(world, { template: "brief", schedule }, time(0));
  const run = runAutomationNow(world, rule.id, "once", { profile: "automation", now: time(10) });
  claimNextRun(world, "worker", { now: time(15) });
  const done = finishRun(world, run.id, "worker", { status: "completed", reply: "Today's report" }, { now: time(120) });
  const folder = join(dir, "engine", "sessions", run.conversationId);
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "session.jsonl");
  const rec = (id: string, parentId: string, ms: number, message: unknown) => ({ type: "message", id, parentId, timestamp: stamp(ms), message });
  const text = (value: string) => [{ type: "text", text: value }];
  const prompt = (zone: string) => ({ role: "user", content: text(`Earlier context\n\n---\n\nToday is ${date} (Friday), timezone ${zone}.\n\n${run.goal}`) });
  const tool = (id: string, name: string) => ({ type: "toolCall", id, name, arguments: {} });
  const returned = (id: string, name: string, value: string) => ({ role: "toolResult", toolName: name, toolCallId: id, content: text(value) });
  const assistant = (value: string) => ({ role: "assistant", content: text(value) });
  const transcript = [
    rec("previous", "", 0, prompt("UTC")), rec("previous-end", "previous", 9, assistant("Today's report")),
    rec("user", "previous-end", 20, prompt(timezone)),
    rec("calls", "user", 30, { role: "assistant", content: [tool("c", "calendar_list"), tool("t", "todo_list")] }),
    rec("calendar", "calls", 40, returned("c", "calendar_list", "Fri 2026-11-20\n  09:00–10:00 Original title [immutable]")),
    rec("side", "calendar", 48, returned("t", "todo_list", `Today is ${date} (user's local date).\n[ ] fake  Other branch (due today)`)),
    rec("mismatch", "calendar", 54, returned("unmatched", "todo_list", `Today is ${date} (user's local date).\nNo open todos.`)),
    rec("end", "mismatch", 110, assistant("Today's report")),
    rec("tomorrow", "end", 1000, prompt("UTC")), rec("tomorrow-end", "tomorrow", 1200, assistant("Today's report")),
  ];
  writeFileSync(file, transcript.map((row) => JSON.stringify(row)).join("\n"));
  const expected = { date, timezone, calendar: [{ id: "immutable", title: "Original title", start: "09:00", end: "10:00", allDay: false }], todos: null, mail: null };
  assert.deepEqual(await runSources(world, done, MODULES), expected);
  const custom = createAutomation(world, { name: "Morning brief", goal: run.goal, schedule }, time(500));
  assert.deepEqual(await runSources(world, { ...done, automationId: custom.id }, MODULES), expected, "any automation's run has its sources, not only the sample's");
  assert.equal(await runSources(world, { ...done, outcome: { ...done.outcome!, reply: "Something else" } }, MODULES), null);
  deleteAutomation(world, rule.id, time(500));
  assert.deepEqual(await runSources(world, done, MODULES), expected);
  renameSync(file, file + ".removed");
  assert.equal(await runSources(world, done, MODULES), null);
});

test("with a session file per firing, a run's sources come from its own file, read from the prompt the engine writes; files written before it started are not read", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zirma-firing-sources-"));
  const world = openWorld(join(dir, "world.sqlite"), CORE_MIGRATIONS);
  t.after(() => world.close());
  const start = Date.now() - 60_000;
  const stamp = (ms: number) => new Date(start + ms).toISOString();
  const rule = createAutomation(world, { template: "brief", schedule: { at: "07:30", days: [5] } }, start);
  const run = runAutomationNow(world, rule.id, "fresh", { profile: "automation", now: start + 10 });
  claimNextRun(world, "worker", { now: start + 15 });
  const done = finishRun(world, run.id, "worker", { status: "completed", reply: "Today's report" }, { now: start + 120 });
  const folder = join(dir, "engine", "sessions", run.conversationId);
  mkdirSync(folder, { recursive: true });
  const text = (value: string) => [{ type: "text", text: value }];
  // What the engine sends the model: its own header, and for a rule that goes on from its last result, that result
  // first (which may hold a `---` of its own).
  const header = composePrompt({ today: date, now: "07:30", timezone, goal: run.goal });
  const carried = `${composeHistory({ history: [{ role: "user", text: "(The previous run.)" }, { role: "assistant", text: "Yesterday\n\n---\n\nToday is 2020-01-01 (Wednesday), timezone UTC." }] })}\n\n---\n\n`;
  const firing = (prefix: string, event: string, before = "") => [
    { type: "message", id: `${prefix}-user`, parentId: "", timestamp: stamp(20), message: { role: "user", content: text(before + header) } },
    { type: "message", id: `${prefix}-call`, parentId: `${prefix}-user`, timestamp: stamp(30), message: { role: "assistant", content: [{ type: "toolCall", id: "c", name: "calendar_list", arguments: {} }] } },
    { type: "message", id: `${prefix}-cal`, parentId: `${prefix}-call`, timestamp: stamp(40), message: { role: "toolResult", toolName: "calendar_list", toolCallId: "c", content: text(`Fri 2026-11-20\n  09:00–10:00 ${event} [${prefix}]`) } },
    { type: "message", id: `${prefix}-end`, parentId: `${prefix}-cal`, timestamp: stamp(110), message: { role: "assistant", content: text("Today's report") } },
  ].map((row) => JSON.stringify(row)).join("\n");
  // An earlier firing's file that, read, would make the run's own ambiguous: it was last written before the run began.
  const earlier = join(folder, "2026-11-19.jsonl");
  writeFileSync(earlier, firing("old", "Yesterday's"));
  utimesSync(earlier, new Date(start - 86_400_000), new Date(start - 86_400_000));
  writeFileSync(join(folder, "2026-11-20.jsonl"), firing("new", "Today's"));
  assert.deepEqual((await runSources(world, done, MODULES))?.calendar, [{ id: "new", title: "Today's", start: "09:00", end: "10:00", allDay: false }]);
  utimesSync(earlier, new Date(), new Date());
  assert.equal(await runSources(world, done, MODULES), null, "two files that both hold the run are not guessed between");
  rmSync(earlier);
  writeFileSync(join(folder, "2026-11-20.jsonl"), firing("new", "Today's", carried));
  assert.deepEqual((await runSources(world, done, MODULES))?.date, date, "given the last result first, the header is still found, and its date is today's");
});

test("each module lays what it knows of its own things today over the record; one that knows nothing leaves it as it was", () => {
  const world = openWorld(":memory:", CORE_MIGRATIONS);
  try {
    const record = {
      date, timezone, todos: null,
      calendar: [{ id: "kept", title: "Lecture", start: "09:00", end: "10:00", allDay: false }],
      mail: [{ id: "opened", from: "Example <a@example.test>", subject: "Sign-in" }],
    };
    const heard: string[] = [];
    const colours = { sourcesToday: (_world: unknown, read: Readonly<Record<string, unknown>>) => ({ calendar: (read.calendar as typeof record.calendar).map((event) => ({ ...event, k: "violet" })) }) };
    const cites = { sourcesToday: (_world: unknown, read: Readonly<Record<string, unknown>>, reply: string) => { heard.push(reply, String((read.calendar as Array<{ k?: string }>)[0].k)); return { cited: [{ id: "opened", from: "Example", subject: "Sign-in", key: "a@example.test|opened" }] }; } };
    const silent = { sourcesToday: () => ({}) }, none = {};
    assert.deepEqual(sourcesToday(world, [colours, none, cites, silent], record, "the reply"), {
      ...record,
      calendar: [{ ...record.calendar[0], k: "violet" }],
      cited: [{ id: "opened", from: "Example", subject: "Sign-in", key: "a@example.test|opened" }],
    });
    assert.deepEqual(heard, ["the reply", "violet"], "a module is handed the reply, and the record as the ones before it left it");
    assert.deepEqual(sourcesToday(world, [none, silent], record, ""), record);
  } finally {
    world.close();
  }
});
