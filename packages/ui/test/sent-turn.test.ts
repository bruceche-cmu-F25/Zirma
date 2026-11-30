import assert from "node:assert/strict";
import test from "node:test";
import { dropSent, handSent, handedSent, landed } from "../src/conversation/sentTurn.ts";

test("a new conversation's first message is handed to its page and stays until dropped", () => {
  const turn = { goal: "what is worth buying", files: [], runId: "r1" };
  assert.equal(handedSent(null), null);
  assert.equal(handedSent("c1"), null);
  handSent("c1", turn);
  assert.deepEqual(handedSent("c1"), turn);
  assert.deepEqual(handedSent("c1"), turn, "reading it does not take it: a page opened twice shows it too");
  dropSent("c1");
  assert.equal(handedSent("c1"), null);
});

test("the stand-in stays until its own run has loaded", () => {
  assert.equal(landed({ goal: "hi", files: [], runId: null }, ["r1"]), false, "still on its way");
  assert.equal(landed({ goal: "hi", files: [], runId: "r2" }, ["r1"]), false, "an earlier turn is not it");
  assert.equal(landed({ goal: "hi", files: [], runId: "r2" }, ["r1", "r2"]), true);
});
