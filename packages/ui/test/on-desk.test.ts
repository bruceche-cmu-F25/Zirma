/** What is in the middle of a thing's desk (docs/design/workbench.md §16.19, 一主一旁): the page being worked on and at
 * most one thing beside it, where each thing goes, what each page remembers, ‹ ›, and what is kept on the device. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  arrived, asked, back, besideOf, keepPlace, placeOn, placesMoved, browsed, EMPTY, forgot, focused, forward, fromHome, goesOnAt, intoUse, inUse, keepDesk, keptAs, keptBeside, keptInUse, keptTalkAbout, KEPT_MAX, movedTo, nextTo,
  putAway, readDesk, remembered, restored, setAside, stillThere, talkOn, toBeside, toMain, swapped, turnTo, using, usingSheet, webAt, type OnDesk,
} from "../src/pages/goal/onDesk.ts";

const WEB = "https://leetcode.cn/problems/lru-cache/";
const WEB2 = "https://leetcode.cn/problems/two-sum/";
const MDN = "https://developer.mozilla.org/";
/** What the middle shows: the main, the thing beside it, and which is in use. */
const shows = (desk: OnDesk) => [desk.main?.page ?? null, desk.beside?.page ?? null, desk.use];

test("a page from the side is the main and in use; another takes its place, in the same sheet, and what is beside stays", () => {
  const one = toMain(EMPTY, "计划");
  assert.deepEqual(shows(one), ["计划", null, "main"]);
  const two = toBeside(one, "题解");
  const three = toMain(two, "面经");
  assert.deepEqual(shows(three), ["面经", "题解", "main"]);
  assert.equal(three.main!.key, one.main!.key);
  // The page beside pressed in the side is the main; remembering nothing, it changes places with the main before, each
  // keeping its sheet. Pressed again, nothing changes.
  const swapped = toMain(three, "题解");
  assert.deepEqual(shows(swapped), ["题解", "面经", "main"]);
  assert.deepEqual([swapped.main!.key, swapped.beside!.key], [three.beside!.key, three.main!.key]);
  assert.equal(toMain(swapped, "题解"), swapped);
  // The address naming the page beside only brings it into use.
  const used = arrived(three, "题解");
  assert.deepEqual(shows(used), ["面经", "题解", "beside"]);
  assert.equal(arrived(used, "题解"), used);
  assert.deepEqual([inUse(used), besideOf(used)], ["题解", "面经"]);
});

test("a link pressed in a page goes beside and the page stays in use; another link takes its place in the same sheet", () => {
  const writing = toBeside(toMain(EMPTY, "LRU"), WEB);
  assert.deepEqual(shows(writing), ["LRU", WEB, "main"]);
  const next = toBeside(writing, MDN);
  assert.deepEqual(shows(next), ["LRU", MDN, "main"]);
  assert.equal(next.beside!.key, writing.beside!.key);
  // Opened to be looked at (a link in the side), it is the one in use.
  assert.deepEqual(shows(toBeside(writing, MDN, true)), ["LRU", MDN, "beside"]);
  // A link pressed in the page beside, while it is in use, replaces it there and stays in use.
  const reading = toBeside(toBeside(toMain(EMPTY, "LRU"), "题解", true), "面经");
  assert.deepEqual(shows(reading), ["LRU", "面经", "beside"]);
  // A link to the main itself only goes back to it.
  assert.deepEqual(shows(toBeside(reading, "LRU", true)), ["LRU", "面经", "main"]);
});

test("each page remembers what stood beside it, which comes back with it; with nothing remembered, what is beside stays", () => {
  // The sketch's walk: problem 146 beside its page, then on to problem 1.
  const lru = toBeside(toMain(EMPTY, "LRU"), WEB);
  const two = toMain(lru, "两数之和");
  assert.deepEqual(shows(two), ["两数之和", WEB, "main"]);
  const own = toBeside(two, WEB2);
  assert.deepEqual(shows(toMain(own, "LRU")), ["LRU", WEB, "main"]);
  assert.deepEqual(shows(toMain(toMain(own, "LRU"), "两数之和")), ["两数之和", WEB2, "main"]);
  // The page remembered beside it, still out, keeps its sheet as it moves over.
  const writeUp = toBeside(toMain(toBeside(toMain(EMPTY, "计划"), "题解"), "题解"), "资料");
  const plan = toMain(writeUp, "计划");
  assert.deepEqual([shows(plan), plan.beside!.key], [["计划", "题解", "main"], writeUp.main!.key]);
  // What it last stood beside is what it remembers: put away, it comes back alone, and what is beside stays.
  const alone = putAway(own);
  assert.equal(alone.near["两数之和"], undefined);
  assert.deepEqual(shows(toMain(toBeside(toMain(alone, "LRU"), MDN), "两数之和")), ["两数之和", MDN, "main"]);
  // Remembering a page beside it, the two change places.
  const pair = toBeside(toMain(EMPTY, "计划"), "题解");
  assert.deepEqual(shows(toMain(toMain(pair, "面经"), "计划")), ["计划", "题解", "main"]);
});

test("the main is always a page: a web page or a conversation goes beside, or alone has the middle; a page then comes in as the main", () => {
  const web = toMain(EMPTY, WEB);
  assert.deepEqual(shows(web), [null, WEB, "beside"]);
  assert.deepEqual(shows(toBeside(web, "题解")), ["题解", WEB, "main"]);
  assert.deepEqual(shows(toMain(web, "题解")), ["题解", WEB, "main"]);
  // A web page in place of the one beside: the middle never holds two.
  assert.deepEqual(shows(toBeside(toBeside(toMain(EMPTY, "题解"), WEB), WEB2)), ["题解", WEB2, "main"]);
  // From a card of the overview: a page is the main, a web page goes beside in use.
  const desk = toBeside(toMain(EMPTY, "计划"), WEB);
  assert.deepEqual(shows(fromHome(desk, "题解")), ["题解", WEB, "main"]);
  assert.deepEqual(shows(fromHome(toMain(EMPTY, "计划"), MDN)), ["计划", MDN, "beside"]);
});

test("「收起」 puts away what is beside, and the main has the middle; a web page alone leaves it empty", () => {
  const desk = toBeside(toMain(EMPTY, "计划"), WEB, true);
  assert.deepEqual(shows(putAway(desk)), ["计划", null, "main"]);
  assert.equal(putAway(toMain(EMPTY, "计划")).beside, null);
  assert.deepEqual(shows(putAway(toMain(EMPTY, WEB))), [null, null, "main"]);
});

test("a question under a page comes beside, in use; another under it goes on with it; put away, what was beside comes back", () => {
  const desk = toBeside(toMain(EMPTY, "LRU"), WEB);
  assert.equal(goesOnAt(desk), null);
  const talk = asked(desk, "c1");
  assert.deepEqual(shows(talk), ["LRU", "talk:c1", "beside"]);
  assert.deepEqual(talkOn(talk), { id: "c1", about: "LRU" });
  // Asked under the conversation itself, nothing moves; it goes on with it.
  assert.equal(goesOnAt(talk), "c1");
  assert.equal(asked(talk, "c1"), talk);
  const folded = putAway(talk);
  assert.deepEqual(shows(folded), ["LRU", WEB, "main"]);
  // Back under the same page, a question goes on with the same conversation; under another page, a new one.
  assert.equal(goesOnAt(folded), "c1");
  assert.deepEqual(shows(asked(folded, "c1")), ["LRU", "talk:c1", "beside"]);
  assert.equal(goesOnAt(toMain(folded, "面经")), null);
  // Under the web page beside: the conversation takes its place, about it; put away, the web page comes back.
  const onWeb = asked(using(desk, "beside"), "c2");
  assert.deepEqual([shows(onWeb), onWeb.talk?.about], [["LRU", "talk:c2", "beside"], WEB]);
  assert.deepEqual(shows(putAway(onWeb)), ["LRU", WEB, "main"]);
  // Under the page beside the main: that page is the main now and the sides change, so it stays where it stood (right)
  // and the main before gives way to the answer; put away, the main before is back, at the left again.
  const pair = toBeside(toMain(EMPTY, "计划"), "题解", true);
  const onPage = asked(pair, "c4");
  assert.deepEqual([shows(onPage), onPage.talk?.about, onPage.main!.key, onPage.flip], [["题解", "talk:c4", "beside"], "题解", pair.beside!.key, true]);
  assert.deepEqual([shows(putAway(onPage)), putAway(onPage).flip], [["题解", "计划", "main"], true]);
  // With nothing beside before, putting the conversation away leaves the main alone.
  assert.deepEqual(shows(putAway(asked(toMain(EMPTY, "计划"), "c3"))), ["计划", null, "main"]);
  // Changed to another conversation from the talk's head, 「收起」 still gives back what the first one borrowed.
  const changed = toBeside(asked(toBeside(toMain(EMPTY, "计划"), "题解"), "c5"), "talk:c6", true);
  assert.deepEqual([shows(changed), changed.talk?.back], [["计划", "talk:c6", "beside"], "题解"]);
  assert.deepEqual(shows(putAway(changed)), ["计划", "题解", "main"]);
});

test("a conversation from the side comes beside, in use; the desk's own keeps what it was asked about, of another nothing is said", () => {
  const desk = putAway(asked(toBeside(toMain(EMPTY, "LRU"), WEB), "c1"));
  const again = toMain(toMain(desk, "面经"), "talk:c1");
  assert.deepEqual([shows(again), again.talk], [["面经", "talk:c1", "beside"], { id: "c1", about: "LRU", back: WEB }]);
  const other = toBeside(toMain(desk, "面经"), "talk:c9");
  assert.deepEqual(other.talk, { id: "c9", about: "", back: WEB });
  assert.deepEqual(shows(putAway(other)), ["面经", WEB, "main"]);
  // The address naming a conversation brings it the same way.
  assert.deepEqual(shows(arrived(desk, "talk:c1")), ["LRU", "talk:c1", "beside"]);
  // One kept beside by an older version, with no word of what it was about, says nothing of it either.
  assert.deepEqual(restored({ main: "计划", beside: "talk:c7", use: "beside" }).talk, { id: "c7", about: "", back: null });
});

test("「专注」 shows the one in use alone, whichever kind; the other is kept, and comes back side by side", () => {
  const desk = toBeside(toMain(EMPTY, "LRU"), "题解");
  const alone = focused(desk, true);
  assert.deepEqual([alone.alone, shows(alone)], [true, shows(desk)]);
  // Bringing the other into use (a narrow desk's switch) keeps it alone, the other one now shown.
  assert.deepEqual([using(alone, "beside").alone, using(alone, "beside").use], [true, "beside"]);
  assert.equal(focused(alone, false).alone, false);
  assert.equal(focused(toMain(EMPTY, "LRU"), true).alone, false, "one page alone is no focus");
  assert.equal(putAway(alone).alone, false);
  assert.equal(focused(toBeside(toMain(EMPTY, "LRU"), WEB), true).alone, true, "a web page beside too");
  // Asked while alone: the page and the answer side by side; put away, alone again with what was beside.
  const ask = asked(alone, "c5");
  assert.deepEqual([ask.alone, shows(ask)], [false, ["LRU", "talk:c5", "beside"]]);
  assert.deepEqual([putAway(ask).alone, shows(putAway(ask))], [true, ["LRU", "题解", "main"]]);
});

test("「对调」 changes sides only: each keeps its sheet and the one in use stays so", () => {
  const desk = toBeside(toMain(EMPTY, "讲义"), "笔记", true);
  const flipped = swapped(desk);
  assert.deepEqual([flipped.flip, shows(flipped), flipped.main!.key, flipped.beside!.key], [true, shows(desk), desk.main!.key, desk.beside!.key]);
  assert.equal(swapped(flipped).flip, false);
  assert.equal(swapped(toMain(EMPTY, "讲义")).flip, false, "one alone has no sides");
  assert.equal(putAway(flipped).flip, false);
});

test("a page picked in the side takes the place of the one in use, and the other stays", () => {
  const pair = toBeside(toMain(EMPTY, "讲义"), "笔记", true);
  const right = intoUse(pair, "面经");
  assert.deepEqual([shows(right), right.beside!.key, right.main!.key], [["讲义", "面经", "beside"], pair.beside!.key, pair.main!.key]);
  const left = intoUse(using(pair, "main"), "面经");
  assert.deepEqual([shows(left), left.main!.key], [["面经", "笔记", "main"], pair.main!.key]);
  assert.deepEqual(shows(intoUse(pair, "讲义")), ["讲义", "笔记", "main"], "one already out is brought into use");
  assert.deepEqual(shows(intoUse(EMPTY, "讲义")), ["讲义", null, "main"]);
  assert.deepEqual(shows(intoUse(toMain(EMPTY, "讲义"), WEB)), ["讲义", WEB, "beside"]);
  // While a conversation is in use, the page is the main and the conversation stays beside, so 「收起」 still gives back.
  const talking = asked(toBeside(toMain(EMPTY, "讲义"), "笔记"), "c6");
  const picked = intoUse(talking, "面经");
  assert.deepEqual([shows(picked), shows(putAway(picked))], [["面经", "talk:c6", "main"], ["面经", "笔记", "main"]]);
});

test("「放在旁边」 puts a page beside the one in use, which stays in use; the other gives way", () => {
  const pair = toBeside(toMain(EMPTY, "计划"), "题解");
  // The main in use: the page takes the place beside it.
  assert.deepEqual(shows(nextTo(pair, "面经")), ["计划", "面经", "main"]);
  // The page beside in use: it stays, and the main gives way.
  const writing = using(pair, "beside");
  const put = nextTo(writing, "面经");
  assert.deepEqual(shows(put), ["面经", "题解", "beside"]);
  assert.equal(put.beside!.key, writing.beside!.key);
  // A web page alone in use: the page comes beside it as the main, and the web page stays in use.
  assert.deepEqual(shows(nextTo(toBeside(EMPTY, WEB, true), "计划")), ["计划", WEB, "beside"]);
  // Already out, or an empty desk: as before.
  assert.equal(nextTo(pair, "题解"), pair);
  assert.deepEqual(shows(nextTo(EMPTY, "计划")), ["计划", null, "main"]);
});

test("a sheet going on to another page keeps its key; to the page the other shows, that one is only brought into use", () => {
  const desk = toBeside(toMain(EMPTY, "计划"), "题解");
  const turned = turnTo(desk, desk.beside!.key, "面经");
  assert.deepEqual(shows(turned), ["计划", "面经", "beside"]);
  assert.equal(turned.beside!.key, desk.beside!.key);
  assert.deepEqual(shows(turnTo(desk, desk.beside!.key, "计划")), ["计划", "题解", "main"]);
  assert.deepEqual(shows(turnTo(desk, 999_999, "面经")), ["面经", "题解", "main"]);
  assert.deepEqual(shows(usingSheet(desk, desk.beside!.key)), ["计划", "题解", "beside"]);
});

test("a sheet put aside: the page beside the main becomes the main; a web page beside it is left alone in the middle", () => {
  const pages = toBeside(toMain(EMPTY, "计划"), "题解", true);
  const gone = setAside(pages, pages.main!.key);
  assert.deepEqual(shows(gone), ["题解", null, "main"]);
  assert.equal(gone.main!.key, pages.beside!.key);
  const web = toBeside(toMain(EMPTY, "计划"), WEB);
  assert.deepEqual(shows(setAside(web, web.main!.key)), [null, WEB, "beside"]);
  assert.equal(setAside(web, 999_999), web);
  // The address that names nothing (`<id>/d`) empties nothing: reloaded or typed by hand, the desk is as it was left.
  assert.equal(arrived(web, null), web);
});

test("‹ › go back through what the middle showed and forward again; a new view forgets what was ahead; changing the one in use is no step", () => {
  const steps = (from: OnDesk, ...changes: ((desk: OnDesk) => OnDesk)[]) => changes.reduce((desk, change) => remembered(desk, change(desk)), from);
  const desk = steps(EMPTY, (d) => toMain(d, "LRU"), (d) => toBeside(d, WEB), (d) => toMain(d, "两数之和"), (d) => using(d, "beside"));
  assert.equal(desk.past.length, 3);
  const one = back(desk);
  assert.deepEqual(shows(one), ["LRU", WEB, "main"]);
  // The sheets still out keep their keys, whichever side they stand on.
  assert.equal(one.beside!.key, desk.beside!.key);
  const start = back(back(one));
  assert.deepEqual(shows(start), [null, null, "main"]);
  assert.equal(back(start), start);
  const again = forward(one);
  assert.deepEqual(shows(again), ["两数之和", WEB, "beside"]);
  assert.equal(forward(again), again);
  // A step from the past (‹ › themselves) is not one to go back to; a new view after going back forgets what was ahead.
  assert.equal(remembered(desk, one), one);
  const other = steps(one, (d) => toMain(d, "面经"));
  assert.deepEqual([other.ahead.length, other.past.length], [0, 3]);
  // A page renamed since is followed back under its new name; one deleted since is no view to go back to.
  const seen = steps(EMPTY, (d) => toMain(d, "f/a"), (d) => toMain(d, "f/b"));
  assert.deepEqual(shows(back(movedTo(seen, "f/a", "f/a2"))), ["f/a2", null, "main"]);
  const deleted = stillThere(seen, (page) => page !== "f/a");
  assert.deepEqual(shows(back(deleted)), [null, null, "main"]);
  assert.ok(!back(deleted).ahead.concat(back(deleted).past).some((view) => view.main === "f/a" || view.beside === "f/a"));
});

test("the side's 「链接」 and 「对话」 are what was opened here, newest first, at most a few; a web page keeps where it was browsed to while listed", () => {
  let desk = toMain(EMPTY, "计划");
  for (let n = 0; n < KEPT_MAX + 2; n++) desk = toBeside(desk, `https://example.com/${n}`);
  assert.equal(desk.links.length, KEPT_MAX);
  assert.equal(desk.links[0], `https://example.com/${KEPT_MAX + 1}`);
  const talked = asked(asked(toMain(EMPTY, "计划"), "c1"), "c1");
  assert.deepEqual(asked(toMain(putAway(talked), "面经"), "c2").talks, ["c2", "c1"]);
  // Browsed on, it opens again where it was; opened anew from a link, where the link leads.
  const web = browsed(toBeside(toMain(EMPTY, "计划"), WEB), WEB, `${WEB}description/`, "LRU 缓存");
  assert.equal(webAt(web, WEB), `${WEB}description/`);
  assert.equal(webAt(forgot(web, WEB), WEB), WEB);
  assert.equal(browsed(web, WEB, `${WEB}description/`, "LRU 缓存"), web);
  assert.equal(browsed(web, "题解", "https://x.org/", ""), web);
});

test("a page renamed or moved is followed, and so is what it remembers; one deleted leaves the desk and is forgotten", () => {
  const desk = toMain(toBeside(toMain(EMPTY, "面试/计划"), "面试/题解"), "面试/面经");
  const moved = movedTo(desk, "面试", "求职");
  assert.deepEqual(shows(moved), ["求职/面经", "求职/题解", "main"]);
  assert.equal(moved.near["求职/计划"], "求职/题解");
  assert.equal(movedTo(desk, "别处", "那里"), desk);
  const gone = stillThere(desk, (page) => page !== "面试/题解");
  assert.deepEqual(shows(gone), ["面试/面经", null, "main"]);
  assert.equal(gone.near["面试/计划"], undefined);
  // A sheet that holds words not saved yet stays; a web page and a conversation are in no list of the notes.
  assert.deepEqual(shows(stillThere(desk, () => false, () => true)), shows(desk));
  const web = asked(toBeside(toMain(EMPTY, "计划"), WEB), "c1");
  assert.equal(stillThere(web, () => true), web);
});

test("a desk is kept and read back carefully, a desk kept before §16.19 keeping what was in its middle", () => {
  const desk = swapped(focused(toBeside(toMain(toBeside(toMain(EMPTY, "LRU"), WEB), "两数之和"), WEB2), true));
  const read = restored(JSON.parse(JSON.stringify(keptAs(desk))));
  assert.deepEqual([shows(read), read.near, read.alone, read.flip, read.links], [shows(desk), desk.near, true, true, desk.links]);
  // 「放大」 kept by the version before is 「专注」 now.
  assert.equal(restored({ main: "LRU", beside: WEB, use: "beside", wide: true }).alone, true);
  assert.deepEqual([read.past, read.ahead], [[], []]);
  assert.equal(restored(undefined), EMPTY);
  assert.equal(restored("x"), EMPTY);
  const odd = restored({ main: "https://x.org/", beside: 3, use: "x", near: { a: 5, b: "b", c: "d" }, links: ["no", MDN, MDN], talks: [1, "c1"], talk: { id: "c1", about: 2 } });
  assert.deepEqual([shows(odd), odd.near, odd.links, odd.talks, odd.talk], [[null, null, "main"], { c: "d" }, [MDN], ["c1"], { id: "c1", about: "", back: null }]);
  // Before: tabs in a row, one or two of them in the middle. The page in the middle is the main, the other beside.
  const old = restored({ row: ["计划", WEB, "talk:c1"], mid: [WEB, "计划"], use: 0, web: { [WEB]: { url: `${WEB}x`, title: "LRU" } }, talk: { about: "计划", back: [WEB], use: 0 } });
  assert.deepEqual([shows(old), old.links, old.talks, old.talk, webAt(old, WEB)], [["计划", WEB, "beside"], [WEB], ["c1"], { id: "c1", about: "计划", back: WEB }, `${WEB}x`]);
  assert.deepEqual(shows(restored({ row: [WEB], mid: [WEB], use: 0 })), [null, WEB, "beside"]);
});

test("a desk is kept per thing on the device: the thing in use, the one beside it and what its conversation was about are read without setting it up", () => {
  const kept = new Map<string, string>();
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } });
  try {
    assert.deepEqual([keptInUse("g1"), keptBeside("g1"), keptTalkAbout("g1")], [null, null, null]);
    const two = toBeside(toMain(EMPTY, "题解"), "资料", true);
    keepDesk("g1", two);
    assert.deepEqual([keptInUse("g1"), keptBeside("g1")], ["资料", "题解"]);
    assert.deepEqual(shows(readDesk("g1")), ["题解", "资料", "beside"]);
    assert.deepEqual([keptInUse("g2"), keptBeside("g2")], [null, null]);
    keepDesk("g1", putAway(two));
    assert.deepEqual([keptInUse("g1"), keptBeside("g1")], ["题解", null]);
    keepDesk("g1", asked(two, "c1"));
    assert.equal(keptTalkAbout("g1"), "资料");
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had); else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test("where each page was read is kept per thing, the latest first, follows a page renamed or moved, and is read back only if whole", () => {
  const kept = new Map<string, string>();
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } });
  try {
    const at40 = { top: { block: 39, print: "p40", dy: 12 }, caret: { block: 41, print: "p42", at: 3 } };
    assert.equal(placeOn("g1", "目标/面试/讲义"), null);
    keepPlace("g1", "目标/面试/讲义", at40);
    keepPlace("g1", "目标/面试/讲义/第一讲", { top: { block: 2, print: null, dy: 0 } });
    assert.deepEqual(placeOn("g1", "目标/面试/讲义"), at40);
    assert.equal(placeOn("g2", "目标/面试/讲义"), null, "another thing's desk has its own");
    // Renamed: the page and the pages under it keep where they were read.
    placesMoved("g1", "目标/面试/讲义", "目标/面试/课件");
    assert.equal(placeOn("g1", "目标/面试/讲义"), null);
    assert.deepEqual(placeOn("g1", "目标/面试/课件"), at40);
    assert.deepEqual(placeOn("g1", "目标/面试/课件/第一讲"), { top: { block: 2, print: null, dy: 0 } });
    // At most 60 pages, the ones most lately left.
    for (let n = 0; n < 60; n++) keepPlace("g1", `p${n}`, { top: { block: n, print: null, dy: 0 } });
    assert.equal(placeOn("g1", "目标/面试/课件"), null, "the oldest let go");
    assert.deepEqual(placeOn("g1", "p0"), { top: { block: 0, print: null, dy: 0 } });
    // What is not a place is not read as one.
    kept.set("zirma.desk.g3.places", JSON.stringify([["a", { top: { block: "x" } }], ["b", { top: { block: 1, print: null, dy: 0 }, caret: { block: 1 } }]]));
    assert.equal(placeOn("g3", "a"), null);
    assert.deepEqual(placeOn("g3", "b"), { top: { block: 1, print: null, dy: 0 } }, "a caret with no offset is left out");
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had); else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
