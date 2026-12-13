/** How two sheets side by side share a desk's middle (docs/design/workbench.md §16.16, split.ts): what a pair is given,
 * where a dragged seam settles, and what is kept on the device. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { bounds, EVEN, keepShare, LEAST_SHEET, readShare, restoredShare, settle, shareFor, WEB_SHARE } from "../src/pages/goal/split.ts";

test("a web page beside a page is the bigger one, on whichever side it stands; two of a kind share evenly", () => {
  assert.equal(shareFor("page", "page"), EVEN);
  assert.equal(shareFor("web", "web"), EVEN);
  assert.equal(shareFor("web", "page"), WEB_SHARE);
  assert.ok(Math.abs(shareFor("page", "web") - (1 - WEB_SHARE)) < 1e-9);
  assert.ok(WEB_SHARE > EVEN);
});

test("a dragged seam is drawn onto a third, the half and two thirds, and leaves each sheet room to be read", () => {
  const room = 1200;
  assert.equal(settle(0.5 + 10 / room, room), 0.5, "10px from the half: onto it");
  assert.equal(settle(1 / 3 - 12 / room, room), 1 / 3);
  assert.equal(settle(2 / 3 + 13 / room, room), 2 / 3);
  assert.equal(settle(0.42, room), 0.42, "far from a snap: where it was let go");
  const [low, high] = bounds(room);
  assert.equal(low, LEAST_SHEET / room);
  assert.equal(settle(0.05, room), low, "no narrower than a sheet may be");
  assert.equal(settle(0.99, room), high);
  // A narrow room: the thirds are out of bounds, so the seam is not drawn onto them, and stays inside.
  assert.equal(settle(0.3, 720), LEAST_SHEET / 720);
  // Too narrow for two at their least: even.
  assert.deepEqual(bounds(500), [0.5, 0.5]);
  assert.equal(settle(Number.NaN, room), 0.5);
});

test("where the seam was left is kept for each desk, read back carefully, and set back by forgetting it", () => {
  const kept = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key), clear: () => kept.clear(), key: () => null, length: 0,
  } as Storage;
  assert.equal(readShare("g1"), null);
  keepShare("g1", 2 / 3);
  assert.equal(readShare("g1"), 0.667);
  assert.equal(readShare("g2"), null, "one place a desk");
  keepShare("g1", null);
  assert.equal(readShare("g1"), null);
  for (const odd of [0, 1, -0.2, 1.4, "0.5", null, {}, Number.POSITIVE_INFINITY]) assert.equal(restoredShare(odd), null, String(odd));
});
