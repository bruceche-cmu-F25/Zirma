/** Tidying a page of the user's own notes with a file, or with words just pasted in (docs/design/notes-study.md 3):
 * the run may read that one file, and what it writes goes in only if every line of the user's is still there word for
 * word; otherwise it waits for their look. Lines from the file end in a link to its page. All of it is code, so a
 * stand-in hands in the model's page. Every library is a temporary folder of made-up pages. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claimNextRun, CORE_MIGRATIONS, openTicket, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { jobProfiles } from "@zirma/module-kit";
import { createNotesModule, indexLibrary, missingOwn, readMaterialNow, startTidy, tidyStates, type ReadPdf } from "../src/index.ts";
import { applyHeld, askTidy, TIDY_PROFILE, tidyStarted, undoTidy } from "../src/tidy.ts";
import { NOTE_MODULE } from "../src/follow.ts";
import { lineWords, ownLines } from "../src/merge.ts";

const MINE = "- 找一条线把两类分开，要离两边最远\n- margin = 2/||w||  ??为什么是这个\n- RBF 核的 γ 越大越平滑\n- 作业 6 下周三交\n\n![[第20讲 课件.pdf]]\n";
const FILE = "Attachments/第20讲 课件.pdf";
const src = (page: number) => `[[${FILE}#page=${page}|p.${page}]]`;
/** What a good merge hands in: the user's four lines, word for word, under headings; the slides' lines with sources. */
const MERGED = [
  "![[第20讲 课件.pdf]]", "", "## 间隔", "",
  "- 找一条线把两类分开，要离两边最远",
  `- 超平面写成 w·x + b = 0 ${src(3)}`,
  "- margin = 2/||w||  ??为什么是这个",
  `  - 支持向量上 |w·x+b| = 1，两边各 1/‖w‖ ${src(2)}`,
  "", "## 核函数", "",
  "- RBF 核的 γ 越大越平滑",
  `  - 对不上：课件写 γ 越大，边界越弯 ${src(3)}`,
  "", "## 其它", "", "- 作业 6 下周三交", "",
].join("\n");

const fakePdf: ReadPdf = async (bytes) => {
  const text = Buffer.from(bytes).toString("utf8");
  if (text.startsWith("%SCAN")) return { pages: [""], total: 1 };
  const pages = text.replace(/^%PDF\n?/, "").split("\f");
  return { pages, total: pages.length };
};
const SLIDES = `%PDF\n第 20 讲 支持向量机 课程封面\f超平面 w·x + b = 0 是两类的分界\f间隔：点到超平面的距离 |w·x+b| / ‖w‖`;

function setup() {
  const root = mkdtempSync(join(tmpdir(), "zirma-merge-test-"));
  const module = createNotesModule({ defaultRoot: root, readPdf: fakePdf });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify("zh"));
  const { library, id } = module.library(world);
  mkdirSync(join(root, "机器学习"), { recursive: true });
  mkdirSync(join(root, "Attachments"), { recursive: true });
  writeFileSync(join(root, "机器学习", "第 20 讲.md"), MINE);
  writeFileSync(join(root, ...FILE.split("/")), SLIDES);
  writeFileSync(join(root, "Attachments", "scan.pdf"), "%SCAN");
  indexLibrary(world, library);
  const tools = jobProfiles(world, [module])[TIDY_PROFILE].tools;
  const tool = (name: string) => tools.find((one) => one.name === name)!;
  let n = 0;
  const newRun = (goal = "tidy") => {
    const run = submitRun(world, { requestId: `run-${++n}`, goal, profile: TIDY_PROFILE }).run.id;
    assert.equal(claimNextRun(world, "test")?.id, run, "the executor takes up this run");
    return run;
  };
  const as = (run: string, name: string, params: Record<string, unknown>) =>
    String(withCoreContext({ actor: "alfred", run: { id: run, owner: "test" } }, () => tool(name).execute(params, new AbortController().signal)));
  const page = "机器学习/第 20 讲";
  const file = () => readFileSync(join(root, "机器学习", "第 20 讲.md"), "utf8");
  return { root, world, library, libraryId: id, module, page, file, newRun, as };
}

test("the user's lines are the ones that do not come from a file; marks around them may change, words may not", () => {
  assert.deepEqual(ownLines(MINE), ["找一条线把两类分开，要离两边最远", "margin = 2/||w|| ??为什么是这个", "RBF 核的 γ 越大越平滑", "作业 6 下周三交"]);
  assert.equal(lineWords("  - [ ] ## not a heading"), "## not a heading");
  assert.equal(lineWords("### 间隔"), "间隔");
  assert.equal(lineWords("> - 引用里的一行"), "引用里的一行");
  // Moved under headings, indented, made a to-do: still theirs, word for word.
  assert.deepEqual(missingOwn(MINE, MERGED), []);
  assert.deepEqual(missingOwn(MINE, MERGED.replace("- 作业 6 下周三交", "1. 作业 6 下周三交")), []);
  // Reworded, given a source, or dropped: not theirs any more.
  assert.deepEqual(missingOwn(MINE, MERGED.replace("RBF 核的 γ 越大越平滑", "RBF 核的 γ 越大越弯")), ["RBF 核的 γ 越大越平滑"]);
  assert.deepEqual(missingOwn(MINE, MERGED.replace("- 作业 6 下周三交", `- 作业 6 下周三交 ${src(30)}`)), ["作业 6 下周三交"]);
  assert.deepEqual(missingOwn(MINE, MERGED.replace("- 找一条线把两类分开，要离两边最远\n", "")), ["找一条线把两类分开，要离两边最远"]);
  // A file pasted at the end of a line of theirs: the line is still theirs, and the file may move to the top.
  assert.deepEqual(ownLines("- 作业 6 下周三交![[第20讲 课件.pdf]]\n"), ["作业 6 下周三交"]);
  assert.deepEqual(missingOwn("- 作业 6 下周三交![[第20讲 课件.pdf]]\n", "![[第20讲 课件.pdf]]\n\n- 作业 6 下周三交\n"), []);
  // A line said twice must be there twice.
  assert.deepEqual(missingOwn("- 同一行\n- 同一行\n", "- 同一行\n"), ["同一行"]);
  // Lines from a file, and words just pasted in, may change.
  assert.deepEqual(missingOwn(`- 我的\n- 课件的旧行 ${src(2)}\n`, "- 我的\n"), []);
  assert.deepEqual(missingOwn("- 我的\n贴进来的第一行\n贴进来的第二行\n", "- 我的\n## 贴进来的\n- 第一行和第二行合在一起\n", "贴进来的第一行\n贴进来的第二行"), []);
});

test("merging with a file: the run is told the file and may read it, and only it; a page that keeps every line of the user's is written", async () => {
  const { world, library, libraryId, page, file, newRun, as } = setup();
  const material = await readMaterialNow(world, library, libraryId, FILE, fakePdf);
  assert.equal(material?.state, "read");
  const asked = askTidy(world, library, { page, fp: library.read(page)!.fp, material: material! }, "zh");
  assert.ok(asked.ok);
  assert.match(asked.goal, /with the file Attachments\/第20讲 课件\.pdf \(a PDF of 3 pages\)/);
  assert.match(asked.goal, /note_material_read/);
  assert.match(asked.goal, /\[\[path\/to\/file\.pdf#page=N\|p\.N\]\]/);
  assert.match(asked.goal, /对不上：/);
  const run = newRun();
  tidyStarted(world, asked, openTicket(world, { module: NOTE_MODULE, job: "tidy", subject: asked.permit.page, run }).id);

  const read = as(run, "note_material_read", { pages: "2-3" });
  assert.match(read, /\[p\.2\]\n超平面/);
  assert.doesNotMatch(read, /\[p\.1\]/);
  // Another run, or one without a file on its permit, reads nothing.
  assert.match(as(newRun(), "note_material_read", {}), /not asked to merge a file/);

  const badSources = MERGED.replace(src(2), src(999)).replace(src(3), "");
  assert.match(as(run, "note_tidy", { text: badSources }), /^Not written yet: 2 lines/);
  assert.equal(file(), MINE);
  assert.match(as(run, "note_tidy", { text: MERGED }), /^Written/);
  assert.equal(file(), MERGED.replace(/\n+$/, "\n"));
  const state = tidyStates(world).find((one) => one.id === asked.id)!;
  assert.deepEqual([state.state, state.material, state.own, state.changed], ["done", FILE, 4, true]);
  // And it can be taken back, to the page as it was.
  assert.ok(undoTidy(world, library, asked.id).ok);
  assert.equal(file(), MINE);
});

test("a merge that changed a line of the user's is not written: it waits, saying how many, and goes in only on their yes", async () => {
  const { world, library, libraryId, page, file, newRun, as } = setup();
  const material = (await readMaterialNow(world, library, libraryId, FILE, fakePdf))!;
  const asked = askTidy(world, library, { page, fp: library.read(page)!.fp, material }, "zh");
  assert.ok(asked.ok);
  const run = newRun();
  tidyStarted(world, asked, openTicket(world, { module: NOTE_MODULE, job: "tidy", subject: asked.permit.page, run }).id);
  const said = as(run, "note_tidy", { text: MERGED.replace("RBF 核的 γ 越大越平滑", "RBF 核的 γ 越大，边界越弯") });
  assert.match(said, /^Not written: 1 of the user's lines/);
  assert.equal(file(), MINE);
  const state = tidyStates(world).find((one) => one.id === asked.id)!;
  assert.deepEqual([state.state, state.altered], ["held", 1]);
  assert.ok(applyHeld(world, library, asked.id).ok);
  assert.match(file(), /边界越弯/);
});

test("words pasted into a page with notes are merged the same way: the pasted lines may change, the user's may not", () => {
  const { world, library, page, file, newRun, as } = setup();
  const pasted = "老师补充：软间隔\n松弛变量 ξ 允许越过间隔\n" + "一段很长的补充材料。\n".repeat(2200) + "最后一行";
  writeFileSync(join(library.root, "机器学习", "第 20 讲.md"), `${MINE}${pasted}\n`);
  indexLibrary(world, library);
  // Long words on tidying a user saved before v0.4 (writing-style.md) still go along.
  world.db.prepare("INSERT INTO note_rules (one, tidy, at) VALUES (1, ?, ?)").run("整理时保留专业术语。\n".repeat(420), "2026-01-01T00:00:00Z");
  const asked = askTidy(world, library, { page, fp: library.read(page)!.fp, pasted }, "zh");
  assert.ok(asked.ok);
  assert.doesNotMatch(asked.goal, /<pasted>/);
  assert.match(asked.goal, /note_material_read/);
  const run = newRun(asked.goal);
  tidyStarted(world, asked, openTicket(world, { module: NOTE_MODULE, job: "tidy", subject: asked.permit.page, run }).id);
  assert.match(as(run, "note_material_read", {}), /<pasted>\n老师补充：软间隔/);
  assert.match(as(run, "note_material_read", {}), /Read more with offset: 20000/);
  assert.match(as(run, "note_material_read", { offset: 20_000 }), /最后一行\n<\/pasted>$/);
  assert.match(as(newRun(), "note_material_read", {}), /not asked to merge a file/);
  assert.match(as(run, "note_tidy", { text: `${MERGED}\n## 软间隔\n\n- 松弛变量 ξ 允许越过间隔（老师补充）\n` }), /^Written/);
  assert.match(file(), /## 软间隔/);
  assert.equal(tidyStates(world).find((one) => one.id === asked.id)?.own, 4);
});

test("a scan, or a file that is not there, is not sent: the press says why", async () => {
  const { world, library, libraryId, page } = setup();
  const scan = await readMaterialNow(world, library, libraryId, "Attachments/scan.pdf", fakePdf);
  assert.equal(scan?.state, "scan");
  const host = { webOn: false, startJob: () => { throw new Error("no run should start"); } };
  const input = { library: libraryId, id: page, fp: library.read(page)!.fp };
  assert.deepEqual(startTidy(world, { library, id: libraryId }, { ...input, material: scan }, host), { ok: false, reason: "unreadable" });
  assert.deepEqual(startTidy(world, { library, id: libraryId }, { ...input, material: null }, host), { ok: false, reason: "gone" });
  assert.equal(await readMaterialNow(world, library, libraryId, "Attachments/nope.pdf", fakePdf), null);
});
