import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  claimNextRun, CORE_MIGRATIONS, createAutomation, deleteAutomation, getRun, listAreas, localDate, openWorld, runAutomationNow, submitRun,
  type EnginePort, type Run, type World,
} from "@zirma/core";
import { addTodo, todoModule } from "@zirma/module-todo";
import type { RunSources } from "@zirma/protocol";
import { AUTOMATION_PROFILE, ASSISTANT_PROFILE, createHttpServer, openHome, type Home } from "../src/index.ts";
import { runSources, sourcesToday } from "../src/run-sources.ts";

const date = "2026-11-20", timezone = "America/Los_Angeles";
const schedule = { at: "07:30", days: [1, 2, 3, 4, 5, 6, 7] };
/** An engine whose run reads the todo list, as a brief does, through the real todo tool. */
const listing: EnginePort = {
  async submit(request, signal) {
    await request.tools.find((tool) => tool.name === "todo_list")?.execute({}, signal);
    return { reply: "Today's report" };
  },
};
async function settled(home: Home, id: string): Promise<Run> {
  home.kick();
  for (let tries = 0; tries < 500; tries++) {
    const { run } = getRun(home.world, id);
    if (["completed", "failed", "cancelled", "interrupted"].includes(run.state)) return run;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never settled");
}

test("an automation's run shows what its tools read, from the home node's own record, over HTTP; never from its engine's files", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zirma-run-sources-"));
  const home = openHome({ dataDir: dir, engine: listing, modules: [todoModule] });
  const server = createHttpServer(home, { port: 0, uiDir: "/nonexistent" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.close(); home.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const evidence = async (run: Run) => ((await (await fetch(`${base}/api/runs/${run.id}/sources`)).json()) as { evidence: RunSources | null }).evidence;

  const today = localDate();
  const { todo } = addTodo(home.world, { title: "Hand in report", due: today, area: "learn" });
  const learn = listAreas(home.world).find((area) => area.id === "learn")!;
  const expected: RunSources = {
    date: today, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    todos: [{ id: todo.id, title: "Hand in report", due: today, overdue: false, area: learn }],
  };
  for (const rule of [createAutomation(home.world, { template: "brief", schedule }), createAutomation(home.world, { name: "Sweep", goal: "Go over my todos", schedule })]) {
    const run = await settled(home, runAutomationNow(home.world, rule.id, `now-${rule.id}`, { profile: AUTOMATION_PROFILE }).id);
    assert.equal(run.state, "completed");
    // What an engine keeps of its own is not read: a session file in its old place changes nothing.
    const folder = join(dir, "engine", "sessions", run.conversationId);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "session.jsonl"), `${JSON.stringify({ type: "message", id: "x", timestamp: new Date().toISOString(), message: { role: "user", content: [{ type: "text", text: "Today is 2020-01-01 (Wednesday), timezone UTC." }] } })}\n`);
    assert.deepEqual(await evidence(run), expected, "any automation's run has its sources, not only the sample's");
    deleteAutomation(home.world, rule.id);
    assert.deepEqual(await evidence(run), expected, "also after its rule is deleted");
  }

  const asked = await settled(home, submitRun(home.world, { requestId: "asked", goal: "What is due?", profile: ASSISTANT_PROFILE }).run.id);
  assert.equal(asked.state, "completed");
  assert.equal(await evidence(asked), null, "a conversation's run has no record of sources");
});

test("a run that has not completed, or began before what runs read was kept, shows no sources", () => {
  const world: World = openWorld(":memory:", CORE_MIGRATIONS);
  try {
    const rule = createAutomation(world, { template: "brief", schedule });
    const run = runAutomationNow(world, rule.id, "now", { profile: AUTOMATION_PROFILE });
    const running = claimNextRun(world, "home")!;
    assert.equal(runSources(world, running), null);
    const done: Run = { ...running, state: "completed", outcome: { status: "completed", reply: "Today's report", receipts: [] } };
    assert.deepEqual(runSources(world, done), { date: localDate(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    world.db.prepare("UPDATE core_events SET payload = json_remove(payload, '$.date') WHERE run_id = ? AND kind = 'run.started'").run(run.id);
    assert.equal(runSources(world, done), null, "older runs show none (engine-seam.md §10 #1)");
  } finally {
    world.close();
  }
});

test("each module lays what it knows of its own things today over the record; one that knows nothing leaves it as it was", () => {
  const world = openWorld(":memory:", CORE_MIGRATIONS);
  try {
    const record = {
      date, timezone,
      calendar: [{ id: "kept", title: "Lecture", start: "09:00", end: "10:00", allDay: false }],
      mail: [{ id: "opened", from: "Example <a@example.test>", subject: "Sign-in" }],
    };
    const heard: string[] = [];
    const colours = { sourcesToday: (_world: unknown, read: Readonly<Record<string, unknown>>) => ({ calendar: (read.calendar as typeof record.calendar).map((event) => ({ ...event, k: "violet" })) }) };
    const cites = { sourcesToday: (_world: unknown, read: Readonly<Record<string, unknown>>, reply: string) => { heard.push(reply, String((read.calendar as Array<{ k?: string }>)[0].k)); return { cited: [{ id: "opened", from: "Example", subject: "Sign-in", key: "a@example.test|opened" }] }; } };
    const silent = { sourcesToday: () => ({}) }, none = {};
    assert.deepEqual(sourcesToday(world, [colours, none, cites, silent], record, "the reply"), {
      ...record,
      calendar: [{ ...record.calendar[0], k: "violet" }],
      cited: [{ id: "opened", from: "Example", subject: "Sign-in", key: "a@example.test|opened" }],
    });
    assert.deepEqual(heard, ["the reply", "violet"], "a module is handed the reply, and the record as the ones before it left it");
    assert.deepEqual(sourcesToday(world, [none, silent], record, ""), record);
  } finally {
    world.close();
  }
});
