/** 规整 (docs/design/notes-study.md 5, 6.5.2): a conversation about some pages reads only those pages and the files in
 * them unless the model says the user allowed more; saving it as a page is one permit, one run, one new page of the
 * user's, every line of it pointing back to a page, a file's page or the conversation, checked here. The model is a
 * stand-in; every library is a temporary folder of made-up pages. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conversationsAbout, CORE_MIGRATIONS, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { jobProfiles, runTools, type ModuleServices } from "@zirma/module-kit";
import { askConnect, connectFailed, connectStarted, connectStates, createNotesModule } from "../src/index.ts";
import { movePage } from "../src/domain.ts";
import { retryConnect, scopeFor } from "../src/connect.ts";

const SCOPE = { title: "规整：机器学习", pages: ["机器学习/第 1 讲", "机器学习/第 2 讲"] };

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "zirma-connect-test-"));
  const module = createNotesModule({ defaultRoot: root, readPdf: async (bytes) => { const pages = Buffer.from(bytes).toString("utf8").replace(/^%PDF\n?/, "").split("\f"); return { pages, total: pages.length }; } });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify("zh"));
  const { library, id } = module.library(world);
  const put = (path: string, text: string) => { mkdirSync(join(root, ...path.split("/").slice(0, -1)), { recursive: true }); writeFileSync(join(root, ...path.split("/")), text); };
  put("机器学习.md", "一门课。\n");
  put("机器学习/第 1 讲.md", "线性回归：最小二乘。\n\n![[L1 slides.pdf]]\n");
  put("机器学习/第 2 讲.md", "支持向量机：间隔最大。?? 为什么只看支持向量\n");
  put("第 2 讲.md", "这是另一个课程的同名笔记。\n");
  put("机器学习/第 3 讲.md", "决策树：信息增益。\n");
  put("Attachments/L1 slides.pdf", "%PDF\n线性回归的损失是平方误差：把每个点到直线的竖直距离平方以后加起来，越小越好。\f梯度下降一步一步走：每一步朝着损失下降最快的方向挪一点，步子大小由学习率决定。");
  put("Attachments/L3 slides.pdf", "%PDF\n决策树按信息增益分裂：每次挑一个让两边最纯的问题，一直问到叶子里只剩一类为止。");
  put("机器学习/第 3 讲.md", "决策树：信息增益。\n\n![[L3 slides.pdf]]\n");
  await module.sync!.run(world, {} as ModuleServices, new AbortController().signal);
  /** A run made and leased the way the home node makes one: in a conversation about the pages, or a save's. */
  const running = (requestId: string, profile: string, context?: unknown) => {
    const run = submitRun(world, { requestId, goal: "x", profile, ...(context ? { context } : {}) }).run;
    world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + 60_000).toISOString(), run.id);
    return run;
  };
  const chat = (run: string, name: string, params: Record<string, unknown>) => withCoreContext({ actor: "alfred", run: { id: run, owner: "test" } },
    async () => String(await runTools(world, [module]).find((one) => one.name === name)!.execute(params, new AbortController().signal)));
  const job = (run: string, name: string, params: Record<string, unknown>) => withCoreContext({ actor: "alfred", run: { id: run, owner: "test" } },
    async () => String(await jobProfiles(world, [module])["note-connect"].tools.find((one) => one.name === name)!.execute(params, new AbortController().signal)));
  return { root, module, world, library, libraryId: id, running, chat, job };
}

test("in a conversation about some pages, search, read and list stay within them and their files, unless the user said to look outside", async () => {
  const { world, libraryId, running, chat } = await setup();
  const run = running("talk-1", "assistant", { view: "note.list", scope: SCOPE }).id;
  const scope = scopeFor(world, libraryId, run)!;
  assert.deepEqual([...scope.pages], SCOPE.pages);
  assert.deepEqual([...scope.files], ["Attachments/L1 slides.pdf"], "the files put in those pages, not in others");

  assert.match(await chat(run, "note_search", { query: "间隔" }), /\[\[机器学习\/第 2 讲\]\]/);
  assert.match(await chat(run, "note_search", { query: "梯度下降" }), /Attachments\/L1 slides\.pdf, p\.2/);
  // The third lecture and its file are outside: not found, and said so.
  assert.match(await chat(run, "note_search", { query: "决策树" }), /^Nothing in the 2 pages this conversation is about matches that/);
  assert.match(await chat(run, "note_search", { query: "信息增益", outside: true }), /^Outside the pages[\s\S]*\[\[机器学习\/第 3 讲\]\]/);
  assert.match(await chat(run, "note_read", { page: "机器学习/第 3 讲" }), /is not among the pages this conversation is about/);
  assert.match(await chat(run, "note_read", { page: "L3 slides.pdf" }), /is not among the pages/);
  assert.match(await chat(run, "note_read", { page: "[[机器学习/第 2 讲]]" }), /支持向量机/);
  assert.match(await chat(run, "note_read", { page: "第 2 讲" }), /is not among the pages/);
  assert.match(await chat(run, "note_read", { page: "L1 slides.pdf", pages: "2" }), /梯度下降/);
  assert.match(await chat(run, "note_read", { page: "机器学习/第 3 讲", outside: true }), /决策树/);
  const listed = await chat(run, "note_list", {});
  assert.match(listed, /^The 2 pages this conversation is about:\n- \[\[机器学习\/第 1 讲\]\]/);
  assert.doesNotMatch(listed, /第 3 讲/);

  // An ordinary conversation reads all of the notes, as before.
  const plain = running("talk-2", "assistant").id;
  assert.match(await chat(plain, "note_search", { query: "决策树" }), /第 3 讲/);
});

test("saving a conversation: a line without a source is sent back, the page is written once in the user's layer with the conversation linked", async () => {
  const { world, root, running, job } = await setup();
  const talk = submitRun(world, { requestId: "talk", goal: "为什么只看支持向量？", profile: "assistant", context: { view: "note.list", scope: SCOPE } }).run;
  world.db.prepare("INSERT INTO core_run_replies (run_id, reply) VALUES (?, ?)").run(talk.id, "因为别的点的乘子是零。");

  assert.deepEqual(askConnect(world, { conversation: "nope", pages: SCOPE.pages, title: "机器学习 · 体系", parent: "机器学习" }, "zh"), { ok: false, reason: "conversation" });
  assert.deepEqual(askConnect(world, { conversation: talk.conversationId, pages: ["没有这页"], title: "x", parent: null }, "zh"), { ok: false, reason: "pages" });
  assert.deepEqual(askConnect(world, { conversation: talk.conversationId, pages: SCOPE.pages, title: "x", parent: "zirma_notes/关于你" }, "zh"), { ok: false, reason: "parent" });
  const asked = askConnect(world, { conversation: talk.conversationId, pages: SCOPE.pages, title: "机器学习 · 体系", parent: "机器学习" }, "zh");
  assert.ok(asked.ok);
  assert.match(asked.goal, /about 2 pages of their notes as one new page of theirs, named "机器学习 · 体系"/);
  assert.match(asked.goal, /## 骨架/);
  const run = running("connect-1", "note-connect").id;
  connectStarted(world, asked.id, run);

  // It reads the one conversation, and within the pages.
  assert.match(await job(run, "note_conversation_read", {}), /<conversation>\nUser: 为什么只看支持向量？\n\S+: 因为别的点的乘子是零。\n<\/conversation>/);
  assert.match(await job(run, "note_read", { page: "机器学习/第 3 讲" }), /is not among the pages/);

  const page = [
    "## 一句话", "", "- 前两讲：线性回归和支持向量机 [[机器学习/第 1 讲]]", "",
    "## 骨架", "", "- 线性回归的损失是平方误差 [[L1 slides.pdf#page=1|p.1]]", "  - 间隔最大 [[机器学习/第 2 讲]]", "",
    "## 你问过的", "", "- 为什么只看支持向量：别的点乘子是零（对话）",
  ].join("\n");
  const loose = `${page}\n- 很重要的一行\n- 决策树也要看 [[机器学习/第 3 讲]]`;
  assert.match(await job(run, "note_connect_write", { text: loose }), /^Not written yet: 2 line\(s\) end with no source[\s\S]*"- 很重要的一行"/);
  const badLinks = "- 同名页 [[第 2 讲]]\n- 不存在的页码 [[L1 slides.pdf#page=999|p.999]]";
  assert.match(await job(run, "note_connect_write", { text: badLinks }), /^Not written yet: 2 line\(s\)/);
  assert.match(await job(run, "note_connect_write", { text: page }), /^Wrote \[\[机器学习\/机器学习 · 体系\]\]\.$/);
  const written = readFileSync(join(root, "机器学习", "机器学习 · 体系.md"), "utf8");
  assert.match(written, new RegExp(`别的点乘子是零 \\[对话\\]\\(#p=core\\.chat&c=${talk.conversationId}\\)`));
  assert.match(written, /间隔最大 \[\[机器学习\/第 2 讲\]\]/);
  assert.match(await job(run, "note_connect_write", { text: page }), /^You were not asked/, "once");
  assert.deepEqual(connectStates(world).map((one) => [one.state, one.page, one.dropped]), [["done", "机器学习/机器学习 · 体系", 0]]);
  const history = world.db.prepare("SELECT actor, extra, run_id, conversation_id FROM note_history WHERE page = ?").get("机器学习/机器学习 · 体系")!;
  assert.equal(history.actor, "alfred");
  assert.match(history.extra as string, /Zirma 从《规整：机器学习》存成了这一页/);
  // The page is the conversation's (notes-agent.md 3.10 #4): its history, its marks and the conversation's refs say so.
  assert.equal(history.conversation_id, talk.conversationId);
  assert.equal(history.run_id, run);
  const marks = world.db.prepare("SELECT DISTINCT conversation_id FROM note_marks WHERE page = ?").all("机器学习/机器学习 · 体系");
  assert.deepEqual(marks.map((row) => row.conversation_id), [talk.conversationId]);
  assert.deepEqual(conversationsAbout(world, "note", "机器学习/机器学习 · 体系").map((one) => [one.id, one.how]), [[talk.conversationId, "wrote"]]);
});

test("lines that still name no source after being sent back twice are left out, and the count is told", async () => {
  const { world, running, job } = await setup();
  const talk = submitRun(world, { requestId: "talk", goal: "讲个大概", profile: "assistant", context: { view: "note.list", scope: SCOPE } }).run;
  world.db.prepare("INSERT INTO core_run_replies (run_id, reply) VALUES (?, ?)").run(talk.id, "两讲。");
  const asked = askConnect(world, { conversation: talk.conversationId, pages: SCOPE.pages, title: "体系", parent: null, ask: "只要公式" }, "zh");
  assert.ok(asked.ok);
  assert.match(asked.goal, /<wanted>\n只要公式\n<\/wanted>/);
  const run = running("connect-2", "note-connect").id;
  connectStarted(world, asked.id, run);
  const text = "- 平方误差 [[L1 slides.pdf#page=1|p.1]]\n- 没有出处";
  await job(run, "note_connect_write", { text });
  await job(run, "note_connect_write", { text });
  assert.match(await job(run, "note_connect_write", { text }), /^Wrote \[\[体系\]\]; left out 1 line\(s\) with no source\.$/);
  assert.deepEqual(connectStates(world).map((one) => [one.state, one.dropped]), [["done", 1]]);
});

test("a page renamed or moved since the conversation began is still in its scope, read by its old name or its new one", async () => {
  const { world, library, libraryId, running, chat } = await setup();
  const run = running("talk-r", "assistant", { view: "note.list", scope: SCOPE }).id;
  movePage(world, library, { id: "机器学习/第 2 讲", title: "第 2 讲 支持向量机" });
  const scope = scopeFor(world, libraryId, run)!;
  assert.ok(scope.pages.has("机器学习/第 2 讲 支持向量机"));
  assert.match(await chat(run, "note_read", { page: "机器学习/第 2 讲" }), /支持向量机：间隔最大/, "by the name the conversation knows");
  assert.match(await chat(run, "note_read", { page: "机器学习/第 2 讲 支持向量机" }), /支持向量机：间隔最大/);
  assert.match(await chat(run, "note_search", { query: "间隔" }), /\[\[机器学习\/第 2 讲 支持向量机\]\]/);
  // The course itself moved under another page: the lectures in it follow.
  movePage(world, library, { id: "机器学习", parent: null, title: "ML 2026" });
  assert.match(await chat(run, "note_read", { page: "机器学习/第 1 讲" }), /线性回归/);
});

test("a save that ended without a page is asked again as it was; the old one is put away", async () => {
  const { world } = await setup();
  const talk = submitRun(world, { requestId: "talk", goal: "讲个大概", profile: "assistant", context: { view: "note.list", scope: SCOPE } }).run;
  world.db.prepare("INSERT INTO core_run_replies (run_id, reply) VALUES (?, ?)").run(talk.id, "两讲。");
  const first = askConnect(world, { conversation: talk.conversationId, pages: SCOPE.pages, title: "体系", parent: "机器学习", ask: "只要公式" }, "zh");
  assert.ok(first.ok);
  assert.deepEqual(retryConnect(world, first.id, "zh"), { ok: false, reason: "not_failed" }, "only one that failed");
  connectFailed(world, first.id);
  const again = retryConnect(world, first.id, "zh");
  assert.ok(again.ok);
  assert.notEqual(again.id, first.id);
  assert.match(again.goal, /<wanted>\n只要公式\n<\/wanted>/, "with the same wish");
  assert.deepEqual(connectStates(world).map((one) => [one.id === again.id, one.state]), [[true, "running"]], "the failed one is put away");
});

test("整理进这一页: the conversation goes at the end of a page that exists, through the one guarded write, the page's words untouched", async () => {
  const { world, root, running, job } = await setup();
  const talk = submitRun(world, { requestId: "talk-into", goal: "为什么只看支持向量？", profile: "assistant", context: { view: "note.list", scope: SCOPE } }).run;
  world.db.prepare("INSERT INTO core_run_replies (run_id, reply) VALUES (?, ?)").run(talk.id, "因为别的点的乘子是零。");

  assert.deepEqual(askConnect(world, { conversation: talk.conversationId, pages: SCOPE.pages, title: "x", parent: null, into: "zirma_notes/关于你" }, "zh"), { ok: false, reason: "into" });
  assert.deepEqual(askConnect(world, { conversation: talk.conversationId, pages: SCOPE.pages, title: "x", parent: null, into: "没有这页" }, "zh"), { ok: false, reason: "into" });
  // Into a page that is not among the conversation's: it is read too, so what it says is not said again.
  const asked = askConnect(world, { conversation: talk.conversationId, pages: SCOPE.pages, title: "ignored", parent: null, into: "机器学习" }, "zh");
  assert.ok(asked.ok);
  assert.equal(asked.title, "机器学习", "named by the page");
  assert.match(asked.goal, /into their page \[\[机器学习\]\]/);
  const run = running("connect-into", "note-connect").id;
  connectStarted(world, asked.id, run);
  assert.match(await job(run, "note_read", { page: "机器学习" }), /一门课/);

  const twice = "## 支持向量\n\n- 别的点乘子是零（对话）\n- 别的点乘子是零（对话）";
  assert.match(await job(run, "note_connect_write", { text: twice }), /^Not written: these would stand twice in a row/);
  const added = "## 支持向量\n\n- 别的点乘子是零（对话）\n- 间隔最大 [[机器学习/第 2 讲]]";
  assert.match(await job(run, "note_connect_write", { text: added }), /^Added 3 block\(s\) to \[\[机器学习\]\]\.$/);
  const written = readFileSync(join(root, "机器学习.md"), "utf8");
  assert.match(written, /^一门课。\n\n## 支持向量\n\n- 别的点乘子是零 \[对话\]\(#p=core\.chat&c=/, "the page's own words first, as they were");
  assert.deepEqual(connectStates(world).map((one) => [one.state, one.page, one.into]), [["done", "机器学习", true]]);
  const history = world.db.prepare("SELECT actor, summary, conversation_id FROM note_history WHERE page = ? ORDER BY rowid DESC LIMIT 1").get("机器学习")!;
  assert.deepEqual([history.actor, history.summary, history.conversation_id], ["alfred", "put", talk.conversationId]);
});
