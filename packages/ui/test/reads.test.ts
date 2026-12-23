/** What the interface reads outside the snapshot, kept in one place (src/reads.ts, docs/design/reads.md): one request
 * on the way per read, answers only for the read asked for, read again when what it follows changes, failures said
 * only while nothing is shown. The home node here answers when the test lets it; the clock moves when the test says. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { CoreEvent, StateResponse } from "@zirma/protocol";
import type { Client } from "../src/api.ts";
import type { Clock, Read } from "../src/reads.ts";

// reads.ts says a quiet failure through failure.ts, which reaches api.ts; that names this window when it is first
// read, and a test has none.
(globalThis as { window?: unknown }).window ??= {};
const { createReads, GATHER_MS, query } = await import("../src/reads.ts");

interface Asked { name: string; input: unknown; answer(value: unknown): void; fail(error: unknown): void }

/** A home node whose answers wait for the test, and a clock that moves when told. */
function setup() {
  const asked: Asked[] = [];
  const api = {
    query: (name: string, input: unknown) => new Promise((answer, fail) => { asked.push({ name, input, answer, fail }); }),
  } as unknown as Client;
  let now = 0;
  const timers: Array<{ at: number; run: () => void; off: boolean }> = [];
  const clock: Clock = {
    after(ms, run) { const timer = { at: now + ms, run, off: false }; timers.push(timer); return () => { timer.off = true; }; },
  };
  const tick = async (ms = 0) => {
    now += ms;
    for (const timer of timers.filter((one) => !one.off && one.at <= now)) { timer.off = true; timer.run(); }
    await settled();
  };
  const reads = createReads(api, { clock });
  return { reads, asked, tick };
}
const settled = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)); };
const state = (revisions: Record<string, string>) => ({ revisions, modules: {} }) as unknown as StateResponse;
const event = (kind: string) => ({ kind }) as CoreEvent;
const page = (id: string) => query<{ id: string; text: string }>("note.page", { id });

test("two holders of the same read share one request, and both see its answer", async () => {
  const { reads, asked } = setup();
  let told = 0;
  reads.hold(page("A"), () => told++);
  reads.hold(query("note.page", { id: "A" }), () => told++);
  assert.equal(asked.length, 1);
  assert.deepEqual([asked[0].name, asked[0].input], ["note.page", { id: "A" }]);
  asked[0].answer({ id: "A", text: "a" });
  await settled();
  assert.equal(told, 2);
  assert.deepEqual(reads.get(page("A").key).data, { id: "A", text: "a" });
});

test("the same input written in another order is the same read", () => {
  assert.equal(query("note.used", { a: 1, b: { c: 2, d: 3 } }).key, query("note.used", { b: { d: 3, c: 2 }, a: 1 }).key);
  assert.notEqual(query("note.used", { a: 1 }).key, query("note.deleted", { a: 1 }).key);
});

test("an answer for a read that was let go never shows, not even under the read asked for now", async () => {
  const { reads, asked, tick } = setup();
  const letGo = reads.hold(page("A"), () => {});
  letGo();
  await tick();
  reads.hold(page("B"), () => {});
  asked[0].answer({ id: "A", text: "late" });
  await settled();
  assert.equal(reads.get(page("A").key).data, undefined, "A was let go");
  assert.equal(reads.get(page("B").key).data, undefined, "B is still on its way");
  asked[1].answer({ id: "B", text: "b" });
  await settled();
  assert.deepEqual(reads.get(page("B").key).data, { id: "B", text: "b" });
});

test("let go and held again in the same moment (React does in development), it is not read twice", async () => {
  const { reads, asked, tick } = setup();
  reads.hold(page("A"), () => {})();
  reads.hold(page("A"), () => {});
  await tick();
  assert.equal(asked.length, 1);
});

test("a module's query is read again when its module's snapshot changed, and only then", async () => {
  const { reads, asked } = setup();
  reads.saw(state({ note: "n1", mail: "m1" }));
  reads.hold(page("A"), () => {});
  reads.hold(query("mail.message", { id: "x" }), () => {});
  for (const one of asked) one.answer({});
  await settled();
  reads.saw(state({ note: "n1", mail: "m1" }));
  assert.equal(asked.length, 2, "nothing changed");
  reads.saw(state({ note: "n2", mail: "m1" }));
  assert.deepEqual(asked.slice(2).map((one) => one.name), ["note.page"], "the notes changed; the mail did not");
});

test("one request on the way at a time: five changes meanwhile make exactly one more", async () => {
  const { reads, asked } = setup();
  reads.saw(state({ note: "n0" }));
  reads.hold(page("A"), () => {});
  for (let i = 1; i <= 5; i++) reads.saw(state({ note: `n${i}` }));
  assert.equal(asked.length, 1);
  asked[0].answer({ id: "A", text: "old" });
  await settled();
  assert.equal(asked.length, 2, "one more, for all five");
  asked[1].answer({ id: "A", text: "new" });
  await settled();
  assert.equal(asked.length, 2);
  assert.equal(reads.get<{ text: string }>(page("A").key).data?.text, "new");
});

test("a change the snapshot said before the answer came is still caught", async () => {
  const { reads, asked } = setup();
  reads.saw(state({ note: "n1" }));
  reads.hold(page("A"), () => {});
  reads.saw(state({ note: "n2" }));
  asked[0].answer({ id: "A", text: "from before n2" });
  await settled();
  assert.equal(asked.length, 2);
  // The next state says n2 again: that is what the second request was sent with, so nothing more.
  reads.saw(state({ note: "n2" }));
  assert.equal(asked.length, 2);
});

test("again() settles only once a request sent after it has answered", async () => {
  const { reads, asked } = setup();
  reads.hold(page("A"), () => {});
  let done = false;
  const again = reads.again(page("A").key).then(() => { done = true; });
  asked[0].answer({ id: "A", text: "sent before" });
  await settled();
  assert.equal(done, false, "that request was on its way before again() was asked");
  assert.equal(asked.length, 2);
  asked[1].answer({ id: "A", text: "sent after" });
  await again;
  assert.equal(reads.get<{ text: string }>(page("A").key).data?.text, "sent after");
});

test("not read with nothing shown: said, and cleared once read; not read with something shown: quiet, and kept", async () => {
  const { reads, asked } = setup();
  reads.hold(page("A"), () => {});
  const gone = new Error("offline");
  asked[0].fail(gone);
  await settled();
  assert.deepEqual(reads.get(page("A").key), { data: undefined, failed: gone });
  const again = reads.again(page("A").key);
  asked[1].answer({ id: "A", text: "a" });
  assert.equal(await again, true, "read");
  assert.deepEqual(reads.get(page("A").key), { data: { id: "A", text: "a" }, failed: null });
  const quiet = reads.again(page("A").key);
  asked[2].fail(new Error("offline again"));
  assert.equal(await quiet, false, "not read: what is shown is from before");
  assert.deepEqual(reads.get(page("A").key), { data: { id: "A", text: "a" }, failed: null }, "what was shown stays");
  assert.equal(asked.length, 3, "and it does not try again on its own");
});

test("an answer that says what the last one said wakes no one, and keeps the last one's objects", async () => {
  const { reads, asked } = setup();
  let told = 0;
  reads.hold(page("A"), () => told++);
  asked[0].answer({ id: "A", text: "a", mentions: [{ id: "B" }] });
  await settled();
  const first = reads.get(page("A").key);
  void reads.again(page("A").key);
  asked[1].answer({ id: "A", text: "a", mentions: [{ id: "B" }] });
  await settled();
  assert.equal(told, 1);
  assert.equal(reads.get(page("A").key), first);
  void reads.again(page("A").key);
  asked[2].answer({ id: "A", text: "a", mentions: [{ id: "B" }, { id: "C" }] });
  await settled();
  const next = reads.get<{ mentions: unknown[] }>(page("A").key).data!;
  assert.equal(told, 2);
  assert.equal(next.mentions[0], (first.data as { mentions: unknown[] }).mentions[0], "B is the same object");
});

test("events the snapshot does not show are gathered: several make one request, after the gathering", async () => {
  const { reads, asked, tick } = setup();
  const changes: Read<unknown> = { key: "changes s1", run: (api) => api.query("dev.changes", {}), after: (one) => one.kind === "file.changed" };
  reads.hold(changes, () => {});
  asked[0].answer([]);
  await settled();
  reads.heard(event("file.changed"));
  reads.heard(event("todo.added"));
  reads.heard(event("file.changed"));
  await tick(GATHER_MS - 1);
  assert.equal(asked.length, 1);
  await tick(1);
  assert.equal(asked.length, 2);
});

test("what nothing tells of is read again when the window or the stream comes back, once for both", async () => {
  const { reads, asked, tick } = setup();
  const models: Read<unknown> = { key: "models", run: (api) => api.query("core.models", {}), looked: true };
  reads.hold(models, () => {});
  reads.hold(page("A"), () => {});
  for (const one of asked) one.answer({});
  await settled();
  reads.looked();
  reads.looked();
  await tick(GATHER_MS);
  assert.deepEqual(asked.slice(2).map((one) => one.name), ["core.models"]);
});

test("a read nobody holds follows nothing, and is gone once let go", async () => {
  const { reads, asked, tick } = setup();
  reads.saw(state({ note: "n1" }));
  const letGo = reads.hold(page("A"), () => {});
  asked[0].answer({ id: "A", text: "a" });
  await settled();
  letGo();
  await tick();
  reads.saw(state({ note: "n2" }));
  assert.equal(asked.length, 1);
  assert.equal(reads.get(page("A").key).data, undefined);
  assert.equal(await reads.again(page("A").key), false, "again() on what is not held settles at once: nothing was read");
});
