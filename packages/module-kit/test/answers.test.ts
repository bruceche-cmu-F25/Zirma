/** A refusal is thrown, never answered (docs/design/refusals.md 3.1): whoever reads an answer, a device, a proposal
 * or a test, takes it as done. Typed as `{ ok: false }` or `{ error }`, an op's or query's answer does not compile;
 * one that gets past the types fails where it is answered, and nothing of it is kept. A toy module. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptProposal, CORE_MIGRATIONS, listEvents, openProposal, openWorld } from "@zirma/core";
import { applyStep, defineModule, defineOp, defineQuery, invokeOp, Refused, runQuery, Type } from "../src/index.ts";

/** What does not compile: tsc checks this file (tsconfig `include`), and an expected error that is not there fails. */
export const notCompiled = [
  // @ts-expect-error a refusal answered by an op
  defineOp({ name: "toy.no", input: Type.Object({}), run: () => ({ ok: false as const, reason: "no" }) }),
  // @ts-expect-error one of the answers an op may give is a refusal
  defineOp({ name: "toy.maybe", input: Type.Object({ n: Type.Number() }), run: (_world, { n }): { ok: true } | { ok: false; reason: string } => (n ? { ok: true } : { ok: false, reason: "zero" }) }),
  // @ts-expect-error a refusal answered by a query
  defineQuery({ name: "toy.where", input: Type.Object({}), run: () => ({ error: "Nothing there", code: "missing" }) }),
];

const toy = defineModule({
  id: "toy",
  title: "Toy",
  migrations: [{ id: "toy:1", sql: "CREATE TABLE toy_log (seq INTEGER PRIMARY KEY, what TEXT NOT NULL)" }],
  ops: [
    // Written past the types, as a module's `unknown` would be.
    defineOp({
      name: "toy.put",
      input: Type.Object({ what: Type.String() }),
      run: (world, { what }): unknown => {
        world.db.prepare("INSERT INTO toy_log (what) VALUES (?)").run(what);
        return what === "no" ? { ok: false, reason: "no" } : what === "error" ? { error: "Not that", code: "state" } : { ok: true };
      },
    }),
    // Says no the one way, for the reason given.
    defineOp({
      name: "toy.refuse",
      input: Type.Object({ code: Type.Union([Type.Literal("changed"), Type.Literal("conflict"), Type.Literal("missing")]) }),
      run: (_world, { code }) => { throw new Refused(code, `Refused: ${code}`); },
    }),
  ],
  queries: [defineQuery({ name: "toy.look", input: Type.Object({ what: Type.String() }), run: (_world, { what }): unknown => (what === "no" ? { ok: false } : { what }) })],
  tools: [],
});

function setup() {
  const world = openWorld(":memory:", [...CORE_MIGRATIONS, ...toy.migrations]);
  const log = () => world.db.prepare("SELECT what FROM toy_log ORDER BY seq").all().map((row) => row.what as string);
  const commands = () => world.db.prepare("SELECT COUNT(*) AS n FROM core_commands").get()!.n;
  return { world, log, commands };
}

test("an op that answers a refusal fails as the module's mistake, and nothing of it is kept", () => {
  const { world, log, commands } = setup();
  let n = 0;
  const put = (what: string) => invokeOp(world, [toy], { op: "toy.put", requestId: `r${++n}`, input: { what } }).result;
  assert.deepEqual(put("ball"), { ok: true });
  const before = { commands: commands(), events: listEvents(world).events.length };
  for (const what of ["no", "error"]) {
    assert.throws(() => put(what), /toy\.put answered a refusal; it throws Refused instead/);
  }
  assert.deepEqual(log(), ["ball"], "what it wrote is rolled back");
  assert.deepEqual({ commands: commands(), events: listEvents(world).events.length }, before, "no command and no event");
});

test("a query that answers a refusal fails too", () => {
  const { world } = setup();
  assert.deepEqual(runQuery([toy], world, "toy.look", { what: "kite" }), { what: "kite" });
  assert.throws(() => runQuery([toy], world, "toy.look", { what: "no" }), /toy\.look answered a refusal/);
});

test("a yes whose step answers a refusal fails as a whole, never as done", () => {
  const { world, log } = setup();
  const proposal = openProposal(world, { title: "Toys", summary: "", steps: [{ op: "toy.put", input: { what: "ball" }, preview: "ball" }, { op: "toy.put", input: { what: "no" }, preview: "no" }] });
  const result = acceptProposal(world, proposal.id, (step) => { applyStep(world, [toy], step); });
  assert.equal(result.state, "failed");
  assert.deepEqual(log(), []);
});

test("a yes a step was refused in: stale when what it touches changed under it, else failed, its reason kept", () => {
  const { world, log } = setup();
  const yes = (code: string) => acceptProposal(world, openProposal(world, { title: "Toys", summary: "", steps: [
    { op: "toy.put", input: { what: "ball" }, preview: "ball" }, { op: "toy.refuse", input: { code }, preview: code },
  ] }).id, (step) => { applyStep(world, [toy], step); });
  for (const code of ["changed", "conflict"]) {
    const result = yes(code);
    assert.equal(result.state, "stale", code);
    assert.deepEqual(result.outcome, { error: `Refused: ${code}`, code });
  }
  const gone = yes("missing");
  assert.equal(gone.state, "failed");
  assert.deepEqual(gone.outcome, { error: "Refused: missing", code: "missing" });
  assert.deepEqual(log(), [], "nothing of any of them is kept");
});
