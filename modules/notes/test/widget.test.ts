/** A component on a page (docs/design/workbench.md §4.1, §5.3): how a `zirma` block is read and written back, where
 * a cover's components go, what a door's row says, and how quick notes are kept on a page. The pages are made up;
 * the library is a temporary folder. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import { createNotesModule, listHistory, safeName } from "../src/index.ts";
import { jotOnPage } from "../src/jot.ts";
import {
  appendJot, arrangeBench, asLinks, benchShape, benchText, doorTo, isBenchName, jotWords, kindNow, lastJot, layoutBench, linksOf, newWidget, parsePage, propOf, readDoor, readLink, readWidget, rowsOf, SMALL_SHOWN, writeLink,
  widgetOf, withLink, withProp, withRows, writeDoor, writeWidget, type BenchAct,
} from "../src/markdown/index.ts";

test("a zirma block that says `widget:` first is a component; its settings, rows and size are read", () => {
  const widget = readWidget("widget: doors\nsize: main\n- LeetCode | https://leetcode.com/problemset/\n- 计划.md\n")!;
  assert.equal(widget.kind, "doors");
  assert.equal(widget.size, "main");
  assert.deepEqual(rowsOf(widget), ["LeetCode | https://leetcode.com/problemset/", "计划.md"]);
  assert.equal(readWidget("widget: timeline\nsource: 计划.md\nuntil: 2027-03-01")!.size, "small");
  assert.equal(propOf(readWidget("widget: timeline\nSource:  计划.md ")!, "source"), "计划.md");
  assert.equal(readWidget("Widget： note\npage： 速记")!.kind, "note", "a full-width colon is a colon");
  assert.equal(readWidget("widget: note\nsize: strip")!.size, "strip");
  assert.equal(readWidget("widget: note\nsize: huge")!.size, "small");
  // Not a component: nothing said, something else said first, a name that is not one.
  for (const text of ["", "size: main\nwidget: doors", "just words", "widget:", "widget: two words", "- a row\nwidget: doors"]) assert.equal(readWidget(text), null, JSON.stringify(text));
});

test("only a code block whose language is zirma is a component", () => {
  const blocks = parsePage("words\n\n```zirma\nwidget: todos\n```\n\n```js\nwidget: todos\n```\n\n``` Zirma\nwidget: note\n```\n").blocks.map((source) => source.block);
  assert.deepEqual(blocks.map((block) => widgetOf(block)?.kind ?? null), [null, "todos", null, "note"]);
});

test("a block is written back as it was; other rows change only the rows", () => {
  const text = "widget: doors\n# the user's own line\nsize: main\n\n- A | https://a.example\n- B | https://b.example\n\n";
  const widget = readWidget(text)!;
  assert.equal(writeWidget(widget), text);
  assert.equal(writeWidget(withRows(widget, ["A | https://a.example", "B | https://b.example", "C"])), "widget: doors\n# the user's own line\nsize: main\n\n- A | https://a.example\n- B | https://b.example\n- C\n\n");
  assert.equal(writeWidget(withRows(widget, [])), "widget: doors\n# the user's own line\nsize: main\n\n\n");
  // The first row of a component that had none goes after what it says, before its empty lines.
  assert.equal(writeWidget(withRows(readWidget("widget: doors\n")!, ["计划.md"])), "widget: doors\n- 计划.md\n");
  assert.equal(writeWidget(withRows(readWidget("widget: doors")!, ["a\nb", "  "])), "widget: doors\n- a b");
  assert.equal(newWidget("note", { props: { page: "速记" } }), "widget: note\npage: 速记");
  assert.equal(newWidget("todos", { size: "main" }), "widget: todos\nsize: main");
});

test("a cover's text is plain Markdown, and reads back as its components", () => {
  const text = benchText([newWidget("todos", { size: "main" }), newWidget("doors"), newWidget("note", { props: { page: "速记" } })]);
  assert.equal(text, "```zirma\nwidget: todos\nsize: main\n```\n\n```zirma\nwidget: doors\n```\n\n```zirma\nwidget: note\npage: 速记\n```\n");
  assert.deepEqual(parsePage(text).blocks.map((source) => widgetOf(source.block)?.kind), ["todos", "doors", "note"]);
  assert.ok(isBenchName("工作台") && isBenchName("Workbench") && isBenchName(" workbench "));
  assert.ok(!isBenchName("工作台 2") && !isBenchName("Desk"));
});

test("three places: one strip, one main component, the rest small in the page's order", () => {
  const w = (size: "strip" | "main" | "small") => ({ size });
  const at = (widgets: Parameters<typeof layoutBench>[0]) => layoutBench(widgets).places.map((place) => place.at);
  // The one that asks to be main is; the page's words are not components.
  assert.deepEqual(at([null, w("strip"), w("small"), w("main"), null, w("small")]), ["words", "strip", "small", "main", "words", "small"]);
  // None asks: the first that is not the strip.
  assert.deepEqual(at([w("strip"), w("small"), w("small")]), ["strip", "main", "small"]);
  // Two ask for the same place: the first has it, the other is small.
  assert.deepEqual(at([w("main"), w("main"), w("strip"), w("strip")]), ["main", "small", "strip", "small"]);
  // Only a strip, or nothing at all.
  assert.deepEqual(layoutBench([w("strip")]), { places: [{ at: "strip" }], strip: 0, main: null, small: [] });
  assert.deepEqual(layoutBench([null]), { places: [{ at: "words" }], strip: null, main: null, small: [] });
  // The small ones past the first five are folded.
  const many = layoutBench([w("main"), ...Array.from({ length: SMALL_SHOWN + 2 }, () => w("small"))]);
  assert.deepEqual(many.places.slice(1).map((place) => (place.at === "small" ? place.folded : null)), [false, false, false, false, false, true, true]);
  assert.deepEqual(many.small, [1, 2, 3, 4, 5, 6, 7]);
});

test("a setting is changed in its own line; a new one goes after the settings, before the rows", () => {
  const widget = readWidget("widget: doors\n# mine\nsize: main\n\n- A | https://a.example\n")!;
  assert.equal(writeWidget(withProp(widget, "size", "strip")), "widget: doors\n# mine\nsize: strip\n\n- A | https://a.example\n");
  assert.equal(writeWidget(withProp(widget, "size", null)), "widget: doors\n# mine\n\n- A | https://a.example\n");
  assert.equal(writeWidget(withProp(widget, "Hidden", "yes")), "widget: doors\n# mine\nsize: main\nhidden: yes\n\n- A | https://a.example\n");
  assert.equal(withProp(widget, "hidden", "yes").hidden, true);
  assert.equal(withProp(widget, "size", null).size, "small");
  // Its name is not a setting, and taking out one it does not have changes nothing.
  assert.equal(writeWidget(withProp(widget, "widget", "note")), writeWidget(widget));
  assert.equal(writeWidget(withProp(widget, "page", null)), writeWidget(widget));
});

test("a component taken off the bench stays in the page and has no place", () => {
  assert.equal(readWidget("widget: doors\nhidden: yes\n- A | https://a.example")!.hidden, true);
  for (const said of ["no", "", "later"]) assert.equal(readWidget(`widget: doors\nhidden: ${said}`)!.hidden, false, said);
  const widgets = parsePage(benchText(["widget: todos", "widget: doors\nsize: main\nhidden: yes\n- A | https://a.example", "widget: note"])).blocks.map((source) => widgetOf(source.block));
  // The hidden one asked to be the main one: it is off, so the first laid out is.
  assert.deepEqual(layoutBench(widgets), { places: [{ at: "main" }, { at: "off" }, { at: "small", nth: 0, folded: false }], strip: null, main: 0, small: [2] });
});

/** A bench's blocks after a change, as the page's text would read. */
function arranged(blocks: readonly string[], act: BenchAct): string[] | null {
  const widgets = blocks.map((text) => readWidget(text));
  return arrangeBench(widgets, act)?.map((block) => block.text ?? blocks[block.from!]) ?? null;
}

test("arranging a bench: the main one, taken off and put back, added, moved; only the page's blocks change", () => {
  const bench = ["widget: todos\nsize: main", "about this desk", "widget: doors\n- A | https://a.example", "widget: note\npage: 速记", "widget: timeline"];
  // Another is the main one: it says so, and the one that did no longer does.
  assert.deepEqual(arranged(bench, { do: "main", at: 3 }), ["widget: todos", "about this desk", "widget: doors\n- A | https://a.example", "widget: note\npage: 速记\nsize: main", "widget: timeline"]);
  assert.equal(arranged(bench, { do: "main", at: 0 }), null, "it is already");
  assert.equal(arranged(bench, { do: "main", at: 1 }), null, "the page's words are not a component");
  // With none asking, the first is the main one; another made main is the only one that says so.
  assert.deepEqual(arranged(["widget: todos", "widget: note"], { do: "main", at: 1 }), ["widget: todos", "widget: note\nsize: main"]);
  // Taken off: one that says something of its own (rows, a setting) is kept, hidden; one that says only its name is
  // gone from the page (what it reads stays in the folder).
  assert.deepEqual(arranged(bench, { do: "off", at: 2 }), [bench[0], bench[1], "widget: doors\nhidden: yes\n- A | https://a.example", bench[3], bench[4]]);
  assert.deepEqual(arranged(bench, { do: "off", at: 3 }), [bench[0], bench[1], bench[2], "widget: note\npage: 速记\nhidden: yes", bench[4]]);
  assert.deepEqual(arranged(bench, { do: "off", at: 4 }), bench.slice(0, 4));
  assert.deepEqual(arranged(["widget: doors\nsize: main\n- A | https://a.example", "widget: note"], { do: "off", at: 0 }), ["widget: doors\nhidden: yes\n- A | https://a.example", "widget: note"], "put back, it is a small one");
  // The last one laid out stays: a bench is never left with nothing on it.
  assert.equal(arranged(["widget: note", "widget: doors\nhidden: yes\n- A"], { do: "off", at: 0 }), null);
  // Put back.
  assert.deepEqual(arranged(["widget: note", "widget: doors\nhidden: yes\n- A"], { do: "back", at: 1 }), ["widget: note", "widget: doors\n- A"]);
  assert.equal(arranged(bench, { do: "back", at: 2 }), null, "it is on the bench");
  // Added after the others; words that are not a component are not added.
  assert.deepEqual(arranged(bench, { do: "add", text: "widget: note\npage: 想法" }), [...bench, "widget: note\npage: 想法"]);
  assert.equal(arranged(bench, { do: "add", text: "just words" }), null);
  // One place up or down among the small ones (2, 3, 4 here); the main one and the page's words stay.
  assert.deepEqual(arranged(bench, { do: "step", at: 3, by: -1 }), [bench[0], bench[1], bench[3], bench[2], bench[4]]);
  assert.deepEqual(arranged(bench, { do: "step", at: 3, by: 1 }), [bench[0], bench[1], bench[2], bench[4], bench[3]]);
  assert.deepEqual(arranged(bench, { do: "step", at: 2, by: 1 }), [bench[0], bench[1], bench[3], bench[2], bench[4]]);
  assert.equal(arranged(bench, { do: "step", at: 2, by: -1 }), null, "the first small one");
  assert.equal(arranged(bench, { do: "step", at: 4, by: 1 }), null, "the last");
  assert.equal(arranged(bench, { do: "step", at: 0, by: 1 }), null, "the main one is not in the column");
  // Dragged before another, or after the last; where it already is changes nothing.
  assert.deepEqual(arranged(bench, { do: "put", at: 4, before: 2 }), [bench[0], bench[1], bench[4], bench[2], bench[3]]);
  assert.deepEqual(arranged(bench, { do: "put", at: 2, before: null }), [bench[0], bench[1], bench[3], bench[4], bench[2]]);
  assert.equal(arranged(bench, { do: "put", at: 2, before: 3 }), null);
  assert.equal(arranged(bench, { do: "put", at: 4, before: null }), null);
  // Whatever is done, the layout that follows has one main component.
  for (const act of [{ do: "main", at: 4 }, { do: "off", at: 0 }, { do: "step", at: 3, by: 1 }] as BenchAct[]) {
    const after = arranged(bench, act)!.map((text) => readWidget(text));
    assert.equal(layoutBench(after).places.filter((place) => place.at === "main").length, 1, JSON.stringify(act));
  }
});

test("a bench's shape is how it is laid out, without what is on it", () => {
  const cover = "---\ncreated: 2026-01-01\n---\n我的桌子。\n\n" + benchText([
    "widget: doors\n- LeetCode | https://leetcode.com/problemset/\n- 计划",
    "widget: todos\n# mine\nsize: main",
    "widget: note\npage: 速记\nhidden: yes",
    "widget: note\nsize: main\npage: 想法",
    "widget: timeline\nsize: strip\nsource: 计划",
  ]);
  const shape = benchShape(parsePage(cover).blocks.map((source) => widgetOf(source.block)));
  // No door's address, no words of the page, not the one taken off; the second that asked to be main is small.
  assert.equal(shape, benchText(["widget: doors", "widget: todos\nsize: main", "widget: note\npage: 想法", "widget: timeline\nsize: strip\nsource: 计划"]));
  // A bench with none asking: the one that is the main one says so in the shape.
  assert.equal(benchShape([readWidget("widget: note"), readWidget("widget: doors\n- A")]), benchText(["widget: note\nsize: main", "widget: doors"]));
});

test("a door is a row: a name and where it leads, a web address or a page", () => {
  assert.deepEqual(readDoor("LeetCode | https://leetcode.com/problemset/"), { name: "LeetCode", to: { kind: "web", url: "https://leetcode.com/problemset/" } });
  assert.deepEqual(readDoor("https://example.com/a?b=1"), { name: "", to: { kind: "web", url: "https://example.com/a?b=1" } });
  assert.deepEqual(readDoor("课程 | example.com/course"), { name: "课程", to: { kind: "web", url: "https://example.com/course" } });
  assert.deepEqual(readDoor("<https://example.com>"), { name: "", to: { kind: "web", url: "https://example.com" } });
  assert.deepEqual(readDoor("计划.md"), { name: "", to: { kind: "page", target: "计划" } });
  assert.deepEqual(readDoor("我的计划 | [[计划]]"), { name: "我的计划", to: { kind: "page", target: "计划" } });
  assert.deepEqual(readDoor("[[计划|怎么走]]"), { name: "", to: { kind: "page", target: "计划" } });
  assert.deepEqual(readDoor("题目表"), { name: "", to: { kind: "page", target: "题目表" } });
  // Leads nowhere: nothing after the bar, or an address that is not the web's.
  assert.equal(readDoor("名字 | "), null);
  assert.equal(readDoor("x | javascript:alert(1)"), null);
  assert.equal(doorTo("file:///etc/passwd"), null);
  // Written as a row any reader of the file understands, and read back the same.
  for (const door of [{ name: "A | B", to: { kind: "web", url: "https://a.example" } }, { name: "", to: { kind: "page", target: "目标/学习/计划" } }] as const) {
    const back = readDoor(writeDoor(door))!;
    assert.deepEqual(back.to, door.to);
    assert.equal(back.name, door.name.replace(" | ", " "));
  }
});

/** Names a file can have from another app: with a mark a link reads as its own, or with white space at an end. */
const MARKED = ["C# 入门", "x^2", "a|b", "题目[1", "题目]1", "[[草稿]]", "#标签", "a | pin", "a | found | why", "100% #1", "a%23b#c", "课/C# 入门", "C#/讲义", "计划 ", "a#b.md"];

test("a row leads to a page whose name has a mark of a link's in it: #, ^, |, [ or ]", () => {
  for (const target of MARKED) {
    const to = { kind: "page" as const, target };
    assert.deepEqual(doorTo(writeDoor({ name: "", to })), to, target);
    assert.deepEqual(readDoor(writeDoor({ name: "我的", to })), { name: "我的", to }, target);
    // With each mark a link's row can have after it, too.
    for (const link of [{ name: "", to, pin: false }, { name: "我的", to, pin: true }, { name: "", to, pin: false, found: "因为 | 它" }]) {
      const back = readLink(writeLink(link))!;
      assert.deepEqual({ ...back, found: undefined }, { ...link, found: undefined }, target);
      assert.equal(back.found === undefined, link.found === undefined, target);
    }
  }
  assert.equal(writeDoor({ name: "", to: { kind: "page", target: "课/C# 入门" } }), "zirma://page/课/C%23%20入门", "said so that it can still be read in the file");
});

test("a page's name with a % in it is written and read as it is", () => {
  for (const target of ["100%", "50% off", "100%23", "a%7Cb", "%E8%AE%A1", "%"]) {
    const to = { kind: "page" as const, target };
    assert.equal(writeDoor({ name: "", to }), `${target}.md`);
    assert.deepEqual(doorTo(`${target}.md`), to);
  }
});

test("a row from before leads where it led, whatever marks are in it", () => {
  const page = (target: string) => ({ kind: "page", target });
  for (const [row, to] of [
    ["计划.md", page("计划")], ["目标/学习/计划.MD", page("目标/学习/计划")], ["[[计划#目标|怎么走]]", page("计划")], ["题目表", page("题目表")],
    // A name a link takes apart was read as the page before the mark, or after the bar; it still is.
    ["C# 入门.md", page("C")], ["x^2.md", page("x")], ["a|b.md", page("b")], ["题目[1].md", null],
    // Letters that look like an address's are the name's own.
    ["100%23.md", page("100%23")], ["C%23 入门.md", page("C%23 入门")], ["page/C%23.md", page("page/C%23")],
  ] as const) assert.deepEqual(readDoor(row)?.to ?? null, to, row);
  // An address that is not one of ours, or says no page, leads nowhere.
  for (const row of ["zirma://page/", "zirma://page/50%", "zirma://pages/a", "[[zirma://nowhere]].md"]) assert.equal(readDoor(row), null, row);
});

test("quick notes go under their day, at the end of the page; the user's own lines stay", () => {
  assert.equal(appendJot("", " 链式法则从后往前乘 \n", "2026-12-06"), "## 2026-12-06\n\n链式法则从后往前乘\n");
  assert.equal(appendJot("---\ncreated: 2026-12-01\n---\n", "一", "2026-12-06"), "---\ncreated: 2026-12-01\n---\n## 2026-12-06\n\n一\n");
  const day = "---\nicon: bulb\n---\n我自己写的一行。\n\n## 2026-12-06\n\n一\n";
  assert.equal(appendJot(day, "二\n\n\n\n三", "2026-12-06"), `${day}\n二\n\n三\n`);
  assert.equal(appendJot(day, "明天的", "2026-12-07"), `${day}\n## 2026-12-07\n\n明天的\n`);
  assert.equal(appendJot(day, "  \n ", "2026-12-06"), null);
  assert.equal(jotWords("a  \r\n\r\n\r\n\r\nb\n"), "a\n\nb");
  assert.deepEqual(lastJot(`${day}\n二\n三\n`), { day: "2026-12-06", words: "二\n三" });
  assert.deepEqual(lastJot("没有日子的一页\n"), { day: null, words: "没有日子的一页" });
  assert.equal(lastJot("---\ncreated: 2026-12-01\n---\n"), null);
  assert.equal(lastJot("## 2026-12-06\n\n"), null);
});

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "zirma-jot-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  t.after(() => world.close());
  const { library, id } = module.library(world);
  return { world, library, id, module };
}

test("the first quick note makes its page; later ones are saves of the user's, never over a page changed elsewhere", (t) => {
  const { world, library, id } = setup(t);
  const jot = (page: string, text: string, today = "2026-12-06") => jotOnPage(world, library, id, { id: page, text, today });
  assert.deepEqual(jot("目标/学习/速记", "第一笔"), { ok: true, id: "目标/学习/速记", made: true });
  assert.equal(library.read("目标/学习/速记")!.text, "---\ncreated: 2026-12-06\n---\n## 2026-12-06\n\n第一笔\n");
  assert.deepEqual(jot("目标/学习/速记", "第二笔"), { ok: true, id: "目标/学习/速记", made: false });
  assert.deepEqual(jot("目标/学习/速记", "第三笔", "2026-12-07"), { ok: true, id: "目标/学习/速记", made: false });
  assert.equal(library.read("目标/学习/速记")!.text, "---\ncreated: 2026-12-06\n---\n## 2026-12-06\n\n第一笔\n\n第二笔\n\n## 2026-12-07\n\n第三笔\n");
  // They are the user's own writing: made, then edited, in the page's history.
  assert.deepEqual(listHistory(world, "目标/学习/速记").map((entry) => [entry.kind, entry.actor]).reverse().slice(0, 2), [["create", "user"], ["edit", "user"]]);
  // Nothing to note, one of Zirma's pages, a name no file can have: refused, nothing written.
  assert.deepEqual(jot("目标/学习/速记", "  "), { ok: false, reason: "empty" });
  assert.deepEqual(jot("zirma_notes/x", "words"), { ok: false, reason: "zirma" });
  assert.deepEqual(jot("目标//速记", "words"), { ok: false, reason: "bad_name" });
  // A name is kept as a file can have it, the same each time.
  assert.deepEqual(jot("a/b: c", "one"), { ok: true, id: `a/${safeName("b: c")}`, made: true });
  assert.deepEqual(jot("a/b: c", "two"), { ok: true, id: "a/b c", made: false });
});

test("POST /api/notes/jot keeps a quick note, and refuses with the notes' own reason", async (t) => {
  const { world, library, module } = setup(t);
  const route = module.routes!.find((one) => one.path === "/api/notes/jot")!;
  let told = 0;
  const call = async (body: unknown) => route.handle({ world, body, query: new URLSearchParams(), changed: () => { told += 1; }, log: () => {}, web: { on: false }, startJob: () => "" } as never);
  const kept = await call({ id: "速记", text: "一笔" }) as { status: number; json: { ok: boolean; id?: string } };
  assert.equal(kept.status, 200);
  assert.equal(kept.json.id, "速记");
  assert.match(library.read("速记")!.text, /\n一笔\n$/);
  assert.equal(told, 1);
  // A page of Zirma's is not the user's to write: refused, its reason kept for the page to say, nothing written.
  await assert.rejects(call({ id: "zirma_notes/x", text: "一笔" }), { name: "Refused", code: "no_permission", detail: { reason: "zirma" } });
  assert.equal(library.read("zirma_notes/x"), null);
  assert.equal(told, 1);
});

test("a link is a row: a name and an address, a mark after one kept at the top, and why after one Zirma found", () => {
  assert.deepEqual(readLink("https://example.com/a"), { name: "", to: { kind: "web", url: "https://example.com/a" }, pin: false });
  assert.deepEqual(readLink("Problem bank | https://problems.example.com/all | pin"), { name: "Problem bank", to: { kind: "web", url: "https://problems.example.com/all" }, pin: true });
  assert.deepEqual(readLink("https://example.com/a |pin"), { name: "", to: { kind: "web", url: "https://example.com/a" }, pin: true });
  assert.deepEqual(readLink("example.com/a | PIN"), { name: "", to: { kind: "web", url: "https://example.com/a" }, pin: true });
  assert.deepEqual(readLink("https://example.com/a | found | it walks through eviction | step by step"), { name: "", to: { kind: "web", url: "https://example.com/a" }, pin: false, found: "it walks through eviction | step by step" });
  assert.deepEqual(readLink("A name | https://example.com/a | found"), { name: "A name", to: { kind: "web", url: "https://example.com/a" }, pin: false, found: "" });
  // A page of the notes (a door that led to one) is still a row; a row that leads nowhere is none.
  assert.deepEqual(readLink("计划.md"), { name: "", to: { kind: "page", target: "计划" }, pin: false });
  assert.equal(readLink("mailto:someone"), null);
  assert.equal(readLink("   "), null);
  // An address with a bar in it is all address; written back, the bar cannot be taken for a mark.
  assert.deepEqual(readLink("https://example.com/css?family=A|B"), { name: "", to: { kind: "web", url: "https://example.com/css?family=A|B" }, pin: false });
  assert.equal(writeLink({ name: "", to: { kind: "web", url: "https://example.com/css?family=A|B" }, pin: true }), "https://example.com/css?family=A%7CB | pin");
  for (const row of ["https://example.com/a", "Problem bank | https://problems.example.com/all | pin", "https://example.com/a | found | why it was found", "A name | https://example.com/a | found", "计划.md"]) {
    assert.equal(writeLink(readLink(row)!), row, row);
  }
  assert.equal(writeLink({ name: "a | b\nc", to: { kind: "web", url: "https://example.com" }, pin: false }), "a b c | https://example.com");
});

test("a row can lead to a conversation, by its address", () => {
  const chat = { kind: "chat" as const, id: "8f2c_A-1" };
  assert.deepEqual(readLink("Why it is stable | zirma://chat/8f2c_A-1"), { name: "Why it is stable", to: chat, pin: false });
  assert.deepEqual(readLink("zirma://chat/8f2c_A-1 | pin"), { name: "", to: chat, pin: true });
  for (const row of ["Why it is stable | zirma://chat/8f2c_A-1", "zirma://chat/8f2c_A-1 | pin"]) assert.equal(writeLink(readLink(row)!), row, row);
  assert.equal(writeLink({ name: "a | b", to: chat, pin: false }), "a b | zirma://chat/8f2c_A-1", "a title's own bar does not split the row");
  assert.equal(readLink("x | zirma://chat/"), null);
  assert.equal(readLink("x | zirma://todo/1"), null);
  const page = withLink("Words.\n", { name: "Why", to: chat, pin: false })!;
  assert.deepEqual(linksOf(widgetOf(parsePage(page).blocks[1].block)!).map((one) => one.link.to), [chat]);
  assert.equal(withLink(page, { name: "Again", to: chat, pin: false }), null, "once is enough");
});

test("a doors block of before reads as links with nothing in it changed; its first change writes it as one", () => {
  const text = "widget: doors\n# mine\nsize: main\n- LeetCode | https://leetcode.com/problemset/\n- 计划.md\n- pin | https://example.com/pin\n- nowhere:\n";
  const doors = readWidget(text)!;
  // A door to a site is a link kept at the top; a door to a page is a page. A door named "pin" is not a mark.
  assert.deepEqual(linksOf(doors), [
    { at: 0, link: { name: "LeetCode", to: { kind: "web", url: "https://leetcode.com/problemset/" }, pin: true } },
    { at: 1, link: { name: "", to: { kind: "page", target: "计划" }, pin: false } },
    { at: 2, link: { name: "pin", to: { kind: "web", url: "https://example.com/pin" }, pin: true } },
  ]);
  assert.equal(writeWidget(doors), text, "reading changes nothing");
  // Written as links: its name, and each site marked; every other line where it was, the row that leads nowhere too.
  const links = asLinks(doors);
  assert.equal(writeWidget(links), "widget: links\n# mine\nsize: main\n- LeetCode | https://leetcode.com/problemset/ | pin\n- 计划.md\n- pin | https://example.com/pin | pin\n- nowhere:\n");
  assert.deepEqual(linksOf(links).map((one) => [one.at, one.link.pin]), [[0, true], [1, false], [2, true]], "it reads the same after");
  assert.equal(asLinks(links), links, "a links block is left as it is");
  assert.equal(asLinks(readWidget("widget: note")!).kind, "note");
  // One name for the two, for what is kept about the component.
  assert.deepEqual([kindNow("doors"), kindNow("links"), kindNow("todos")], ["links", "links", "todos"]);
  // A new link added to what was a doors block is not taken for a pinned one.
  const more = withRows(links, [...rowsOf(links), "https://example.com/new"]);
  assert.deepEqual(linksOf(more).map((one) => one.link.pin), [true, false, true, false]);
});

test("a link put on a cover goes at the end of its links, a doors block written as links first, else in a links block of its own; one already there is not put twice", async () => {
  const { withLink } = await import("../src/markdown/widget.ts");
  const web = (url: string, name = "") => ({ name, to: { kind: "web" as const, url }, pin: false });
  const page = "---\ncreated: 2026-12-16\n---\n\n```zirma\nwidget: todos\nsize: main\n```\n\n```zirma\nwidget: links\n- https://a.example.com | pin\n```\n\nWords after.\n";
  assert.equal(withLink(page, web("https://b.example.com", "B")),
    "---\ncreated: 2026-12-16\n---\n\n```zirma\nwidget: todos\nsize: main\n```\n\n```zirma\nwidget: links\n- https://a.example.com | pin\n- B | https://b.example.com\n```\n\nWords after.\n");
  assert.equal(withLink(page, web("https://a.example.com")), null, "the same address is there already");
  assert.equal(withLink(page, web("https://A.example.com/"), (a, b) => new URL(a).href === new URL(b).href), null, "one address written two ways");
  assert.equal(withLink("```zirma\nwidget: todos\n```\n", web("https://b.example.com")), "```zirma\nwidget: todos\n```\n\n```zirma\nwidget: links\n- https://b.example.com\n```\n");
  assert.equal(withLink("", web("https://b.example.com")), "```zirma\nwidget: links\n- https://b.example.com\n```\n");
  const doors = withLink("```zirma\nwidget: doors\n- 题库 | https://a.example.com\n```\n", web("https://b.example.com"));
  assert.equal(doors, "```zirma\nwidget: links\n- 题库 | https://a.example.com | pin\n- https://b.example.com\n```\n");
  assert.equal(withLink("\r\n```zirma\r\nwidget: links\r\n```\r\n", web("https://b.example.com")), "\r\n```zirma\r\nwidget: links\r\n- https://b.example.com\r\n```\r\n", "the page's own line ends");
});

test("a link taken off a cover takes its row alone, and gives back the page it was put on", async () => {
  const { withLink, withoutLink } = await import("../src/markdown/widget.ts");
  const page = "Before.\n\n```zirma\nwidget: links\n- https://a.example.com | pin\n```\n";
  const put = withLink(page, { name: "", to: { kind: "web", url: "https://b.example.com" }, pin: false })!;
  assert.equal(withoutLink(put, "https://b.example.com"), page);
  assert.equal(withoutLink(page, "https://c.example.com"), null);
});

test("a web page or a page pinned on a cover goes after the pinned rows; unpinned, a web page stays a link and a page's row goes; the pinned rows take a new order in their own places", async () => {
  const { withPin, withPinOrder } = await import("../src/markdown/widget.ts");
  const web = (url: string) => ({ kind: "web" as const, url });
  const page = (target: string) => ({ kind: "page" as const, target });
  const cover = "Before.\n\n```zirma\nwidget: links\n- https://a.example.com | pin\n- https://b.example.com\n- https://c.example.com\n```\n";
  // A link there already: marked, and moved to after the pinned one.
  const b = withPin(cover, web("https://c.example.com"), true)!;
  assert.equal(b, "Before.\n\n```zirma\nwidget: links\n- https://a.example.com | pin\n- https://c.example.com | pin\n- https://b.example.com\n```\n");
  assert.equal(withPin(b, web("https://c.example.com"), true), null, "pinned already");
  // A page of the notes: a row of its own, written as a page.
  const p = withPin(b, page("错题本"), true)!;
  assert.equal(p, "Before.\n\n```zirma\nwidget: links\n- https://a.example.com | pin\n- https://c.example.com | pin\n- 错题本.md | pin\n- https://b.example.com\n```\n");
  assert.equal(withPin(p, page("错题本.md".replace(/\.md$/, "")), true), null, "the same page");
  // Unpinned: the web page stays where it is, unmarked; the page's row goes.
  assert.equal(withPin(p, web("https://a.example.com"), false), "Before.\n\n```zirma\nwidget: links\n- https://a.example.com\n- https://c.example.com | pin\n- 错题本.md | pin\n- https://b.example.com\n```\n");
  assert.equal(withPin(p, page("错题本"), false), b);
  assert.equal(withPin(cover, web("https://b.example.com"), false), null, "not pinned");
  // No links at all: a block made for it; unpinning there is nothing to do.
  assert.equal(withPin("Words.\n", page("计划"), true), "Words.\n\n```zirma\nwidget: links\n- 计划.md | pin\n```\n");
  assert.equal(withPin("Words.\n", page("计划"), false), null);
  // A new order for the pinned: in the slots they had, the unpinned row where it was.
  assert.equal(withPinOrder(p, [page("错题本"), web("https://a.example.com")]),
    "Before.\n\n```zirma\nwidget: links\n- 错题本.md | pin\n- https://a.example.com | pin\n- https://c.example.com | pin\n- https://b.example.com\n```\n");
  assert.equal(withPinOrder(p, [web("https://a.example.com"), web("https://c.example.com"), page("错题本")]), null, "the same order");
});
