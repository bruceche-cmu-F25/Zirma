import assert from "node:assert/strict";
import { test } from "node:test";
import type { CoreEvent, Run } from "@zirma/protocol";
import { setLocale } from "@zirma/words/dict";
import { compact, dollars, handOffs, phase, spent, spentLines, steps, took } from "../src/conversation/turnFacts.ts";

const event = (seq: number, kind: string, payload: Record<string, unknown>) => ({ id: `e${seq}`, seq, kind, payload } as unknown as CoreEvent);
const run = (state: Run["state"], extra: Partial<Run> = {}) => ({ id: "r1", state, ...extra } as Run);

test("numbers said short: tokens, dollars, how long", () => {
  assert.deepEqual([950, 1234, 34_400, 1_340_000].map(compact), ["950", "1.2k", "34k", "1.3M"]);
  assert.deepEqual([0, 0.004, 1.234].map(dollars), [null, "<$0.01", "$1.23"]);
  assert.deepEqual([2_340, 42_000, 125_000].map(took), ["2.3s", "42s", "2m 5s"]);
});

test("what a turn spent, summed over its usage events, and its tooltip lines", () => {
  setLocale("en");
  const total = spent([event(1, "run.usage", { input: 100, output: 20, cacheRead: 0, cost: 0.01 }), event(2, "run.usage", { input: 50, output: 5, cacheWrite: 7, cost: "x" })]);
  assert.deepEqual(total, { input: 150, output: 25, cacheRead: 0, cacheWrite: 7, cost: 0.01 });
  const lines = spentLines(total);
  assert.equal(lines.length, 4, "in, out, cache written, cost; no cache read line when there was none");
  assert.ok(lines[3].endsWith("$0.0100"));
});

test("a run's steps: one per tool call at its latest status, a command with how it ended, Ask left out", () => {
  const found = steps([
    event(1, "run.step", { step: "s1", tool: "read", label: "Read", about: "notes.md", status: "started" }),
    event(2, "run.step", { step: "s1", tool: "read", label: "Read", about: "notes.md", status: "done" }),
    event(3, "run.step", { step: "s2", tool: "bash", label: "Run", about: "npm test", status: "done", exit: 1, ms: 4200, output: "1 failed" }),
    event(4, "run.step", { step: "s3", tool: "ask", label: "Ask", status: "started" }),
    event(5, "run.text", { text: "hi" }),
  ]);
  assert.deepEqual(found.map((one) => [one.id, one.status, one.command]), [["s1", "done", false], ["s2", "done", true]]);
  assert.deepEqual([found[1].exit, found[1].ms, found[1].output], [1, 4200, "1 failed"]);
});

test("a command is known by the kind the core gives its step, whatever the engine calls its shell", () => {
  const found = steps([
    event(1, "run.step", { step: "s1", tool: "shell_exec", kind: "command", label: "Run command", about: "make", status: "failed", exit: 2 }),
    event(2, "run.step", { step: "s2", tool: "mcp__notes__save", kind: "tool", label: "notes · save", status: "interrupted" }),
  ]);
  assert.deepEqual(found.map((one) => [one.id, one.status, one.command]), [["s1", "failed", true], ["s2", "interrupted", false]]);
});

test("where a reply stands: waiting on the user, held behind one that is, its working line, failed or done", () => {
  setLocale("en");
  const working = [{ label: "Read", about: "notes.md", status: "started", command: false }, { label: "Run", about: "npm test", status: "started", command: true }];
  assert.deepEqual(phase(run("running", { request: { kind: "question" } } as Partial<Run>), undefined, [], false), { dot: "waiting", label: null });
  assert.equal(phase(run("queued"), undefined, [], true).dot, "waiting", "held: starts when the user answers the one before");
  assert.equal(phase(run("queued"), undefined, [], false).dot, "busy");
  assert.deepEqual(phase(run("running"), undefined, working, false), { dot: "busy", label: "npm test" }, "a command by itself");
  assert.deepEqual(phase(run("running"), undefined, working.slice(0, 1), false), { dot: "busy", label: "Read" });
  assert.equal(phase(run("running"), "Some words", [], false).label, null, "the reply being written says it");
  assert.equal(phase(run("interrupted"), undefined, [], false).dot, "failed");
  assert.equal(phase(run("completed"), undefined, [], false).dot, "idle");
});

test("before its words or a step, the line says what the model is doing", () => {
  setLocale("en");
  const at = (doing: Parameters<typeof phase>[4], live?: string) => phase(run("running"), live, [], false, doing).label;
  assert.equal(at(undefined), "Thinking", "an engine that does not say");
  assert.equal(at({ kind: "waiting" }), "Waiting for the model");
  assert.equal(at({ kind: "thinking" }), "Thinking");
  assert.equal(at({ kind: "tool", label: "Remember about the user" }), "Remember about the user", "a call being written, by its tool");
  assert.equal(at({ kind: "tool", label: "Remember about the user" }, "Some words"), "Remember about the user", "under words already written");
  assert.equal(at({ kind: "waiting" }, "Some words"), null, "the words say the rest");
  assert.equal(at({ kind: "tool", label: "Ask" }), "Thinking", "a question to the user shows by itself, as its step does not");
  const started = [{ label: "Search notes", about: "", status: "started", command: false }];
  assert.equal(phase(run("running"), undefined, started, false, { kind: "tool", label: "Remember about the user" }).label, "Search notes", "a running step comes first");
  setLocale("zh");
  assert.equal(at({ kind: "waiting" }), "等模型回话");
  setLocale("en");
});

test("what a run handed over is listed one a project, the last brief written for it", () => {
  assert.deepEqual(handOffs([
    event(1, "run.handoff", { project: "p1", name: "Shop", brief: "first" }), event(2, "run.handoff", { project: null, name: null, brief: "somewhere" }),
    event(3, "run.handoff", { project: "p1", name: "Shop", brief: "put right" }), event(4, "run.view", { module: "todo" }), event(5, "run.handoff", { project: "p2" }),
  ]), [{ id: "e3", project: "p1", name: "Shop", brief: "put right" }, { id: "e2", project: null, name: null, brief: "somewhere" }]);
});
