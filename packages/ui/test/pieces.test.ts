/** The small pieces beside the work on a thing's desk (docs/design/workbench.md §16.5; D3): how their column stands
 * (pieces.ts), and what its progress row has to say (benchHands.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { progressOf } from "../src/pages/goal/benchHands.ts";
import { columnAs, folded, keepPieces, NO_PIECES, RAIL_UNDER, readPieces, restoredPieces, settled, turned, type Pieces } from "../src/pages/goal/pieces.ts";

const WIDE = { two: false, narrow: false }, TWO = { two: true, narrow: false }, NARROW = { two: false, narrow: true }, NARROW_TWO = { two: true, narrow: true };

test("the column is wide beside one thing, a rail beside two or on a narrow desk, and can be kept wide or put away", () => {
  assert.equal(RAIL_UNDER, 1000);
  assert.deepEqual([columnAs(NO_PIECES, WIDE), columnAs(NO_PIECES, TWO), columnAs(NO_PIECES, NARROW), columnAs(NO_PIECES, NARROW_TWO)], ["full", "rail", "rail", "rail"]);
  // Kept wide: beside two things it stays wide; a narrow desk has the rail all the same.
  const wide: Pieces = { ...NO_PIECES, wide: true };
  assert.deepEqual([columnAs(wide, TWO), columnAs(wide, NARROW_TWO), columnAs(wide, NARROW)], ["full", "rail", "rail"]);
  // Put away, whatever the desk.
  const away: Pieces = { ...NO_PIECES, away: true, wide: true };
  for (const room of [WIDE, TWO, NARROW, NARROW_TWO]) assert.equal(columnAs(away, room), "away");
});

test("one button: a rail beside two things is kept wide, a wide column is put away, one put away comes back", () => {
  // Beside two things: the rail, kept wide, put away, back (wide, as it was kept).
  let pieces = turned(NO_PIECES, TWO);
  assert.deepEqual([pieces, columnAs(pieces, TWO)], [{ away: false, wide: true, shut: [] }, "full"]);
  pieces = turned(pieces, TWO);
  assert.equal(columnAs(pieces, TWO), "away");
  pieces = turned(pieces, TWO);
  assert.equal(columnAs(pieces, TWO), "full");
  // Beside one thing: wide, put away, back.
  assert.deepEqual([columnAs(turned(NO_PIECES, WIDE), WIDE), columnAs(turned(turned(NO_PIECES, WIDE), WIDE), WIDE)], ["away", "full"]);
  // A narrow desk cannot have it wide: the rail is put away, and comes back as the rail.
  const gone = turned(NO_PIECES, NARROW_TWO);
  assert.deepEqual([gone.wide, columnAs(gone, NARROW_TWO), columnAs(turned(gone, NARROW_TWO), NARROW_TWO)], [false, "away", "rail"]);
});

test("back to one thing in the middle, the column is wide by itself, and gives way again the next time", () => {
  const kept = turned(NO_PIECES, TWO);
  assert.equal(settled(kept, true), kept, "still two: it stays kept wide");
  const one = settled(kept, false);
  assert.deepEqual([one.wide, columnAs(one, WIDE), columnAs(one, TWO)], [false, "full", "rail"]);
  assert.equal(settled(NO_PIECES, false), NO_PIECES, "nothing to let go");
  // Put away, it stays away.
  assert.equal(columnAs(settled({ ...kept, away: true }, false), WIDE), "away");
});

test("a piece folds to a line by its key, and what is kept on the device is read back carefully", () => {
  const one = folded(NO_PIECES, "links", true);
  assert.deepEqual(one.shut, ["links"]);
  assert.equal(folded(one, "links", true), one, "already folded");
  assert.deepEqual(folded(folded(one, "note\npage: 速记", true), "links", false).shut, ["note\npage: 速记"]);
  assert.equal(folded(NO_PIECES, "links", false), NO_PIECES);
  // Nothing kept, or not what was kept.
  assert.deepEqual(restoredPieces(undefined), NO_PIECES);
  assert.deepEqual(restoredPieces("x"), NO_PIECES);
  assert.deepEqual(restoredPieces({ away: "yes", wide: 1, shut: ["a", 3, "a", "", "b"] }), { away: false, wide: false, shut: ["a", "b"] });
  assert.equal(restoredPieces({ shut: Array.from({ length: 40 }, (_, n) => `k${n}`) }).shut.length, 24);

  const kept = new Map<string, string>();
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } });
  try {
    assert.deepEqual(readPieces("g1"), NO_PIECES);
    keepPieces("g1", { away: true, wide: false, shut: ["links"] });
    assert.deepEqual(readPieces("g1"), { away: true, wide: false, shut: ["links"] });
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
