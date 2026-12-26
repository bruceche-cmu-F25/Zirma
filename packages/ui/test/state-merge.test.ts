import assert from "node:assert/strict";
import { test } from "node:test";
import type { LiveUpdate, StateResponse } from "@zirma/protocol";
import { createLiveReplies } from "../src/live.ts";
import { shared } from "../src/share.ts";
import { heldRevisions, mergeState } from "../src/stateMerge.ts";

test("what says the same keeps the object it was; what changed is new, and only that", () => {
  const before = { runs: [{ id: "a", state: "running" }, { id: "b", state: "completed" }], settings: { locale: "zh" } };
  const same = shared(before, structuredClone(before));
  assert.equal(same, before);

  const next = shared(before, { runs: [{ id: "c", state: "queued" }, { id: "a", state: "running" }, { id: "b", state: "completed" }], settings: { locale: "zh" } });
  assert.notEqual(next, before);
  assert.equal(next.settings, before.settings);
  assert.equal(next.runs[1], before.runs[0], "a new item at the top does not make the ones after it new");
  assert.equal(next.runs[2], before.runs[1]);

  const changed = shared(before, { runs: [{ id: "a", state: "completed" }, { id: "b", state: "completed" }], settings: { locale: "zh" } });
  assert.notEqual(changed.runs[0], before.runs[0]);
  assert.equal(changed.runs[1], before.runs[1]);
  assert.deepEqual(shared({ a: 1, b: 2 }, { a: 1 }), { a: 1 }, "a field that went away is gone");
  assert.deepEqual(shared([1, 2], { 0: 1 }), { 0: 1 });
});

const state = (extra: Partial<StateResponse>): StateResponse => ({
  protocol: 1, cursor: 1, conversations: [], runs: [], receipts: {}, notices: [], modules: {}, views: {}, areas: [], proposals: [],
  settings: {} as StateResponse["settings"], automations: [], projects: [], ...extra,
});

test("a state read again keeps the snapshots the home node left out, and is the same state when nothing changed", () => {
  const first = state({ cursor: 5, modules: { todo: { todos: [{ id: "t1" }] }, mail: { messages: [{ id: "m1" }] } }, revisions: { todo: "r1", mail: "r1" } });
  assert.deepEqual(heldRevisions(first), { todo: "r1", mail: "r1" });

  // Only an event was recorded: every snapshot is the one already held, and nothing else differs.
  assert.equal(mergeState(first, state({ cursor: 6, modules: {}, revisions: { todo: "r1", mail: "r1" } })), first);

  // The todo list changed; mail did not and was not sent again.
  const next = mergeState(first, state({ cursor: 7, modules: { todo: { todos: [{ id: "t1" }, { id: "t2" }] } }, revisions: { todo: "r2", mail: "r1" } }));
  assert.equal(next.modules.mail, first.modules.mail);
  assert.deepEqual(next.modules.todo, { todos: [{ id: "t1" }, { id: "t2" }] });
  assert.deepEqual(heldRevisions(next), { todo: "r2", mail: "r1" });

  // A module that is no longer there goes; a home node that sends no revisions is taken whole.
  assert.deepEqual(Object.keys(mergeState(next, state({ modules: { todo: {} }, revisions: { todo: "r3" } })).modules), ["todo"]);
  assert.equal(heldRevisions(state({ modules: { todo: {} } })), undefined);
});

test("a reply being written: the whole once, then what was written since; what does not go on from here is not taken", () => {
  const live = createLiveReplies(0);
  const heard: string[] = [];
  let writers = 0;
  live.onText("r1", () => heard.push(live.text("r1") ?? "(none)"));
  live.onWriting(() => writers++);
  const update = (extra: Partial<LiveUpdate>): LiveUpdate => ({ runId: "r1", conversationId: "c1", ...extra });

  live.apply(update({ text: "Let me" }));
  const writing = live.writing();
  assert.deepEqual([...writing], ["r1"]);
  live.apply(update({ at: 6, add: " check" }));
  assert.equal(live.writing(), writing, "more words are not a new set of who is writing");
  live.apply(update({ at: 3, add: "??" }));
  assert.equal(live.text("r1"), "Let me check", "an addition for another place in the text is left out");
  live.apply(update({ text: "Rewritten" }));
  assert.deepEqual(heard, ["Let me", "Let me check", "Rewritten"]);

  live.end("r1");
  assert.equal(live.text("r1"), undefined);
  assert.equal(live.text("r1", true), "Rewritten", "its last words stay for whoever still shows it working");
  assert.equal(live.writing().size, 0);
  assert.equal(writers, 2, "told when a run begins and when it ends, not for each word");
  live.apply({ runId: "r2", conversationId: "c1", at: 4, add: "late" });
  assert.equal(live.text("r2"), undefined, "an addition to a reply this window never had the start of");
});

test("what the model is doing is kept apart from its words, told to the run's listeners, and gone when the run ends", () => {
  const live = createLiveReplies(0);
  let heard = 0;
  live.onText("r1", () => heard++);
  live.apply({ runId: "r1", conversationId: "c1", doing: { kind: "thinking" } });
  assert.deepEqual(live.doing("r1"), { kind: "thinking" });
  assert.equal(live.text("r1"), undefined, "no words yet");
  assert.equal(live.writing().size, 0, "thinking is not writing");
  live.apply({ runId: "r1", conversationId: "c1", text: "Let me" });
  live.apply({ runId: "r1", conversationId: "c1", doing: { kind: "tool", label: "Search notes" } });
  assert.equal(live.text("r1"), "Let me", "the words stay");
  assert.deepEqual(live.doing("r1"), { kind: "tool", label: "Search notes" });
  live.end("r1");
  assert.equal(live.doing("r1"), undefined);
  assert.equal(heard, 4);
});

test("a thought being written is kept apart from the reply: the whole once, then what was written since, by its number", () => {
  const live = createLiveReplies(0);
  let heard = 0;
  live.onText("r1", () => heard++);
  const thinking = (extra: NonNullable<LiveUpdate["thinking"]>): LiveUpdate => ({ runId: "r1", conversationId: "c1", thinking: extra });

  live.apply(thinking({ thought: 1, text: "Let me" }));
  const first = live.thinking("r1");
  assert.deepEqual(first, { thought: 1, text: "Let me" });
  assert.equal(live.text("r1"), undefined, "none of it is the reply");
  assert.equal(live.writing().size, 0, "thinking is not writing");
  live.apply(thinking({ thought: 1, at: 6, add: " see" }));
  live.apply(thinking({ thought: 1, at: 3, add: "??" }));
  live.apply(thinking({ thought: 2, at: 10, add: "!!" }));
  assert.deepEqual(live.thinking("r1"), { thought: 1, text: "Let me see" }, "an addition for another place, or another thought, is left out");
  const held = live.thinking("r1");
  live.apply(thinking({ thought: 1, text: "Let me see" }));
  assert.equal(live.thinking("r1"), held, "the same words again are not a change");

  // The reply's own additions go on from the reply, whatever the thought holds.
  live.apply({ runId: "r1", conversationId: "c1", text: "So" });
  live.apply({ runId: "r1", conversationId: "c1", at: 2, add: " far" });
  assert.equal(live.text("r1"), "So far");
  assert.deepEqual(live.thinking("r1"), { thought: 1, text: "Let me see" }, "it stays until the next thought begins");

  live.apply(thinking({ thought: 2, text: "Next" }));
  assert.deepEqual(live.thinking("r1"), { thought: 2, text: "Next" });
  live.apply(thinking({ thought: 2, text: "Rewritten" }));
  assert.deepEqual(live.thinking("r1"), { thought: 2, text: "Rewritten" });
  assert.equal(heard, 6);

  live.end("r1");
  assert.equal(live.thinking("r1"), undefined, "gone when the run ends");
  live.apply({ runId: "r2", conversationId: "c1", thinking: { thought: 1, at: 4, add: "late" } });
  assert.equal(live.thinking("r2"), undefined, "an addition to a thought this window never had the start of");
});

test("a notes patch inserts and removes pages in the server's order and keeps the other page objects", () => {
  const page = (id: string) => ({ id, title: id, parent: null, file: true, zirma: false, icon: null, first: "", mtime: 0 });
  const [a, b, c, d] = ["a", "b", "c", "d"].map(page);
  const library = { id: "library", root: "/notes", error: null };
  const first = state({ revisions: { note: "old" }, modules: { note: { library, pages: [a, b, d] } } });
  const updated = { ...d, first: "New words." };
  const next = mergeState(first, state({ revisions: { note: "new" }, modulePatches: {
    note: { from: "old", changes: { snapshot: { library }, remove: ["a"], upsert: [{ at: 1, page: c }, { at: 2, page: updated }] } },
  } }));
  const notes = next.modules.note as { pages: unknown[] };
  assert.deepEqual(notes.pages, [b, c, updated]);
  assert.equal(notes.pages[0], b);
  assert.deepEqual(heldRevisions(next), { note: "new" });
  assert.equal(next.modulePatches, undefined);
});

test("a state that comes without its module snapshots is merged instead of throwing", () => {
  const before = state({ modules: { todo: { items: [] } }, revisions: { todo: "r1" } });
  const bare = { ...state({ revisions: { todo: "r1" } }), modules: undefined } as unknown as StateResponse;
  const merged = mergeState(before, bare);
  assert.deepEqual(merged.modules, { todo: { items: [] } }, "the snapshot this device holds is kept");
  assert.doesNotThrow(() => mergeState({ ...before, modules: undefined } as unknown as StateResponse, state({ revisions: { todo: "r2" } })));
  assert.deepEqual(heldRevisions({ ...before, modules: undefined } as unknown as StateResponse), {});
});
