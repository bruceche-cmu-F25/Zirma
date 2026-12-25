/** What names a page follows it when it is renamed or moved (docs/design/notes.md 4.4 #5): the links in words, and the
 * rows of a links component, which are no words of the page (docs/design/workbench.md §16.4). The same when the move
 * is taken back. Every library is a temporary folder of made-up pages. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import { createNotesModule, indexLibrary } from "../src/index.ts";
import { movePage } from "../src/domain.ts";
import { flipHistory } from "../src/history.ts";
import { writeDoor } from "../src/markdown/index.ts";

const block = (...lines: string[]) => `\`\`\`zirma\n${lines.join("\n")}\n\`\`\`\n`;
const links = (...rows: string[]) => block("widget: links", ...rows.map((row) => `- ${row}`));

function setup(pages: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "zirma-relink-test-"));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  const { library } = module.library(world);
  const file = (id: string) => join(root, `${id}.md`);
  for (const [id, text] of Object.entries(pages)) { mkdirSync(dirname(file(id)), { recursive: true }); writeFileSync(file(id), text); }
  indexLibrary(world, library);
  const move = (id: string, to: { title?: string; parent?: string | null }) => movePage(world, library, { id, ...to });
  const flip = (redo = false) => flipHistory(world, library, world.db.prepare("SELECT id FROM note_history WHERE kind = 'rename' ORDER BY rowid LIMIT 1").get()!.id as string, redo);
  const steps = (page: string) => world.db.prepare("SELECT count(*) AS n FROM note_history WHERE page = ? AND kind = 'links'").get(page)!.n;
  return { read: (id: string) => readFileSync(file(id), "utf8"), move, flip, steps };
}

test("a row follows a renamed page, and nothing else of the page changes", () => {
  const cover = `---\ncreated: 2026-12-01\n---\n错题本 is named here.\n\n${links("错题本.md | pin", "Mistakes | 错题本.md", "https://example.com/错题本 | pin", "Asked | zirma://chat/c1", "没有这页.md")}\nAfter.\n`;
  const { read, move, steps } = setup({ "学/工作台": cover, "学/错题本": "x\n" });
  assert.deepEqual(move("学/错题本", { title: "做错的题" }).changed, ["学/工作台"]);
  assert.equal(read("学/工作台"), cover.replace("- 错题本.md | pin", "- 做错的题.md | pin").replace("Mistakes | 错题本.md", "Mistakes | 做错的题.md"));
  assert.equal(steps("学/工作台"), 1, "one step in the page's history, so it can be seen and taken back");
});

test("a link in words and a row on one page are one save", () => {
  const { read, move, steps } = setup({ "学/工作台": `See [[错题本]].\n\n${links("错题本.md | pin")}`, "学/错题本": "x\n" });
  move("学/错题本", { title: "做错的题" });
  assert.equal(read("学/工作台"), `See [[做错的题]].\n\n${links("做错的题.md | pin")}`);
  assert.equal(steps("学/工作台"), 1);
});

test("a rename taken back, and done again, takes links and rows with it", () => {
  const before = `See [[错题本|mine]].\n\n${links("错题本.md | pin")}`, after = `See [[做错的题|mine]].\n\n${links("做错的题.md | pin")}`;
  const { read, move, flip } = setup({ "学/工作台": before, "学/错题本": "x\n" });
  move("学/错题本", { title: "做错的题" });
  assert.equal(read("学/工作台"), after);
  flip();
  assert.equal(read("学/工作台"), before);
  flip(true);
  assert.equal(read("学/工作台"), after);
});

test("a page moved out of the folder is named by its whole path; one a name still finds is left as written", () => {
  const { read, move } = setup({ "学/工作台": links("讲义/第 4 讲.md | pin", "速查.md"), "学/讲义/第 4 讲": "x\n", "学/速查": "x\n", "别处": "x\n" });
  assert.deepEqual(move("学/速查", { parent: "别处" }).changed, [], "its name alone still says which page it is");
  move("学/讲义/第 4 讲", { parent: "别处" });
  assert.equal(read("学/工作台"), links("别处/第 4 讲.md | pin", "速查.md"));
});

test("rows that name pages under the page that moved follow it", () => {
  const { read, move } = setup({ "学/工作台": links("讲义/第 4 讲.md", "讲义/第 5 讲.md"), "学/讲义": "x\n", "学/讲义/第 4 讲": "x\n", "学/讲义/第 5 讲": "x\n", "旧/第 4 讲": "x\n" });
  move("学/讲义", { title: "课" });
  assert.equal(read("学/工作台"), links("课/第 4 讲.md", "课/第 5 讲.md"));
});

test("the whole folder renamed: rows beside the page still hold, rows by a whole path follow", () => {
  const { read, move } = setup({ "学": "x\n", "学/工作台": links("错题本.md | pin"), "学/工作台/推导": links("学/错题本.md"), "学/错题本": "x\n", "旧/错题本": "x\n" });
  assert.deepEqual(move("学", { title: "机器学习" }).changed, ["机器学习/工作台/推导"]);
  assert.equal(read("机器学习/工作台"), links("错题本.md | pin"));
  assert.equal(read("机器学习/工作台/推导"), links("机器学习/错题本.md"));
});

test("of two pages with one name, only the row that led to the one that moved changes", () => {
  const { read, move } = setup({ "甲/工作台": links("计划.md"), "乙/工作台": links("计划.md"), "甲/计划": "x\n", "乙/计划": "x\n" });
  assert.deepEqual(move("甲/计划", { title: "安排" }).changed, ["甲/工作台"]);
  assert.equal(read("甲/工作台"), links("安排.md"));
  assert.equal(read("乙/工作台"), links("计划.md"));
});

test("an older doors block, and Windows line ends, are written back as they were", () => {
  const doors = block("widget: doors", "- 我的计划 | 计划.md", "- 题库 | https://example.com").replaceAll("\n", "\r\n");
  const { read, move } = setup({ "学/工作台": doors, "学/计划": "x\n" });
  move("学/计划", { title: "安排" });
  assert.equal(read("学/工作台"), doors.replace("计划.md", "安排.md"));
});

test("code and words that only look like a component are left alone", () => {
  const page = "The widget: links block.\n\n```\nwidget: links\n- 计划.md\n```\n\n- 计划.md\n\n" + block("widget: todos", "- 计划.md");
  const { read, move } = setup({ "学/笔记": page, "学/计划": "x\n" });
  assert.deepEqual(move("学/计划", { title: "安排" }).changed, []);
  assert.equal(read("学/笔记"), page);
});

/* A page's name can have a mark of a link's in it (`C# 入门`) when another app made the file: a row says such a page by
 * its address (widget.ts `writeDoor`). */

const row = (target: string) => writeDoor({ name: "", to: { kind: "page", target } });

test("a row that leads to a page with a mark in its name follows it, taken back and done again too", () => {
  for (const name of ["C# 入门", "x^2", "a|b", "题目[1]", "100% #1"]) {
    const before = links(`${row(name)} | pin`, `我的 | ${row(`学/${name}`)}`, "100%23.md"), after = links("新名字.md | pin", "我的 | 新名字.md", "100%23.md");
    // Pages the name would be taken for, were it taken apart as a link's.
    const { read, move, flip } = setup({ "学/工作台": before, [`学/${name}`]: "x\n", "学/C": "x\n", "学/x": "x\n", "学/b": "x\n", "学/100%23": "x\n" });
    move(`学/${name}`, { title: "新名字" });
    assert.equal(read("学/工作台"), after, name);
    flip();
    assert.equal(read("学/工作台"), links(`${row(name)} | pin`, `我的 | ${row(name)}`, "100%23.md"), name);
    flip(true);
    assert.equal(read("学/工作台"), after, name);
  }
});

test("a page with a mark in its name, moved with the name it has, or under a page renamed, is still found", () => {
  const { read, move } = setup({ "学/工作台": links(row("C# 入门"), row("讲义/a|b")), "学/C# 入门": "x\n", "学/讲义": "x\n", "学/讲义/a|b": "x\n", "别处": "x\n", "旧/C# 入门": "x\n" });
  move("学/C# 入门", { parent: "别处" });
  assert.equal(read("学/工作台"), links(row("别处/C# 入门"), row("讲义/a|b")));
  move("学/讲义", { title: "课" });
  assert.equal(read("学/工作台"), links(row("别处/C# 入门"), row("课/a|b")));
});

test("a folder with a mark in its name: the rows of its pages follow, by their path there or by the whole of it", () => {
  const { read, move } = setup({ "C# 课/工作台": links("讲义/第 4 讲.md", "速查.md"), "C# 课/讲义/第 4 讲": "x\n", "C# 课/速查": "x\n", "旧/速查": "x\n", "甲/工作台": links(row("C# 课/速查")) });
  move("C# 课/速查", { title: "小抄" });
  assert.equal(read("C# 课/工作台"), links("讲义/第 4 讲.md", "小抄.md"));
  assert.equal(read("甲/工作台"), links(row("C# 课/小抄")));
  move("C# 课/讲义", { title: "课件" });
  assert.equal(read("C# 课/工作台"), links("课件/第 4 讲.md", "小抄.md"));
});

test("a row from before, on a page in a folder with a mark in its name, still leads where it led", () => {
  const { read, move } = setup({ "C# 课/工作台": links("讲义/一.md"), "讲义/一": "x\n", "C# 课/讲义/一": "x\n" });
  move("讲义/一", { title: "二" });
  assert.equal(read("C# 课/工作台"), links("讲义/二.md"));
});

test("a row to a page that is gone is never taken for the page its name begins with", () => {
  const cover = links(row("C# 入门"), "C.md");
  const { read, move } = setup({ "学/工作台": cover, "学/C": "x\n" });
  move("学/C", { title: "C 语言" });
  assert.equal(read("学/工作台"), links(row("C# 入门"), "C 语言.md"));
});

test("a row written by hand as a link says it, with a heading, still follows its page", () => {
  const { read, move } = setup({ "学/工作台": links("计划#目标", "计划.md#目标 | pin", "[[计划#目标]]", "C# 入门.md"), "学/计划": "x\n", "学/C": "x\n", "学/C# 入门": "x\n" });
  move("学/计划", { title: "安排" });
  move("学/C", { title: "C 语言" });
  assert.equal(read("学/工作台"), links("安排.md", "安排.md | pin", "安排.md", "C 语言.md"));
});
