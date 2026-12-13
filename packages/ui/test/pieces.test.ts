/** The small pieces of a thing's desk, in its folder's side (docs/design/workbench.md §16.15, T2): which are folded
 * (pieces.ts), and what the progress row at the side's foot has to say (benchHands.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { progressOf } from "../src/pages/goal/benchHands.ts";
import { folded, keepPieces, NO_PIECES, readPieces, restoredPieces } from "../src/pages/goal/pieces.ts";

test("a piece folds to a line by its key, and what is kept on the device is read back carefully", () => {
  const one = folded(NO_PIECES, "links", true);
  assert.deepEqual(one.shut, ["links"]);
  assert.equal(folded(one, "links", true), one, "already folded");
  assert.deepEqual(folded(folded(one, "note\npage: 速记", true), "links", false).shut, ["note\npage: 速记"]);
  assert.equal(folded(NO_PIECES, "links", false), NO_PIECES);
  // Nothing kept, or not what was kept.
  assert.deepEqual(restoredPieces(undefined), NO_PIECES);
  assert.deepEqual(restoredPieces("x"), NO_PIECES);
  // What an earlier version kept besides (its column put away or kept wide) is let go.
  assert.deepEqual(restoredPieces({ away: true, wide: 1, shut: ["a", 3, "a", "", "b"] }), { shut: ["a", "b"] });
  assert.equal(restoredPieces({ shut: Array.from({ length: 40 }, (_, n) => `k${n}`) }).shut.length, 24);

  const kept = new Map<string, string>();
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } });
  try {
    assert.deepEqual(readPieces("g1"), NO_PIECES);
    keepPieces("g1", { shut: ["links"] });
    assert.deepEqual(readPieces("g1"), { shut: ["links"] });
    assert.deepEqual(readPieces("g2"), NO_PIECES, "each thing has its own");
    assert.equal(kept.has("zirma.desk.g1"), false, "apart from what is out on the desk");
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had); else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test("the progress row says only what is known: to-dos finished this week, days to a deadline", () => {
  assert.deepEqual(progressOf(2, "2027-03-02", "2026-12-12"), { week: 2, left: 80 });
  assert.deepEqual(progressOf(0, "2026-12-12", "2026-12-12"), { week: 0, left: 0 });
  assert.deepEqual(progressOf(1, "2026-12-10", "2026-12-12"), { week: 1, left: -2 }, "past its day");
  assert.deepEqual(progressOf(3, null, "2026-12-12"), { week: 3, left: null }, "no deadline: only what was done");
  // Nothing true to say: no row.
  assert.equal(progressOf(0, null, "2026-12-12"), null, "no deadline and nothing finished this week");
  assert.equal(progressOf(null, "2027-03-02", "2026-12-12"), null, "not read yet");
});
