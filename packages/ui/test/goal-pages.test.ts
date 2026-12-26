/** The pages of goals are reached from the goal, not from the notes (docs/design/desk.md §17.1):
 * which pages the notes' lists leave out, and where a page of a goal opens. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { coverPages, itemAddress, pageAt, isWeb, THREAD_ITEM, goalAt, goalOf, pagesOfGoals, goalPlace } from "../src/modules.ts";

const page = (id: string, file = true): NotePage => ({
  id, title: id.split("/").pop()!, parent: id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : null, file, zirma: false, icon: null, first: "", mtime: 0, created: 0,
});
const goal = (id: string, folder: string): GoalSummary => ({
  id, name: folder.split("/").pop()!, folder, page: `${folder}/目标`, sentence: "", deadline: null, pace: null, state: "active", hue: "blue", benches: [],
});
const state = (goals: GoalSummary[], pages: NotePage[]) => ({ modules: { goal: { goals, templates: { list: [], custom: false } }, note: { pages } } });
const GOALS = [goal("g1", "目标/求职"), goal("g2", "目标/LeetCode")];

test("the notes leave out every page of a goal's folder, and the category that only holds goals", () => {
  const pages = [
    page("目标", false), page("目标/求职", false), page("目标/求职/工作台"), page("目标/求职/计划"), page("目标/求职/资料", false), page("目标/求职/资料/面经"),
    page("目标/LeetCode", false), page("目标/LeetCode/题目表"), page("读书笔记"), page("手冲", false), page("手冲/工作台"),
  ];
  const app = state(GOALS, pages);
  const ofGoals = pagesOfGoals(app);
  assert.deepEqual([...ofGoals.hidden].sort(), ["目标", "目标/LeetCode", "目标/LeetCode/题目表", "目标/求职", "目标/求职/工作台", "目标/求职/计划", "目标/求职/资料", "目标/求职/资料/面经"].sort());
  // What is left is the notes' own: a page of that name elsewhere is a page like any other.
  assert.deepEqual(pages.filter((one) => !ofGoals.hidden.has(one.id)).map((one) => one.id), ["读书笔记", "手冲", "手冲/工作台"]);
  // The covers are the folders' workbenches alone; a search leaves only those out.
  assert.deepEqual([...ofGoals.covers], ["目标/求职/工作台"]);
  // Read once for the same pair of snapshots.
  assert.equal(coverPages(app), ofGoals.covers);
  assert.equal(pagesOfGoals(app), ofGoals);
});

test("the category stays listed while it holds something that is no goal's, or is a page itself", () => {
  // A page put under 目标 by hand, in no goal's folder: the category is listed for it, the goals in it are not.
  const loose = pagesOfGoals(state(GOALS, [page("目标", false), page("目标/求职", false), page("目标/求职/计划"), page("目标/随手记")]));
  assert.deepEqual([...loose.hidden].sort(), ["目标/求职", "目标/求职/计划"].sort());
  // A folder there that no goal has (deleted from the list, kept on disk) is the notes' own too.
  const kept = pagesOfGoals(state(GOALS, [page("目标", false), page("目标/求职", false), page("目标/旧的", false), page("目标/旧的/页")]));
  assert.equal(kept.hidden.has("目标"), false);
  // The category written as a page (目标.md) is a page of the user's.
  const written = pagesOfGoals(state(GOALS, [page("目标"), page("目标/求职", false), page("目标/求职/计划")]));
  assert.equal(written.hidden.has("目标"), false);
  // A goal whose folder is at the top of the notes has no category to hide.
  const top = pagesOfGoals(state([goal("g3", "跑步")], [page("跑步", false), page("跑步/计划"), page("读书笔记")]));
  assert.deepEqual([...top.hidden].sort(), ["跑步", "跑步/计划"].sort());
});

test("with no goals, or nothing sent yet, the notes list every page", () => {
  const pages = [page("目标", false), page("目标/求职/计划")];
  assert.equal(pagesOfGoals(state([], pages)).hidden.size, 0);
  assert.equal(pagesOfGoals({ modules: { goal: { goals: GOALS } } }).hidden.size, 0);
  assert.equal(pagesOfGoals(null).hidden.size, 0);
});

test("a page of a goal opens in the goal's place: its folder and its overview at the goal itself, any other as a page of the folder", () => {
  const app = state(GOALS, []);
  assert.deepEqual(goalOf(app, "目标/求职"), { id: "g1", name: "求职", address: "g1" });
  assert.deepEqual(goalOf(app, "目标/求职/工作台"), { id: "g1", name: "求职", address: "g1" });
  assert.deepEqual(goalOf(app, "目标/求职/计划"), { id: "g1", name: "求职", address: "g1/p/计划" });
  assert.deepEqual(goalOf(app, "目标/求职/资料/面经"), { id: "g1", name: "求职", address: "g1/p/资料/面经" });
  // A to-do on the page keeps its place in the address.
  assert.equal(goalOf(app, "目标/LeetCode/题目表#t-7")?.address, "g2/p/题目表#t-7");
  // A page made a moment ago, which no list has yet, is placed by its folder alone.
  assert.equal(goalOf(app, "目标/LeetCode/刚建的一页")?.address, "g2/p/刚建的一页");
  // The notes' own pages, the category, a folder whose name only starts the same: no goal's.
  for (const own of ["读书笔记", "目标", "目标/求职的事", "手冲/工作台"]) assert.equal(goalOf(app, own), null, own);
  assert.equal(goalOf(null, "目标/求职/计划"), null);
});

test("an address of the goals page is read back: the folders, a goal's overview, what was open in it last and a page in it", () => {
  const none = { page: null, note: null, old: null };
  assert.deepEqual(goalPlace(null), { goal: null, fresh: false, ...none, open: false });
  assert.deepEqual(goalPlace("new"), { goal: null, fresh: true, ...none, open: false });
  // The goal's id alone is its overview; `d` what was open in it last.
  assert.deepEqual(goalPlace("g1"), { goal: "g1", fresh: false, ...none, open: false });
  assert.deepEqual(goalPlace("g1/d"), { goal: "g1", fresh: false, ...none, open: true });
  assert.deepEqual(goalPlace("g1/p/资料/面经#t-7"), { goal: "g1", fresh: false, page: "资料/面经#t-7", note: null, old: null, open: true });
  assert.deepEqual(goalPlace("g1/p/"), { goal: "g1", fresh: false, ...none, open: true });
  // A page of the notes from outside the folder, in use in the goal's middle.
  assert.deepEqual(goalPlace("g1/n/读书笔记/第一章"), { goal: "g1", fresh: false, page: null, note: "读书笔记/第一章", old: null, open: true });
  assert.deepEqual(goalPlace("g1/n/"), { goal: "g1", fresh: false, ...none, open: true });
  // Addresses from before the folders still name the goal, on its overview.
  assert.deepEqual([goalPlace("g1/desk").old, goalPlace("g1/picture").old, goalPlace("g1/route").old], [null, "picture", "route"]);
  assert.deepEqual([goalPlace("g1/desk").open, goalPlace("g1/picture").open, goalPlace("g1/dd").open], [false, false, false]);
  // What `goalOf` writes for a page is read back as that page.
  const app = state(GOALS, []);
  for (const id of ["目标/求职/计划", "目标/求职/资料/面经", "目标/LeetCode/题目表"]) {
    const at = goalAt(app, goalOf(app, id)!.address);
    assert.equal(at?.page?.id, id);
  }
});

test("what a question at an address is about: the goal, and the page of the notes in the middle", () => {
  const pages = [page("目标/求职", false), page("目标/求职/工作台"), page("目标/求职/计划"), page("目标/求职/资料", false), page("目标/求职/资料/工作台"), page("目标/LeetCode", false), page("目标/LeetCode/题目表"), page("手冲/工作台")];
  const app = state(GOALS, pages);
  // On its overview, and with nothing in the middle, the page is the overview: the folder's own, not a page
  // of that name deeper in it.
  assert.deepEqual(goalAt(app, "g1"), { goal: GOALS[0], page: { id: "目标/求职/工作台", title: "工作台" } });
  assert.deepEqual(goalAt(app, "g1/d"), { goal: GOALS[0], page: { id: "目标/求职/工作台", title: "工作台" } });
  // One of its pages, with or without a to-do named on it; a page inside a page.
  assert.deepEqual(goalAt(app, "g1/p/计划")?.page, { id: "目标/求职/计划", title: "计划" });
  assert.deepEqual(goalAt(app, "g1/p/计划#t-7")?.page, { id: "目标/求职/计划", title: "计划" });
  assert.deepEqual(goalAt(app, "g1/p/资料/工作台")?.page, { id: "目标/求职/资料/工作台", title: "工作台" });
  // A page made a moment ago, which no list has yet, by its path.
  assert.deepEqual(goalAt(app, "g2/p/刚建的一页")?.page, { id: "目标/LeetCode/刚建的一页", title: "刚建的一页" });
  // A folder with no overview yet: the goal, and nothing in the middle.
  assert.deepEqual(goalAt(app, "g2"), { goal: GOALS[1], page: null });
  // An older address names the goal: what a question there is about is its overview.
  assert.equal(goalAt(app, "g1/picture")?.page?.id, "目标/求职/工作台");
  // The folders themselves, the card for a new one, a goal that is gone, nothing sent yet.
  for (const none of [null, "new", "g9", "g9/p/计划"]) assert.equal(goalAt(app, none), null, String(none));
  assert.equal(goalAt(null, "g1"), null);
});

test("an address names the page in use: one of the folder's by its path there, any other by its whole path", () => {
  const [job] = GOALS;
  // Nothing named: what was open last, not the goal's overview.
  assert.equal(itemAddress(job, null), "g1/d");
  assert.equal(itemAddress(job, "目标/求职"), "g1/d");
  assert.equal(itemAddress(job, "目标/求职/资料/面经"), "g1/p/资料/面经");
  assert.equal(itemAddress(job, "读书笔记/第一章"), "g1/n/读书笔记/第一章");
  // A folder whose name another's begins with is not that folder.
  assert.equal(itemAddress(job, "目标/求职信/草稿"), "g1/n/目标/求职信/草稿");
  // Read back: the page's id, without the to-do the address may point at.
  for (const id of ["目标/求职/资料/面经", "读书笔记/第一章"]) assert.equal(pageAt(job, goalPlace(itemAddress(job, id))), id);
  assert.equal(pageAt(job, goalPlace("g1/p/计划#t-7")), "目标/求职/计划");
  assert.equal(pageAt(job, goalPlace("g1")), null);
  assert.equal(pageAt(job, goalPlace("g1/d")), null);
  // Zirma is told which page that is, wherever it lives.
  const app = state(GOALS, [page("读书笔记", false), page("读书笔记/第一章")]);
  assert.deepEqual(goalAt(app, "g1/n/读书笔记/第一章")?.page, { id: "读书笔记/第一章", title: "第一章" });
});

test("a web page in use is named by the address it was opened at, whole; what is asked there is about the goal's own file, not its main thread's (desk.md §17.3)", () => {
  const [job] = GOALS;
  const url = "https://problems.example.com/p/146?tab=desc#top";
  assert.equal(isWeb(url), true);
  assert.equal(isWeb("目标/求职/计划"), false);
  assert.equal(isWeb("http-notes/page"), false);
  const address = itemAddress(job, url);
  assert.equal(address, `g1/w/${url}`);
  // Read back whole: the part after # is the page's, not a to-do on a page.
  assert.equal(goalPlace(address).web, url);
  assert.equal(pageAt(job, goalPlace(address)), null);
  // What is not a web address after w/ names nothing.
  assert.equal(goalPlace("g1/w/计划").web, undefined);
  const app = state(GOALS, [page("目标/求职/工作台")]);
  assert.deepEqual(goalAt(app, address)?.page, { id: "目标/求职/目标", title: "求职" });
});

test("a conversation in use is named by its id, and is told as a web page is; the main thread has an address of its own, and is told the overview (desk.md §17.3)", () => {
  const [job] = GOALS;
  const address = itemAddress(job, "talk:c-12");
  assert.equal(address, "g1/t/c-12");
  assert.deepEqual([goalPlace(address).chat, goalPlace(address).open, pageAt(job, goalPlace(address))], ["talk:c-12", true, null]);
  assert.equal(goalPlace("g1/t/").chat, undefined);
  const app = state(GOALS, [page("目标/求职/工作台")]);
  assert.equal(goalAt(app, address)?.page?.id, "目标/求职/目标");
  const main = itemAddress(job, THREAD_ITEM);
  assert.equal(main, "g1/t/main");
  assert.equal(goalPlace(main).chat, THREAD_ITEM);
  assert.equal(goalAt(app, main)?.page?.id, "目标/求职/工作台");
});

test("a workbench's page is listed nowhere and leads to that workbench; a page the user keeps beside it is a page", () => {
  const goals = [{ ...goal("g1", "目标/求职"), benches: [{ id: "b1", name: "投简历", archived: false, items: [], page: "目标/求职/工作台/投简历" }] }];
  const now = state(goals, [page("目标/求职", false), page("目标/求职/工作台"), page("目标/求职/工作台/投简历"), page("目标/求职/工作台/随手")]);
  assert.deepEqual([...pagesOfGoals(now).covers].sort(), ["目标/求职/工作台", "目标/求职/工作台/投简历"]);
  assert.equal(pagesOfGoals(now).hidden.has("目标/求职/工作台/随手"), true);
  assert.equal(goalOf(now, "目标/求职/工作台/投简历")?.address, "g1/d/b1");
  assert.equal(goalOf(now, "目标/求职/工作台/随手")?.address, "g1/p/工作台/随手");
});

test("on a workbench Zirma is told the page in use, whichever way the address names it; an address that names no page, the overview (desk.md §17.3)", () => {
  const bench = { id: "b1", name: "投简历", archived: false, items: [], page: "目标/求职/工作台/投简历" };
  const pages = [page("目标/求职/工作台"), page("目标/求职/工作台/投简历"), page("目标/求职/计划")];
  const now = state([{ ...goal("g1", "目标/求职"), benches: [bench] }], pages), told = (address: string) => goalAt(now, address)?.page?.id;
  assert.equal(told("g1/d/b1/p/计划"), "目标/求职/计划");
  for (const address of ["g1/d/b1/w/https://example.org", "g1/d/b1/t/c-12"]) assert.equal(told(address), "目标/求职/目标", address);
  // (What is in use has not been written into the address yet, or the workbench is not there.)
  for (const address of ["g1", "g1/d", "g1/d/b1", "g1/d/gone", "g1/d/b1/t/main"]) assert.equal(told(address), "目标/求职/工作台", address);
});
