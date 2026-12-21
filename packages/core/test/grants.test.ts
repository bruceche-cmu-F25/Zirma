/** Fewer questions (docs/design/engine-seam.md §3.1.2), through a real run: what "always" keeps for a folder and for a
 * connector's tool, where it holds and where it does not, and how it is taken back. The rule itself is
 * gate.test.ts. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  addProject, answerRequest, claimNextRun, CORE_MIGRATIONS, createRunDrain, forgetConnectorTools, getConversation, getRun, listEvents, listFolderGrants, listToolGrants, openRequest, openWorld,
  pairDevice, revokeDevice, revokeTool, RunError, startSession, submitRun, trustProject,
  type EnginePort, type ExternalCall, type ExternalGate, type RunProfile, type World,
} from "../src/index.ts";

const world = (): World => openWorld(":memory:", CORE_MIGRATIONS);
const PROFILES: Record<string, RunProfile> = {
  assistant: { instructions: "", tools: [] },
  developer: { instructions: "", tools: [], workspace: true, modes: { plan: "", ask: "", edits: "" } },
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
const go = async (external: ExternalGate, call: ExternalCall) => ((await external.before(call)).go ? "allow" : "deny");
/** A folder outside the temporary ones and the home folder, so reading it asks. */
const outside = () => {
  const dir = join(homedir(), ".zirma-grants-test-never-made", Math.random().toString(36).slice(2));
  return { dir, file: join(dir, "plan.md") };
};
const read = (path: string): ExternalCall => ({ kind: "look", how: "read", path });

test("「这次对话都允许」: the folder is read without asking for the rest of that conversation, not in another, and goes with the device", async () => {
  const w = world();
  const { dir, file } = outside();
  const calls: ExternalCall[][] = [[read(file), read(join(dir, "notes", "b.md"))], [read(join(dir, "c.md"))], [read(join(dir, "c.md"))]];
  const answers: string[][] = [];
  const engine: EnginePort = {
    async submit(request) {
      const mine: string[] = [];
      for (const call of calls[answers.length] ?? []) mine.push(await go(request.external, call));
      answers.push(mine);
      return { reply: "read" };
    },
  };
  const drain = createRunDrain(w, engine, { owner: "home", profiles: PROFILES });
  const phone = pairDevice(w, { token: "p".repeat(40), name: "Phone", kind: "phone" });

  const first = submitRun(w, { requestId: "r1", goal: "Read my plan", profile: "assistant" }).run;
  let done = drain.kick();
  await tick();
  const asked = getRun(w, first.id).run.request!;
  assert.equal(asked.detailKind, "folder");
  assert.equal(asked.grant, dir, "the file's own folder");
  assert.deepEqual(new Set(asked.options), new Set(["allow", "deny", "always"]), "no session mode to switch in an everyday chat");
  assert.match(asked.question, /plan\.md/);
  answerRequest(w, first.id, { requestId: asked.id, answer: "always", by: phone.id });
  await done;
  assert.deepEqual(answers[0], ["allow", "allow"], "the second read, deeper in the folder, did not ask");
  assert.deepEqual(listFolderGrants(w, first.conversationId).map((grant) => [grant.folder, grant.by]), [[dir, phone.id]]);

  // The next turn of the same conversation reads there freely.
  submitRun(w, { requestId: "r2", goal: "And the other one", profile: "assistant", conversationId: first.conversationId });
  await drain.kick();
  assert.deepEqual(answers[1], ["allow"]);
  assert.equal(listEvents(w).events.filter((event) => event.kind === "run.waiting").length, 1, "asked once in all");

  // Another conversation asks again.
  const other = submitRun(w, { requestId: "r3", goal: "Read it here", profile: "assistant" }).run;
  done = drain.kick();
  await tick();
  const again = getRun(w, other.id).run.request!;
  assert.equal(again.grant, dir);
  answerRequest(w, other.id, { requestId: again.id, answer: "deny" });
  await done;

  revokeDevice(w, phone.id);
  assert.deepEqual(listFolderGrants(w, first.conversationId), [], "a removed device's word goes with it");
});

test("「以后都允许」: a connector's tool runs without asking from then on, in any conversation, until taken back", async () => {
  const w = world();
  const save: ExternalCall = { kind: "tool", tool: "save_note", server: "notes", input: { title: "x" } };
  const runs: string[][] = [];
  const engine: EnginePort = {
    async submit(request) {
      runs.push([await go(request.external, save), await go(request.external, save)]);
      return { reply: "saved" };
    },
  };
  const drain = createRunDrain(w, engine, { owner: "home", profiles: PROFILES });
  const first = submitRun(w, { requestId: "r1", goal: "Save it", profile: "assistant" }).run;
  let done = drain.kick();
  await tick();
  const asked = getRun(w, first.id).run.request!;
  assert.equal(asked.detailKind, "tool");
  assert.equal(asked.grant, "notes/save_note");
  assert.deepEqual(new Set(asked.options), new Set(["allow", "deny", "always"]));
  answerRequest(w, first.id, { requestId: asked.id, answer: "always" });
  await done;
  assert.deepEqual(runs[0], ["allow", "allow"]);
  assert.deepEqual(listToolGrants(w).map((grant) => [grant.server, grant.tool, grant.by]), [["notes", "save_note", "home"]]);
  assert.ok(listEvents(w).events.some((event) => event.kind === "connector.tool_allowed"));

  // Another conversation: no question.
  submitRun(w, { requestId: "r2", goal: "Save another", profile: "assistant" });
  await drain.kick();
  assert.deepEqual(runs[1], ["allow", "allow"]);

  // Taken back: it asks again.
  revokeTool(w, "notes", "save_note");
  const third = submitRun(w, { requestId: "r3", goal: "Save a third", profile: "assistant" }).run;
  done = drain.kick();
  await tick();
  const back = getRun(w, third.id).run.request!;
  assert.equal(back.grant, "notes/save_note");
  answerRequest(w, third.id, { requestId: back.id, answer: "always" });
  await done;
  assert.equal(forgetConnectorTools(w, "notes"), 1, "removing the connector forgets what was allowed of it");
  assert.deepEqual(listToolGrants(w), []);
});

test("temporary folders and the files this conversation changed are read without asking; a key there still asks", async () => {
  const w = world();
  const project = trustProject(w, addProject(w, { path: realpathSync(mkdtempSync(join(tmpdir(), "zirma-grants-"))), name: "Shop" }).id);
  const session = startSession(w, { projectId: project.id, title: "Shots", mode: "edits" });
  const shots = realpathSync(mkdtempSync(join(tmpdir(), "zirma-shots-")));
  mkdirSync(join(shots, "out"));
  const { dir } = outside();
  const away = join(dir, "away.txt");
  const results: string[][] = [];
  const engine: EnginePort = {
    async submit(request) {
      if (results.length === 0) {
        const shot = await go(request.external, read(join(shots, "out", "phone.png")));
        const write = await request.external.before({ kind: "change", how: "write", path: away });
        if (write.go) request.external.after(write.step, { ok: true, added: 1, removed: 0 });
        results.push([shot, write.go ? "allow" : "deny"]);
      } else {
        results.push([await go(request.external, read(away)), await go(request.external, read(join(shots, ".env")))]);
      }
      return { reply: "done" };
    },
  };
  const drain = createRunDrain(w, engine, { owner: "home", profiles: PROFILES, scratch: [shots] });
  const first = submitRun(w, { requestId: "r1", goal: "Take shots", profile: "developer", conversationId: session.id }).run;
  let done = drain.kick();
  await tick();
  const change = getRun(w, first.id).run.request!;
  assert.match(change.question, /away\.txt/, "the screenshot did not ask; the write outside the project does");
  answerRequest(w, first.id, { requestId: change.id, answer: "allow" });
  await done;
  assert.deepEqual(results[0], ["allow", "allow"]);

  const second = submitRun(w, { requestId: "r2", goal: "Look again", profile: "developer", conversationId: session.id }).run;
  done = drain.kick();
  await tick();
  const key = getRun(w, second.id).run.request!;
  assert.match(key.question, /\.env/, "the changed file was read back freely; the environment file asks");
  assert.equal(key.grant, undefined, "and offers no folder");
  assert.deepEqual(new Set(key.options), new Set(["allow", "deny"]));
  answerRequest(w, second.id, { requestId: key.id, answer: "deny" });
  await done;
  assert.deepEqual(results[1], ["allow", "deny"]);
});

test("answering always without a detailKind refuses instead of switching the session to edits", () => {
  const w = world();
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "zirma-always-")));
  const project = addProject(w, { path: folder });
  trustProject(w, project.id);
  const session = startSession(w, { projectId: project.id, title: "Test", mode: "ask" });
  const submitted = submitRun(w, { requestId: "r-always-missing-kind", goal: "Edit", profile: "developer", conversationId: session.id }).run;
  claimNextRun(w, "home");
  const asked = openRequest(w, submitted.id, "home", { kind: "permission", question: "Allow?", always: true, grant: "something" });
  assert.throws(() => answerRequest(w, submitted.id, { requestId: asked.id, answer: "always" }), RunError);
  assert.equal(getConversation(w, session.id).mode, "ask");
});
