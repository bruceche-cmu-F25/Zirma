import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addProject, answerRequest, claimNextRun, finishRun, markConversationReplyRead, startSession, trustProject, CORE_MIGRATIONS, createRunDrain, getConversation, getRun, heartbeatRun, listArchivedConversations, listConversations, listEvents, listNotices,
  listRunReceipts, listRuns, openWorld, runScope, conversationWords, recordDomainEvent, requestCancel, RunError, submitRun, sweepRuns, updateConversation, updateSettings,
  type EnginePort, type RunProfile, type RunTool, type World,
} from "../src/index.ts";

const TOY = { id: "toy:1", sql: "CREATE TABLE toys (id TEXT PRIMARY KEY NOT NULL) STRICT;" };
const world = (): World => openWorld(":memory:", [...CORE_MIGRATIONS, TOY]);

/** A world whose clock the test moves on: `later(ms)` lets that much time pass (core-state-rules.md §3.3). */
function clocked(): { w: World; later: (ms: number) => void } {
  let skew = 0;
  return { w: openWorld(":memory:", [...CORE_MIGRATIONS, TOY], { clock: () => Date.now() + skew }), later: (ms) => { skew += ms; } };
}
const toys = (w: World) => w.db.prepare("SELECT id FROM toys ORDER BY id").all().map((row) => row.id);
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function addToy(w: World): RunTool {
  return {
    name: "toy_add", label: "Add toy", description: "", parameters: { type: "object" },
    describe: (params) => String(params.name),
    execute: (params) => { w.tx(() => { w.db.prepare("INSERT INTO toys (id) VALUES (?)").run(String(params.name)); recordDomainEvent(w, { kind: "toy.added", payload: {} }); }); return "ok"; },
  };
}
function dropToy(w: World): RunTool {
  return {
    name: "toy_drop", label: "Drop toy", description: "", parameters: { type: "object" },
    permission: (params) => `Throw away ${String(params.name)} for good`,
    execute: (params) => { w.tx(() => { w.db.prepare("DELETE FROM toys WHERE id = ?").run(String(params.name)); recordDomainEvent(w, { kind: "toy.dropped", payload: {} }); }); return "dropped"; },
  };
}
function askUser(): RunTool {
  return {
    name: "ask_user", label: "Ask", description: "", parameters: { type: "object" },
    execute: (params, _signal, context) => context!.ask({ question: String(params.question), options: params.options as string[] }),
  };
}
const profiles = (w: World): Record<string, RunProfile> => ({ tasks: { instructions: "", tools: [addToy(w), dropToy(w), askUser()] } });
const tool = (request: Parameters<EnginePort["submit"]>[0], name: string) => request.tools.find((candidate) => candidate.name === name)!;

test("ordinary replies stay unread until that reply is viewed; archive clears the dot and stale reads cannot clear a later one", () => {
  const w = world();
  const reply = (requestId: string, conversationId?: string) => {
    const run = submitRun(w, { requestId, conversationId, goal: "What time is it?", profile: "assistant" }).run;
    assert.equal(claimNextRun(w, "home")?.id, run.id);
    finishRun(w, run.id, "home", { status: "completed", reply: "Noon." });
    return run;
  };
  const first = reply("one");
  const chat = first.conversationId;
  assert.equal(listConversations(w)[0].unreadReplyId, first.id);
  assert.equal(listNotices(w).some((n) => n.payload.runId === first.id), false);
  const second = reply("two", chat);
  markConversationReplyRead(w, chat, first.id);
  assert.equal(getConversation(w, chat).unreadReplyId, second.id);
  const lastActivity = getConversation(w, chat).updatedAt;
  markConversationReplyRead(w, chat, second.id);
  markConversationReplyRead(w, chat, second.id);
  assert.equal(getConversation(w, chat).unreadReplyId, null);
  assert.equal(getConversation(w, chat).updatedAt, lastActivity);
  assert.equal(listEvents(w).events.filter((e) => e.kind === "conversation.read").length, 1);
  // Reading a reply is not something its run did: it is no receipt under the reply.
  assert.deepEqual(listRunReceipts(w, [first.id, second.id]), {});
  reply("three", chat);
  updateConversation(w, chat, { archived: true });
  assert.equal(updateConversation(w, chat, { archived: false }).unreadReplyId, null);
  w.close();
});

test("a conversation says where its newest turn stands, so a failed one can show red", () => {
  const w = world();
  const run = submitRun(w, { requestId: "one", goal: "What time is it?", profile: "assistant" }).run;
  assert.equal(getConversation(w, run.conversationId).lastState, "queued");
  claimNextRun(w, "home");
  finishRun(w, run.id, "home", { status: "completed", reply: "Noon." });
  assert.equal(getConversation(w, run.conversationId).lastState, "completed");
  const again = submitRun(w, { requestId: "two", conversationId: run.conversationId, goal: "And now?", profile: "assistant" }).run;
  claimNextRun(w, "home");
  finishRun(w, again.id, "home", { status: "failed", error: "The model is down" });
  assert.equal(listConversations(w)[0].lastState, "failed");
  w.close();
});

test("upgrading leaves old chats read and a new unread project reply survives a restart", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "alfred-unread-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "world.sqlite");
  const prior = openWorld(path, CORE_MIGRATIONS.filter((m) => m.id !== "core:21"));
  const old = submitRun(prior, { requestId: "old", goal: "Old question", profile: "assistant" }).run;
  prior.db.prepare("UPDATE core_runs SET state = 'completed', outcome = ? WHERE id = ?")
    .run(JSON.stringify({ status: "completed", reply: "Earlier reply", receipts: [] }), old.id);
  prior.close();

  const upgraded = openWorld(path, CORE_MIGRATIONS);
  assert.equal(getConversation(upgraded, old.conversationId).unreadReplyId, null);
  const project = trustProject(upgraded, addProject(upgraded, { path: dir }).id);
  const session = startSession(upgraded, { title: "Review", projectId: project.id });
  const run = submitRun(upgraded, { requestId: "fresh", conversationId: session.id, goal: "Explain this function", profile: "developer" }).run;
  assert.equal(claimNextRun(upgraded, "home")?.id, run.id);
  finishRun(upgraded, run.id, "home", { status: "completed", reply: "It loads the settings." });
  upgraded.close();

  const reopened = openWorld(path, CORE_MIGRATIONS);
  t.after(() => reopened.close());
  assert.equal(getConversation(reopened, session.id).unreadReplyId, run.id);
  markConversationReplyRead(reopened, session.id, run.id);
  assert.equal(getConversation(reopened, session.id).unreadReplyId, null);
});

test("a first message starts a conversation named after it; later ones continue it", () => {
  const w = world();
  const { run } = submitRun(w, { requestId: "r1", goal: "Plan   the trip to\nLisbon in March with the kids", profile: "tasks" });
  const conversation = getConversation(w, run.conversationId);
  assert.equal(conversation.title, "Plan the trip to Lisbon in March with t…");
  const next = submitRun(w, { requestId: "r2", goal: "and book a hotel", profile: "tasks", conversationId: conversation.id }).run;
  assert.equal(next.conversationId, conversation.id);
  assert.equal(getConversation(w, conversation.id).busy, 2);
  assert.throws(() => submitRun(w, { requestId: "r3", goal: "x", profile: "tasks", conversationId: "nope" }), /No such conversation/);
});

test("conversations can be renamed and archived, and say what needs the user", () => {
  const w = world();
  const { run } = submitRun(w, { requestId: "r1", goal: "first", profile: "tasks" });
  updateConversation(w, run.conversationId, { title: "  Taxes 2026 " });
  updateConversation(w, run.conversationId, { archived: true });
  assert.equal(listConversations(w).length, 0);
  const [archived] = listConversations(w, { includeArchived: true });
  assert.equal(archived.title, "Taxes 2026");
  assert.ok(archived.archivedAt);
  assert.deepEqual(listEvents(w).events.map((event) => event.kind).filter((kind) => kind.startsWith("conversation.")),
    ["conversation.created", "conversation.renamed", "conversation.archived"]);
});

test("the archive includes older conversations and restoring one brings it back to the recent list once", () => {
  const w = world();
  const add = (title: string, now: number) => submitRun(w, { requestId: title, goal: title, profile: "tasks", now }).run.conversationId;
  const older = add("older", 1), newer = add("newer", 2);
  updateConversation(w, older, { archived: true, now: 3 });
  updateConversation(w, newer, { archived: true, now: 4 });
  for (let i = 0; i < 101; i++) add(`active-${i}`, i + 5);
  const archive = () => listArchivedConversations(w, { includeSessions: false }).map((row) => row.id);
  assert.deepEqual(archive(), [newer, older]);
  const restored = updateConversation(w, older, { archived: false, now: 200 });
  assert.equal(restored.archivedAt, null);
  assert.equal(listConversations(w)[0].id, older);
  assert.deepEqual(archive(), [newer]);
  assert.equal(updateConversation(w, older, { archived: false, now: 201 }).updatedAt, restored.updatedAt);
  assert.equal(listEvents(w, { limit: 500 }).events.filter((event) => event.kind === "conversation.restored").length, 1);
});

test("different conversations run side by side; one conversation runs in order", async () => {
  const w = world();
  const started: string[] = [];
  const release = new Map<string, () => void>();
  const engine: EnginePort = { submit: (request) => new Promise((resolve) => { started.push(request.goal); release.set(request.goal, () => resolve({ reply: "ok" })); }) };
  const a1 = submitRun(w, { requestId: "a1", goal: "a1", profile: "tasks" }).run;
  submitRun(w, { requestId: "a2", goal: "a2", profile: "tasks", conversationId: a1.conversationId });
  submitRun(w, { requestId: "b1", goal: "b1", profile: "tasks" });
  const done = createRunDrain(w, engine, { owner: "home", profiles: profiles(w) }).kick();
  await tick();
  assert.deepEqual(started.sort(), ["a1", "b1"], "a2 waits for a1 in its conversation");
  release.get("a1")!();
  await tick();
  assert.ok(started.includes("a2"));
  release.get("a2")!(); release.get("b1")!();
  await done;
});

test("a few runs waiting for the user take no slot; past that they do, so the engines they hold stay bounded", async () => {
  const w = world();
  let held = 0, most = 0;
  const engine: EnginePort = {
    async submit(request) {
      held += 1; most = Math.max(most, held);
      try {
        const answer = await tool(request, "ask_user").execute({ question: "Which one?", options: ["kite", "ball"] }, new AbortController().signal);
        return { reply: `Picked ${answer}` };
      } finally { held -= 1; }
    },
  };
  // Four questions in four conversations, one engine slot, one free wait.
  const runs = ["a", "b", "c", "d"].map((goal) => submitRun(w, { requestId: goal, goal, profile: "tasks" }).run);
  const drain = createRunDrain(w, engine, { owner: "home", profiles: profiles(w), concurrency: 1, freeWaiting: 1 });
  const done = drain.kick();
  const states = () => runs.map((run) => getRun(w, run.id).run.state);
  await tick();
  assert.deepEqual(states(), ["waiting_input", "waiting_input", "queued", "queued"], "the free wait, then the slot; the rest stay queued");
  assert.equal(held, 2);
  for (const run of runs) {
    for (let i = 0; i < 50 && getRun(w, run.id).run.state !== "waiting_input"; i++) await tick();
    answerRequest(w, run.id, { requestId: getRun(w, run.id).run.request!.id, answer: "kite" });
    await tick();
  }
  await done;
  assert.deepEqual(states(), ["completed", "completed", "completed", "completed"]);
  assert.equal(most, 2, "never more engines held than the slot and the free wait");
});

test("each tool call is a step, with what it was about", async () => {
  const w = world();
  const { run } = submitRun(w, { requestId: "r1", goal: "add a kite", profile: "tasks" });
  await createRunDrain(w, { submit: async (request) => { await tool(request, "toy_add").execute({ name: "kite" }, new AbortController().signal); return { reply: "ok" }; } },
    { owner: "home", profiles: profiles(w) }).kick();
  const steps = getRun(w, run.id).events.filter((event) => event.kind === "run.step").map((event) => [event.payload.tool, event.payload.about, event.payload.status]);
  assert.deepEqual(steps, [["toy_add", "kite", "started"], ["toy_add", "kite", "done"]]);
  assert.equal(getRun(w, run.id).run.outcome?.receipts.length, 1, "steps are not receipts");
});

test("a run can stop to ask, and continues with the user's answer", async () => {
  const w = world();
  const { run } = submitRun(w, { requestId: "r1", goal: "add a toy", profile: "tasks" });
  const engine: EnginePort = {
    async submit(request) {
      const answer = await tool(request, "ask_user").execute({ question: "Which one?", options: ["kite", "ball"] }, new AbortController().signal);
      await tool(request, "toy_add").execute({ name: answer }, new AbortController().signal);
      return { reply: `Added ${answer}` };
    },
  };
  const done = createRunDrain(w, engine, { owner: "home", profiles: profiles(w) }).kick();
  await tick();
  const waiting = getRun(w, run.id).run;
  assert.equal(waiting.state, "waiting_input");
  assert.deepEqual(waiting.request?.options, ["kite", "ball"]);
  const notice = listNotices(w).find((candidate) => candidate.kind === "run_request")!;
  assert.equal(notice.payload.question, "Which one?");
  assert.throws(() => answerRequest(w, run.id, { requestId: "stale", answer: "kite" }), RunError);
  answerRequest(w, run.id, { requestId: waiting.request!.id, answer: "ball" });
  await done;
  assert.equal(getRun(w, run.id).run.state, "completed");
  assert.deepEqual(toys(w), ["ball"]);
  assert.equal(listNotices(w).some((candidate) => candidate.kind === "run_request"), false, "the question is closed once answered");
  const answered = listEvents(w).events.find((event) => event.kind === "run.answered")!;
  assert.equal(answered.actor, "user");
});

test("an irreversible tool runs only after the user allows that one call", async () => {
  const w = world();
  w.db.prepare("INSERT INTO toys (id) VALUES ('kite'), ('ball')").run();
  const engine: EnginePort = {
    async submit(request) {
      const first = await tool(request, "toy_drop").execute({ name: "kite" }, new AbortController().signal);
      const second = await tool(request, "toy_drop").execute({ name: "ball" }, new AbortController().signal);
      return { reply: `${first} / ${second}` };
    },
  };
  const { run } = submitRun(w, { requestId: "r1", goal: "throw both away", profile: "tasks" });
  const done = createRunDrain(w, engine, { owner: "home", profiles: profiles(w) }).kick();
  await tick();
  let current = getRun(w, run.id).run;
  assert.equal(current.state, "waiting_permission");
  assert.equal(current.request?.question, "Throw away kite for good");
  assert.deepEqual(current.request?.options, ["allow", "deny"]);
  assert.throws(() => answerRequest(w, run.id, { requestId: current.request!.id, answer: "sure" }), /allow or deny/);
  answerRequest(w, run.id, { requestId: current.request!.id, answer: "allow" });
  await tick();
  current = getRun(w, run.id).run;
  assert.equal(current.request?.question, "Throw away ball for good", "the next call asks again");
  answerRequest(w, run.id, { requestId: current.request!.id, answer: "deny" });
  await done;
  assert.deepEqual(toys(w), ["ball"]);
  assert.match(getRun(w, run.id).run.outcome!.reply!, /dropped \/ The user did not allow this/);
});

test("a run waiting on the user outlasts its lease (the machine slept) and goes on when they answer", async () => {
  const { w, later } = clocked();
  w.db.prepare("INSERT INTO toys (id) VALUES ('kite')").run();
  const { run } = submitRun(w, { requestId: "r1", goal: "throw the kite away", profile: "tasks" });
  const engine: EnginePort = { submit: async (request) => ({ reply: await tool(request, "toy_drop").execute({ name: "kite" }, new AbortController().signal) }) };
  // No heartbeat in this test: the answer comes before the executor's first one after waking.
  const done = createRunDrain(w, engine, { owner: "home", profiles: profiles(w), heartbeatMs: 1e9 }).kick();
  await tick();
  assert.equal(getRun(w, run.id).run.state, "waiting_permission");
  // The lid was closed for an hour: nothing ran, and the lease is long past.
  later(3_600_000);
  sweepRuns(w);
  const waiting = getRun(w, run.id).run;
  assert.equal(waiting.state, "waiting_permission", "still asking");
  assert.equal(listNotices(w).some((notice) => notice.kind === "run_interrupted"), false);
  assert.deepEqual(heartbeatRun(w, run.id, "home"), { cancelRequested: false }, "its executor still holds it");
  later(3_600_000);

  answerRequest(w, run.id, { requestId: waiting.request!.id, answer: "allow" });
  await done;
  assert.equal(getRun(w, run.id).run.state, "completed");
  assert.deepEqual(toys(w), [], "what the answer allowed was done");
});

test("stopping a waiting run after sleep needs neither an answer nor a heartbeat", async () => {
  const { w, later } = clocked();
  const { run } = submitRun(w, { requestId: "r1", goal: "ask me", profile: "tasks" });
  const done = createRunDrain(w, { submit: async (request) => ({ reply: await tool(request, "ask_user").execute({ question: "?" }, new AbortController().signal) }) },
    { owner: "home", profiles: profiles(w), heartbeatMs: 1e9 }).kick();
  await tick();
  assert.equal(getRun(w, run.id).run.state, "waiting_input");
  later(3_600_000);
  requestCancel(w, run.id);
  await done;
  const final = getRun(w, run.id).run;
  assert.equal(final.state, "cancelled");
  assert.equal(final.request, null);
});

test("a run remembers the page it was asked from and hands it to the engine; a malformed one is refused", async () => {
  const w = world();
  const context = { view: "todo.list", title: "Todos", summary: "3 open, 1 overdue", selection: { id: "t1", title: "Hand in report" } };
  const { run } = submitRun(w, { requestId: "r1", goal: "what first?", profile: "tasks", context });
  assert.deepEqual(run.context, context);
  assert.equal(submitRun(w, { requestId: "r1", goal: "what first?", profile: "tasks", context }).run.id, run.id, "a replay is the same run");
  assert.throws(() => submitRun(w, { requestId: "r1", goal: "what first?", profile: "tasks", context: { view: "core.inbox" } }), RunError,
    "the same request id from another page is a different request");
  assert.equal(submitRun(w, { requestId: "r2", goal: "hi", profile: "tasks" }).run.context, null);

  // Said out loud: kept, and only as `true`.
  assert.deepEqual(submitRun(w, { requestId: "r3", goal: "明天三点交材料", profile: "tasks", context: { view: "core.voice", spoken: true } }).run.context, { view: "core.voice", spoken: true });
  // What is open on the page (a note, named by its path, which may be long) comes along too.
  const open = { view: "note.list", title: "Notes", open: { id: `手冲/${"参数".repeat(60)}`, title: "参数" } };
  assert.deepEqual(submitRun(w, { requestId: "r4", goal: "总结这一页", profile: "tasks", context: open }).run.context, open);
  // Words selected in a note come along with the page they are in.
  const picked = { view: "note.list", selection: { id: `手冲/${"参数".repeat(60)}`, title: "《参数》里的 2 行", text: "水温 92 度。\n粉水比 1:15。" } };
  assert.deepEqual(submitRun(w, { requestId: "r5", goal: "改短", profile: "tasks", context: picked }).run.context, picked);
  // One click on them says what it asks (explain, translate) and, for a translation, where to.
  const translate = { view: "note.list", selection: { id: "手冲", text: "Swirl gently.", action: "translate", to: "zh" } };
  assert.deepEqual(submitRun(w, { requestId: "r6", goal: "翻成中文", profile: "tasks", context: translate }).run.context, translate);
  // A page that shows another module's things says whose they are (Goals: a thing's pages are notes), and which web pages
  // are in sight, by their panes.
  const desk = { view: "goal.home", title: "Goals", open: { id: "目标/面试/计划", title: "计划" }, things: "note", panes: { asked: "goal.g1.a1", beside: "goal.g1.b2" } };
  assert.deepEqual(submitRun(w, { requestId: "r7", goal: "这一页还差什么", profile: "tasks", context: desk }).run.context, desk);
  for (const bad of [{ view: "note.list", selection: { id: "a", text: "x".repeat(4001) } }, { view: "note.list", selection: { id: "a", text: 3 } }, { view: "note.list", selection: null }, { view: "Todo List" }, { view: "todo.list", summary: "x".repeat(301) }, { view: "todo.list", selection: {} }, { view: "note.list", open: { id: "" } }, { view: "note.list", open: "手冲" },
    { view: "goal.home", things: "Note" }, { view: "goal.home", things: "" }, { view: "goal.home", things: 3 }, { view: "goal.home", things: "note:x" },
    { view: "goal.home", panes: "a" }, { view: "goal.home", panes: { asked: "" } }, { view: "goal.home", panes: { beside: "x".repeat(301) } },
    { view: "note.list", open: { id: "x".repeat(1001) } }, { view: "core.voice", spoken: "yes" }, "todo.list", [1],
    { view: "note.list", selection: { id: "a", action: "summarize" } }, { view: "note.list", selection: { id: "a", action: "translate" } },
    { view: "note.list", selection: { id: "a", action: "translate", to: "ja" } }, { view: "note.list", selection: { id: "a", action: "explain", to: "en" } }]) {
    assert.throws(() => submitRun(w, { requestId: `bad-${JSON.stringify(bad).length}`, goal: "x", profile: "tasks", context: bad }), /Invalid view context/);
  }

  const seen: unknown[] = [];
  await createRunDrain(w, { submit: async (request) => { seen.push(request.context); return { reply: "ok" }; } }, { owner: "home", profiles: profiles(w) }).kick();
  assert.equal(seen.length, 7);
  assert.deepEqual(seen.filter(Boolean), [context, { view: "core.voice", spoken: true }, open, picked, translate, desk], "only runs asked from a page, or by voice, carry one");
});

test("a conversation about some pages keeps them for every turn until a message brings others, named after the first; a malformed scope is refused", async () => {
  const w = world();
  const scope = { title: "规整：机器学习", pages: ["机器学习/第 1 讲", "机器学习/第 2 讲"] };
  const first = submitRun(w, { requestId: "s1", goal: "先讲个大概", profile: "tasks", context: { view: "note.list", scope } }).run;
  assert.deepEqual(first.context?.scope, scope);
  assert.equal(getConversation(w, first.conversationId).title, "规整：机器学习", "named after the scope, not the first words");
  assert.deepEqual(runScope(w, first.id), scope);
  // A later message from anywhere (the Chats page, the phone) is about the same pages; one that brings other pages (picked
  // in the input, notes-agent.md §3.5) is about those, and so is the next; the conversation keeps its name.
  const later = submitRun(w, { requestId: "s2", goal: "再说一遍", profile: "tasks", conversationId: first.conversationId }).run;
  assert.deepEqual(later.context, { view: "note.list", scope });
  const wider = { title: "规整：机器学习", pages: ["机器学习/第 1 讲", "机器学习/第 2 讲", "机器学习/第 3 讲"] };
  const elsewhere = submitRun(w, { requestId: "s3", goal: "还有呢", profile: "tasks", conversationId: first.conversationId, context: { view: "core.chat", scope: wider } }).run;
  assert.deepEqual(elsewhere.context, { view: "core.chat", scope: wider });
  assert.deepEqual(runScope(w, submitRun(w, { requestId: "s3b", goal: "再来", profile: "tasks", conversationId: first.conversationId }).run.id), wider);
  assert.equal(getConversation(w, first.conversationId).title, "规整：机器学习");
  // An ordinary conversation has none.
  assert.equal(runScope(w, submitRun(w, { requestId: "s4", goal: "hi", profile: "tasks" }).run.id), null);
  for (const bad of [{ title: "", pages: ["a"] }, { title: "x", pages: [] }, { title: "x", pages: ["a", "a"] }, { title: "x", pages: Array.from({ length: 201 }, (_, i) => `p${i}`) },
    { title: "x", pages: [""] }, { title: "x".repeat(201), pages: ["a"] }, { title: "x", pages: "a" }, "x"]) {
    assert.throws(() => submitRun(w, { requestId: `bad-scope-${JSON.stringify(bad).length}`, goal: "x", profile: "tasks", context: { view: "note.list", scope: bad } }), /Invalid view context/);
  }
  // Its words, oldest first, as a run that saves it reads them; the latest kept when it is long.
  await createRunDrain(w, { submit: async (request) => ({ reply: `答：${request.goal}` }) }, { owner: "home", profiles: profiles(w) }).kick();
  const words = conversationWords(w, first.conversationId)!;
  assert.deepEqual(words.turns.map((turn) => turn.said), ["先讲个大概", "再说一遍", "还有呢", "再来"]);
  assert.equal(words.turns[0].reply, "答：先讲个大概");
  const short = conversationWords(w, first.conversationId, 10)!;
  assert.deepEqual([short.turns.map((turn) => turn.said), short.cut], [["再来"], 3]);
  assert.equal(conversationWords(w, "nope"), null);
});

test("links brought to a message go with that message only, web addresses each once; malformed ones are refused", () => {
  const w = world();
  const links = [{ url: "https://example.com/a", title: "A page" }, { url: "http://example.org/b?x=1" }];
  const first = submitRun(w, { requestId: "l1", goal: "这两篇说了什么", profile: "tasks", context: { view: "core.chat", links } }).run;
  assert.deepEqual(first.context, { view: "core.chat", links });
  // The next message brings none of its own: they are not carried on, as a scope is.
  const later = submitRun(w, { requestId: "l2", goal: "再说说第二篇", profile: "tasks", conversationId: first.conversationId, context: { view: "core.chat" } }).run;
  assert.deepEqual(later.context, { view: "core.chat" });
  for (const bad of [[], "x", [{ url: "ftp://example.com/a" }], [{ url: "javascript:alert(1)" }], [{ url: "https://example.com/a b" }], [{ title: "no address" }],
    [{ url: "https://example.com/a" }, { url: "https://example.com/a" }], [{ url: "https://example.com/a", title: "x".repeat(201) }],
    [{ url: `https://example.com/${"a".repeat(2000)}` }], Array.from({ length: 21 }, (_, i) => ({ url: `https://example.com/${i}` }))]) {
    assert.throws(() => submitRun(w, { requestId: `bad-links-${JSON.stringify(bad).length}`, goal: "x", profile: "tasks", context: { view: "core.chat", links: bad } }), /Invalid view context/);
  }
});

test("a first message can carry the model, thinking level and speed its new conversation is made with", async () => {
  const w = world();
  updateSettings(w, { model: "anthropic/claude-sonnet-5-5", thinking: "low" });
  const tuned = submitRun(w, { requestId: "t1", goal: "hi", profile: "tasks", model: "openai/gpt-5.4", thinking: "high", speed: "fast" });
  const made = getConversation(w, tuned.run.conversationId);
  assert.deepEqual([made.model, made.thinking, made.speed], ["openai/gpt-5.4", "high", "fast"]);
  // The same request again is the same run; with another choice it is a different request.
  assert.equal(submitRun(w, { requestId: "t1", goal: "hi", profile: "tasks", model: "openai/gpt-5.4", thinking: "high", speed: "fast" }).replayed, true);
  assert.throws(() => submitRun(w, { requestId: "t1", goal: "hi", profile: "tasks", model: "openai/gpt-5.5" }), RunError);
  // Only a new conversation takes them: an open one is changed with updateConversation.
  assert.throws(() => submitRun(w, { requestId: "t2", goal: "more", profile: "tasks", conversationId: made.id, model: "openai/gpt-5.4" }), /first message only/);
  assert.throws(() => submitRun(w, { requestId: "t3", goal: "hi", profile: "tasks", thinking: "huge" as never }), /Unknown thinking level/);
  assert.throws(() => submitRun(w, { requestId: "t4", goal: "hi", profile: "tasks", speed: "slow" as never }), /Unknown speed/);
  assert.throws(() => submitRun(w, { requestId: "t5", goal: "hi", profile: "tasks", model: "no slash" }), /provider\/model/);
  assert.equal(listConversations(w).length, 1, "a refused first message makes no conversation");
  const seen: unknown[] = [];
  await createRunDrain(w, { submit: async (request) => { seen.push([request.model, request.thinking]); return { reply: "ok" }; } }, { owner: "home", profiles: profiles(w) }).kick();
  assert.deepEqual(seen, [["openai/gpt-5.4", "high"]], "the picked model and level win over the defaults");
});

test("a conversation without its own model uses the user's default model and thinking level", async () => {
  const w = world();
  updateSettings(w, { model: "anthropic/claude-sonnet-5-5", thinking: "low" });
  const first = submitRun(w, { requestId: "m1", goal: "hi", profile: "tasks" }).run;
  const second = submitRun(w, { requestId: "m2", goal: "hi", profile: "tasks" }).run;
  updateConversation(w, second.conversationId, { model: "openai/gpt-5.4", thinking: "high" });
  const seen: Record<string, [unknown, unknown]> = {};
  await createRunDrain(w, { submit: async (request) => { seen[request.thread] = [request.model, request.thinking]; return { reply: "ok" }; } }, { owner: "home", profiles: profiles(w) }).kick();
  assert.deepEqual(seen[first.conversationId], ["anthropic/claude-sonnet-5-5", "low"]);
  assert.deepEqual(seen[second.conversationId], ["openai/gpt-5.4", "high"], "the conversation's own choice wins");
});

test("words put down on a page as typed are a turn of their own, kept out of the user's chats from the start", () => {
  const w = world();
  const landed = { view: "todo.list", title: "Todos", selection: { id: "todo:abc", title: "取快递", action: "landed" } };
  const { run } = submitRun(w, { requestId: "landed-1", goal: "取快递", profile: "tasks", context: landed });
  assert.deepEqual(run.context, landed);
  assert.ok(getConversation(w, run.conversationId).archivedAt, "its conversation is archived as it is made");
  // Anything else asked from the same page is a chat like any other.
  const asked = submitRun(w, { requestId: "asked-1", goal: "今天先做哪件？", profile: "tasks", context: { view: "todo.list", selection: { id: "todo:abc" } } }).run;
  assert.equal(getConversation(w, asked.conversationId).archivedAt, null);
  assert.deepEqual(listConversations(w).map((conversation) => conversation.id), [asked.conversationId]);
  // The run itself is listed with the rest: the page follows it to say the todo is being read.
  assert.ok(listRuns(w).some((listed) => listed.id === run.id));
});
