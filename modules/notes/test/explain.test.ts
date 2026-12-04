/** Explaining a file on a page of its own (docs/design/notes-study.md 4): a CSV is given to the model as an overview
 * worked out here and a sample, other rows by number; a web page is kept as a text file; a page that holds only a
 * file is explained, not merged, and what is written must keep the one rule (outside the explained block, every line
 * points back to the file), told to the run twice, then held for the user. What Zirma explained is not the user's.
 * The model is a stand-in; every library is a temporary folder of made-up files. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { jobProfiles } from "@zirma/module-kit";
import {
  askTidy, createNotesModule, explainedLines, findMaterial, indexLibrary, keepWebPage, missingOwn, ownLines, parseCsv, csvProfile, readMaterial, readMaterialNow, rowsText, sampleRows,
  TIDY_PROFILE, tidyStarted, tidyStates, unsourcedLines,
} from "../src/index.ts";

const CSV = ["学号,班级,数学,入学日期,备注", ...Array.from({ length: 120 }, (_, i) => `${1000 + i},${(i % 3) + 1},${40 + (i % 61)},2024-09-${String((i % 28) + 1).padStart(2, "0")},${i === 7 ? '"转学, 补考"' : ""}`)].join("\n");

test("a CSV is read here: its delimiter, header and quoted cells; each column's kind and numbers; a sample; rows by number", () => {
  const table = parseCsv(CSV);
  assert.deepEqual(table.header, ["学号", "班级", "数学", "入学日期", "备注"]);
  assert.equal(table.rows.length, 120);
  assert.equal(table.rows[7][4], "转学, 补考");
  const said = csvProfile(table, "成绩.csv");
  assert.match(said, /成绩\.csv: 120 rows, 5 columns/);
  assert.match(said, /- 数学: numbers; least 40, greatest 100/);
  assert.match(said, /- 入学日期: dates; from 2024-09-01 to 2024-09-28/);
  assert.match(said, /- 备注: text, 119 empty/);
  const sample = sampleRows(table);
  assert.ok(sample.length <= 50 && sample[0] === 1 && sample.at(-1) === 120);
  assert.equal(rowsText(table, [8]), "row 8: 学号 = 1007; 班级 = 2; 数学 = 47; 入学日期 = 2024-09-08; 备注 = 转学, 补考");
  assert.deepEqual(parseCsv("a;b\n1;2\n3;4").header, ["a", "b"], "a semicolon is found");
  assert.deepEqual(parseCsv("1,2\n3,4").header, ["1", "2"], "no header: columns by their place");
});

function setup() {
  const root = mkdtempSync(join(tmpdir(), "zirma-explain-test-"));
  const module = createNotesModule({ defaultRoot: root, readPdf: async (bytes) => { const pages = Buffer.from(bytes).toString("utf8").replace(/^%PDF\n?/, "").split("\f"); return { pages, total: pages.length }; } });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify("zh"));
  const { library, id } = module.library(world);
  mkdirSync(join(root, "读论文"), { recursive: true });
  mkdirSync(join(root, "Attachments"), { recursive: true });
  writeFileSync(join(root, "读论文.md"), "想读懂的论文。\n");
  writeFileSync(join(root, "Attachments", "成绩.csv"), CSV);
  writeFileSync(join(root, "Attachments", "attention.pdf"), "%PDF\nAttention Is All You Need 封面\f自注意力：每个词直接看到句子里所有别的词\f多头注意力：同时用几组注意力");
  indexLibrary(world, library);
  const tools = jobProfiles(world, [module])[TIDY_PROFILE].tools;
  let n = 0;
  const as = (run: string, name: string, params: Record<string, unknown>) =>
    String(withCoreContext({ actor: "alfred", run: { id: run, owner: "test" } }, () => tools.find((one) => one.name === name)!.execute(params, new AbortController().signal)));
  const newRun = () => {
    const run = submitRun(world, { requestId: `run-${++n}`, goal: "explain", profile: TIDY_PROFILE }).run.id;
    world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + 60_000).toISOString(), run);
    return run;
  };
  return { root, world, library, libraryId: id, as, newRun };
}

test("a table is read as its overview and sample; other rows by number; a model never gets the whole table", async () => {
  const { world, library, libraryId } = setup();
  const file = (await readMaterialNow(world, library, libraryId, "Attachments/成绩.csv", undefined))!;
  assert.deepEqual([file.kind, file.state, file.pages, file.cols], ["table", "read", 120, 5]);
  const read = readMaterial(world, libraryId, file, { library });
  assert.match(read, /a table of 120 rows and 5 columns/);
  assert.match(read, /- 数学: numbers/);
  assert.match(read, /a sample of its rows:\nrow 1: 学号 = 1000/);
  assert.match(read, /Cite a row as \[\[Attachments\/成绩\.csv#row=N\|row N\]\]/);
  assert.doesNotMatch(read, /row 60:/, "not every row");
  assert.match(readMaterial(world, libraryId, file, { rows: "60-61", library }), /row 60: 学号 = 1059[\s\S]*row 61:/);
  assert.equal(findMaterial(world, libraryId, "成绩.csv")?.kind, "table");
});

test("a web page is kept as a text file with its address and when it was read, then read like any file", async () => {
  const { world, library, libraryId, root } = setup();
  const kept = await keepWebPage(world, library, libraryId, { url: "https://example.com/rag", page: "读论文", locale: "zh" },
    async (url) => ({ url, title: "什么是 RAG", text: "RAG 先检索相关的几段资料，再照着它们生成回答。检索错了，回答也会错。它能回答模型训练时没见过的资料，比如公司自己的文档和昨天的新闻。" }));
  assert.ok(kept.ok);
  assert.equal(kept.path, "Attachments/什么是 RAG.txt");
  const text = readFileSync(join(root, "Attachments", "什么是 RAG.txt"), "utf8");
  assert.match(text, /^https:\/\/example\.com\/rag\n读于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}\n\n什么是 RAG\n\nRAG 先检索/);
  assert.equal(kept.file.state, "read");
  const failed = await keepWebPage(world, library, libraryId, { url: "https://example.com/x", page: null, locale: "zh" }, async () => { throw new Error("blocked"); });
  assert.deepEqual(failed, { ok: false, reason: "unreadable" });
});

const EXPLAINED = (file: string) => [
  `![[attention.pdf]]`, "", "## 一句话", "", `- Transformer 只用注意力 [[${file}#page=1|p.1]]`, "", "## 重点", "",
  `- 自注意力让每个词看到所有别的词 [[${file}#page=2|p.2]]`, "",
  "> [!explain] 讲解", "> 像一屋子人围成一圈，谁都能直接问任何人。", "> 「多头」就像同时开几个小组。", "",
].join("\n");

test("a page holding only a file is explained: told the rules and the user's words; a line without a source is sent back, fixed, written", async () => {
  const { world, library, libraryId, root, as, newRun } = setup();
  writeFileSync(join(root, "读论文", "Attention.md"), "![[attention.pdf]]\n");
  indexLibrary(world, library);
  const file = (await readMaterialNow(world, library, libraryId, "Attachments/attention.pdf", (async (bytes: Uint8Array) => { const pages = Buffer.from(bytes).toString("utf8").replace(/^%PDF\n?/, "").split("\f"); return { pages, total: pages.length }; }) as never))!;
  const asked = askTidy(world, library, { page: "读论文/Attention", fp: library.read("读论文/Attention")!.fp, material: file }, "zh");
  assert.ok(asked.ok);
  assert.match(asked.goal, /^Explain the file Attachments\/attention\.pdf \(a PDF of 3 pages\)/);
  assert.match(asked.goal, /> \[!explain\] 讲解/);
  assert.match(asked.goal, /<explain_rules>\n先一句话说这是什么/);
  const run = newRun();
  tidyStarted(world, asked.id, run);
  // A line of its own outside the block: sent back, twice at most.
  const loose = EXPLAINED(file.path).replace("## 重点", "## 重点\n\n- 这篇很重要");
  assert.match(as(run, "note_tidy", { text: loose }), /^Not written yet: 1 line outside the explained block does not end with a source[\s\S]*"- 这篇很重要"/);
  assert.match(as(run, "note_tidy", { text: EXPLAINED(file.path).replace("#page=2|p.2", "#page=999|p.999") }), /^Not written yet: 1 line/);
  assert.match(as(run, "note_tidy", { text: EXPLAINED(file.path) }), /^Written/);
  assert.equal(readFileSync(join(root, "读论文", "Attention.md"), "utf8"), EXPLAINED(file.path).replace(/\n+$/, "\n"));
  assert.equal(tidyStates(world).find((one) => one.id === asked.id)?.mode, "explain");
});

test("a page that keeps a line without a source after being told twice is held, not written", async () => {
  const { world, library, libraryId, root, as, newRun } = setup();
  writeFileSync(join(root, "读论文", "Attention.md"), "![[attention.pdf]]\n");
  indexLibrary(world, library);
  const file = findMaterial(world, libraryId, "attention.pdf") ?? (await readMaterialNow(world, library, libraryId, "Attachments/attention.pdf", (async () => ({ pages: ["一", "二", "三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三三"], total: 3 })) as never))!;
  const asked = askTidy(world, library, { page: "读论文/Attention", fp: library.read("读论文/Attention")!.fp, material: file }, "zh");
  assert.ok(asked.ok);
  const run = newRun();
  tidyStarted(world, asked.id, run);
  const loose = EXPLAINED(file.path) + "- 没有出处的一行\n";
  as(run, "note_tidy", { text: loose });
  as(run, "note_tidy", { text: loose });
  assert.match(as(run, "note_tidy", { text: loose }), /^Not written: 1 lines still have no source/);
  assert.equal(readFileSync(join(root, "读论文", "Attention.md"), "utf8"), "![[attention.pdf]]\n");
  const state = tidyStates(world).find((one) => one.id === asked.id)!;
  assert.deepEqual([state.state, state.altered, state.mode], ["held", 1, "explain"]);
});

test("what Zirma explained is not the user's: a later merge may rewrite it; lines outside it are checked", () => {
  const page = `- 我自己的一行\n\n${EXPLAINED("Attachments/attention.pdf")}`;
  assert.deepEqual(explainedLines(page).filter((one) => one.explained).length, 3);
  // Headings carry no source, so they count as the user's (a later merge keeps them); the explained block does not.
  assert.deepEqual(ownLines(page), ["我自己的一行", "一句话", "重点"]);
  assert.deepEqual(missingOwn(page, "- 我自己的一行\n## 一句话\n## 重点\n> [!explain] 讲解\n> 换了一个比方\n"), []);
  assert.deepEqual(unsourcedLines(EXPLAINED("Attachments/attention.pdf"), "Attachments/attention.pdf"), []);
  assert.deepEqual(unsourcedLines(`- 一行 [[attention.pdf#page=2|p.2]]\n- 另一个文件的 [[别的.pdf#page=1|p.1]]\n`, "Attachments/attention.pdf"), ["- 另一个文件的 [[别的.pdf#page=1|p.1]]"]);
});

test("a page Zirma explained is explained again with the rules as they are now; one with lines of the user's is not", async () => {
  const { world, library, libraryId, root } = setup();
  const file = (await readMaterialNow(world, library, libraryId, "Attachments/attention.pdf", (async (bytes: Uint8Array) => { const pages = Buffer.from(bytes).toString("utf8").replace(/^%PDF\n?/, "").split("\f"); return { pages, total: pages.length }; }) as never))!;
  writeFileSync(join(root, "读论文", "Attention.md"), EXPLAINED(file.path));
  indexLibrary(world, library);
  // Headings and the explained block are Zirma's: without `again` it would be merged; with it, explained.
  const merged = askTidy(world, library, { page: "读论文/Attention", fp: library.read("读论文/Attention")!.fp, material: file }, "zh");
  assert.ok(merged.ok);
  assert.match(merged.goal, /^Tidy the page/);
  const again = askTidy(world, library, { page: "读论文/Attention", fp: library.read("读论文/Attention")!.fp, material: file, again: true }, "zh");
  assert.ok(again.ok);
  assert.match(again.goal, /^Explain the file Attachments\/attention\.pdf/);
  assert.match(again.goal, /由浅入深/, "the sample's way: shallow to deep");
  assert.equal(tidyStates(world).find((one) => one.id === again.id)?.mode, "explain");
  // A line the user wrote on it would be lost: not explained again.
  writeFileSync(join(root, "读论文", "Attention.md"), `${EXPLAINED(file.path)}\n- 我自己的一行\n`);
  indexLibrary(world, library);
  assert.deepEqual(askTidy(world, library, { page: "读论文/Attention", fp: library.read("读论文/Attention")!.fp, material: file, again: true }, "zh"), { ok: false, reason: "own" });
});

test("a run is given the rules that apply to it, never both: explaining gets the way of explaining, tidying the way of shaping a page", async () => {
  const { world, library, libraryId, root } = setup();
  const file = (await readMaterialNow(world, library, libraryId, "Attachments/attention.pdf", (async (bytes: Uint8Array) => { const pages = Buffer.from(bytes).toString("utf8").replace(/^%PDF\n?/, "").split("\f"); return { pages, total: pages.length }; }) as never))!;
  // The job's own instructions name neither: they are the same for every run of it.
  const instructions = jobProfiles(world, [createNotesModule({ defaultRoot: root })])[TIDY_PROFILE].instructions;
  assert.doesNotMatch(instructions, /语言跟着材料|<explain_rules>/);
  writeFileSync(join(root, "读论文", "Attention.md"), "![[attention.pdf]]\n");
  writeFileSync(join(root, "读论文", "Mine.md"), "- 我上课记的一行\n\n![[attention.pdf]]\n");
  indexLibrary(world, library);
  const explain = askTidy(world, library, { page: "读论文/Attention", fp: library.read("读论文/Attention")!.fp, material: file }, "zh");
  assert.ok(explain.ok);
  assert.match(explain.goal, /<explain_rules>[\s\S]*用中文写/);
  assert.doesNotMatch(explain.goal, /语言跟着材料/, "not the tidy rules, which would say otherwise about the language");
  const merge = askTidy(world, library, { page: "读论文/Mine", fp: library.read("读论文/Mine")!.fp, material: file }, "zh");
  assert.ok(merge.ok);
  assert.match(merge.goal, /语言跟着材料/);
  assert.doesNotMatch(merge.goal, /<explain_rules>/);
});
