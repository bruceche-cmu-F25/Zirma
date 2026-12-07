/** Starting a page (docs/design/notes-agent.md §3.3, §3.3b): the ways to start one are the user's (a sample, theirs to
 * change and set back, kept apart from the old words beside them), and a write by Zirma into a page that had no words says
 * so, so the page can offer to take the draft back. Temporary folder of made-up pages; no model. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { runTools, type ModuleServices } from "@zirma/module-kit";
import { createNotesModule, oldRules } from "../src/index.ts";
import { forgetOldRules } from "../src/guide.ts";
import { setStarters, starters, STARTERS_MAX } from "../src/starters.ts";

async function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "zirma-draft-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  t.after(() => world.close());
  writeFileSync(join(root, "Empty.md"), "---\nicon: book\n---\n\n");
  writeFileSync(join(root, "Full.md"), "My line.\n");
  await module.sync!.run(world, {} as ModuleServices, new AbortController().signal);
  const put = async (open: string, text: string) => {
    const run = submitRun(world, { requestId: `put-${open}`, goal: "记成笔记", profile: "assistant", context: { view: "note.list", open: { id: open } } }).run;
    world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + 60_000).toISOString(), run.id);
    await withCoreContext({ actor: "alfred", run: { id: run.id, owner: "test" } }, async () => String(await runTools(world, [module]).find((one) => one.name === "note_put")!.execute({ text }, new AbortController().signal)));
    return world.db.prepare("SELECT payload FROM core_events WHERE kind = 'note.edited' ORDER BY rowid DESC LIMIT 1").get();
  };
  return { world, put };
}

test("the ways to start a page: the sample, the user's own (cleaned), none at all, and back to the sample, old words untouched", async (t) => {
  const { world } = await setup(t);
  assert.deepEqual(starters(world, "zh"), { list: ["记成笔记", "讲给我听", "只要要点", "做成对照表"], sample: ["记成笔记", "讲给我听", "只要要点", "做成对照表"], custom: false });
  // Words on tidying a user saved before v0.4 (writing-style.md), in the same row.
  world.db.prepare("INSERT INTO note_rules (one, tidy, at) VALUES (1, ?, ?)").run("我的规矩", "2026-01-01T00:00:00Z");
  const mine = setStarters(world, ["  记成笔记 ", "", "讲给我听", "记成笔记", "画成一张图"], "zh");
  assert.deepEqual(mine.list, ["记成笔记", "讲给我听", "画成一张图"], "trimmed, empty ones and repeats dropped");
  assert.equal(mine.custom, true);
  assert.equal(setStarters(world, Array.from({ length: 20 }, (_, i) => `第 ${i} 种`), "zh").list.length, STARTERS_MAX);
  assert.deepEqual(setStarters(world, [], "zh").list, [], "none at all is the user's choice too");
  assert.equal(oldRules(world).keep, "我的规矩", "the phrases leave the old words alone");
  // Removing the old words leaves the phrases.
  forgetOldRules(world, "keep");
  assert.equal(oldRules(world).keep, null);
  assert.deepEqual(starters(world, "zh"), { list: [], sample: ["记成笔记", "讲给我听", "只要要点", "做成对照表"], custom: true });
  assert.equal(setStarters(world, null, "zh").custom, false);
  assert.deepEqual(starters(world, "en").list, ["Keep as a note", "Explain it to me", "Just the key points", "Make a comparison table"]);
});

test("a write by Zirma says which change it is, and whether it drafted a page that had no words", async (t) => {
  const { put } = await setup(t);
  const drafted = JSON.parse((await put("Empty", "# Kafka\n\n- partitions"))!.payload as string);
  assert.equal(drafted.page, "Empty");
  assert.equal(drafted.summary, "put");
  assert.equal(typeof drafted.entry, "string");
  assert.equal(drafted.drafted, true, "only properties before: an empty page");
  const added = JSON.parse((await put("Full", "- more"))!.payload as string);
  assert.equal(added.page, "Full");
  assert.equal(added.drafted, undefined);
});
