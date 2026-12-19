import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { lookCall } from "../src/looking.ts";

test("a looking tool becomes a look at an absolute path, from the project in a session and the engine's folder otherwise", () => {
  const places = { root: "/work/shop", cwd: "/data/engine" };
  assert.deepEqual(lookCall("read", { path: "src/app.ts" }, places), { kind: "look", how: "read", path: join("/work/shop", "src", "app.ts") });
  assert.deepEqual(lookCall("ls", {}, places), { kind: "look", how: "list", path: "/work/shop" }, "no path: the project itself");
  assert.deepEqual(lookCall("grep", { pattern: "checkout", path: "/work/shop" }, places), { kind: "look", how: "search", path: "/work/shop", pattern: "checkout" });
  assert.deepEqual(lookCall("find", { path: "../other" }, places), { kind: "look", how: "find", path: "/work/other" }, "the core decides about `..`");
  assert.deepEqual(lookCall("read", { path: "notes.txt" }, { root: null, cwd: "/data/engine" }), { kind: "look", how: "read", path: "/data/engine/notes.txt" });
});
