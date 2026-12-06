import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { CORE_MIGRATIONS, dropParts, eventsAbout, listEvents, openWorld, PartError, partsOf, setWhole, wholeOf, wholesOf, type World } from "../src/index.ts";

function open(t: TestContext): World {
  const world = openWorld(":memory:", CORE_MIGRATIONS);
  t.after(() => world.close());
  return world;
}
const START = Date.UTC(2026, 11, 5, 9, 0, 0);
const parts = (world: World, whole: string, module?: string) => partsOf(world, whole, module).map((one) => one.part);

test("a thing is part of at most one whole; putting it on another moves it", (t) => {
  const world = open(t);
  assert.equal(setWhole(world, "todo:a", "goal:ml", START), true);
  assert.equal(setWhole(world, "todo:b", "goal:ml", START + 1000), true);
  assert.equal(setWhole(world, "automation:scan", "goal:job", START + 2000), true);
  assert.equal(wholeOf(world, "todo:a"), "goal:ml");
  assert.equal(wholeOf(world, "todo:none"), null);
  assert.deepEqual(parts(world, "goal:ml"), ["todo:a", "todo:b"], "in the order they were put there");

  assert.equal(setWhole(world, "todo:a", "goal:job", START + 3000), true);
  assert.deepEqual(parts(world, "goal:ml"), ["todo:b"]);
  assert.deepEqual(parts(world, "goal:job"), ["automation:scan", "todo:a"]);
  assert.deepEqual(parts(world, "goal:job", "todo"), ["todo:a"], "one module's things only");
  assert.deepEqual([...wholesOf(world, ["todo:a", "todo:b", "todo:none", "todo:a"])], [["todo:a", "goal:job"], ["todo:b", "goal:ml"]]);
});

test("taking a thing off, and saying the same thing twice, are recorded once each", (t) => {
  const world = open(t);
  setWhole(world, "todo:a", "goal:ml", START);
  assert.equal(setWhole(world, "todo:a", "goal:ml", START + 1000), false, "already there");
  setWhole(world, "todo:a", "goal:job", START + 2000);
  assert.equal(setWhole(world, "todo:a", null, START + 3000), true);
  assert.equal(setWhole(world, "todo:a", null, START + 4000), false, "already off");
  assert.equal(wholeOf(world, "todo:a"), null);

  const events = listEvents(world, { subject: "todo:a" }).events;
  assert.deepEqual(events.map((event) => [event.kind, event.subject, event.payload]), [
    ["part.put", "todo:a", { whole: "goal:ml" }],
    ["part.put", "todo:a", { whole: "goal:job", from: "goal:ml" }],
    ["part.taken", "todo:a", { from: "goal:job" }],
  ]);
});

test("a thing that is gone is part of nothing, and nothing is part of it", (t) => {
  const world = open(t);
  setWhole(world, "todo:a", "goal:ml", START);
  setWhole(world, "todo:b", "goal:ml", START);
  setWhole(world, "todo:c", "goal:job", START);
  dropParts(world, "todo:a");
  assert.deepEqual(parts(world, "goal:ml"), ["todo:b"]);
  dropParts(world, "goal:ml");
  assert.equal(wholeOf(world, "todo:b"), null);
  assert.deepEqual(parts(world, "goal:job"), ["todo:c"], "another goal's parts stay");
});

test("only refs go in, and nothing is part of itself", (t) => {
  const world = open(t);
  assert.throws(() => setWhole(world, "todo", "goal:ml"), PartError);
  assert.throws(() => setWhole(world, "todo:a", "the goal"), PartError);
  assert.throws(() => setWhole(world, "goal:ml", "goal:ml"), PartError);
  assert.throws(() => wholeOf(world, ""), PartError);
  assert.deepEqual(partsOf(world, "goal:ml"), []);
});

test("what happened to some things since a point in the log: by ref, or by how a ref begins", (t) => {
  const world = open(t);
  setWhole(world, "todo:a", "goal:ml", START);
  const mark = listEvents(world).cursor;
  setWhole(world, "todo:b", "goal:ml", START + 1000);
  setWhole(world, "note:Goals/ML/Chapter 3", "goal:ml", START + 2000);
  setWhole(world, "note:Goals/Other/Page", "goal:job", START + 3000);
  setWhole(world, "todo:a", null, START + 4000);

  const about = (query: Parameters<typeof eventsAbout>[1]) => eventsAbout(world, query).map((event) => `${event.kind} ${event.subject}`);
  assert.deepEqual(about({ after: mark, subjects: ["todo:a", "todo:b"] }), ["part.put todo:b", "part.taken todo:a"], "only what came after the mark, oldest first");
  assert.deepEqual(about({ after: 0, prefixes: ["note:Goals/ML/"] }), ["part.put note:Goals/ML/Chapter 3"]);
  assert.deepEqual(about({ after: mark, subjects: ["todo:b"], prefixes: ["note:Goals/"] }), ["part.put todo:b", "part.put note:Goals/ML/Chapter 3", "part.put note:Goals/Other/Page"]);
  assert.deepEqual(about({ after: 0 }), [], "asked about nothing");
});
