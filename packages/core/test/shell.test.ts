import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  addProject, answerRequest, commandAllowed, CORE_MIGRATIONS, createRunDrain, getConversation, getRun, grantCommand, listCommandGrants, listEvents,
  findProject, openWorld, pairDevice, revokeCommand, revokeDevice, setDeviceScope, simpleCommand, startSession, submitRun, trustProject, updateConversation,
  type EnginePort, type EngineRequest, type ExternalCall, type ExternalGate, type RunProfile, type World,
} from "../src/index.ts";

const world = (): World => openWorld(":memory:", CORE_MIGRATIONS);
const PROFILES: Record<string, RunProfile> = {
  assistant: { instructions: "", tools: [] },
  developer: { instructions: "", tools: [], workspace: true, modes: { plan: "", ask: "", edits: "" } },
};
function session(w: World) {
  const project = trustProject(w, addProject(w, { path: mkdtempSync(join(tmpdir(), "alfred-shell-")), name: "Shop" }).id);
  return startSession(w, { projectId: project.id, title: "Run the tests", mode: "ask" });
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
/** Whether the run lets the engine make `call`, as these tests spell it. */
const verdict = async (external: ExternalGate, call: ExternalCall) => ((await external.before(call)).go ? "allow" : "deny");
const shellCall = (text: string): ExternalCall => ({ kind: "command", command: text });

test("only a plain command can be allowed for a session, and a grant covers it with more arguments, nothing else", () => {
  for (const plain of ["npm test", "  git   status ", "node --test packages/core/test/shell.test.ts"]) assert.ok(simpleCommand(plain), plain);
  for (const not of ["", "npm test; rm -rf x", "npm test && rm -rf x", "cat a | sh", "echo $(whoami)", "echo `whoami`", "echo ${HOME}", "ls > out", "cat < in", "sleep 9 &", "a\nb"]) {
    assert.equal(simpleCommand(not), false, not);
  }
  const grants = ["npm test"];
  assert.ok(commandAllowed(grants, "npm test"));
  assert.ok(commandAllowed(grants, "npm  test -- shell"), "more arguments after it");
  assert.equal(commandAllowed(grants, "npm testx"), false, "not a longer word");
  assert.equal(commandAllowed(grants, "npm run build"), false);
  assert.equal(commandAllowed(grants, "npm test; rm -rf x"), false, "a chain always asks");
  assert.equal(commandAllowed(grants, "npm test | tee log"), false);
});

test("a command asks, shown whole; `always` allows it for the rest of that session, and is taken back by the user or with the device", async () => {
  const w = world();
  const s = session(w);
  const answers: string[] = [];
  const seen: EngineRequest[] = [];
  const engine: EnginePort = {
    async submit(request) {
      seen.push(request);
      answers.push(await verdict(request.external, shellCall("npm test")));
      answers.push(await verdict(request.external, shellCall("npm test && rm -rf build")));
      return { reply: "ran" };
    },
  };
  const drain = createRunDrain(w, engine, { owner: "test-owner", profiles: PROFILES });
  const phone = pairDevice(w, { token: "t".repeat(40), name: "Phone", kind: "phone" });
  assert.deepEqual(phone.scopes, [], "no device starts with dev");
  assert.deepEqual(setDeviceScope(w, phone.id, "dev", true).scopes, ["dev"]);

  const run = submitRun(w, { requestId: "r1", goal: "Run the tests", profile: "developer", conversationId: s.id }).run;
  const done = drain.kick();
  await tick();
  const first = getRun(w, run.id).run.request!;
  assert.equal(first.detail, "npm test");
  assert.equal(first.detailKind, "command");
  assert.equal(first.grant, "npm test");
  assert.deepEqual(new Set(first.options), new Set(["allow", "deny", "always", "allow_session"]));
  answerRequest(w, run.id, { requestId: first.id, answer: "always", by: phone.id });
  await tick();
  // A chained command can change the session mode, but cannot create a command prefix grant.
  const second = getRun(w, run.id).run.request!;
  assert.equal(second.detail, "npm test && rm -rf build");
  assert.deepEqual(new Set(second.options), new Set(["allow", "deny", "allow_session"]));
  assert.equal(second.grant, undefined);
  answerRequest(w, run.id, { requestId: second.id, answer: "deny" });
  await done;
  assert.deepEqual(answers, ["allow", "deny"]);

  assert.deepEqual(listCommandGrants(w, s.id).map((grant) => [grant.command, grant.by]), [["npm test", phone.id]]);
  assert.deepEqual(getConversation(w, s.id).commands, ["npm test"]);
  assert.equal(getConversation(w, s.id).mode, "ask");
  // The command is not in the log's question: the event keeps the question, not what was asked about.
  const waiting = listEvents(w).events.filter((event) => event.kind === "run.waiting");
  assert.ok(waiting.every((event) => !JSON.stringify(event.payload).includes("npm test")));

  // The next run is told what is allowed.
  submitRun(w, { requestId: "r2", goal: "Again", profile: "developer", conversationId: s.id });
  const again = drain.kick();
  await tick();
  assert.deepEqual(seen[1].workspace?.commands, ["npm test"]);
  const pending = getRun(w, listEvents(w).events.findLast((event) => event.kind === "run.waiting")!.runId!).run;
  assert.equal(pending.request!.detail, "npm test && rm -rf build", "the granted command ran without asking");
  answerRequest(w, pending.id, { requestId: pending.request!.id, answer: "deny" });
  await again;

  // The user takes one back; turning the device's scope off (or revoking it) ends what it allowed.
  grantCommand(w, s.id, "git status", "home");
  assert.deepEqual(revokeCommand(w, s.id, "git status").map((grant) => grant.command), ["npm test"]);
  setDeviceScope(w, phone.id, "dev", false);
  assert.deepEqual(getConversation(w, s.id).commands, []);
  grantCommand(w, s.id, "npm test", phone.id);
  revokeDevice(w, phone.id);
  assert.deepEqual(getConversation(w, s.id).commands, []);
  assert.throws(() => grantCommand(w, s.id, "a; b", "home"), /plain command/);
});

for (const choice of ["approval card", "permission menu"]) {
  test(`choosing always allow from the ${choice} takes effect during the run and only in that session`, async () => {
    const w = world();
    const s = session(w);
    const other = startSession(w, { projectId: s.projectId!, title: "Other task" });
    const engine: EnginePort = {
      async submit(request, signal) {
        const first = await verdict(request.external, shellCall("cd . && npm run typecheck 2>&1 | tail -20"));
        if (first === "deny") return { reply: "declined" };
        const shell = await verdict(request.external, shellCall("npm test | tail -5"));
        const process = await request.tools[0].execute({}, signal);
        return { reply: [shell, process].join(", ") };
      },
    };
    const developer: RunProfile = { ...PROFILES.developer, tools: [{
      name: "process_start", label: "Start process", description: "", parameters: {},
      execute: (_input, _signal, ctx) => ctx!.command!("Start the process?", "npm run dev"),
    }] };
    const drain = createRunDrain(w, engine, { owner: "home", profiles: { developer } });
    const submit = (requestId: string, conversationId: string) =>
      submitRun(w, { requestId, goal: "Check the project", profile: "developer", conversationId }).run.id;
    const run = submit("r1", s.id);
    const sibling = submit("r2", other.id);
    const done = drain.kick();
    await tick();
    const request = getRun(w, run).run.request!;
    const siblingRequest = getRun(w, sibling).run.request!;
    if (choice === "approval card") {
      assert.ok(request.options.includes("allow_session"));
      answerRequest(w, run, { requestId: request.id, answer: "allow_session" });
    } else {
      updateConversation(w, s.id, { mode: "edits" });
    }
    assert.equal(getConversation(w, s.id).mode, "edits", "the menu and the saved session immediately agree");
    await tick();
    assert.equal(getRun(w, run).run.outcome?.reply, "allow, allow");
    assert.deepEqual(getConversation(w, s.id).commands, []);
    assert.equal(getRun(w, sibling).run.request?.id, siblingRequest.id);
    assert.equal(getConversation(w, other.id).mode, "ask");
    answerRequest(w, sibling, { requestId: siblingRequest.id, answer: "deny" });
    await done;

    const next = submit("r3", s.id);
    const finished = drain.kick();
    await tick();
    assert.equal(getRun(w, next).run.outcome?.reply, "allow, allow");
    assert.equal(getRun(w, next).events.some((event) => event.kind === "run.waiting"), false);
    await finished;
    w.close();
  });
}

test("session approval leaves outside edits and external tools gated and the run honors later mode changes", async () => {
  const w = world();
  const s = session(w);
  const root = findProject(w, s.projectId!)!.path;
  const away = join(mkdtempSync(join(tmpdir(), "alfred-away-")), "y.txt");
  const engine: EnginePort = {
    async submit({ external }) {
      const outside = await verdict(external, { kind: "change", how: "write", path: away, diff: "+y" });
      const inside = await verdict(external, { kind: "change", how: "write", path: join(root, "x.txt"), diff: "+x" });
      const connector = await verdict(external, { kind: "tool", tool: "send_note", server: "notes", input: { text: "hi" } });
      const shell = await verdict(external, shellCall("npm run check"));
      const plan = await verdict(external, shellCall("npm run check"));
      return { reply: [outside, inside, connector, shell, plan].join(", ") };
    },
  };
  const drain = createRunDrain(w, engine, { owner: "home", profiles: PROFILES });
  const run = submitRun(w, { requestId: "r1", goal: "Check", profile: "developer", conversationId: s.id }).run;
  const done = drain.kick();
  await tick();
  const outside = getRun(w, run.id).run.request!;
  assert.match(outside.question, /^Let Zirma create this file\?\n.*y\.txt$/);
  updateConversation(w, s.id, { mode: "edits" });
  assert.equal(getRun(w, run.id).run.request?.id, outside.id);
  assert.deepEqual(outside.options, ["allow", "deny"]);
  assert.throws(() => answerRequest(w, run.id, { requestId: outside.id, answer: "allow_session" }));
  answerRequest(w, run.id, { requestId: outside.id, answer: "deny" });
  await tick();
  const connector = getRun(w, run.id).run.request!;
  assert.equal(connector.question, "Let Zirma use notes's “send_note”?\n{\"text\":\"hi\"}");
  assert.deepEqual(connector.options, ["allow", "deny", "always"], "a connector's tool may be allowed always, never by the session's mode");
  updateConversation(w, s.id, { mode: "ask" });
  answerRequest(w, run.id, { requestId: connector.id, answer: "allow" });
  await tick();
  const command = getRun(w, run.id).run.request!;
  assert.equal(command.detail, "npm run check");
  answerRequest(w, run.id, { requestId: command.id, answer: "allow" });
  updateConversation(w, s.id, { mode: "plan" });
  await tick();
  assert.equal(getRun(w, run.id).run.outcome?.reply, "deny, allow, allow, allow, deny");
  await done;
  w.close();
});

test("an everyday conversation runs no commands", async () => {
  const w = world();
  let answer = "";
  const engine: EnginePort = { async submit(request) { answer = await verdict(request.external, shellCall("ls")); return { reply: "" }; } };
  const drain = createRunDrain(w, engine, { owner: "test-owner", profiles: PROFILES });
  submitRun(w, { requestId: "r1", goal: "ls", profile: "assistant" });
  await drain.kick();
  assert.equal(answer, "deny");
});
