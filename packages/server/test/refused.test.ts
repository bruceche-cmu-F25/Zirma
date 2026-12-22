/** How a module says no from an operation or a query (docs/design/refusals.md §3.2, §3.4): it throws `Refused`, the
 * device gets a 4xx with the reason, and nothing of it stays, not even the command's record, so the same request
 * asked again is decided again. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { defineModule, defineOp, recordDomainEvent, Refused, Type, type ZirmaModule } from "@zirma/module-kit";
import { createHttpServer, openHome } from "../src/index.ts";

test("an operation or a query that says no: a 4xx with its reason, nothing kept, and asked again it is decided again", async (t) => {
  const shelf = { open: false };
  const demo: ZirmaModule = defineModule({
    id: "demo", title: "demo", migrations: [], tools: [],
    ops: [defineOp({
      name: "demo.take", input: Type.Object({ id: Type.String() }),
      run(world, input) {
        // Written first, then refused: the refusal takes it back with it.
        recordDomainEvent(world, { kind: "demo.tried", subject: `demo:${input.id}`, payload: {} });
        if (!shelf.open) throw new Refused("state", "The shelf is shut", { id: input.id });
        return { took: input.id };
      },
    })],
    queries: [{ name: "demo.look", input: Type.Object({}), run: () => { throw new Refused("missing", "Nothing there"); } }],
  });
  const dataDir = mkdtempSync(join(tmpdir(), "zirma-refused-"));
  const home = openHome({ dataDir, engine: { submit: async () => ({ reply: "" }) }, modules: [demo], verifySnapshots: false });
  const server = createHttpServer(home, { port: 0, uiDir: "/nonexistent" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); home.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown) => {
    const answer = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return [answer.status, await answer.json()];
  };
  const kept = (sql: string) => home.world.db.prepare(sql).get()!.n as number;

  assert.deepEqual(await post("/api/ops/demo.take", { requestId: "take-1", input: { id: "a" } }), [409, { error: "The shelf is shut", code: "state", detail: { id: "a" } }]);
  assert.equal(kept("SELECT COUNT(*) AS n FROM core_commands WHERE request_id = 'take-1'"), 0, "not recorded as done");
  assert.equal(kept("SELECT COUNT(*) AS n FROM core_events WHERE kind = 'demo.tried'"), 0, "what it wrote went back with it");

  shelf.open = true;
  assert.deepEqual(await post("/api/ops/demo.take", { requestId: "take-1", input: { id: "a" } }), [200, { result: { took: "a" }, replayed: false }]);

  assert.deepEqual(await post("/api/queries/demo.look", { input: {} }), [404, { error: "Nothing there", code: "missing" }]);
});
