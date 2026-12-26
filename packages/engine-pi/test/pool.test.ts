import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  answerRequest, CORE_MIGRATIONS, createRunDrain, EngineError, getRun, listEvents, openWorld, recordDomainEvent, requestCancel, submitRun, updateConversation,
  type EngineRequest, type EngineTool, type World,
} from "@zirma/core";
import { createWorkerEngine, type WorkerEngine } from "../src/index.ts";

const worker = fileURLToPath(new URL("./fixtures/fake-worker.ts", import.meta.url));
const engines: WorkerEngine[] = [];
const engine = (options: { idleMs?: number; abortGraceMs?: number; args?: string[]; log?: (message: string) => void } = {}) => {
  const created = createWorkerEngine({ worker, ...options });
  engines.push(created);
  return created;
};
test.after(async () => { await Promise.all(engines.map((created) => created.close())); });
const pidOf = (reply: string) => Number(reply.split("pid=")[1]);
const signal = () => new AbortController().signal;
/** Waits for `done`, with time to spare for a slow machine. */
const until = async (done: () => boolean, what: string, ms = 10_000) => {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const noExternal: EngineRequest["external"] = { before: async () => ({ step: "", go: false, tell: "no" }), after: () => {} };
function request(goal: string, tools: EngineTool[] = [], extra: Partial<EngineRequest> = {}): EngineRequest {
  return { thread: "t1", goal, opening: "", instructions: "", history: [], recap: null, tools, today: "2026-11-18", timezone: "UTC", external: noExternal, ...extra };
}

test("a tool call travels to the home node and its result goes back to the model; text streams", async () => {
  const seen: unknown[] = [];
  const texts: string[] = [];
  const echo: EngineTool = { name: "echo", label: "Echo", description: "", parameters: { type: "object" }, execute: (params) => { seen.push(params); return `got ${String(params.word)}`; } };
  const result = await engine().submit({ ...request('tool echo {"word":"kite"}', [echo]), onText: (text) => texts.push(text) }, new AbortController().signal);
  assert.equal(result.reply, "tool said: got kite");
  assert.deepEqual(seen, [{ word: "kite" }]);
  assert.deepEqual(texts, ["thinking"]);
});

test("the model's thoughts reach the core one by one, whole, before the reply; an engine asked by nobody who listens just answers", async () => {
  const pool = engine({ abortGraceMs: 2000 });
  const thoughts: unknown[] = [];
  const result = await pool.submit({
    ...request("think about the kite"),
    onThinking: (text) => thoughts.push(`writing: ${text}`),
    onThought: (thought) => thoughts.push(thought),
  }, signal());
  assert.equal(result.reply, "thought it over", "a thought is not part of the reply");
  assert.deepEqual(thoughts, ["writing: about t", "writing: about the kite", { text: "about the kite", ms: 12 }, { text: "", ms: 3, hidden: true }],
    "its words while it is written, then the thought itself");
  assert.equal((await pool.submit(request("think unheard"), signal())).reply, "thought it over");

  // Stopped in the middle of a thought: what there is of it arrives before the turn's end.
  const stop = new AbortController();
  const musing = pool.submit({ ...request("muse"), onThought: (thought) => thoughts.push(thought) }, stop.signal);
  setTimeout(() => stop.abort(), 50);
  await assert.rejects(musing);
  assert.deepEqual(thoughts.at(-1), { text: "half a thou", ms: 70 });
});

test("a tool that fails reports its error to the model instead of crashing the run", async () => {
  const broken: EngineTool = { name: "broken", label: "", description: "", parameters: {}, execute: () => { throw new Error("disk full"); } };
  const result = await engine().submit(request("tool broken {}", [broken]), new AbortController().signal);
  assert.equal(result.reply, "tool said: error: disk full");
});

test("a crashed worker fails only its run; the next run gets a fresh worker", async () => {
  const pool = engine();
  await assert.rejects(pool.submit(request("crash"), new AbortController().signal), { name: "EngineError", code: "engine_crashed" });
  assert.equal((await pool.submit(request("hello"), new AbortController().signal)).reply, "echo: hello");
});

test("a failure the worker names arrives as the core's EngineError; a code the core does not know is a plain failure", async () => {
  const pool = engine();
  await assert.rejects(pool.submit(request("fail rate_limited"), signal()), { name: "EngineError", code: "rate_limited", message: "the model refused" });
  const unknown = await pool.submit(request("fail RateLimitedError"), signal()).then(() => null, (error: unknown) => error);
  assert.ok(unknown instanceof Error && !("code" in unknown), "an unknown code is not passed on");
  assert.equal(unknown.message, "the model refused");
});

test("aborting stops the worker's run; a worker that ignores it is killed", async () => {
  const pool = engine({ abortGraceMs: 100 });
  const polite = new AbortController();
  const hanging = pool.submit(request("hang"), polite.signal);
  setTimeout(() => polite.abort(), 50);
  // The worker says how its turn ended (the core, which stopped it, records the stop itself); one too slow to answer
  // within the grace, as on a busy machine, is killed, and the run ends with the abort's own reason.
  await assert.rejects(hanging, (error: unknown) => (error instanceof EngineError ? error.code === "timeout" : error instanceof Error && error.name === "AbortError"));

  const stubborn = new AbortController();
  const ignoring = pool.submit(request("stubborn"), stubborn.signal);
  setTimeout(() => stubborn.abort(new Error("cancelled")), 50);
  await assert.rejects(ignoring, /cancelled/);
});

test("warm workers are reused, parallel runs get their own, idle ones stop", async () => {
  const pool = engine({ idleMs: 200 });
  const first = (await pool.submit(request("who"), new AbortController().signal)).reply;
  const second = (await pool.submit(request("who", [], { thread: "t2", history: [{ role: "user", text: "earlier" }], recap: "User: earlier" }), new AbortController().signal)).reply;
  assert.equal(first.split("pid=")[1], second.split("pid=")[1], "the same warm worker");
  assert.match(first, /^t1 history=no/);
  assert.match(second, /^t2 history=yes/);
  // Counted while both run: once one is done, its idle time may end before a slow machine has started the other.
  const parallel = [pool.submit(request("who"), new AbortController().signal), pool.submit(request("who"), new AbortController().signal)];
  assert.equal(pool.size(), 2, "two at once need two workers");
  const both = await Promise.all(parallel);
  assert.notEqual(both[0].reply.split("pid=")[1], both[1].reply.split("pid=")[1], "each answered by its own worker");
  await until(() => pool.size() === 0, "idle workers are stopped");
});

test("the engine's own tools are reported to the home node, which decides; only a go runs them, and how they went comes back", async () => {
  const pool = engine();
  const reported: unknown[] = [];
  const after: string[] = [];
  const gate = (go: boolean): EngineRequest["external"] => ({
    before: async (call) => { reported.push(call); return go ? { step: "s1", go: true } : { step: "s1", go: false, tell: "not now" }; },
    after: (step, result) => after.push(`${step}:${result.ok}`),
  });
  assert.equal((await pool.submit(request("external notes_send", [], { external: gate(false) }), new AbortController().signal)).reply, "external denied: not now");
  assert.equal((await pool.submit(request("external notes_send", [], { external: gate(true) }), new AbortController().signal)).reply, "external allowed");
  const call = { kind: "tool", tool: "notes_send", server: "notes", input: {}, name: "mcp__notes__notes_send" };
  assert.deepEqual(reported, [call, call]);
  assert.deepEqual(after, ["s1:true"], "only the call that went on reports back");
});

test("a home node that cannot decide is a no", async () => {
  const failing: EngineRequest["external"] = { before: async () => { throw new Error("world closed"); }, after: () => {} };
  const reply = (await engine().submit(request("external notes_send", [], { external: failing }), new AbortController().signal)).reply;
  assert.match(reply, /^external denied: The user did not allow this call/);
});

test("a report the home node cannot take is logged and the run goes on; it never brings the home node down", async () => {
  const logged: string[] = [];
  const throwing: EngineRequest["external"] = { before: async () => ({ step: "s1", go: true }), after: () => { throw new Error("the run lost its lease"); } };
  const pool = engine({ log: (message) => logged.push(message) });
  assert.equal((await pool.submit(request("external notes_send", [], { external: throwing }), new AbortController().signal)).reply, "external allowed");
  assert.deepEqual(logged, ["could not take the engine's after report: the run lost its lease"]);
  assert.equal((await pool.submit(request("hello"), new AbortController().signal)).reply, "echo: hello", "the worker serves the next run");
});

test("a conversation goes back to the worker that holds its warm session", async () => {
  const pool = engine();
  const first = pidOf((await pool.submit(request("who", [], { thread: "a" }), signal())).reply);
  // While that worker is busy with "a", "b" needs another one.
  const slow = pool.submit(request("slow", [], { thread: "a" }), signal());
  const b = pidOf((await pool.submit(request("who", [], { thread: "b" }), signal())).reply);
  await slow;
  assert.notEqual(b, first);
  // Both idle now: each conversation returns to its own worker.
  assert.equal(pidOf((await pool.submit(request("who", [], { thread: "b" }), signal())).reply), b);
  assert.equal(pidOf((await pool.submit(request("who", [], { thread: "a" }), signal())).reply), first);
  assert.equal(pool.holder("a"), first);
});

test("a conversation whose worker is busy moves: the old holder lets go first", async () => {
  const log = join(mkdtempSync(join(tmpdir(), "alfred-pool-")), "log");
  const pool = engine({ args: ["--log", log] });
  const holder = pidOf((await pool.submit(request("who", [], { thread: "a" }), signal())).reply);
  const busy = pool.submit(request("slow", [], { thread: "other" }), signal()); // occupies the holder
  const moved = pidOf((await pool.submit(request("who", [], { thread: "a" }), signal())).reply);
  await busy;
  assert.notEqual(moved, holder);
  assert.equal(pool.holder("a"), moved);
  assert.match(readFileSync(log, "utf8"), new RegExp(`^${holder} release a$`, "m"));
});

test("the user's words reach the turn that is running; with nothing running they are refused", async () => {
  const pool = engine();
  const working = pool.submit(request("slow", [], { thread: "s" }), signal());
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await pool.steer!("s", "also buy milk"), true);
  assert.equal((await working).reply, "you added: also buy milk");
  assert.equal(await pool.steer!("s", "too late"), false);
});

test("usage, the chosen model and the model list come back from the worker", async () => {
  const pool = engine();
  const usage: unknown[] = [];
  const reply = (await pool.submit(request("who", [], { model: "openai/gpt-x", thinking: "high", onUsage: (u) => usage.push(u) }), signal())).reply;
  assert.match(reply, /model=openai\/gpt-x/);
  assert.deepEqual(usage, [{ model: "openai/gpt-x", thinking: "high", tokens: 1200, contextWindow: 100000, percent: 1.2 }]);
  assert.deepEqual(await pool.models!(), [{ id: "fake-1", provider: "fake", name: "Fake One", reasoning: true }]);
});

test("closing the engine asks each worker to close its sessions before it exits", async () => {
  const log = join(mkdtempSync(join(tmpdir(), "alfred-pool-")), "log");
  const pool = createWorkerEngine({ worker, args: ["--log", log] });
  await pool.submit(request("who", [], { thread: "x" }), signal());
  await pool.close();
  assert.equal(pool.size(), 0);
  assert.ok(existsSync(log));
  assert.match(readFileSync(log, "utf8"), / shutdown x$/m);
});

test("through the core: questions left open keep a bounded number of worker processes; the rest wait their turn", async () => {
  const w: World = openWorld(":memory:", CORE_MIGRATIONS);
  const pool = engine();
  const drain = createRunDrain(w, pool, { owner: "home", profiles: { tasks: { instructions: "", tools: [] } }, concurrency: 1, freeWaiting: 1 });
  const runs = [1, 2, 3, 4].map((n) => submitRun(w, { requestId: `q${n}`, goal: "external notes_send", profile: "tasks" }).run);
  const done = drain.kick();
  const state = (id: string) => getRun(w, id).run.state;
  try {
    await until(() => runs.filter((run) => state(run.id) === "waiting_permission").length >= 2, "two runs asking");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(runs.map((run) => state(run.id)), ["waiting_permission", "waiting_permission", "queued", "queued"]);
    assert.equal(pool.size(), 2, "one process per run that holds a question open, no more");
    for (const run of runs) {
      await until(() => state(run.id) === "waiting_permission", `run ${run.id} asking`);
      answerRequest(w, run.id, { requestId: getRun(w, run.id).run.request!.id, answer: "allow" });
    }
  } finally {
    // A failed check leaves questions open and runs queued; cancelled, they let the drain and the test end.
    for (const run of runs) if (["queued", "waiting_permission"].includes(state(run.id))) requestCancel(w, run.id);
    await done;
  }
  assert.deepEqual(runs.map((run) => state(run.id)), ["completed", "completed", "completed", "completed"]);
  assert.ok(pool.size() <= 2);
});

test("through the core: the model's tool writes under the run's lease; a crash keeps what was done and redoes nothing", async () => {
  const w: World = openWorld(":memory:", [...CORE_MIGRATIONS, { id: "toy:1", sql: "CREATE TABLE toys (id TEXT PRIMARY KEY NOT NULL) STRICT;" }]);
  const add: EngineTool = {
    name: "toy_add", label: "Add toy", description: "", parameters: { type: "object" },
    execute: (params) => { w.tx(() => { w.db.prepare("INSERT INTO toys (id) VALUES (?)").run(String(params.name)); recordDomainEvent(w, { kind: "toy.added", payload: {} }); }); return "added"; },
  };
  const pool = engine();
  const drain = createRunDrain(w, pool, { owner: "home", profiles: { tasks: { instructions: "", tools: [add] } } });
  const ok = submitRun(w, { requestId: "r1", goal: 'tool toy_add {"name":"kite"}', profile: "tasks" }).run;
  const crash = submitRun(w, { requestId: "r2", goal: "crash", profile: "tasks" }).run;
  await drain.kick();
  const done = getRun(w, ok.id);
  assert.equal(done.run.state, "completed");
  assert.equal(done.run.outcome?.receipts.length, 1);
  assert.equal(done.events.filter((event) => event.kind === "run.step").length, 2, "steps are recorded in the home node");
  const crashed = getRun(w, crash.id).run;
  assert.equal(crashed.state, "failed");
  assert.equal(crashed.outcome?.error, "engine_crashed");

  // An external call: the core decides it asks the user, through the run's request, and its receipt counts.
  const outside = submitRun(w, { requestId: "r3", goal: "external notes_send", profile: "tasks" }).run;
  const finished = drain.kick();
  let waiting = getRun(w, outside.id).run;
  for (let i = 0; i < 200 && waiting.state !== "waiting_permission"; i++) { await new Promise((resolve) => setTimeout(resolve, 10)); waiting = getRun(w, outside.id).run; }
  assert.equal(waiting.request?.question, "Let Zirma use notes's “notes_send”?");
  answerRequest(w, outside.id, { requestId: waiting.request!.id, answer: "allow" });
  await finished;
  const after = getRun(w, outside.id);
  assert.equal(after.run.outcome?.reply, "external allowed");
  const receipt = after.events.find((event) => event.kind === "external.called");
  assert.ok(receipt, "an external call that may change things is a receipt");
  assert.deepEqual(after.run.outcome?.receipts, [receipt.id]);

  // A conversation's model reaches the engine; each turn's usage is recorded.
  updateConversation(w, outside.conversationId, { model: "openai/gpt-x", thinking: "high" });
  const who = submitRun(w, { requestId: "r4", goal: "who", profile: "tasks", conversationId: outside.conversationId }).run;
  await drain.kick();
  assert.match(getRun(w, who.id).run.outcome!.reply!, /model=openai\/gpt-x/);
  const usage = getRun(w, who.id).events.find((event) => event.kind === "run.usage")!;
  assert.equal(usage.payload.model, "openai/gpt-x");
  assert.equal(usage.payload.thinking, "high");

  // Words sent while a run works join it, recorded as the user's.
  const slow = submitRun(w, { requestId: "r5", goal: "slow", profile: "tasks" }).run;
  const working = drain.kick();
  for (let i = 0; i < 100 && getRun(w, slow.id).run.state !== "running"; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await drain.steer(slow.id, "also milk"), true);
  await working;
  assert.equal(getRun(w, slow.id).run.outcome?.reply, "you added: also milk");
  const steered = listEvents(w).events.find((event) => event.kind === "run.steered")!;
  assert.equal(steered.actor, "user");
  assert.equal(steered.payload.text, "also milk");
  assert.equal(await drain.steer(slow.id, "after the fact"), false, "a finished run takes no more words");
  w.close();
});

test("a title is one request to a worker, with the words Zirma wrote and the conversation's model; a failure is an error", async () => {
  const pool = engine();
  const ask = (user: string) => ({ system: "Name it.", user });
  // The fake model names the conversation after what it was asked: the words reach the worker as they are.
  assert.equal(await pool.title!({ goal: "trip", reply: "ok", model: "openai/gpt-5.4", ask: ask("User: trip") }), "「User: trip」 with openai/gpt-5.4");
  assert.equal(await pool.title!({ goal: "trip", reply: "ok", model: null, ask: ask("User: trip") }), "「User: trip」 with default");
  await assert.rejects(() => pool.title!({ goal: "trip", reply: "ok", model: null, ask: ask("fail") }), /no key/);
});
