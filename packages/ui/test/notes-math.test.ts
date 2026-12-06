/** Which pieces of a page are formulas to draw (math.ts): a block that is only `$$…$$`, a piece `$…$` in a line.
 * Anything else kept as written stays as written. */
import assert from "node:assert/strict";
import { test } from "node:test";

(globalThis as { window?: unknown }).window ??= {};
const { blockMath, inlineMath } = await import("../src/pages/note/math.ts");

test("a block that is only a formula is drawn; other blocks kept as written are not", () => {
  assert.equal(blockMath("$$\n\\frac{a}{b}\n$$"), "\\frac{a}{b}");
  assert.equal(blockMath("  $$E = mc^2$$  "), "E = mc^2");
  assert.equal(blockMath("$$\n$$"), null, "an empty formula is left as written");
  assert.equal(blockMath("<div>html</div>"), null);
  assert.equal(blockMath("$$a$$ and more"), null);
  assert.equal(blockMath("[^1]: a footnote with $$x$$"), null);
});

test("a piece $…$ in a line is a formula; $$…$$ in a line is one on its own line", () => {
  assert.deepEqual(inlineMath("$x^2$"), { tex: "x^2", display: false });
  assert.deepEqual(inlineMath("$$\\sum_i x_i$$"), { tex: "\\sum_i x_i", display: true });
  assert.equal(inlineMath("%%a comment%%"), null);
  assert.equal(inlineMath("$ $"), null);
  assert.equal(inlineMath("<br>"), null);
});
