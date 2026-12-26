/** A goal as Zirma reads it when the user asks from there (docs/design/desk.md §17): its to-dos, what
 * is at hand, its links with what Links says of each (D3), its workbenches, the
 * folder's pages, and what is open there. Read only. The goals are made up, in a temporary folder. */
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
import { askedFrom, createGoalsModule, readingOf, type GoalBrowser, type GoalDetail, type GoalLinks, type WebLike } from "../src/index.ts";

function setup(locale: "zh" | "en" = "en", links?: GoalLinks, browser?: GoalBrowser) {
  const root = mkdtempSync(join(tmpdir(), "zirma-goal-reading-test-"));
  const notes = createNotesModule({ defaultRoot: root });
  const todos = (world: World) => listTodos(world, { includeDone: true });
  const module = createGoalsModule({ notes, todos, links, browser });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations, ...todoModule.migrations, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  const { library, id: libraryId } = notes.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [notes, todoModule, module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const goal = (sentence: string, name?: string) => (op("goal.create", { sentence, ...(name ? { name } : {}) }) as { id: string }).id;
  const detail = (id: string) => runQuery([module], world, "goal.detail", { id }) as GoalDetail;
  /** The user writes a page of theirs: made if it is not there, saved over what it says if it is. */
  const write = (page: string, text: string) => {
    const read = library.read(page);
    if (!read) createPage(world, library, { parent: page.slice(0, page.lastIndexOf("/")), title: page.slice(page.lastIndexOf("/") + 1), text });
    else assert.ok(savePage(world, library, libraryId, { library: libraryId, id: page, base: read.fp, text }).ok);
  };
  /** The tool, called in a turn asked from a page (`context`), or from none. */
  const tool = async (name: string, params: Record<string, unknown>, context?: { view: string; open?: { id: string }; things?: string; panes?: { asked?: string; beside?: string } }) => {
    const found = runTools(world, [module]).find((one) => one.name === name);
    assert.ok(found, `the tool ${name}`);
    const run = submitRun(world, { requestId: `ask-${++n}`, goal: "what is on my desk?", profile: "assistant", ...(context ? { context } : {}) }).run;
    return withCoreContext({ actor: "alfred", run: { id: run.id, owner: "test" } }, async () => String(await found.execute(params, new AbortController().signal)));
  };
  return { world, notes, library, todos, op, goal, detail, write, tool };
}

test("a goal is read as it stands: its to-dos, what is at hand, its links, its workbenches, and the folder's pages", async () => {
  const { world, library, todos, op, goal, detail, write, tool } = setup();
  const id = goal("Cover the common patterns before March", "Interviews");
  const folder = detail(id).folder, overview = detail(id).pages.overview!;
  createPage(world, library, { parent: null, title: "Sorting", text: "" });
  write(overview, benchText([
    newWidget("todos", { size: "main" }),
    newWidget("note", { props: { page: "Quick notes" } }),
    newWidget("doors", { rows: ["Problem bank | https://problems.example.com/all", "Plan.md", "Sorting.md"] }),
  ]));
  write(`${folder}/Plan`, "December: hash maps.");
  write(`${folder}/LRU write-up`, "The hash map finds a key.");
  write(`${folder}/Sub/Deeper`, "A page inside a page.");
  const lru = addTodo(world, { title: "Finish 146: eviction in put", due: "2026-12-20" }).todo.id;
  const wait = addTodo(world, { title: "Referral", waitingOn: "a senior" }).todo.id;
  addTodo(world, { title: "Buy milk" });
  for (const todo of [lru, wait]) op("goal.attach", { id, part: `todo:${todo}` });
  op("goal.bench_make", { id, bench: "b1", name: "Write the cache", items: [{ kind: "page", page: `${folder}/LRU write-up` }, { kind: "chat", id: "main" }] });
  op("goal.bench_make", { id, bench: "b2", name: "Done with" });
  op("goal.bench_change", { id, bench: "b2", archived: true });

  const reading = readingOf(world, { library, todos }, id);
  assert.equal(reading.overview, overview);
  assert.equal(reading.open, null, "read from nowhere in it: nothing is open");
  // A doors block of before is the goal's links: a door to a site is one kept at hand, a door to a page of the folder a page at hand.
  assert.deepEqual(reading.hand, ["Problem bank → https://problems.example.com/all", `Plan → [page:${folder}/Plan]`]);
  assert.deepEqual([reading.links, reading.borrowed], [["Problem bank → https://problems.example.com/all"], ["Sorting → [page:Sorting]"]]);
  assert.deepEqual(reading.benches, [{ name: "Write the cache", holds: [`LRU write-up → [page:${folder}/LRU write-up]`, "the main thread"] }], "one put away is not listed");
  assert.deepEqual(reading.pages, [`${folder}/LRU write-up`, `${folder}/Plan`, `${folder}/Sub/Deeper`], "the goal's own file and its overview are not pages to list");

  assert.equal(await tool("goal_read", { goal: "interv" }), [
    `Interviews (${id}): Cover the common patterns before March`,
    "Next, its open to-dos:",
    `  - todo:${lru}  Finish 146: eviction in put (due 2026-12-20)`,
    `  - todo:${wait}  Referral (waiting on a senior, 0 day(s))`,
    "Kept at hand by the user:",
    "  - Problem bank → https://problems.example.com/all",
    `  - Plan → [page:${folder}/Plan]`,
    "Its links, in the user's order:",
    "  - Problem bank → https://problems.example.com/all",
    "Pages it has from elsewhere in the notes:",
    "  - Sorting → [page:Sorting]",
    "Its workbenches, each a name the user gave two items side by side, the left one first:",
    `  - Write the cache: LRU write-up → [page:${folder}/LRU write-up]; the main thread`,
    "Pages in the folder (3): LRU write-up [page:Goals/Interviews/LRU write-up]; Plan [page:Goals/Interviews/Plan]; Deeper [page:Goals/Interviews/Sub/Deeper]",
    "Read or change a page with the notes' tools, by the path in [page:…].",
  ].join("\n"));
});

test("a goal's links are read as their rows say them, with what Links says of each", async () => {
  // What Links holds: the goals are handed only an address, a name and whether it has been looked at.
  const links: GoalLinks = () => [
    { url: "https://course.example.edu/lecture-9", title: "Lecture 9: linked lists", state: "seen" },
    { url: "https://blog.example.org/lru-ways", title: "Ways to write an LRU", state: "unread" },
    { url: "https://forum.example.net/interviews", title: "Interview notes", state: "todo" },
  ];
  const { world, library, goal, detail, write, tool } = setup("en", links);
  const id = goal("Cover the common patterns before March", "Interviews");
  write(detail(id).pages.overview!, benchText([newWidget("links", { rows: [
    "https://course.example.edu/lecture-9 | pin",
    "My name for it | https://blog.example.org/lru-ways",
    "https://forum.example.net/interviews",
    "https://not-saved.example.com/page",
    "https://found.example.com/a | found | it walks through eviction step by step",
    "mailto:someone",
  ] })]));
  const said = [
    "Lecture 9: linked lists → https://course.example.edu/lecture-9 (looked at)",
    "My name for it → https://blog.example.org/lru-ways (not looked at yet)",
    "Interview notes → https://forum.example.net/interviews (to act on)",
    "https://not-saved.example.com/page → https://not-saved.example.com/page",
    "https://found.example.com/a → https://found.example.com/a (found by you, not kept yet: it walks through eviction step by step)",
  ];
  const reading = readingOf(world, { library, links }, id);
  assert.deepEqual(reading.links, said, "a row that leads nowhere is left out; one Links does not hold says only what its row does");
  assert.deepEqual(reading.hand, said.slice(0, 1));
  // Without Links (a home node put together without it), the rows alone.
  assert.deepEqual(readingOf(world, { library }, id).links.slice(0, 2), ["https://course.example.edu/lecture-9 → https://course.example.edu/lecture-9", "My name for it → https://blog.example.org/lru-ways"]);
  assert.ok((await tool("goal_read", { goal: id })).includes(`Its links, in the user's order:\n  - ${said[0]}\n`), "the tool reads Links too");
});

test("asked from a goal, it needs no name, and the page open there is said", async () => {
  const { world, goal, detail, write, tool } = setup("zh");
  const id = goal("三月前把常见题型过一遍", "面试"), other = goal("学日语", "日语");
  const folder = detail(id).folder, overview = detail(id).pages.overview!;
  write(`${folder}/计划`, "十二月：哈希表。");

  // On one of the folder's pages: the question is from this goal, and that page is the one open.
  const onPage = await tool("goal_read", {}, { view: "goal.home", things: "note", open: { id: `${folder}/计划` } });
  assert.match(onPage, new RegExp(`^面试 \\(${id}\\): 三月前把常见题型过一遍\\nOpen now: 计划 \\[page:${folder}/计划\\]\\n`));
  // On the overview: its overview, or its main thread.
  assert.match(await tool("goal_read", {}, { view: "goal.home", things: "note", open: { id: overview } }), /\nThe user is on its overview or in its main thread\.\n/);
  // Another goal named from this one: read, with nothing said to be open on it.
  const named = await tool("goal_read", { goal: other }, { view: "goal.home", things: "note", open: { id: overview } });
  assert.match(named, /^日语 \(/);
  assert.doesNotMatch(named, /Open now|The user is/);

  // From anywhere else there is no goal to mean: the tool says so, and reads one when it is named.
  for (const context of [undefined, { view: "core.today" }, { view: "note.list", open: { id: `${folder}/计划` } }, { view: "goal.home" }]) {
    assert.equal(await tool("goal_read", {}, context), "Say which goal: the user is not asking from a goal");
  }
  assert.match(await tool("goal_read", { goal: "面试" }, { view: "core.today" }), /^面试 \(/);
  assert.equal(await tool("goal_read", { goal: "没有这件事" }), "No such goal");
  assert.equal(askedFrom(world), null, "outside a turn nobody is asking from a goal");
});

test("only what is asked on the overview or in the main thread is the main thread's: not beside a page, nor beside a web page (§17.3)", async () => {
  const { goal, detail, write, tool } = setup();
  const id = goal("Pass the exam", "Machine learning");
  const { folder, page } = detail(id), at = (open: string) => ({ view: "goal.home", things: "note", open: { id: open } });
  write(`${folder}/Lecture 4`, "Backpropagation.");
  await tool("goal_read", {}, at(`${folder}/Lecture 4`));
  // With a web page in use, or a conversation of its own, the question names the goal's own file.
  assert.match(await tool("goal_read", {}, at(page)), /\nThe user is there, with none of its pages in use\.\n/);
  assert.equal(detail(id).thread, null);
  await tool("goal_read", {}, at(detail(id).pages.overview!));
  const main = detail(id).thread;
  assert.ok(main, "one on the overview is");
  await tool("goal_read", {}, at(page));
  assert.equal(detail(id).thread, main, "and stays so after another beside a web page");
});

test("a folder with no overview, an empty overview, and many pages are each said plainly", async () => {
  const { world, notes, goal, detail, write, tool } = setup();
  const id = goal("Learn to bake bread", "Bread");
  const folder = detail(id).folder, overview = detail(id).pages.overview!;
  write(overview, "");
  assert.match(await tool("goal_read", { goal: id }), /\nNo open to-dos on it\.\nNo other pages in the folder\./);
  for (let n = 1; n <= 63; n++) write(`${folder}/Loaf ${String(n).padStart(2, "0")}`, "");
  assert.match(await tool("goal_read", { goal: id }), /Pages in the folder \(63\): Loaf 01 \[page:Goals\/Bread\/Loaf 01\]; .*Loaf 60 \[page:Goals\/Bread\/Loaf 60\]; and 3 more\n/);
  notes.trash(world, overview);
  assert.match(await tool("goal_read", { goal: id }), /\nNo open to-dos on it\.\nPages in the folder \(63\)/);
});

test("the web page asked from is said, and read only for a site the user let Zirma read for that goal; of the one beside, only where it is (§17.5)", async () => {
  const panes: Record<string, WebLike> = {
    lru: { open: true, url: "https://www.problems.example.com/p/146", title: "146. LRU Cache", loading: false },
    course: { open: true, url: "https://course.example.edu/lecture-9", title: "Lecture 9", loading: false },
  };
  const asked: string[] = [];
  const browser: GoalBrowser = {
    where: async (pane) => { asked.push(`where ${pane}`); return panes[pane] ?? { open: false }; },
    read: async (pane) => { asked.push(`read ${pane}`); return { ...panes[pane]!, text: "Design a data structure for a least recently used cache.", console: ["error boom (app.js:1)"] }; },
  };
  const { library, op, goal, detail, write, tool } = setup("en", undefined, browser);
  const id = goal("Cover the common patterns before March", "Interviews"), other = goal("Learn Japanese", "Japanese");
  const { folder, page: own } = detail(id);
  const here = { view: "goal.home", things: "note", open: { id: own }, panes: { asked: "lru" } };

  // In use (the question names the goal's own file): said, with how to let Zirma read it; not read.
  const said = await tool("goal_read", {}, here);
  assert.match(said, /\nIn use now: a web page, "146\. LRU Cache" https:\/\/www\.problems\.example\.com\/p\/146\. The user has not let you read this site for this goal/);
  assert.doesNotMatch(said, /none of its pages/);
  assert.match(await tool("goal_web", {}, here), /^The user has not let you read this site for this goal\. Nothing was read/);
  assert.deepEqual(asked, ["where lru", "where lru"]);

  // Let for this goal: kept in the goal's file by its site, once; read with what the page logged.
  op("goal.update", { id, reads: ["problems.example.com", "PROBLEMS.example.com", "not a site!"] });
  assert.deepEqual(detail(id).reads, ["problems.example.com"]);
  assert.match(library.read(detail(id).pages.goal)!.text, /\nreads: problems\.example\.com\n/);
  assert.match(await tool("goal_read", {}, here), /The user lets you read this site for this goal: goal_web reads it\./);
  const read = await tool("goal_web", {}, here);
  assert.match(read, /^Page: 146\. LRU Cache — https:\/\/www\.problems\.example\.com\/p\/146\n/);
  assert.match(read, /error boom \(app\.js:1\)/);
  assert.match(read, /\nVisible text:\nDesign a data structure/);
  // Not for another goal.
  assert.match(await tool("goal_web", {}, { ...here, open: { id: detail(other).pages.overview! } }), /^The user has not let you read this site for this goal/);

  // Two web pages side by side: the one asked from is read, whichever the user let; of the other only the title and address.
  const two = await tool("goal_read", {}, { ...here, panes: { asked: "course", beside: "lru" } });
  assert.match(two, /\nIn use now: a web page, "Lecture 9" https:\/\/course\.example\.edu\/lecture-9\. The user has not let you/);
  assert.match(two, /\nOut beside it: a web page, "146\. LRU Cache" https:\/\/www\.problems\.example\.com\/p\/146\. You know only its title and address;/);
  // A page of the folder in use, with a web page beside it whose site may be read: not from here.
  write(`${folder}/Plan`, "December: hash maps.");
  const beside = { ...here, open: { id: `${folder}/Plan` }, panes: { beside: "lru" } };
  assert.match(await tool("goal_read", {}, beside), /\nOpen now: Plan \[page:[^\]]+\]\nOut beside it: a web page, "146\. LRU Cache"/);
  asked.length = 0;
  assert.match(await tool("goal_web", {}, beside), /^The question was not asked from the web page beside\. Nothing was read/);
  assert.deepEqual(asked, ["where lru"]);
  // Gone on to another site between being found and being read: what it says there is not handed on.
  const lru = panes.lru!, where = browser.where;
  browser.where = async (pane) => { const found = await where(pane); panes.lru = { ...lru, url: "https://bank.example/" }; return found; };
  assert.match(await tool("goal_web", {}, here), /^The web page went on to a site the user has not let you read/);
  Object.assign(browser, { where });
  panes.lru = lru;

  // Asked from no goal, nothing is read; with the pane put away or not answering, there is no web page.
  asked.length = 0;
  assert.match(await tool("goal_web", {}), /^There is no goal here/);
  assert.deepEqual(asked, []);
  panes.lru = { open: false };
  assert.match(await tool("goal_web", {}, here), /^The web page the question is about is out of sight now/);
  assert.match(await tool("goal_read", {}, here), /\nThe user is there, with none of its pages in use\.\n/);
  browser.where = async () => { throw new Error("The Mac app is not running"); };
  assert.doesNotMatch(await tool("goal_read", {}, here), /web page/);

  // Taken back: the file says nothing of it again.
  op("goal.update", { id, reads: [] });
  assert.deepEqual(detail(id).reads, []);
  assert.doesNotMatch(library.read(detail(id).pages.goal)!.text, /reads:/);
});

test("without the Mac app's pane, there is no web page to read", async () => {
  const { goal, detail, tool } = setup();
  const id = goal("Cover the common patterns before March", "Interviews");
  assert.equal(await tool("goal_web", {}, { view: "goal.home", things: "note", open: { id: detail(id).pages.overview! } }), "Web pages in a goal are only in the Mac app.");
});
