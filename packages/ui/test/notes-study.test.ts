/** Lines that came from a file (docs/design/notes-study.md 3.2), as the editor tells them apart: a line whose last
 * link is to a page of a PDF or text file came from it; every other line is the user's. Plain rules, no editor. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readBlocks } from "@zirma/module-notes/markdown";
import { blocksToDoc } from "../src/pages/note/schema.ts";
import { byLecture, countLines, countText, disagrees, fileTarget, fromFile, guessTitle, lectureNumber, matchPage } from "../src/pages/note/study.ts";

const PAGE = [
  "![[第20讲 课件.pdf]]",
  "",
  "## 间隔",
  "",
  "- 找一条线把两类分开，要离两边最远",
  "- 超平面写成 w·x + b = 0 [[Attachments/第20讲 课件.pdf#page=3|p.3]]",
  "- margin = 2/||w||  ??为什么是这个",
  "  - 支持向量上 |w·x+b| = 1 [[Attachments/第20讲 课件.pdf#page=5|p.5]]",
  "- RBF 核的 γ 越大越平滑",
  "  - 对不上：课件写 γ 越大，边界越弯 [[Attachments/第20讲 课件.pdf#page=25|p.25]]",
  "- 讲义里的一句 [[讲义.txt]]",
  "- 见 [[第 8 讲]]",
  "",
].join("\n");

test("a link to a page of a file is read as the file and the page; a link to a page of the notes is not one", () => {
  assert.deepEqual(fileTarget("Attachments/第20讲 课件.pdf#page=12"), { name: "Attachments/第20讲 课件.pdf", page: 12 });
  assert.deepEqual(fileTarget("讲义.txt"), { name: "讲义.txt", page: null });
  assert.equal(fileTarget("第 8 讲"), null);
  assert.equal(fileTarget("图.png"), null);
});

test("which lines came from a file, which says the file disagrees, and how many are the user's", () => {
  const doc = blocksToDoc(readBlocks(PAGE));
  const lines: Array<[string, boolean, boolean]> = [];
  doc.forEach((block) => { if (block.textContent.trim()) lines.push([block.textContent.slice(0, 8), fromFile(block), disagrees(block)]); });
  assert.deepEqual(lines.map(([, from]) => from), [false, false, true, false, true, false, true, true, false]);
  assert.deepEqual(lines.filter(([, , warn]) => warn).length, 1);
  assert.deepEqual(countLines(doc), { mine: 4, from: 4 }, "the heading is neither");
  // The page's Markdown, counted before it is open (the bar over it): the same answer.
  assert.deepEqual(countText(PAGE), { mine: 4, from: 4 });
  assert.deepEqual(countText("- 只有我的一行\n"), { mine: 1, from: 0 });
});

test("a lecture's number is read from a file's name however it is written, and the page's name follows from it", () => {
  const names = ["第01讲 绪论.pdf", "L02-线代与概率回顾.pdf", "lecture04_logistic.pdf", "第5讲 过拟合.pdf", "06 决策树.pdf", "Week 7 - Neural nets.pdf", "期中复习.pptx", "Lecture12.PCA.pdf", "第 3 课 线性回归.pdf"];
  assert.deepEqual(names.map(lectureNumber), [1, 2, 4, 5, 6, 7, null, 12, 3]);
  assert.equal(guessTitle("第01讲 绪论.pdf", "zh"), "第 1 讲 绪论");
  assert.equal(guessTitle("L02-线代与概率回顾.pdf", "zh"), "第 2 讲 线代与概率回顾");
  assert.equal(guessTitle("lecture04_logistic.pdf", "en"), "Lecture 4 logistic");
  assert.equal(guessTitle("06 决策树.pdf", "zh"), "第 6 讲 决策树");
  assert.equal(guessTitle("期中复习.pptx", "zh"), "期中复习");
  assert.equal(guessTitle("Lecture12.PCA.pdf", "en"), "Lecture 12 PCA");
  // "Linear" is not lecture "inear".
  assert.equal(lectureNumber("Linear models.pdf"), null);
});

test("a file is matched to the one page with its lecture's number, and files are put in lecture order", () => {
  const pages = [{ id: "ML/第 3 讲 线性回归", title: "第 3 讲 线性回归" }, { id: "ML/第 8 讲 正则化", title: "第 8 讲 正则化" }, { id: "ML/期末", title: "期末" }];
  assert.equal(matchPage("L03-线性回归.pdf", pages), "ML/第 3 讲 线性回归");
  assert.equal(matchPage("第4讲.pdf", pages), null);
  assert.equal(matchPage("notes.pdf", pages), null);
  assert.deepEqual(byLecture([{ name: "第10讲.pdf" }, { name: "期中复习.pptx" }, { name: "L02.pdf" }, { name: "第1讲.pdf" }]).map((one) => one.name), ["第1讲.pdf", "L02.pdf", "第10讲.pdf", "期中复习.pptx"]);
});
