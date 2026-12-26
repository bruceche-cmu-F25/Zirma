/** A workbench's address, and which workbenches were open lately on this device. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { itemAddress, goalPlace } from "../src/modules.ts";
import { recentBenches, visited } from "../src/pages/goal/benches.ts";

function storage(t: TestContext) {
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => map.set(k, v), removeItem: (k: string) => map.delete(k) } });
  t.after(() => Reflect.deleteProperty(globalThis, "localStorage"));
}

test("a workbench's address round trips a page, an anchor, a web page, a conversation and nothing", () => {
  for (const item of [null, "folder/test#item", "outside/sub", "https://example.org/p/q?q=a#b", "talk:abc"]) {
    const goal = { id: "g", folder: "folder" };
    assert.deepEqual(goalPlace(itemAddress(goal, item, "a-1")), { ...goalPlace(itemAddress(goal, item)), benchId: "a-1" });
  }
});

test("the ones open lately, the latest first and each once", (t) => {
  storage(t);
  visited("g", null); visited("g", "a"); visited("h", null); visited("g", null);
  assert.deepEqual(recentBenches(), [{ goal: "g", id: null }, { goal: "h", id: null }, { goal: "g", id: "a" }]);
  for (let i = 0; i < 40; i++) visited(`g${i}`, null);
  assert.equal(recentBenches().length, 24);
});
