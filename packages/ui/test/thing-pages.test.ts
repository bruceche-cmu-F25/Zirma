/** The pages of long-term things are reached from the thing, not from the notes (docs/design/workbench.md §3; W2):
 * which pages the notes' lists leave out, and where a page of a thing opens. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { coverPages, deskItem, deskPage, isWeb, MAIN_TALK, thingAt, thingOf, thingPages, thingPlace } from "../src/modules.ts";

const page = (id: string, file = true): NotePage => ({
  id, title: id.split("/").pop()!, parent: id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : null, file, zirma: false, icon: null, first: "", mtime: 0, created: 0,
});
const goal = (id: string, folder: string): GoalSummary => ({
  id, name: folder.split("/").pop()!, folder, page: `${folder}/目标`, sentence: "", deadline: null, pace: null, state: "active", hue: "blue", benches: [],
});
const state = (goals: GoalSummary[], pages: NotePage[]) => ({ modules: { goal: { goals, templates: { list: [], custom: false } }, note: { pages } } });
const GOALS = [goal("g1", "目标/求职"), goal("g2", "目标/LeetCode")];

test("the notes leave out every page of a thing's folder, and the category that only holds things", () => {
  const pages = [
    page("目标", false), page("目标/求职", false), page("目标/求职/工作台"), page("目标/求职/计划"), page("目标/求职/资料", false), page("目标/求职/资料/面经"),
    page("目标/LeetCode", false), page("目标/LeetCode/题目表"), page("读书笔记"), page("手冲", false), page("手冲/工作台"),
  ];
  const app = state(GOALS, pages);
  const things = thingPages(app);
  assert.deepEqual([...things.hidden].sort(), ["目标", "目标/LeetCode", "目标/LeetCode/题目表", "目标/求职", "目标/求职/工作台", "目标/求职/计划", "目标/求职/资料", "目标/求职/资料/面经"].sort());
  // What is left is the notes' own: a page of that name elsewhere is a page like any other.
  assert.deepEqual(pages.filter((one) => !things.hidden.has(one.id)).map((one) => one.id), ["读书笔记", "手冲", "手冲/工作台"]);
  // The covers are the folders' workbenches alone; a search leaves only those out.
  assert.deepEqual([...things.covers], ["目标/求职/工作台"]);
  // Read once for the same pair of snapshots.
  assert.equal(coverPages(app), things.covers);
  assert.equal(thingPages(app), things);
});

test("the category stays listed while it holds something that is no thing's, or is a page itself", () => {
  // A page put under 目标 by hand, in no thing's folder: the category is listed for it, the things in it are not.
  const loose = thingPages(state(GOALS, [page("目标", false), page("目标/求职", false), page("目标/求职/计划"), page("目标/随手记")]));
  assert.deepEqual([...loose.hidden].sort(), ["目标/求职", "目标/求职/计划"].sort());
  // A folder there that no thing has (deleted from the list, kept on disk) is the notes' own too.
  const kept = thingPages(state(GOALS, [page("目标", false), page("目标/求职", false), page("目标/旧的", false), page("目标/旧的/页")]));
  assert.equal(kept.hidden.has("目标"), false);
  // The category written as a page (目标.md) is a page of the user's.
  const written = thingPages(state(GOALS, [page("目标"), page("目标/求职", false), page("目标/求职/计划")]));
  assert.equal(written.hidden.has("目标"), false);
  // A thing whose folder is at the top of the notes has no category to hide.
  const top = thingPages(state([goal("g3", "跑步")], [page("跑步", false), page("跑步/计划"), page("读书笔记")]));
  assert.deepEqual([...top.hidden].sort(), ["跑步", "跑步/计划"].sort());
});

test("with no things, or nothing sent yet, the notes list every page", () => {
  const pages = [page("目标", false), page("目标/求职/计划")];
  assert.equal(thingPages(state([], pages)).hidden.size, 0);
  assert.equal(thingPages({ modules: { goal: { goals: GOALS } } }).hidden.size, 0);
  assert.equal(thingPages(null).hidden.size, 0);
});

test("a page of a thing opens in the thing's place: its folder and its cover on the bench, any other as a page of the folder", () => {
  const app = state(GOALS, []);
  assert.deepEqual(thingOf(app, "目标/求职"), { id: "g1", name: "求职", item: "g1" });
  assert.deepEqual(thingOf(app, "目标/求职/工作台"), { id: "g1", name: "求职", item: "g1" });
  assert.deepEqual(thingOf(app, "目标/求职/计划"), { id: "g1", name: "求职", item: "g1/p/计划" });
  assert.deepEqual(thingOf(app, "目标/求职/资料/面经"), { id: "g1", name: "求职", item: "g1/p/资料/面经" });
  // A to-do on the page keeps its place in the address.
  assert.equal(thingOf(app, "目标/LeetCode/题目表#t-7")?.item, "g2/p/题目表#t-7");
  // A page made a moment ago, which no list has yet, is placed by its folder alone.
  assert.equal(thingOf(app, "目标/LeetCode/刚建的一页")?.item, "g2/p/刚建的一页");
  // The notes' own pages, the category, a folder whose name only starts the same: no thing's.
  for (const own of ["读书笔记", "目标", "目标/求职的事", "手冲/工作台"]) assert.equal(thingOf(app, own), null, own);
  assert.equal(thingOf(null, "目标/求职/计划"), null);
});

test("an address of the goals page is read back: the folders, a thing's overview, its desk and a page on it", () => {
  const none = { page: null, note: null, old: null };
  assert.deepEqual(thingPlace(null), { goal: null, fresh: false, ...none, desk: false });
  assert.deepEqual(thingPlace("new"), { goal: null, fresh: true, ...none, desk: false });
  // The thing's id alone is its overview (§16.17); `d` its desk with nothing in the middle.
  assert.deepEqual(thingPlace("g1"), { goal: "g1", fresh: false, ...none, desk: false });
  assert.deepEqual(thingPlace("g1/d"), { goal: "g1", fresh: false, ...none, desk: true });
  assert.deepEqual(thingPlace("g1/p/资料/面经#t-7"), { goal: "g1", fresh: false, page: "资料/面经#t-7", note: null, old: null, desk: true });
  assert.deepEqual(thingPlace("g1/p/"), { goal: "g1", fresh: false, ...none, desk: true });
  // A page of the notes from outside the folder, in use on the thing's desk (§16.4; D2).
  assert.deepEqual(thingPlace("g1/n/读书笔记/第一章"), { goal: "g1", fresh: false, page: null, note: "读书笔记/第一章", old: null, desk: true });
  assert.deepEqual(thingPlace("g1/n/"), { goal: "g1", fresh: false, ...none, desk: true });
  // Addresses from before the folders still name the thing, on its overview.
  assert.deepEqual([thingPlace("g1/desk").old, thingPlace("g1/picture").old, thingPlace("g1/route").old], [null, "picture", "route"]);
  assert.deepEqual([thingPlace("g1/desk").desk, thingPlace("g1/picture").desk, thingPlace("g1/dd").desk], [false, false, false]);
  // What `thingOf` writes for a page is read back as that page.
  const app = state(GOALS, []);
  for (const id of ["目标/求职/计划", "目标/求职/资料/面经", "目标/LeetCode/题目表"]) {
    const at = thingAt(app, thingOf(app, id)!.item);
    assert.equal(at?.page?.id, id);
  }
});

test("what is on a thing's desk at an address: the thing, and the page of the notes in the middle", () => {
  const pages = [page("目标/求职", false), page("目标/求职/工作台"), page("目标/求职/计划"), page("目标/求职/资料", false), page("目标/求职/资料/工作台"), page("目标/LeetCode", false), page("目标/LeetCode/题目表"), page("手冲/工作台")];
  const app = state(GOALS, pages);
  // On its overview, and on its desk with nothing in the middle, the page is the cover: the folder's own, not a page
  // of that name deeper in it.
  assert.deepEqual(thingAt(app, "g1"), { goal: GOALS[0], page: { id: "目标/求职/工作台", title: "工作台" } });
  assert.deepEqual(thingAt(app, "g1/d"), { goal: GOALS[0], page: { id: "目标/求职/工作台", title: "工作台" } });
  // One of its pages, with or without a to-do named on it; a page inside a page.
  assert.deepEqual(thingAt(app, "g1/p/计划")?.page, { id: "目标/求职/计划", title: "计划" });
  assert.deepEqual(thingAt(app, "g1/p/计划#t-7")?.page, { id: "目标/求职/计划", title: "计划" });
  assert.deepEqual(thingAt(app, "g1/p/资料/工作台")?.page, { id: "目标/求职/资料/工作台", title: "工作台" });
  // A page made a moment ago, which no list has yet, by its path.
  assert.deepEqual(thingAt(app, "g2/p/刚建的一页")?.page, { id: "目标/LeetCode/刚建的一页", title: "刚建的一页" });
  // A folder with no cover yet: the thing, and nothing in the middle.
  assert.deepEqual(thingAt(app, "g2"), { goal: GOALS[1], page: null });
  // An older address is the thing's desk.
  assert.equal(thingAt(app, "g1/picture")?.page?.id, "目标/求职/工作台");
  // The folders themselves, the card for a new one, a thing that is gone, nothing sent yet.
  for (const none of [null, "new", "g9", "g9/p/计划"]) assert.equal(thingAt(app, none), null, String(none));
  assert.equal(thingAt(null, "g1"), null);
});

test("a desk's address names the page in use on it: one of the folder's by its path there, any other by its whole path", () => {
  const [job] = GOALS;
  // Nothing in the middle: the desk itself, not the thing's overview (§16.17).
  assert.equal(deskItem(job, null), "g1/d");
  assert.equal(deskItem(job, "目标/求职"), "g1/d");
  assert.equal(deskItem(job, "目标/求职/资料/面经"), "g1/p/资料/面经");
  assert.equal(deskItem(job, "读书笔记/第一章"), "g1/n/读书笔记/第一章");
  // A folder whose name another's begins with is not that folder.
  assert.equal(deskItem(job, "目标/求职信/草稿"), "g1/n/目标/求职信/草稿");
  // Read back: the page's id, without the to-do the address may point at.
  for (const id of ["目标/求职/资料/面经", "读书笔记/第一章"]) assert.equal(deskPage(job, thingPlace(deskItem(job, id))), id);
  assert.equal(deskPage(job, thingPlace("g1/p/计划#t-7")), "目标/求职/计划");
  assert.equal(deskPage(job, thingPlace("g1")), null);
  assert.equal(deskPage(job, thingPlace("g1/d")), null);
  // Zirma is told which page that is, wherever it lives.
  const app = state(GOALS, [page("读书笔记", false), page("读书笔记/第一章")]);
  assert.deepEqual(thingAt(app, "g1/n/读书笔记/第一章")?.page, { id: "读书笔记/第一章", title: "第一章" });
});

test("a web page in use is named by the address it was opened at, whole; what is asked there is about the thing's own file, not its main thread's (desk.md §17.3)", () => {
  const [job] = GOALS;
  const url = "https://problems.example.com/p/146?tab=desc#top";
  assert.equal(isWeb(url), true);
  assert.equal(isWeb("目标/求职/计划"), false);
  assert.equal(isWeb("http-notes/page"), false);
  const item = deskItem(job, url);
  assert.equal(item, `g1/w/${url}`);
  // Read back whole: the part after # is the page's, not a to-do on a page.
  assert.equal(thingPlace(item).web, url);
  assert.equal(deskPage(job, thingPlace(item)), null);
  // What is not a web address after w/ names nothing.
  assert.equal(thingPlace("g1/w/计划").web, undefined);
  const app = state(GOALS, [page("目标/求职/工作台")]);
  assert.deepEqual(thingAt(app, item)?.page, { id: "目标/求职/目标", title: "求职" });
});

test("a conversation in use is named by its id, and is told as a web page is; the main thread has an address of its own, and is told the cover (desk.md §17.3)", () => {
  const [job] = GOALS;
  const item = deskItem(job, "talk:c-12");
  assert.equal(item, "g1/t/c-12");
  assert.deepEqual([thingPlace(item).talk, thingPlace(item).desk, deskPage(job, thingPlace(item))], ["talk:c-12", true, null]);
  assert.equal(thingPlace("g1/t/").talk, undefined);
  const app = state(GOALS, [page("目标/求职/工作台")]);
  assert.equal(thingAt(app, item)?.page?.id, "目标/求职/目标");
  const main = deskItem(job, MAIN_TALK);
  assert.equal(main, "g1/t/main");
  assert.equal(thingPlace(main).talk, MAIN_TALK);
  assert.equal(thingAt(app, main)?.page?.id, "目标/求职/工作台");
});

test("a workbench's page is listed nowhere and leads to its desk; a page the user keeps beside it is a page", () => {
  const goals = [{ ...goal("g1", "目标/求职"), benches: [{ id: "b1", name: "投简历", archived: false, items: [], page: "目标/求职/工作台/投简历" }] }];
  const now = state(goals, [page("目标/求职", false), page("目标/求职/工作台"), page("目标/求职/工作台/投简历"), page("目标/求职/工作台/随手")]);
  assert.deepEqual([...thingPages(now).covers].sort(), ["目标/求职/工作台", "目标/求职/工作台/投简历"]);
  assert.equal(thingPages(now).hidden.has("目标/求职/工作台/随手"), true);
  assert.equal(thingOf(now, "目标/求职/工作台/投简历")?.item, "g1/d/b1");
  assert.equal(thingOf(now, "目标/求职/工作台/随手")?.item, "g1/p/工作台/随手");
});

test("on a workbench Zirma is told the page in use, whichever way the address names it; an address that names no page, the cover (desk.md §17.3)", () => {
  const bench = { id: "b1", name: "投简历", archived: false, items: [], page: "目标/求职/工作台/投简历" };
  const pages = [page("目标/求职/工作台"), page("目标/求职/工作台/投简历"), page("目标/求职/计划")];
  const now = state([{ ...goal("g1", "目标/求职"), benches: [bench] }], pages), told = (item: string) => thingAt(now, item)?.page?.id;
  assert.equal(told("g1/d/b1/p/计划"), "目标/求职/计划");
  for (const item of ["g1/d/b1/w/https://example.org", "g1/d/b1/t/c-12"]) assert.equal(told(item), "目标/求职/目标", item);
  // (What is in use has not been written into the address yet, or the workbench is not there.)
  for (const item of ["g1", "g1/d", "g1/d/b1", "g1/d/gone", "g1/d/b1/t/main"]) assert.equal(told(item), "目标/求职/工作台", item);
});
