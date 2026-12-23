/** A goal's desks as a device lists them (docs/design/desk.md §17.7, §17.8): the folder's, with what was done here and
 * not sent yet; and the desks kept before they were pages, taken over once, with nothing lost and none made twice. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { GoalBench } from "@zirma/module-goals/types";
import { after, deskBook, idNow, listed, nextOwed, putOnBench, saveBook, savedScope, settle, type Done } from "../src/pages/goal/benchBook.ts";
import { addDesk, closeTab, deskScope, editDesk, emptyDesks, reorder, type SavedDesk } from "../src/pages/goal/desks.ts";
import { unsaved } from "../src/pages/goal/deskStore.ts";
import { EMPTY, hasDesk, inUse, itemsOf, keepDesk, keepPlace, laidFrom, placeOn, readDesk, replaceHalf, thingsOn, toBeside, toMain } from "../src/pages/goal/onDesk.ts";
import { keepShare, readShare } from "../src/pages/goal/split.ts";

// api.ts names this window when it is first read; a test has none (as in client.test.ts).
(globalThis as { window?: unknown }).window ??= {};
const { ApiError } = await import("../src/api.ts");
const { sendOwed } = await import("../src/pages/goal/benchSend.ts");

/** The browser's storage. `full(key)`: writing that key throws. */
function storage(t: TestContext) {
  const map = new Map<string, string>();
  let full = (_key: string) => false;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (k: string) => map.get(k) ?? null,
    setItem(k: string, v: string) { if (full(k)) throw new Error("full"); map.set(k, v); },
    removeItem: (k: string) => map.delete(k),
  } });
  t.after(() => Reflect.deleteProperty(globalThis, "localStorage"));
  return { map, fill(when: (key: string) => boolean) { full = when; } };
}

/** The home node: a goal's benches, and what each holds. `cut`: the answer to the next call is lost after it is done. */
function home() {
  const rows: GoalBench[] = [], holds = new Map<string, unknown[]>(), calls: Done["op"][] = [];
  let cut = false, down = false;
  return {
    rows, holds, calls,
    list: () => rows.map((row) => ({ ...row })),
    cut() { cut = true; }, down(is: boolean) { down = is; },
    async send(op: string, input: unknown) {
      if (down) throw new ApiError(0, "offline");
      calls.push(op as Done["op"]);
      const { id: _goal, ...said } = input as { id: string };
      const one = { op, ...said } as Done;
      if ("bench" in one && one.op !== "goal.bench_make" && !rows.some((row) => row.id === one.bench)) throw new ApiError(404, "No such workbench", "missing");
      const next = after(rows as SavedDesk[], one) as SavedDesk[];
      if (one.op === "goal.bench_make" && !holds.has(one.bench)) holds.set(one.bench, [...(one.from ? holds.get(one.from) ?? [] : []), ...(one.items ?? [])]);
      if (one.op === "goal.bench_add") holds.set(one.bench, [...holds.get(one.bench)!, ...one.items]);
      rows.splice(0, rows.length, ...next.map((row): GoalBench => ({ id: row.id, name: row.name, next: row.next, archived: row.archived, parent: null, page: `g/工作台/${row.id}` })));
      if (cut) { cut = false; throw new ApiError(0, "offline"); }
      return { benches: rows.map((row) => ({ ...row })) };
    },
  };
}
const never = (error: unknown) => { throw error; };

/** Three desks as v0.9 kept them on this device: two open, one archived. */
function threeOld(goal: string) {
  let book = addDesk(addDesk(addDesk(emptyDesks(), "first", ""), "2f6c-1", "推一遍"), "2f6c-2", "分类器");
  book = editDesk(reorder(book, "rows", "2f6c-2", "first"), "2f6c-1", { archived: true, next: "从第三行接着" });
  localStorage.setItem(`zirma.desks.v1.${goal}`, JSON.stringify(book));
  const first = replaceHalf(toBeside(toMain(EMPTY, "g/甲"), "https://example.org/a"), "main", "g/乙");
  keepDesk(deskScope(goal, "first"), first);
  keepPlace(deskScope(goal, "first"), "g/乙", { top: { block: 2, print: null, dy: 42 } });
  keepShare(deskScope(goal, "first"), 0.42);
  keepDesk(deskScope(goal, "2f6c-1"), toBeside(toMain(EMPTY, "g/丙"), "talk:c1"));
  keepDesk(deskScope(goal, "2f6c-2"), toMain(EMPTY, "g/丁"));
  return book;
}

test("three old desks are taken over: same names, order, tabs and layouts, each with all it had, and what was kept before is as it was", async (t) => {
  const { map } = storage(t);
  const old = threeOld("g"), before = new Map(map), node = home();
  const book = deskBook({ id: "g", benches: [] });
  assert.deepEqual(book.rows.map(({ name, next, archived }) => ({ name, next, archived })), old.rows.map(({ name, next, archived }) => ({ name, next, archived })));
  assert.deepEqual(book.tabs, old.tabs.map((id) => idNow("g", id)));
  assert.equal(book.last, idNow("g", old.last!));
  assert.ok(book.rows.every((row) => !old.rows.some((one) => one.id === row.id)), "no old id is used again");
  const scope = savedScope({ id: "g", benches: [] }, "first");
  assert.deepEqual([inUse(readDesk(scope)), readDesk(scope).beside?.page, readShare(scope), placeOn(scope, "g/乙")?.top.dy], ["g/乙", "https://example.org/a", 0.42, 42]);
  assert.equal(await sendOwed("g", node.send, never), false);
  assert.deepEqual(node.rows.map((row) => row.name), old.rows.map((row) => row.name));
  assert.deepEqual(node.holds.get(idNow("g", "first")), [{ kind: "page", page: "g/乙" }, { kind: "web", url: "https://example.org/a" }, { kind: "page", page: "g/甲" }]);
  assert.deepEqual(node.holds.get(idNow("g", "2f6c-1")), [{ kind: "page", page: "g/丙" }, { kind: "chat", id: "c1" }]);
  assert.equal(nextOwed("g"), null);
  // Asked again, with the folder's list and without it: the same desks.
  assert.deepEqual(deskBook({ id: "g", benches: node.list() }), book);
  for (const [key, value] of before) assert.equal(map.get(key), value, key);
});

test("interrupted anywhere and gone on with, there are still three", async (t) => {
  storage(t);
  threeOld("i");
  const node = home();
  const ids = deskBook({ id: "i", benches: [] }).rows.map((row) => row.id);
  // Not reached; then reached once and the answer lost; then each one after the other, a new list coming in between.
  node.down(true);
  assert.equal(await sendOwed("i", node.send, never), true);
  node.down(false); node.cut();
  assert.equal(await sendOwed("i", node.send, never), true);
  assert.equal(node.rows.length, 1);
  assert.deepEqual(deskBook({ id: "i", benches: node.list() }).rows.map((row) => row.id), ids, "shown whole meanwhile");
  assert.equal(await sendOwed("i", node.send, never), false);
  assert.deepEqual(node.rows.map((row) => row.id), ids);
  assert.deepEqual(deskBook({ id: "i", benches: node.list() }).rows.map((row) => row.id), ids);
});

test("the one desk from before desks had names is taken over too; a goal with none has none", async (t) => {
  const { map } = storage(t);
  keepDesk("old", toBeside(toMain(EMPTY, "a"), "https://example.org"));
  keepShare("old", 0.42);
  const book = deskBook({ id: "old", benches: [] });
  assert.deepEqual([book.rows.length, book.rows[0].name, book.tabs, book.last], [1, "", [book.rows[0].id], book.rows[0].id]);
  assert.equal(readShare(deskScope("old", book.last!)), 0.42);
  assert.deepEqual(deskBook({ id: "none", benches: [] }), emptyDesks());
  assert.equal([...map.keys()].some((key) => key.includes("none")), false);
});

test("with the disk full the old desks are shown and not sent: their new ids would be lost with the window", async (t) => {
  const { map, fill } = storage(t);
  threeOld("f");
  fill((key) => key.endsWith(".places"));
  const node = home(), book = deskBook({ id: "f", benches: [] });
  assert.equal(book.rows.length, 3);
  assert.equal(unsaved(), true);
  assert.equal(map.has("zirma.benches.v1.f"), false);
  assert.equal(await sendOwed("f", node.send, never), false);
  assert.deepEqual(node.calls, []);
  assert.deepEqual(deskBook({ id: "f", benches: [] }), book, "the same ids while the window is open");
  fill(() => false);
  saveBook("f", book, closeTab(book, book.tabs[0]));
  assert.equal(unsaved(), false);
  await sendOwed("f", node.send, never);
  assert.deepEqual(node.rows.map((row) => row.id), book.rows.map((row) => row.id));
});

test("made, renamed, archived, put in order and copied here: shown at once, sent in turn, and let go when the list says so", async (t) => {
  storage(t);
  const node = home(), goal = () => ({ id: "h", benches: node.list() });
  node.down(true);
  const step = (change: (book: ReturnType<typeof deskBook>) => ReturnType<typeof deskBook>) => { const book = deskBook(goal()); saveBook("h", book, change(book)); };
  keepDesk(deskScope("h", "a"), toMain(EMPTY, "h/一"));
  step((book) => addDesk(book, "a", "One"));
  step((book) => addDesk(book, "b", "Two"));
  step((book) => editDesk(book, "a", { name: "Uno", next: "here" }));
  step((book) => reorder(book, "rows", "b", "a"));
  step((book) => addDesk(book, "c", "Uno copy", "a"));
  step((book) => editDesk(book, "b", { archived: true }));
  putOnBench(goal(), "a", ["https://example.org/x", "talk:t1", "https://bad address"]);
  putOnBench(goal(), "nobody", ["h/二"]);
  const shown = deskBook(goal());
  assert.deepEqual(shown.rows.map((row) => [row.id, row.name, row.archived]), [["b", "Two", true], ["a", "Uno", false], ["c", "Uno copy", false]]);
  assert.equal(await sendOwed("h", node.send, never), true);
  node.down(false);
  const old = goal();
  assert.equal(await sendOwed("h", node.send, never), false);
  assert.deepEqual(node.calls, ["goal.bench_make", "goal.bench_make", "goal.bench_change", "goal.bench_order", "goal.bench_make", "goal.bench_change", "goal.bench_add"]);
  assert.deepEqual(node.holds.get("a"), [{ kind: "page", page: "h/一" }, { kind: "web", url: "https://example.org/x" }, { kind: "chat", id: "t1" }]);
  assert.deepEqual(node.holds.get("c"), [{ kind: "page", page: "h/一" }]);
  assert.deepEqual(deskBook(old), shown, "answered, and the list has not come yet");
  listed(goal());
  assert.deepEqual(deskBook(goal()), shown);
  // Another device then does something else: this one shows it.
  await node.send("goal.bench_change", { bench: "a", name: "Eins" });
  assert.equal(deskBook(goal()).rows[1].name, "Eins");
});

test("a change to a desk that is gone is let go and said; a desk that could not be made stays", async (t) => {
  storage(t);
  const node = home(), said: unknown[] = [];
  const list: GoalBench[] = [{ id: "a", name: "One", next: "", archived: false, parent: null, page: "g/工作台/One" }];
  const book = deskBook({ id: "k", benches: list });
  assert.deepEqual([book.tabs, book.last], [[], "a"], "on a device that never opened it: no tab, and it is the one to open");
  saveBook("k", book, editDesk(book, "a", { name: "Two" }));
  assert.equal(await sendOwed("k", node.send, (error) => said.push(error)), false);
  assert.equal(said.length, 1);
  const refuse = async () => { throw new ApiError(400, "no", "invalid"); };
  const now = deskBook({ id: "k", benches: list });
  saveBook("k", now, addDesk(now, "b", "New"));
  assert.equal(await sendOwed("k", refuse, (error) => said.push(error)), true);
  assert.deepEqual([said.length, deskBook({ id: "k", benches: list }).rows.map((row) => row.id)], [2, ["a", "b"]]);
  settle("k", nextOwed("k")!, false);
});

test("a desk opened where it never was is laid out from what its workbench holds", (t) => {
  storage(t);
  const on = toBeside(toMain(EMPTY, "g/甲"), "https://example.org");
  assert.deepEqual(thingsOn(on), ["g/甲", "https://example.org"]);
  const laid = laidFrom(itemsOf(["g/gone", ...thingsOn(on), "talk:c1"]), (page) => page !== "g/gone");
  assert.deepEqual([inUse(laid), laid.beside, laid.links, laid.talks], ["g/甲", null, ["https://example.org"], ["c1"]]);
  assert.equal(inUse(laidFrom(itemsOf(["https://example.org"]), () => true)), "https://example.org");
  assert.equal(inUse(laidFrom([], () => true)), null);
  assert.equal(hasDesk("g/x"), false);
  keepDesk("g/x", EMPTY);
  assert.equal(hasDesk("g/x"), true);
});
