import assert from "node:assert/strict";
import { test } from "node:test";
import type { NotePage } from "@zirma/module-notes/types";
import { EVERY_LEVEL, keptOrders, keptRows, levelAbove, orderOf, ordersOf, pagesUnder, withOrder, ZIRMA_TOP, type PageOrders } from "../src/pages/note/order.ts";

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

test("a device reads its own rows from the notes: the order of every level, and each level's own", () => {
  const rows = [
    { device: "mac-1", level: EVERY_LEVEL, order: "name" as const },
    { device: "mac-1", level: "", order: "added" as const },
    { device: "mac-1", level: "course", order: "modified" as const },
    { device: "phone-1", level: "course", order: "place" as const },
  ];
  assert.deepEqual(ordersOf(rows, "mac-1"), { all: "name", levels: { "": "added", course: "modified" } });
  assert.deepEqual(ordersOf(rows, "phone-1"), { all: "place", levels: { course: "place" } });
  assert.deepEqual(ordersOf(undefined, "mac-1"), NONE, "no notes yet: every level in the user's own order");
  assert.equal(orderOf(withOrder(ordersOf(rows, "mac-1"), EVERY_LEVEL, "added"), "reading"), "added");
});

test("what a browser kept before goes into the notes as rows: the order of every level first", () => {
  assert.deepEqual(keptRows({ all: "modified", levels: { "": "name", course: "added" } }), [
    { level: EVERY_LEVEL, order: "modified" }, { level: "", order: "name" }, { level: "course", order: "added" },
  ]);
  assert.deepEqual(keptRows(NONE), [], "nothing chosen: nothing to keep");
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
