import { test } from "node:test";
import assert from "node:assert/strict";
import { activate, activeRow, addDesk, closeTab, copyLayout, deskScope, editDesk, emptyDesks, loadDesks, moveAcrossDesks, parseDesks, reorder, saveDesks } from "../src/pages/goal/desks.ts";
import { EMPTY, canReplace, keptAs, movedTo, replaceHalf, restored, sidesOf, stillThere, swapped, inUse, keepDesk, keepPlace, placeOn, readDesk, toMain, toBeside } from "../src/pages/goal/onDesk.ts";
import { keepShare, readShare } from "../src/pages/goal/split.ts";
import { deskItem, thingPlace } from "../src/modules.ts";
import { unsaved } from "../src/pages/goal/deskStore.ts";

test("the sidebar and tab strip have independent order and closing even the final tab preserves its desk", () => {
  let b = addDesk(addDesk(emptyDesks(), "a", "Same"), "b", "Same");
  b = reorder(b, "tabs", "b", "a");
  assert.deepEqual(b.tabs, ["b", "a"]);
  assert.deepEqual(b.rows.map(r => r.id), ["a", "b"]);
  b = reorder(b, "rows", "b", "a");
  b = closeTab(closeTab(b, "b"), "a");
  assert.deepEqual(b.tabs, []);
  assert.equal(b.last, "a");
  b = activate(activate(b, "a"), "a");
  assert.deepEqual(b.tabs, ["a"]);
  b = editDesk(b, "a", { archived: true });
  assert.equal(b.last, "b");
  assert.equal(activeRow(b, "a"), undefined);
  assert.equal(activate(b, "a"), b);
  b = editDesk(b, "b", { archived: true });
  assert.equal(b.last, null);
  b = editDesk(b, "a", { archived: false });
  assert.deepEqual(b.tabs, ["a"]);
  assert.deepEqual(parseDesks({ ...b, tabs: ["b", "x", "a", "a"], rows: [...b.rows, null] }), b);
});
test("a named desk round trips a page, anchor, URL, thread and blank without changing old addresses", () => {
  for (const p of [null, "folder/test#item", "outside/sub", "https://example.org/p/q?q=a#b", "talk:abc"]) {
    const g = { id: "g", folder: "folder" };
    const old = thingPlace(deskItem(g, p));
    assert.deepEqual(thingPlace(deskItem(g, p, "a-1")), { ...old, deskId: "a-1" });
  }
});
test("import once, copy views independently, and move originals across archived desks", (t) => {
  const map = new Map<string, string>();
  const save = (k: string, v: string) => map.set(k, v);
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: save, removeItem: (k: string) => map.delete(k) };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => Reflect.deleteProperty(globalThis, "localStorage"));
  const g = "g", a = deskScope(g, "first"), b = deskScope(g, "two");
  assert.deepEqual(loadDesks(g), emptyDesks());
  const old = toBeside(toMain(EMPTY, "a"), "https://example.org");
  const at = { top: { block: 2, print: null, dy: 42 } };
  keepDesk(g, old); keepPlace(g, "a", at); keepShare(g, 0.42);
  const book = loadDesks(g);
  assert.deepEqual(book.tabs, ["first"]);
  assert.equal(readDesk(a).beside?.page, old.beside?.page);
  assert.equal(readShare(a), 0.42);
  assert.deepEqual(placeOn(a, "a"), at);
  copyLayout(a, b);
  keepShare(a, 0.67);
  keepPlace(a, "a", { top: { ...at.top, dy: 0 } });
  assert.deepEqual(loadDesks(g), book);
  assert.equal(readShare(b), 0.42);
  moveAcrossDesks(g, editDesk(addDesk(book, "two", "Second"), "two", { archived: true }), a, "a", "renamed");
  assert.equal(inUse(readDesk(b)), "renamed");
  assert.deepEqual(placeOn(b, "renamed"), at);
  assert.equal(inUse(readDesk(g)), "a");
  saveDesks(g, emptyDesks());
  assert.deepEqual(loadDesks(g), emptyDesks());
  storage.setItem = () => { throw new Error("full"); };
  saveDesks(g, book);
  assert.equal(unsaved(), true);
  assert.deepEqual(loadDesks(g), book);
  storage.setItem = save;
  saveDesks(g, book);
  assert.equal(unsaved(), false);
});

test("a side keeps its own history after swapping, renaming, reloading and deleting", () => {
  const pair = toBeside(toMain(EMPTY, "one"), "two");
  let next = replaceHalf(pair, "beside", "three");
  next = replaceHalf(next, "main", "four");
  next = restored(keptAs(movedTo(swapped(next), "two", "second")));
  assert.deepEqual(sidesOf(next).map(sheet => sheet?.previous), [["second"], ["one"]]);
  next = replaceHalf(next, "beside", "second", true);
  assert.deepEqual(sidesOf(next).map(sheet => sheet?.page), ["second", "four"]);
  assert.deepEqual(stillThere(next, page => page !== "one").main?.previous, []);
  const web = replaceHalf(pair, "main", "https://example.org");
  assert.equal(web.main?.key, pair.beside?.key);
  assert.deepEqual(sidesOf(web).map(sheet => sheet?.page), ["https://example.org", "two"]);
  assert.equal(canReplace(web, "main", "https://example.com"), false);
});

test("a partial import remains readable without committing its directory until storage recovers", (t) => {
  const map = new Map<string, string>();
  let full = false;
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem(k: string, v: string) { if (full && k.endsWith(".places")) throw new Error("full"); map.set(k, v); },
    removeItem: (k: string) => map.delete(k),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => Reflect.deleteProperty(globalThis, "localStorage"));
  keepDesk("old", toMain(EMPTY, "a"));
  keepPlace("old", "a", { top: { block: 1, print: null, dy: 10 } });
  full = true;
  const book = loadDesks("old");
  assert.equal(unsaved(), true);
  assert.equal(map.has("zirma.desks.v1.old"), false);
  keepDesk("old/first", toMain(EMPTY, "b"));
  assert.deepEqual(loadDesks("old"), book);
  assert.equal(inUse(readDesk("old/first")), "b");
  full = false;
  saveDesks("old", book);
  assert.equal(unsaved(), false);
  assert.equal(map.has("zirma.desks.v1.old"), true);
});
