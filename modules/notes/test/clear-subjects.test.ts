/** The upgrade that clears what Zirma's notes pass made before it kept only the page about the user
 * (notes-two-layers.md 4.5, 2026-12-10): its pages on subjects go to the trash once, the page about the user stays, its
 * suggestions on the user's pages close, and a page the user takes back is not cleared again.
 * Every library is a temporary folder of made-up pages; the world is a file, opened once before the upgrade and once after. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, listOpenProposals, openWorld, type World } from "@zirma/core";
import { aboutId, createNotesModule, indexLibrary, openSuggestions, ZIRMA_DIR } from "../src/index.ts";
import { flipHistory } from "../src/history.ts";
import { keepPage, suggestEdit, suggestMove, suggestRemember } from "../src/layer.ts";

const UPGRADE = "note:20";

/** A world as an older Zirma left it: two pages on subjects, the page about the user, and suggestions waiting. */
function before() {
  const root = mkdtempSync(join(tmpdir(), "zirma-clear-test-"));
  const path = join(mkdtempSync(join(tmpdir(), "zirma-clear-world-")), "world.db");
  const old = createNotesModule({ defaultRoot: root });
  const world = openWorld(path, [...CORE_MIGRATIONS, ...old.migrations.filter((one) => one.id !== UPGRADE)]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', '\"zh\"', '2026-01-01T00:00:00Z')").run();
  const { library } = old.library(world);
  const write = (id: string, text: string) => { mkdirSync(join(root, id, ".."), { recursive: true }); writeFileSync(join(root, `${id}.md`), text); };
  write("手冲/V60 参数", "粉水比 1:15，水温 92 度。\n");
  write("周末想试的", "- 水温试试 94 度\n");
  write("手冲", "周末在家冲咖啡。\n");
  indexLibrary(world, library);
  const line = { text: "常用 V60，粉水比 1:15", sources: ["V60 参数"] };
  assert.ok(keepPage(world, library, { title: "咖啡", sections: [{ lines: [line] }], why: "x" }, "zh").ok);
  assert.ok(keepPage(world, library, { title: "周末", sections: [{ lines: [{ text: "想试 94 度", sources: ["周末想试的"] }] }], why: "x" }, "zh").ok);
  assert.match(suggestEdit(world, library, { page: "手冲/V60 参数", find: "水温 92 度", replace: "水温 92–94 度", reason: "r", sources: ["周末想试的"] }), /Suggested/);
  assert.match(suggestMove(world, { page: "周末想试的", under: "手冲", reason: "r" }), /Suggested/);
  assert.match(suggestRemember(world, library, { fact: "喜欢手冲", from: "一封信" }, "zh"), /Asked/);
  // One from before the changes became proposals (notes-suggestions.md S2), still in the notes' own table.
  world.db.prepare("INSERT INTO note_suggestions (id, page, kind, find, replace, reason, key, state, at) VALUES ('old', '手冲', 'edit', '周末', '每个周末', 'r', 'k', 'open', '2026-12-01T00:00:00Z')").run();
  assert.equal(listOpenProposals(world).length, 2);
  assert.deepEqual(openSuggestions(world, library).map((one) => one.kind).sort(), ["edit", "remember"]);
  world.close();
  return { root, path };
}

/** The same world opened by this Zirma: the upgrade runs, and the folder is opened as the app opens it. */
function after(root: string, path: string): { world: World; library: ReturnType<ReturnType<typeof createNotesModule>["library"]>["library"] } {
  const module = createNotesModule({ defaultRoot: root });
  const world = openWorld(path, [...CORE_MIGRATIONS, ...module.migrations]);
  return { world, library: module.library(world).library };
}

test("after the upgrade, Zirma's pages on subjects are in the trash, the page about the user is not, and its edits and moves no longer wait", () => {
  const { root, path } = before();
  assert.ok(existsSync(join(root, ZIRMA_DIR, "咖啡.md")));
  const { world, library } = after(root, path);

  assert.ok(!existsSync(join(root, ZIRMA_DIR, "咖啡.md")));
  assert.ok(!existsSync(join(root, ZIRMA_DIR, "周末.md")));
  assert.ok(existsSync(join(root, `${aboutId("zh")}.md`)), "the page about the user stays");
  assert.ok(existsSync(join(root, "手冲.md")), "the user's pages stay");
  const deleted = world.db.prepare("SELECT page FROM note_history WHERE kind = 'delete' ORDER BY page").all().map((row) => row.page);
  assert.deepEqual(deleted, [`${ZIRMA_DIR}/周末`, `${ZIRMA_DIR}/咖啡`], "each as a step the user can take back");
  assert.deepEqual(listOpenProposals(world), [], "the edit and the move no longer wait");
  assert.deepEqual(world.db.prepare("SELECT DISTINCT state FROM core_proposals").all().map((row) => row.state), ["expired"], "taken back, not a no from the user");
  assert.deepEqual(openSuggestions(world, library).map((one) => one.kind), ["remember"], "a fact to remember still waits for a yes");
  assert.equal(world.db.prepare("SELECT count(*) AS n FROM note_pending").get()!.n, 0, "done once");
  world.close();
});

test("a page taken back from the trash is not cleared again on the next start", () => {
  const { root, path } = before();
  const first = after(root, path);
  const step = first.world.db.prepare("SELECT id FROM note_history WHERE kind = 'delete' AND page = ?").get(`${ZIRMA_DIR}/咖啡`)!.id as string;
  flipHistory(first.world, first.library, step, false);
  assert.ok(existsSync(join(root, ZIRMA_DIR, "咖啡.md")));
  first.world.close();

  const again = after(root, path);
  assert.ok(existsSync(join(root, ZIRMA_DIR, "咖啡.md")));
  again.world.close();
});

test("a new world has nothing to clear and does not try again", () => {
  const root = mkdtempSync(join(tmpdir(), "zirma-clear-test-"));
  const module = createNotesModule({ defaultRoot: root });
  const world = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  module.library(world);
  assert.equal(world.db.prepare("SELECT count(*) AS n FROM note_pending").get()!.n, 0);
  world.close();
});
