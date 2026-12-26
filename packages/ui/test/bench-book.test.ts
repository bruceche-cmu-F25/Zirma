/** A goal's workbenches and lists as a device shows them (docs/design/desk.md §17.7): the home node's, with what was done
 * here and not sent yet, which is not lost and not done twice. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { GoalBench, GoalItems } from "@zirma/module-goals/types";
import { after, benchesNow, doHere, listed, listsAfter, listsNow, listsRead, movedBeside, NO_LISTS, nextOwed, settle, type Bench, type Done } from "../src/pages/goal/benchBook.ts";
import { newId } from "../src/pages/goal/benches.ts";
import { unsaved } from "../src/pages/goal/deviceStore.ts";
import { entriesOf, THREAD_ITEM, itemFrom } from "../src/pages/goal/middle.ts";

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
  return { map, fill(when: (key: string) => boolean) { full = when; }, put: (key: string, value: unknown) => map.set(key, JSON.stringify(value)) };
}

/** The home node: a goal's workbenches and lists. `cut`: the answer to the next call is lost after it is done. */
function home(id: string, start: Bench[] = [], lists: GoalItems = NO_LISTS) {
  let rows: readonly Bench[] = start, held = lists, cut = false, down = false;
  const calls: Done["op"][] = [];
  const benches = (): GoalBench[] => rows.map((row) => ({ ...row, page: `g/工作台/${row.id}` }));
  return {
    calls, goal: () => ({ id, folder: "g", benches: benches() }), held: () => held,
    cut() { cut = true; }, down(is: boolean) { down = is; },
    drop(bench: string) { rows = rows.filter((row) => row.id !== bench); },
    async send(op: string, input: unknown) {
      if (down) throw new ApiError(0, "offline");
      calls.push(op as Done["op"]);
      const { id: _goal, ...said } = input as { id: string }, one = { op, ...said } as Done;
      if ((one.op === "goal.bench_change" || one.op === "goal.bench_hold") && !rows.some((row) => row.id === one.bench)) throw new ApiError(404, "No such workbench", "missing", { detail: { gone: one.bench } });
      held = listsAfter(held, one, "g");
      rows = after(rows, one);
      if (cut) { cut = false; throw new ApiError(0, "offline"); }
      return { benches: benches() };
    },
  };
}
const never = (error: unknown) => { throw error; };
const bench = (id: string, held: string[] = [], more: Partial<Bench> = {}): Bench => ({ id, name: id, archived: false, items: entriesOf(held), ...more });
const said = ({ kept, hand }: GoalItems) => [kept.map(itemFrom), hand.map(itemFrom)];
const holds = (rows: readonly Bench[]) => Object.fromEntries(rows.map((row) => [row.id, row.items.map(itemFrom)]));
const WEB = "https://example.org/a", WEB2 = "https://example.org/b";

test("made, renamed, archived, put in order and given another two: shown at once, sent in turn, and let go when the list says so", async (t) => {
  storage(t);
  const node = home("h");
  node.down(true);
  doHere("h", { op: "goal.bench_make", bench: "a", name: "One", items: entriesOf(["g/甲", WEB]) });
  doHere("h", { op: "goal.bench_make", bench: "b", name: "Two", items: entriesOf(["g/甲", THREAD_ITEM]) }, { op: "goal.bench_order", benches: ["b", "a"] });
  doHere("h", { op: "goal.bench_change", bench: "a", name: "Uno" });
  doHere("h", { op: "goal.bench_hold", bench: "a", items: entriesOf(["g/甲", "别处/丙"]) });
  doHere("h", { op: "goal.bench_change", bench: "b", archived: true });
  const shown = benchesNow(node.goal());
  assert.deepEqual(shown.map((row) => [row.id, row.name, row.archived, row.items.map(itemFrom)]), [["b", "Two", true, ["g/甲", THREAD_ITEM]], ["a", "Uno", false, ["g/甲", "别处/丙"]]]);
  assert.deepEqual(said(listsNow(node.goal(), NO_LISTS)!), [[WEB, "别处/丙"], []], "what a workbench ever held from elsewhere is the goal's");
  assert.equal(await sendOwed("h", node.send, never), true);
  node.down(false);
  const old = node.goal();
  assert.equal(await sendOwed("h", node.send, never), false);
  assert.deepEqual(node.calls, ["goal.bench_make", "goal.bench_make", "goal.bench_order", "goal.bench_change", "goal.bench_hold", "goal.bench_change"]);
  assert.deepEqual([benchesNow(old), nextOwed("h")], [shown, null], "answered, and the list has not come yet");
  listed(node.goal());
  assert.deepEqual(benchesNow(node.goal()), shown);
  // Another device then does something else: this one shows it.
  await node.send("goal.bench_change", { bench: "a", name: "Eins" });
  assert.equal(benchesNow(node.goal())[1].name, "Eins");
  assert.notEqual(newId(), newId());
});

test("a change to a workbench that is gone is let go and said; one that could not be made stays", async (t) => {
  storage(t);
  const goal = home("k", [bench("a")]).goal(), node = home("k"), told: unknown[] = [];
  doHere("k", { op: "goal.bench_change", bench: "a", name: "Two" });
  assert.equal(await sendOwed("k", node.send, (error) => told.push(error)), false);
  assert.deepEqual([told.length, nextOwed("k")], [1, null]);
  doHere("k", { op: "goal.bench_make", bench: "b", name: "New", items: entriesOf(["g/甲", "g/乙"]) });
  assert.equal(await sendOwed("k", async () => { throw new ApiError(400, "no", "invalid"); }, (error) => told.push(error)), true);
  assert.deepEqual([told.length, benchesNow(goal).map((row) => row.id)], [2, ["a", "b"]]);
  settle("k", nextOwed("k")!, false);
});

test("one thing that does not go through holds back only what was done to the same; the order waits for a workbench not made yet", async (t) => {
  storage(t);
  const node = home("s", [bench("a"), bench("b")]), told: boolean[] = [], failed = (_error: unknown, letGo: boolean) => { told.push(letGo); };
  doHere("s", { op: "goal.bench_change", bench: "a", name: "1" }, { op: "goal.bench_make", bench: "c", name: "C", items: [] }, { op: "goal.bench_change", bench: "a", name: "2" },
    { op: "goal.bench_order", benches: ["c", "b", "a"] }, { op: "goal.list_add", list: "kept", items: entriesOf([WEB]) }, { op: "goal.bench_change", bench: "b", name: "3" });
  const shown = benchesNow(node.goal());
  let no: unknown = new ApiError(500, "broken");
  const but = (bench: string) => async (op: string, input: unknown) => { if ((input as { bench?: string }).bench === bench) throw no; return node.send(op, input); };
  assert.equal(await sendOwed("s", but("a"), failed), true);
  assert.deepEqual([node.calls, told, nextOwed("s")], [["goal.bench_make", "goal.list_add", "goal.bench_change"], [false], { op: "goal.bench_change", bench: "a", name: "1" }]);
  assert.deepEqual(benchesNow(node.goal()), shown, "what waits is shown all the same");
  // It will never be done: let go of and said, and what was done after it goes on.
  no = new ApiError(400, "Not a name", "invalid");
  let once = true;
  assert.equal(await sendOwed("s", async (op, input) => { if (once) { once = false; throw no; } return node.send(op, input); }, failed), false);
  assert.deepEqual([told, nextOwed("s"), node.goal().benches.map((row) => [row.id, row.name])], [[false, true], null, [["c", "C"], ["b", "3"], ["a", "2"]]]);
});

test("while the goal itself is not there, its notes away for a moment, nothing done to it is let go", async (t) => {
  storage(t);
  const node = home("w", [bench("a")]);
  doHere("w", { op: "goal.bench_change", bench: "a", name: "Two" }, { op: "goal.list_add", list: "hand", items: entriesOf([WEB]) });
  assert.equal(await sendOwed("w", async () => { throw new ApiError(404, "No such goal", "missing"); }, (_error, letGo) => assert.equal(letGo, false)), true);
  assert.equal(await sendOwed("w", node.send, never), false);
  assert.deepEqual([node.goal().benches[0].name, said(node.held())], ["Two", [[WEB], [WEB]]]);
});

test("the two lists show what was done here at once, and follow the home node after: its own pages are never written on the goal's", async (t) => {
  storage(t);
  const node = home("n"), read = () => said(listsNow(node.goal(), node.held())!);
  assert.equal(listsNow(node.goal(), undefined), undefined, "not read yet is not empty");
  node.down(true);
  doHere("n", { op: "goal.list_add", list: "kept", items: entriesOf([WEB, "g/甲", "别处/乙", "https://bad address"]) });
  doHere("n", { op: "goal.list_add", list: "kept", items: entriesOf([WEB2, WEB]), before: entriesOf(["别处/乙"])[0] });
  assert.deepEqual(read(), [[WEB, WEB2, "别处/乙"], []]);
  // At hand: a page of the folder, one from elsewhere the goal had, and one it had not.
  doHere("n", { op: "goal.list_add", list: "hand", items: entriesOf(["g/甲", WEB]) }, { op: "goal.list_add", list: "hand", items: entriesOf(["talk:c1"]), before: entriesOf([WEB])[0] });
  assert.deepEqual(read(), [[WEB, WEB2, "别处/乙", "talk:c1"], ["g/甲", "talk:c1", WEB]]);
  doHere("n", { op: "goal.list_sort", list: "hand", items: entriesOf([WEB, "g/甲"]) }, { op: "goal.list_take", list: "hand", items: entriesOf(["talk:c1"]) });
  assert.deepEqual(read(), [[WEB, WEB2, "别处/乙", "talk:c1"], [WEB, "g/甲"]], "off the shelf at hand it is still the goal's");
  doHere("n", { op: "goal.list_take", list: "kept", items: entriesOf([WEB]) }, { op: "goal.list_sort", list: "kept", items: entriesOf(["talk:c1", WEB2]) });
  assert.deepEqual(read(), [["talk:c1", "别处/乙", WEB2], ["g/甲"]], "taken off the goal it is not at hand either; the ones put in order take the places they had");
  node.down(false);
  const shown = read(), before = NO_LISTS;
  await sendOwed("n", node.send, never);
  assert.deepEqual([read(), said(listsNow(node.goal(), before)!)], [shown, shown], "answered, read again or not yet");
  listsRead(node.goal(), node.held());
  assert.deepEqual([said(node.held()), said(listsNow(node.goal(), before)!)], [shown, [[], []]], "read again, it is the home node's to say");
  doHere("n", { op: "goal.list_add", list: "kept", items: entriesOf(["https://bad address"]) });
  assert.equal(nextOwed("n"), null, "nothing to add is nothing to send");
});

test("an answer lost each time, and asked again as after the window was closed: still made once, and shown whole meanwhile", async (t) => {
  storage(t);
  const node = home("i"), held = () => said(listsNow(node.goal(), node.held())!);
  doHere("i", { op: "goal.bench_make", bench: "a", name: "One", items: entriesOf(["g/甲", WEB]) }, { op: "goal.bench_hold", bench: "a", items: entriesOf(["g/甲", WEB2]) }, { op: "goal.list_add", list: "hand", items: entriesOf([WEB]) });
  const shown = benchesNow(node.goal()), lists = held();
  for (let turn = 0; nextOwed("i"); turn += 1) {
    assert.ok(turn < 20);
    node.cut();
    assert.equal(await sendOwed("i", node.send, never), true);
    assert.deepEqual([benchesNow(node.goal()), held()], [shown, lists]);
    const owed = nextOwed("i")!;
    await node.send(owed.op, { id: "i", ...owed, op: undefined });
    settle("i", owed, true);
  }
  assert.deepEqual([node.goal().benches.length, benchesNow(node.goal()), held()], [1, shown, lists]);
});

test("what is stored as owed is read with care: what is nothing to do is passed over", (t) => {
  const store = storage(t), make = { op: "goal.bench_make", bench: "b1", name: "One", items: entriesOf(["g/甲"]) };
  store.put("zirma.benches.v1.o", { owed: [null, 3, { op: "goal.bench_place", bench: "b1" }, { ...make, items: undefined }, make, { op: "goal.bench_hold", bench: 4, items: [] }, { op: "goal.list_add", list: "all", items: [] }, { op: "goal.bench_order" }] });
  const node = home("o");
  assert.deepEqual(benchesNow(node.goal()), [{ id: "b1", name: "One", archived: false, items: entriesOf(["g/甲"]) }]);
  settle("o", nextOwed("o")!, true);
  assert.equal(nextOwed("o"), null);
  for (const odd of ["x", [], { owed: 7 }]) { store.put("zirma.benches.v1.odd", odd); assert.equal(nextOwed("odd"), null); }
});

test("with the disk full what is done is shown and sent all the same, and written once there is room", async (t) => {
  const store = storage(t), node = home("f"), key = "zirma.benches.v1.f";
  store.fill(() => true);
  doHere("f", { op: "goal.bench_make", bench: "a", name: "One", items: entriesOf(["g/甲", WEB]) });
  assert.deepEqual([benchesNow(node.goal()).map((row) => row.id), unsaved(), store.map.has(key)], [["a"], true, false]);
  assert.equal(await sendOwed("f", node.send, never), false);
  assert.deepEqual(node.goal().benches.map((row) => row.id), ["a"]);
  store.fill(() => false);
  doHere("f", { op: "goal.bench_change", bench: "a", name: "又一次" });
  assert.deepEqual([unsaved(), store.map.has(key)], [false, true]);
});

test("an item dragged beside another in a list goes before or after it; beside itself or one not there, the list stays", () => {
  const list = ["甲", "乙", "丙"];
  assert.deepEqual(movedBeside(list, "丙", "甲", "before"), ["丙", "甲", "乙"]);
  assert.deepEqual(movedBeside(list, "甲", "乙", "after"), ["乙", "甲", "丙"]);
  assert.deepEqual(movedBeside(list, "甲", "乙", "before"), list);
  for (const beside of ["乙", "丁"]) assert.deepEqual(movedBeside(list, "乙", beside, "after"), list, beside);
});
