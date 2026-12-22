/** What a run read of the user's things (run-sources.ts, docs/design/engine-seam.md §3.2 and §7 "来源"): kept call by
 * call for an automation's run, under its lease, from what its tools say they read, never from their words. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claimNextRun, CORE_MIGRATIONS, createAutomation, executeNextRun, getRun, interruptOrphanedRuns, keepRunSources, openWorld, readRunSources, resumeRun,
  runAutomationNow, RUN_LEASE_MS, SOURCE_LIMITS, splitAnswer, submitRun, sweepRuns, withCoreContext,
  type EnginePort, type RunTool, type ToolAnswer, type World,
} from "../src/index.ts";

const world = (): World => openWorld(":memory:", CORE_MIGRATIONS);
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const tool = (name: string, execute: (params: Record<string, unknown>) => string | ToolAnswer): RunTool =>
  ({ name, label: name, description: "", parameters: { type: "object" }, execute });
/** Tools like the modules' readers: words for the model, and what they read. */
const TOOLS: RunTool[] = [
  tool("calendar_list", () => ({ text: "Fri 2026-11-20\n  09:00–10:00 Lecture (Room 3) [a]", sources: { calendar: [{ id: "a", title: "Lecture", start: "09:00", end: "10:00", allDay: false }] } })),
  tool("mail_list", () => ({ text: "[m1] 08:00 · Leo · Contract", sources: { mail: [] } })),
  tool("mail_read", (params) => ({
    text: `From: Leo\nSubject: ${String(params.subject)}\n\nprivate body of ${String(params.id)}`,
    sources: { mail: [{ id: String(params.id), from: "Leo <leo@example.test>", subject: String(params.subject) }] },
  })),
  tool("todo_add", () => "Added"),
];
const rule = (w: World) => createAutomation(w, { name: "Brief", goal: "What is on today?", schedule: { at: "07:30", days: [1, 2, 3, 4, 5, 6, 7] } });
const profiles = { automation: { instructions: "", tools: TOOLS, unattended: true as const }, assistant: { instructions: "", tools: TOOLS } };

/** An engine that makes these calls in turn, and keeps what it was told and what each call answered. */
function calling(calls: Array<[string, Record<string, unknown>]>) {
  const heard: unknown[] = [], told: Array<{ today: string; timezone: string }> = [];
  const engine: EnginePort = {
    async submit(request, signal) {
      told.push({ today: request.today, timezone: request.timezone });
      for (const [name, params] of calls) {
        try { heard.push(await request.tools.find((candidate) => candidate.name === name)!.execute(params, signal)); } catch (error) { heard.push(error); }
      }
      return { reply: "Today's report" };
    },
  };
  return { engine, heard, told };
}
const kept = (w: World) => (w.db.prepare("SELECT kind, entries FROM core_run_sources ORDER BY seq").all() as Array<{ kind: string; entries: string }>);

test("an automation's run keeps what each call read, by kind; the model gets only the words; the record is filed under the day the engine was told", async () => {
  const w = world();
  const run = runAutomationNow(w, rule(w).id, "now", { profile: "automation" });
  const { engine, heard, told } = calling([
    ["calendar_list", {}], ["mail_list", {}], ["mail_read", { id: "m1", subject: "Contract" }], ["mail_read", { id: "m2", subject: "FYI" }],
    ["mail_read", { id: "m1", subject: "Contract (signed)" }], ["todo_add", {}],
  ]);
  await executeNextRun(w, engine, { owner: "home", profiles });
  assert.equal(getRun(w, run.id).run.state, "completed");
  assert.ok(heard.every((answer) => typeof answer === "string"), "the engine is handed words, never the record");
  assert.match(String(heard[2]), /private body of m1/);
  assert.deepEqual(kept(w).map((row) => row.kind), ["calendar", "mail", "mail", "mail", "mail"], "one row a call and kind, the tool that read nothing of the user's has none");
  assert.doesNotMatch(JSON.stringify(kept(w)), /private body|Room 3/, "never the words the model was given");
  assert.deepEqual(readRunSources(w, run.id), {
    date: told[0].today, timezone: told[0].timezone,
    sources: {
      calendar: [{ id: "a", title: "Lecture", start: "09:00", end: "10:00", allDay: false }],
      // An inbox listed (no entries) and three opened messages, one of them twice: the later read stands, in its place.
      mail: [{ id: "m1", from: "Leo <leo@example.test>", subject: "Contract (signed)" }, { id: "m2", from: "Leo <leo@example.test>", subject: "FYI" }],
    },
  });
  assert.equal(told[0].timezone, ZONE);
  w.close();
});

test("a run that is not an automation's keeps nothing; an automation's run that read nothing has its day and no kinds", async () => {
  const w = world();
  const asked = submitRun(w, { requestId: "r1", goal: "What is on today?", profile: "assistant" }).run;
  await executeNextRun(w, calling([["calendar_list", {}], ["mail_list", {}]]).engine, { owner: "home", profiles });
  assert.equal(getRun(w, asked.id).run.state, "completed");
  assert.deepEqual(kept(w), [], "only automations show what they read");

  const quiet = runAutomationNow(w, rule(w).id, "quiet", { profile: "automation" });
  const { engine, told } = calling([["todo_add", {}]]);
  await executeNextRun(w, engine, { owner: "home", profiles });
  assert.deepEqual(readRunSources(w, quiet.id), { date: told[0].today, timezone: told[0].timezone, sources: {} });
  w.close();
});

test("an answer's sources have a shape: a fault in it fails the call loudly and keeps nothing; past the limit the first entries are kept", async () => {
  assert.deepEqual(splitAnswer("plain"), { text: "plain", sources: null });
  assert.deepEqual(splitAnswer({ text: "no record" }), { text: "no record", sources: null });
  const many = Array.from({ length: SOURCE_LIMITS.entries + 5 }, (_, index) => ({ id: `t${index}` }));
  assert.equal(splitAnswer({ text: "", sources: { todos: many } }).sources!.todos.length, SOURCE_LIMITS.entries);
  assert.throws(() => splitAnswer({ text: "", sources: { todos: [{ title: "no id" }] as never } }), /each todos record has the id/);
  assert.throws(() => splitAnswer({ text: "", sources: { "Mail!": [] } }), /not a kind/);
  assert.throws(() => splitAnswer({ text: "", sources: { mail: [{ id: "m", subject: "x".repeat(SOURCE_LIMITS.entryChars) }] } }), /longer than/);
  assert.throws(() => splitAnswer({ text: "", sources: Object.fromEntries(Array.from({ length: SOURCE_LIMITS.kinds + 1 }, (_, index) => [`k${index}`, []])) }), /a few kinds/);
  assert.throws(() => splitAnswer({ sources: {} } as never), /answers with text/);

  const w = world();
  const run = runAutomationNow(w, rule(w).id, "broken", { profile: "automation" });
  const broken = { automation: { instructions: "", unattended: true as const, tools: [tool("mail_read", () => ({ text: "From: Leo", sources: { mail: [{ subject: "no id" }] as never } }))] } };
  const { engine, heard } = calling([["mail_read", {}]]);
  await executeNextRun(w, engine, { owner: "home", profiles: broken });
  assert.ok(heard[0] instanceof TypeError, "the module's fault reaches the run as a failed call");
  assert.deepEqual(getRun(w, run.id).events.filter((event) => event.kind === "run.step").map((event) => event.payload.status), ["started", "failed"]);
  assert.deepEqual(kept(w), []);
  w.close();
});

test("a run that lost its lease writes nothing of what it read", async () => {
  const w = world();
  runAutomationNow(w, rule(w).id, "lapsed", { profile: "automation" });
  const taken = { automation: { instructions: "", unattended: true as const, tools: [tool("mail_list", () => {
    // The lease runs out while the tool reads, and the sweep takes the run back.
    sweepRuns(w, { now: Date.now() + RUN_LEASE_MS + 1 });
    return { text: "[m1] Contract", sources: { mail: [] } };
  })] } };
  const { engine, heard } = calling([["mail_list", {}]]);
  await executeNextRun(w, engine, { owner: "home", profiles: taken });
  assert.match(String(heard[0]), /lease/i);
  assert.deepEqual(kept(w), []);
  w.close();
});

test("only the last attempt's reads count; an attempt begun before the day was recorded has none", () => {
  const w = world();
  const run = runAutomationNow(w, rule(w).id, "twice", { profile: "automation" });
  const read = (id: string) => {
    const attempt = claimNextRun(w, "home")!;
    withCoreContext({ actor: "alfred", run: { id: attempt.id, owner: "home" } }, () => keepRunSources(w, attempt, { calendar: [{ id }] }));
    return attempt;
  };
  assert.equal(read("first").attempt, 1);
  sweepRuns(w, { now: Date.now() + RUN_LEASE_MS + 1000 });
  resumeRun(w, run.id);
  assert.equal(read("second").attempt, 2);
  assert.deepEqual(readRunSources(w, run.id)?.sources, { calendar: [{ id: "second" }] });
  interruptOrphanedRuns(w, "nobody");
  // A version before this one wrote no day on the attempt's start: what it read was never kept.
  w.db.prepare("UPDATE core_events SET payload = json_remove(payload, '$.date', '$.timezone') WHERE run_id = ? AND kind = 'run.started'").run(run.id);
  assert.equal(readRunSources(w, run.id), null);
  w.close();
});
