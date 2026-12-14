/** What a thing's overview says of how far along it is (docs/design/workbench.md §16.17; benchHands.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { daysLeft, progressOf } from "../src/pages/goal/benchHands.ts";

test("the progress card says only what is known: to-dos finished this week, steps of the route done", () => {
  const stages = [{ steps: [{ done: true }, { done: true }, { done: false }] }, { steps: [] }, { steps: [{ done: false }] }];
  assert.deepEqual(progressOf(2, stages), { week: 2, route: { done: 2, all: 4 } });
  assert.deepEqual(progressOf(0, stages), { week: 0, route: { done: 2, all: 4 } }, "a route: the card, though nothing was done this week");
  assert.deepEqual(progressOf(3, []), { week: 3, route: null }, "no route: only what was done");
  assert.deepEqual(progressOf(3, [{ steps: [] }]), { week: 3, route: null }, "stages not laid out yet are no steps");
  // Nothing true to say: no card.
  assert.equal(progressOf(0, []), null, "no route and nothing finished this week");
  assert.equal(progressOf(null, stages), null, "not read yet");
});

test("the days to a thing's deadline, counted from today: none without one, negative once it has passed", () => {
  assert.equal(daysLeft("2027-03-02", "2026-12-12"), 80);
  assert.equal(daysLeft("2026-12-12", "2026-12-12"), 0);
  assert.equal(daysLeft("2026-12-10", "2026-12-12"), -2);
  assert.equal(daysLeft(null, "2026-12-12"), null);
});
