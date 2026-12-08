import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import { ASSISTANT_ACTOR } from "@zirma/module-kit";
import { createNotesModule } from "../src/index.ts";

function setup() {
  const notes = createNotesModule({ defaultRoot: mkdtempSync(join(tmpdir(), "zirma-notes-door-")) });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations]);
  return { notes, world };
}

test("the notes' door makes a page and answers its fingerprint", () => {
  const { notes, world } = setup();
  const made = notes.create(world, { parent: null, title: "Trip", text: "Kyoto\n" });
  const read = notes.library(world).library.read(made.id)!;
  assert.equal(read.text, "Kyoto\n");
  assert.equal(made.fp, read.fp);
  assert.ok(notes.pages(world).some((page) => page.id === made.id));
  assert.equal(notes.history(world, made.id)[0].kind, "create");
});

test("a save through the door is indexed and kept in history, as the user's or as Zirma's", () => {
  const { notes, world } = setup();
  const { id, fp } = notes.create(world, { parent: null, title: "Plan", text: "one\n" });
  const mine = notes.save(world, { id, base: fp, text: "one\ntwo\n" });
  assert.ok(mine.ok);
  const theirs = notes.save(world, { id, base: mine.ok ? mine.fp : null, text: "one\ntwo\nthree\n", by: ASSISTANT_ACTOR, why: "Tidied" });
  assert.ok(theirs.ok);
  const [last, before] = notes.history(world, id);
  assert.deepEqual([last.actor, last.summary, before.actor], [ASSISTANT_ACTOR, "Tidied", "user"]);
  assert.equal(notes.pages(world).find((page) => page.id === id)?.first, "one two three");
});

test("a save over a version that is gone is refused", () => {
  const { notes, world } = setup();
  const { id, fp } = notes.create(world, { parent: null, title: "Page", text: "a\n" });
  assert.ok(notes.save(world, { id, base: fp, text: "b\n" }).ok);
  const stale = notes.save(world, { id, base: fp, text: "c\n" });
  assert.equal(stale.ok, false);
  assert.equal(!stale.ok && stale.reason, "changed");
});

test("moving, trashing and restoring go through the door", () => {
  const { notes, world } = setup();
  const { id } = notes.create(world, { parent: null, title: "Old", text: "x\n" });
  const moved = notes.move(world, { id, title: "New" });
  assert.equal(moved.id, "New");
  const { entry } = notes.trash(world, moved.id);
  assert.ok(entry);
  assert.equal(notes.library(world).library.read("New"), null);
  assert.deepEqual(notes.restore(world, entry!), { ok: true });
  assert.equal(notes.library(world).library.read("New")?.text, "x\n");
});
