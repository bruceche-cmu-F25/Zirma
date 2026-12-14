/** What is out on a thing's desk (docs/design/workbench.md §16.5; D2): where a thing goes by where it was opened
 * from, what stays in use, and what is kept on the device. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  arrived, asked, beside, browsed, EMPTY, folded, forgot, fromOverview, goesOnAt, inUse, keepDesk, keptAs, keptBeside, keptInUse, keptTalkAbout, laidOut, movedTo, readDesk, restored, ROW_MAX, setAside, stillThere,
  takenOff, talkOn, toBeside, toMiddle, toSide, turnTo, using, webAt, whereOf, type OnDesk,
} from "../src/pages/goal/onDesk.ts";

const pages = (desk: OnDesk) => desk.mid.map((one) => one.page);
const keys = (desk: OnDesk) => desk.mid.map((one) => one.key);

test("from the side or the row a thing comes to the middle: alone it takes the place, of two the one not in use gives way", () => {
  const one = toMiddle(EMPTY, "计划");
  assert.deepEqual([pages(one), one.use, one.row], [["计划"], 0, ["计划"]]);
  // Alone in the middle, it is changed for the next; the sheet is the same one, showing another page.
  const next = toMiddle(one, "题解");
  assert.deepEqual([pages(next), next.row], [["题解"], ["计划", "题解"]]);
  assert.deepEqual(keys(next), keys(one));
  // Two side by side, the left in use: the right gives way, and what was opened is now in use.
  const two = toBeside(next, "题目表");
  assert.deepEqual([pages(two), two.use], [["题解", "题目表"], 0]);
  const third = toMiddle(two, "面经");
  assert.deepEqual([pages(third), third.use, third.row], [["题解", "面经"], 1, ["计划", "题解", "题目表", "面经"]]);
  // One already in the middle is only brought into use.
  const back = toMiddle(third, "题解");
  assert.deepEqual([pages(back), back.use], [["题解", "面经"], 0]);
  assert.equal(toMiddle(back, "题解"), back);
});

test("from the work a thing goes beside: what is in use does not move and stays in use", () => {
  const one = toMiddle(EMPTY, "题解");
  const two = toBeside(one, "资料");
  assert.deepEqual([pages(two), two.use, inUse(two), beside(two)], [["题解", "资料"], 0, "题解", "资料"]);
  assert.equal(two.mid[0]!.key, one.mid[0]!.key);
  // With two there already, the one not in use gives way; in use on the right, that is the left.
  const right = using(two, two.mid[1]!.key);
  const more = toBeside(right, "计划");
  assert.deepEqual([pages(more), more.use, inUse(more)], [["计划", "资料"], 1, "资料"]);
  // Nothing in the middle: it is simply opened. Already there: nothing changes.
  assert.deepEqual(pages(toBeside(EMPTY, "计划")), ["计划"]);
  assert.equal(toBeside(more, "计划"), more);
});

test("dropped on a half, a thing lands there; two already out change places", () => {
  const one = toMiddle(EMPTY, "题解");
  assert.deepEqual(pages(toSide(one, "资料", 0)), ["资料", "题解"]);
  assert.deepEqual(pages(toSide(one, "资料", 1)), ["题解", "资料"]);
  // What was in use is still in use, wherever it now stands.
  assert.equal(inUse(toSide(one, "资料", 0)), "题解");
  assert.equal(toSide(one, "题解", 1), one);
  const two = toSide(one, "资料", 1);
  const turned = toSide(two, "题解", 1);
  assert.deepEqual([pages(turned), inUse(turned)], [["资料", "题解"], "题解"]);
  assert.equal(toSide(two, "资料", 1), two);
  // A third dropped on the half in use takes it, and is then the one in use.
  const taken = toSide(two, "计划", 0);
  assert.deepEqual([pages(taken), inUse(taken)], [["计划", "资料"], "计划"]);
  assert.deepEqual(pages(toSide(EMPTY, "计划", 1)), ["计划"]);
});

test("put aside, a thing leaves the middle and keeps its slip; taken off, it leaves both", () => {
  const two = toBeside(toMiddle(EMPTY, "题解"), "资料");
  const aside = setAside(two, two.mid[0]!.key);
  assert.deepEqual([pages(aside), aside.use, aside.row], [["资料"], 0, ["题解", "资料"]]);
  assert.equal(whereOf(aside, "题解"), "out");
  // The one in use stays in use when the other goes.
  const kept = setAside(using(two, two.mid[1]!.key), two.mid[0]!.key);
  assert.equal(inUse(kept), "资料");
  const off = takenOff(two, "题解");
  assert.deepEqual([pages(off), off.row, whereOf(off, "题解")], [["资料"], ["资料"], null]);
  assert.deepEqual(takenOff(off, "计划"), off);
  // The workbench laid out: nothing in the middle, the slips still there.
  const out = laidOut(two);
  assert.deepEqual([pages(out), out.row, inUse(out)], [[], ["题解", "资料"], null]);
  assert.equal(laidOut(out), out);
});

test("the two change sides without being drawn again (a tab dropped on the other half), and a sheet goes on to another page in place", () => {
  const two = toBeside(toMiddle(EMPTY, "题解"), "资料");
  const turned = toSide(two, "资料", 0);
  assert.deepEqual([pages(turned), inUse(turned)], [["资料", "题解"], "题解"]);
  assert.deepEqual(keys(turned), [...keys(two)].reverse());
  // The right sheet goes on to a page under its own: same sheet, in use, the new page in the row.
  const on = turnTo(two, two.mid[1]!.key, "资料/面经");
  assert.deepEqual([pages(on), on.use, on.row], [["题解", "资料/面经"], 1, ["题解", "资料", "资料/面经"]]);
  assert.deepEqual(keys(on), keys(two));
  // To the page the other sheet shows: that one is brought into use, nothing is shown twice.
  const same = turnTo(two, two.mid[1]!.key, "题解");
  assert.deepEqual([pages(same), same.use], [["题解", "资料"], 0]);
  // A sheet that has gone (its page was deleted, then brought back): opened as from the side.
  assert.deepEqual(pages(turnTo(toMiddle(EMPTY, "计划"), -1, "题解")), ["题解"]);
});

test("where a thing is: in the middle, on which half, out on the desk, or put away", () => {
  const one = toMiddle(EMPTY, "题解");
  assert.equal(whereOf(one, "题解"), "mid");
  const two = toBeside(one, "资料");
  assert.deepEqual([whereOf(two, "题解"), whereOf(two, "资料"), whereOf(two, "计划")], ["left", "right", null]);
  assert.equal(whereOf(toMiddle(two, "计划"), "资料"), "out");
});

test("the address says what is in use: a thing in the middle is brought into use, another comes as from the side, none lays the bench out", () => {
  const two = toBeside(toMiddle(EMPTY, "题解"), "资料");
  assert.equal(inUse(arrived(two, "资料")), "资料");
  assert.deepEqual(pages(arrived(two, "计划")), ["题解", "计划"]);
  assert.deepEqual(pages(arrived(two, null)), []);
  assert.equal(arrived(two, "题解"), two);
});

test("the row keeps its order and holds seven: the oldest slip not in the middle leaves", () => {
  let desk = EMPTY;
  for (let n = 1; n <= ROW_MAX; n++) desk = toMiddle(desk, `页${n}`);
  assert.equal(desk.row.length, ROW_MAX);
  // Pressing an old one moves nothing.
  const pressed = toMiddle(desk, "页2");
  assert.deepEqual(pressed.row, desk.row);
  const more = toBeside(pressed, "页8");
  assert.deepEqual(more.row, ["页2", "页3", "页4", "页5", "页6", "页7", "页8"]);
  // One in the middle is never the one to leave, however long ago it was taken out.
  const held = toBeside(toMiddle(more, "页2"), "页9");
  assert.deepEqual(held.row, ["页2", "页4", "页5", "页6", "页7", "页8", "页9"]);
});

test("a page renamed or moved is followed, with the pages under it; one that is gone leaves the desk", () => {
  const two = toBeside(toMiddle(toMiddle(EMPTY, "计划"), "资料"), "资料/面经");
  const moved = movedTo(two, "资料", "材料");
  assert.deepEqual([pages(moved), moved.row], [["材料", "材料/面经"], ["计划", "材料", "材料/面经"]]);
  assert.deepEqual(keys(moved), keys(two));
  assert.equal(movedTo(two, "别的", "又一个"), two);
  const left = stillThere(using(two, two.mid[1]!.key), (page) => page !== "资料");
  assert.deepEqual([pages(left), left.row, inUse(left)], [["资料/面经"], ["计划", "资料/面经"], "资料/面经"]);
  assert.equal(stillThere(two, () => true), two);
  // A sheet that holds stays, with its slip, whatever became of its page (words not saved yet; a page just made);
  // a slip whose page is gone and is in no sheet leaves.
  const held = stillThere(two, (page) => page === "资料/面经", (sheet) => sheet.page === "资料");
  assert.deepEqual([pages(held), held.row], [["资料", "资料/面经"], ["资料", "资料/面经"]]);
  assert.equal(stillThere(two, () => false, () => true).mid.length, 2);
});

test("what is kept on the device is read back carefully", () => {
  const two = using(toBeside(toMiddle(toMiddle(EMPTY, "计划"), "题解"), "资料"), 0);
  const right = { ...two, use: 1 };
  const back = restored(JSON.parse(JSON.stringify(keptAs(right))));
  assert.deepEqual([pages(back), back.use, back.row], [["题解", "资料"], 1, ["计划", "题解", "资料"]]);
  // Nothing kept, or not what was kept: an empty desk. What is in the middle is in the row; no more than two; no more than seven.
  assert.deepEqual(restored(undefined), EMPTY);
  assert.deepEqual(restored("x"), EMPTY);
  const odd = restored({ row: ["a", 3, "a", "b"], mid: ["c", "c", "d", "e"], use: 5 });
  assert.deepEqual([pages(odd), odd.use, odd.row], [["c", "d"], 0, ["a", "b", "c", "d"]]);
  const many = restored({ row: ["1", "2", "3", "4", "5", "6", "7", "8", "9"], mid: ["1"], use: 0 });
  assert.deepEqual(many.row, ["1", "4", "5", "6", "7", "8", "9"]);
});

test("a desk is kept per thing on the device: the page in use and the one beside it are read back without setting the desk up", () => {
  const kept = new Map<string, string>();
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } });
  try {
    assert.deepEqual([keptInUse("g1"), keptBeside("g1"), readDesk("g1")], [null, null, EMPTY]);
    const two = toBeside(toMiddle(EMPTY, "题解"), "资料");
    keepDesk("g1", { ...two, use: 1 });
    assert.deepEqual([keptInUse("g1"), keptBeside("g1")], ["资料", "题解"]);
    assert.deepEqual([pages(readDesk("g1")), readDesk("g1").use], [["题解", "资料"], 1]);
    // Each thing has its own; one page out has none beside it; the bench laid out has none in use.
    assert.deepEqual([keptInUse("g2"), keptBeside("g2")], [null, null]);
    keepDesk("g1", setAside(two, two.mid[1]!.key));
    assert.deepEqual([keptInUse("g1"), keptBeside("g1")], ["题解", null]);
    keepDesk("g1", laidOut(two));
    assert.deepEqual([keptInUse("g1"), keptBeside("g1"), readDesk("g1").row], [null, null, ["题解", "资料"]]);
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had); else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});


const BANK = "https://problems.example.com/all", COURSE = "https://course.example.edu/lecture-9";

test("a web page is a thing out like a page; the middle holds one, and another takes its place, never a page's (D4)", () => {
  // Beside the page in use, and in the row like any thing.
  const one = toBeside(toMiddle(EMPTY, "计划"), BANK);
  assert.deepEqual([pages(one), one.use, one.row], [["计划", BANK], 0, ["计划", BANK]]);
  // Another web page from the work: it goes where the web page is, in the same sheet; the page stays in use.
  const two = toBeside(one, COURSE);
  assert.deepEqual([pages(two), two.use, keys(two)], [["计划", COURSE], 0, keys(one)]);
  // From the row: the same place, now in use.
  const back = toMiddle(two, BANK);
  assert.deepEqual([pages(back), back.use], [["计划", BANK], 1]);
  // With a web page in use, another from the side still takes the web page's place, not the page's.
  assert.deepEqual(pages(toMiddle(toMiddle(back, BANK), COURSE)), ["计划", COURSE]);
  // Dropped on a half: the web page there makes way, and the page moves to the other half.
  const dropped = toSide(back, COURSE, 1);
  assert.deepEqual([pages(dropped), inUse(dropped)], [["计划", COURSE], "计划"]);
  const left = toSide(back, COURSE, 0);
  assert.deepEqual(pages(left), [COURSE, "计划"]);
  // Alone in the middle, a web page is changed for another web page as for a page.
  assert.deepEqual(pages(toMiddle(toMiddle(EMPTY, BANK), COURSE)), [COURSE]);
  // A page brought beside a web page is no different from beside a page.
  assert.deepEqual(pages(toBeside(toMiddle(EMPTY, BANK), "题解")), [BANK, "题解"]);
});

test("where a web page was browsed to is kept with it, forgotten when it is opened anew or taken off, and stays when lists change", () => {
  const out = toBeside(toMiddle(EMPTY, "计划"), BANK);
  assert.equal(webAt(out, BANK), BANK);
  assert.equal(browsed(out, BANK, BANK, ""), out, "where it was taken out, with no title, is nothing to keep");
  assert.equal(browsed(out, "计划", BANK, "x"), out, "a page of the notes is not browsed");
  const went = browsed(out, BANK, "https://problems.example.com/p/146", "146. LRU Cache");
  assert.equal(webAt(went, BANK), "https://problems.example.com/p/146");
  assert.equal(browsed(went, BANK, "https://problems.example.com/p/146", "146. LRU Cache"), went);
  // The slip and the address stay the thing's own while it is browsed.
  assert.deepEqual([pages(went), went.row, inUse(went)], [pages(out), out.row, inUse(out)]);
  assert.equal(webAt(forgot(went, BANK), BANK), BANK);
  assert.equal(takenOff(went, BANK).web?.[BANK], undefined);
  // A web page is in no list of the notes: it stays when they are read again.
  assert.equal(stillThere(went, (page) => page === "计划"), went);
  // Kept on the device and read back, with where it was; one web page in the middle at most; nothing kept of a web
  // page no longer out, nor anything that is not an address.
  const again = restored(JSON.parse(JSON.stringify(keptAs(went))));
  assert.deepEqual([pages(again), webAt(again, BANK), again.web?.[BANK]?.title], [["计划", BANK], "https://problems.example.com/p/146", "146. LRU Cache"]);
  const messy = restored({ row: ["计划"], mid: [BANK, COURSE], web: { [BANK]: { url: "javascript:alert(1)" }, "计划": { url: BANK }, "https://gone.example.com": { url: BANK } } });
  assert.deepEqual([pages(messy), messy.web], [[BANK], undefined]);
});

test("a question asked under the sheet in use is a conversation on the desk: beside that sheet, in use, the rest back in their tabs (§16.17 6)", () => {
  // Two out side by side, the plan in use on the right.
  const two = using(toBeside(toMiddle(EMPTY, "题解"), "计划"), 0);
  const plan = using(two, two.mid[1]!.key);
  assert.equal(goesOnAt(plan), null, "no conversation yet: a new one");
  const talk = asked(plan, "c1");
  assert.deepEqual([pages(talk), talk.use, talk.row], [["计划", "talk:c1"], 1, ["题解", "计划", "talk:c1"]]);
  assert.equal(talk.mid[0]!.key, plan.mid[1]!.key, "the sheet asked about stays as it was");
  assert.deepEqual(talkOn(talk), { id: "c1", about: "计划" });
  // Asked under the conversation, or again under the plan beside it: it goes on.
  assert.equal(goesOnAt(talk), "c1");
  assert.equal(asked(talk, "c1"), talk);
  const onPlan = using(talk, talk.mid[0]!.key);
  assert.equal(goesOnAt(onPlan), "c1");
  const again = asked(onPlan, "c1");
  assert.deepEqual([pages(again), again.use, again.talk?.back], [["计划", "talk:c1"], 1, ["题解", "计划"]]);
  // 「收进标签」: the middle as it was before the question, the conversation in its tab.
  const back = folded(again);
  assert.deepEqual([pages(back), back.use, back.row], [["题解", "计划"], 1, ["题解", "计划", "talk:c1"]]);
  assert.equal(back.mid[1]!.key, plan.mid[1]!.key);
  assert.equal(folded(back), back);
  // In its tab: asked under the plan again, it goes on and comes back; under another page, a new one takes its place.
  const onPlanAgain = using(back, back.mid[1]!.key);
  assert.equal(goesOnAt(onPlanAgain), "c1");
  const onOther = using(back, back.mid[0]!.key);
  assert.equal(goesOnAt(onOther), null);
  const other = asked(onOther, "c2");
  assert.deepEqual([pages(other), other.row, talkOn(other)], [["题解", "talk:c2"], ["题解", "计划", "talk:c2"], { id: "c2", about: "题解" }]);
  // With nothing in the middle, the conversation is alone there, about nothing in particular.
  const alone = asked(laidOut(toMiddle(EMPTY, "计划")), "c3");
  assert.deepEqual([pages(alone), talkOn(alone), pages(folded(alone))], [["talk:c3"], { id: "c3", about: "" }, []]);
  // Taken off, it is gone with what it was about; what is kept says it, and only while it is out.
  const off = takenOff(talk, "talk:c1");
  assert.deepEqual([pages(off), off.row, off.talk, talkOn(off)], [["计划"], ["题解", "计划"], undefined, null]);
  const kept = restored(JSON.parse(JSON.stringify(keptAs(talk))));
  assert.deepEqual([pages(kept), kept.use, talkOn(kept), kept.talk?.back], [["计划", "talk:c1"], 1, { id: "c1", about: "计划" }, ["题解", "计划"]]);
  assert.equal(stillThere(talk, () => true), talk, "a conversation is in no list of the notes: it stays");
  // Kept carelessly: one conversation on the whole desk, what it was about only with it.
  const odd = restored({ row: ["a", "talk:x", "talk:y"], mid: ["talk:y", "a"], use: 0, talk: { about: 3, back: ["a", "talk:x", 4] } });
  assert.deepEqual([odd.row, pages(odd), odd.talk], [["a", "talk:y"], ["talk:y", "a"], { about: "", back: ["a"], use: 0 }]);
  assert.equal(restored({ row: ["a"], mid: [], talk: { about: "a" } }).talk, undefined);
});

test("a conversation opened from its tab comes back beside what it was asked about, and folds back to the middle as it was then (§16.17 6)", () => {
  // Asked under the plan, alone in the middle; folded; then the user went on to the notes.
  const talk = asked(toMiddle(toMiddle(EMPTY, "题解"), "计划"), "c1");
  const plan = talk.mid[0]!.key;
  const folded1 = folded(talk);
  assert.deepEqual(pages(folded1), ["计划"]);
  const onNotes = toMiddle(folded1, "题解");
  assert.deepEqual(pages(onNotes), ["题解"]);
  // From its tab: the plan comes back with it, the conversation in use; folding puts the notes back, not the plan.
  const back = toMiddle(onNotes, "talk:c1");
  assert.deepEqual([pages(back), back.use, talkOn(back), back.talk?.back], [["计划", "talk:c1"], 1, { id: "c1", about: "计划" }, ["题解"]]);
  assert.deepEqual(pages(folded(back)), ["题解"]);
  // The plan was still in the middle: its own sheet stays.
  const stays = toMiddle(using(toBeside(folded1, "题解"), folded1.mid[0]!.key), "talk:c1");
  assert.deepEqual([pages(stays), stays.mid[0]!.key], [["计划", "talk:c1"], plan]);
  assert.deepEqual(stays.talk?.back, ["计划", "题解"]);
  // What it was about was taken off: it comes beside the sheet in use, and is about that one now.
  const gone = toMiddle(takenOff(onNotes, "计划"), "talk:c1");
  assert.deepEqual([pages(gone), talkOn(gone)], [["题解", "talk:c1"], { id: "c1", about: "题解" }]);
  assert.equal(goesOnAt(gone), "c1");
  // Nothing in the middle and nothing it was about: alone.
  const alone = toMiddle(laidOut(takenOff(onNotes, "计划")), "talk:c1");
  assert.deepEqual(pages(alone), ["talk:c1"]);
});

test("a conversation the desk does not hold, named by the address, takes the place of the one it holds", () => {
  const talk = folded(asked(toMiddle(EMPTY, "计划"), "c1"));
  const there = arrived(talk, "talk:c9");
  assert.deepEqual([there.row, pages(there), talkOn(there)], [["计划", "talk:c9"], ["计划", "talk:c9"], { id: "c9", about: "计划" }]);
  assert.equal(there.row.filter((one) => one.startsWith("talk:")).length, 1);
  // In the middle as well: its sheet is taken over, nothing else moves.
  const out = arrived(asked(toMiddle(EMPTY, "计划"), "c1"), "talk:c9");
  assert.deepEqual([out.row, pages(out), out.use], [["计划", "talk:c9"], ["计划", "talk:c9"], 1]);
  // On an empty desk it is simply out, alone.
  assert.deepEqual(pages(arrived(EMPTY, "talk:c9")), ["talk:c9"]);
});

test("a page or a web page opened from a card of the overview goes beside what was in use, and is in use itself", () => {
  const plan = toMiddle(EMPTY, "计划");
  const next = fromOverview(plan, "题解");
  assert.deepEqual([pages(next), inUse(next)], [["计划", "题解"], "题解"]);
  assert.equal(next.mid[0]!.key, plan.mid[0]!.key);
  assert.deepEqual(pages(fromOverview(EMPTY, "题解")), ["题解"]);
  // Already out in the middle: only brought into use.
  const two = using(next, next.mid[0]!.key);
  assert.equal(inUse(fromOverview(two, "题解")), "题解");
  assert.deepEqual(pages(fromOverview(two, "题解")), ["计划", "题解"]);
});

test("what the desk's conversation was asked about is read back without setting the desk up", () => {
  const kept = new Map<string, string>();
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } });
  try {
    assert.equal(keptTalkAbout("g1"), null);
    keepDesk("g1", asked(toMiddle(EMPTY, "目标/面试/计划"), "c1"));
    assert.equal(keptTalkAbout("g1"), "目标/面试/计划");
    assert.equal(keptInUse("g1"), "talk:c1");
    keepDesk("g1", asked(laidOut(EMPTY), "c2"));
    assert.equal(keptTalkAbout("g1"), null);
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had); else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
