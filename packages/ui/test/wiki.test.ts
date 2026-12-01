/** The notes' links in a reply (markdown/wiki.ts): a page, a page with its own name, a file's page, a table's row. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { wikiTarget } from "../src/markdown/wiki.ts";

test("a [[...]] in a reply is a page or a file's page, with the words it shows", () => {
  assert.deepEqual(wikiTarget("机器学习/第 18 讲 线性回归"), { kind: "page", name: "机器学习/第 18 讲 线性回归", label: "第 18 讲 线性回归" });
  assert.deepEqual(wikiTarget("ML/L2 SVM|the SVM lecture"), { kind: "page", name: "ML/L2 SVM", label: "the SVM lecture" });
  assert.deepEqual(wikiTarget("ML/L2 SVM#Kernels"), { kind: "page", name: "ML/L2 SVM", label: "L2 SVM" });
  assert.deepEqual(wikiTarget("Attachments/Lecture 20 slides.pdf#page=3|p.3"), { kind: "file", name: "Attachments/Lecture 20 slides.pdf", label: "p.3", page: 3 });
  assert.deepEqual(wikiTarget("期中成绩.csv#row=7|第 7 行"), { kind: "file", name: "期中成绩.csv", label: "第 7 行" });
});
