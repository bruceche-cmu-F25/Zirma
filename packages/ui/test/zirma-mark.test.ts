import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** Zirma's small mark (shell/icons.tsx, `zirma`), read from the source: the icons are drawn with JSX, which a test
 * cannot import. */
const ICONS = readFileSync(fileURLToPath(new URL("../src/shell/icons.tsx", import.meta.url)), "utf8");
const path = /^\s*zirma: "([^"]+)",$/m.exec(ICONS)?.[1] ?? "";
/** The points of each stroke, in the order they are drawn. */
const strokes = path.split("M").filter(Boolean).map((stroke) => {
  const numbers = stroke.replace("Z", "").trim().split(/\s+/).map(Number);
  return numbers.flatMap((x, i) => (i % 2 === 0 ? [[x, numbers[i + 1]] as const] : []));
});

test("Zirma's mark is a slanted diamond of straight lines, not the star it was", () => {
  assert.ok(path, "icons.tsx has a zirma path");
  // The four-pointed star was all curves (docs/design/style.md names it as a shape to avoid).
  assert.match(path, /^[MZ\d. ]+$/, "only moves and straight lines");
  const [outer, inner, ...joins] = strokes;
  assert.equal(outer.length, 4, "the outer diamond");
  assert.equal(inner.length, 4, "the small one inside");
  assert.equal(joins.length, 4, "an edge from each corner to the one inside");
  // Leaning up to the right, as the figure does about 36° into its turn: the top corner is right of the bottom one.
  const top = outer.reduce((a, b) => (b[1] < a[1] ? b : a)), bottom = outer.reduce((a, b) => (b[1] > a[1] ? b : a));
  assert.ok(top[0] > bottom[0] + 1, "the top corner stands to the right of the bottom corner");
  for (const [x, y] of strokes.flat()) assert.ok(x >= 1.5 && x <= 18.5 && y >= 1.5 && y <= 18.5, `(${x}, ${y}) is inside the 20 × 20 grid`);
  joins.forEach((join, i) => {
    assert.deepEqual(join[0], outer[i], "a join starts at a corner of the outer diamond");
    assert.deepEqual(join[1], inner[i], "and ends at the same corner of the inner one");
  });
});
