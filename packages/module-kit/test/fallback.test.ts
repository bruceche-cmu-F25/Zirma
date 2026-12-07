import assert from "node:assert/strict";
import { test } from "node:test";
import { logFailure, orElse } from "../src/index.ts";

test("a part that fails gives its fallback and says why in the log", () => {
  const said: string[] = [];
  const log = (message: string) => said.push(message);
  assert.deepEqual(orElse("notes: suggestions", () => { throw new Error("index is busy"); }, [], log), []);
  assert.equal(orElse("notes: suggestions", () => [1], [], log)[0], 1);
  assert.deepEqual(said, ["notes: suggestions: index is busy"]);
});

test("a promise that fails gives null and says why in the log", async () => {
  const said: string[] = [];
  assert.equal(await Promise.reject(new Error("not a PDF")).catch(logFailure("notes: read a file", (message) => said.push(message))), null);
  assert.equal(await Promise.reject("gone").catch(logFailure("notes: read a file", (message) => said.push(message))), null);
  assert.deepEqual(said, ["notes: read a file: not a PDF", "notes: read a file: gone"]);
});
