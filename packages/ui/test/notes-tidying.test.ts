import assert from "node:assert/strict";
import { test } from "node:test";
import type { TidyState } from "@zirma/module-notes/types";
import type { CoreEvent, Run } from "@zirma/protocol";
import type { Pasted } from "../src/pages/note/Tidy.tsx";
import { askedOfNotes, followTidy, madeFromNotes, overtaken, renamedBy, topLine, writtenFromNotes } from "../src/pages/note/tidying.ts";

const tidying = (id: string, page: string, state: TidyState["state"] = "running"): TidyState => ({ id, page, run: null, state });
const pasted: Pasted = { chars: 120, link: false };

test("the open page follows the tidying on it, and keeps following it once it names another page", () => {
  const on = tidying("t1", "Untitled");
  const followed = followTidy(on, null, "Untitled");
  assert.deepEqual(followed, { id: "t1", page: "Untitled" });
  assert.equal(followTidy(on, followed, "Untitled"), followed, "nothing changed: the same object, so no new state");
  // Finished under the page's new name: nothing is on "Untitled" now, and the window still knows which one it was.
  assert.equal(followTidy(null, followed, "Untitled"), followed);
  assert.equal(renamedBy([tidying("t1", "Release sync", "done")], followed, "Untitled")?.page, "Release sync");
  // Another page opened: nothing to follow there.
  assert.equal(followTidy(null, followed, "Other"), null);
  assert.equal(renamedBy([tidying("t1", "Release sync", "done")], followed, "Other"), undefined);
});

test("a tidying still on the open page renamed nothing", () => {
  const followed = { id: "t1", page: "Notes" };
  assert.equal(renamedBy([tidying("t1", "Notes", "done")], followed, "Notes"), undefined);
  assert.equal(renamedBy([], followed, null), undefined);
});

test("a start the home node now lists, and an offer for a page that was tidied, are overtaken", () => {
  const list = [tidying("t1", "A", "done"), tidying("t2", "B", "held"), tidying("t3", "C", "failed"), tidying("t4", "D")];
  assert.deepEqual(overtaken(list, { page: "D", id: "t4" }, { A: pasted, B: pasted, C: pasted, D: pasted }), { started: true, tidied: ["A", "B"] });
  // Not yet answered, or answered with an id the list does not have yet: still starting.
  assert.equal(overtaken(list, { page: "E", id: null }, {}).started, false);
  assert.equal(overtaken(list, { page: "E", id: "t9" }, {}).started, false);
  assert.deepEqual(overtaken(list, null, {}), { started: false, tidied: [] });
});

test("an offer made after a page's tidying finished (a file put in once it was taken back) stays, until a later one", () => {
  const done = [tidying("t1", "A", "done")];
  assert.deepEqual(overtaken(done, null, { A: { ...pasted, after: "t1" } }).tidied, [], "made after t1: not overtaken by it");
  assert.deepEqual(overtaken([...done, tidying("t5", "A", "held")], null, { A: { ...pasted, after: "t1" } }).tidied, ["A"], "a later one overtakes it");
  // Only a page's last tidying counts: an older finished one does not take a newer offer away.
  assert.deepEqual(overtaken([...done, tidying("t5", "A", "running")], null, { A: { ...pasted, after: "t5" } }).tidied, []);
});

test("only pages the assistant made from the notes page's own bar count", () => {
  const run = (id: string, view: string) => ({ id, context: { view } }) as unknown as Run;
  const event = (id: string, kind: string, actor: string, page: string) => ({ id, kind, actor, at: "2026-11-29T10:00:00Z", payload: { page } }) as unknown as CoreEvent;
  const made = madeFromNotes([run("r1", "note.list"), run("r2", "todo.list")], {
    r1: [event("e1", "note.created", "alfred", "Trip"), event("e2", "note.created", "user", "Mine"), event("e3", "note.changed", "alfred", "Trip")],
    r2: [event("e4", "note.created", "alfred", "Elsewhere")],
  });
  assert.deepEqual(made.map((one) => one.payload.page), ["Trip"]);
  assert.deepEqual(madeFromNotes(undefined, undefined), []);
});

test("a question asked from a long-term thing's desk is asked of the notes: its page is a page of the notes", () => {
  // The goals page shows pages of the notes and says so in its questions (ViewContext.things; workbench.md §16.6).
  const run = (id: string, context: Record<string, unknown> | undefined) => ({ id, context }) as unknown as Run;
  const event = (id: string, kind: string, payload: Record<string, unknown>) => ({ id, kind, actor: "alfred", at: "2026-12-12T10:00:00Z", payload }) as unknown as CoreEvent;
  const desk = run("r1", { view: "goal.home", things: "note" }), folders = run("r2", { view: "goal.home" }), todos = run("r3", { view: "todo.list" });
  assert.deepEqual([desk, folders, todos, run("r4", { view: "note.list" }), run("r5", undefined)].map(askedOfNotes), [true, false, false, true, false]);
  const receipts = {
    r1: [event("e1", "note.created", { page: "目标/面试/题解" }), event("e2", "note.edited", { page: "目标/面试/计划", summary: "put", entry: "h1", drafted: true })],
    r2: [event("e3", "note.created", { page: "别处" })],
    r3: [event("e4", "note.edited", { page: "别处", summary: "put", entry: "h2" })],
  };
  // A page Zirma made from the bar under a desk's page is one to open, and what it wrote into one is said at its top.
  assert.deepEqual(madeFromNotes([desk, folders, todos], receipts).map((one) => one.payload.page), ["目标/面试/题解"]);
  assert.deepEqual(writtenFromNotes([desk, folders, todos], receipts).map((one) => [one.page, one.entry, one.drafted]), [["目标/面试/计划", "h1", true]]);
});

/** Nothing known about page "A" yet: each test says one thing more. */
const none: Parameters<typeof topLine>[1] = {
  tidy: null, starting: null, renamed: undefined, offers: {}, note: null, put: null, toKeep: {}, bar: true, found: null, foundAside: null, madeFor: null,
};

test("the line at the top of a page says what the home node knows before what this window knows, one at a time", () => {
  const put = { page: "A", entry: "h1" };
  const everything = { ...none, offers: { A: pasted }, note: { page: "A", text: "联网关了" }, put, madeFor: { page: "A", pasted: true } };
  for (const state of ["done", "held", "failed"] as const) assert.equal(topLine("A", { ...everything, tidy: tidying("t1", "A", state) })?.kind, state);
  assert.equal(topLine("A", { ...everything, tidy: tidying("t1", "A") })?.kind, "running");
  // Then this window's own lines, newest kind first.
  assert.equal(topLine("A", everything)?.kind, "note");
  assert.equal(topLine("A", { ...everything, note: null })?.kind, "put");
  assert.equal(topLine("A", { ...everything, note: null, put: { ...put, drafted: true } })?.kind, "drafted");
  assert.equal(topLine("A", { ...everything, note: null, put: null })?.kind, "made");
  assert.equal(topLine("A", { ...everything, note: null, put: null, madeFor: null })?.kind, "offer");
  // Another page's lines say nothing here.
  assert.equal(topLine("B", everything), null);
  assert.equal(topLine("A", none), null);
});

test("a tidying asked for here says it is running until the home node lists it, unless it renamed the page", () => {
  const starting = { page: "A", id: null };
  assert.deepEqual(topLine("A", { ...none, starting }), { kind: "running", merging: false, explaining: undefined });
  assert.equal(topLine("A", { ...none, starting, renamed: tidying("t1", "B", "done") }), null);
  // A file put in a page of the user's words merges into them; one on a page of its own is explained there, by name.
  const file = { path: "Attachments/讲义.pdf", name: "讲义.pdf", kind: "pdf" as const, state: "read" as const, pages: 12 };
  assert.deepEqual(topLine("A", { ...none, starting, offers: { A: { ...pasted, file, explain: true } } }), { kind: "running", merging: true, explaining: "讲义.pdf" });
  const explaining = { ...tidying("t1", "A"), mode: "explain" as const, material: "Attachments/讲义.pdf" };
  assert.deepEqual(topLine("A", { ...none, tidy: explaining }), { kind: "running", merging: true, explaining: "讲义.pdf" });
});

test("a material to keep is asked about only where there is a bar to ask in, and an offer Zirma found only once set aside", () => {
  const material = { ref: "[[讲义]]", name: "讲义" };
  assert.deepEqual(topLine("A", { ...none, toKeep: { A: material } }), { kind: "keep", material });
  assert.equal(topLine("A", { ...none, toKeep: { A: material }, bar: false }), null);
  const found = { id: "p1", things: [1, 2] };
  assert.equal(topLine("A", { ...none, found }), null, "the card itself shows it");
  assert.deepEqual(topLine("A", { ...none, found, foundAside: { id: "p1", decided: false } }), { kind: "found", id: "p1", n: 2 });
  assert.equal(topLine("A", { ...none, found, foundAside: { id: "p1", decided: true } }), null);
  assert.equal(topLine("A", { ...none, found, foundAside: { id: "p0", decided: false } }), null);
});
