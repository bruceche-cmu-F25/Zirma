/** A goal's desk as Zirma reads it (docs/design/workbench.md §16.6; D1): the components on the cover page in the order
 * they stand with what each holds now, the folder's pages, and the page open there when the question comes from the
 * desk. Its links are read with what Links says of each (D3); a `doors` block of before reads as links. Read only.
 * The goals are made up, in a temporary folder. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { invokeOp, runQuery, runTools } from "@zirma/module-kit";
import { createNotesModule, createPage, savePage } from "@zirma/module-notes";
import { benchText, newWidget } from "@zirma/module-notes/markdown";
import { addTodo, listTodos, todoModule } from "@zirma/module-todo";
import { atDesk, createGoalsModule, deskOf, type GoalBrowser, type GoalDetail, type GoalLinks, type WebLike } from "../src/index.ts";

function setup(locale: "zh" | "en" = "en", links?: GoalLinks, browser?: GoalBrowser) {
  const root = mkdtempSync(join(tmpdir(), "zirma-goal-desk-test-"));
  const notes = createNotesModule({ defaultRoot: root });
  const todos = (world: World) => listTodos(world, { includeDone: true });
  const module = createGoalsModule({ notes, todos, links, browser });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations, ...todoModule.migrations, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  const { library, id: libraryId } = notes.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [notes, todoModule, module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const goal = (sentence: string, name?: string) => (op("goal.create", { sentence, ...(name ? { name } : {}), template: "blank" }) as { id: string }).id;
  const detail = (id: string) => runQuery([module], world, "goal.detail", { id }) as GoalDetail;
  /** The user writes a page of theirs: made if it is not there, saved over what it says if it is. */
  const write = (page: string, text: string) => {
    const read = library.read(page);
    if (!read) createPage(world, library, { parent: page.slice(0, page.lastIndexOf("/")), title: page.slice(page.lastIndexOf("/") + 1), text });
    else assert.ok(savePage(world, library, libraryId, { library: libraryId, id: page, base: read.fp, text }).ok);
  };
  /** The tool, called in a turn asked from a page (`context`), or from none. */
  const tool = async (name: string, params: Record<string, unknown>, context?: { view: string; open?: { id: string }; things?: string }) => {
    const found = runTools(world, [module]).find((one) => one.name === name);
    assert.ok(found, `the tool ${name}`);
    const run = submitRun(world, { requestId: `ask-${++n}`, goal: "what is on my desk?", profile: "assistant", ...(context ? { context } : {}) }).run;
    return withCoreContext({ actor: "alfred", run: { id: run.id, owner: "test" } }, async () => String(await found.execute(params, new AbortController().signal)));
  };
  return { world, notes, library, todos, op, goal, detail, write, tool };
}

test("a desk is read as it stands: the components in order with what each holds, and the folder's pages", async () => {
  const { world, library, todos, op, goal, detail, write, tool } = setup();
  const id = goal("Cover the common patterns before March", "Interviews");
  const folder = detail(id).folder, bench = detail(id).pages.bench!;
  write(bench, benchText([
    newWidget("todos", { size: "main" }),
    newWidget("doors", { rows: ["Problem bank | https://problems.example.com/all", "Plan.md"] }),
    newWidget("note", { props: { page: "Quick notes" } }),
    newWidget("timeline"),
    newWidget("count", { props: { hidden: "yes" } }),
  ]));
  write(`${folder}/Plan`, "December: hash maps.");
  write(`${folder}/LRU write-up`, "The hash map finds a key.");
  write(`${folder}/Sub/Deeper`, "A page inside a page.");
  const lru = addTodo(world, { title: "Finish 146: eviction in put", due: "2026-12-20" }).todo.id;
  const wait = addTodo(world, { title: "Referral", waitingOn: "a senior" }).todo.id;
  addTodo(world, { title: "Buy milk" });
  for (const todo of [lru, wait]) op("goal.attach", { id, part: `todo:${todo}` });

  const desk = deskOf(world, { library, todos }, id);
  assert.equal(desk.bench, bench);
  assert.equal(desk.open, null, "read from no desk: nothing is open");
  // A doors block of before is the thing's links: a door to a site is a link kept at the top, a door to a page a page.
  assert.deepEqual(desk.pieces.map((one) => [one.kind, one.at, one.holds.length]), [["todos", "main", 2], ["links", "small", 2], ["note", "small", 1], ["timeline", "small", 0], ["count", "off", 0]]);
  assert.deepEqual(desk.pieces[1].holds, ["Problem bank → https://problems.example.com/all (kept at the top)", `Plan → [page:${folder}/Plan]`]);
  assert.deepEqual(desk.pieces[2].holds, [`what is jotted here goes to [page:${folder}/Quick notes]`]);
  assert.deepEqual(desk.pages, [`${folder}/LRU write-up`, `${folder}/Plan`, `${folder}/Sub/Deeper`], "the goal's own file and its cover are not pages to list");

  const said = await tool("goal_desk", { goal: "interv" });
  assert.match(said, new RegExp(`^Interviews \\(${id}\\): Cover the common patterns before March\\n`));
  assert.match(said, new RegExp(`On the workbench \\[page:${bench.replace("/", "\\/")}\\], in the order they stand:\\n- todos \\(the main one\\): 2 open\\n  - todo:${lru}  Finish 146: eviction in put \\(due 2026-12-20\\)\\n  - todo:${wait}  Referral \\(waiting on a senior`));
  assert.match(said, /- timeline \(small\)\n- count \(taken off, kept in the page\)\n/);
  assert.match(said, /Pages in the folder \(3\): LRU write-up \[page:Goals\/Interviews\/LRU write-up\]; Plan \[page:Goals\/Interviews\/Plan\]; Deeper \[page:Goals\/Interviews\/Sub\/Deeper\]\n/);
  assert.doesNotMatch(said, /Buy milk/, "a todo of no goal is not on the desk");
  assert.doesNotMatch(said, /Open on the desk now/);
});

test("a desk's links are read as their rows say them, with what Links says of each", async () => {
  // What Links holds: the goals are handed only an address, a name and whether it has been looked at.
  const links: GoalLinks = () => [
    { url: "https://course.example.edu/lecture-9", title: "Lecture 9: linked lists", state: "seen" },
    { url: "https://blog.example.org/lru-ways", title: "Ways to write an LRU", state: "unread" },
    { url: "https://forum.example.net/interviews", title: "Interview notes", state: "todo" },
  ];
  const { world, library, goal, detail, write, tool } = setup("en", links);
  const id = goal("Cover the common patterns before March", "Interviews");
  const bench = detail(id).pages.bench!;
  write(bench, benchText([newWidget("links", { rows: [
    "https://course.example.edu/lecture-9 | pin",
    "My name for it | https://blog.example.org/lru-ways",
    "https://forum.example.net/interviews",
    "https://not-saved.example.com/page",
    "https://found.example.com/a | found | it walks through eviction step by step",
    "mailto:someone",
  ] })]));
  assert.deepEqual(deskOf(world, { library, links }, id).pieces[0].holds, [
    "Lecture 9: linked lists → https://course.example.edu/lecture-9 (kept at the top; looked at)",
    "My name for it → https://blog.example.org/lru-ways (not looked at yet)",
    "Interview notes → https://forum.example.net/interviews (to act on)",
    "https://not-saved.example.com/page → https://not-saved.example.com/page",
    "https://found.example.com/a → https://found.example.com/a (found by you, not kept yet: it walks through eviction step by step)",
  ], "a row that leads nowhere is left out; one Links does not hold says only what its row does");
  // Without Links (a home node put together without it), the rows alone.
  assert.deepEqual(deskOf(world, { library }, id).pieces[0].holds.slice(0, 2), ["https://course.example.edu/lecture-9 → https://course.example.edu/lecture-9 (kept at the top)", "My name for it → https://blog.example.org/lru-ways"]);
  assert.ok((await tool("goal_desk", { goal: id })).includes("- links (the main one): 5\n  - Lecture 9: linked lists → https://course.example.edu/lecture-9 (kept at the top; looked at)\n"), "the tool reads Links too");
});

test("asked from a goal's desk, the goal needs no name, and the page open there is said", async () => {
  const { world, goal, detail, write, tool } = setup("zh");
  const id = goal("三月前把常见题型过一遍", "面试"), other = goal("学日语", "日语");
  const folder = detail(id).folder, bench = detail(id).pages.bench!;
  write(`${folder}/计划`, "十二月：哈希表。");

  // On one of the folder's pages: the desk is this goal's, and that page is the one open.
  const onPage = await tool("goal_desk", {}, { view: "goal.home", things: "note", open: { id: `${folder}/计划` } });
  assert.match(onPage, new RegExp(`^面试 \\(${id}\\): 三月前把常见题型过一遍\\nOpen on the desk now: 计划 \\[page:${folder}/计划\\]\\n`));
  // On the cover: the workbench itself.
  assert.match(await tool("goal_desk", {}, { view: "goal.home", things: "note", open: { id: bench } }), /\nOpen on the desk now: the workbench itself\.\n/);
  // Another goal named from this desk: read, with nothing said to be open on it.
  const named = await tool("goal_desk", { goal: other }, { view: "goal.home", things: "note", open: { id: bench } });
  assert.match(named, /^日语 \(/);
  assert.doesNotMatch(named, /Open on the desk now/);

  // From anywhere else there is no desk to mean: the tool says so, and reads one when it is named.
  for (const context of [undefined, { view: "core.today" }, { view: "note.list", open: { id: `${folder}/计划` } }, { view: "goal.home" }]) {
    assert.equal(await tool("goal_desk", {}, context), "Say which goal: the user is not asking from a goal's desk");
  }
  assert.match(await tool("goal_desk", { goal: "面试" }, { view: "core.today" }), /^面试 \(/);
  assert.equal(await tool("goal_desk", { goal: "没有这件事" }), "No such goal");
  assert.equal(atDesk(world), null, "outside a turn nobody is at a desk");
});

test("a folder with no cover, an empty cover, and many pages are each said plainly", async () => {
  const { world, notes, goal, detail, write, tool } = setup();
  const id = goal("Learn to bake bread", "Bread");
  const folder = detail(id).folder, bench = detail(id).pages.bench!;
  write(bench, "");
  assert.match(await tool("goal_desk", { goal: id }), new RegExp(`The workbench \\[page:${bench}\\] has nothing on it\\.\\nNo other pages in the folder\\.`));
  for (let n = 1; n <= 63; n++) write(`${folder}/Loaf ${String(n).padStart(2, "0")}`, "");
  assert.match(await tool("goal_desk", { goal: id }), /Pages in the folder \(63\): Loaf 01 \[page:Goals\/Bread\/Loaf 01\]; .*Loaf 60 \[page:Goals\/Bread\/Loaf 60\]; and 3 more\n/);
  notes.trash(world, bench);
  assert.match(await tool("goal_desk", { goal: id }), /\nThe folder has no workbench page yet\.\n/);
});

test("a web page out on the desk is said, and read only for a site the user let Zirma read on that desk (D4)", async () => {
  let page: WebLike = { open: true, url: "https://www.problems.example.com/p/146", title: "146. LRU Cache", loading: false };
  const asked: string[] = [];
  const browser: GoalBrowser = {
    where: async () => { asked.push("where"); return page; },
    read: async () => { asked.push("read"); return { ...page, text: "Design a data structure for a least recently used cache.", console: ["error boom (app.js:1)"] }; },
  };
  const { library, op, goal, detail, write, tool } = setup("en", undefined, browser);
  const id = goal("Cover the common patterns before March", "Interviews"), other = goal("Learn Japanese", "Japanese");
  const folder = detail(id).folder, bench = detail(id).pages.bench!;
  const here = { view: "goal.home", things: "note", open: { id: bench } };

  // Out in the middle and in use (the address names no page): said, with how to let Zirma read it; not read.
  const said = await tool("goal_desk", {}, here);
  assert.match(said, /\nIn use in the middle of the desk now: a web page, "146\. LRU Cache" https:\/\/www\.problems\.example\.com\/p\/146\. The user has not let you read this site on this desk/);
  assert.doesNotMatch(said, /the workbench itself/);
  assert.match(await tool("goal_web", {}, here), /^The user has not let you read this site on this desk\. Nothing was read/);
  assert.ok(!asked.includes("read"));

  // Let on this desk: kept in the goal's file by its site, once; read with what the page logged.
  op("goal.update", { id, reads: ["problems.example.com", "PROBLEMS.example.com", "not a site!"] });
  assert.deepEqual(detail(id).reads, ["problems.example.com"]);
  assert.match(library.read(detail(id).pages.goal)!.text, /\nreads: problems\.example\.com\n/);
  assert.match(await tool("goal_desk", {}, here), /The user lets you read this site on this desk: goal_web reads it\./);
  const read = await tool("goal_web", {}, here);
  assert.match(read, /^Page: 146\. LRU Cache — https:\/\/www\.problems\.example\.com\/p\/146\n/);
  assert.match(read, /error boom \(app\.js:1\)/);
  assert.match(read, /\nVisible text:\nDesign a data structure/);
  // Not on another thing's desk.
  assert.match(await tool("goal_web", {}, { ...here, open: { id: detail(other).pages.bench! } }), /^The user has not let you read this site on this desk/);
  // A page of the folder in use: the web page is beside it.
  write(`${folder}/Plan`, "December: hash maps.");
  assert.match(await tool("goal_desk", {}, { ...here, open: { id: `${folder}/Plan` } }), /\nOpen on the desk now: Plan \[page:[^\]]+\]\nOut in the middle beside it: a web page, /);

  // Asked from no desk, nothing is read; with the pane put away or not answering, there is no web page.
  asked.length = 0;
  assert.match(await tool("goal_web", {}), /^There is no desk here/);
  assert.deepEqual(asked, []);
  page = { open: false };
  assert.match(await tool("goal_web", {}, here), /^No web page is out in the middle of the desk/);
  assert.match(await tool("goal_desk", {}, here), /\nOpen on the desk now: the workbench itself\.\n/);
  browser.where = async () => { throw new Error("The Mac app is not running"); };
  assert.doesNotMatch(await tool("goal_desk", {}, here), /web page/);

  // Taken back: the file says nothing of it again.
  op("goal.update", { id, reads: [] });
  assert.deepEqual(detail(id).reads, []);
  assert.doesNotMatch(library.read(detail(id).pages.goal)!.text, /reads:/);
});

test("without the Mac app's pane, the desk has no web page to read", async () => {
  const { goal, detail, tool } = setup();
  const id = goal("Cover the common patterns before March", "Interviews");
  assert.equal(await tool("goal_web", {}, { view: "goal.home", things: "note", open: { id: detail(id).pages.bench! } }), "Web pages on the desk are only in the Mac app.");
});
