import assert from "node:assert/strict";
import { test } from "node:test";
import { claimNextRun, CORE_MIGRATIONS, finishRun, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { invokeOp, moduleMigrations, Refused, runTools } from "@zirma/module-kit";
import { addTodo, asTyped, listTodos, takeBackTodo, todoModule, updateTodo } from "../src/index.ts";

function world(): World {
  return openWorld(":memory:", [...CORE_MIGRATIONS, ...moduleMigrations([todoModule])]);
}
const WORDS = "周六早上要去吃早茶，上午时间到1点留出来";
/** Local wall-clock times, as the calendar module pins them (an instant). */
const at = (local: string) => new Date(local).toISOString();
const event = (title: string, start: string, end: string) => ({ op: "calendar.add", input: { title, when: { start: at(start), end: at(end) } }, preview: title });
/** What the todo module does when a run proposes these steps, the run's message having been put down as `todo`. */
function proposedBy(w: World, todo: string | null, steps: ReturnType<typeof event>[]): string | undefined {
  const context = todo ? { view: "todo.list", selection: { id: `todo:${todo}`, action: "landed" } } : { view: "todo.list" };
  const { run } = submitRun(w, { requestId: `r-${Math.random().toString(36).slice(2)}aaaaaaaa`, goal: WORDS, profile: "assistant", context });
  // A run writes only while it holds its lease, as one being worked on does.
  claimNextRun(w, "test");
  const said = withCoreContext({ actor: "alfred", run: { id: run.id, owner: "test" } }, () => todoModule.proposed!(w, { id: "p1", steps, replaced: [] }));
  finishRun(w, run.id, "test", { status: "completed", reply: "" });
  return said || undefined;
}

test("a line put down as typed keeps the user's words when its title is made the thing itself", () => {
  const w = world();
  const added = invokeOp(w, [todoModule], { op: "todo.add", requestId: "add-0001-aaaaaaaa", input: { title: WORDS, said: WORDS, due: "2026-12-18" } }) as { result: { id: string; said?: string } };
  const { id } = added.result;
  assert.equal(added.result.said, WORDS);
  assert.ok(asTyped(listTodos(w)[0]), "its title is still the sentence");
  updateTodo(w, { id }, { title: "吃早茶", due: "2026-12-19", at: "09:00" });
  const [todo] = listTodos(w);
  assert.deepEqual([todo.title, todo.said, todo.due, todo.at], ["吃早茶", WORDS, "2026-12-19", "09:00"]);
  assert.ok(!asTyped(todo));
  assert.ok(!asTyped(addTodo(w, { title: "买牛奶" }).todo), "a todo written any other way was never as typed");
});

/** A run whose message was put down as `todo` calls todo_take_back with `id`, as the model wrote it. */
function takenBackBy(w: World, todo: string | null, id: string): string {
  const context = todo ? { view: "todo.list", selection: { id: `todo:${todo}`, action: "landed" } } : { view: "todo.list" };
  const { run } = submitRun(w, { requestId: `r-${Math.random().toString(36).slice(2)}aaaaaaaa`, goal: "牛奶买了", profile: "assistant", context });
  claimNextRun(w, "test");
  const said = withCoreContext({ actor: "alfred", run: { id: run.id, owner: "test" } }, () => {
    const tool = runTools(w, [todoModule]).find((candidate) => candidate.name === "todo_take_back")!;
    assert.equal(tool.permission, undefined, "taken back without asking");
    return String(tool.execute({ id }, new AbortController().signal));
  });
  finishRun(w, run.id, "test", { status: "completed", reply: "" });
  return said;
}

test("a todo is taken back only while it is still as typed, untouched, and was put down a moment ago", () => {
  const w = world();
  const typed = addTodo(w, { title: "牛奶买了", said: "牛奶买了", due: "2026-12-18" }).todo;
  const plain = addTodo(w, { title: "买牛奶" }).todo;
  const fixed = addTodo(w, { title: WORDS, said: WORDS }).todo;
  updateTodo(w, { id: fixed.id }, { title: "吃早茶" });
  // Its words are as typed, but its day and hour were set by hand: changed all the same.
  const moved = addTodo(w, { title: "报告交了", said: "报告交了", due: "2026-12-18" }).todo;
  updateTodo(w, { id: moved.id }, { due: "2026-12-23", at: "17:00" });

  const refused = (pattern: RegExp) => (error: unknown) => error instanceof Refused && error.code === "state" && pattern.test(error.message);
  assert.throws(() => takeBackTodo(w, plain.id), refused(/not a todo just put down as typed/));
  assert.throws(() => takeBackTodo(w, fixed.id), refused(/not a todo just put down as typed/), "one Zirma or the user has changed stays");
  assert.throws(() => takeBackTodo(w, moved.id), refused(/not a todo just put down as typed/), "also one whose title was left alone");
  assert.throws(() => takeBackTodo(w, typed.id, Date.now() + 11 * 60_000), refused(/todo_delete/), "one the user has had for a while is theirs");
  assert.equal(listTodos(w).length, 4);

  // As the run calls it, with the id as the message names it.
  assert.match(takenBackBy(w, typed.id, `todo:${typed.id}`), /Taken back "牛奶买了"/);
  assert.deepEqual(listTodos(w).map((todo) => todo.title), ["买牛奶", "吃早茶", "报告交了"]);
});

test("a run takes back only the todo its own message was put down as, whatever id it names", () => {
  const w = world();
  const mine = addTodo(w, { title: "牛奶买了", said: "牛奶买了", due: "2026-12-18" }).todo;
  const other = addTodo(w, { title: "面包买了", said: "面包买了", due: "2026-12-18" }).todo;

  // Another line's todo, just as fresh and as typed: not this run's to take back. Nor anything for a run whose
  // message was not put down at all, or outside a run.
  assert.match(takenBackBy(w, mine.id, other.id), /"面包买了" is not the todo this message was put down as.*todo_delete/);
  assert.match(takenBackBy(w, null, mine.id), /not the todo this message was put down as/);
  const tool = runTools(w, [todoModule]).find((candidate) => candidate.name === "todo_take_back")!;
  assert.match(String(tool.execute({ id: mine.id }, new AbortController().signal)), /not the todo this message was put down as/);
  assert.equal(listTodos(w).length, 2);

  // Its own, changed by hand while it was reading (the title left alone): kept, and said to need the user's yes.
  updateTodo(w, { id: mine.id }, { due: "2026-12-23", at: "17:00" });
  assert.match(takenBackBy(w, mine.id, mine.id), /not a todo just put down as typed.*todo_delete/);
  assert.equal(listTodos(w).length, 2);

  assert.match(takenBackBy(w, other.id, other.id), /Taken back "面包买了"/);
  assert.deepEqual(listTodos(w).map((todo) => todo.title), ["牛奶买了"]);
});

test("a todo put down from a device comes back with its revision, which a later change must still match", () => {
  const w = world();
  const added = invokeOp(w, [todoModule], { op: "todo.add", requestId: "add-0002-aaaaaaaa", input: { title: "明天交报告", said: "明天交报告", due: "2026-12-18" } }) as { result: { id: string; revision: string } };
  const { id, revision } = added.result;
  assert.match(revision, /^[0-9a-f]{16}$/);
  // Changed by hand meanwhile: a change made for the todo as it was put down is refused, and the hand's stays.
  updateTodo(w, { id }, { title: "等反馈再发终稿", due: "2026-12-23" });
  assert.throws(() => updateTodo(w, { id, revision }, { title: "交报告", due: "2026-12-19" }), /Task changed/);
  assert.deepEqual(listTodos(w).map((todo) => [todo.title, todo.due]), [["等反馈再发终稿", "2026-12-23"]]);
  // Untouched: it goes in.
  const second = (invokeOp(w, [todoModule], { op: "todo.add", requestId: "add-0003-aaaaaaaa", input: { title: "后天开会", said: "后天开会", due: "2026-12-18" } }) as { result: { id: string; revision: string } }).result;
  updateTodo(w, { id: second.id, revision: second.revision }, { title: "开会", due: "2026-12-20" });
  assert.equal(listTodos(w).find((todo) => todo.id === second.id)!.title, "开会");
});

test("the event proposed for a line put down as typed takes that line's todo, once", () => {
  const w = world();
  const landed = addTodo(w, { title: WORDS, said: WORDS, due: "2026-12-18" }).todo;
  const brunch = event("吃早茶", "2026-12-19T09:00", "2026-12-19T13:00"), visa = event("面签", "2026-12-20T10:00", "2026-12-20T11:00");
  assert.match(String(proposedBy(w, landed.id, [brunch, visa])), /now this event's.*\n.*was added/s);
  assert.deepEqual(listTodos(w).map((todo) => [todo.id === landed.id, todo.title, todo.due, todo.at, todo.said]), [
    [true, "吃早茶", "2026-12-19", "09:00", WORDS],
    [false, "面签", "2026-12-20", "10:00", undefined],
  ]);

  // Made right already (the run renamed it first): it is not taken for another event.
  const dinner = event("和阿杰吃饭", "2026-12-20T18:30", "2026-12-20T20:00");
  assert.match(String(proposedBy(w, landed.id, [dinner])), /was added/);
  assert.equal(listTodos(w).length, 3);

  // A run whose message was not put down leaves a todo as typed alone, whoever typed it.
  const other = addTodo(w, { title: "明天下午3点和李雷开会", said: "明天下午3点和李雷开会", due: "2026-12-18" }).todo;
  assert.match(String(proposedBy(w, null, [event("和李雷开会", "2026-12-19T15:00", "2026-12-19T16:00")])), /was added/);
  assert.ok(asTyped(listTodos(w).find((todo) => todo.id === other.id)!));
});

test("a line's todo changed by hand while its words were read keeps the change, and the event adds no other", () => {
  const w = world();
  const landed = addTodo(w, { title: WORDS, said: WORDS, due: "2026-12-18" }).todo;
  // Moved to another day by hand: its words are still as typed.
  updateTodo(w, { id: landed.id }, { due: "2026-12-21" });
  assert.ok(asTyped(listTodos(w)[0]));
  assert.match(String(proposedBy(w, landed.id, [event("吃早茶", "2026-12-19T09:00", "2026-12-19T13:00")])), /changed by the user/);
  assert.deepEqual(listTodos(w).map((todo) => [todo.id, todo.title, todo.due, todo.at ?? null]), [[landed.id, WORDS, "2026-12-21", null]]);
});
