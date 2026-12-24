/** A page put back from the trash is where it was: its place among the pages beside it, when it was added, and the
 * order chosen for the pages under it, for the page and the pages that went with it (trash.ts). Every library is a
 * temporary folder of made-up pages. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import { invokeOp, runQuery } from "@zirma/module-kit";
import { createNotesModule, type DeletedPage, type LevelOrder, listHistory, type NotesSnapshot } from "../src/index.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "zirma-put-back-test-"));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  module.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const make = (title: string, parent: string | null = null) => op("note.create", { title, parent }).id as string;
  const snapshot = () => module.snapshot!(world) as NotesSnapshot;
  const page = (id: string) => snapshot().pages.find((one) => one.id === id);
  /** The user's pages under `parent`, as the tree shows them in the order the user dragged (order.ts `byPlace`). */
  const shown = (parent: string | null = null) => snapshot().pages.filter((one) => one.parent === parent && !one.zirma)
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.title.localeCompare(b.title)).map((one) => one.title);
  const place = (titles: string[], parent: string | null = null) => op("note.order", { parent, ids: titles.map((title) => (parent ? `${parent}/${title}` : title)) });
  /** Taken back as the line at the foot does it: the page's delete, by its entry in the history. */
  const undo = (id: string) => op("note.undo", { entry: listHistory(world, id).find((one) => one.kind === "delete" && !one.undone)!.id });
  /** Put back as the 「最近删除」 card does it, by its row there. */
  const putBack = (id: string) => {
    const one = (runQuery([module], world, "note.deleted", {}) as DeletedPage[]).find((row) => row.page === id)!;
    return op("note.undo", { entry: one.entry, ...(one.redo ? { redo: true } : {}) });
  };
  const sort = (device: string, level: string, order: LevelOrder["order"]) => op("note.sort", { device, level, order });
  const orders = () => snapshot().orders!.map((row) => [row.device, row.level, row.order]);
  /** When the page was added, set to a day long before its file: as for a page kept from before Zirma. */
  const addedOn = (id: string, day: string) => { world.db.prepare("UPDATE note_added SET at = ? WHERE id = ?").run(Date.parse(day), id); return Date.parse(day); };
  return { root, world, op, make, page, shown, place, undo, putBack, sort, orders, addedOn };
}

test("a delete taken back puts the page in the place it was dragged to", () => {
  const { world, op, make, shown, place, undo, page } = setup();
  for (const title of ["Aa", "Bb", "Cc"]) make(title);
  place(["Cc", "Aa", "Bb"]);
  op("note.delete", { id: "Cc" });
  assert.deepEqual(shown(), ["Aa", "Bb"]);
  undo("Cc");
  assert.deepEqual(shown(), ["Cc", "Aa", "Bb"]);
  // Deleted again and taken back once more: the place it had by then.
  place(["Aa", "Cc", "Bb"]);
  op("note.delete", { id: "Cc" });
  undo("Cc");
  assert.deepEqual(shown(), ["Aa", "Cc", "Bb"]);
  // The delete done again from the page's history, then taken back: the same.
  place(["Aa", "Bb", "Cc"]);
  const { id: entry } = listHistory(world, "Cc").find((one) => one.kind === "delete")!;
  op("note.undo", { entry, redo: true });
  assert.deepEqual(shown(), ["Aa", "Bb"]);
  place(["Bb", "Aa"]);
  op("note.undo", { entry });
  assert.deepEqual(shown(), ["Bb", "Aa", "Cc"], "third by then, not second as when it was first deleted");
  // A page nobody placed has none to get back.
  make("Dd");
  op("note.delete", { id: "Dd" });
  undo("Dd");
  assert.equal(page("Dd")!.rank, null);
});

test("a page put back has the time it was added and the order of the pages under it, and so do the pages that went with it", () => {
  const { op, make, page, shown, place, undo, sort, orders, addedOn } = setup();
  for (const title of ["Aa", "Course", "Zz"]) make(title);
  for (const title of ["One", "Two", "Three"]) make(title, "Course");
  make("Deep", "Course/Two");
  place(["Course", "Zz", "Aa"]);
  place(["Two", "Three", "One"], "Course");
  sort("mac-1", "Course", "name");
  sort("phone-1", "Course", "added");
  sort("mac-1", "Course/Two", "modified");
  sort("mac-1", "Aa", "name");
  const course = addedOn("Course", "2021-03-04"), deep = addedOn("Course/Two/Deep", "2022-05-06");
  const before = orders();
  op("note.delete", { id: "Course" });
  assert.deepEqual(orders(), [["mac-1", "Aa", "name"]]);
  undo("Course");
  assert.deepEqual(shown(), ["Course", "Zz", "Aa"]);
  assert.deepEqual(shown("Course"), ["Two", "Three", "One"]);
  assert.equal(page("Course")!.created, course);
  assert.equal(page("Course/Two/Deep")!.created, deep);
  assert.deepEqual(orders(), before, "on every device, and the pages beside it keep theirs");
});

test("a page put back from Recently deleted is where it was: a deleted one, and one whose making was taken back", () => {
  const { world, op, make, page, shown, place, putBack, sort, orders, addedOn } = setup();
  for (const title of ["Aa", "Bb", "Cc", "Dd"]) make(title);
  make("Under", "Dd");
  place(["Dd", "Cc", "Bb", "Aa"]);
  sort("mac-1", "Dd", "name");
  const cc = addedOn("Cc", "2020-01-02"), under = addedOn("Dd/Under", "2020-03-04");
  op("note.delete", { id: "Cc" });
  op("note.undo", { entry: listHistory(world, "Dd").find((one) => one.kind === "create")!.id });
  assert.deepEqual(shown(), ["Bb", "Aa"]);
  putBack("Dd");
  putBack("Cc");
  assert.deepEqual(shown(), ["Dd", "Cc", "Bb", "Aa"]);
  assert.equal(page("Cc")!.created, cc);
  assert.equal(page("Dd/Under")!.created, under);
  assert.deepEqual(orders(), [["mac-1", "Dd", "name"]]);
});

test("the pages beside it were put in another order meanwhile: it goes back to the place it had in the list, and they keep their order", () => {
  const { op, make, shown, place, undo } = setup();
  for (const title of ["Aa", "Bb", "Cc", "Dd"]) make(title);
  place(["Aa", "Bb", "Cc", "Dd"]);
  op("note.delete", { id: "Cc" });
  place(["Dd", "Bb", "Aa"]);
  undo("Cc");
  assert.deepEqual(shown(), ["Dd", "Bb", "Cc", "Aa"], "third, as before");
  // Two gone and put back in the order they went: nobody has taken their places, so nobody moves.
  op("note.delete", { id: "Dd" });
  op("note.delete", { id: "Cc" });
  undo("Dd");
  undo("Cc");
  assert.deepEqual(shown(), ["Dd", "Bb", "Cc", "Aa"]);
});

test("a page above it was renamed meanwhile: what is put back goes under the new name", () => {
  const { op, make, page, shown, place, putBack, sort, orders, addedOn } = setup();
  make("Course");
  for (const title of ["One", "Two", "Three"]) make(title, "Course");
  make("Deep", "Course/Two");
  place(["Two", "Three", "One"], "Course");
  sort("mac-1", "Course/Two", "name");
  const deep = addedOn("Course/Two/Deep", "2022-05-06");
  op("note.delete", { id: "Course/Two" });
  op("note.move", { id: "Course", title: "Lectures" });
  putBack("Lectures/Two");
  assert.deepEqual(shown("Lectures"), ["Two", "Three", "One"]);
  assert.equal(page("Lectures/Two/Deep")!.created, deep);
  assert.deepEqual(orders(), [["mac-1", "Lectures/Two", "name"]]);
});

test("a new page by a deleted one's name does not get what the old one had; the old one, put back once the name is free, does", () => {
  const { world, op, make, page, place, sort, orders, addedOn } = setup();
  for (const title of ["Aa", "Bb"]) make(title);
  make("Under", "Bb");
  place(["Bb", "Aa"]);
  sort("mac-1", "Bb", "name");
  const old = addedOn("Bb", "2020-01-02");
  op("note.delete", { id: "Bb" });
  make("Bb");
  assert.equal(page("Bb")!.rank, null);
  assert.ok(page("Bb")!.created! > old);
  assert.deepEqual(orders(), []);
  // The old one is not put back over it, and nothing of it is.
  const first = listHistory(world, "Bb").findLast((one) => one.kind === "delete")!;
  assert.throws(() => op("note.undo", { entry: first.id }), { name: "Refused", code: "exists" });
  assert.equal(page("Bb")!.rank, null);
  assert.deepEqual(orders(), []);
  op("note.delete", { id: "Bb" });
  op("note.undo", { entry: first.id });
  assert.equal(page("Bb")!.rank, 0);
  assert.equal(page("Bb")!.created, old);
  assert.deepEqual(orders(), [["mac-1", "Bb", "name"]]);
});

test("a page taken out of the trash by hand meanwhile leaves nothing for a new page by its name", () => {
  const { root, world, op, make, page, place, undo } = setup();
  make("Course");
  for (const title of ["One", "Two"]) make(title, "Course");
  place(["Two", "One"], "Course");
  op("note.delete", { id: "Course" });
  rmSync(join(root, listHistory(world, "Course").find((one) => one.kind === "delete")!.extra.place, "Course", "Two.md"));
  undo("Course");
  assert.equal(page("Course/One")!.rank, 1);
  make("Two", "Course");
  assert.equal(page("Course/Two")!.rank, null);
});

test("what a page gets back is kept in its history entry only: not told to devices, in the event or in the page's history", () => {
  const { world, op, make, place } = setup();
  make("Aa");
  place(["Aa"]);
  op("note.delete", { id: "Aa" });
  const [entry] = listHistory(world, "Aa");
  assert.deepEqual(Object.keys(entry.extra), ["place"]);
  const event = world.db.prepare("SELECT payload FROM core_events WHERE kind = 'note.deleted'").get()!;
  assert.deepEqual(Object.keys(JSON.parse(event.payload as string)), ["page", "place"]);
});
