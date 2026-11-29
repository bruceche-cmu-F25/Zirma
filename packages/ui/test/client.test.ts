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
