/** A batch of files put on a course's page, one page each (docs/design/notes-study.md 4), on a home node: the first
 * file is started at once, each next one the moment the run before it ends, never two at a time. A file matched to a
 * page the user has is merged into it; a scan gets its page and is not read. The pages come in the list's order.
 * Stop keeps what is done; go on takes up the rest; taking it back puts the made pages in the trash and takes back
 * the merge, and leaves the files. The engine is a stand-in for the model; the "PDFs" are read by a stand-in reader. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EnginePort } from "@zirma/core";
import { batchStates, createNotesModule, indexLibrary, listPages, nextBatchRun, readMaterialNow, retryItem, startBatch, stopBatch, resumeBatch, undoBatch, type ReadPdf } from "@zirma/module-notes";
import { openHome } from "../src/index.ts";
import { hostModules, startJob } from "../src/module-host.ts";

const fakePdf: ReadPdf = async (bytes) => {
  const text = Buffer.from(bytes).toString("utf8");
  if (text.startsWith("%SCAN")) return { pages: [""], total: 1 };
  const pages = text.replace(/^%PDF\n?/, "").split("\f");
  return { pages, total: pages.length };
};
const deck = (topic: string) => `%PDF\n${topic} 课程封面，机器学习，2026 秋\f${topic}：第一个要点，讲得很清楚，带一个公式和推导\f${topic}：第二个要点和一个例子，课后作业在最后一页`;

function setup(engine: EnginePort) {
  const root = mkdtempSync(join(tmpdir(), "zirma-batch-notes-"));
  const notes = createNotesModule({ defaultRoot: root, readPdf: fakePdf });
  const home = openHome({ dataDir: mkdtempSync(join(tmpdir(), "zirma-batch-")), engine, modules: [notes] });
  const stop = hostModules(home);
  const { library, id } = notes.library(home.world);
  mkdirSync(join(root, "机器学习"), { recursive: true });
  mkdirSync(join(root, "Attachments"), { recursive: true });
  writeFileSync(join(root, "机器学习.md"), "周二、周四上课。\n");
  writeFileSync(join(root, "机器学习", "第 3 讲 线性回归.md"), "- 最小二乘：误差平方和最小\n");
  for (const [name, text] of Object.entries({
    "第01讲 绪论.pdf": deck("绪论"), "L03-线性回归.pdf": deck("线性回归"), "第07讲 神经网络.pdf": "%SCAN", "lecture12_pca.pdf": deck("主成分分析"),
  })) writeFileSync(join(root, "Attachments", name), text);
  indexLibrary(home.world, library);
  const items = [
    { path: "Attachments/第01讲 绪论.pdf", title: "第 1 讲 绪论" },
    { path: "Attachments/L03-线性回归.pdf", title: "第 3 讲 线性回归", into: "机器学习/第 3 讲 线性回归" },
    { path: "Attachments/第07讲 神经网络.pdf", title: "第 7 讲 神经网络" },
    { path: "Attachments/lecture12_pca.pdf", title: "第 12 讲 主成分分析" },
  ];
  /** The press on start, as the notes' own address answers it. */
  const press = async () => {
    for (const item of items) await readMaterialNow(home.world, library, id, item.path, fakePdf);
    const started = startBatch(home.world, library, { parent: "机器学习", items });
    assert.ok(started.ok);
    const run = nextBatchRun(home.world, library, id, "zh");
    if (run) startJob(home, notes.id, "tidy", run);
    return started.id;
  };
  /** Waits until `until` holds. While a run is held on purpose the node is never idle, so `idle: false` only looks. */
  const settle = async (until: () => boolean, options: { idle?: boolean } = {}) => {
    for (let i = 0; i < 300; i++) {
      if (options.idle !== false) await home.idle();
      if (until()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`not settled: ${JSON.stringify(batchStates(home.world))}`);
  };
  return { root, home, notes, library, libraryId: id, press, settle, close: () => { stop(); home.close(); } };
}

/** The stand-in: writes the page from the file it was given (keeping the user's lines when there are some). Counts
 * runs going at once. */
function standIn(options: { hold?: () => Promise<void> } = {}) {
  let going = 0, most = 0;
  const goals: string[] = [];
  const engine: EnginePort = {
    async submit(request) {
      going++; most = Math.max(most, going);
      try {
        goals.push(request.goal);
        await options.hold?.();
        const path = /the file (.+?) \(a PDF/.exec(request.goal)![1];
        const page = /\[\[(.+?)\]\]/.exec(request.goal)![1];
        const read = request.tools.find((tool) => tool.name === "note_read")!;
        const mine = String(await read.execute({ page }, new AbortController().signal)).split("\n").filter((line) => line.startsWith("- "));
        const text = [`![[${path.split("/").pop()}]]`, "", "## 这一讲讲了什么", "", ...mine, `- 第一个要点 [[${path}#page=2|p.2]]`, ""].join("\n");
        const tidy = request.tools.find((tool) => tool.name === "note_tidy")!;
        return { reply: String(await tidy.execute({ text }, new AbortController().signal)) };
      } finally { going--; }
    },
  };
  return { engine, goals, most: () => most };
}

test("one page per file, one file at a time, in the list's order; a matched page is merged into; a scan is kept unread", async () => {
  const model = standIn();
  const { root, home, press, settle, close } = setup(model.engine);
  try {
    await press();
    await settle(() => batchStates(home.world)[0]?.state === "done");
    assert.equal(model.most(), 1, "never two files at a time");
    assert.equal(model.goals.length, 3, "three files read; the scan is not");
    assert.match(model.goals[0], /^Explain the file Attachments\/第01讲 绪论\.pdf .*on the page \[\[机器学习\/第 1 讲 绪论\]\]/, "a new page: the file explained");
    assert.match(model.goals[1], /^Tidy the page \[\[机器学习\/第 3 讲 线性回归\]\] of the user's notes with the file/, "a matched page: merged");
    const [state] = batchStates(home.world);
    assert.deepEqual({ made: state.made, tidied: state.tidied, unread: state.unread, failed: state.failed, finished: state.finished, total: state.total },
      { made: 3, tidied: 1, unread: 1, failed: 0, finished: 4, total: 4 });
    // The pages, under the course, in the list's order (the page the user had keeps its place in it).
    const under = listPages(home.world).filter((page) => page.parent === "机器学习").sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)).map((page) => page.title);
    assert.deepEqual(under, ["第 1 讲 绪论", "第 3 讲 线性回归", "第 7 讲 神经网络", "第 12 讲 主成分分析"]);
    assert.match(readFileSync(join(root, "机器学习", "第 1 讲 绪论.md"), "utf8"), /第一个要点 \[\[Attachments\/第01讲 绪论\.pdf#page=2\|p\.2\]\]/);
    assert.match(readFileSync(join(root, "机器学习", "第 3 讲 线性回归.md"), "utf8"), /- 最小二乘：误差平方和最小/);
    assert.equal(readFileSync(join(root, "机器学习", "第 7 讲 神经网络.md"), "utf8"), "![[第07讲 神经网络.pdf]]\n", "the scan's page only holds it");
  } finally { close(); }
});

test("stop keeps what is done and lets the rest wait; go on takes them up; taking it back trashes the made pages, undoes the merge, keeps the files", async () => {
  let gate: (() => void) | null = null;
  const model = standIn({ hold: () => new Promise((resolve) => { gate = resolve; }) });
  const { root, home, library, libraryId, press, settle, close } = setup(model.engine);
  try {
    const id = await press();
    await settle(() => model.goals.length === 1, { idle: false });
    gate!();
    await settle(() => model.goals.length === 2, { idle: false });
    // Stopped while the second file (the merge) is being worked on: it is let go, and waits.
    const stopped = stopBatch(home.world, id);
    assert.ok(stopped.ok);
    const held = gate!;
    gate = null;
    held();
    await settle(() => batchStates(home.world)[0]?.state === "stopped");
    assert.equal(nextBatchRun(home.world, library, libraryId, "zh"), null, "nothing starts while stopped");
    assert.equal(batchStates(home.world)[0].finished, 1);
    assert.ok(!readFileSync(join(root, "机器学习", "第 3 讲 线性回归.md"), "utf8").includes("p.2"), "the merge let go wrote nothing");

    assert.ok(resumeBatch(home.world, id).ok);
    // The merge, then the last deck (the scan has no run).
    for (let i = 0; i < 2; i++) { await settle(() => !!gate, { idle: false }); const go = gate!; gate = null; go(); }
    await settle(() => batchStates(home.world)[0]?.state === "done");
    assert.ok(readFileSync(join(root, "机器学习", "第 3 讲 线性回归.md"), "utf8").includes("p.2"));

    const undone = undoBatch(home.world, library, id);
    assert.deepEqual(undone, { ok: true, pages: 3, conflicts: [] });
    assert.deepEqual(readdirSync(join(root, "机器学习")), ["第 3 讲 线性回归.md"]);
    assert.equal(readFileSync(join(root, "机器学习", "第 3 讲 线性回归.md"), "utf8"), "- 最小二乘：误差平方和最小\n");
    assert.ok(existsSync(join(root, "Attachments", "第01讲 绪论.pdf")), "the files stay");
    assert.equal(batchStates(home.world).length, 0);
  } finally { (gate as (() => void) | null)?.(); close(); }
});

test("batch undo keeps edited and independently created pages, reports conflicts, and can retry", async () => {
  const model = standIn();
  const { root, home, library, press, settle, close } = setup(model.engine);
  try {
    const id = await press();
    await settle(() => batchStates(home.world)[0]?.state === "done");
    const full = (page: string) => join(root, "机器学习", page);
    const merge = full("第 3 讲 线性回归.md");
    const merged = readFileSync(merge, "utf8");
    writeFileSync(merge, merged.replace("第一个要点", "我补充过的要点"));
    const edited = full("第 1 讲 绪论.md");
    const original = readFileSync(edited, "utf8");
    writeFileSync(edited, original + "- 我的补充\n");
    const nested = full("第 7 讲 神经网络");
    mkdirSync(nested);
    writeFileSync(join(nested, "我的笔记.md"), "后来写的。\n");
    const partial = undoBatch(home.world, library, id);
    assert.deepEqual(partial, { ok: true, pages: 1, conflicts: ["第 1 讲 绪论", "第 3 讲 线性回归", "第 7 讲 神经网络"] });
    assert.match(readFileSync(merge, "utf8"), /我补充过的要点/);
    assert.match(readFileSync(edited, "utf8"), /我的补充/);
    assert.ok(existsSync(join(nested, "我的笔记.md")));
    assert.equal(batchStates(home.world)[0]?.state, "done", "the batch still offers undo");
    writeFileSync(merge, merged);
    writeFileSync(edited, original);
    assert.deepEqual(undoBatch(home.world, library, id), { ok: true, pages: 1, conflicts: ["第 7 讲 神经网络"] });
    assert.match(readFileSync(merge, "utf8"), /^- 最小二乘：误差平方和最小\n$/);
    assert.ok(existsSync(join(nested, "我的笔记.md")));
  } finally { close(); }
});

test("files dropped and not used go to the trash, never pages", async () => {
  const { root, notes, home, close } = setup(standIn().engine);
  try {
    const op = notes.ops.find((one) => one.name === "note.files_trash")!;
    const answer = op.run(home.world, { paths: ["Attachments/第01讲 绪论.pdf", "机器学习.md", "Attachments/nope.pdf"] }) as { trashed: number };
    assert.equal(answer.trashed, 1);
    assert.ok(!existsSync(join(root, "Attachments", "第01讲 绪论.pdf")));
    assert.ok(existsSync(join(root, "机器学习.md")));
    assert.ok(readdirSync(join(root, ".trash"), { recursive: true }).some((name) => String(name).endsWith("第01讲 绪论.pdf")));
  } finally { close(); }
});

test("the queue says how each file stands; a failed one is tried again on its own page; files put on a page whose batch is going join its queue", async () => {
  let failOnce = true;
  const model = standIn({ hold: async () => { if (failOnce) { failOnce = false; throw new Error("the model went away"); } } });
  const { root, home, library, libraryId, press, settle, close } = setup(model.engine);
  try {
    const id = await press();
    // Files put on the same page while it runs: the same batch, one more in its queue.
    writeFileSync(join(root, "Attachments", "L15-聚类.pdf"), deck("聚类"));
    await readMaterialNow(home.world, library, libraryId, "Attachments/L15-聚类.pdf", fakePdf);
    const more = startBatch(home.world, library, { parent: "机器学习", items: [{ path: "Attachments/L15-聚类.pdf", title: "第 15 讲 聚类" }] });
    assert.deepEqual(more, { ok: true, id });
    await settle(() => batchStates(home.world)[0]?.state === "done");
    const [state] = batchStates(home.world);
    assert.equal(state.total, 5);
    assert.deepEqual(state.items.map((item) => [item.title, item.status, item.why ?? null]), [
      ["第 1 讲 绪论", "failed", "run"], ["第 3 讲 线性回归", "done", null], ["第 7 讲 神经网络", "kept", null], ["第 12 讲 主成分分析", "done", null], ["第 15 讲 聚类", "done", null],
    ]);
    // Tried again: on the page made for it the first time, not a second one.
    const page = state.items[0].page!;
    assert.ok(retryItem(home.world, id, 0).ok);
    assert.throws(() => retryItem(home.world, id, 1), { name: "Refused", code: "state" }, "only a failed file");
    await settle(() => batchStates(home.world)[0]?.items[0].status === "done");
    assert.equal(batchStates(home.world)[0].items[0].page, page);
    assert.equal(listPages(home.world).filter((one) => one.title.startsWith("第 1 讲 绪论")).length, 1);
    assert.match(readFileSync(join(root, "机器学习", "第 1 讲 绪论.md"), "utf8"), /第一个要点/);
  } finally { close(); }
});

test("polling nextBatchRun while an item is still working does not rewrite note_batch.at", async () => {
  let held = true;
  let release: (() => void) | null = null;
  const model = standIn({ hold: () => held ? new Promise((resolve) => { held = false; release = resolve; }) : Promise.resolve() });
  const { home, library, libraryId, press, settle, close } = setup(model.engine);
  try {
    const id = await press();
    await settle(() => model.goals.length === 1, { idle: false });
    const before = home.world.db.prepare("SELECT at FROM note_batch WHERE id = ?").get(id)!.at;
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal(nextBatchRun(home.world, library, libraryId, "zh"), null);
    const after = home.world.db.prepare("SELECT at FROM note_batch WHERE id = ?").get(id)!.at;
    assert.equal(after, before);
    release!();
    await settle(() => batchStates(home.world)[0]?.state === "done");
  } finally { (release as (() => void) | null)?.(); close(); }
});
