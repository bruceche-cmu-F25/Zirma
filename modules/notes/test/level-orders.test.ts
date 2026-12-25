/** How the pages of each level are ordered is kept in the notes for each device (docs/design/notes-seams.md §3.5, §6):
 * it goes wherever its page moves, whoever moved it, and goes when the page does. Every library is a temporary folder
 * of made-up pages. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptProposal, CORE_MIGRATIONS, latestEventSeq, listEvents, listOpenProposals, openWorld, type World } from "@zirma/core";
import { applyStep, assistantTools, invokeOp } from "@zirma/module-kit";
import { createNotesModule, indexLibrary, type LevelOrder, type NotesSnapshot } from "../src/index.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "zirma-level-orders-test-"));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  const { library } = module.library(world);
  const write = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, `${path}.md`), text); };
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const sort = (device: string, level: string, order: LevelOrder["order"]) => op("note.sort", { device, level, order });
  const orders = () => (module.snapshot!(world) as NotesSnapshot).orders;
  write("Course", "Lectures.\n");
  write("Course/Week 1", "Sets.\n");
  write("Course/Week 1/Notes", "Notes.\n");
  write("Archive", "Old things.\n");
  indexLibrary(world, library);
  return { root, world, library, module, op, sort, orders };
}

test("each device keeps its own order for each level; back to the order of every level, nothing is kept for it", () => {
  const { sort, orders } = setup();
  assert.deepEqual(sort("mac-1", "Course", "name"), { ok: true });
  sort("mac-1", "", "added");
  sort("phone-1", "Course", "modified");
  sort("mac-1", "zirma_notes", "modified");
  assert.deepEqual(orders(), [
    { device: "mac-1", level: "", order: "added" },
    { device: "mac-1", level: "Course", order: "name" },
    { device: "mac-1", level: "zirma_notes", order: "modified" },
    { device: "phone-1", level: "Course", order: "modified" },
  ]);
  sort("mac-1", "Course", "place");
  assert.ok(!orders()!.some((row) => row.device === "mac-1" && row.level === "Course"), "the order of every level: no row");
  // With an order for every level, a level set back to it keeps no row, and one set to 「yours」 keeps one.
  sort("mac-1", "*", "name");
  sort("mac-1", "Course", "name");
  sort("mac-1", "Archive", "place");
  assert.deepEqual(orders()!.filter((row) => row.device === "mac-1").map((row) => [row.level, row.order]), [["", "added"], ["*", "name"], ["Archive", "place"], ["zirma_notes", "modified"]]);
  assert.throws(() => sort("mac-1", "Nowhere", "name"), { name: "Refused", code: "missing" }, "a level under no page is refused");
  assert.throws(() => sort("not a device", "Course", "name"), /device/);
});

test("a level's order chosen in one window is told, so the device's other windows follow; a refused one is not", () => {
  const { world, sort } = setup();
  const after = latestEventSeq(world);
  sort("mac-1", "Course", "name");
  sort("mac-1", "Course", "place");
  assert.throws(() => sort("mac-1", "Nowhere", "name"), { name: "Refused", code: "missing" });
  assert.deepEqual(listEvents(world, { after }).events.map((event) => [event.kind, event.subject, event.payload]), [
    ["note.sorted", "note:library", { device: "mac-1", level: "Course", order: "name" }],
    ["note.sorted", "note:library", { device: "mac-1", level: "Course", order: "place" }],
  ]);
});

test("a level's order follows its page when Zirma moves it, and when the folder is seen moved", async () => {
  const { root, world, library, module, sort, orders } = setup();
  sort("mac-1", "Course", "name");
  sort("mac-1", "Course/Week 1", "added");
  sort("phone-1", "Course", "modified");
  // Zirma proposes the move, the user says yes: the orders of Course and of the pages under it go along.
  const propose = assistantTools(world, [module]).find((tool) => tool.name === "propose")!;
  const said = String(await propose.execute({ title: "Tidy?", summary: "", calls: [{ tool: "note_move", params: { page: "Course", under: "Archive" } }] }, new AbortController().signal));
  assert.doesNotMatch(said, /error|not found/i, said);
  const [move] = listOpenProposals(world);
  assert.equal(acceptProposal(world, move.id, (step) => { applyStep(world, [module], step); }).state, "executed");
  assert.deepEqual(orders()!.map((row) => [row.device, row.level, row.order]), [
    ["mac-1", "Archive/Course", "name"], ["mac-1", "Archive/Course/Week 1", "added"], ["phone-1", "Archive/Course", "modified"],
  ]);
  // Renamed in another app (a sync service, Finder): the page is recognised by its words and its order follows.
  renameSync(join(root, "Archive", "Course.md"), join(root, "Archive", "Lectures.md"));
  renameSync(join(root, "Archive", "Course"), join(root, "Archive", "Lectures"));
  indexLibrary(world, library);
  assert.deepEqual(orders()!.map((row) => [row.device, row.level, row.order]), [
    ["mac-1", "Archive/Lectures", "name"], ["mac-1", "Archive/Lectures/Week 1", "added"], ["phone-1", "Archive/Lectures", "modified"],
  ]);
});

test("deleting a page deletes the order of the pages under it, on every device; the pages beside it keep theirs", () => {
  const { root, world, library, op, sort, orders } = setup();
  sort("mac-1", "Course/Week 1", "name");
  sort("phone-1", "Course/Week 1", "added");
  sort("mac-1", "Archive", "modified");
  assert.equal(op("note.delete", { id: "Course/Week 1" }).error, undefined);
  assert.deepEqual(orders()!.map((row) => row.level), ["Archive"]);
  // Deleted in another app: the same.
  sort("mac-1", "Course", "added");
  renameSync(join(root, "Course.md"), join(root, "..", `gone-${Date.now()}.md`));
  indexLibrary(world, library);
  assert.deepEqual(orders()!.map((row) => row.level), ["Archive"]);
});
