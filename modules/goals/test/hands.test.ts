/** Whose hands a goal's work is in (docs/design/one-place.md §2, §6): the user's todos, the ones that wait on someone
 * else, and the automations Zirma runs for it, each put on the goal in the core's parts. The goals are made up, in a
 * temporary folder. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, createAutomation, openWorld, updateAutomation, type World } from "@zirma/core";
import { invokeOp, runQuery, runTools } from "@zirma/module-kit";
import { createNotesModule } from "@zirma/module-notes";
import { addTodo, completeTodo, deleteTodo, listTodos, todoModule, updateTodo } from "@zirma/module-todo";
import { createGoalsModule, handsOf, type GoalHands } from "../src/index.ts";
import { weekStart } from "../src/hands.ts";

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

function setup() {
  const root = mkdtempSync(join(tmpdir(), "zirma-goal-hands-test-"));
  const notes = createNotesModule({ defaultRoot: root });
  const module = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations, ...todoModule.migrations, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', '\"en\"', '2026-01-01T00:00:00Z')").run();
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [notes, todoModule, module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const goal = (sentence: string) => (op("goal.create", { sentence }) as { id: string }).id;
  const hands = (id: string) => runQuery([module], world, "goal.hands", { id }) as GoalHands;
  const todo = (title: string, patch: Parameters<typeof addTodo>[1] extends infer T ? Omit<T, "title"> : never = {}) => addTodo(world, { title, ...patch }).todo.id;
  const tool = (name: string, params: unknown) => {
    const found = runTools(world, [module]).find((one) => one.name === name);
    assert.ok(found, `the tool ${name}`);
    return found.execute(params as Record<string, unknown>, new AbortController().signal) as string;
  };
  return { world, module, op, goal, hands, todo, tool };
}
const titles = (list: Array<{ title: string }>) => list.map((one) => one.title);

test("a goal's todos are the user's, or someone else's while the user waits on them", () => {
  const { world, op, goal, hands, todo } = setup();
  const job = goal("A backend offer by March"), ml = goal("Train a small model on my own");
  const prep = todo("Prepare for B's interview", { due: "2026-12-10" });
  const letter = todo("Finish the cover letter");
  const reply = todo("Hear back from D", { waitingOn: "D's recruiter" });
  const read = todo("Read chapter 3");
  todo("Buy milk");

  for (const id of [letter, prep, reply]) assert.deepEqual(op("goal.attach", { id: job, part: `todo:${id}` }), { goal: job, part: `todo:${id}` });
  op("goal.attach", { id: ml, part: `todo:${read}` });

  const now = hands(job);
  assert.deepEqual(titles(now.mine), ["Prepare for B's interview", "Finish the cover letter"], "what has a day first, then as they were put on");
  assert.deepEqual(now.others.map((one) => [one.title, one.waitingOn, one.days]), [["Hear back from D", "D's recruiter", 0]]);
  assert.deepEqual(now.zirma, []);
  assert.deepEqual(titles(hands(ml).mine), ["Read chapter 3"], "another goal's work is its own");

  updateTodo(world, { id: letter }, { status: "doing" });
  assert.deepEqual(titles(hands(job).mine), ["Finish the cover letter", "Prepare for B's interview"], "what is in progress comes first");

  updateTodo(world, { id: reply }, { waitingOn: "" });
  completeTodo(world, { id: prep });
  const later = hands(job);
  assert.deepEqual(titles(later.mine), ["Finish the cover letter", "Hear back from D"], "back in the user's hands; the finished one is gone");
  assert.deepEqual(later.others, []);
});

test("how long the user has waited is counted in their own days, the longest wait first", () => {
  const { world, op, goal, todo } = setup();
  const job = goal("A backend offer by March");
  const bank = todo("Hear back from the bank", { waitingOn: "the bank" });
  const reply = todo("Hear back from D", { waitingOn: "D's recruiter" });
  for (const id of [bank, reply]) op("goal.attach", { id: job, part: `todo:${id}` });
  const since = world.db.prepare("UPDATE todo_items SET payload = json_set(payload, '$.waitingSince', ?) WHERE id = ?");
  since.run("2026-12-03", bank);
  since.run("2026-11-30", reply);
  const others = handsOf(world, (w) => listTodos(w, { includeDone: true }), job, "2026-12-05").others;
  assert.deepEqual(others.map((one) => [one.title, one.since, one.days]), [["Hear back from D", "2026-11-30", 5], ["Hear back from the bank", "2026-12-03", 2]]);
});

test("what was finished this week is counted from the week's Monday, in the user's own days", () => {
  const { world, op, goal, todo } = setup();
  const job = goal("A backend offer by March");
  const done = (title: string, at: string) => {
    const id = todo(title);
    op("goal.attach", { id: job, part: `todo:${id}` });
    op("todo.complete", { id });
    // When it was finished, as the todo list keeps it: an instant.
    world.db.prepare("UPDATE todo_items SET payload = json_set(payload, '$.completedAt', ?) WHERE id = ?").run(new Date(`${at}T12:00:00`).toISOString(), id);
  };
  done("Sent the résumé", "2026-12-07");
  done("Fixed the cover letter", "2026-12-09");
  done("Asked for a referral", "2026-12-06");
  const open = todo("Still open");
  op("goal.attach", { id: job, part: `todo:${open}` });
  const elsewhere = todo("Finished, of no goal");
  op("todo.complete", { id: elsewhere });
  const week = (today: string) => handsOf(world, (w) => listTodos(w, { includeDone: true }), job, today).doneThisWeek;
  // 2026-12-07 is a Monday: Sunday the 6th belongs to the week before.
  assert.deepEqual([weekStart("2026-12-07"), weekStart("2026-12-09"), weekStart("2026-12-13"), weekStart("2026-12-14")], ["2026-12-07", "2026-12-07", "2026-12-07", "2026-12-14"]);
  assert.equal(week("2026-12-09"), 2);
  assert.equal(week("2026-12-13"), 2, "the week's Sunday is still that week");
  assert.equal(week("2026-12-14"), 0, "a new week starts at none");
  assert.equal(handsOf(world, undefined, job, "2026-12-09").doneThisWeek, 0, "without the todo list there is nothing to count");
});

test("a thing is on one goal at a time, can be taken off, and leaves when it is deleted", () => {
  const { world, op, goal, hands, todo } = setup();
  const job = goal("A backend offer by March"), ml = goal("Train a small model on my own");
  const one = todo("Update the résumé");
  op("goal.attach", { id: job, part: `todo:${one}` });
  op("goal.attach", { id: ml, part: `todo:${one}` });
  assert.deepEqual(titles(hands(job).mine), []);
  assert.deepEqual(titles(hands(ml).mine), ["Update the résumé"]);

  assert.deepEqual(op("goal.detach", { part: `todo:${one}` }), { part: `todo:${one}`, was: true });
  assert.deepEqual(op("goal.detach", { part: `todo:${one}` }), { part: `todo:${one}`, was: false });
  assert.deepEqual(titles(hands(ml).mine), []);

  op("goal.attach", { id: ml, part: `todo:${one}` });
  deleteTodo(world, { id: one });
  assert.deepEqual(titles(hands(ml).mine), []);
});

test("what is not there is refused, and nothing is put on", () => {
  const { op, goal, hands, todo } = setup();
  const job = goal("A backend offer by March");
  const one = todo("Update the résumé");
  assert.throws(() => op("goal.attach", { id: "nope", part: `todo:${one}` }), { name: "Refused", code: "missing" });
  assert.throws(() => op("goal.attach", { id: job, part: "todo:nope" }), { name: "Refused", code: "missing" });
  assert.throws(() => op("goal.attach", { id: job, part: "automation:nope" }), { name: "Refused", code: "missing" });
  assert.deepEqual(hands(job).mine, []);
  assert.throws(() => hands("nope"), { name: "Refused", code: "missing" });
});

test("Zirma's hands hold the goal's automations that are on", () => {
  const { world, op, goal, hands } = setup();
  const job = goal("A backend offer by March");
  const scan = createAutomation(world, { name: "Scan for roles", goal: "Look for new backend roles", schedule: { at: "09:00", days: EVERY_DAY } });
  const other = createAutomation(world, { name: "Water the plants", goal: "Remind me", schedule: { at: "08:00", days: EVERY_DAY } });
  op("goal.attach", { id: job, part: `automation:${scan.id}` });
  const mine = hands(job).zirma;
  assert.deepEqual(mine.map((one) => [one.ref, one.title]), [[`automation:${scan.id}`, "Scan for roles"]]);
  assert.ok(mine[0].nextAt, "with when it next runs");
  assert.ok(other.id);

  updateAutomation(world, scan.id, { enabled: false });
  assert.deepEqual(hands(job).zirma, [], "one that is switched off is in nobody's hands");
});

test("the assistant reads and changes a goal's work with its tools", () => {
  const { tool, goal, todo, hands } = setup();
  const job = goal("A backend offer by March");
  const one = todo("Update the résumé"), two = todo("Hear back from D", { waitingOn: "D's recruiter" });
  assert.match(tool("goal_list", {}), new RegExp(`^${job}  .*: A backend offer by March$`));
  assert.match(tool("goal_attach", { goal: "offer", part: `todo:${one}` }), /^Put todo:.* on /, "by a part of its name");
  tool("goal_attach", { goal: job, part: `todo:${two}` });
  const said = tool("goal_hands", { goal: job });
  assert.match(said, /In the user's hands \(1\):\n- todo:\S+  Update the résumé/);
  assert.match(said, /In someone else's hands \(1\):\n- todo:\S+  Hear back from D \(waiting on D's recruiter, 0 day\(s\)\)/);
  assert.equal(tool("goal_attach", { goal: "nothing like it", part: `todo:${one}` }), "No such goal");
  assert.match(tool("goal_detach", { part: `todo:${one}` }), /^Took /);
  assert.deepEqual(titles(hands(job).mine), []);
});
