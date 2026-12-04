/** The modules' snapshots are kept between the things that could change them (docs/design/module-host.md §4). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CORE_MIGRATIONS, openWorld, recordDomainEvent, runCommand, type World } from "@zirma/core";
import { defineModule } from "@zirma/module-kit";
import { keepSnapshots } from "../src/snapshots.ts";

/** A module whose snapshot says how many times it was worked out and what it was last told. */
function counting(id: string, extra: { snapshotAfter?: string[]; snapshotReadsClock?: boolean } = {}) {
  const state = { times: 0, says: "a" };
  return { state, module: defineModule({ id, title: id, migrations: [], ops: [], tools: [], snapshot: () => { state.times++; return { says: state.says }; }, ...extra }) };
}
const record = (world: World, kind: string) => world.tx(() => recordDomainEvent(world, { kind, subject: "x:1", actor: "user", payload: {} }));
const open = () => openWorld(":memory:", CORE_MIGRATIONS);

test("a snapshot is worked out once and kept until an event of its own module, or one it names, is recorded", () => {
  const world = open();
  const todo = counting("todo"), mail = counting("mail", { snapshotAfter: ["outbound.", "connection.connected"] });
  const snapshots = keepSnapshots({ world, modules: [todo.module, mail.module, defineModule({ id: "bare", title: "Bare", migrations: [], ops: [], tools: [] })] });
  try {
    const first = snapshots.read("todo")!;
    assert.deepEqual(first.snapshot, { says: "a" });
    assert.match(first.revision, /^[\w-]{16}$/);
    assert.equal(snapshots.read("todo"), first, "the same one, not another like it");
    snapshots.read("mail");
    assert.deepEqual([todo.state.times, mail.state.times], [1, 1]);
    assert.equal(snapshots.read("bare"), null);
    assert.equal(snapshots.read("absent"), null);

    // Another module's event: nothing of these two is worked out again.
    record(world, "note.saved");
    snapshots.read("todo"); snapshots.read("mail");
    assert.deepEqual([todo.state.times, mail.state.times], [1, 1]);

    // Its own, and what the other named (a beginning, and a whole kind); not a kind that only starts like one.
    todo.state.says = "b";
    record(world, "todo.added");
    assert.deepEqual(snapshots.read("todo")!.snapshot, { says: "b" });
    assert.notEqual(snapshots.read("todo")!.revision, first.revision);
    record(world, "outbound.sent");
    snapshots.read("mail");
    record(world, "connection.connected");
    snapshots.read("mail");
    record(world, "connection.updated");
    snapshots.read("mail");
    assert.deepEqual([todo.state.times, mail.state.times], [2, 3]);
  } finally {
    snapshots.close();
    world.close();
  }
});

test("a pass, a module saying so, a new day and age each have a kept snapshot worked out again", () => {
  const world = open();
  const todo = counting("todo");
  let now = 1_000, day = "2026-11-28";
  const snapshots = keepSnapshots({ world, modules: [todo.module], maxAgeMs: 30_000, now: () => now, today: () => day });
  try {
    snapshots.read("todo"); snapshots.read("todo");
    assert.equal(todo.state.times, 1);
    snapshots.touch("todo");
    snapshots.touch("absent");
    snapshots.read("todo"); snapshots.read("todo");
    assert.equal(todo.state.times, 2, "touched: once more, then kept again");
    day = "2026-11-29";
    snapshots.read("todo");
    assert.equal(todo.state.times, 3, "a snapshot may say what today is");
    now += 29_999;
    snapshots.read("todo");
    assert.equal(todo.state.times, 3);
    now += 1;
    snapshots.read("todo");
    assert.equal(todo.state.times, 4, "never kept longer than this, whatever was missed");
  } finally {
    snapshots.close();
    world.close();
  }
});

test("checked as it is read, a snapshot kept wrongly is served right and logged with what was recorded meanwhile", () => {
  const world = open();
  const todo = counting("todo"), link = counting("link", { snapshotReadsClock: true });
  const lines: string[] = [];
  const snapshots = keepSnapshots({ world, modules: [todo.module, link.module], verify: true, log: (line) => lines.push(line) });
  try {
    snapshots.read("todo"); snapshots.read("todo");
    assert.equal(todo.state.times, 2, "worked out every time");
    assert.deepEqual(lines, [], "and nothing to say while it agrees");

    // It changed, and all that was recorded was another module's: the kind it should have named.
    todo.state.says = "b";
    record(world, "area.renamed");
    assert.deepEqual(snapshots.read("todo")!.snapshot, { says: "b" }, "the right one is what is served");
    assert.equal(lines.length, 1);
    assert.match(lines[0], /snapshot of todo: changed while it was kept\. Recorded since: area\.renamed\./);
    snapshots.read("todo");
    assert.equal(lines.length, 1, "said once");

    // One that reads the clock may differ for that alone, with or without something else recorded meanwhile (a
    // presence report, found by the real app's run): it is not told on, and is still served right.
    snapshots.read("link");
    link.state.says = "later";
    assert.deepEqual(snapshots.read("link")!.snapshot, { says: "later" });
    link.state.says = "later still";
    record(world, "presence.away");
    assert.deepEqual(snapshots.read("link")!.snapshot, { says: "later still" });
    assert.equal(lines.length, 1);
  } finally {
    snapshots.close();
    world.close();
  }
});

test("an operation of a module has its snapshot worked out again though it recorded nothing; a replay of it does not", () => {
  const world = open();
  const link = counting("link"), todo = counting("todo");
  const snapshots = keepSnapshots({ world, modules: [link.module, todo.module] });
  try {
    snapshots.read("link"); snapshots.read("todo");
    const seen = () => runCommand(world, { requestId: "device.1", command: "link.pass_seen", input: { id: "p1" } }, () => ({ ok: true }));
    seen();
    snapshots.read("link"); snapshots.read("todo");
    assert.deepEqual([link.state.times, todo.state.times], [2, 1], "the module whose operation it was, and no other");
    seen();
    snapshots.read("link");
    assert.equal(link.state.times, 2, "answered from its record: nothing was done again");
    // The harness's own commands are nobody's snapshot.
    runCommand(world, { requestId: "device.2", command: "core.settings", input: {} }, () => null);
    snapshots.read("link"); snapshots.read("todo");
    assert.deepEqual([link.state.times, todo.state.times], [2, 1]);
  } finally {
    snapshots.close();
    world.close();
  }
});

test("a snapshot's patch stays available until the revision actually changes again", () => {
  const world = open();
  const note = counting("note");
  note.module.snapshotPatch = (before, after) => ({ before, after });
  const snapshots = keepSnapshots({ world, modules: [note.module], verify: true });
  try {
    const first = snapshots.read("note")!;
    note.state.says = "new";
    snapshots.touch("note");
    const second = snapshots.read("note")!;
    assert.deepEqual(second.patch, { from: first.revision, changes: { before: { says: "a" }, after: { says: "new" } } });
    assert.deepEqual(snapshots.read("note")?.patch, second.patch, "a new read of identical data keeps the patch");
    note.state.says = "newer";
    snapshots.touch("note");
    assert.equal(snapshots.read("note")?.patch?.from, second.revision);
  } finally {
    snapshots.close();
    world.close();
  }
});
