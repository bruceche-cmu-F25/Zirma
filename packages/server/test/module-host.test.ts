/** What modules do on their own, as the home node runs it (docs/design/module-host.md §2–§3): a module's `start`,
 * its jobs' `due`, and the bridges between modules. The home node knows none of them by name. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, finishRun, openWorld, submitRun, claimNextRun, getConversation, getRun, getTicket, listConversations, recordDomainEvent, withCoreContext, type EnginePort } from "@zirma/core";
import { assistantTools, moduleMigrations, defineBridge, defineModule, type JobClock, type ZirmaModule } from "@zirma/module-kit";
import { createNotesModule, indexLibrary, taskChanges } from "@zirma/module-notes";
import { addFromNote, calendarTodoBridge, completeTodo, listTodos, noteTodoBridge, todoModule, updateTodo, type CalendarView } from "@zirma/module-todo";
import { openHome } from "../src/index.ts";
import { hostModules, startJob, tickModuleJobs } from "../src/module-host.ts";

const replies: EnginePort = { submit: async () => ({ reply: "done" }) };
const open = (modules: ZirmaModule[], engine: EnginePort = replies) => {
  const lines: string[] = [];
  const home = openHome({ dataDir: mkdtempSync(join(tmpdir(), "zirma-module-host-")), engine, modules, log: (line) => lines.push(line) });
  return { home, lines };
};
const afterCommit = () => new Promise((resolve) => setImmediate(resolve));

test("a module's own work starts with the home node, hears what is recorded, and stops with it", () => {
  const heard: string[] = [];
  let stopped = 0;
  const demo = defineModule({
    id: "demo", title: "Demo", migrations: [], ops: [], tools: [],
    start(host) {
      const off = host.onEvents((kinds) => heard.push(...kinds));
      return () => { off(); stopped++; };
    },
  });
  const { home } = open([demo]);
  try {
    const stop = hostModules(home);
    home.world.tx(() => recordDomainEvent(home.world, { kind: "demo.happened", subject: "demo:1", actor: "user", payload: {} }));
    assert.deepEqual(heard, ["demo.happened"]);
    stop();
    assert.equal(stopped, 1);
    home.world.tx(() => recordDomainEvent(home.world, { kind: "demo.again", subject: "demo:1", actor: "user", payload: {} }));
    assert.deepEqual(heard, ["demo.happened"], "nothing more once stopped");
  } finally {
    home.close();
  }
});

test("a bridge is put up only when every module it joins is here; one that cannot start does not stop the rest", () => {
  const up: string[] = [];
  const demo = defineModule({ id: "demo", title: "Demo", migrations: [], ops: [], tools: [] });
  const { home, lines } = open([demo]);
  try {
    const stop = hostModules(home, [
      defineBridge({ between: ["demo", "absent"], start: () => { up.push("absent"); return () => {}; } }),
      defineBridge({ between: ["demo"], start: () => { throw new Error("no"); } }),
      defineBridge({ between: ["demo"], start: () => { up.push("demo"); return () => {}; } }),
    ]);
    assert.deepEqual(up, ["demo"]);
    assert.ok(lines.some((line) => /bridge demo\+absent: left out, no absent module/.test(line)));
    assert.ok(lines.some((line) => /bridge demo: could not start: no/.test(line)));
    stop();
  } finally {
    home.close();
  }
});

test("a job that is due runs under its own profile, out of the user's chats; one that fails is told, and the others are still asked", async () => {
  const clocks: JobClock[] = [];
  const noted: string[] = [];
  let due = true;
  const demo = defineModule({
    id: "demo", title: "Demo", migrations: [], ops: [], tools: [],
    jobs: {
      // Asked first: it cannot be started.
      broken: { instructions: "x", tools: [], due: () => ({ requestId: "demo-broken:1", goal: "Tidy", title: "Broken", started: () => { throw new Error("cannot note it"); }, failed: () => noted.push("broken failed") }) },
      tidy: {
        instructions: "You tidy.", tools: [],
        due: (_world, clock) => {
          clocks.push(clock);
          if (!due) return null;
          due = false;
          return { requestId: `demo-tidy:${clock.now}`, goal: "Tidy up", title: "Tidying", started: (runId) => noted.push(runId) };
        },
      },
      // No `due`: never started by the clock.
      asked: { instructions: "x", tools: [] },
    },
  });
  const { home, lines } = open([demo]);
  try {
    const started = tickModuleJobs(home, 1_000).filter((one) => one.job === "demo-tidy");
    assert.equal(started.length, 1);
    const runId = started[0].runId;
    assert.deepEqual(noted, ["broken failed", runId]);
    assert.ok(lines.some((line) => /demo-broken: cannot note it/.test(line)));
    assert.equal(clocks[0].runState(runId), "unfinished");
    assert.equal(clocks[0].runState("no-such-run"), "gone");
    for (let i = 0; i < 50 && getRun(home.world, runId).run.state !== "completed"; i++) { await new Promise((resolve) => setTimeout(resolve, 20)); await home.idle(); }
    const { run } = getRun(home.world, runId);
    assert.equal(run.profile, "demo-tidy");
    assert.equal(clocks[0].runState(runId), "completed");
    const conversation = getConversation(home.world, run.conversationId);
    assert.equal(conversation.title, "Tidying");
    assert.ok(conversation.archivedAt, "kept in the archive");
    assert.ok(!listConversations(home.world).some((one) => one.id === run.conversationId), "not among the user's chats");
    assert.deepEqual(tickModuleJobs(home, 2_000).filter((one) => one.job === "demo-tidy"), [], "asked again, and nothing is due");
  } finally {
    home.close();
  }
});

test("failed registration leaves no claimable job, even across ticks, and recovery wakes the worker once", () => {
  const failures: boolean[] = [];
  let registered = false;
  const demo = defineModule({
    id: "demo", title: "Demo", migrations: [], ops: [], tools: [],
    jobs: { tidy: {
      instructions: "Tidy.", tools: [],
      due: (world, clock) => ({
        requestId: `demo-tidy:${clock.now}`, goal: "Tidy", title: "Tidying",
        started: () => { if (!registered) throw new Error("cannot register"); },
        failed: () => failures.push(world.inTx()),
      }),
    } },
  });
  const { home } = open([demo]);
  const { world } = home;
  const wakes: boolean[] = [];
  const tick = (now: number) => tickModuleJobs({ ...home, kick: () => wakes.push(world.inTx()) }, now);
  try {
    assert.deepEqual(tick(1_000), []);
    assert.deepEqual(tick(31_000), []);
    assert.deepEqual(failures, [false, false]);
    assert.deepEqual(wakes, []);
    assert.equal(claimNextRun(world, "worker"), null);
    registered = true;
    const [started] = tick(61_000);
    assert.deepEqual(wakes, [false]);
    assert.equal(claimNextRun(world, "worker")?.id, started.runId);
    assert.equal(claimNextRun(world, "worker"), null);
  } finally {
    home.close();
  }
});

test("a wake-up error cannot undo registration of a committed job", () => {
  const demo = defineModule({ id: "demo", title: "Demo", migrations: [], ops: [], tools: [], jobs: { tidy: { instructions: "Tidy.", tools: [] } } });
  const { home } = open([demo]);
  const noted: string[] = [];
  try {
    assert.throws(() => startJob({ ...home, kick: () => { throw new Error("wake failed"); } }, "demo", "tidy", {
      requestId: "demo-tidy:1", goal: "Tidy", title: "Tidying",
      started: (id) => noted.push(id), failed: () => noted.push("failed"),
    }), /wake failed/);
    assert.deepEqual(noted, [claimNextRun(home.world, "worker")?.id]);
  } finally {
    home.close();
  }
});

test("a job's run is started with its ticket: handed to the module with the run, kept when the start is asked again", async () => {
  const demo = defineModule({ id: "demo", title: "Demo", migrations: [], ops: [], tools: [], jobs: { tidy: { instructions: "Tidy.", tools: [] } } });
  const { home } = open([demo]);
  const noted: Array<[string, string]> = [];
  try {
    const due = { requestId: "demo-tidy:1", goal: "Tidy", title: "Tidying", subject: "Kafka", started: (run: string, ticket: string) => noted.push([run, ticket]) };
    const run = startJob(home, "demo", "tidy", due);
    const [[noted1, ticket]] = noted;
    assert.equal(noted1, run);
    assert.deepEqual(getTicket(home.world, ticket), { ...getTicket(home.world, ticket)!, module: "demo", job: "tidy", subject: "Kafka", run, state: "open", ended: null });
    assert.equal(startJob(home, "demo", "tidy", due), run);
    assert.equal(noted[1][1], ticket, "the same start: the same ticket");
    // The home node runs it (the engine here only replies): it ends without the module saying it did its thing.
    for (let wait = 0; getTicket(home.world, ticket)?.state === "open" && wait < 200; wait++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(getTicket(home.world, ticket)?.ended, "no_result");
  } finally {
    home.close();
  }
});

test("a note's to-do and its todo are ticked together, whichever the user ticks", async () => {
  const root = mkdtempSync(join(tmpdir(), "zirma-bridge-notes-"));
  const notes = createNotesModule({ defaultRoot: root });
  const { home } = open([todoModule, notes]);
  const stop = hostModules(home, [noteTodoBridge(notes.tasks)]);
  try {
    const world = home.world;
    const { library, id } = notes.library(world);
    const unticked = "- [ ] 发许可证对比\n", ticked = "- [x] 发许可证对比\n";
    writeFileSync(join(root, "周会.md"), unticked);
    indexLibrary(world, library);
    const [{ ref }] = taskChanges(id, "周会", unticked, ticked);
    const todo = withCoreContext({ actor: "user" }, () => addFromNote(world, { title: "发许可证对比", source: { kind: "note", ref, label: "周会" } }).todo);
    const done = () => listTodos(world, { includeDone: true }).find((one) => one.id === todo.id)!.done;
    // The bridge has seen the todo as it was put on the list (a later request than the one that finishes it).
    await afterCommit();

    // Finished on the list: the box in the note follows, after the commit that told of it.
    withCoreContext({ actor: "user" }, () => completeTodo(world, { id: todo.id }));
    await afterCommit();
    assert.equal(readFileSync(join(root, "周会.md"), "utf8"), ticked);
    // Unticked in the editor: the todo is open again.
    notes.saved(world, "周会", ticked, unticked);
    assert.equal(done(), false);
    notes.saved(world, "周会", unticked, ticked);
    assert.equal(done(), true);
    // Without the bridge the notes tell nobody.
    stop();
    notes.saved(world, "周会", ticked, unticked);
    assert.equal(done(), true);
  } finally {
    stop();
    home.close();
  }
});

test("calendar events become todos through the bridge, from whatever calendar it is handed", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const view: CalendarView = {
    today: date,
    events: [{ id: "e1", account: "me@example.com", calendar: "Mine", title: "交报告", allDay: true, startDate: date, endDate: date }],
    sources: [{ account: "me@example.com", syncedAt: new Date().toISOString() }],
  };
  const { home } = open([todoModule]);
  // The bridge names the calendar module, which this node does not have: it is left out.
  const without = hostModules(home, [calendarTodoBridge(() => view)]);
  t.mock.timers.tick(5_000);
  assert.equal(listTodos(home.world).length, 0);
  without();
  const calendar = defineModule({ id: "calendar", title: "Calendar", migrations: [], ops: [], tools: [] });
  home.close();
  const second = open([todoModule, calendar]);
  const stop = hostModules(second.home, [calendarTodoBridge(() => view)]);
  try {
    assert.equal(listTodos(second.home.world).length, 0, "not before its first look");
    t.mock.timers.tick(3_000);
    const todos = listTodos(second.home.world);
    assert.deepEqual(todos.map((todo) => [todo.title, todo.source?.kind]), [["交报告", "calendar"]]);
  } finally {
    stop();
    second.home.close();
  }
});

test("corrected calendar proposals keep each todo's identity across turns, reordering and user edits", async (t) => {
  const { calendarModule } = await import("@zirma/module-calendar");
  const modules = [todoModule, calendarModule];
  const w = openWorld(":memory:", [...CORE_MIGRATIONS, ...moduleMigrations(modules)]);
  t.after(() => w.close());
  w.db.prepare("INSERT INTO calendar_sources (account,can_write,calendars) VALUES (?,1,?)")
    .run("user@example.invalid", JSON.stringify([{ name: "Personal", id: "cal", writable: true }]));
  const tool = assistantTools(w, modules).find((one) => one.name === "propose")!;
  const add = (title: string, hour: string) => ({ tool: "calendar_add", params: { title, start: "2027-02-10T" + hour + ":00" } });
  let conversationId: string | undefined;
  const propose = async (requestId: string, calls: ReturnType<typeof add>[]) => {
    const { run } = submitRun(w, { requestId, profile: "assistant", goal: "Plan", conversationId });
    claimNextRun(w, "test");
    const reply = await withCoreContext({ actor: "alfred", run: { id: run.id, owner: "test" } }, () =>
      tool.execute({ title: "Plan", summary: "", replaces: !!conversationId, calls }, new AbortController().signal));
    assert.ok(typeof reply === "string");
    assert.match(reply, /^Proposed/);
    finishRun(w, run.id, "test", { status: "completed", reply });
    conversationId = run.conversationId;
  };
  await propose("plan-first", [add("Review", "09"), add("Review 2", "11")]);
  assert.equal(listTodos(w).length, 2);
  const [a, b] = listTodos(w);
  await propose("plan-second", [add("Review", "09"), add("Review 2", "14")]);
  const times = () => listTodos(w).map(({ id, at }) => [id, at]);
  assert.deepEqual(times(), [[a.id, "09:00"], [b.id, "14:00"]]);
  updateTodo(w, { id: a.id }, { waitingOn: "More details" });
  await propose("plan-third", [add("Review 2", "15"), add("Review", "10")]);
  assert.deepEqual(times(), [[a.id, "09:00"], [b.id, "15:00"]]);
});
