import assert from "node:assert/strict";
import { test } from "node:test";
import { changedRuns, mergeBlocks, type Taken } from "../src/pages/note/merge.ts";

/** The merged page's blocks, as words. */
const merged = (base: string[], mine: string[], theirs: string[]) => {
  const taken = mergeBlocks(base, mine, theirs);
  return taken && taken.map((one: Taken) => (one.side === "mine" ? mine : theirs)[one.at]);
};

test("changes to different blocks are both kept, in place", () => {
  const base = ["# Title", "", "one", "", "two", "", "three"];
  assert.deepEqual(merged(base, ["# Title", "", "one!", "", "two", "", "three"], ["# Title", "", "one", "", "two", "", "three?"]),
    ["# Title", "", "one!", "", "two", "", "three?"]);
  // Next to each other: still two different blocks.
  assert.deepEqual(merged(base, ["# Title", "", "one!", "", "two", "", "three"], ["# Title", "", "one", "", "two?", "", "three"]),
    ["# Title", "", "one!", "", "two?", "", "three"]);
});

test("blocks added or taken away on one side go in; the same change on both sides goes in once", () => {
  const base = ["a", "b", "c"];
  assert.deepEqual(merged(base, ["a", "b", "c", "mine at the end"], ["new at the top", "a", "b", "c"]), ["new at the top", "a", "b", "c", "mine at the end"]);
  assert.deepEqual(merged(base, ["a", "c"], ["a", "b", "c", "d"]), ["a", "c", "d"]);
  assert.deepEqual(merged(base, ["a", "B", "c"], ["a", "B", "c"]), ["a", "B", "c"]);
  // Two blocks side by side, one changed on each side.
  assert.deepEqual(merged(base, ["A", "b", "c"], ["a", "B", "c"]), ["A", "B", "c"]);
  assert.deepEqual(merged(base, base, base), base);
});

test("the same block changed differently, or different blocks put in one place, is not merged", () => {
  const base = ["a", "b", "c"];
  assert.equal(merged(base, ["a", "b mine", "c"], ["a", "b theirs", "c"]), null);
  assert.equal(merged(base, ["a", "mine", "b", "c"], ["a", "theirs", "b", "c"]), null);
  // One side changed a block the other took away.
  assert.equal(merged(base, ["a", "b mine", "c"], ["a", "c"]), null);
});

test("the runs that differ come last first, each with what replaces it", () => {
  assert.deepEqual(changedRuns(["a", "b", "c", "d"], ["a", "B", "c", "d", "e"]), [
    { from: 4, to: 4, withFrom: 4, withTo: 5 },
    { from: 1, to: 2, withFrom: 1, withTo: 2 },
  ]);
  assert.deepEqual(changedRuns(["a"], ["a"]), []);
});
