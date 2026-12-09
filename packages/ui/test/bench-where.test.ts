/** Where a bench's components lead (docs/design/workbench.md §5.3): which goal a page's folder is, which page a
 * door or a quick note names, how a due day reads beside a to-do. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GoalSummary } from "@zirma/module-goals/types";
import type { NotePage } from "@zirma/module-notes/types";
import { dueOf, goalOfFolder } from "../src/pages/goal/benchHands.ts";
import { coverPages } from "../src/modules.ts";
import { doorTarget, folderOf, hostOf, jotPage, pageNamed } from "../src/pages/note/widgets/where.ts";

const page = (id: string, file = true): NotePage => ({
  id, title: id.split("/").pop()!, parent: id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : null, file, zirma: false, icon: null, first: "", mtime: 0, created: 0,
});
const goal = (id: string, folder: string): GoalSummary => ({ id, name: folder.split("/").pop()!, folder, sentence: "", deadline: null, pace: null, parts: 0, topics: 0, stages: [] });

test("a page is on the bench of the goal whose folder it is in", () => {
  const goals = [goal("g1", "目标/求职"), goal("g2", "Goals/Learn ML")];
  assert.equal(folderOf("目标/求职/工作台"), "目标/求职");
  assert.equal(folderOf("工作台"), null);
  assert.equal(goalOfFolder(goals, folderOf("目标/求职/工作台"))?.id, "g1");
  assert.equal(goalOfFolder(goals, folderOf("Goals/Learn ML/Workbench"))?.id, "g2");
  // A page under a page of the folder, a page elsewhere, a page at the top: on no goal's bench.
  assert.equal(goalOfFolder(goals, folderOf("目标/求职/资料/工作台")), null);
  assert.equal(goalOfFolder(goals, folderOf("手冲/工作台")), null);
  assert.equal(goalOfFolder(goals, null), null);
});

test("a door's page is found in the bench's folder first, then by its path, then by a name only one page has", () => {
  const pages = [page("目标/求职/计划"), page("目标/学习/计划"), page("目标/学习"), page("手冲/V60 参数"), page("目标/求职/资料", false)];
  assert.equal(pageNamed(pages, "目标/求职", "计划")?.id, "目标/求职/计划");
  assert.equal(pageNamed(pages, "目标/学习", "计划.md")?.id, "目标/学习/计划");
  assert.equal(pageNamed(pages, "目标/求职", "目标/学习/计划")?.id, "目标/学习/计划");
  assert.equal(pageNamed(pages, "目标/求职", "v60 参数")?.id, "手冲/V60 参数");
  // Two pages of that name elsewhere, no page of that name, a folder with no page of its own, nothing said.
  assert.equal(pageNamed(pages, "手冲", "计划"), null);
  assert.equal(pageNamed(pages, "目标/求职", "题目表"), null);
  assert.equal(pageNamed(pages, "目标/求职", "资料"), null);
  assert.equal(pageNamed(pages, "目标/求职", "  "), null);
  // A door names a page of its own folder by its name, any other by its path.
  assert.equal(doorTarget(page("目标/求职/计划"), "目标/求职"), "计划");
  assert.equal(doorTarget(page("手冲/V60 参数"), "目标/求职"), "手冲/V60 参数");
});

test("quick notes go to a page of the bench's folder, never out of it", () => {
  assert.equal(jotPage("目标/求职", "速记"), "目标/求职/速记");
  assert.equal(jotPage("目标/求职", " [[速记]] "), "目标/求职/速记");
  assert.equal(jotPage("目标/求职", "./记录/速记.md"), "目标/求职/记录/速记");
  assert.equal(jotPage(null, "Quick notes"), "Quick notes");
  for (const said of ["", "  ", "../别处", "a/../b", "/速记", "a//b"]) assert.equal(jotPage("目标/求职", said), null, said);
});

test("a site is named by its host; a due day says how far it is, and whether it has passed", () => {
  assert.equal(hostOf("https://www.leetcode.com/problemset/"), "leetcode.com");
  assert.equal(hostOf("not an address"), "not an address");
  assert.deepEqual(dueOf("2026-12-10", "2026-12-06"), { days: 4, late: false });
  assert.deepEqual(dueOf("2026-12-06", "2026-12-06"), { days: 0, late: false });
  assert.deepEqual(dueOf("2026-11-30", "2026-12-06"), { days: -6, late: true });
});

test("a goal's workbench is the cover of its folder: lists of the notes' pages leave only that page out", () => {
  const pages = [page("目标/求职/工作台"), page("目标/求职/计划"), page("目标/求职/资料/工作台"), page("Goals/Learn ML/Workbench"), page("手冲/工作台"), page("工作台"), page("目标/求职")];
  const state = (goals: GoalSummary[]) => ({ modules: { goal: { goals }, note: { pages } } });
  assert.deepEqual([...coverPages(state([goal("g1", "目标/求职"), goal("g2", "Goals/Learn ML")]))].sort(), ["Goals/Learn ML/Workbench", "目标/求职/工作台"]);
  // No goals, no notes, nothing sent yet: nothing is left out.
  assert.equal(coverPages(state([])).size, 0);
  assert.equal(coverPages({ modules: { goal: { goals: [goal("g1", "目标/求职")] } } }).size, 0);
  assert.equal(coverPages(null).size, 0);
});
