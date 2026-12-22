/** The home node's client is made over whatever it is handed to reach the node (api.ts `createClient`), so the
 * interface's code can be run against a home node that is not there. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Transport } from "../src/api.ts";

// api.ts names this window when it is first read; a test has none.
(globalThis as { window?: unknown }).window ??= {};
const { createClient } = await import("../src/api.ts");

interface Sent { path: string; method: string; body: unknown }
function recording(answers: Array<Response | Error>): { transport: Transport; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    transport: {
      async fetch(path, init) {
        sent.push({ path, method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
        const next = answers.shift() ?? Response.json({});
        if (next instanceof Error) throw next;
        return next;
      },
      events: () => { throw new Error("no stream in this test"); },
    },
  };
}

test("a client sends its commands through the transport it was made over, each write with a request id", async () => {
  const { transport, sent } = recording([Response.json({ result: { id: "t1" } }), Response.json({ result: [1, 2] })]);
  const client = createClient(transport);
  const done = await client.op("todo.add" as never, { title: "买牛奶" });
  assert.deepEqual(done.result, { id: "t1" });
  assert.equal(sent[0].path, "/api/ops/todo.add");
  assert.equal(sent[0].method, "POST");
  const { requestId, input } = sent[0].body as { requestId: string; input: unknown };
  assert.match(requestId, /^.+\..+$/);
  assert.deepEqual(input, { title: "买牛奶" });
  assert.deepEqual(await client.query<number[]>("todo.list", {}), [1, 2]);
  assert.equal(sent[1].path, "/api/queries/todo.list");
});

test("a write that did not get through is sent again as it was, so it cannot happen twice", async () => {
  const { transport, sent } = recording([new TypeError("offline"), Response.json({ result: null })]);
  await createClient(transport).op("todo.add" as never, { title: "x" });
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].body, sent[1].body, "the same request id both times");
});

test("what the home node refuses comes back as its own words and code", async () => {
  const { transport } = recording([Response.json({ error: "Not paired", code: "unpaired" }, { status: 401 })]);
  await assert.rejects(createClient(transport).state(), (error: Error & { status?: number; code?: string }) => error.message === "Not paired" && error.status === 401 && error.code === "unpaired");
});

test("two clients do not share a transport", async () => {
  const a = recording([]), b = recording([]);
  await createClient(a.transport).query("x", {});
  assert.equal(a.sent.length, 1);
  assert.equal(b.sent.length, 0);
});

test("a module's own address is sent once, as JSON or a file's bytes, and says no like any other request", async () => {
  const { transport, sent } = recording([
    Response.json({ error: "Not done: changed", code: "changed", detail: { reason: "changed", current: { text: "theirs", fp: "f2" } } }, { status: 409 }),
    Response.json({ error: "No such page" }, { status: 404 }),
    new TypeError("offline"),
    Response.json({ name: "a.png", image: true }, { status: 201 }),
  ]);
  const client = createClient(transport);
  await assert.rejects(client.moduleRoute("/api/notes/save", { id: "p" }), (error: Error & { status?: number; code?: string; detail?: unknown }) =>
    error.status === 409 && error.code === "changed" && JSON.stringify(error.detail) === JSON.stringify({ reason: "changed", current: { text: "theirs", fp: "f2" } }));
  await assert.rejects(client.moduleRoute("/api/notes/save", { id: "p" }), (error: Error & { status?: number }) => error.status === 404 && error.message === "No such page");
  await assert.rejects(client.moduleRoute("/api/notes/save", { id: "p" }), (error: Error & { status?: number }) => error.status === 0);
  assert.equal(sent.length, 3, "a failed sending is not tried again: these carry no request id");
  const file = new Blob(["png"], { type: "image/png" });
  assert.deepEqual(await client.moduleRoute("/api/notes/attach?page=p", file), { status: 201, body: { name: "a.png", image: true } });
  assert.equal(sent[3].method, "POST");
  assert.equal(sent[3].body, undefined, "the bytes as they are, not JSON");
});

test("only an executed proposal reaches a success handler, including when the server answers 200", async () => {
  const seen = { id: "p1", updatedAt: "2026-01-01T00:00:00Z" };
  const states = ["stale", "expired", "failed", "superseded", "open", "declined"];
  const done = { proposal: { ...seen, state: "executed", outcome: { deliveryQueued: true } }, replayed: true };
  const { transport, sent } = recording([
    ...states.map((state) => Response.json({ proposal: { ...seen, state, outcome: state === "failed" ? { error: "internal path" } : null } })),
    Response.json({ error: "Version changed", code: "conflict" }, { status: 409 }),
    Response.json(done),
  ]);
  const client = createClient(transport);
  for (const state of states) {
    await assert.rejects(client.accept(seen), (error: Error) => {
      assert.ok(error.message && !error.message.includes("internal path"), state);
      return true;
    });
  }
  await assert.rejects(client.accept(seen), { status: 409, code: "conflict" });
  assert.deepEqual(await client.accept(seen, "retry", [1]), done);
  assert.deepEqual(sent.at(-1)?.body, { expectedUpdatedAt: seen.updatedAt, requestId: "retry", drop: [1] });
  assert.equal(sent.length, states.length + 2, "a decision is never retried as a network failure");
});
