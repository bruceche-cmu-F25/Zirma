/** The core's gate for the engine's own tools (gate.ts): the rule as a pure function, and the life of one call
 * through a run's gate, with stand-ins for what the executor gives it. The whole path through a real engine is
 * engine-pi/test/gate.test.ts. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createExternalGate, decideCall, DELEGATE_LIMITS, englishGateWords, GATE_TELL, readOnlyByHints, realPath, sensitivePath,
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

const home = join(base, "home");
mkdirSync(join(home, ".ssh"), { recursive: true });
const situation = (mode: SessionMode | null, extra: Partial<Situation> = {}): Situation => ({
  project: mode ? { root, mode, commands: [] } : null, others: [other], readable: [skills], files: [], unattended: false,
  home, scratch: [], written: [], folders: [], tools: [], protectedDirs: [], ...extra,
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

test("a session set to always allow looks anywhere but the sensitive places, and writes in the temporary folders", () => {
  const tmp = join(base, "tmp");
  const data = join(base, "elsewhere", "world");
  const edits = situation("edits", { scratch: [tmp], protectedDirs: [data] });
  const write = (path: string): ExternalCall => ({ kind: "change", how: "write", path });
  assert.equal(verdict(look(join(base, "notes", "a.md")), edits), "free");
  assert.equal(verdict(look(join(base, "notes"), "search"), edits), "free");
  assert.equal(verdict(look(home, "list"), edits), "free", "the names in the home folder");
  assert.equal(verdict(look(join(base, "notes", "a.md")), situation("ask", { scratch: [tmp] })), "ask", "only in that mode");
  // Sensitive places ask as before, and so does a search or a find that would pass through one.
  for (const path of [join(home, ".ssh", "config"), join(base, "notes", ".env"), join(data, "world.sqlite")]) {
    assert.deepEqual(decideCall(look(path), edits), { verdict: "ask", allowSession: false }, path);
  }
  for (const how of ["search", "find"] as const) for (const path of [home, base, "/", join(base, "elsewhere")]) assert.equal(verdict(look(path, how), edits), "ask", `${how} ${path}`);
  assert.equal(verdict(write(join(tmp, "shots", "capture.mjs")), edits), "free");
  assert.equal(verdict(write(join(tmp, ".env")), edits), "ask");
  assert.equal(verdict(write(join(base, "notes", "a.md")), edits), "ask", "elsewhere, a change still asks");
  assert.equal(verdict(write(join(tmp, "x.mjs")), situation("ask", { scratch: [tmp] })), "ask");
  assert.equal(verdict(write(join(tmp, "x.mjs")), situation("plan", { scratch: [tmp] })), "refuse");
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
  assert.equal(verdict({ kind: "resource", how: "read", uri: "note://today" }, situation(null)), "ask", "reading a resource from no server the user connected asks");
  assert.equal(verdict({ kind: "resource", how: "list" }, situation(null)), "free", "listing spans only the servers the adapter connected");
  assert.equal(readOnlyByHints({ readOnly: true }), true);
  assert.equal(readOnlyByHints({ readOnly: true, destructive: true }), false);
  assert.equal(readOnlyByHints(undefined), false);
});

test("reading asks less (§3.1.2): temporary folders, files this conversation changed and folders it was allowed read freely", () => {
  const scratch = join(base, "scratch"), allowed = join(base, "docs");
  const shot = join(scratch, "zshot", "phone.png");
  const everyday = situation(null, { scratch: [scratch] });
  assert.equal(verdict(look(shot), everyday), "free", "a screenshot a command just wrote");
  assert.equal(verdict(look(join(scratch, "zshot"), "list"), everyday), "free");
  assert.equal(verdict(look(shot), situation(null, { scratch: [scratch], unattended: true })), "free", "an automation reads them too");
  const away = join(base, "away.txt");
  assert.equal(verdict(look(away), situation(null, { written: [away] })), "free", "a file this conversation changed, read back");
  assert.equal(verdict(look(base, "list"), situation(null, { written: [away] })), "ask", "its folder is not listed for it");
  const granted = situation(null, { folders: [allowed] });
  assert.equal(verdict(look(join(allowed, "plan.md")), granted), "free");
  assert.equal(verdict(look(join(allowed, "a", "b.md")), granted), "free", "and below it");
  assert.equal(verdict(look(allowed, "list"), granted), "free", "and the folder itself");
  assert.equal(verdict(look(`${allowed}-old/plan.md`), granted), "ask", "a sibling with the same prefix is outside");
  assert.equal(verdict(look(join(allowed, "plan.md")), situation(null, { folders: [allowed], unattended: true })), "free", "an allowed folder stays allowed");
});

test("「这次对话都允许」 offers a file's own folder, or the folder looked in; never the root, the home folder or above it", () => {
  const s = situation(null);
  assert.deepEqual(decideCall(look(join(base, "docs", "plan.md")), s), { verdict: "ask", allowSession: false, grant: join(base, "docs") });
  assert.deepEqual(decideCall(look(join(base, "docs"), "search"), s), { verdict: "ask", allowSession: false, grant: join(base, "docs") });
  assert.deepEqual(decideCall(look(join(home, "notes.txt")), s), { verdict: "ask", allowSession: false }, "a file right in the home folder");
  assert.deepEqual(decideCall(look(home, "list"), s), { verdict: "ask", allowSession: false });
  assert.deepEqual(decideCall(look(base, "find"), s), { verdict: "ask", allowSession: false }, "above the home folder");
  assert.deepEqual(decideCall(look("/", "list"), s), { verdict: "ask", allowSession: false }, "the root");
});

test("sensitive places always ask, whatever else is allowed, and offer no folder; skills, sent files and the project come first", () => {
  const scratch = join(base, "scratch");
  const key = join(home, ".ssh", "id_ed25519");
  const loose = situation(null, { scratch: [scratch, join(home, ".ssh")], folders: [join(home, ".ssh"), join(base, "docs")], written: [key] });
  assert.deepEqual(decideCall(look(key), loose), { verdict: "ask", allowSession: false }, "a key, though its folder was allowed");
  assert.deepEqual(decideCall(look(join(scratch, ".env")), loose), { verdict: "ask", allowSession: false }, "an environment file in a temporary folder");
  assert.deepEqual(decideCall(look(join(base, "docs", "server.pem")), loose), { verdict: "ask", allowSession: false });
  assert.deepEqual(decideCall(look(join(home, "Library", "Application Support", "Zirma", "world.sqlite")), loose), { verdict: "ask", allowSession: false }, "Zirma's own data");
  const linuxData = join(base, "xdg", "zirma");
  assert.deepEqual(decideCall(look(join(linuxData, "world.sqlite")), situation(null, { folders: [linuxData], protectedDirs: [linuxData] })), { verdict: "ask", allowSession: false }, "protectedDirs always ask");
  assert.equal(verdict(look(join(home, ".sshx", "notes.txt")), situation(null, { folders: [join(home, ".sshx")] })), "free", "a folder that only starts like one");
  assert.equal(verdict(look(join(base, "secrets", ".env")), situation(null, { files: [join(base, "secrets", ".env")] })), "free", "a file the user sent");
  assert.equal(verdict(look(join(root, ".env")), situation("ask")), "free", "the session's own project");
  assert.deepEqual(decideCall(look(key), situation(null, { unattended: true })), { verdict: "refuse", tell: GATE_TELL.denied });
  assert.equal(sensitivePath(join(base, "docs", ".env.local"), home, []), true);
  assert.equal(sensitivePath(join(base, "docs", "id_ed25519.pub"), home, []), false, "a public key");
});

test("「以后都允许」: a connector's tool offers its name as the grant, and once allowed runs freely, also unattended", () => {
  const save: ExternalCall = { kind: "tool", tool: "save_note", server: "notes" };
  assert.deepEqual(decideCall(save, situation(null)), { verdict: "ask", allowSession: false, grant: "notes/save_note" });
  assert.deepEqual(decideCall({ kind: "tool", tool: "save_note" }, situation(null)), { verdict: "ask", allowSession: false }, "no server the user connected, nothing to keep");
  assert.equal(verdict(save, situation(null, { tools: ["notes/save_note"] })), "free");
  assert.equal(verdict(save, situation(null, { tools: ["notes/save_note"], unattended: true })), "free", "the user said always");
  assert.equal(verdict({ kind: "tool", tool: "delete_note", server: "notes" }, situation(null, { tools: ["notes/save_note"] })), "ask", "only that tool");
  assert.equal(verdict({ kind: "tool", tool: "save_note", server: "other" }, situation(null, { tools: ["notes/save_note"] })), "ask", "only on that server");
});

test("handing a lookup over (subagents.md §4.3): free in a development session in any mode, refused anywhere else and from inside a delegation", () => {
  const hand: ExternalCall = { kind: "delegate", title: "Where sign-in lives", brief: "Find where a sign-in is checked." };
  for (const mode of ["plan", "ask", "edits"] as const) assert.deepEqual(decideCall(hand, situation(mode)), { verdict: "free" }, mode);
  const refused = { verdict: "refuse", tell: GATE_TELL.noDelegate };
  assert.deepEqual(decideCall(hand, situation(null)), refused, "an everyday conversation");
  assert.deepEqual(decideCall(hand, situation(null, { unattended: true })), refused, "an automation's run");
  assert.deepEqual(decideCall(hand, situation("edits", { unattended: true })), refused, "nobody there, even in a project");
  assert.deepEqual(decideCall({ ...hand, under: "step-1" }, situation("edits")), refused, "a helper hands nothing on");
});

test("a call made in a delegation is decided as the session's own: `under` changes no verdict", () => {
  const calls: ExternalCall[] = [
    look(join(root, "src", "app.ts")), look(join(base, "secrets", "key.txt")), look(join(home, ".ssh", "config")), look(base, "search"),
    { kind: "change", how: "edit", path: join(root, "src", "app.ts") }, { kind: "change", how: "write", path: join(base, "away.txt") },
    { kind: "command", command: "npm test" },
    { kind: "tool", tool: "save", server: "notes" }, { kind: "tool", tool: "lookup", server: "notes", hints: { readOnly: true } },
    { kind: "resource", how: "read", uri: "note://today" },
  ];
  const situations = [situation(null), situation(null, { unattended: true }), situation("plan"), situation("ask"), situation("edits")];
  for (const call of calls) for (const s of situations) {
    assert.deepEqual(decideCall({ ...call, under: "step-1" }, s), decideCall(call, s), `${call.kind} in ${s.project?.mode ?? "everyday"}`);
  }
});

/** A run's gate with stand-ins: what it asked, recorded and kept. `answers` are given in turn, or held open. */
function harness(mode: SessionMode | null = "ask", options: { answers?: string[]; unattended?: boolean; onError?: (error: unknown) => void } = {}) {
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
    ...(options.onError ? { onError: options.onError } : {}),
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
  const reported: unknown[] = [];
  const failing = harness("ask", { onError: (error) => reported.push(error) });
  const boom = new Error("world closed");
  const failed = failing.gate.before({ kind: "command", command: "ls -la" });
  await settle();
  failing.waiting[0].reject(boom);
  assert.deepEqual(await failed, { step: failing.steps[0].id, go: false, tell: GATE_TELL.denied });
  assert.deepEqual(reported, [boom], "unexpected gate errors are reported while still failing closed");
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

test("a delegation: its step keeps the title and the brief, the calls made in it name it, and its end keeps what came back and what it used", async () => {
  const run = harness("plan");
  const hand = await run.gate.before({ kind: "delegate", title: "  Where sign-in lives ", brief: "Find where a sign-in is checked.", name: "delegate" });
  assert.equal(hand.go, true);
  const inside = await run.gate.before({ kind: "look", how: "read", path: join(root, "src", "app.ts"), name: "read", under: hand.step });
  run.gate.after(inside.step, { ok: true });
  // The session's own call, made while the delegation is open, names no delegation.
  const own = await run.gate.before({ kind: "look", how: "list", path: root, name: "ls" });
  run.gate.after(own.step, { ok: true });
  run.gate.after(hand.step, { ok: true, conclusion: "It is checked in src/app.ts:1.", spent: { model: "provider/small", input: 1200, output: 300, cacheRead: 0, cost: 0.004 } });
  assert.deepEqual(run.asked, [], "handing over asks nobody");
  assert.deepEqual(run.receipts, [], "and leaves no receipt: it changed nothing");
  assert.deepEqual(run.steps, [
    { id: hand.step, tool: "delegate", kind: "delegate", label: "Look into", about: "Where sign-in lives", brief: "Find where a sign-in is checked.", status: "started" },
    { id: inside.step, tool: "read", kind: "look", label: "Read file", about: join("src", "app.ts"), under: hand.step, status: "started" },
    { id: inside.step, tool: "read", kind: "look", label: "Read file", about: join("src", "app.ts"), under: hand.step, status: "done" },
    { id: own.step, tool: "ls", kind: "look", label: "List folder", about: ".", status: "started" },
    { id: own.step, tool: "ls", kind: "look", label: "List folder", about: ".", status: "done" },
    {
      id: hand.step, tool: "delegate", kind: "delegate", label: "Look into", about: "Where sign-in lives", status: "done", ms: 0,
      conclusion: "It is checked in src/app.ts:1.", spent: { model: "provider/small", input: 1200, output: 300, cacheRead: 0, cost: 0.004 },
    },
  ]);
});

test("a call in a delegation still asks, one question at a time; a refused delegation is declined with its brief and opens nothing", async () => {
  const run = harness("ask", { answers: ["deny"] });
  const hand = await run.gate.before({ kind: "delegate", title: "Keys", brief: "Read the key." });
  const read = await run.gate.before({ kind: "look", how: "read", path: join(base, "secrets", "key.txt"), under: hand.step });
  assert.deepEqual(read, { step: read.step, go: false, tell: GATE_TELL.denied });
  assert.equal(run.asked.length, 1, "a helper's read outside the project asks like any other");
  assert.deepEqual(run.steps.at(-1), { id: read.step, tool: "read", kind: "look", label: "Read file", about: join(base, "secrets", "key.txt"), under: hand.step, status: "declined" });

  const everyday = harness(null);
  const refused = await everyday.gate.before({ kind: "delegate", title: "Keys", brief: "Read the key." });
  assert.deepEqual(refused, { step: refused.step, go: false, tell: GATE_TELL.noDelegate });
  assert.deepEqual(everyday.steps, [{ id: refused.step, tool: "delegate", kind: "delegate", label: "Look into", about: "Keys", brief: "Read the key.", status: "declined" }]);
  everyday.gate.after(refused.step, { ok: true, conclusion: "made up" });
  assert.equal(everyday.steps.length, 1, "a report for a delegation that never went on is ignored");
});

test("`under` is kept only while this run has that delegation open: an unknown step, a step that is no delegation and an ended one are not", async () => {
  const run = harness("edits");
  const hand = await run.gate.before({ kind: "delegate", title: "Layout", brief: "How is src laid out?" });
  const command = await run.gate.before({ kind: "command", command: "ls" });
  const reads = async (under: string) => {
    const verdict = await run.gate.before({ kind: "look", how: "read", path: join(root, "src", "app.ts"), under });
    assert.equal(verdict.go, true, "the call goes on either way");
    return run.steps.find((step) => step.id === verdict.step)?.under;
  };
  assert.equal(await reads(hand.step), hand.step);
  assert.equal(await reads("not-a-step"), undefined);
  assert.equal(await reads(command.step), undefined, "a command is no delegation");
  run.gate.after(hand.step, { ok: true, conclusion: "Flat." });
  assert.equal(await reads(hand.step), undefined, "the delegation has ended");
});

test("a delegation's brief and conclusion are cut to their limits as an event stores them, and what the helper used is kept only as real numbers", async () => {
  const run = harness("plan");
  // Line breaks take two characters each once stored: the cut is by the stored size, so the event always fits.
  const hand = await run.gate.before({ kind: "delegate", title: "t".repeat(300), brief: "b\n".repeat(4000) });
  run.gate.after(hand.step, {
    ok: false, conclusion: `${"c".repeat(11_000)}${"\n".repeat(5000)}`,
    spent: { model: "provider/small", input: 10, output: Number.NaN, cacheRead: -1, cacheWrite: "7" as unknown as number, cost: 0 },
  });
  const [started, ended] = run.steps;
  assert.equal(started.about?.length, 200);
  assert.equal(JSON.stringify(started.brief).length - 2, DELEGATE_LIMITS.brief);
  assert.ok(started.brief?.startsWith("b\nb\n"));
  assert.equal(ended.status, "failed", "a helper that failed still brings back what it had said");
  assert.equal(JSON.stringify(ended.conclusion).length - 2, DELEGATE_LIMITS.conclusion);
  assert.equal(ended.conclusion, `${"c".repeat(11_000)}${"\n".repeat(500)}`);
  assert.deepEqual(ended.spent, { model: "provider/small", input: 10, cost: 0 });
  assert.equal(ended.brief, undefined, "the brief is recorded once, when the step is first written");

  const quiet = harness("plan");
  const bare = await quiet.gate.before({ kind: "delegate", title: "Layout", brief: "How is src laid out?" });
  quiet.gate.after(bare.step, { ok: true, spent: {} });
  assert.deepEqual(quiet.steps[1], { id: bare.step, tool: "delegate", kind: "delegate", label: "Look into", about: "Layout", status: "done", ms: 0 });
});

test("a run that ends with a delegation open: the delegation and the calls still running in it are closed as interrupted", async () => {
  const run = harness("plan");
  const hand = await run.gate.before({ kind: "delegate", title: "Layout", brief: "How is src laid out?" });
  const done = await run.gate.before({ kind: "look", how: "read", path: join(root, "src", "app.ts"), under: hand.step });
  run.gate.after(done.step, { ok: true });
  const reading = await run.gate.before({ kind: "look", how: "list", path: root, under: hand.step });
  run.gate.settle();
  assert.deepEqual(run.steps.slice(-2), [
    { id: hand.step, tool: "delegate", kind: "delegate", label: "Look into", about: "Layout", status: "interrupted" },
    { id: reading.step, tool: "list", kind: "look", label: "List folder", about: ".", under: hand.step, status: "interrupted" },
  ]);
  run.gate.after(hand.step, { ok: true, conclusion: "late" });
  assert.equal(run.steps.filter((step) => step.id === hand.step).length, 2, "a report after the run ended is ignored");
  // Stopped before the hand-over: nothing is recorded.
  run.state.live = false;
  assert.deepEqual(await run.gate.before({ kind: "delegate", title: "More", brief: "…" }), { step: "", go: false, tell: GATE_TELL.ended });
});
