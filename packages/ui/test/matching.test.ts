/** A long list's search (shell/matching.ts): every word, in any order, any case, anywhere in the name. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { matching } from "../src/shell/matching.ts";

const pages = [{ label: "机器学习" }, { label: "机器学习 / 第 18 讲 线性回归" }, { label: "读论文 / Attention in brief" }, { label: "菜谱 / 意面" }];

test("a search finds the names that have all its words, in any order and case", () => {
  assert.deepEqual(matching(pages, "").map((page) => page.label), pages.map((page) => page.label), "no words: everything");
  assert.deepEqual(matching(pages, "机器").map((page) => page.label), ["机器学习", "机器学习 / 第 18 讲 线性回归"]);
  assert.deepEqual(matching(pages, "回归 机器").map((page) => page.label), ["机器学习 / 第 18 讲 线性回归"], "words in any order");
  assert.deepEqual(matching(pages, "ATTENTION").map((page) => page.label), ["读论文 / Attention in brief"], "any case");
  assert.deepEqual(matching(pages, "意面 机器"), [], "every word must be there");
});
