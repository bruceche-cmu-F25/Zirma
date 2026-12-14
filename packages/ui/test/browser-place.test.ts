/** Where the Mac app's browser pane may be laid when something of the page is over its place
 * (docs/design/dev-terminal-browser.md §5): it gives up the strip a thing over one edge takes, and goes away when too
 * little is left. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { roomFor } from "../src/shell/browserPlace.ts";

const place = { x: 100, y: 100, width: 600, height: 500 };

test("nothing over its place: the pane has all of it", () => {
  assert.deepEqual(roomFor(place, []), place);
  // Something elsewhere on the page is no matter.
  assert.deepEqual(roomFor(place, [{ x: 0, y: 0, width: 90, height: 90 }, { x: 710, y: 100, width: 50, height: 50 }]), place);
});

test("a thing over one edge: the pane gives up that strip, and a little more", () => {
  // Zirma's answer rising over the bottom of the place.
  assert.deepEqual(roomFor(place, [{ x: 150, y: 520, width: 400, height: 120 }]), { x: 100, y: 100, width: 600, height: 414 });
  // A menu hanging from the top.
  assert.deepEqual(roomFor(place, [{ x: 500, y: 60, width: 220, height: 160 }]), { x: 100, y: 226, width: 600, height: 374 });
  // A small piece shown beside the rail, over the right side.
  assert.deepEqual(roomFor(place, [{ x: 560, y: 80, width: 300, height: 600 }]), { x: 100, y: 100, width: 454, height: 500 });
});

test("too little left, or a thing in the middle of it: the pane goes away", () => {
  assert.equal(roomFor(place, [{ x: 120, y: 120, width: 560, height: 460 }]), null);
  assert.equal(roomFor(place, [{ x: 0, y: 180, width: 800, height: 380 }]), null);
  assert.equal(roomFor({ x: 0, y: 0, width: 100, height: 400 }, []), null, "a place too small to show a page in");
});
