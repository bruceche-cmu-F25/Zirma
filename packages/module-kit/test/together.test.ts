/** Steps of one yes that go in together (`ModuleOp.together`, docs/design/notes-seams.md §3.4): grouped by operation
 * and key, each group carried out once when its first step comes up, the other steps one by one in their place, and
 * the whole yes rolled back when any of it fails. A toy module that writes what it was asked to a table. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptProposal, CORE_MIGRATIONS, openProposal, openWorld, type ProposalStep, type World } from "@zirma/core";
import { applyStep, defineModule, defineOp, Refused, Type } from "../src/index.ts";

const toy = defineModule({
  id: "toy",
  title: "Toy",
  migrations: [{ id: "toy:1", sql: "CREATE TABLE toy_log (seq INTEGER PRIMARY KEY, what TEXT NOT NULL)" }],
  ops: [
    defineOp({
      // Things put on a shelf: several of one yes on one shelf are one write of it.
      name: "toy.put",
      input: Type.Object({ shelf: Type.String(), thing: Type.String() }),
      together: {
        key: (input) => input.shelf,
        run: (world, inputs) => write(world, `${inputs[0].shelf}: ${inputs.map((input) => input.thing).join(" + ")}`, inputs.some((input) => input.thing === "broken")),
      },
      run: (world, input) => write(world, `alone ${input.shelf}: ${input.thing}`, input.thing === "broken"),
    }),
    defineOp({
      name: "toy.say",
      input: Type.Object({ word: Type.String() }),
      run: (world, input) => write(world, `said ${input.word}`, false),
    }),
  ],
  tools: [],
});

function write(world: World, what: string, fails: boolean) {
  world.db.prepare("INSERT INTO toy_log (what) VALUES (?)").run(what);
  if (fails) throw new Refused("state", `cannot: ${what}`);
  return { ok: true as const };
}

function setup() {
  const world = openWorld(":memory:", [...CORE_MIGRATIONS, ...toy.migrations]);
  const log = () => world.db.prepare("SELECT what FROM toy_log ORDER BY seq").all().map((row) => row.what as string);
  const yes = (steps: ProposalStep[], drop?: number[]) =>
    acceptProposal(world, openProposal(world, { title: "Toys", summary: "", steps }).id, (step) => { applyStep(world, [toy], step); }, { drop });
  return { world, log, yes };
}

const put = (shelf: string, thing: string): ProposalStep => ({ op: "toy.put", input: { shelf, thing }, preview: thing });
const say = (word: string): ProposalStep => ({ op: "toy.say", input: { word }, preview: word });

test("steps that go in together run once per group, when its first step comes up; the others run in their place", () => {
  const { log, yes } = setup();
  assert.equal(yes([put("top", "ball"), say("hi"), put("low", "kite"), put("top", "yoyo"), say("bye")]).state, "executed");
  assert.deepEqual(log(), ["top: ball + yoyo", "said hi", "low: kite", "said bye"]);
});

test("a step left out is no part of its group, even the first", () => {
  const { log, yes } = setup();
  assert.equal(yes([put("top", "ball"), say("hi"), put("top", "kite"), put("top", "yoyo")], [0, 3]).state, "executed");
  assert.deepEqual(log(), ["said hi", "top: kite"]);
});

test("a group that fails takes the whole yes back, the steps before it too", () => {
  const { log, yes } = setup();
  const result = yes([put("top", "ball"), say("hi"), put("low", "broken"), put("low", "kite")]);
  assert.equal(result.state, "failed");
  // Why it was refused is kept with the yes, for the page to say (docs/design/refusals.md R5).
  assert.deepEqual(result.outcome, { error: "cannot: low: broken + kite", code: "state" });
  assert.deepEqual(log(), []);
});

test("outside a yes, a step runs by itself", () => {
  const { world, log } = setup();
  world.tx(() => applyStep(world, [toy], put("top", "ball")));
  assert.deepEqual(log(), ["alone top: ball"]);
});
