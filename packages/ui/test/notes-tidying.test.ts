import assert from "node:assert/strict";
import { test } from "node:test";
import type { TidyState } from "@zirma/module-notes/types";
import type { CoreEvent, Run } from "@zirma/protocol";
import type { Pasted } from "../src/pages/note/Tidy.tsx";
import { followTidy, madeFromNotes, overtaken, renamedBy } from "../src/pages/note/tidying.ts";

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
