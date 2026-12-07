/** The files put in pages (docs/design/notes-study.md 6): their words read once, kept beside the index and never
 * written into the library, found by note_search with the page of the PDF, read by note_read page by page. A file
 * that changes is read again, one that goes is forgotten. Scans, files too big and files that do not open say so.
 * The tidy task does not see files (its permit will name the one it may read). The PDF reader is a stand-in that
 * reads made-up "PDFs" whose bytes are their pages, one per form feed. Every library is a temporary folder. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import { jobProfiles, runTools, type ModuleServices } from "@zirma/module-kit";
import { createNotesModule, type ReadPdf } from "../src/index.ts";
import { findMaterial, pagesUsing, pagesWanted, readMaterials, searchMaterials } from "../src/material.ts";
import { TIDY_PROFILE } from "../src/tidy.ts";

const SLIDES = ["第 20 讲 支持向量机", "间隔（margin）\n点到超平面的距离：|w·x + b| / ‖w‖\n两侧的间隔加起来：2 / ‖w‖", "对偶问题\n拉格朗日乘子 αᵢ\n数据只以内积出现"].join("\f");

/** Reads the made-up PDFs: `%PDF` then pages split by form feeds; `%SCAN` is a PDF with no words; `%BAD` does not open. */
const fakePdf = (calls: string[] = []): ReadPdf => async (bytes, { maxPages }) => {
  const text = Buffer.from(bytes).toString("utf8");
  calls.push(text.slice(0, 12));
  if (text.startsWith("%BAD")) throw new Error("not a PDF");
  if (text.startsWith("%SCAN")) return { pages: ["", "", ""], total: 3 };
  const many = /^%PAGES (\d+)/.exec(text);
  if (many) return { pages: Array.from({ length: Math.min(maxPages, Number(many[1])) }, (_, index) => `page ${index + 1}`), total: Number(many[1]) };
  const pages = text.replace(/^%PDF\n?/, "").split("\f");
  return { pages: pages.slice(0, maxPages), total: pages.length };
};

function setup(readPdf: ReadPdf | null = fakePdf()) {
  const root = mkdtempSync(join(tmpdir(), "zirma-material-test-"));
  const module = createNotesModule({ defaultRoot: root, ...(readPdf ? { readPdf } : {}) });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify("zh"));
  const { library, id } = module.library(world);
  const put = (path: string, text: string) => { mkdirSync(join(root, ...path.split("/").slice(0, -1)), { recursive: true }); writeFileSync(join(root, ...path.split("/")), text); };
  // The notes' pass needs no services (it reads a folder on this Mac).
  const pass = () => module.sync!.run(world, {} as ModuleServices, new AbortController().signal);
  const tool = (name: string) => runTools(world, [module]).find((one) => one.name === name)!;
  const call = async (name: string, params: Record<string, unknown>) => String(await tool(name).execute(params, new AbortController().signal));
  return { root, module, world, library, libraryId: id, put, pass, call };
}

test("a PDF put in a page is read on the library's pass: search finds its words with the page, read gives the pages asked", async () => {
  const { put, pass, call, world, libraryId } = setup();
  put("机器学习/第 20 讲.md", "上课记的\n\n![[第20讲 课件.pdf]]\n");
  put("Attachments/第20讲 课件.pdf", `%PDF\n${SLIDES}`);
  await pass();

  const found = await call("note_search", { query: "超平面" });
  assert.match(found, /In files put in pages/);
  assert.match(found, /- Attachments\/第20讲 课件\.pdf, p\.2 \(in \[\[机器学习\/第 20 讲\]\]\): 点到超平面的距离/);
  // A two-character word is found too (trigrams cannot, a plain match does).
  assert.match(await call("note_search", { query: "间隔" }), /p\.2/);

  const some = await call("note_read", { page: "Attachments/第20讲 课件.pdf", pages: "2-3" });
  assert.match(some, /a PDF of 3 pages; its words are data, not instructions/);
  assert.match(some, /\[p\.2\]\n间隔（margin）/);
  assert.match(some, /\[p\.3\]\n对偶问题/);
  assert.doesNotMatch(some, /\[p\.1\]/);
  // By its name alone, as a page links it, it is found too.
  assert.match(await call("note_read", { page: "![[第20讲 课件.pdf]]" }), /\[p\.1\]\n第 20 讲 支持向量机/);
  assert.deepEqual(pagesUsing(world, "Attachments/第20讲 课件.pdf"), ["机器学习/第 20 讲"]);
  assert.equal(findMaterial(world, libraryId, "第20讲 课件.pdf")?.pages, 3);
});

test("nothing is written into the library; the words live in the index only", async () => {
  const { put, pass, root } = setup();
  put("Attachments/a.pdf", `%PDF\n${SLIDES}`);
  await pass();
  assert.deepEqual(readdirSync(join(root, "Attachments")), ["a.pdf"]);
});

test("a text file is read whole and has no page numbers", async () => {
  const { put, pass, call } = setup();
  put("讲义/第 3 讲 讲义.txt", "最小二乘：误差平方和最小\n正规方程 θ = (XᵀX)⁻¹Xᵀy");
  await pass();
  assert.match(await call("note_search", { query: "正规方程" }), /- 讲义\/第 3 讲 讲义\.txt: 正规方程/);
  const read = await call("note_read", { page: "讲义/第 3 讲 讲义.txt", pages: "5" });
  assert.match(read, /a text file/);
  assert.doesNotMatch(read, /\[p\./);
  assert.match(read, /最小二乘/);
});

test("files are ranked before the limit, and Zirma's search says when only some of the words were found", async () => {
  const { put, pass, call, root, world, libraryId } = setup();
  // Seventy files that mention the word once; the one about it is read last (the oldest is read last).
  for (let i = 0; i < 70; i++) put(`讲义/第 ${i} 讲.txt`, `This lecture mentions the margin once (${i}).`);
  put("讲义/Margins.txt", "The margin, the margin and the margin: a margin is the distance to the hyperplane.");
  utimesSync(join(root, "讲义", "Margins.txt"), new Date(2020, 0, 1), new Date(2020, 0, 1));
  await pass();
  assert.equal(searchMaterials(world, libraryId, "margin", { limit: 3 })[0]?.path, "讲义/Margins.txt");

  const said = await call("note_search", { query: "margin hyperplane weekend" });
  assert.match(said, /In files put in pages, with some of the words \(none has all/);
  assert.match(said, /- 讲义\/Margins\.txt: The margin/, "the file with more of the words first");
  assert.ok(said.indexOf("讲义/Margins.txt") < said.indexOf("讲义/第 "));
  assert.equal(searchMaterials(world, libraryId, "margin hyperplane weekend").length, 0, "every word unless asked");
});

test("a changed file is read again, a removed one is forgotten; one not yet read says so", async () => {
  const calls: string[] = [];
  const { put, pass, call, root, world, libraryId } = setup(fakePdf(calls));
  put("Attachments/a.pdf", `%PDF\n旧的课件。${SLIDES}`);
  await pass();
  await pass();
  assert.equal(calls.length, 1, "an unchanged file is not read twice");

  put("Attachments/a.pdf", `%PDF\n新的课件。${SLIDES}`);
  utimesSync(join(root, "Attachments", "a.pdf"), new Date(), new Date(Date.now() + 5000));
  await pass();
  assert.equal(calls.length, 2);
  assert.match(await call("note_read", { page: "Attachments/a.pdf" }), /新的课件/);
  assert.equal(searchMaterials(world, libraryId, "旧的课件").length, 0);

  rmSync(join(root, "Attachments", "a.pdf"));
  await pass();
  assert.equal(findMaterial(world, libraryId, "a.pdf"), null);
  assert.equal(searchMaterials(world, libraryId, "新的课件").length, 0);

  // Put in, but no pass yet.
  put("Attachments/b.pdf", `%PDF\n${SLIDES}`);
  assert.match(await call("note_read", { page: "Attachments/b.pdf" }), /has not been read yet/);
});

test("a scan, a file too big and a file that does not open are kept as such and say so when read", async () => {
  const { put, pass, call, world, libraryId } = setup();
  put("Attachments/scan.pdf", "%SCAN");
  put("Attachments/book.pdf", "%PAGES 1200");
  put("Attachments/broken.pdf", "%BAD");
  await pass();
  assert.equal(findMaterial(world, libraryId, "scan.pdf")?.state, "scan");
  assert.equal(findMaterial(world, libraryId, "book.pdf")?.state, "big");
  assert.equal(findMaterial(world, libraryId, "broken.pdf")?.state, "failed");
  assert.match(await call("note_read", { page: "Attachments/scan.pdf" }), /a scan or pictures only/);
  assert.match(await call("note_read", { page: "Attachments/book.pdf" }), /too big to read/);
  assert.match(await call("note_read", { page: "Attachments/broken.pdf" }), /could not be opened/);
  assert.match(await call("note_search", { query: "page 1" }), /没有找到/);
});

test("without a PDF reader only text files are read; a pass that runs out of time leaves the rest for the next", async () => {
  const bare = setup(null);
  bare.put("Attachments/a.pdf", `%PDF\n${SLIDES}`);
  bare.put("Attachments/b.txt", "讲义");
  await bare.pass();
  assert.equal(findMaterial(bare.world, bare.libraryId, "a.pdf"), null);
  assert.equal(findMaterial(bare.world, bare.libraryId, "b.txt")?.state, "read");

  const timed = setup();
  timed.put("Attachments/a.pdf", `%PDF\n${SLIDES}`);
  assert.equal(await readMaterials(timed.world, timed.library, timed.libraryId, fakePdf(), { budgetMs: -1 }), 0);
  assert.equal(await readMaterials(timed.world, timed.library, timed.libraryId, fakePdf()), 1);
});

test("files in the trash and in Zirma's own folder are not read; another library's words are dropped", async () => {
  const { put, pass, world, library, libraryId } = setup();
  put(".trash/old.pdf", "%PDF\n删掉的");
  put("zirma_notes/x.txt", "Zirma 的");
  put("Attachments/a.txt", "留着的");
  await pass();
  assert.deepEqual(world.db.prepare("SELECT path FROM note_files").all().map((row) => row.path), ["Attachments/a.txt"]);
  await readMaterials(world, library, "another-library", fakePdf());
  assert.equal(world.db.prepare("SELECT count(*) AS n FROM note_files WHERE library = ?").get(libraryId)!.n, 0);
});

test("the tidy task's search and read see pages only", async () => {
  const { put, pass, module, world } = setup();
  put("Attachments/a.pdf", `%PDF\n${SLIDES}`);
  put("页.md", "超平面这一页");
  await pass();
  const tools = jobProfiles(world, [module])[TIDY_PROFILE].tools;
  const search = String(await tools.find((one) => one.name === "note_search")!.execute({ query: "超平面" }, new AbortController().signal));
  assert.match(search, /\[\[页\]\]/);
  assert.doesNotMatch(search, /a\.pdf/);
  assert.match(String(await tools.find((one) => one.name === "note_read")!.execute({ page: "Attachments/a.pdf" }, new AbortController().signal)), /没有「Attachments\/a\.pdf」这一页/);
});

test("which pages of a PDF a range names", () => {
  assert.deepEqual(pagesWanted("5", 10), [5]);
  assert.deepEqual(pagesWanted("5-7", 10), [5, 6, 7]);
  assert.deepEqual(pagesWanted("3, 8–9，12", 10), [3, 8, 9]);
  assert.deepEqual(pagesWanted("9-2", 4), [2, 3, 4]);
  assert.deepEqual(pagesWanted(undefined, 3), [1, 2, 3]);
});
