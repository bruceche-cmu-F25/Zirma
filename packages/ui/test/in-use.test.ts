/** Where the user is working (shell/inUse.ts): what comes up on its own keeps out of the pointer's reach and off the
 * caret's line. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { NEAR, TOUCH_MS, used } from "../src/shell/inUse.ts";

const box = { left: 400, top: 600, right: 700, bottom: 640 };
const mouse = (x: number, y: number) => ({ x, y, at: 0, mouse: true });

test("a place is in use with the pointer in it or within reach of it", () => {
  const by = (pointer: ReturnType<typeof mouse> | null) => ({ pointer, caret: null, now: 60_000 });
  assert.equal(used(box, by(null)), false, "no pointer in the window");
  assert.equal(used(box, by(mouse(500, 620))), true, "in it, however long ago the mouse came to rest");
  assert.equal(used(box, by(mouse(500, 600 - NEAR + 1))), true, "the row above it");
  assert.equal(used(box, by(mouse(700 + NEAR - 1, 620))), true, "the button beside it");
  assert.equal(used(box, by(mouse(500, 600 - NEAR - 1))), false, "further up the page");
  assert.equal(used(box, by(mouse(100, 620))), false, "the same row, far to the side");
});

test("a finger's press says where the user is for a while, then no longer", () => {
  const touch = { x: 500, y: 620, at: 10_000, mouse: false };
  assert.equal(used(box, { pointer: touch, caret: null, now: 10_000 + TOUCH_MS - 1 }), true);
  assert.equal(used(box, { pointer: touch, caret: null, now: 10_000 + TOUCH_MS }), false);
});

test("a place is in use with the caret's line in it", () => {
  const by = (caret: typeof box) => ({ pointer: null, caret, now: 0 });
  assert.equal(used(box, by({ left: 380, top: 610, right: 381, bottom: 630 })), false, "a caret just to its left");
  assert.equal(used(box, by({ left: 450, top: 610, right: 451, bottom: 630 })), true, "a caret under it");
  assert.equal(used(box, by({ left: 300, top: 630, right: 900, bottom: 670 })), true, "a field it would lie across");
  assert.equal(used(box, by({ left: 300, top: 640, right: 900, bottom: 680 })), false, "a field just under it");
});
