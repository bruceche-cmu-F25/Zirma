/** What is in the middle of an open goal (docs/design/desk.md §17.4): pressed, an item fills it; let go at a side or put
 * beside, there are two; a question opens beside what it is about and gives the place back; ‹ ›; 「上次」; a workbench is
 * the name of what is out; and what is stored on the device. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  arrived, asked, back, benchOut, besideOf, browsed, canReplace, cleared, closed, middleScope, EMPTY, filled, forgot, forward, goesOnAt, hasRoom, inUse, isAnswer, isItem, entryOf, entriesOf, storeMiddle, storePlace, storedAs, storedBeside, storedInUse,
  storedChatAbout, BROWSED_MAX, laid, THREAD_ITEM, movedTo, pairOf, placed, placeOn, placesMoved, readMiddle, remembered, replaced, restored, setAside, stillThere, itemFrom, turned, using, usingSheet, webAt, type MiddleState,
  webItem,
} from "../src/pages/goal/middle.ts";

const WEB = "https://leetcode.cn/problems/lru-cache/";
const WEB2 = "https://leetcode.cn/problems/two-sum/";
/** What the middle shows, left then right, and which is in use. */
const shows = (middle: MiddleState) => [middle.left?.page ?? null, middle.right?.page ?? null, middle.use];
const one = (item: string) => filled(EMPTY, item);
const two = (left: string, right: string) => placed(one(left), right);
/** The one of the two that shows `item`, closed. */
const close = (middle: MiddleState, item: string) => closed(middle, [middle.left, middle.right].find((sheet) => sheet?.page === item)!.key);
const all = () => true;

function storage(t: TestContext) {
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => map.set(k, v), removeItem: (k: string) => map.delete(k) } });
  t.after(() => Reflect.deleteProperty(globalThis, "localStorage"));
  return map;
}

test("pressed, an item always fills the middle: over one, over two, and when it was one of the two", () => {
  assert.deepEqual(shows(one("计划")), ["计划", null, "left"]);
  assert.deepEqual(shows(filled(one("计划"), "题解")), ["题解", null, "left"]);
  const pair = two("计划", "题解");
  assert.deepEqual(shows(filled(pair, "面经")), ["面经", null, "left"]);
  const alone = filled(pair, "题解");
  assert.deepEqual([shows(alone), alone.left!.key], [["题解", null, "left"], pair.right!.key], "in the sheet it was in: nothing is drawn anew");
  assert.equal(filled(alone, "题解"), alone);
  assert.deepEqual(shows(filled(two("计划", WEB), WEB2)), [WEB2, null, "left"]);
  assert.deepEqual(shows(cleared(pair)), [null, null, "left"]);
  assert.equal(cleared(EMPTY), EMPTY);
});

test("let go at a side or put beside, it stands there and is in use; the one there stays in its sheet", () => {
  const plan = one("计划"), right = placed(plan, "题解"), left = placed(plan, "题解", "left");
  assert.deepEqual([shows(right), shows(left)], [["计划", "题解", "right"], ["题解", "计划", "left"]]);
  assert.deepEqual([right.left!.key, left.right!.key], [plan.left!.key, plan.left!.key]);
  assert.deepEqual([inUse(left), besideOf(left), besideOf(plan)], ["题解", "计划", null]);
  assert.deepEqual([shows(two(WEB, "talk:c1")), shows(two(WEB, WEB2))], [[WEB, "talk:c1", "right"], [WEB, WEB2, "right"]], "any two kinds, two web pages too");
  assert.deepEqual([hasRoom(one(WEB), WEB2), hasRoom(plan, "计划"), hasRoom(right, "面经"), hasRoom(EMPTY, "计划")], [true, false, false, false]);
});

test("with two out, one is let go in the place of either; never one twice", () => {
  const pair = two("计划", WEB), next = replaced(pair, "right", "题解");
  assert.deepEqual([shows(next), next.right!.key], [["计划", "题解", "right"], pair.right!.key]);
  assert.deepEqual([canReplace(pair, WEB2), canReplace(pair, WEB), canReplace(one("计划"), "题解")], [true, false, false]);
  assert.deepEqual(shows(replaced(pair, "left", WEB2)), [WEB2, WEB, "left"]);
  assert.equal(replaced(pair, "left", WEB), pair);
});

test("closed, the other has the middle; a press in one brings it into use", () => {
  const pair = two("计划", "题解");
  assert.deepEqual([shows(close(pair, "计划")), shows(close(pair, "题解"))], [["题解", null, "left"], ["计划", null, "left"]]);
  assert.equal(close(one("计划"), "计划").left!.page, "计划", "a lone one is left, not closed");
  assert.deepEqual(shows(usingSheet(pair, pair.left!.key)), ["计划", "题解", "left"]);
  assert.equal(using(pair, "right"), pair);
  assert.deepEqual(shows(setAside(pair, pair.right!.key)), ["计划", null, "left"]);
  assert.equal(shows(setAside(one("计划"), one("计划").left!.key + 99))[0], "计划");
});

test("a question opens beside what it is about, and gives back what gave way when it is closed", () => {
  const asking = asked(using(two("题解", WEB), "left"), "c1");
  assert.deepEqual(shows(asking), ["题解", "talk:c1", "right"]);
  assert.deepEqual([isAnswer(asking, "talk:c1"), pairOf(asking), goesOnAt(using(asking, "left")), goesOnAt(asking)], [true, ["题解", WEB], "c1", "c1"]);
  assert.deepEqual(shows(close(asking, "talk:c1")), ["题解", WEB, "left"]);
  // Asked at the right, it opens at the left; from one alone, nothing gave way.
  assert.deepEqual(shows(asked(two("题解", WEB), "c1")), ["talk:c1", WEB, "left"]);
  const alone = asked(one("题解"), "c1");
  assert.deepEqual([shows(alone), pairOf(alone), shows(close(alone, "talk:c1"))], [["题解", "talk:c1", "right"], null, ["题解", null, "left"]]);
  // Another question there takes the answer's place, and what gave way is still to come back.
  const again = asked(using(asking, "left"), "c2");
  assert.deepEqual([shows(again), shows(close(again, "talk:c2"))], [["题解", "talk:c2", "right"], ["题解", WEB, "left"]]);
  assert.equal(shows(asked(using(asking, "left"), "c1"))[2], "right", "the same one: only brought into use");
  // A row pressed meanwhile fills the middle, as ever.
  assert.deepEqual(shows(filled(asking, "计划")), ["计划", null, "left"]);
});

test("asked under a conversation it goes on there; under the main thread it stays the main thread; from the overview it fills", () => {
  const thread = one(THREAD_ITEM);
  assert.deepEqual([asked(thread, "c9"), goesOnAt(thread)], [thread, "main"]);
  const chat = two("题解", "talk:c1");
  assert.deepEqual(shows(asked(chat, "c2")), ["题解", "talk:c2", "right"], "a new one begun in its sheet");
  assert.equal(asked(chat, "c1"), chat);
  assert.deepEqual(shows(asked(EMPTY, "c1")), ["talk:c1", null, "left"]);
  assert.equal(goesOnAt(one("题解")), null);
});

test("another conversation chosen in a conversation's head turns that sheet, and an answer's place stays an answer's", () => {
  const asking = asked(using(two("题解", WEB), "left"), "c1"), next = turned(asking, asking.right!.key, "talk:c5");
  assert.deepEqual([shows(next), next.right!.key, isAnswer(next, "talk:c5")], [["题解", "talk:c5", "right"], asking.right!.key, true]);
  assert.deepEqual(shows(close(next, "talk:c5")), ["题解", WEB, "left"]);
  const main = turned(asking, asking.right!.key, THREAD_ITEM);
  assert.deepEqual([shows(main), isAnswer(main, THREAD_ITEM), pairOf(main)], [["题解", THREAD_ITEM, "right"], false, ["题解", THREAD_ITEM]]);
  assert.deepEqual(shows(turned(one("talk:c1"), 0, "talk:c2")), ["talk:c2", null, "left"]);
});

test("「上次」 is the last two side by side; the last one open only while there never were two", () => {
  assert.deepEqual([one("计划").last, filled(one("计划"), "题解").last, one(THREAD_ITEM).last], [["计划", null], ["题解", null], null]);
  const pair = two("计划", "题解");
  assert.deepEqual([pair.last, cleared(pair).last, filled(pair, "面经").last], [["计划", "题解"], ["计划", "题解"], ["计划", "题解"]]);
  assert.deepEqual(two("题解", THREAD_ITEM).last, ["题解", THREAD_ITEM]);
  assert.deepEqual(asked(using(pair, "left"), "c1").last, ["计划", "题解"], "a question asked there is not a pair");
  assert.deepEqual(asked(one("计划"), "c1").last, ["计划", null]);
});

test("a workbench is open whenever its two are what is out, left and right as they are; one in use before one archived", () => {
  const items = entriesOf(["计划", WEB]), rows = [{ id: "old", archived: true, items }, { id: "a", archived: false, items }, { id: "b", archived: false, items: entriesOf(["计划", "题解", WEB]) }];
  assert.equal(benchOut(two("计划", WEB), rows)?.id, "a");
  assert.equal(benchOut(two(WEB, "计划"), rows), null, "the other way round is another");
  assert.equal(benchOut(asked(using(two("计划", WEB), "left"), "c1"), rows)?.id, "a", "a question over it leaves it open");
  assert.deepEqual([benchOut(one("计划"), rows), benchOut(EMPTY, rows)], [null, null]);
  assert.equal(benchOut(two("计划", WEB), [rows[0]])?.id, "old");
});

test("two opened together stand as they were; what is not there any more is left out", () => {
  assert.deepEqual(shows(laid(one("面经"), ["计划", WEB], all)), ["计划", WEB, "left"]);
  assert.deepEqual(shows(laid(EMPTY, ["计划", "题解"], (page) => page !== "计划")), ["题解", null, "left"]);
  assert.deepEqual(shows(laid(EMPTY, [WEB, WEB2], all)), [WEB, WEB2, "left"]);
  assert.equal(laid(EMPTY, ["计划", null], () => false), EMPTY);
});

test("the address: one already out comes into use, anything else fills the middle, and none is the overview", () => {
  const pair = two("计划", "题解");
  assert.deepEqual([shows(arrived(pair, "计划")), shows(arrived(pair, "面经")), shows(arrived(pair, null))], [["计划", "题解", "left"], ["面经", null, "left"], [null, null, "left"]]);
  assert.equal(arrived(pair, "题解"), pair);
});

test("‹ goes back to the view before, two and all, and › on again; a change of which is in use is no step", () => {
  const step = (was: MiddleState, change: (middle: MiddleState) => MiddleState) => remembered(was, change(was));
  const pair = step(step(EMPTY, (d) => filled(d, "计划")), (d) => placed(d, "题解"));
  assert.equal(step(pair, (d) => using(d, "left")).past, pair.past);
  const away = step(using(pair, "left"), (d) => filled(d, "面经")), again = back(away);
  assert.deepEqual([shows(again), shows(forward(again)), shows(back(again)), shows(back(back(again)))], [["计划", "题解", "left"], ["面经", null, "left"], ["计划", null, "left"], [null, null, "left"]]);
  assert.equal(back(EMPTY), EMPTY);
  assert.equal(step(again, (d) => filled(d, "错题")).ahead.length, 0);
});

test("a page renamed or moved is followed everywhere, with the pages under it; one deleted leaves, and a view of it is none to go back to", () => {
  const was = remembered(one("甲/一"), asked(using(two("甲/一", "乙"), "left"), "c1")), now = movedTo(was, "甲", "丙");
  assert.deepEqual([shows(now), now.last, now.chat, now.past[0].left], [["丙/一", "talk:c1", "right"], ["丙/一", "乙"], { id: "c1", about: "丙/一", gave: "乙" }, "丙/一"]);
  assert.equal(movedTo(was, "丁", "戊"), was);
  const gone = stillThere(now, (page) => page !== "乙");
  assert.deepEqual([shows(gone), gone.last, gone.chat], [["丙/一", "talk:c1", "right"], ["丙/一", null], { id: "c1", about: "丙/一" }]);
  assert.deepEqual(shows(stillThere(now, () => false)), ["talk:c1", null, "left"]);
  assert.deepEqual(shows(stillThere(now, () => false, () => true)), shows(now), "one that may hold words stays, and says itself what became of its page");
  assert.equal(stillThere(now, all), now);
});

test("where a web page was browsed to is remembered, for a few, and let go when it is opened anew", () => {
  const at = browsed(one(WEB), WEB, `${WEB}solution`, "题解");
  assert.deepEqual([webAt(at, WEB), webAt(at, WEB2), webAt(forgot(at, WEB), WEB)], [`${WEB}solution`, WEB2, WEB]);
  assert.equal(browsed(at, WEB, `${WEB}solution`, "题解"), at);
  let many: MiddleState = EMPTY;
  for (let i = 0; i < BROWSED_MAX + 3; i++) many = browsed(many, `https://example.org/${i}`, "https://example.org/x", "x");
  assert.equal(Object.keys(many.web!).length, BROWSED_MAX);
});

test("an item as a list's entry, and back; an address with a blank in it is none", () => {
  for (const item of ["甲/一", WEB, "talk:c1", THREAD_ITEM]) assert.equal(itemFrom(entryOf(item)!), item);
  assert.deepEqual([entryOf(THREAD_ITEM), entryOf("https://bad address")], [{ kind: "chat", id: "main" }, null]);
});

test("a web page is one however its address was written; a page is one whatever marks are in its name", () => {
  const typed = "https://example.org/a|b", item = webItem(typed);
  assert.deepEqual([item, webItem(item)], ["https://example.org/a%7Cb", item]);
  assert.deepEqual([isItem(entryOf(item)!, typed), isItem({ kind: "web", url: "https://EXAMPLE.org" }, "https://example.org/"), isItem(entryOf("甲")!, "乙")], [true, true, false]);
  assert.deepEqual(["笔记/C# 入门", "a|b", "[草稿]"].map((page) => itemFrom(entryOf(page)!)), ["笔记/C# 入门", "a|b", "[草稿]"]);
});

test("closed and opened again, the middle is as it was, without a word of it in the notes; what was stored oddly is read with care", (t) => {
  storage(t);
  const middle = browsed(asked(using(two("计划", WEB), "left"), "c1"), WEB, `${WEB}x`, "X");
  assert.deepEqual(readMiddle("g"), EMPTY, "never open here");
  storeMiddle("g", middle);
  const stored = readMiddle("g");
  assert.deepEqual([shows(stored), stored.last, stored.chat, stored.web], [shows(middle), middle.last, middle.chat, middle.web]);
  assert.deepEqual([storedInUse("g"), storedBeside("g"), storedChatAbout("g"), storedChatAbout("none")], ["talk:c1", "计划", "计划", null]);
  assert.deepEqual(storedAs(restored(storedAs(middle))), storedAs(middle));
  // The conversation asked for is stored as `talk`, the key a device already has it under.
  assert.deepEqual([(storedAs(middle) as { talk?: unknown }).talk, "chat" in storedAs(middle)], [middle.chat, false]);
  assert.deepEqual(restored({ left: "计划", right: "talk:c1", use: "right", talk: { id: "c1", about: "计划" } }).chat, { id: "c1", about: "计划" });
  for (const odd of [null, 3, "x", { left: 4, use: "up", last: ["", 2], web: { a: 1 }, talk: "c" }]) assert.deepEqual(storedAs(restored(odd)), storedAs(EMPTY));
  assert.deepEqual(shows(restored({ left: WEB, right: WEB2, use: "right" })), [WEB, WEB2, "right"]);
});

test("each page is read where it was in this goal, and follows its page", (t) => {
  storage(t);
  const at = (dy: number) => ({ top: { block: 2, print: null, dy } });
  storePlace("g", "甲/一", at(10));
  placesMoved("g", "甲", "乙");
  assert.deepEqual([placeOn("g", "乙/一"), placeOn("g", "甲/一"), placeOn("h", "乙/一")], [at(10), null, null]);
  localStorage.setItem(`zirma.desk.${middleScope("g")}.places`, JSON.stringify([["丙", at(42)], ["丁", 7], "x"]));
  assert.deepEqual([placeOn("g", "丙"), placeOn("g", "丁")], [at(42), null], "read with care");
});
