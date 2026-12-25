/** How a goal begins in its main thread (docs/design/desk.md §17.3): the user's own words for what it is for, kept as they
 * wrote them; one look through their notes and links, of which nothing is the goal's until they take it; the same look by
 * the letter, for when no model answers; the to-dos that came of the talk, theirs only once they say yes; and what the
 * goal's automations came back with. Everything is made up, in a temporary folder. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptProposal, CORE_MIGRATIONS, createAutomation, getProposal, listOpenProposals, listRunReceipts, openWorld, runAutomationNow, submitRun, withCoreContext, type World } from "@zirma/core";
import { applyStep, invokeOp, moduleTalkGuidance, runQuery, runTools } from "@zirma/module-kit";
import { createNotesModule } from "@zirma/module-notes";
import { addTodo, deleteTodo, listTodos, todoModule } from "@zirma/module-todo";
import { createGoalsModule, type FoundThing, type GoalDetail, type GoalResult, type LinkLike } from "../src/index.ts";
import { exactWords } from "../src/purpose.ts";

const LINKS: LinkLike[] = [
  { url: "https://course.example.edu/zero-to-hero", title: "Networks from scratch", state: "unread", note: "the one everybody starts with", topic: "Learning/Machine learning" },
  { url: "https://blog.example.org/attention", title: "Attention in pictures", state: "seen", description: "How attention works, drawn step by step" },
  { url: "https://shop.example.com/kettle", title: "A good kettle", state: "seen", note: "it certainly pours well" },
];

function setup(locale: "zh" | "en" = "en", links: LinkLike[] = LINKS) {
  const notes = createNotesModule({ defaultRoot: mkdtempSync(join(tmpdir(), "zirma-goal-start-test-")) });
  const module = createGoalsModule({
    notes, links: () => links, todos: (world) => listTodos(world, { includeDone: true }),
    todoList: { add: (world, todo) => addTodo(world, todo).todo, remove: (world, id) => { deleteTodo(world, { id }); } },
  });
  const modules = [todoModule, notes, module];
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...modules.flatMap((one) => one.migrations)]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, modules, { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const query = <T>(name: string, input: unknown) => runQuery(modules, world, name, input) as T;
  const page = (title: string, body: string, parent: string | null = null) => (op("note.create", { parent, title, body }) as { id: string }).id;
  const id = (op("goal.create", { name: locale === "zh" ? "学机器学习" : "Machine learning" }) as { id: string }).id;
  const detail = () => query<GoalDetail>("goal.detail", { id });
  const say = (words: string, conversationId?: string) => submitRun(world, {
    requestId: `ask-${++n}`, goal: words, profile: "assistant", ...(conversationId ? { conversationId } : { context: { view: "goal.home", open: { id: detail().pages.bench! }, things: "note" } }),
  }).run;
  const tool = async (run: { id: string }, name: string, params: Record<string, unknown>) => {
    const found = runTools(world, modules).find((one) => one.name === name);
    assert.ok(found, `the tool ${name}`);
    world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + 3_600_000).toISOString(), run.id);
    return withCoreContext({ actor: "alfred", run: { id: run.id, owner: "test" } }, async () => String(await found.execute(params, new AbortController().signal)));
  };
  const receipts = (run: { id: string }, kind: string) => (listRunReceipts(world, [run.id])[run.id] ?? []).filter((event) => event.kind === kind).map((event) => event.payload);
  const accept = (proposal: string, drop?: number[]) => acceptProposal(world, proposal, (step) => { const answer = applyStep(world, modules, step) as { error?: string }; if (answer?.error) throw new Error(answer.error); }, drop ? { drop } : {});
  const told = (conversationId: string) => moduleTalkGuidance(world, modules, conversationId);
  const open = () => listTodos(world).map((todo) => todo.title);
  return { world, op, query, page, id, detail, say, tool, receipts, accept, told, open };
}

test("the user's words are copied from their message, whatever the model made of the commas", () => {
  const said = { words: ["前面说过的", "想学机器学习，能自己推一遍，再从零写出来！别的不急。"] };
  assert.equal(exactWords(said, "能自己推一遍,再从零写出来"), "能自己推一遍，再从零写出来！");
  assert.equal(exactWords(said, "前面说过的"), "前面说过的");
  assert.equal(exactWords(said, "能自己推两遍"), null);
  assert.equal(exactWords(said, "，。"), null);
  assert.equal(exactWords({ words: ["I want to “Explain attention” by March."] }, "explain attention"), "Explain attention”");
  assert.equal(exactWords({ words: ["😀 ship ２ apps"] }, "ship 2 apps"), "ship ２ apps");
  assert.equal(exactWords(null, "anything"), null);
});

test("what a goal is for is kept in the user's own words, only from its main thread, and says what stood there before", async () => {
  const { id, detail, say, tool, receipts, op, told } = setup();
  const run = say("To explain attention to a friend, by March. What do I have on it?");
  assert.match(told(run.conversationId), /This is a new thing\. The page has just asked the user/);
  assert.match(await tool(run, "goal_purpose", { words: "Understanding attention deeply" }), /not the user's own words/);
  assert.equal(detail().sentence, "");
  assert.match(await tool(run, "goal_purpose", { words: "to explain attention to a friend by March" }), /^Kept/);
  assert.equal(detail().sentence, "To explain attention to a friend, by March");
  assert.deepEqual(receipts(run, "goal.worded").map((one) => [one.goal, one.sentence, one.was]), [[id, "To explain attention to a friend, by March", ""]]);
  assert.doesNotMatch(told(run.conversationId), /This is a new thing/);
  // Taken back: as it was.
  op("goal.update", { id, sentence: "" });
  assert.equal(detail().sentence, "");
  assert.match(await tool(say("hello", undefined), "goal_look", { words: ["attention"] }), /Attention in pictures/);
});

test("one look through the user's own notes and links: what fits is shown, nothing is put in, and it is not done again", async () => {
  const { id, detail, page, say, tool, receipts, op, told, query } = setup();
  const derive = page("Deriving backpropagation", "The chain rule, from the last layer back.\n"), own = page("My page", "backpropagation again\n", detail().folder);
  page("Groceries", "Eggs and flour\n");
  const run = say("To derive it by hand");
  assert.match(told(run.conversationId), /only once: goal_look/);
  const seen = await tool(run, "goal_look", { words: ["backpropagation", "machine learning", "ai", "eggs and ham"] });
  assert.match(seen, new RegExp(`- page:${derive} \\| Deriving backpropagation`));
  assert.match(seen, /- https:\/\/course\.example\.edu\/zero-to-hero \| Networks from scratch \| the one everybody starts with; in Learning\/Machine learning/);
  // "ai" is a word, not part of "certainly"; a phrase needs all of its words; the goal's own page is not news.
  assert.doesNotMatch(seen, /kettle|Groceries/);
  assert.ok(!seen.includes(own));
  assert.match(await tool(run, "goal_offer", { items: ["https://nowhere.example.com/"] }), /None of these/);
  assert.match(await tool(run, "goal_offer", { items: [`page:${derive}`, "https://course.example.edu/zero-to-hero", own, `[[${derive}]]`] }), /Shown under your reply, 2,/);
  const [offered] = receipts(run, "goal.found");
  assert.deepEqual(offered.items, [{ ref: derive, name: "Deriving backpropagation", at: "" }, { ref: "https://course.example.edu/zero-to-hero", name: "Networks from scratch", at: "course.example.edu" }] satisfies FoundThing[]);
  assert.deepEqual((query<{ kept: unknown[] }>("goal.things", { id })).kept, []);
  assert.match(told(run.conversationId), /You looked through their notes and links for it on \d{4}-\d\d-\d\d\. Do not look again/);
  // Taken by the user, it is the goal's, and is not found another time.
  op("goal.list_add", { id, list: "kept", items: [{ kind: "page", page: derive }] });
  assert.doesNotMatch(await tool(run, "goal_look", { words: ["backpropagation"] }), /Deriving/);
  assert.match(told(run.conversationId), new RegExp(`Pages it has from elsewhere in the notes:\\n  - Deriving backpropagation → \\[page:${derive}\\]`));
  // Nothing fits: that is an answer too.
  assert.match(await tool(run, "goal_offer", { items: [] }), /nothing of theirs fits/);
});

test("with no model, the goal's name and the user's words are looked for by the letter, twelve at most", () => {
  const { id, page, query, op, say, detail } = setup("zh", [
    { url: "https://course.example.edu/ml", title: "机器学习入门课", state: "unread" }, { url: "https://robots.example.com/", title: "扫地机器人怎么选", state: "seen" },
  ]);
  const derive = page("反向传播的推导", "从零写出来之前，先在纸上推一遍。\n"), about = page("机器学习笔记", "损失函数\n");
  page("买菜", "自己做饭，鸡蛋两个\n");
  for (let n = 0; n < 15; n++) page(`读书摘抄 ${n}`, "一段话\n");
  const look = (said: string) => query<FoundThing[]>("goal.look", { id, said }).map((one) => one.name);
  const found = look("能自己推一遍，再从零写出来");
  assert.deepEqual(new Set(found.slice(0, 2)), new Set(["机器学习入门课", "机器学习笔记"]));
  assert.ok(found.includes("反向传播的推导"));
  assert.ok(!found.includes("买菜") && !found.includes("扫地机器人怎么选"), found.join());
  // What was taken from the list stays in it.
  op("goal.list_add", { id, list: "kept", items: [{ kind: "page", page: about }] });
  assert.ok(look("能自己推一遍，再从零写出来").includes("机器学习笔记"));
  assert.ok(derive);
  for (let n = 0; n < 20; n++) page(`机器学习 第 ${n} 讲`, "讲义\n");
  assert.equal(look("").length, 12);
  // A goal's own pages are not found for it, nor what goals keep their own facts in.
  say("能自己推一遍");
  page("机器学习 自己的", "x\n", detail().folder);
  assert.ok(!look("").includes("机器学习 自己的") && !look("目标 工作台").some((name) => ["目标", "工作台"].includes(name)));
});

test("to-dos that came of the talk are the user's only once they say yes, less those they left out, and can be taken back", async () => {
  const { world, id, detail, say, tool, op, accept, open } = setup();
  op("goal.attach", { id, part: `todo:${(op("todo.add", { title: "Read lecture one" }) as { id: string }).id}` });
  const run = say("what should I do first?");
  assert.match(await tool(run, "goal_next", { todos: [{ title: "Read lecture one" }] }), /has all of these already/);
  assert.match(await tool(run, "goal_next", { todos: [{ title: "An older list" }] }), /Shown under your reply, 1,/);
  assert.match(await tool(run, "goal_next", { todos: [{ title: "Read lecture one." }, { title: "Pick a data set" }, { title: "Derive the gradient", due: "2027-01-04" }, { title: "Buy a book" }] }), /Shown under your reply, 3,/);
  const [list, ...others] = listOpenProposals(world);
  assert.equal(others.length, 0, "only the newest list waits");
  assert.equal(list.quiet, true);
  assert.deepEqual(list.steps.map((step) => step.preview), ["Pick a data set", "Derive the gradient", "Buy a book"]);
  assert.deepEqual(open(), ["Read lecture one"]);
  accept(list.id, [2]);
  assert.deepEqual(new Set(open()), new Set(["Read lecture one", "Pick a data set", "Derive the gradient"]));
  assert.equal(listTodos(world).find((todo) => todo.title === "Derive the gradient")!.due, "2027-01-04");
  assert.deepEqual(detail().listed.map((one) => [one.id, one.n, one.runId]), [[list.id, 2, run.id]]);
  // One was done meanwhile: that stays.
  op("todo.complete", { id: listTodos(world).find((todo) => todo.title === "Pick a data set")!.id });
  assert.deepEqual(op("goal.next_take", { mark: (list.steps[0].input as { mark: string }).mark }), { taken: 1 });
  assert.deepEqual(open(), ["Read lecture one"]);
  // Said no to, the same thing may be proposed again when it is asked for.
  await tool(run, "goal_next", { todos: [{ title: "Buy a book" }] });
  world.db.prepare("UPDATE core_proposals SET state = 'declined' WHERE state = 'open'").run();
  assert.match(await tool(run, "goal_next", { todos: [{ title: "Buy a book" }] }), /Shown under your reply/);
  assert.equal(getProposal(world, list.id).state, "executed");
});

test("what an automation of the goal came back with is a line of the main thread, and Zirma is told it there", () => {
  const { world, id, op, query, say, told } = setup();
  const rule = createAutomation(world, { name: "New explanations", goal: "Look for new explanations", schedule: { at: "09:00", days: [1] } });
  createAutomation(world, { name: "Something else", goal: "Not for this", schedule: { at: "09:00", days: [1] } });
  op("goal.attach", { id, part: `automation:${rule.id}` });
  const results = () => query<GoalResult[]>("goal.results", { id });
  assert.deepEqual(results(), []);
  const thread = say("hello").conversationId;
  assert.match(told(thread), /New explanations \(automation:[^)]+\): nothing yet/);
  const end = (request: string, state: string, outcome: unknown) => {
    const run = runAutomationNow(world, rule.id, request, { profile: "automation" });
    world.db.prepare("UPDATE core_runs SET state = ?, outcome = ? WHERE id = ?").run(state, JSON.stringify(outcome), run.id);
    return run;
  };
  const first = end("a", "completed", { reply: "## **Two** new ones\n\n- [A tour](https://a.example.com)" });
  assert.deepEqual(results().map((one) => [one.id, one.title, one.conversation, one.failed, one.line]), [[first.id, "New explanations", first.conversationId, false, "Two new ones"]]);
  assert.notEqual(first.conversationId, thread, "it runs in its own conversation");
  const second = end("b", "failed", { error: "timeout" });
  assert.deepEqual(results().map((one) => [one.id, one.failed]), [[first.id, false], [second.id, true]]);
  const words = told(thread);
  assert.match(words, /last came back \d{4}-\d\d-\d\d, with:\n<result>\n## \*\*Two\*\* new ones/);
  assert.doesNotMatch(words, /Something else/);
});
