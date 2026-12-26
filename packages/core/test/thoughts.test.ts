/** What the model thought, as a run records it (docs/design/thinking.md §4.5, §4.6): an engine reports each thought
 * when it ends, the core numbers it, keeps the end of its words and drops them after a month. The engines here are
 * stand-ins that say what a real one would. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CORE_MIGRATIONS, createRunDrain, getRun, listEvents, listRunActivity, openWorld, recordDomainEvent, requestCancel, resumeRun, RUN_LEASE_MS, runState,
  submitRun, sweepRuns, THOUGHT_CHARS, thoughtRecord, tidyWorld,
  type EnginePort, type LiveUpdate, type RunProfile, type RunTool, type World,
} from "../src/index.ts";

const DAY = 86_400_000;

/** A world whose clock stands still until the test moves it on. */
function clocked(): { w: World; later: (ms: number) => void } {
  let now = Date.now();
  return { w: openWorld(":memory:", CORE_MIGRATIONS, { clock: () => now }), later: (ms) => { now += ms; } };
}
const look: RunTool = { name: "look", label: "Look", description: "", parameters: { type: "object" }, execute: () => "seen" };
const profiles: Record<string, RunProfile> = { tasks: { instructions: "", tools: [look] } };
const drain = (w: World, engine: EnginePort, heartbeatMs = 1e9) => createRunDrain(w, engine, { owner: "home", profiles, heartbeatMs });
/** A drain someone is watching: what it would send to a device, as it comes. */
const watched = (w: World, engine: EnginePort, heartbeatMs = 1e9) => {
  const live: LiveUpdate[] = [];
  return { live, drain: createRunDrain(w, engine, { owner: "home", profiles, heartbeatMs, onLive: (update) => live.push(update) }) };
};
const thoughtsOf = (w: World, runId: string) => getRun(w, runId).events.filter((event) => event.kind === "run.thought").map((event) => event.payload);

async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(ready(), "it never came");
}

test("a run's thoughts are recorded in order with its steps, numbered within the run, and come with its activity", async () => {
  const { w } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "look it up", profile: "tasks" });
  const engine: EnginePort = {
    submit: async (request, signal) => {
      request.onThought?.({ text: "I should look first.", ms: 1200 });
      await request.tools[0].execute({}, signal);
      request.onThought?.({ text: "Now I can answer.", ms: 300.4 });
      return { reply: "Here it is." };
    },
  };
  await drain(w, engine).kick();

  const went = listRunActivity(w, [run.id])[run.id].map((event) => event.kind === "run.thought" ? `thought ${event.payload.thought}` : `${event.kind} ${event.payload.status}`);
  assert.deepEqual(went, ["thought 1", "run.step started", "run.step done", "thought 2"]);
  assert.deepEqual(thoughtsOf(w, run.id), [
    { thought: 1, ms: 1200, text: "I should look first." },
    { thought: 2, ms: 300, text: "Now I can answer." },
  ]);
  const finished = getRun(w, run.id).run;
  assert.equal(finished.state, "completed");
  assert.equal(finished.outcome?.reply, "Here it is.", "a thought is never part of the reply");
});

test("only the end of a long thought is kept, with the count of what was not", () => {
  const long = `${"a".repeat(3200)}${"b".repeat(THOUGHT_CHARS)}`;
  assert.deepEqual(thoughtRecord(1, { text: long, ms: 10 }), { thought: 1, ms: 10, text: "b".repeat(THOUGHT_CHARS), cut: 3200 });
  const whole = "c".repeat(THOUGHT_CHARS);
  assert.deepEqual(thoughtRecord(2, { text: whole, ms: 10 }), { thought: 2, ms: 10, text: whole }, "a thought that fits is kept whole, with no count");
  // A character of two units is never split at the cut.
  const kept = thoughtRecord(3, { text: `xx😀${"d".repeat(THOUGHT_CHARS - 1)}`, ms: 10 });
  assert.equal(kept.text, "d".repeat(THOUGHT_CHARS - 1));
  assert.equal(kept.cut, 4);
  assert.deepEqual(thoughtRecord(4, { text: "fine", ms: Number.NaN }), { thought: 4, ms: 0, text: "fine" });
  assert.deepEqual(thoughtRecord(5, { text: "fine", ms: -5 }), { thought: 5, ms: 0, text: "fine" });
});

test("the limit is the core's: an engine that hands over a whole long thought has its end recorded", async () => {
  const { w } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "think hard", profile: "tasks" });
  const text = `${"start ".repeat(1000)}${"z".repeat(THOUGHT_CHARS)}`;
  await drain(w, { submit: async (request) => { request.onThought?.({ text, ms: 40_000 }); return { reply: "done" }; } }).kick();
  assert.deepEqual(thoughtsOf(w, run.id), [{ thought: 1, ms: 40_000, text: "z".repeat(THOUGHT_CHARS), cut: 6000 }]);
});

test("a thought's words may be longer than any other event holds, however they are written down; other kinds keep their limit", async () => {
  const { w } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "think in lines", profile: "tasks" });
  // Line breaks and quotes take two characters each once written as JSON, a control character six.
  const lines = "\n".repeat(THOUGHT_CHARS), odd = "\u0001".repeat(THOUGHT_CHARS);
  await drain(w, { submit: async (request) => { request.onThought?.({ text: `x${lines}`, ms: 1 }); request.onThought?.({ text: `y${odd}`, ms: 1 }); return { reply: "done" }; } }).kick();
  assert.deepEqual(thoughtsOf(w, run.id).map((payload) => [String(payload.text).length, payload.cut]), [[THOUGHT_CHARS, 1], [THOUGHT_CHARS, 1]]);
  assert.throws(() => w.tx(() => recordDomainEvent(w, { kind: "run.step", subject: "run:r1", runId: "r1", payload: { output: "x".repeat(THOUGHT_CHARS) } })), /too large/);
});

test("a thought the model did not hand over in words is recorded without any", async () => {
  const { w } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "think", profile: "tasks" });
  const engine: EnginePort = {
    submit: async (request) => {
      request.onThought?.({ text: "[placeholder a library put there]", ms: 900, hidden: true });
      request.onThought?.({ text: "", ms: 400 });
      request.onThought?.({ text: " \n ", ms: 100 });
      return { reply: "done" };
    },
  };
  await drain(w, engine).kick();
  assert.deepEqual(thoughtsOf(w, run.id), [{ thought: 1, ms: 900 }, { thought: 2, ms: 400 }, { thought: 3, ms: 100 }]);
});

test("a thought cut short by the user's stop is recorded as far as it got; one reported after the turn ended is not", { timeout: 10_000 }, async () => {
  const { w } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "think for a long time", profile: "tasks" });
  let started = false;
  let late: (() => void) | undefined;
  const engine: EnginePort = {
    submit: (request, signal) => new Promise((_resolve, reject) => {
      started = true;
      late = () => request.onThought?.({ text: "too late", ms: 1 });
      signal.addEventListener("abort", () => { request.onThought?.({ text: "Half a thou", ms: 7000 }); reject(signal.reason); }, { once: true });
    }),
  };
  const done = drain(w, engine).kick();
  await until(() => started);
  requestCancel(w, run.id);
  await done;
  late!();
  assert.equal(getRun(w, run.id).run.state, "cancelled");
  assert.deepEqual(thoughtsOf(w, run.id), [{ thought: 1, ms: 7000, text: "Half a thou" }]);
  assert.equal(getRun(w, run.id).events.at(-1)?.kind, "run.cancelled", "the thought is told before the run's end");
});

test("an executor that lost its lease records no thought; the next attempt's thoughts go on from the ones recorded", { timeout: 10_000 }, async () => {
  const { w, later } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "think twice", profile: "tasks" });
  let started = false;
  const first: EnginePort = {
    submit: (request, signal) => new Promise((_resolve, reject) => {
      request.onThought?.({ text: "first attempt", ms: 5 });
      started = true;
      signal.addEventListener("abort", () => { request.onThought?.({ text: "after the lease went", ms: 5 }); reject(signal.reason); }, { once: true });
    }),
  };
  const done = drain(w, first, 5).kick();
  await until(() => started);
  later(RUN_LEASE_MS + 1);
  await done;
  sweepRuns(w);
  assert.equal(runState(w, run.id), "interrupted");
  assert.deepEqual(thoughtsOf(w, run.id), [{ thought: 1, ms: 5, text: "first attempt" }]);

  resumeRun(w, run.id);
  await drain(w, { submit: async (request) => { request.onThought?.({ text: "second attempt", ms: 6 }); return { reply: "done" }; } }).kick();
  assert.equal(getRun(w, run.id).run.attempt, 2);
  assert.deepEqual(thoughtsOf(w, run.id).map((payload) => payload.thought), [1, 2]);
});

test("an engine that never reports a thought runs as before: no thought is recorded", async () => {
  const { w } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "just answer", profile: "tasks" });
  const engine: EnginePort = { submit: async (request, signal) => { await request.tools[0].execute({}, signal); return { reply: "plain" }; } };
  await drain(w, engine).kick();
  const detail = getRun(w, run.id);
  assert.equal(detail.run.state, "completed");
  assert.equal(detail.run.outcome?.reply, "plain");
  assert.deepEqual(detail.events.map((event) => event.kind), ["run.queued", "run.started", "run.step", "run.step", "run.completed"]);
});

test("upkeep drops an old thought's words and keeps the thought: its number and how long it took", () => {
  const w = openWorld(":memory:", [...CORE_MIGRATIONS]);
  const now = Date.parse("2026-11-21T12:00:00Z");
  const thought = (number: number, at: number, extra: Record<string, unknown>) =>
    w.tx(() => recordDomainEvent(w, { kind: "run.thought", subject: "run:r1", runId: "r1", payload: { thought: number, ms: 12_000, ...extra }, now: at }));
  thought(1, now - 40 * DAY, { text: "long ago", cut: 3200 });
  thought(2, now - 35 * DAY, {});
  thought(3, now - 2 * DAY, { text: "still here", cut: 5 });

  assert.deepEqual(tidyWorld(w, { now }), { outputs: 0, thoughts: 1, commands: 0, tickets: 0 });
  assert.deepEqual(listEvents(w).events.map((event) => event.payload), [
    { thought: 1, ms: 12_000 },
    { thought: 2, ms: 12_000 },
    { thought: 3, ms: 12_000, text: "still here", cut: 5 },
  ]);
  assert.deepEqual(tidyWorld(w, { now }), { outputs: 0, thoughts: 0, commands: 0, tickets: 0 }, "a second pass has nothing to do");
  assert.equal(tidyWorld(w, { now: now + 29 * DAY }).thoughts, 1, "a month on, the young one is old enough");
});

test("a thought being written goes to whoever is watching, under the number its record will have, and is not recorded", async () => {
  const { w } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "look it up", profile: "tasks" });
  const engine: EnginePort = {
    async submit(request) {
      request.onThinking?.("I sho");
      request.onThinking?.("I should look first.");
      request.onThought?.({ text: "I should look first.", ms: 1200 });
      request.onThinking?.("");
      request.onText?.("Looking.");
      request.onThinking?.("Now I");
      request.onThought?.({ text: "Now I can answer.", ms: 300 });
      return { reply: "done" };
    },
  };
  const { live, drain: watching } = watched(w, engine);
  await watching.kick();
  const where = { runId: run.id, conversationId: run.conversationId };
  assert.deepEqual(live, [
    { ...where, thinking: { thought: 1, text: "I sho" } },
    { ...where, thinking: { thought: 1, text: "I should look first." } },
    { ...where, text: "Looking." },
    { ...where, thinking: { thought: 2, text: "Now I" } },
  ], "no words, nothing sent; the reply's words stay apart");
  assert.deepEqual(thoughtsOf(w, run.id), [{ thought: 1, ms: 1200, text: "I should look first." }, { thought: 2, ms: 300, text: "Now I can answer." }]);
  assert.deepEqual(getRun(w, run.id).events.map((event) => event.kind).filter((kind) => /think|thought/.test(kind)), ["run.thought", "run.thought"],
    "only a thought that ended is recorded");

  // Nobody watching: the engine is not asked for it at all.
  const { run: quiet } = submitRun(w, { requestId: "r2", goal: "again", profile: "tasks" });
  let asked = true;
  await drain(w, { submit: async (request) => { asked = !!request.onThinking; return { reply: "done" }; } }).kick();
  assert.equal(asked, false);
  assert.equal(runState(w, quiet.id), "completed");
});

test("a later attempt's thought being written goes on from the ones recorded; a lapsed executor and a late report send nothing", { timeout: 10_000 }, async () => {
  const { w, later } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "think twice", profile: "tasks" });
  let started = false;
  let late: (() => void) | undefined;
  const first: EnginePort = {
    submit: (request, signal) => new Promise((_resolve, reject) => {
      request.onThought?.({ text: "first attempt", ms: 5 });
      request.onThinking?.("second thou");
      late = () => request.onThinking?.("too late");
      started = true;
      signal.addEventListener("abort", () => { request.onThinking?.("after the lease went"); reject(signal.reason); }, { once: true });
    }),
  };
  const lapsing = watched(w, first, 5);
  const done = lapsing.drain.kick();
  await until(() => started);
  later(RUN_LEASE_MS + 1);
  await done;
  late!();
  assert.deepEqual(lapsing.live.map((update) => "thinking" in update && update.thinking), [{ thought: 2, text: "second thou" }]);

  sweepRuns(w);
  resumeRun(w, run.id);
  const again = watched(w, { submit: async (request) => { request.onThinking?.("second attempt"); return { reply: "done" }; } });
  await again.drain.kick();
  assert.deepEqual(again.live.map((update) => "thinking" in update && update.thinking), [{ thought: 2, text: "second attempt" }]);
});
