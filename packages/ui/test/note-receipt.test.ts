/** What a yes to a proposal wrote in the pages' history, read back and taken back (pages/note/receipt.ts): the one
 * path for a suggestion said yes to and for what Zirma found. "No entry", "the lookup failed" and "the page changed
 * since" are three different answers, and nothing that fails is passed over in silence. Made-up answers; no home node. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Proposal } from "@zirma/protocol";

// api.ts names this window when it is first read; a test has none (as in client.test.ts).
(globalThis as { window?: unknown }).window ??= {};
const { ApiError } = await import("../src/api.ts");
const { marksOf, receiptOf, takeBack } = await import("../src/pages/note/receipt.ts");

const stepsOf = (...marks: Array<[string, boolean?]>): Pick<Proposal, "steps"> =>
  ({ steps: marks.map(([mark, dropped]) => ({ op: "note.bring", input: { mark }, preview: mark, ...(dropped ? { dropped: true as const } : {}) })) });

test("what a yes wrote: the entries its steps went into, each once; no entry is not a failed lookup", async () => {
  const yes = stepsOf(["a"], ["b", true], ["c"], ["d"]);
  assert.deepEqual(marksOf(yes), ["a", "c", "d"], "a step left out wrote nothing and is not asked about");
  // Lines brought together share one entry; a step whose thing was already on the page has none.
  assert.deepEqual(await receiptOf(marksOf(yes), async () => ({ a: "e1", c: "e1", d: null })), { read: true, marks: ["a", "c", "d"], applied: 2, entries: ["e1"] });
  // Changes in several places, an entry each, in the steps' order.
  assert.deepEqual(await receiptOf(["a", "c"], async () => ({ c: "e2", a: "e1" })), { read: true, marks: ["a", "c"], applied: 2, entries: ["e1", "e2"] });
  // Nothing written: read, and empty.
  assert.deepEqual(await receiptOf(["a"], async () => ({ a: null })), { read: true, marks: ["a"], applied: 0, entries: [] });
  // The home node could not be asked: said so, with why, not taken for nothing written.
  const down = new ApiError(0, "not reached");
  assert.deepEqual(await receiptOf(["a"], async () => { throw down; }), { read: false, marks: ["a"], error: down });
  // No steps with marks: nothing to ask.
  assert.deepEqual(await receiptOf([], async () => assert.fail("not asked")), { read: true, marks: [], applied: 0, entries: [] });
});

test("taking a yes back: last first, every entry tried, and what stays in place is said with why", async () => {
  const receipt = { read: true as const, marks: ["a", "b", "c"], applied: 3, entries: ["e1", "e2", "e3"] };
  const applied = async () => assert.fail("a receipt that was read is not read again");
  const asked: string[] = [];
  const undoWith = (answers: Record<string, object | Error>) => async (entry: string) => {
    asked.push(entry);
    const answer = answers[entry] ?? { ok: true };
    if (answer instanceof Error) throw answer;
    return answer;
  };

  assert.deepEqual(await takeBack(receipt, { applied, undo: undoWith({}) }), { undone: 3, kept: [] });
  assert.deepEqual(asked, ["e3", "e2", "e1"]);

  // The home node refuses one (the page changed where it wrote, or is gone): that one stays, said with why, and the
  // ones before it are still tried (refusals.md §3.3).
  asked.length = 0;
  assert.deepEqual(await takeBack(receipt, { applied, undo: undoWith({ e3: new ApiError(409, "changed there", "changed"), e2: new ApiError(404, "gone", "missing") }) }),
    { undone: 1, kept: [{ entry: "e3", reason: "changed" }, { entry: "e2", reason: "missing" }] });
  assert.deepEqual(asked, ["e3", "e2", "e1"]);

  // The home node cannot be reached, or broke: it stops there, and the failure is handed back to be said.
  asked.length = 0;
  const broken = new ApiError(500, "broken");
  const stopped = await takeBack(receipt, { applied, undo: undoWith({ e2: broken }) });
  assert.equal(stopped.undone, 1);
  assert.equal(stopped.error, broken);
  assert.deepEqual(asked, ["e3", "e2"], "the rest is not tried after a failure that is not about the page");
  const down = new ApiError(0, "not reached");
  assert.deepEqual(await takeBack(receipt, { applied, undo: undoWith({ e3: down }) }), { undone: 0, kept: [], error: down });

  // A yes that wrote nothing has nothing to take back.
  assert.deepEqual(await takeBack({ read: true, marks: ["a"], applied: 0, entries: [] }, { applied, undo: undoWith({}) }), { undone: 0, kept: [] });
});

test("a receipt that could not be read is read again when the yes is taken back", async () => {
  const unread = { read: false as const, marks: ["a", "b"], error: new ApiError(0, "not reached") };
  const asked: string[] = [];
  const undo = async (entry: string) => { asked.push(entry); return { ok: true }; };
  // Still not reached: nothing is taken back, and it is said, not passed over.
  const still = new ApiError(0, "still not reached");
  assert.deepEqual(await takeBack(unread, { applied: async () => { throw still; }, undo }), { undone: 0, kept: [], error: still });
  assert.deepEqual(asked, []);
  // Reached now: taken back as any other.
  assert.deepEqual(await takeBack(unread, { applied: async (marks) => { assert.deepEqual(marks, ["a", "b"]); return { a: "e1", b: "e1" }; }, undo }), { undone: 1, kept: [] });
  assert.deepEqual(asked, ["e1"]);
});
