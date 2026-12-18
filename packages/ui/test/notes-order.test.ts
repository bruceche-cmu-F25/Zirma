import assert from "node:assert/strict";
import { test } from "node:test";
import type { NotePage } from "@zirma/module-notes/types";
import { keptOrders, levelAbove, movedOrders, orderOf, pagesUnder, withOrder, ZIRMA_TOP, type PageOrders } from "../src/pages/note/order.ts";

const page = (id: string, extra: Partial<NotePage> = {}): NotePage => ({
  id, title: id.split("/").pop()!, parent: id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : null, zirma: false,
  file: true, mtime: 0, created: 0, ...extra,
} as NotePage);
const titles = (pages: NotePage[]) => pages.map((one) => one.title);
const NONE: PageOrders = { all: "place", levels: {} };

test("each level keeps its own order: the top, and the pages under each page", () => {
  let orders = withOrder(NONE, null, "name");
  orders = withOrder(orders, "course", "added");
  assert.equal(orderOf(orders, null), "name");
  assert.equal(orderOf(orders, "course"), "added");
  assert.equal(orderOf(orders, "reading"), "place", "a level never given one has the order of all");
  assert.deepEqual(withOrder(orders, "course", "place").levels, { "": "name" }, "back to the order of all, nothing is kept for it");
});

test("the order chosen for one device before levels had their own becomes the order of every level", () => {
  assert.deepEqual(keptOrders(null, "modified"), { all: "modified", levels: {} });
  assert.deepEqual(keptOrders(null, null), NONE);
  assert.deepEqual(keptOrders(JSON.stringify({ all: "name", levels: { "": "added", x: "sideways" } }), "modified"), { all: "name", levels: { "": "added" } },
    "what is kept now wins, and an order not known is dropped");
  assert.deepEqual(keptOrders("{not json", "added"), { all: "added", levels: {} });
});

test("a page renamed or moved takes the orders under it along", () => {
  const orders: PageOrders = { all: "place", levels: { course: "added", "course/week 1": "name", courses: "modified" } };
  assert.deepEqual(movedOrders(orders, "course", "study/course").levels, { "study/course": "added", "study/course/week 1": "name", courses: "modified" });
  assert.equal(movedOrders(orders, "reading", "books"), orders, "nothing under it: the same orders");
});

test("Zirma's pages at the top are a level apart from the user's", () => {
  assert.equal(levelAbove(page("about you", { zirma: true })), ZIRMA_TOP);
  assert.equal(levelAbove(page("mine")), null);
  assert.equal(levelAbove(page("course/week 1")), "course");
});

test("by name, numbers as numbers and Chinese by its pinyin", () => {
  const pages = [page("上海"), page("第 15 讲"), page("北京"), page("第 8 讲"), page("Zebra"), page("apple")];
  // 北 (běi) is after 上 (shàng) by code point, before it by pinyin; 第 (dì) between them.
  assert.deepEqual(titles(pagesUnder(pages, null, "name")), ["apple", "Zebra", "北京", "第 8 讲", "第 15 讲", "上海"]);
});

test("by date added, first added first; last edited first; your order, then by name", () => {
  const pages = [page("b", { created: 2, mtime: 5 }), page("a", { created: 3, mtime: 9 }), page("c", { created: 1, mtime: 1, rank: 0 })];
  assert.deepEqual(titles(pagesUnder(pages, null, "added")), ["c", "b", "a"]);
  assert.deepEqual(titles(pagesUnder(pages, null, "modified")), ["a", "b", "c"]);
  assert.deepEqual(titles(pagesUnder(pages, null, "place")), ["c", "a", "b"]);
});
