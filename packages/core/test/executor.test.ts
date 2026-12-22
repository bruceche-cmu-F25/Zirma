/** The executor (docs/design/core-state-rules.md §3.3, §3.4): it holds a run by its lease, asks one heartbeat whether
 * to go on, and goes by the world's clock. So these tests let time pass by moving the clock, and never write the
 * core's tables. The engine is a stand-in that waits until it is stopped, or asks the user. */
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  claimNextRun, CORE_MIGRATIONS, createRunDrain, getRun, heartbeatRun, openWorld, requestCancel, RUN_LEASE_MS, runState, submitRun, sweepRuns,
  type EnginePort, type RunProfile, type RunTool, type World,
} from "../src/index.ts";

/** A world whose clock stands still until the test moves it on: `later(ms)` lets that much time pass. */
function clocked(): { w: World; later: (ms: number) => void } {
  let now = Date.now();
  return { w: openWorld(":memory:", CORE_MIGRATIONS, { clock: () => now }), later: (ms) => { now += ms; } };
}

const askUser: RunTool = {
  name: "ask_user", label: "Ask", description: "", parameters: { type: "object" },
  execute: (params, _signal, context) => context!.ask({ question: String(params.question) }),
};
const profiles: Record<string, RunProfile> = { tasks: { instructions: "", tools: [askUser] } };

/** An engine that works until it is stopped, and says why it was. */
function untilStopped() {
  const seen: { started: boolean; stopped: unknown } = { started: false, stopped: undefined };
  const engine: EnginePort = {
    submit: (_request, signal) => new Promise((_resolve, reject) => {
      seen.started = true;
      signal.addEventListener("abort", () => { seen.stopped = signal.reason; reject(signal.reason); }, { once: true });
    }),
  };
  return { engine, seen };
}

/** Waits, a few milliseconds at a time, until `ready` says so. */
async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(ready(), "it never came");
}

test("a working run nobody beats for longer than its lease is interrupted when the runs are swept, and not before", () => {
  const { w, later } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "think it over", profile: "tasks" });
  assert.equal(claimNextRun(w, "died")?.id, run.id);
  later(RUN_LEASE_MS - 1);
  sweepRuns(w);
  assert.equal(runState(w, run.id), "running");
  later(2);
  sweepRuns(w);
  assert.equal(runState(w, run.id), "interrupted");
});

test("a run waiting on the user keeps its executor through a day with the lid closed", { timeout: 10_000 }, async () => {
  const { w, later } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "ask me", profile: "tasks" });
  const engine: EnginePort = { submit: async (request) => ({ reply: String(await request.tools[0].execute({ question: "which one?" }, new AbortController().signal)) }) };
  const done = createRunDrain(w, engine, { owner: "home", profiles, heartbeatMs: 1e9 }).kick();
  await until(() => runState(w, run.id) === "waiting_input");
  later(24 * 3_600_000);
  sweepRuns(w);
  assert.equal(runState(w, run.id), "waiting_input");
  assert.deepEqual(heartbeatRun(w, run.id, "home"), { cancelRequested: false }, "its executor still holds it");
  requestCancel(w, run.id);
  await done;
  assert.equal(runState(w, run.id), "cancelled");
});

test("a cancel asked while the engine works stops it at once, by the heartbeat's answer", { timeout: 10_000 }, async () => {
  const { w } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "write a long essay", profile: "tasks" });
  const { engine, seen } = untilStopped();
  // No beat on the timer in this test: only the one the cancel itself calls for.
  const done = createRunDrain(w, engine, { owner: "home", profiles, heartbeatMs: 1e9 }).kick();
  await until(() => seen.started);
  requestCancel(w, run.id);
  await done;
  assert.ok(seen.stopped !== undefined, "the engine was stopped");
  assert.equal(getRun(w, run.id).run.state, "cancelled");
});

test("an executor whose lease ran out stops its engine at the next beat, and the run is interrupted, not failed", { timeout: 10_000 }, async () => {
  const { w, later } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "write a long essay", profile: "tasks" });
  const { engine, seen } = untilStopped();
  const done = createRunDrain(w, engine, { owner: "home", profiles, heartbeatMs: 5 }).kick();
  await until(() => seen.started);
  later(RUN_LEASE_MS + 1);
  await done;
  assert.ok(seen.stopped !== undefined, "the engine was stopped");
  // The executor that lost the run writes no end to it; the next sweep finds the lease past and interrupts it.
  sweepRuns(w);
  assert.equal(runState(w, run.id), "interrupted");
});

test("a run nobody is there for is never given a tool that needs the user, under any name; a run someone is there for is", { timeout: 10_000 }, async () => {
  const { w } = clocked();
  // A tool that asks, under a name no list of names would know.
  const asks: RunTool = { ...askUser, name: "check_with_you", needsUser: true };
  const reads: RunTool = { name: "todo_list", label: "Todos", description: "", parameters: { type: "object" }, execute: () => "none" };
  const both: Record<string, RunProfile> = {
    here: { instructions: "", tools: [asks, reads] },
    away: { instructions: "", tools: [asks, reads], unattended: true },
  };
  const given: Record<string, string[]> = {};
  const engine: EnginePort = { submit: async (request) => { given[request.goal] = request.tools.map((tool) => tool.name); return { reply: "ok" }; } };
  submitRun(w, { requestId: "r1", goal: "here", profile: "here" });
  submitRun(w, { requestId: "r2", goal: "away", profile: "away" });
  await createRunDrain(w, engine, { owner: "home", profiles: both }).kick();
  assert.deepEqual(given, { here: ["check_with_you", "todo_list"], away: ["todo_list"] });
});

test("a run asks before it reads Zirma's own data, though nobody passed the folder in (unattended-rules.md §3.4)", { timeout: 10_000 }, async (t) => {
  const { w } = clocked();
  // A world opened elsewhere, inside a temporary folder: everything else there is read freely.
  const scratch = realpathSync(tmpdir());
  const world = realpathSync(mkdtempSync(join(scratch, "zirma-world-")));
  const before = process.env.ZIRMA_DATA_DIR;
  process.env.ZIRMA_DATA_DIR = world;
  t.after(() => {
    if (before === undefined) delete process.env.ZIRMA_DATA_DIR; else process.env.ZIRMA_DATA_DIR = before;
    rmSync(world, { recursive: true, force: true });
  });
  const went: boolean[] = [];
  const engine: EnginePort = {
    submit: async (request) => {
      for (const path of [join(world, "world.sqlite"), join(scratch, "build.log")]) went.push((await request.external.before({ kind: "look", how: "read", path })).go);
      return { reply: "ok" };
    },
  };
  submitRun(w, { requestId: "r1", goal: "look around", profile: "away" });
  // Nobody is there, so what would ask is refused; no protectedDirs are given.
  await createRunDrain(w, engine, { owner: "home", profiles: { away: { instructions: "", tools: [], unattended: true } }, scratch: [scratch] }).kick();
  assert.deepEqual(went, [false, true], "the world asks (and so is refused); the rest of the temporary folder is free");
});
