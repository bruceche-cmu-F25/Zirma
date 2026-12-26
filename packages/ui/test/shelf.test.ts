/** The shelf (docs/design/desk.md §17.1): its rows and where a folder goes among them, and the views 「最近」 goes back to.
 * (Its search: e2e/workbench-side.e2e.mjs.) */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { GoalBench, GoalSummary } from "@zirma/module-goals/types";
import { ARCHIVED, goalPlace } from "../src/modules.ts";
import { visited } from "../src/pages/goal/benches.ts";
import { THREAD_ITEM } from "../src/pages/goal/middle.ts";
import { recentViews } from "../src/pages/goal/recent.ts";
import { groupOf, orderOf, rowsOf, sameRows, withMoved } from "../src/pages/goal/shelfRows.ts";

const goal = (id: string, over: Partial<GoalSummary> = {}): GoalSummary => ({
  id, name: id.toUpperCase(), folder: `目标/${id}`, page: `目标/${id}/目标`, sentence: "", deadline: null, state: "active", group: null, hue: "blue", benches: [], ...over,
} as GoalSummary);
const bench = (id: string, name: string, items: GoalBench["items"], archived = false): GoalBench => ({ id, page: `目标/x/${name}`, name, items, archived } as GoalBench);

function storage(t: TestContext) {
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => map.set(k, v), removeItem: (k: string) => map.delete(k) } });
  t.after(() => Reflect.deleteProperty(globalThis, "localStorage"));
  return (key: string, value: unknown) => map.set(key, JSON.stringify(value));
}

test("the rows: the ones in no group first, then each group, an empty one too; those put away in none", () => {
  const goals = [goal("a", { group: "学" }), goal("b"), goal("c", { group: "学", state: "archived" }), goal("d", { group: "学" })];
  assert.deepEqual(rowsOf(goals, ["做", "学"]), [{ group: null, ids: ["b"] }, { group: "做", ids: [] }, { group: "学", ids: ["a", "d"] }]);
  assert.deepEqual(rowsOf(goals.slice(0, 1), ["学"]), [{ group: "学", ids: ["a"] }], "no row for no group while every folder has one");
  assert.deepEqual(rowsOf([], []), [{ group: null, ids: [] }], "one row, for the place of a new one");
});

test("a folder put somewhere: in its row, in another group, in none, at the end; a row for none comes and goes with what is in it", () => {
  const rows = rowsOf([goal("a", { group: "学" }), goal("b", { group: "学" }), goal("c", { group: "做" })], ["学", "做"]);
  assert.deepEqual(orderOf(rows), ["a", "b", "c"]);
  assert.deepEqual(withMoved(rows, "a", "学", 1), [{ group: "学", ids: ["b", "a"] }, { group: "做", ids: ["c"] }]);
  assert.deepEqual(withMoved(rows, "c", "学", 1), [{ group: "学", ids: ["a", "c", "b"] }, { group: "做", ids: [] }]);
  assert.deepEqual(withMoved(rows, "a", "做"), [{ group: "学", ids: ["b"] }, { group: "做", ids: ["c", "a"] }]);
  const out = withMoved(rows, "b", null, 0);
  assert.deepEqual(out, [{ group: null, ids: ["b"] }, { group: "学", ids: ["a"] }, { group: "做", ids: ["c"] }]);
  assert.deepEqual([groupOf(out, "b"), groupOf(out, "a"), groupOf(out, "none")], [null, "学", null]);
  assert.ok(sameRows(withMoved(out, "b", "学", 1), rows), "and back");
});

test("the page of those put away has an address, which no goal's is", () => {
  assert.deepEqual([goalPlace(ARCHIVED).archived, goalPlace(ARCHIVED).goal, goalPlace("new").archived, goalPlace("gabc").archived], [true, null, undefined, undefined]);
});

test("「最近」: a workbench by its name, and what is open in a goal with none; not the same two twice, nor what is gone, nor a goal put away", (t) => {
  const put = storage(t);
  const page = (name: string) => ({ kind: "page" as const, page: name });
  const a = goal("a", { benches: [bench("one", "推导", [page("甲"), page("乙")]), bench("old", "旧的", [page("甲"), page("丙")], true)] }), b = goal("b"), c = goal("c", { state: "archived" });
  const has = (name: string) => ["甲", "乙", "丙"].includes(name);
  const seen = () => recentViews([a, b, c], has).map((view) => [view.goal.id, view.bench?.name ?? null, view.items, view.address]);

  assert.deepEqual(seen(), [], "nothing was open");
  put("zirma.desk.a/now", { left: "甲", right: "乙", use: "left", last: ["甲", "乙"] });
  put("zirma.desk.b/now", { left: null, right: null, use: "left", last: ["丙", "https://example.com/"] });
  visited("c", null); visited("a", "old"); visited("a", "gone"); visited("b", null); visited("a", "one");
  assert.deepEqual(seen(), [["a", "推导", ["甲", "乙"], "a/d/one"], ["b", null, ["丙", "https://example.com/"], "b/d"]]);
  // The goal's own latest is that workbench's two: once is enough. Another two with no name are a view of their own.
  visited("a", null);
  assert.deepEqual(seen().map(([id, name]) => [id, name]), [["a", "推导"], ["b", null]]);
  put("zirma.desk.a/now", { left: "丙", right: "没有了", use: "left", last: ["丙", "没有了"] });
  assert.deepEqual(seen()[0], ["a", null, ["丙"], "a/d"], "what is no longer there is left out");
  put("zirma.desk.b/now", { left: "没有了", right: null, use: "left", last: ["没有了", null] });
  assert.deepEqual(seen().map(([id, name]) => [id, name]), [["a", null], ["a", "推导"]]);
  put("zirma.desk.b/now", { left: THREAD_ITEM, right: null, use: "left", last: null });
  assert.deepEqual(seen().at(-1), ["b", null, [THREAD_ITEM], "b/d"], "the main thread is a view too");
  assert.equal(recentViews([a, b, c], has, 1).length, 1);
});
