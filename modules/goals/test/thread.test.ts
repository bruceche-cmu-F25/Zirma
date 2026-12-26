/** A long-term goal's main thread (docs/design/desk.md §4, §4.1): the conversation that began on its main thread page;
 * the words Zirma is told there and nowhere else; its drafts of the two pages, which wait quietly for the user's yes
 * and are written only then, over nothing the user wrote meanwhile. The goals are made up, in a temporary folder. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptProposal, CORE_MIGRATIONS, getProposal, listOpenProposals, markRevising, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { applyStep, invokeOp, moduleTalkGuidance, runQuery, runTools } from "@zirma/module-kit";
import { createNotesModule, savePage } from "@zirma/module-notes";
import { createGoalsModule, type GoalDetail } from "../src/index.ts";

function setup(locale: "zh" | "en" = "en") {
  const root = mkdtempSync(join(tmpdir(), "zirma-goal-thread-test-"));
  const notes = createNotesModule({ defaultRoot: root });
  const module = createGoalsModule({ notes });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  const { library, id: libraryId } = notes.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [notes, module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const goal = (sentence: string, name: string) => (op("goal.create", { sentence, name }) as { id: string }).id;
  const detail = (id: string) => runQuery([module], world, "goal.detail", { id }) as GoalDetail;
  /** A question asked from a goal's overview or main thread (its context names the overview page), or elsewhere. */
  const ask = (words: string, context?: { view: string; open: { id: string }; things: string }, conversationId?: string) =>
    submitRun(world, { requestId: `ask-${++n}`, goal: words, profile: "assistant", ...(context ? { context } : {}), ...(conversationId ? { conversationId } : {}) }).run;
  const onThread = (id: string) => ({ view: "goal.home", open: { id: detail(id).pages.overview! }, things: "note" });
  /** A tool of the module, called in a turn of `run`, taken up as the executor takes one (it holds the run's lease). */
  const tool = async (run: { id: string }, name: string, params: Record<string, unknown>) => {
    const found = runTools(world, [module]).find((one) => one.name === name);
    assert.ok(found, `the tool ${name}`);
    world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + 3_600_000).toISOString(), run.id);
    return withCoreContext({ actor: "alfred", run: { id: run.id, owner: "test" } }, async () => String(await found.execute(params, new AbortController().signal)));
  };
  const accept = (id: string) => acceptProposal(world, id, (step) => { const answer = applyStep(world, [notes, module], step) as { error?: string }; if (answer?.error) throw new Error(answer.error); });
  const said = (conversationId: string) => moduleTalkGuidance(world, [notes, module], conversationId);
  return { world, module, library, libraryId, op, goal, detail, ask, onThread, tool, accept, said };
}

test("a goal's main thread is the conversation about it last going on from its overview; before the first, none", async () => {
  const { goal, detail, ask, onThread } = setup();
  const id = goal("Understand transformers well enough to explain them", "Transformers");
  const other = goal("Ship a small podcast tool", "Podcast tool");
  // A new folder: no thread yet, and neither page.
  assert.equal(detail(id).thread, null);
  assert.deepEqual([detail(id).pages.picture, detail(id).pages.route], [null, null]);
  // A question elsewhere, even on the goal's pages, starts no thread.
  ask("what is this?", { view: "goal.home", open: { id: `${detail(id).folder}/Big picture` }, things: "note" });
  assert.equal(detail(id).thread, null);
  const first = ask("I keep meeting large models at work", onThread(id));
  assert.equal(detail(id).thread, first.conversationId);
  // Going on with it keeps it; the other goal has none.
  ask("and I want to build a small one", undefined, first.conversationId);
  assert.equal(detail(id).thread, first.conversationId);
  assert.equal(detail(other).thread, null);
  // A new conversation begun on the overview (its 「对话」 +) takes the place of the old one; going on with the old one
  // brings it back.
  // (A moment apart, as two questions are: which is the newer is by when each was last going on.)
  const later = () => new Promise((resolve) => setTimeout(resolve, 5));
  await later();
  const second = ask("a new start", onThread(id));
  assert.equal(detail(id).thread, second.conversationId);
  await later();
  ask("back to this", undefined, first.conversationId);
  assert.equal(detail(id).thread, first.conversationId);
});

test("a goal's conversations are the ones begun on its overview or a page of its folder, the latest first", async () => {
  const { world, module, op, goal, ask, onThread } = setup();
  const id = goal("Understand transformers well enough to explain them", "Transformers"), other = goal("", "Podcast tool");
  const talks = () => (runQuery([module], world, "goal.chats", { id }) as { id: string }[]).map((one) => one.id);
  assert.deepEqual(talks(), []);
  const about = { view: "goal.home", things: "note" };
  const main = ask("where do I begin", onThread(id));
  await new Promise((resolve) => setTimeout(resolve, 5));
  const page = ask("what is this?", { ...about, open: { id: (op("goal.page", { id, which: "picture" }) as { page: string }).page } });
  ask("elsewhere", { ...about, open: { id: "A page of my own" } });
  ask("the other's", onThread(other));
  assert.deepEqual(talks(), [page.conversationId, main.conversationId]);
});

test("Zirma is told what the thread is for there, and only there, with the goal as its files say it now", () => {
  const { goal, detail, ask, onThread, said } = setup();
  const id = goal("Understand transformers well enough to explain them", "Transformers");
  const thread = ask("why I want it", onThread(id)).conversationId;
  const elsewhere = ask("what's on today?").conversationId;
  const words = said(thread);
  assert.match(words, /main thread of one of the user's long-term goals, “Transformers”/);
  assert.match(words, /Understand transformers well enough to explain them/);
  assert.match(words, /one question at a time/i);
  assert.match(words, /The big picture: none\. That is fine/);
  assert.match(words, /Do not interview them/);
  assert.match(words, /Write in English/);
  assert.equal(said(elsewhere), "");
  assert.equal(detail(id).thread, thread);
});

test("a draft waits quietly in the thread; only the newest of a page stands; agreed, it is written and the page counts", async () => {
  const { world, library, goal, detail, ask, onThread, tool, accept, said } = setup();
  const id = goal("Understand transformers well enough to explain them", "Transformers");
  const run = ask("that's it", onThread(id));
  const first = await tool(run, "goal_draft", { page: "picture", text: "Why large models work, not only how to use them.", why: "What and why" });
  assert.match(first, /^Drafted\./);
  const [draft] = listOpenProposals(world);
  assert.ok(draft);
  assert.equal(draft.conversationId, run.conversationId);
  assert.equal(draft.runId, run.id);
  assert.equal(draft.quiet, true);
  assert.equal(draft.steps[0]!.op, "goal.write");
  // The same words again: already waiting. New words: the older draft leaves, the newer stands alone.
  assert.match(await tool(run, "goal_draft", { page: "picture", text: "Why large models work, not only how to use them." }), /already waiting/);
  // 「改一下」: a turn in the thread is asked to write it again; the thread shows that turn as the user's own words.
  const again = ask("Change your earlier proposal …", undefined, run.conversationId);
  markRevising(world, draft.id, "add: build a small one", again.id);
  assert.deepEqual(detail(id).revised, [{ runId: again.id, request: "add: build a small one" }]);
  assert.match(await tool(again, "goal_draft", { page: "picture", text: "Why large models work.\n\nGood: explain attention, and build a small one." }), /^Drafted\./);
  const open = listOpenProposals(world);
  assert.equal(open.length, 1);
  assert.notEqual(open[0]!.id, draft.id);
  assert.equal(getProposal(world, draft.id).state, "expired");
  // Nothing is written before the user agrees.
  assert.equal(detail(id).pages.picture, null);
  accept(open[0]!.id);
  const page = detail(id).pages.picture!;
  const text = library.read(page)!.text;
  assert.match(text, /^---\n[\s\S]*?\n---\nWhy large models work\.\n\nGood: explain attention, and build a small one\.\n$/);
  assert.equal(detail(id).pages.route, null, "the other page was not asked for");
  // The yes is the user's change, kept under the draft's mark: the page offers to take it back.
  const mark = (open[0]!.steps[0]!.input as { mark: string }).mark;
  const applied = world.db.prepare("SELECT actor, summary FROM note_history WHERE json_extract(extra, '$.proposal') = ?").get(mark) as { actor: string; summary: string } | undefined;
  assert.deepEqual({ ...applied }, { actor: "user", summary: "proposal.accepted" });
  // The thread draws it under the turn that wrote it, as agreed.
  assert.deepEqual(detail(id).settled.map((one) => [one.id, one.page, one.runId]), [[open[0]!.id, "picture", again.id]]);
  // The thread's words now carry the page as it stands.
  assert.match(said(run.conversationId), /The big picture, as it stands:\nWhy large models work\./);
  // Outside a thread, a draft must name its goal.
  assert.match(await tool(ask("hm"), "goal_draft", { page: "route", text: "## One\n- a step" }), /not a goal's main thread/);
});

test("an agreed draft is not written over what the user changed in the page since it was drafted", async () => {
  const { world, library, libraryId, op, goal, ask, onThread, tool, accept } = setup("zh");
  const id = goal("三月前能把注意力讲清楚", "读懂 Transformer");
  const { page } = op("goal.page", { id, which: "route" }) as { page: string };
  const run = ask("就这样", onThread(id));
  await tool(run, "goal_draft", { page: "route", text: "## 打底\n- 线代过一遍" });
  const [draft] = listOpenProposals(world);
  assert.ok(draft);
  const read = library.read(page)!;
  assert.ok(savePage(world, library, libraryId, { library: libraryId, id: page, base: read.fp, text: `${read.text}我自己写的一句。\n` }).ok);
  // The page was the subject of the draft: the core finds it changed, and accepting runs nothing.
  assert.equal(accept(draft.id).state, "stale");
  assert.match(library.read(page)!.text, /我自己写的一句。/);
  assert.doesNotMatch(library.read(page)!.text, /线代过一遍/);
});

test("a draft made before its page was there is not written over a page the user wrote meanwhile", async () => {
  const { world, library, libraryId, goal, ask, onThread, tool, op, accept } = setup("zh");
  const id = goal("三月前能把注意力讲清楚", "读懂 Transformer");
  const run = ask("帮我写个世界观", onThread(id));
  await tool(run, "goal_draft", { page: "picture", text: "想弄明白大模型为什么能工作。" });
  const [draft] = listOpenProposals(world);
  assert.ok(draft);
  assert.equal((draft.steps[0]!.input as { base: string | null }).base, null);
  // Meanwhile the user makes the page and writes in it.
  const page = (op("goal.page", { id, which: "picture" }) as { page: string }).page;
  const read = library.read(page)!;
  assert.ok(savePage(world, library, libraryId, { library: libraryId, id: page, base: read.fp, text: `${read.text}我自己写的世界观。\n` }).ok);
  // Agreeing writes nothing over it.
  assert.equal(accept(draft.id).state, "stale");
  assert.match(library.read(page)!.text, /我自己写的世界观。/);
  assert.doesNotMatch(library.read(page)!.text, /为什么能工作/);
});

test("a goal renamed keeps its main thread: the conversation was asked on its overview, which went with the folder", () => {
  const { op, goal, detail, ask, onThread } = setup();
  const id = goal("Explain attention clearly by March", "Transformers");
  const first = ask("where does this stand?", onThread(id));
  assert.equal(detail(id).thread, first.conversationId);

  op("goal.update", { id, name: "Attention" });
  assert.equal(detail(id).folder, "Goals/Attention");
  assert.equal(detail(id).thread, first.conversationId, "no file and no table says which conversation it is: it is found by the overview, wherever that is now");
});
