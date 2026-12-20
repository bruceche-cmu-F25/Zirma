/** The core's gate for the engine's own tools (gate.ts): the rule as a pure function, and the life of one call
 * through a run's gate, with stand-ins for what the executor gives it. The whole path through a real engine is
 * engine-pi/test/gate.test.ts. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createExternalGate, decideCall, englishGateWords, GATE_TELL, readOnlyByHints, realPath,
  type ExternalCall, type GateDeps, type GateRequest, type GateStep, type SessionMode, type Situation,
} from "../src/index.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "zirma-core-gate-")));
const root = join(base, "shop");
const other = join(base, "site");
const skills = join(base, "data", "skills");
for (const dir of [join(root, "src"), join(other, "app"), skills, join(base, "secrets")]) mkdirSync(dir, { recursive: true });
writeFileSync(join(root, "src", "app.ts"), "x\n");
writeFileSync(join(base, "secrets", "key.txt"), "x");
symlinkSync(join(base, "secrets"), join(root, "out"));

const situation = (mode: SessionMode | null, extra: Partial<Situation> = {}): Situation => ({
  project: mode ? { root, mode, commands: [] } : null, others: [other], readable: [skills], files: [], unattended: false, ...extra,
});
const look = (path: string, how: "read" | "search" | "find" | "list" = "read"): ExternalCall => ({ kind: "look", how, path });
const verdict = (call: ExternalCall, s: Situation) => decideCall(call, s).verdict;

test("looking: skills and the files sent with the turn anywhere; the project and the other trusted ones in a session; else ask", () => {
  const everyday = situation(null);
  const ask = situation("ask");
  assert.equal(verdict(look(join(skills, "notes", "SKILL.md")), everyday), "free", "Zirma's skills");
  assert.equal(verdict(look(join(base, "secrets", "key.txt")), situation(null, { files: [join(base, "secrets", "key.txt")] })), "free", "a file sent with the turn");
  assert.equal(verdict(look(join(base, "secrets", "key.txt"), "search"), situation(null, { files: [join(base, "secrets", "key.txt")] })), "ask", "sent files are read, not searched around");
  assert.equal(verdict(look(join(root, "src", "app.ts")), everyday), "ask", "a project is free only in its session");
  assert.equal(verdict(look(join(root, "src", "app.ts")), ask), "free");
  assert.equal(verdict(look(root, "list"), ask), "free", "the project itself");
  assert.equal(verdict(look(join(other, "app"), "find"), ask), "free", "another trusted project");
  assert.equal(verdict(look(`${root}-other`), ask), "ask", "a sibling with the same prefix is outside");
  assert.equal(verdict(look(join(base, "secrets", "key.txt")), ask), "ask");
  assert.deepEqual(decideCall(look(join(base, "secrets", "key.txt")), situation(null, { unattended: true })), { verdict: "refuse", tell: GATE_TELL.denied }, "nobody to ask");
});

test("changing and commands: only in a session, by its mode; outside the project always asks, without the session option", () => {
  const inside: ExternalCall = { kind: "change", how: "edit", path: join(root, "src", "app.ts") };
  const outside: ExternalCall = { kind: "change", how: "write", path: join(base, "away.txt") };
  const command: ExternalCall = { kind: "command", command: "npm test" };
  assert.deepEqual(decideCall(inside, situation(null)), { verdict: "refuse", tell: GATE_TELL.noChanges });
  assert.deepEqual(decideCall(command, situation(null)), { verdict: "refuse", tell: GATE_TELL.noCommands });
  for (const call of [inside, outside, command]) assert.deepEqual(decideCall(call, situation("plan")), { verdict: "refuse", tell: GATE_TELL.denied });
  assert.deepEqual(decideCall(inside, situation("ask")), { verdict: "ask", allowSession: true });
  assert.deepEqual(decideCall(outside, situation("ask")), { verdict: "ask", allowSession: false });
  assert.deepEqual(decideCall(outside, situation("edits")), { verdict: "ask", allowSession: false });
  assert.equal(verdict(inside, situation("edits")), "free");
  assert.equal(verdict(command, situation("edits")), "free");
  assert.deepEqual(decideCall(command, situation("ask")), { verdict: "ask", allowSession: true, grant: "npm test" });
  assert.deepEqual(decideCall({ kind: "command", command: "npm test && rm -rf build" }, situation("ask")), { verdict: "ask", allowSession: true }, "a chained command gets no grant");
  const granted = situation("ask", { project: { root, mode: "ask", commands: ["npm test"] } });
  assert.equal(verdict({ kind: "command", command: "npm test -- --watch" }, granted), "free", "a granted command and longer ones that start with it");
  assert.equal(verdict({ kind: "command", command: "npm test; rm -rf ." }, granted), "ask");
});

test("a path is judged where a write lands: through a link into folders not made yet, and through a link to nothing", () => {
  // A write makes the folders it lacks, so `out/new/x.txt` lands in the secrets folder `out` points to.
  assert.equal(realPath(join(root, "out", "new", "deeper", "x.txt")), join(base, "secrets", "new", "deeper", "x.txt"));
  assert.equal(realPath(join(root, "src", "new", "x.ts")), join(root, "src", "new", "x.ts"), "new folders in the project stay in it");
  const dangling = join(root, "dangling");
  symlinkSync(join(base, "nowhere", "file.txt"), dangling);
  assert.equal(realPath(dangling), join(base, "nowhere", "file.txt"), "a link to nothing: where writing through it creates the file");
  const loop = join(root, "loop");
  symlinkSync(loop, loop);
  assert.equal(realPath(join(loop, "x")), join(loop, "x"), "a link to itself ends, as the system gives up on it");
  const edits = situation("edits");
  assert.equal(verdict({ kind: "change", how: "write", path: realPath(join(root, "out", "new", "x.txt")) }, edits), "ask", "outside the project, asked");
  assert.equal(verdict({ kind: "change", how: "write", path: realPath(dangling) }, edits), "ask");
  assert.equal(verdict({ kind: "change", how: "write", path: realPath(join(root, "src", "new", "x.ts")) }, edits), "free");
});

test("an MCP tool runs freely only when a server marks it read-only and not destructive; resources always do", () => {
  const s = situation(null);
  assert.equal(verdict({ kind: "tool", tool: "lookup", server: "notes", hints: { readOnly: true } }, s), "free");
  assert.equal(verdict({ kind: "tool", tool: "lookup", server: "notes", hints: { readOnly: true, destructive: true } }, s), "ask");
  assert.equal(verdict({ kind: "tool", tool: "lookup", hints: { readOnly: true } }, s), "ask", "a tool from no server the user connected is not believed");
  assert.equal(verdict({ kind: "tool", tool: "save", server: "notes" }, s), "ask");
  assert.equal(verdict({ kind: "resource", how: "read", server: "notes", uri: "note://today" }, situation(null, { unattended: true })), "free");
  assert.equal(readOnlyByHints({ readOnly: true }), true);
  assert.equal(readOnlyByHints({ readOnly: true, destructive: true }), false);
  assert.equal(readOnlyByHints(undefined), false);
});

/** A run's gate with stand-ins: what it asked, recorded and kept. `answers` are given in turn, or held open. */
function harness(mode: SessionMode | null = "ask", options: { answers?: string[]; unattended?: boolean } = {}) {
  const asked: GateRequest[] = [];
  const steps: GateStep[] = [];
  const changed: Array<{ path: string; added: number; removed: number; created: boolean }> = [];
  const receipts: string[] = [];
  const waiting: Array<{ resolve(answer: string): void; reject(error: Error): void; recheck(): "allow" | "deny" | undefined }> = [];
  const state = { live: true, mode, open: 0, most: 0 };
  const deps: GateDeps = {
    situation: () => ({ ...situation(state.mode), unattended: options.unattended ?? false }),
    ask: (request, recheck) => {
      asked.push(request);
      state.open++;
      state.most = Math.max(state.most, state.open);
      const answer = options.answers?.shift();
      const settled = <T>(value: T) => { state.open--; return value; };
      if (answer) return Promise.resolve(settled(answer));
      return new Promise<string>((resolve, reject) => waiting.push({
        resolve: (value) => resolve(settled(value)), reject: (error) => { settled(0); reject(error); }, recheck,
      }));
    },
    live: () => state.live,
    step: (step) => steps.push(step),
    changed: (file) => changed.push(file),
    receipt: (call) => receipts.push(call.tool),
    words: englishGateWords, locale: "en", assistant: "Zirma",
    now: () => 1000,
  };
  return { gate: createExternalGate(deps), asked, steps, changed, receipts, waiting, state };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a change: asked with its diff, recorded as started then done, and kept by its path in the project", async () => {
  const run = harness("ask", { answers: ["allow"] });
  const verdict = await run.gate.before({ kind: "change", how: "write", path: join(root, "new.txt"), diff: "+hello", name: "write" });
  assert.equal(verdict.go, true);
  assert.deepEqual(run.asked, [{ question: `Let Zirma create this file?\n${join(root, "new.txt")}`, detail: "+hello", allowSession: true }], "core knows the file is new");
  run.gate.after(verdict.step, { ok: true, added: 1, removed: 0 });
  assert.deepEqual(run.steps.map((step) => [step.tool, step.kind, step.label, step.about, step.status]), [
    ["write", "change", "Write file", "new.txt", "started"], ["write", "change", "Write file", "new.txt", "done"],
  ]);
  assert.deepEqual(run.changed, [{ path: "new.txt", added: 1, removed: 0, created: true }]);

  const edit = harness("ask", { answers: ["allow"] });
  const linked = await edit.gate.before({ kind: "change", how: "edit", path: join(root, "out", "key.txt"), diff: "x".repeat(12_000) });
  assert.match(edit.asked[0].question, /^Let Zirma change this file\?\n.*secrets\/key\.txt$/, "a link out of the project is named where it points");
  assert.equal(edit.asked[0].allowSession, false, "and counts as outside");
  assert.match(edit.asked[0].detail ?? "", /\n… \(diff truncated\)$/);
  edit.gate.after(linked.step, { ok: true, added: 1, removed: 1 });
  assert.deepEqual(edit.changed, [{ path: join(base, "secrets", "key.txt"), added: 1, removed: 1, created: false }], "outside, in full");
});

test("a command: its step ends with the exit code, the time and the end of what it printed; a non-zero exit is a failure", async () => {
  const run = harness("edits");
  const first = await run.gate.before({ kind: "command", command: "npm  test", name: "bash" });
  run.gate.after(first.step, { ok: true, exit: 0, output: "ok" });
  const second = await run.gate.before({ kind: "command", command: "npm run broken" });
  run.gate.after(second.step, { ok: false, exit: 3, output: "broken" });
  assert.deepEqual(run.asked, [], "edits mode runs commands");
  assert.deepEqual(run.steps.filter((step) => step.status !== "started").map((step) => [step.tool, step.kind, step.about, step.status, step.exit, step.ms, step.output]), [
    ["bash", "command", "npm test", "done", 0, 0, "ok"],
    ["command", "command", "npm run broken", "failed", 3, 0, "broken"],
  ]);
});

test("an outside tool that may change things leaves a receipt; a read-only one and a resource leave only steps", async () => {
  const run = harness(null, { answers: ["allow"] });
  for (const call of [
    { kind: "tool", tool: "save", server: "notes", input: { text: "hi" }, name: "mcp__notes__save" },
    { kind: "tool", tool: "lookup", server: "notes", hints: { readOnly: true }, name: "mcp__notes__lookup" },
    { kind: "resource", how: "read", server: "notes", uri: "note://today", name: "read_mcp_resource" },
  ] satisfies ExternalCall[]) {
    const verdict = await run.gate.before(call);
    run.gate.after(verdict.step, { ok: true });
  }
  assert.deepEqual(run.asked.map((request) => request.question), ["Let Zirma use notes's “save”?\n{\"text\":\"hi\"}"]);
  assert.deepEqual(run.receipts, ["mcp__notes__save"]);
  assert.deepEqual(run.steps.filter((step) => step.status === "done").map((step) => [step.kind, step.label]), [
    ["tool", "notes · save"], ["tool", "notes · lookup"], ["resource", "notes · note://today"],
  ]);
});

test("a no and a refusal: the call does not go on, the model is told why, the step says declined, nothing is kept", async () => {
  const run = harness("ask", { answers: ["deny"] });
  const denied = await run.gate.before({ kind: "tool", tool: "save", server: "notes" });
  assert.deepEqual(denied, { step: run.steps[0].id, go: false, tell: GATE_TELL.denied });
  run.gate.after(denied.step, { ok: true });
  assert.deepEqual(run.receipts, [], "a report for a call that never went on is ignored");
  const plan = harness("plan");
  assert.deepEqual(await plan.gate.before({ kind: "command", command: "ls" }), { step: plan.steps[0].id, go: false, tell: GATE_TELL.denied });
  assert.deepEqual(plan.asked, [], "a refusal asks nobody");
  assert.deepEqual([...run.steps, ...plan.steps].map((step) => step.status), ["declined", "declined"]);
});

test("questions wait their turn: one open request at a time, and each is decided again when its turn comes", async () => {
  const run = harness("ask");
  const first = run.gate.before({ kind: "command", command: "npm test" });
  const second = run.gate.before({ kind: "change", how: "edit", path: join(root, "src", "app.ts") });
  const third = run.gate.before({ kind: "tool", tool: "save", server: "notes" });
  await settle();
  assert.equal(run.asked.length, 1, "only the first is asked");
  // The user turns on always-allow while the first is open: it settles by the new mode, and so does the second.
  run.state.mode = "edits";
  assert.equal(run.waiting[0].recheck(), "allow");
  run.waiting[0].resolve("allow");
  assert.equal((await first).go, true);
  assert.equal((await second).go, true);
  assert.equal(run.asked.length, 2, "the edit was never asked; the outside tool still is");
  run.waiting[1].resolve("deny");
  assert.equal((await third).go, false);
  assert.equal(run.state.most, 1);
});

test("a run that stops: nothing runs and nothing is recorded, whether it stopped before the call or while the user was asked", async () => {
  const lost = harness("edits");
  lost.state.live = false;
  assert.deepEqual(await lost.gate.before({ kind: "command", command: "ls" }), { step: "", go: false, tell: GATE_TELL.ended });
  assert.deepEqual(lost.steps, []);

  const cancelled = harness("ask");
  const waiting = cancelled.gate.before({ kind: "command", command: "rm -rf build" });
  await settle();
  cancelled.state.live = false;
  cancelled.waiting[0].reject(new Error("cancelled"));
  const verdict = await waiting;
  assert.equal(verdict.go, false);
  assert.equal(verdict.go === false && verdict.tell, GATE_TELL.ended);
  assert.deepEqual(cancelled.steps, [], "no step: the user saw a question, not a call");
  // An answer that fails without the run stopping is a no.
  const failing = harness("ask");
  const failed = failing.gate.before({ kind: "command", command: "ls -la" });
  await settle();
  failing.waiting[0].reject(new Error("world closed"));
  assert.deepEqual(await failed, { step: failing.steps[0].id, go: false, tell: GATE_TELL.denied });
});

test("after: only the first report for a step counts, one for an unknown step is ignored, and a step never reported is interrupted", async () => {
  const run = harness("edits");
  const done = await run.gate.before({ kind: "change", how: "edit", path: join(root, "src", "app.ts") });
  const lost = await run.gate.before({ kind: "command", command: "npm run dev" });
  run.gate.after(done.step, { ok: true, added: 2, removed: 1 });
  run.gate.after(done.step, { ok: true, added: 9, removed: 9 });
  run.gate.after("not-a-step", { ok: true });
  run.gate.settle();
  run.gate.settle();
  assert.deepEqual(run.changed, [{ path: join("src", "app.ts"), added: 2, removed: 1, created: false }]);
  assert.deepEqual(run.steps.map((step) => [step.id === done.step ? "edit" : step.id === lost.step ? "command" : "?", step.status]), [
    ["edit", "started"], ["command", "started"], ["edit", "done"], ["command", "interrupted"],
  ]);
  run.gate.after(lost.step, { ok: true, exit: 0 });
  assert.equal(run.steps.length, 4, "a report after the run ended is ignored");
});

test("a background command a Zirma tool starts is decided like the engine's own commands, and records no step of its own", async () => {
  const run = harness("ask", { answers: ["always"] });
  assert.equal(await run.gate.command("Let Zirma run this command in the background?", "npm run dev"), "allow");
  assert.deepEqual(run.asked, [{ question: "Let Zirma run this command in the background?", detail: "npm run dev", detailKind: "command", allowSession: true, grant: "npm run dev" }]);
  assert.equal(await harness("plan").gate.command("?", "npm run dev"), "deny");
  assert.equal(await harness(null).gate.command("?", "npm run dev"), "deny");
  assert.equal(await harness("ask", { unattended: true }).gate.command("?", "npm run dev"), "deny");
  assert.deepEqual(run.steps, []);
});
