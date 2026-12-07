import assert from "node:assert/strict";
import test from "node:test";
import { hintPicker } from "../src/shell/pagePick.ts";

const hints = ["ask", "pages", "shorter", "drop"];

test("the panel's example stays while the same page is open, even as the offer is made again", () => {
  const pick = hintPicker();
  const first = pick(hints, "a");
  // A keystroke, a save or a reload makes a new offer with a new (equal) list: the example stays.
  for (let i = 0; i < 5; i++) assert.equal(pick([...hints], "a"), first);
});

test("the next example shows when another page is opened", () => {
  const pick = hintPicker();
  assert.equal(pick(hints, "a"), "ask");
  assert.equal(pick(hints, "b"), "pages");
  assert.equal(pick(hints, "b"), "pages");
  assert.equal(pick(hints, null), "shorter");
  assert.equal(pick(hints, "a"), "drop");
});

test("new words (another language) choose again; no examples show none", () => {
  const pick = hintPicker();
  assert.equal(pick(hints, "a"), "ask");
  assert.equal(pick(["问", "页", "短", "丢"], "a"), "页");
  assert.equal(pick([], "a"), null);
  assert.equal(pick(undefined, "a"), null);
});
