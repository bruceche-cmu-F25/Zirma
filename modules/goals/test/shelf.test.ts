/** The shelf of long-term things (docs/design/workbench.md §3, §7; W2): a new folder from a template, the templates
 * as the user's own list (changed, removed, set back, saved from a bench), a folder's colour and whether it is put
 * down, and the line a closed folder says, read from the note Zirma keeps and from nothing else. Every library is a
 * temporary folder of made-up goals. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import { invokeOp, runQuery } from "@zirma/module-kit";
import { createNotesModule, createPage, savePage } from "@zirma/module-notes";
import { benchText, layoutBench, parsePage, widgetOf } from "@zirma/module-notes/markdown";
import { createGoalsModule, GOAL_HUES, indexGoals, sampleTemplates, templateOfBench, TEMPLATES_MAX, withTemplate, type GoalDetail, type GoalRecent, type GoalShelfLine, type GoalsSnapshot, type GoalTemplates, RECENT_MAX } from "../src/index.ts";

function setup(locale: "zh" | "en" = "zh") {
  const root = mkdtempSync(join(tmpdir(), "zirma-goal-shelf-test-"));
  const notes = createNotesModule({ defaultRoot: root });
  const module = createGoalsModule({ notes });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  const { library, id: libraryId } = notes.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [notes, module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const snapshot = () => module.snapshot!(world) as GoalsSnapshot;
  const detail = (id: string) => runQuery([module], world, "goal.detail", { id }) as GoalDetail;
  const shelf = () => runQuery([module], world, "goal.shelf", {}) as Record<string, GoalShelfLine>;
  const file = (path: string) => readFileSync(join(root, `${path}.md`), "utf8");
  const pagesIn = (folder: string) => readdirSync(join(root, folder)).filter((name) => name.endsWith(".md")).map((name) => name.slice(0, -3)).sort();
  /** A file put in the folder from outside (another app), read at the next look. */
  const drop = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, `${path}.md`), text); };
  /** The user writes a page of theirs: made if it is not there, saved over what it says if it is. */
  const write = (page: string, text: string) => {
    const read = library.read(page);
    if (!read) createPage(world, library, { parent: page.slice(0, page.lastIndexOf("/")), title: page.slice(page.lastIndexOf("/") + 1), text });
    else assert.ok(savePage(world, library, libraryId, { library: libraryId, id: page, base: read.fp, text }).ok);
  };
  const kinds = (cover: string) => parsePage(cover).blocks.map((source) => widgetOf(source.block)?.kind ?? null);
  return { root, world, notes, module, library, op, snapshot, detail, shelf, file, pagesIn, drop, write, kinds, index: () => indexGoals(world, notes) };
}

test("the three to start from are a sample in the user's language, each a bench and a few pages", () => {
  const zh = sampleTemplates("zh"), en = sampleTemplates("en");
  assert.deepEqual(zh.map((one) => [one.id, one.name, one.pages.map((page) => page.title)]), [
    ["exam", "刷题备考", ["世界观", "计划", "题目表"]], ["jobs", "求职", ["世界观", "计划", "投递表", "简历"]], ["blank", "空白", []],
  ]);
  assert.deepEqual(en.map((one) => [one.name, one.pages.map((page) => page.title)]), [
    ["Exam prep", ["Big picture", "Plan", "Problems"]], ["Job search", ["Big picture", "Plan", "Applications", "Résumé"]], ["Blank", []],
  ]);
  for (const one of [...zh, ...en]) {
    const widgets = parsePage(one.bench).blocks.map((source) => widgetOf(source.block));
    assert.ok(widgets.length && widgets.every(Boolean), `${one.name}: only components`);
    assert.equal(layoutBench(widgets).places.filter((place) => place.at === "main").length, 1, `${one.name}: one main component`);
    // No door leads anywhere and no page says where to go: that is the user's to put.
    assert.doesNotMatch(one.bench + one.pages.map((page) => page.text).join(""), /https?:/);
  }
  // A sample's table is a line saying what it is for and a header, with no row of anyone's.
  assert.equal(zh[0].pages[2].text, "做一道，记一行。\n\n| 题目 | 类型 | 状态 | 上次 |\n| --- | --- | --- | --- |\n");
  const { snapshot } = setup("en");
  assert.deepEqual([snapshot().templates.custom, snapshot().templates.list.map((one) => one.name)], [false, ["Exam prep", "Job search", "Blank"]]);
});

test("a new folder from a template has the template's bench and pages; the plan is called 计划", () => {
  const { op, snapshot, detail, file, pagesIn, kinds } = setup();
  const exam = op("goal.create", { name: "LeetCode", template: "exam" }).id as string;
  assert.deepEqual(pagesIn("目标/LeetCode"), ["世界观", "工作台", "目标", "计划", "题目表"].sort());
  assert.deepEqual(detail(exam).pages, { folder: "目标/LeetCode", goal: "目标/LeetCode/目标", picture: "目标/LeetCode/世界观", route: "目标/LeetCode/计划", bench: "目标/LeetCode/工作台" });
  assert.deepEqual(kinds(file("目标/LeetCode/工作台")), ["todos", "links", "note"]);
  assert.match(file("目标/LeetCode/工作台"), /^---\ncreated: \d{4}-\d\d-\d\d\n---\n```zirma\nwidget: todos\nsize: main\n```\n/);
  assert.match(file("目标/LeetCode/题目表"), /^---\ncreated: \d{4}-\d\d-\d\d\n---\n做一道，记一行。\n\n\| 题目 \| 类型 \| 状态 \| 上次 \|\n\| --- \| --- \| --- \| --- \|\n$/);
  // Named and nothing more: the sentence is the user's to write once they know it.
  assert.deepEqual([snapshot().goals[0].name, snapshot().goals[0].sentence, detail(exam).sentence], ["LeetCode", "", ""]);

  const jobs = op("goal.create", { name: "找工作", sentence: "三月前拿到一个后端 offer", template: "jobs" }).id as string;
  assert.deepEqual(pagesIn("目标/找工作"), ["世界观", "工作台", "投递表", "目标", "简历", "计划"].sort());
  assert.equal(detail(jobs).sentence, "三月前拿到一个后端 offer");

  op("goal.create", { name: "随便想想", template: "blank" });
  assert.deepEqual(pagesIn("目标/随便想想"), ["工作台", "目标"].sort());
  assert.deepEqual(kinds(file("目标/随便想想/工作台")), ["note"]);

  // Without a template: the big picture, the plan and the starting bench, as before.
  op("goal.create", { sentence: "学会线性代数，到能看懂推导" });
  assert.deepEqual(pagesIn("目标/学会线性代数"), ["世界观", "工作台", "目标", "计划"].sort());
  // A folder needs a name or the goal's sentence; a template that is not there makes nothing.
  assert.throws(() => op("goal.create", { name: "  ", sentence: " " }), { name: "Refused", code: "invalid" });
  assert.throws(() => op("goal.create", { name: "不存在", template: "nope" }), { name: "Refused", code: "missing" });
  assert.equal(existsSync(join(setup().root, "目标/不存在")), false);
  assert.equal(snapshot().goals.length, 4);
});

test("templates are the user's: changed, removed, added to, and set back to the sample", () => {
  const { op, snapshot, pagesIn, file, kinds } = setup();
  const sample = snapshot().templates.list;
  // One removed, one renamed and given another page; what is none (no name, nothing on its bench) is dropped.
  const mine = [
    { ...sample[0], name: "  刷题  ", pages: [...sample[0].pages, { title: "错题本", text: "" }, { title: "工作台", text: "not a second cover" }, { title: "错题本", text: "twice" }] },
    sample[2],
    { id: "", name: "读书", bench: benchText(["widget: note\nsize: main\npage: 摘抄", "widget: doors"]), pages: [{ title: "书单", text: "- \n" }] },
    { id: "x", name: "", bench: sample[2].bench, pages: [] },
    { id: "y", name: "没有桌子", bench: "只有字。\n", pages: [] },
  ];
  const kept = op("goal.templates_set", { list: mine }) as unknown as GoalTemplates;
  assert.equal(kept.custom, true);
  assert.deepEqual(kept.list.map((one) => [one.name, one.pages.map((page) => page.title)]), [["刷题", ["世界观", "计划", "题目表", "错题本"]], ["空白", []], ["读书", ["书单"]]]);
  assert.match(kept.list[2].id, /^t\w+$/, "one without an id gets its own");
  assert.deepEqual(snapshot().templates, kept);
  // A folder made from the user's own template.
  op("goal.create", { name: "今年的书", template: kept.list[2].id });
  assert.deepEqual(pagesIn("目标/今年的书"), ["书单", "工作台", "目标"].sort());
  assert.deepEqual(kinds(file("目标/今年的书/工作台")), ["note", "doors"]);
  assert.match(file("目标/今年的书/书单"), /\n---\n- \n$/);
  // The one removed is gone, for a new folder too.
  assert.throws(() => op("goal.create", { name: "求职", template: "jobs" }), { name: "Refused", code: "missing" });
  // A name is kept once (the later one stands), and there are only so many.
  const many = Array.from({ length: TEMPLATES_MAX + 4 }, (_, index) => ({ id: `m${index}`, name: index < 2 ? "同名" : `第 ${index} 个`, bench: sample[2].bench, pages: [] }));
  const capped = op("goal.templates_set", { list: many }) as unknown as GoalTemplates;
  assert.equal(capped.list.length, TEMPLATES_MAX);
  assert.deepEqual(capped.list.filter((one) => one.name === "同名").map((one) => one.id), ["m1"]);
  // None at all is theirs too; and back to the sample.
  assert.deepEqual(op("goal.templates_set", { list: [] }), { list: [], custom: true });
  assert.deepEqual(op("goal.templates_set", { list: null }), { list: sample, custom: false });
});

test("a bench is saved as a template: how it is laid out, not what is on it; the same name replaces", () => {
  const { op, snapshot, write, pagesIn, file, kinds } = setup();
  const id = op("goal.create", { name: "LeetCode", template: "exam" }).id as string;
  write("目标/LeetCode/工作台", "我的桌子。\n\n" + benchText([
    "widget: doors\n- LeetCode | https://leetcode.com/problemset/",
    "widget: note\nsize: main\npage: 速记",
    "widget: todos\nhidden: yes",
  ]));
  const saved = op("goal.template_save", { id, name: "我的刷题桌" }) as unknown as GoalTemplates;
  assert.equal(saved.custom, true);
  assert.deepEqual(saved.list.map((one) => one.name), ["刷题备考", "求职", "空白", "我的刷题桌"]);
  const made = saved.list[3];
  assert.equal(made.bench, benchText(["widget: doors", "widget: note\nsize: main\npage: 速记"]), "no address, no words, not the one taken off");
  assert.deepEqual(made.pages, [{ title: "世界观", text: "" }, { title: "计划", text: "" }]);
  // A new folder from it starts laid out the same way, with nothing of the first one's in it.
  op("goal.create", { name: "系统设计", template: made.id });
  assert.deepEqual(kinds(file("目标/系统设计/工作台")), ["doors", "note"]);
  assert.doesNotMatch(file("目标/系统设计/工作台"), /leetcode|我的桌子/);
  assert.deepEqual(pagesIn("目标/系统设计"), ["世界观", "工作台", "目标", "计划"].sort());
  // Saved again under the same name: that one is replaced, and keeps its id.
  write("目标/LeetCode/工作台", benchText(["widget: todos\nsize: main"]));
  const again = op("goal.template_save", { id, name: "我的刷题桌" }) as unknown as GoalTemplates;
  assert.deepEqual(again.list.map((one) => [one.name, one.id]), saved.list.map((one) => [one.name, one.id]));
  assert.equal(again.list[3].bench, benchText(["widget: todos\nsize: main"]));
  assert.deepEqual(snapshot().templates, again);
  // Nothing laid out, or no name: there is nothing to keep.
  write("目标/LeetCode/工作台", "只有字。\n");
  assert.throws(() => op("goal.template_save", { id, name: "空的" }), { name: "Refused", code: "invalid" });
  assert.throws(() => op("goal.template_save", { id: "gnone", name: "x" }), { name: "Refused", code: "missing" });
  // The pure parts: a template of a bench, and one more in a list.
  assert.equal(templateOfBench("  ", benchText(["widget: note"]), []), null);
  const one = templateOfBench("A", benchText(["widget: note"]), ["计划"])!;
  assert.deepEqual(withTemplate([{ ...one, id: "old", name: "a" }], one).map((each) => [each.id, each.name]), [["old", "A"]]);
});

test("a folder has a colour of its own and may be put down or finished; both are said in its file", () => {
  const { op, snapshot, detail, file, drop, index } = setup();
  const ids = GOAL_HUES.map((_, n) => op("goal.create", { name: `第 ${n + 1} 件` }).id as string);
  // Each new folder takes a colour no folder has yet; the eighth, the one fewest have.
  assert.deepEqual(snapshot().goals.map((goal) => goal.hue), [...GOAL_HUES]);
  assert.match(file("目标/第 2 件/目标"), /\ncolor: green\n---\n/);
  const eighth = op("goal.create", { name: "第 8 件" }).id as string;
  assert.equal(detail(eighth).hue, "blue");
  assert.ok(snapshot().goals.every((goal) => goal.state === "active"));

  // Put down, finished, picked up again; and another colour.
  assert.deepEqual(op("goal.update", { id: ids[1], state: "paused", hue: "pink" }), { ok: true });
  assert.match(file("目标/第 2 件/目标"), /\ncolor: pink\nstate: paused\n---\n/);
  assert.deepEqual([detail(ids[1]).state, detail(ids[1]).hue], ["paused", "pink"]);
  assert.deepEqual(snapshot().goals.filter((goal) => goal.state !== "active").map((goal) => [goal.id, goal.state, goal.hue]), [[ids[1], "paused", "pink"]]);
  op("goal.update", { id: ids[2], state: "done" });
  assert.equal(detail(ids[2]).state, "done");
  op("goal.update", { id: ids[1], state: "active" });
  assert.doesNotMatch(file("目标/第 2 件/目标"), /state:/, "being worked on is what a file that says nothing means");
  assert.equal(detail(ids[1]).state, "active");
  assert.throws(() => op("goal.update", { id: ids[1], state: "someday" }), /Invalid input for goal\.update/, "not a state the shelf knows");

  // A folder made by hand: what its file says is read; something the shelf does not know reads as nothing said.
  drop("目标/手写的/目标", "---\nstate: Paused\ncolor: teal\n---\n每周跑三次\n");
  drop("目标/乱写的/目标", "---\nstate: someday\ncolor: chartreuse\n---\n一句话\n");
  index();
  const hand = snapshot().goals.find((goal) => goal.name === "手写的")!, odd = snapshot().goals.find((goal) => goal.name === "乱写的")!;
  assert.deepEqual([hand.state, hand.hue], ["paused", "teal"]);
  assert.equal(odd.state, "active");
  assert.ok((GOAL_HUES as readonly string[]).includes(odd.hue), "a colour that stays with it");
  index();
  assert.equal(snapshot().goals.find((goal) => goal.name === "乱写的")!.hue, odd.hue);
});

test("a closed folder's line comes from the note Zirma keeps; without the note it says nothing", () => {
  const { op, shelf, write, notes, world } = setup();
  const a = op("goal.create", { name: "LeetCode", template: "exam" }).id as string;
  const b = op("goal.create", { name: "找工作", template: "jobs" }).id as string;
  const c = op("goal.create", { name: "读书" }).id as string;
  // With no note yet a folder says nothing of when.
  assert.deepEqual(shelf()[a], { last: null });
  // The note names the page the user stopped in: the line is when that page last changed.
  write("目标/LeetCode/题目表", "| 题目 | 类型 | 状态 | 上次 |\n| --- | --- | --- | --- |\n| 两数之和 | 数组 | 会了 | 今天 |\n");
  write("目标/LeetCode/近况", "---\nzirma-tidied: 2026-12-01T08:00:00.000Z\nnext: todo:t1\nstopped: 目标/LeetCode/题目表\n---\n上次：做到两数之和。\n");
  // A note that names no page, or a page that is gone: a line with nothing on it.
  write("目标/找工作/近况", "---\nzirma-tidied: 2026-12-01T08:00:00.000Z\n---\n上次：还没开始。\n");
  const lines = shelf();
  const stopped = notes.pages(world).find((page) => page.id === "目标/LeetCode/题目表")!;
  assert.equal(lines[a].last, stopped.mtime);
  assert.equal(lines[b].last, null);
  assert.equal(lines[c].last, null);
  write("目标/找工作/近况", "---\nstopped: 目标/找工作/没有这一页\n---\n上次：……\n");
  assert.equal(shelf()[b].last, null);
});

test("「最近」 lists the pages lately written in across the things, newest first; a thing's own file, cover and note are not among them", () => {
  const { op, write, world, module } = setup();
  const a = op("goal.create", { name: "LeetCode", template: "exam" }).id as string;
  const b = op("goal.create", { name: "读书", template: "blank" }).id as string;
  op("note.create", { parent: null, title: "不在任何一件事里" });
  const recent = () => runQuery([module], world, "goal.recent", {}) as GoalRecent[];
  const at = (page: string) => recent().findIndex((one) => one.page === page);
  write("目标/LeetCode/题目表", "| 题目 |\n| --- |\n| 两数之和 |\n");
  write("目标/读书/书单", "- 一本\n");
  write("目标/LeetCode/近况", "---\nzirma-tidied: 2026-12-01T08:00:00.000Z\n---\n上次：两数之和。\n");
  write("目标/LeetCode/工作台", "```zirma\nwidget: note\n```\n");
  write("目标/LeetCode/目标", "三月前刷完\n");
  const pages = recent().map((one) => one.page);
  assert.ok(at("目标/读书/书单") !== -1 && at("目标/LeetCode/题目表") !== -1, pages.join(", "));
  assert.equal(recent().find((one) => one.page === "目标/读书/书单")?.goal, b);
  assert.equal(recent().find((one) => one.page === "目标/LeetCode/题目表")?.goal, a);
  for (const own of ["目标/LeetCode/近况", "目标/LeetCode/工作台", "目标/LeetCode/目标", "不在任何一件事里"]) assert.ok(!pages.includes(own), `${own} is not listed: ${pages.join(", ")}`);
  const times = recent().map((one) => one.mtime);
  assert.deepEqual(times, [...times].sort((x, y) => y - x), "newest first");
  assert.ok(recent().length <= RECENT_MAX);
});

test("The folders stand in the order the user put them in: placed ones first, the rest after, the oldest first", () => {
  const { op, snapshot, index } = setup();
  const order = () => snapshot().goals.map((goal) => goal.name);
  const a = op("goal.create", { name: "甲" }).id as string;
  const b = op("goal.create", { name: "乙" }).id as string;
  const c = op("goal.create", { name: "丙" }).id as string;
  assert.deepEqual(order(), ["丙", "乙", "甲"], "never placed: by the day they were made, then by name");
  assert.deepEqual(op("goal.place", { ids: [c, a, b] }), { ok: true });
  assert.deepEqual(order(), ["丙", "甲", "乙"]);
  // One made afterwards comes after the placed ones; a list that leaves some out keeps their turn after it.
  const d = op("goal.create", { name: "丁" }).id as string;
  assert.deepEqual(order(), ["丙", "甲", "乙", "丁"]);
  op("goal.place", { ids: [d, "no-such-goal", d] });
  assert.deepEqual(order(), ["丁", "丙", "甲", "乙"]);
  // The order is the user's and in no file: reading the folders again leaves it.
  index();
  assert.deepEqual(order(), ["丁", "丙", "甲", "乙"]);
});
