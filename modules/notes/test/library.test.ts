/** The library and its index (docs/research/notes-editor.md §4, tests 4b, 5, 9 and 10; notes-two-layers.md 4.6):
 * saves never write over a file that changed, a rename takes its links along and says which it could not, short
 * Chinese words are found, and a change can be taken back while its lines are as it left them. Every library is a
 * temporary folder of made-up pages. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync, rmSync, existsSync, mkdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptProposal, getProposal, latestEventSeq, listEvents, runCommand, CORE_MIGRATIONS, listOpenProposals, openProposal, openWorld, type World } from "@zirma/core";
import { parsePage } from "../src/markdown/index.ts";
import { applyStep, assistantTools, invokeOp, runQuery } from "@zirma/module-kit";
import { createNotesModule, createPage, indexLibrary, Library, listHistory, listPages, savePage, ZIRMA_DIR, type DeletedPage, type NotesSnapshot, type PageDetail } from "../src/index.ts";
import { fingerprint } from "../src/library.ts";
import { moveOf } from "../src/moves.ts";
import { pageDetail, syncLibrary } from "../src/page-index.ts";
import { searchPages } from "../src/search.ts";
import { flipHistory, swapBack } from "../src/history.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "zirma-notes-test-"));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', '\"en\"', '2026-01-01T00:00:00Z')").run();
  const { library, id } = module.library(world);
  const write = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, `${path}.md`), text); };
  const index = () => indexLibrary(world, library);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const query = <T>(name: string, input: unknown) => runQuery([module], world, name, input) as T;
  return { root, module, world, library, libraryId: id, write, index, op, query };
}

/** `act`, with `during` called in the instant each save swaps a page's new text in (writes.ts): where another app's
 * write is the one race left. */
function atSwap<T>(during: (page: string) => void, act: () => T): T {
  Library.prototype.beforeSwap = during;
  try { return act(); } finally { delete Library.prototype.beforeSwap; }
}

test("a new library is the folder, Zirma's layer in it, and a .gitignore for About you", () => {
  const { root } = setup();
  assert.ok(existsSync(join(root, ZIRMA_DIR)));
  assert.match(readFileSync(join(root, ".gitignore"), "utf8"), /zirma_notes\/关于你\.md/);
});

test("the index lists pages in pages, folders as pages, skips hidden things, and resolves alias links", () => {
  const { write, index, world, module, root } = setup();
  write("手冲", "---\nicon: cup\n---\n周末在家冲咖啡的记录。\n");
  write("手冲/V60 参数", "水温 92 度。见 [[项目|别名]] 和 [[手冲]]。\n");
  write("项目", "# 项目\n");
  mkdirSync(join(root, "只有文件夹/里面"), { recursive: true });
  writeFileSync(join(root, "只有文件夹/里面/一页.md"), "x\n");
  mkdirSync(join(root, ".obsidian"), { recursive: true });
  writeFileSync(join(root, ".obsidian/workspace.md"), "hidden\n");
  write(`${ZIRMA_DIR}/咖啡`, "- 常用 V60（[[V60 参数]]）\n");
  index();
  const snapshot = module.snapshot!(world) as NotesSnapshot;
  const byId = new Map(snapshot.pages.map((page) => [page.id, page]));
  assert.deepEqual([...byId.keys()].sort(), ["手冲", "手冲/V60 参数", "只有文件夹", "只有文件夹/里面", "只有文件夹/里面/一页", "项目", `${ZIRMA_DIR}/咖啡`, `${ZIRMA_DIR}/About you`].sort());
  assert.equal(byId.get("手冲/V60 参数")!.parent, "手冲");
  assert.equal(byId.get("手冲")!.icon, "cup");
  assert.equal(byId.get("只有文件夹")!.file, false);
  assert.equal(byId.get(`${ZIRMA_DIR}/咖啡`)!.zirma, true);
  assert.equal(byId.get(`${ZIRMA_DIR}/咖啡`)!.parent, null);
  // The link with an alias is a mention of 项目; Zirma's page mentions V60 参数, listed after the user's own.
  const detail = (id: string) => runQuery([module], world, "note.page", { id }) as PageDetail;
  assert.deepEqual(detail("项目").mentions.map((page) => page.id), ["手冲/V60 参数"]);
  assert.deepEqual(detail("手冲").mentions.map((page) => page.id), ["手冲/V60 参数"]);
  assert.deepEqual(detail("手冲/V60 参数").mentions.map((page) => page.id), [`${ZIRMA_DIR}/咖啡`]);
});

test("10. two-character Chinese words are found; longer ones use the index", () => {
  const { write, index, world } = setup();
  write("周会", "今天的会议记录：许可证对比。\n");
  write("Reading", "Chapter one is about two systems.\n");
  index();
  assert.deepEqual(searchPages(world, "会议").map((hit) => hit.id), ["周会"]);
  assert.deepEqual(searchPages(world, "会议记").map((hit) => hit.id), ["周会"]);
  assert.equal(searchPages(world, "会议记").length, 1);
  assert.deepEqual(searchPages(world, "two systems").map((hit) => hit.id), ["Reading"]);
  assert.deepEqual(searchPages(world, "周会").map((hit) => hit.id), ["周会"], "titles are searched");
  assert.equal(searchPages(world, "100%_").length, 0, "LIKE wildcards are words");
  assert.equal(searchPages(world, "\"quote").length, 0);
});

test("10b. pages are ranked before the limit: named by the words first, then more of them in the name, then the words' weight in the page", () => {
  const { write, index, world } = setup();
  // Forty pages that only mention the word, read in before the pages named by it.
  for (let i = 0; i < 40; i++) write(`Area/Note ${i}`, `A line about coffee, number ${i}.\n`);
  write("Shop/Grinder", "Coffee coffee coffee: the grinder, the coffee and more coffee.\n");
  write("Zzz/Coffee brewing", "My main page.\n");
  write("Zzz/Coffee", "The page.\n");
  index();
  assert.deepEqual(searchPages(world, "coffee", { limit: 3 }).map((hit) => hit.id), ["Zzz/Coffee", "Zzz/Coffee brewing", "Shop/Grinder"],
    "the name, then a name with the word, then the page that says it most");
  assert.deepEqual(searchPages(world, "COFFEE", { limit: 1 }).map((hit) => hit.id), ["Zzz/Coffee"], "case does not matter");

  write("Brewing notes", "Coffee and tea.\n");
  index();
  assert.deepEqual(searchPages(world, "brewing coffee").map((hit) => hit.id), ["Zzz/Coffee brewing", "Brewing notes"], "both words in the name before one");

  // Words too short for the index ("会议") are ranked by how often they occur; then by name.
  write("周会", "会议。\n");
  write("记录/长的", "会议、会议、会议，还是会议。\n");
  write("记录/短的", "一次会议。\n");
  index();
  assert.deepEqual(searchPages(world, "会议").map((hit) => hit.id), ["记录/长的", "周会", "记录/短的"]);
});

test("10c. a query with a word the notes do not have finds the pages with some of its words only when asked, and says so", () => {
  const { write, index, world } = setup();
  write("Kyoto trip", "Temples and tea.\n");
  write("V60", "Coffee: 15 g, 250 ml, 93 °C.\n");
  write("Beans", "Roasted light.\nCoffee from Kyoto; coffee again.\n");
  index();
  assert.equal(searchPages(world, "coffee kyoto weekend").length, 0, "every word, as before, for the search box");
  const some = searchPages(world, "coffee kyoto weekend", { some: true });
  assert.deepEqual(some.map((hit) => hit.id), ["Beans", "Kyoto trip", "V60"], "more of the words first, then the words in the name");
  assert.ok(some.every((hit) => hit.some));
  assert.equal(some[0].line, "Coffee from Kyoto; coffee again.", "the line with the most of the words");
  // Every word found: nothing is marked.
  assert.equal(searchPages(world, "coffee kyoto", { some: true })[0].some, undefined);
  // Within the pages of a conversation, the same.
  assert.deepEqual(searchPages(world, "coffee kyoto weekend", { some: true, pages: new Set(["V60", "Kyoto trip"]) }).map((hit) => hit.id), ["Kyoto trip", "V60"]);
});

test("5a. a save from a file that changed since is refused, and the file on disk is not replaced", () => {
  const { write, index, world, library, libraryId } = setup();
  write("页", "原来的\n");
  index();
  const opened = library.read("页")!;
  writeFileSync(join(library.root, "页.md"), "别处改了\n");
  const answer = savePage(world, library, libraryId, { library: libraryId, id: "页", base: opened.fp, text: "我改的\n" });
  assert.equal(answer.ok, false);
  assert.ok(!answer.ok && answer.reason === "changed" && answer.current?.text === "别处改了\n");
  assert.equal(readFileSync(join(library.root, "页.md"), "utf8"), "别处改了\n");
});

test("5b. two saves from the same version: the first goes in, the second is refused", () => {
  const { write, index, world, library, libraryId } = setup();
  write("页", "v0\n");
  index();
  const base = library.read("页")!.fp;
  const first = savePage(world, library, libraryId, { library: libraryId, id: "页", base, text: "phone\n" });
  const second = savePage(world, library, libraryId, { library: libraryId, id: "页", base, text: "desktop\n" });
  assert.ok(first.ok);
  assert.ok(!second.ok && second.reason === "changed");
  assert.equal(readFileSync(join(library.root, "页.md"), "utf8"), "phone\n");
});

test("5c. three autosaves in a row, each from the last one's fingerprint, all go in", () => {
  const { write, index, world, library, libraryId } = setup();
  write("页", "a\n");
  index();
  let base: string = library.read("页")!.fp;
  for (const text of ["ab\n", "abc\n", "abcd\n"]) {
    const answer = savePage(world, library, libraryId, { library: libraryId, id: "页", base, text });
    assert.ok(answer.ok);
    base = answer.fp;
  }
  assert.equal(readFileSync(join(library.root, "页.md"), "utf8"), "abcd\n");
  assert.equal(listHistory(world, "页").length, 1, "saves close together are one change");
});

test("5d. after the library changed, a late save meant for the old one is refused, even for the same path", () => {
  const { write, index, world, library, libraryId, op } = setup();
  write("页", "same\n");
  index();
  const base = library.read("页")!.fp;
  const other = mkdtempSync(join(tmpdir(), "zirma-notes-other-"));
  writeFileSync(join(other, "页.md"), "same\n");
  const changed = op("note.library", { root: other });
  assert.notEqual(changed.id, libraryId);
  const late = savePage(world, new Library(other), changed.id as string, { library: libraryId, id: "页", base, text: "late\n" });
  assert.ok(!late.ok && late.reason === "library");
  assert.equal(readFileSync(join(other, "页.md"), "utf8"), "same\n");
});

test("5e. another app writing in the very moment of a save: its version stays, and the save is said not written", () => {
  const { write, index, world, library, libraryId } = setup();
  write("页", "v0\n");
  index();
  const base = library.read("页")!.fp;
  const answer = atSwap(() => writeFileSync(join(library.root, "页.md"), "obsidian wrote this\n"),
    () => savePage(world, library, libraryId, { library: libraryId, id: "页", base, text: "mine\n" }));
  assert.ok(!answer.ok && answer.reason === "changed");
  assert.equal(answer.current?.text, "obsidian wrote this\n", "the editor is given theirs, to merge with its own");
  assert.equal(readFileSync(join(library.root, "页.md"), "utf8"), "obsidian wrote this\n", "their words stay in the file");
  assert.deepEqual(listHistory(world, "页"), [], "nothing is recorded that is not in the file");
  assert.deepEqual(searchPages(world, "obsidian").map((hit) => hit.id), ["页"], "the index reads the file as it is");
  const versions = join(library.root, ".trash/.versions");
  assert.ok(!existsSync(versions) || readdirSync(versions).length === 0, "nothing is left aside");
});

test("another app writing in the very moment an undo or a ticked to-do is saved: theirs is put back, and nothing is recorded as done", async () => {
  const { write, index, world, library, libraryId, root } = setup();
  const { setTaskChecked } = await import("../src/tasks.ts");
  const { taskRef } = await import("../src/markdown/index.ts");
  write("页", "a\n\n- [ ] task\n");
  index();
  assert.ok(savePage(world, library, libraryId, { library: libraryId, id: "页", base: library.read("页")!.fp, text: "b\n\n- [ ] task\n" }).ok);
  const theirs = "OTHER APP\n\n- [ ] task\n";
  /** `act`, whose save of the page meets another app writing `words` in the instant of its swap. */
  const meetAnother = <T>(words: string, act: () => T) => atSwap(() => writeFileSync(join(root, "页.md"), words), act);
  const [edit] = listHistory(world, "页");
  assert.throws(() => meetAnother(theirs, () => flipHistory(world, library, edit.id)), { name: "Refused", code: "changed" });
  assert.equal(library.read("页")!.text, theirs, "their words are back in place, not set aside");
  assert.equal(listHistory(world, "页")[0].undone, false, "the change is not marked taken back");

  index();
  const ref = taskRef(libraryId, "页", parsePage(theirs).blocks.map((source) => source.block), 1)!;
  const entries = listHistory(world, "页").length;
  const again = "OTHER APP, again\n\n- [ ] task\n";
  assert.equal(meetAnother(again, () => setTaskChecked(world, library, libraryId, ref, true)), false);
  assert.equal(library.read("页")!.text, again);
  assert.equal(listHistory(world, "页").length, entries, "no tick in the history that is not in the file");
});

test("an ordinary save leaves nothing behind in .trash/.versions", () => {
  const { write, index, world, library, libraryId } = setup();
  write("页", "v0\n");
  index();
  const answer = savePage(world, library, libraryId, { library: libraryId, id: "页", base: library.read("页")!.fp, text: "v1\n" });
  assert.ok(answer.ok);
  assert.ok(!existsSync(join(library.root, ".trash/.versions")) || readdirSync(join(library.root, ".trash/.versions")).length === 0);
});

test("Zirma's layer cannot be written by a save from the editor", () => {
  const { write, index, world, library, libraryId } = setup();
  write(`${ZIRMA_DIR}/咖啡`, "- x\n");
  index();
  const answer = savePage(world, library, libraryId, { library: libraryId, id: `${ZIRMA_DIR}/咖啡`, base: library.read(`${ZIRMA_DIR}/咖啡`)!.fp, text: "mine now\n" });
  assert.ok(!answer.ok && answer.reason === "zirma");
});

test("paths that would leave the library are refused", () => {
  const { library } = setup();
  for (const bad of ["../escape", "a/../../b", ".obsidian/x", "/abs", "a//b"]) assert.throws(() => library.file(bad), /library|Outside/, bad);
});

test("9. a rename takes the links along; a page being changed elsewhere is skipped and named", () => {
  const { write, index, library, op } = setup();
  write("旧名", "内容\n");
  write("甲", "看 [[旧名]] 和 [[旧名|别名]] 还有 [[旧名#小节]]。\n");
  write("乙", "也提到 ![[旧名]]。\n");
  write("丙", "还有 [[旧名]]。\n");
  index();
  // Another app writes 丙 in the very instant the rename writes its link: the rename must not write over it.
  const result = atSwap((page) => { if (page === "丙") writeFileSync(join(library.root, "丙.md"), "别处刚改：[[旧名]]\n"); },
    () => op("note.move", { id: "旧名", title: "新名" }));
  assert.equal(result.id, "新名");
  assert.deepEqual((result.changed as string[]).sort(), ["乙", "甲"]);
  assert.deepEqual(result.skipped, ["丙"]);
  assert.equal(readFileSync(join(library.root, "甲.md"), "utf8"), "看 [[新名]] 和 [[新名|别名]] 还有 [[新名#小节]]。\n");
  assert.equal(readFileSync(join(library.root, "乙.md"), "utf8"), "也提到 ![[新名]]。\n");
  assert.equal(readFileSync(join(library.root, "丙.md"), "utf8"), "别处刚改：[[旧名]]\n");
  assert.ok(existsSync(join(library.root, "新名.md")) && !existsSync(join(library.root, "旧名.md")));
});

test("a title is the file name: a page whose properties say another title shows its file name", () => {
  const { write, index, world, module } = setup();
  write("文件名", "---\ntitle: 属性里的名字\n---\nx\n");
  index();
  const snapshot = module.snapshot!(world) as NotesSnapshot;
  assert.equal(snapshot.pages.find((page) => page.id === "文件名")!.title, "文件名");
});

test("pages in pages: a new sub-page makes the folder, a move takes the sub-pages, the trash takes both", () => {
  const { op, root, world, module } = setup();
  const parent = op("note.create", { title: "手冲" }).id as string;
  const child = op("note.create", { parent, title: "V60 参数" }).id as string;
  assert.equal(child, "手冲/V60 参数");
  assert.ok(existsSync(join(root, "手冲.md")) && existsSync(join(root, "手冲/V60 参数.md")));
  assert.equal(op("note.create", { title: "手冲" }).id, "手冲 2", "a taken name gets a number");
  const moved = op("note.move", { id: "手冲", parent: "手冲 2" });
  assert.equal(moved.id, "手冲 2/手冲");
  assert.ok(existsSync(join(root, "手冲 2/手冲/V60 参数.md")));
  op("note.delete", { id: "手冲 2" });
  const ids = (module.snapshot!(world) as NotesSnapshot).pages.map((page) => page.id);
  assert.deepEqual(ids, [`${ZIRMA_DIR}/About you`], "only the empty page about the user is left");
  assert.ok(readdirSync(join(root, ".trash")).length >= 1);
});

test("a page's time added is kept through saves and a rename, and pages indexed before it get one", async () => {
  const { op, world, module, library, libraryId, write, index } = setup();
  const created = (id: string) => (module.snapshot!(world) as NotesSnapshot).pages.find((page) => page.id === id)?.created;
  const first = op("note.create", { title: "第 1 讲" }).id as string;
  const added = created(first)!;
  assert.ok(added > 0 && Math.abs(added - Date.now()) < 60_000);
  await new Promise((resolve) => setTimeout(resolve, 20));
  // A save writes a new file (a new birth time on disk); the page keeps when it was added.
  const opened = pageDetail(world, library, libraryId, first);
  assert.equal(savePage(world, library, libraryId, { library: libraryId, id: first, base: opened.fp, text: "改过\n" }).ok, true);
  index();
  assert.equal(created(first), added);
  op("note.move", { id: first, title: "第一讲" });
  assert.equal(created("第一讲"), added, "a rename keeps it");
  // Indexed before the column was there: filled in on the next pass, from the history when that is earlier.
  write("外面写的", "别的应用写的\n");
  index();
  world.db.prepare("DELETE FROM note_added").run();
  world.db.prepare("UPDATE note_history SET at = '2020-01-01T00:00:00.000Z' WHERE page = '第一讲'").run();
  index();
  assert.equal(created("第一讲"), Date.parse("2020-01-01T00:00:00.000Z"));
  assert.ok(created("外面写的")! > Date.parse("2025-01-01"), "a page with no history: its file's birth time");
  // The background pass at start fills it in too, though no file changed.
  world.db.prepare("DELETE FROM note_added").run();
  assert.equal(await syncLibrary(world, library, libraryId, new AbortController().signal), true);
  assert.equal(created("第一讲"), Date.parse("2020-01-01T00:00:00.000Z"), "filled in by the background pass");
});

test("the order pages are dragged into is kept, follows a rename, and resets when a page moves under another", () => {
  const { op, world, module } = setup();
  for (const title of ["甲", "乙", "丙"]) op("note.create", { title });
  op("note.create", { parent: "甲", title: "子" });
  const order = (parent: string | null) => (module.snapshot!(world) as NotesSnapshot).pages
    .filter((page) => page.parent === parent && !page.zirma)
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.title.localeCompare(b.title)).map((page) => page.id);
  const byName = order(null);
  assert.equal(new Set(byName).size, 3, "never placed: by name");
  assert.deepEqual(op("note.order", { parent: null, ids: ["丙", "甲", "乙", "甲/子", "没有"] }), { ok: true, ids: ["丙", "甲", "乙"] }, "only the pages directly under it");
  assert.deepEqual(order(null), ["丙", "甲", "乙"]);
  op("note.order", { parent: "甲", ids: ["甲/子"] });
  op("note.move", { id: "甲", title: "甲甲" });
  assert.deepEqual(order(null), ["丙", "甲甲", "乙"], "a rename keeps its place");
  assert.equal((module.snapshot!(world) as NotesSnapshot).pages.find((page) => page.id === "甲甲/子")!.rank, 0, "the pages under it keep theirs");
  const [renamed] = listHistory(world, "甲甲");
  assert.deepEqual(op("note.undo", { entry: renamed.id }), { ok: true });
  assert.deepEqual(order(null), ["丙", "甲", "乙"], "taken back, it is still in its place");
  op("note.move", { id: "丙", parent: "乙" });
  assert.deepEqual(order(null), ["甲", "乙"]);
  assert.equal((module.snapshot!(world) as NotesSnapshot).pages.find((page) => page.id === "乙/丙")!.rank, null, "moved under another: after the pages there");
  assert.throws(() => op("note.order", { parent: ZIRMA_DIR, ids: [] }), { name: "Refused" }, "Zirma's pages are not reordered");
  op("note.delete", { id: "甲" });
  op("note.create", { title: "甲" });
  const rank = (id: string) => (module.snapshot!(world) as NotesSnapshot).pages.find((page) => page.id === id)?.rank;
  assert.equal(rank("甲"), null, "a new page by a deleted one's name does not take its old place");
  assert.equal(world.db.prepare("SELECT count(*) AS n FROM note_order WHERE id = '甲' OR id LIKE '甲/%'").get()!.n, 0, "nothing left behind for it or the pages under it");
});

test("the devices are told when pages are dragged into an order, and not when none were", () => {
  const { op, world } = setup();
  for (const title of ["甲", "乙"]) op("note.create", { title });
  const after = latestEventSeq(world);
  op("note.order", { parent: null, ids: ["乙", "甲"] });
  op("note.order", { parent: null, ids: ["没有"] });
  const told = listEvents(world, { after }).events;
  // On the library, not on a page: no page changed, so nothing that waits on one is out of date.
  assert.deepEqual(told.map((event) => [event.kind, event.subject, event.payload]), [["note.ordered", "note:library", { parent: null }]]);
});

test("a change is taken back while its lines are as it left them, and put back again", () => {
  const { write, index, world, library, libraryId, op } = setup();
  write("页", "第一行\n第二行\n第三行\n");
  index();
  let answer = savePage(world, library, libraryId, { library: libraryId, id: "页", base: library.read("页")!.fp, text: "第一行\n第二行改了\n第三行\n" });
  assert.ok(answer.ok);
  const [entry] = listHistory(world, "页");
  assert.deepEqual(entry.lines, [{ k: "del", text: "第二行" }, { k: "add", text: "第二行改了" }]);
  // A later change elsewhere in the page does not stop it.
  const later = Date.now();
  world.db.prepare("UPDATE note_history SET at = ? WHERE id = ?").run(new Date(later - 60 * 60_000).toISOString(), entry.id);
  answer = savePage(world, library, libraryId, { library: libraryId, id: "页", base: answer.ok ? answer.fp : "", text: "第一行\n第二行改了\n第三行\n第四行\n" });
  assert.ok(answer.ok);
  assert.deepEqual(op("note.undo", { entry: entry.id }), { ok: true });
  assert.equal(readFileSync(join(library.root, "页.md"), "utf8"), "第一行\n第二行\n第三行\n第四行\n");
  assert.deepEqual(op("note.undo", { entry: entry.id, redo: true }), { ok: true });
  assert.equal(readFileSync(join(library.root, "页.md"), "utf8"), "第一行\n第二行改了\n第三行\n第四行\n");
  // Once its lines change again, it cannot be taken back.
  writeFileSync(join(library.root, "页.md"), "第一行\n第二行又改了\n第三行\n第四行\n");
  index();
  assert.throws(() => flipHistory(world, library, entry.id), { name: "Refused", code: "changed" });
});

test("undoing a rename, a delete and a new page", () => {
  const { op, root, world } = setup();
  const id = op("note.create", { title: "页" }).id as string;
  op("note.move", { id, title: "新名" });
  const rename = listHistory(world, "新名").find((entry) => entry.kind === "rename")!;
  assert.deepEqual(op("note.undo", { entry: rename.id }), { ok: true });
  assert.ok(existsSync(join(root, "页.md")) && !existsSync(join(root, "新名.md")));
  op("note.delete", { id: "页" });
  const deleted = listHistory(world, "页").find((entry) => entry.kind === "delete")!;
  assert.deepEqual(op("note.undo", { entry: deleted.id }), { ok: true });
  assert.ok(existsSync(join(root, "页.md")));
  const created = listHistory(world, "页").find((entry) => entry.kind === "create")!;
  assert.deepEqual(op("note.undo", { entry: created.id }), { ok: true });
  assert.ok(!existsSync(join(root, "页.md")));
});

test("every way a page is renamed or moved is told to devices with where it went, and no other change is", () => {
  const { write, index, world, op } = setup();
  write("计划", "先看。\n");
  write("计划/细节", "再写。\n");
  write("归档", "旧的。\n");
  index();
  const last = () => moveOf(listEvents(world, { limit: 500 }).events.filter((event) => event.kind.startsWith("note.")).at(-1)!);
  op("note.move", { id: "计划", title: "安排" });
  assert.deepEqual(last(), { from: "计划", to: "安排", under: true });
  const rename = listHistory(world, "安排").find((entry) => entry.kind === "rename")!;
  op("note.undo", { entry: rename.id });
  assert.deepEqual(last(), { from: "安排", to: "计划", under: true });
  op("note.undo", { entry: rename.id, redo: true });
  assert.deepEqual(last(), { from: "计划", to: "安排", under: true });
  op("note.move", { id: "安排", parent: "归档" });
  assert.deepEqual(last(), { from: "安排", to: "归档/安排", under: true });
  op("note.delete", { id: "归档/安排" });
  assert.equal(last(), null);
  op("note.undo", { entry: listHistory(world, "归档/安排").find((entry) => entry.kind === "delete")!.id });
  assert.equal(last(), null, "put back, it is where it was");
});

test("a rename the page has moved on from is not taken back from the page that has its old name now", () => {
  const { op, library, world } = setup();
  op("note.create", { title: "初稿", body: "甲\n" });
  op("note.move", { id: "初稿", title: "二稿" });
  op("note.move", { id: "二稿", title: "定稿" });
  // Another page, with a page under it and a link to it, takes the name in between.
  op("note.create", { title: "二稿", body: "乙\n" });
  op("note.create", { title: "附件", parent: "二稿", body: "乙的子页\n" });
  op("note.create", { title: "索引", body: "见 [[二稿]]\n" });
  const files = () => Object.fromEntries(library.list().filter((one) => !one.id.startsWith(ZIRMA_DIR)).map((one) => [one.id, library.read(one.id)?.text]));
  const before = files();
  const [second, first] = listHistory(world, "定稿").filter((entry) => entry.kind === "rename");
  assert.deepEqual([first.extra.to, second.extra.to], ["二稿", "定稿"]);
  assert.throws(() => op("note.undo", { entry: first.id }), { name: "Refused", code: "changed" });
  assert.deepEqual(files(), before, "no page moved and no link changed");
  assert.equal(listHistory(world, "定稿").find((entry) => entry.id === first.id)!.undone, false);

  // The other way round: taken back, then named otherwise, it is not done again to a page that took the name since.
  op("note.undo", { entry: listHistory(world, op("note.move", { id: "索引", title: "目录" }).id as string).find((entry) => entry.kind === "rename")!.id });
  const again = listHistory(world, "索引").find((entry) => entry.kind === "rename")!;
  op("note.move", { id: "索引", title: "总表" });
  op("note.create", { title: "索引", body: "丙\n" });
  assert.throws(() => op("note.undo", { entry: again.id, redo: true }), { name: "Refused", code: "changed" });
  assert.match(library.read("索引")!.text, /丙/);
});

test("renames are taken back from the last one, and done again from the first", () => {
  const { op, library, world } = setup();
  op("note.create", { title: "甲" });
  op("note.move", { id: "甲", title: "乙" });
  op("note.move", { id: "乙", title: "丙" });
  const [second, first] = listHistory(world, "丙").filter((entry) => entry.kind === "rename").map((entry) => entry.id);
  const names = () => ["甲", "乙", "丙"].filter((id) => library.read(id));
  assert.throws(() => op("note.undo", { entry: first }), { name: "Refused", code: "changed" });
  op("note.undo", { entry: second });
  assert.deepEqual(names(), ["乙"]);
  op("note.undo", { entry: first });
  assert.deepEqual(names(), ["甲"]);
  assert.throws(() => op("note.undo", { entry: second, redo: true }), { name: "Refused", code: "changed" });
  op("note.undo", { entry: first, redo: true });
  op("note.undo", { entry: second, redo: true });
  assert.deepEqual(names(), ["丙"]);
});

test("the pages in the trash can be listed and put back: deleted ones, and ones whose making was taken back", () => {
  const { op, root, query, module, world } = setup();
  const kept = op("note.create", { title: "Kafka" }).id as string;
  op("note.create", { title: "Sub", parent: kept });
  op("note.delete", { id: kept });
  const made = op("note.create", { title: "Draft" }).id as string;
  const created = listHistory(world, made).find((entry) => entry.kind === "create")!;
  op("note.undo", { entry: created.id });

  const listed = query<DeletedPage[]>("note.deleted", {});
  assert.deepEqual(listed.map((one) => [one.page, one.redo]), [["Draft", true], ["Kafka", false]], "the last to go first");
  assert.ok(listed.every((one) => Date.now() - Date.parse(one.when) < 60_000), "when it went, from the trash's folder name");
  assert.equal((module.snapshot!(world) as NotesSnapshot).deleted, 2);

  // Put back: the delete taken back (with the page under it), the making done again.
  assert.deepEqual(op("note.undo", { entry: listed[1].entry }), { ok: true });
  assert.ok(existsSync(join(root, "Kafka.md")) && existsSync(join(root, "Kafka", "Sub.md")));
  assert.deepEqual(op("note.undo", { entry: listed[0].entry, redo: true }), { ok: true });
  assert.ok(existsSync(join(root, "Draft.md")));
  assert.deepEqual(query<DeletedPage[]>("note.deleted", {}), []);

  // Emptied by hand, the trash has nothing to put back.
  op("note.delete", { id: "Draft" });
  assert.equal(query<DeletedPage[]>("note.deleted", {}).length, 1);
  rmSync(join(root, ".trash"), { recursive: true });
  assert.deepEqual(query<DeletedPage[]>("note.deleted", {}), []);
});

test("swapping a change back finds its lines anywhere in the page, once", () => {
  assert.equal(swapBack("a\nB\nc\n", "a\nb\nc\n", "a\nB\nc\n"), "a\nb\nc\n");
  assert.equal(swapBack("x\na\nB\nc\n", "a\nb\nc\n", "a\nB\nc\n"), "x\na\nb\nc\n");
  assert.equal(swapBack("a\nb2\nc\n", "a\nb\nc\n", "a\nB\nc\n"), null, "its lines changed since");
  assert.equal(swapBack("a\nc\nz\n", "a\nb\nc\n", "a\nc\n"), "a\nb\nc\nz\n", "a removed line comes back");
  assert.equal(swapBack("a\nb\nnew\nc\n", "a\nb\nc\n", "a\nb\nnew\nc\n"), "a\nb\nc\n", "an added line goes");
});

test("an icon is a name in the page's properties; only that line changes", () => {
  const { write, index, op, library } = setup();
  write("页", "---\ntags: [a]\n---\n正文\n");
  index();
  assert.ok((op("note.icon", { id: "页", icon: "book" }) as { ok: boolean }).ok);
  assert.equal(readFileSync(join(library.root, "页.md"), "utf8"), "---\ntags: [a]\nicon: book\n---\n正文\n");
});

test("a second icon soon after the first joins its change in the history, and the devices are still told", () => {
  const { write, index, op, world, module } = setup();
  write("页", "正文\n");
  index();
  op("note.icon", { id: "页", icon: "book" });
  const after = latestEventSeq(world);
  op("note.icon", { id: "页", icon: "cup" });
  assert.equal(listHistory(world, "页").length, 1, "still one change in the page's history");
  // Told as the user's save: a device reads the state again on any event, and nothing says Zirma did it.
  const told = listEvents(world, { after, subject: "note:页" }).events;
  assert.deepEqual(told.map((event) => [event.kind, event.actor, event.payload]), [["note.saved", "user", { page: "页" }]]);
  assert.equal((module.snapshot!(world) as NotesSnapshot).pages.find((page) => page.id === "页")?.icon, "cup");
});

test("a page moved in another app keeps its history (same words, new path)", () => {
  const { write, index, world, library, libraryId } = setup();
  write("页", "v0\n");
  index();
  savePage(world, library, libraryId, { library: libraryId, id: "页", base: library.read("页")!.fp, text: "v1\n" });
  mkdirSync(join(library.root, "文件夹"));
  writeFileSync(join(library.root, "文件夹/页.md"), readFileSync(join(library.root, "页.md")));
  unlinkSync(join(library.root, "页.md"));
  index();
  assert.equal(listHistory(world, "文件夹/页").length, 1);
  assert.equal(fingerprint("v1\n"), library.read("文件夹/页")!.fp);
});

function moveProposal() {
  const { world, write, library, index, module } = setup();
  write("Plan", "Ship Friday.\n");
  write("Plan/Child", "See [[Plan]].\n");
  write("Reader", "See [[Plan]].\n");
  index();
  const move = (id: string, title: string) => ({ op: "note.move", preview: id, input: { id, title } });
  const accept = (steps: ReturnType<typeof move>[], drop: number[] = []) => {
    const proposal = openProposal(world, { title: "Move?", summary: "", steps });
    return acceptProposal(world, proposal.id, (step) => applyStep(world, [module], step), { drop });
  };
  return { world, module, library, write, move, accept };
}

test("two moves of the same source are refused before writing, even for an old proposal", async () => {
  const { world, module, library, move, accept } = moveProposal();
  const calls = ["Launch", "Archive"].map((title) => ({ tool: "note_move", params: { page: "Plan", title } }));
  const propose = assistantTools(world, [module]).find((tool) => tool.name === "propose")!;
  const answer = await propose.execute({ title: "Move?", summary: "", calls }, new AbortController().signal);
  assert.match(String(answer), /separately/);
  assert.deepEqual(listOpenProposals(world), []);
  const both = [move("Plan", "Launch"), move("Plan", "Archive")];
  // A move that went in would write its backlinks (Reader, Plan/Child): no save at all means no move was tried.
  let saves = 0;
  assert.equal(atSwap(() => saves++, () => accept(both).state), "failed");
  assert.equal(saves, 0);
  assert.equal(library.read("Reader")?.text, "See [[Plan]].\n");
  assert.equal(accept(both, [1]).state, "executed", "only the chosen steps count");
  assert.equal(library.read("Launch")?.text, "Ship Friday.\n");
  assert.equal(library.read("Reader")?.text, "See [[Launch]].\n");
});

test("a later failed move restores the first page, subtree and both kinds of backlinks", () => {
  const { world, library, move, accept } = moveProposal();
  const result = accept([move("Plan", "Launch"), move("Reader", "Launch")]);
  assert.equal(result.state, "failed");
  assert.equal(library.read("Plan")?.text, "Ship Friday.\n");
  assert.equal(library.read("Plan/Child")?.text, "See [[Plan]].\n");
  assert.equal(library.read("Reader")?.text, "See [[Plan]].\n");
  assert.equal(library.read("Launch"), null);
  assert.deepEqual(searchPages(world, "Friday").map((hit) => hit.id), ["Plan"]);
  assert.deepEqual(listHistory(world, "Reader"), []);
  assert.deepEqual(listHistory(world, "Launch"), []);
});

test("a late command failure puts a proposed edit back with its index and history", () => {
  const { world, library, module, edit } = editProposal();
  const proposal = openProposal(world, { title: "Edit?", summary: "", steps: [edit("Friday", "Monday", "a")] });
  world.db.exec("CREATE TRIGGER unavailable BEFORE INSERT ON core_commands BEGIN SELECT RAISE(ABORT, 'unavailable'); END");
  assert.throws(() => runCommand(world, { requestId: "accept", command: "proposal.accept", input: { id: proposal.id } },
    () => acceptProposal(world, proposal.id, (step) => applyStep(world, [module], step))), /unavailable/);
  assert.equal(getProposal(world, proposal.id).state, "open");
  assert.equal(library.read("Plan")?.text, "Ship Friday.\n");
  assert.deepEqual(listHistory(world, "Plan"), []);
  assert.deepEqual(searchPages(world, "Monday"), []);
});

test("rollback never replaces a newer edit or a file recreated at the old path", () => {
  const { world, library, write, move, accept } = moveProposal();
  assert.throws(() => world.tx(() => {
    assert.equal(accept([move("Plan", "Launch")]).state, "executed");
    write("Reader", "A newer edit.\n");
    write("Plan", "A different page.\n");
    throw new Error("late failure");
  }), /late failure/);
  assert.equal(library.read("Plan")?.text, "A different page.\n");
  assert.equal(library.read("Launch")?.text, "Ship Friday.\n");
  assert.equal(library.read("Reader")?.text, "A newer edit.\n");
});

test("a replacement folder is not moved back in place of the original on rollback", () => {
  const { library, world, write, move, accept } = moveProposal();
  assert.throws(() => world.tx(() => {
    assert.equal(accept([move("Plan", "Launch")]).state, "executed");
    renameSync(library.folder("Launch"), library.folder("Aside"));
    write("Launch/New", "A different folder.\n");
    throw new Error("late failure");
  }), /late failure/);
  assert.equal(library.read("Launch/New")?.text, "A different folder.\n");
  assert.equal(library.read("Plan/New"), null);
});

test("a direct edit and a move are also restored when command recording fails", () => {
  const { world, library, module } = moveProposal();
  world.db.exec("CREATE TRIGGER unavailable BEFORE INSERT ON core_commands BEGIN SELECT RAISE(ABORT, 'unavailable'); END");
  const run = (op: string, input: unknown) => invokeOp(world, [module], { op, input, requestId: op });
  assert.throws(() => run("note.edit", { id: "Plan", find: "Friday", replace: "Monday" }), /unavailable/);
  assert.throws(() => run("note.move", { id: "Plan", title: "Launch" }), /unavailable/);
  assert.equal(library.read("Plan")?.text, "Ship Friday.\n");
  assert.equal(library.read("Launch"), null);
  assert.equal(library.read("Reader")?.text, "See [[Plan]].\n");
});

function editProposal() {
  const { world, write, library, index, module, query, op, root } = setup();
  write("Plan", "Ship Friday.\n");
  write("Other", "Ship Thursday.\n");
  index();
  const edit = (find: string, replace: string, mark: string, id = "Plan") => ({
    op: "note.edit", preview: id, input: { id, find, replace, mark },
  });
  const accept = (steps: ReturnType<typeof edit>[], drop: number[] = []) => {
    const proposal = openProposal(world, { title: "Change the plan?", summary: "", steps });
    return acceptProposal(world, proposal.id, (step) => applyStep(world, [module], step), { drop });
  };
  return { world, library, edit, accept, query, op, module, root };
}

test("overlapping replacements fail before the first write, leaving the file, search and history together", () => {
  const { world, library, edit, accept } = editProposal();
  const result = accept([edit("Friday", "Monday", "a"), edit("Ship Friday", "Release Friday", "b")]);
  assert.equal(result.state, "failed");
  assert.equal(library.read("Plan")!.text, "Ship Friday.\n");
  assert.deepEqual(listHistory(world, "Plan"), []);
  assert.deepEqual(searchPages(world, "Friday").map((hit) => hit.id), ["Plan"]);
  assert.deepEqual(searchPages(world, "Monday"), []);
});

test("the selected replacements write once and keep each edit's own undo entry", () => {
  const { world, library, edit, accept, query, op } = editProposal();
  let saves = 0;
  const result = atSwap(() => saves++, () => accept([edit("Friday", "Monday", "a"), edit("Ship Friday", "Cancel", "b"), edit("Ship", "Release", "c")], [1]));
  assert.equal(result.state, "executed");
  assert.equal(saves, 1);
  assert.equal(library.read("Plan")!.text, "Release Monday.\n");
  assert.deepEqual(searchPages(world, "Monday").map((hit) => hit.id), ["Plan"]);
  const [last, first] = listHistory(world, "Plan");
  assert.deepEqual(query("note.applied", { marks: ["a", "b", "c"] }), { a: first.id, b: null, c: last.id });
  op("note.undo", { entry: last.id });
  assert.equal(library.read("Plan")!.text, "Ship Monday.\n");
  op("note.undo", { entry: first.id });
  assert.equal(library.read("Plan")!.text, "Ship Friday.\n");
});

test("a yes that changes two pages writes each once, and keeps an entry for each change", () => {
  const { world, library, edit, accept, query } = editProposal();
  const writes: string[] = [];
  const result = atSwap((page) => writes.push(page), () => accept([edit("Friday", "Monday", "a"), edit("Thursday", "Tuesday", "b", "Other"), edit("Ship", "Release", "c")]));
  assert.equal(result.state, "executed");
  assert.deepEqual(writes, ["Plan", "Other"], "one write per page, in the order the pages first come up");
  assert.equal(library.read("Plan")!.text, "Release Monday.\n");
  assert.equal(library.read("Other")!.text, "Ship Tuesday.\n");
  const [plan2, plan1] = listHistory(world, "Plan");
  const [other] = listHistory(world, "Other");
  assert.deepEqual(query("note.applied", { marks: ["a", "b", "c"] }), { a: plan1.id, b: other.id, c: plan2.id }, "each change can be taken back by itself");
  assert.deepEqual(searchPages(world, "Tuesday").map((hit) => hit.id), ["Other"]);
});

test("when the second page cannot take its change, the first page's file, history and index go back", () => {
  const { world, library, root, edit, accept } = editProposal();
  const check = () => {
    assert.equal(library.read("Plan")!.text, "Ship Friday.\n");
    assert.deepEqual(listHistory(world, "Plan"), []);
    assert.deepEqual(searchPages(world, "Monday"), []);
  };
  // The words it was to change are gone: refused before anything of that page is written.
  assert.equal(accept([edit("Friday", "Monday", "a"), edit("Never there", "x", "b", "Other")]).state, "failed");
  check();
  // Another app writes the second page in the very instant: the first page was written already, and goes back.
  const theirs = "Typed in another app.\n";
  const result = atSwap((page) => { if (page === "Other") writeFileSync(join(root, "Other.md"), theirs); },
    () => accept([edit("Friday", "Monday", "a"), edit("Thursday", "Tuesday", "b", "Other")]));
  assert.equal(result.state, "failed");
  check();
  assert.equal(library.read("Other")!.text, theirs);
  assert.deepEqual(listHistory(world, "Other"), []);
});

test("Zirma can propose changes to several pages as one proposal", async () => {
  const { world, module } = editProposal();
  const propose = assistantTools(world, [module]).find((tool) => tool.name === "propose")!;
  const calls = ["Plan", "Other"].map((page) => ({ tool: "note_edit", params: { page, find: "Ship", replace: "Send" } }));
  const answer = await propose.execute({ title: "Change both?", summary: "", calls }, new AbortController().signal);
  assert.match(String(answer), /^Proposed "Change both\?" \(2 steps\)/);
  assert.deepEqual(listOpenProposals(world)[0].steps.map((step) => (step.input as { id: string }).id), ["Plan", "Other"]);
});

for (const table of ["note_history", "note_pages"]) {
  test(`an error writing ${table} cannot leave a proposed edit on disk`, () => {
    const { world, library, edit, accept } = editProposal();
    world.db.exec(`CREATE TRIGGER unavailable BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'unavailable'); END`);
    assert.equal(accept([edit("Friday", "Monday", "a")]).state, "failed");
    assert.equal(library.read("Plan")!.text, "Ship Friday.\n");
    assert.deepEqual(listHistory(world, "Plan"), []);
    assert.deepEqual(searchPages(world, "Monday"), []);
  });
}

test("Zirma's proposed edit goes in only while its words are still there, once", () => {
  const { write, index, op, library } = setup();
  write("V60", "水温 92 度，焖蒸 30 秒。\n");
  index();
  assert.ok((op("note.edit", { id: "V60", find: "92 度", replace: "94 度" }) as { ok?: boolean }).ok);
  assert.equal(readFileSync(join(library.root, "V60.md"), "utf8"), "水温 94 度，焖蒸 30 秒。\n");
  assert.throws(() => op("note.edit", { id: "V60", find: "92 度", replace: "90 度" }), { name: "Refused", code: "changed", message: /changed/ });
});

test("a proposed edit said yes to is a history entry of its own, found by its mark, so it can be taken back by itself", () => {
  const { write, index, op, query, library, world, libraryId } = setup();
  write("V60", "水温 92 度，焖蒸 30 秒。\n");
  index();
  // The user typed a moment ago: their saves close together are one entry, but the yes is not folded into it.
  const read = library.read("V60")!;
  assert.ok(savePage(world, library, libraryId, { library: libraryId, id: "V60", base: read.fp, text: "水温 92 度，焖蒸 40 秒。\n" }).ok);
  assert.deepEqual(query("note.applied", { marks: ["m1"] }), { m1: null }, "nothing yet");
  const yes = op("note.edit", { id: "V60", find: "92 度", replace: "94 度", mark: "m1" }) as { ok?: boolean; entry?: string };
  assert.ok(yes.ok);
  const { m1 } = query<{ m1: string | null }>("note.applied", { marks: ["m1"] });
  assert.equal(m1, yes.entry);
  const [last] = listHistory(world, "V60");
  assert.equal(last.id, m1);
  assert.equal(last.summary, "proposal.accepted");
  op("note.undo", { entry: m1 });
  assert.equal(readFileSync(join(library.root, "V60.md"), "utf8"), "水温 92 度，焖蒸 40 秒。\n", "taking it back keeps the user's typing");
});

test("reading a page answers its text, fingerprint and library", () => {
  const { write, index, world, library, libraryId } = setup();
  write("页", "正文\n");
  index();
  const detail = pageDetail(world, library, libraryId, "页");
  assert.equal(detail.text, "正文\n");
  assert.equal(detail.fp, fingerprint("正文\n"));
  assert.equal(detail.library, libraryId);
});

test("attachments go where Obsidian would put them, are named as it names them, and are found by name", () => {
  const { library, root } = setup();
  assert.equal(library.attachmentDir("页"), "Attachments", "no Obsidian setting: Attachments/");
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
  const pasted = library.saveAttachment("手冲/V60", "image.png", png);
  assert.match(pasted.name, /^Pasted image \d{14}\.png$/);
  assert.equal(pasted.path, `Attachments/${pasted.name}`);
  const named = library.saveAttachment(null, "收据.PDF", new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]));
  const again = library.saveAttachment(null, "收据.pdf", new Uint8Array([1]));
  assert.deepEqual([named.name, again.name], ["收据.pdf", "收据 1.pdf"], "a taken name gets a number");
  assert.equal(library.findFile(pasted.name, "手冲/V60"), join(root, "Attachments", pasted.name), "found by name alone");
  assert.equal(library.findFile("Attachments/收据.pdf", null), join(root, "Attachments", "收据.pdf"), "found by path");
  assert.equal(library.findFile("../etc/passwd", null), null);
  assert.ok(!library.list().some((page) => page.id === "Attachments"), "a folder of only files is not a page");
  assert.equal(library.findFile(".obsidian/app.json", null), null);
  // Obsidian's setting wins: next to the page, or in a folder under it.
  mkdirSync(join(root, ".obsidian"), { recursive: true });
  writeFileSync(join(root, ".obsidian/app.json"), JSON.stringify({ attachmentFolderPath: "./assets" }));
  assert.equal(library.attachmentDir("手冲/V60"), "手冲/assets");
  writeFileSync(join(root, ".obsidian/app.json"), JSON.stringify({ attachmentFolderPath: "/" }));
  assert.equal(library.attachmentDir("手冲/V60"), "");
  // A picture next to the page, written as a path from it.
  mkdirSync(join(root, "手冲/img"), { recursive: true });
  writeFileSync(join(root, "手冲/img/a.png"), png);
  assert.equal(library.findFile("img/a.png", "手冲/V60"), join(root, "手冲/img/a.png"));
});

test("a page made and left as it was made is not kept; anything done to it keeps it", () => {
  const { op, root, world } = setup();
  const untouched = op("note.create", { title: "无标题" }).id as string;
  assert.deepEqual(op("note.discard", { id: untouched }), { ok: true });
  assert.ok(!existsSync(join(root, "无标题.md")), "gone, not in the trash");
  assert.equal(listHistory(world, untouched).length, 0);
  // Written in: kept.
  const written = op("note.create", { title: "写了字" }).id as string;
  const { library, id: libraryId } = createNotesModule({ defaultRoot: root }).library(world);
  savePage(world, library, libraryId, { library: libraryId, id: written, base: library.read(written)!.fp, text: `${library.read(written)!.text}正文\n` });
  assert.throws(() => op("note.discard", { id: written }), { name: "Refused", code: "changed" });
  // A page under it: kept.
  const parent = op("note.create", { title: "上级" }).id as string;
  op("note.create", { parent, title: "下级" });
  assert.throws(() => op("note.discard", { id: parent }), { name: "Refused", code: "changed" });
  // Renamed: kept.
  const named = op("note.create", { title: "无标题" }).id as string;
  const renamed = op("note.move", { id: named, title: "起了名" }).id as string;
  assert.throws(() => op("note.discard", { id: renamed }), { name: "Refused", code: "changed" });
  // Not one of the library's own pages to throw away: a page that was there before.
  writeFileSync(join(root, "原来就有.md"), "x\n");
  indexLibrary(world, library);
  assert.throws(() => op("note.discard", { id: "原来就有" }), { name: "Refused", code: "changed" });
  assert.ok(existsSync(join(root, "原来就有.md")));
});

test("two pages of one name: a link takes the one in its own folder; elsewhere it is not guessed", () => {
  const { write, index, world, module } = setup();
  write("项目/会议", "项目的\n");
  write("旅行/会议", "旅行的\n");
  write("项目/总览", "见 [[会议]]\n");
  write("首页", "见 [[会议]]\n");
  index();
  const detail = (id: string) => runQuery([module], world, "note.page", { id }) as PageDetail;
  assert.deepEqual(detail("项目/会议").mentions.map((page) => page.id), ["项目/总览"]);
  assert.deepEqual(detail("旅行/会议").mentions.map((page) => page.id), []);
});

test("a change read from the folder is told to devices (an event); one Zirma made itself is not told twice", () => {
  const { write, index, world, library } = setup();
  const events = () => (world.db.prepare("SELECT count(*) AS n FROM core_events WHERE kind = 'note.indexed'").get()!.n as number);
  write("页", "一\n");
  assert.ok(indexLibrary(world, library, true) > 0);
  assert.equal(events(), 1);
  assert.equal(indexLibrary(world, library, true), 0, "nothing new: nothing told");
  assert.equal(events(), 1);
  write("页", "二\n");
  index();
  assert.equal(events(), 1, "a pass that is not the folder watcher's tells nothing");
});

test("the watcher's quick read: just the pages it saw change; anything else takes the whole pass", async () => {
  const { write, index, world, library } = setup();
  const { indexFiles } = await import("../src/page-index.ts");
  write("甲", "一\n");
  write("乙", "一\n");
  index();
  write("甲", "二，更长一点\n");
  assert.equal(indexFiles(world, library, ["甲"]), 1);
  assert.equal(searchPages(world, "更长一点").length, 1, "its words are read");
  assert.equal(indexFiles(world, library, ["甲"]), 0, "unchanged since: nothing to do");
  write("丙", "新的一页 [[甲]]\n");
  assert.equal(indexFiles(world, library, ["丙"]), 1, "a new page is read");
  assert.equal((world.db.prepare("SELECT resolved FROM note_links WHERE page = '丙'").get()!.resolved), "甲", "and its links found");
  unlinkSync(join(library.root, "乙.md"));
  assert.ok((indexFiles(world, library, ["乙"]) ?? 0) >= 1, "a page gone: the whole pass");
  assert.equal(world.db.prepare("SELECT count(*) AS n FROM note_pages WHERE id = '乙'").get()!.n, 0);
});
test("a save reuses its full-text row and only touches its own changed links", (t) => {
  const { write, index, world, library, libraryId, root } = setup();
  t.after(() => { world.close(); rmSync(root, { recursive: true }); });
  write("A", "Before: [[B]].");
  write("B", "Linked from [[A]].");
  write("C", "Unlinked.");
  index();
  const fromA = () => world.db.prepare("SELECT rowid, resolved FROM note_links WHERE page = 'A'").get();
  const fromB = () => world.db.prepare("SELECT rowid, resolved FROM note_links WHERE page = 'B'").get();
  const words = () => world.db.prepare("SELECT rowid FROM note_text WHERE id = 'A'").get()!.rowid;
  const [original, unrelated, rowid] = [fromA(), fromB(), words()];
  library.list = () => assert.fail("an ordinary save does not walk the directory");
  let base = library.read("A")!.fp;
  for (const text of ["First edit: [[B]].", "Second edit: [[C]]."]) {
    const saved = savePage(world, library, libraryId, { library: libraryId, id: "A", base, text });
    assert.ok(saved.ok);
    base = saved.fp;
    assert.deepEqual(fromB(), unrelated);
    assert.equal(words(), rowid);
    if (text.startsWith("First")) assert.deepEqual(fromA(), original);
  }
  assert.equal(fromA()?.resolved, "C");
  assert.equal(pageDetail(world, library, libraryId, "B").mentions.length, 0);
  assert.deepEqual(pageDetail(world, library, libraryId, "C").mentions.map((page) => page.id), ["A"]);
  assert.deepEqual(searchPages(world, "Second edit").map((hit) => hit.id), ["A"]);
  assert.equal(searchPages(world, "First edit").length, 0);
});

test("existing full-text rows keep working after the index migration", (t) => {
  const root = mkdtempSync(join(tmpdir(), "zirma-notes-migration-"));
  const notes = createNotesModule({ defaultRoot: join(root, "notes") });
  const filename = join(root, "world.sqlite");
  const migrations = [...CORE_MIGRATIONS, ...notes.migrations];
  const legacy = openWorld(filename, migrations.filter((migration) => migration.id !== "note:12"));
  t.after(() => rmSync(root, { recursive: true }));
  try {
    const folder = join(root, "notes");
    mkdirSync(folder);
    writeFileSync(join(folder, "A.md"), "Original words.");
    legacy.db.prepare("INSERT INTO note_pages (id,title,parent,file,zirma,mtime,size) VALUES ('A','A',NULL,1,0,1,15)").run();
    legacy.db.prepare("INSERT INTO note_text (rowid,id,title,body) VALUES (451,'A','A','Original words.')").run();
  } finally {
    legacy.close();
  }
  const world = openWorld(filename, migrations);
  try {
    const { library, id } = notes.library(world);
    assert.deepEqual(searchPages(world, "Original words").map((hit) => hit.id), ["A"]);
    const saved = savePage(world, library, id, { library: id, id: "A", base: library.read("A")!.fp, text: "Updated words." });
    assert.ok(saved.ok);
    assert.equal(searchPages(world, "Original").length, 0);
    assert.equal(world.db.prepare("SELECT rowid FROM note_text WHERE id = 'A'").get()!.rowid, 451);
    unlinkSync(join(library.root, "A.md"));
    indexLibrary(world, library);
    assert.equal(searchPages(world, "Updated").length, 0);
    assert.equal(world.db.prepare("SELECT rowid FROM note_text WHERE id = 'A'").get(), undefined);
  } finally {
    world.close();
  }
});

test("a stopped background build can resume, including links and a save between slices", async (t) => {
  const { write, world, library, libraryId, root } = setup();
  t.after(() => { world.close(); rmSync(root, { recursive: true }); });
  for (let i = 0; i < 70; i++) write(`Page ${i}`, "Read [[Target]].");
  write("Target", "Original target.");
  const controller = new AbortController();
  const first = syncLibrary(world, library, libraryId, controller.signal);
  const count = () => world.db.prepare("SELECT count(*) AS n FROM note_pages WHERE id LIKE 'Page %'").get()!.n as number;
  assert.ok(count() > 0 && count() < 70, "the request thread gets a turn before all files are done");
  const saved = savePage(world, library, libraryId, { library: libraryId, id: "Target", base: library.read("Target")!.fp, text: "Saved between slices." });
  assert.ok(saved.ok);
  controller.abort();
  assert.equal(await first, false);
  assert.equal(await syncLibrary(world, library, libraryId, new AbortController().signal), true);
  assert.equal(count(), 70);
  assert.equal(searchPages(world, "Saved between slices")[0]?.id, "Target");
  assert.equal(pageDetail(world, library, libraryId, "Target").mentions.length, 70);
  assert.equal(world.db.prepare("SELECT links_pending FROM note_library").get()!.links_pending, 0);
});

test("switching libraries while an index is building cannot repopulate the old one", async (t) => {
  const { write, world, library, libraryId, root, module, op } = setup();
  const other = mkdtempSync(join(tmpdir(), "zirma-notes-new-library-"));
  t.after(() => { world.close(); rmSync(root, { recursive: true }); rmSync(other, { recursive: true }); });
  for (let i = 0; i < 70; i++) write(`Old ${i}`, "Old library words.");
  writeFileSync(join(other, "New page.md"), "Current library words.");
  const first = syncLibrary(world, library, libraryId, new AbortController().signal);
  assert.notEqual(op("note.library", { root: other }).id, libraryId);
  assert.equal(await first, false);
  const current = module.library(world);
  assert.equal(await syncLibrary(world, current.library, current.id, new AbortController().signal), true);
  assert.equal(searchPages(world, "Old library words").length, 0);
  assert.equal(searchPages(world, "Current library words")[0]?.id, "New page");
});

test("to-dos both ways: which boxes a save changed, and ticking one box from the todo list", async () => {
  const { write, index, world, library, libraryId } = setup();
  const { taskChanges, setTaskChecked } = await import("../src/tasks.ts");
  const { taskRef } = await import("../src/markdown/index.ts");
  const text = "- [ ] 联系客户\n- [ ] 写周报\n- [ ] 联系客户\n";
  write("周会", text);
  index();
  const blocks = readBlocksOf(text);
  const second = taskRef(libraryId, "周会", blocks, 2)!;
  assert.deepEqual(taskChanges(libraryId, "周会", text, "- [ ] 联系客户\n- [ ] 写周报\n- [x] 联系客户\n"), [{ ref: second, checked: true }], "the second 联系客户, not the first");
  assert.deepEqual(taskChanges(libraryId, "周会", text, text.replace("写周报", "写月报")), [], "words changed: not a tick");
  assert.equal(setTaskChecked(world, library, libraryId, second, true), true);
  assert.equal(readFileSync(join(library.root, "周会.md"), "utf8"), "- [ ] 联系客户\n- [ ] 写周报\n- [x] 联系客户\n", "only that box");
  assert.equal(setTaskChecked(world, library, libraryId, second, true), false, "already so: nothing written");
  assert.equal(setTaskChecked(world, library, "another-library", second, false), false, "another library: nothing");
  assert.equal(listHistory(world, "周会")[0].summary, "todo.done", "the page's history says why");
  assert.equal(setTaskChecked(world, library, libraryId, second, false), true);
  assert.equal(readFileSync(join(library.root, "周会.md"), "utf8"), text);
});

function readBlocksOf(text: string) {
  return parsePage(text).blocks.map((source) => source.block);
}

test("the index tells what is put in each page besides words, and reads every page once more to tell it", () => {
  const { world, write, index } = setup();
  write("Lecture", "讲义：\n\n![[L01 mapreduce.pdf]]\n\n![](https://www.youtube.com/watch?v=cQP8WApzIQQ)\n\n第 3 张：![[L01 mapreduce.pdf#page=3]]\n\n![[board.PNG|320]]\n");
  write("Talk", "![[录音.m4a]]\n\n![[讲座.mp4]]\n\n![](https://example.com/a.png)\n");
  // Not things put in the page: a link to a file, a page embedded in a page, an address as a link or a card, a page's name.
  write("Words", "见 [[L01 mapreduce.pdf#page=3|p.3]] 和 ![[Lecture]]\n\nhttps://youtu.be/cQP8WApzIQQ\n\n<https://example.com/x.pdf>\n\n[[video.mp4]]\n");
  index();
  const said = () => Object.fromEntries(listPages(world).filter((page) => !page.zirma).map((page) => [page.id, page.materials]));
  assert.deepEqual(said(), { Lecture: ["pdf", "video", "image"], Talk: ["video", "audio", "image"], Words: undefined });

  // A page changed: what is in it now.
  write("Talk", "只剩字了。\n");
  index();
  assert.equal(said().Talk, undefined);

  // An index made before this was told (the migration's mark: a size no file has): the next pass reads each page again.
  world.db.prepare("UPDATE note_pages SET materials = NULL, fp = NULL, size = -1 WHERE file = 1").run();
  assert.equal(said().Lecture, undefined);
  index();
  assert.deepEqual(said().Lecture, ["pdf", "video", "image"]);
});

test("a new page says the day it was made on the user's own calendar, not UTC's", () => {
  // UTC+14 and UTC-12: at any hour, at least one of them is on another day than UTC.
  const zone = process.env.TZ;
  try {
    for (const tz of ["Etc/GMT-14", "Etc/GMT+12"]) {
      process.env.TZ = tz;
      const { world, library } = setup();
      const local = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
      const before = local(new Date());
      const text = library.read(createPage(world, library, { title: `Made in ${tz}` }).id)!.text;
      assert.ok([before, local(new Date())].some((day) => text.startsWith(`---\ncreated: ${day}\n`)), `${tz}: ${text}`);
    }
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  }
});
