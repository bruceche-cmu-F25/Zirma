/** The goals module (docs/design/goals.md 4.1): a goal is a folder of the notes, read by the shape of its
 * own file. Every library is a temporary folder of made-up goals. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import { invokeOp, runQuery } from "@zirma/module-kit";
import { createNotesModule } from "@zirma/module-notes";
import { createGoalsModule, indexGoals, nameFrom, readGoal, writeGoal, type GoalDetail, type GoalsSnapshot } from "../src/index.ts";

function setup(locale: "zh" | "en" = "zh") {
  const root = mkdtempSync(join(tmpdir(), "zirma-goals-test-"));
  // What is kept by a page's path outside the notes follows through the notes' own `onMoved` (cli.ts).
  const moved: string[] = [];
  const notes = createNotesModule({ defaultRoot: root, onMoved: (_world, { from, to }) => { if (!moved.includes(`${from} -> ${to}`)) moved.push(`${from} -> ${to}`); } });
  const module = createGoalsModule({ notes });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  const { library } = notes.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [notes, module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const goals = () => (module.snapshot!(world) as GoalsSnapshot).goals;
  const detail = (id: string) => runQuery([module], world, "goal.detail", { id }) as GoalDetail;
  const file = (path: string) => readFileSync(join(root, `${path}.md`), "utf8");
  const write = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, `${path}.md`), text); };
  return { root, world, library, op, goals, detail, file, write, moved, index: () => indexGoals(world, notes) };
}

test("the goal's file: the sentence, then why; rewriting one leaves the rest as it was", () => {
  const text = "---\nzirma-goal: gabc\ndeadline: \"2027-05-31\"\npace: 3\ntags: [a]\n---\n学会线性代数，\n到能看懂论文\n\n## 我为什么要它\n\n想看懂推导。\n\n## 别的\n我自己记的。\n";
  assert.deepEqual(readGoal(text), { id: "gabc", sentence: "学会线性代数， 到能看懂论文", why: "想看懂推导。", deadline: "2027-05-31", pace: 3, state: null, color: null, group: null, reads: [], created: null, tidy: true });
  // The sites Zirma may read for the goal: each once, by its site, whatever else the line holds.
  assert.deepEqual(readGoal("---\nreads: problems.example.com, Course.example.edu,  , problems.example.com, not a site!\n---\nx\n").reads, ["problems.example.com", "course.example.edu"]);
  // Where the folder stands on the shelf and its colour are two more properties, read as written.
  assert.deepEqual([readGoal("---\nstate: Paused\ncolor: teal\n---\nx\n").state, readGoal("---\nstate: Paused\ncolor: teal\n---\nx\n").color], ["paused", "teal"]);
  const next = writeGoal(text, { why: "为了换工作。\n也为了好奇。" }, "Why");
  assert.equal(readGoal(next).why, "为了换工作。\n也为了好奇。");
  assert.match(next, /tags: \[a\]\n---\n学会线性代数， 到能看懂论文\n\n## 我为什么要它\n\n为了换工作。\n也为了好奇。\n\n## 别的\n我自己记的。\n$/);
  // A file with no heading gets the one named; a deadline that is not a date is none.
  assert.equal(writeGoal("一句话\n", { why: "因为" }, "Why I want it"), "一句话\n\n## Why I want it\n\n因为\n");
  // …but no empty heading when there is no why: changing the sentence of a file without one adds none.
  assert.equal(writeGoal("一句话\n", { sentence: "两句话" }, "Why I want it"), "两句话\n");
  assert.equal(readGoal("---\ndeadline: someday\npace: 12\n---\nx\n").deadline, null);
  assert.equal(readGoal("---\ndeadline: someday\npace: 12\n---\nx\n").pace, null);
  // A file written by hand with a title at its top: the sentence is what follows it, and the title stays.
  const titled = "# 日语\n\n一年内能看懂工作邮件\n\n## 为什么\n工作要用。\n";
  assert.deepEqual([readGoal(titled).sentence, readGoal(titled).why], ["一年内能看懂工作邮件", "工作要用。"]);
  assert.equal(writeGoal(titled, { sentence: "半年内能看懂工作邮件" }, "Why"), "# 日语\n\n半年内能看懂工作邮件\n\n## 为什么\n\n工作要用。\n");
});

test("a folder's name comes from the sentence, cut at a clause", () => {
  assert.equal(nameFrom("学会线性代数，到能看懂机器学习论文里的推导"), "学会线性代数");
  assert.equal(nameFrom("Ship a small product people pay for"), "Ship a small product people");
  assert.equal(nameFrom("Ship a small product that people pay for, and put it online"), "Ship a small product that");
  assert.equal(nameFrom("一年内换一份后端工程师的工作"), "一年内换一份后端工程师的工作");
  assert.equal(nameFrom("Learn Node.js well"), "Learn Node.js well");
  assert.equal(nameFrom("  "), "Goal");
});

test("a new goal is a folder of the notes with its own file and its overview and nothing else, named in the user's language", () => {
  const { op, goals, file, root, detail } = setup();
  const made = op("goal.create", { sentence: "学会线性代数，到能看懂机器学习论文里的推导" });
  assert.ok(made.id);
  assert.deepEqual(readdirSync(join(root, "目标/学会线性代数")).sort(), ["工作台.md", "目标.md"].sort());
  assert.match(file("目标/学会线性代数/工作台"), /^---\ncreated: \d{4}-\d\d-\d\d\n---\n$/, "the overview lists nothing yet");
  assert.match(file("目标/学会线性代数/目标"), new RegExp(`^---\\nzirma-goal: ${made.id}\\ncreated: \\d{4}-\\d\\d-\\d\\d\\ncolor: blue\\n---\\n学会线性代数，到能看懂机器学习论文里的推导\\n$`), "nothing asked of it: no heading waiting for why");
  assert.deepEqual(goals().map((goal) => [goal.id, goal.name, goal.sentence, goal.deadline, goal.pace]), [[made.id, "学会线性代数", "学会线性代数，到能看懂机器学习论文里的推导", null, null]]);
  assert.deepEqual(detail(made.id as string).pages, { folder: "目标/学会线性代数", goal: "目标/学会线性代数/目标", picture: null, route: null, overview: "目标/学会线性代数/工作台" });
  // Devices are told which folder is the goal's: a page in it is on its bench.
  assert.deepEqual(goals().map((goal) => goal.folder), ["目标/学会线性代数"]);
  // A second goal with the same words gets a folder of its own.
  op("goal.create", { sentence: "学会线性代数，再学一遍" });
  assert.deepEqual(goals().map((goal) => goal.name), ["学会线性代数", "学会线性代数 2"]);
  // In English the folder and the pages are named in English.
  const english = setup("en");
  english.op("goal.create", { sentence: "Read papers", name: "Papers" });
  assert.deepEqual(readdirSync(join(english.root, "Goals/Papers")).sort(), ["Goal.md", "Workbench.md"]);
  // A folder needs a name or the goal's sentence.
  assert.throws(() => op("goal.create", { name: "  ", sentence: " " }), { name: "Refused", code: "invalid" });
});

test("a goal's overview is the one page of its name in the folder, made once", () => {
  const { op, file, detail, write, index, goals } = setup();
  const id = op("goal.create", { sentence: "一年内能用日语看懂工作邮件", name: "日语" }).id as string;
  // Asked for again, it is the one there is: what the user put on it stays.
  write("目标/日语/工作台", "我的桌子。\n\n```zirma\nwidget: doors\n- https://example.com\n```\n");
  assert.deepEqual(op("goal.page", { id, which: "overview" }), { page: "目标/日语/工作台" });
  assert.match(file("目标/日语/工作台"), /^我的桌子。/);
  // A folder made by hand, or before goals had overviews, has none until the user asks; then it is made, once.
  write("目标/跑步/目标", "每周跑三次\n");
  index();
  const hand = goals().find((goal) => goal.name === "跑步")!;
  assert.equal(detail(hand.id).pages.overview, null);
  assert.deepEqual(op("goal.page", { id: hand.id, which: "overview" }), { page: "目标/跑步/工作台" });
  assert.equal(detail(hand.id).pages.overview, "目标/跑步/工作台");
  // One made in the other language is found as well.
  write("目标/读书/目标", "一个月一本\n");
  write("目标/读书/Workbench", "```zirma\nwidget: note\n```\n");
  index();
  const other = goals().find((goal) => goal.name === "读书")!;
  assert.equal(detail(other.id).pages.overview, "目标/读书/Workbench");
  assert.deepEqual(op("goal.page", { id: other.id, which: "overview" }), { page: "目标/读书/Workbench" });
  // Renaming the goal's folder takes its overview with it.
  op("goal.update", { id, name: "日本語" });
  assert.equal(detail(id).pages.overview, "目标/日本語/工作台");
});

test("the user changes the sentence, the why, the deadline, the pace and the name; the files follow", () => {
  const { op, goals, file, detail, moved, root } = setup();
  const id = op("goal.create", { sentence: "做一个能收款的小产品" }).id as string;
  assert.deepEqual(op("goal.update", { id, why: "想有自己的东西。", deadline: "2027-06-30", pace: 3 }), { ok: true });
  assert.deepEqual([detail(id).why, goals()[0].deadline, goals()[0].pace], ["想有自己的东西。", "2027-06-30", 3]);
  assert.match(file("目标/做一个能收款的小产品/目标"), /deadline: "2027-06-30"\npace: "?3"?\n---\n做一个能收款的小产品\n\n## 我为什么要它\n\n想有自己的东西。\n$/);
  op("goal.update", { id, deadline: null, sentence: "做一个有人付费的小产品" });
  assert.deepEqual([goals()[0].deadline, goals()[0].sentence, goals()[0].pace], [null, "做一个有人付费的小产品", 3]);
  // Renaming moves the folder; the id, and so everything recorded, stays.
  op("goal.page", { id, which: "route" });
  op("goal.update", { id, name: "小产品" });
  assert.ok(existsSync(join(root, "目标/小产品/计划.md")) && !existsSync(join(root, "目标/做一个能收款的小产品")));
  assert.deepEqual([goals()[0].id, goals()[0].name, detail(id).pages.route], [id, "小产品", "目标/小产品/计划"]);
  // The folder's move comes first, with the pages under it; reading the folder again may tell of them once more.
  assert.equal(moved[0], "目标/做一个能收款的小产品 -> 目标/小产品");
  assert.throws(() => op("goal.update", { id: "nope", pace: 2 }), { name: "Refused", code: "missing" });
});

test("a goal whose file is gone is refused before its folder is renamed: nothing was written", () => {
  const { op, goals, moved, root } = setup();
  const { id } = op("goal.create", { sentence: "学会配色" }) as { id: string };
  const [{ folder }] = goals();
  rmSync(join(root, `${folder}/目标.md`));
  assert.throws(() => op("goal.update", { id, name: "配色", pace: 3 }), { name: "Refused", code: "missing" });
  assert.ok(existsSync(join(root, folder)), "the folder keeps its name");
  assert.deepEqual(moved, []);
});

test("a folder made by hand is a goal; a copy gets its own id; a removed goal comes back as it was", () => {
  const { op, goals, detail, write, file, index, root } = setup();
  write("目标/日语/目标", "一年内能用日语看懂工作邮件\n");
  write("目标/不是目标/随便一页", "x\n");
  index();
  const [hand] = goals();
  assert.deepEqual([goals().length, hand.name, hand.sentence], [1, "日语", "一年内能用日语看懂工作邮件"]);
  assert.match(file("目标/日语/目标"), new RegExp(`^---\\nzirma-goal: ${hand.id}\\n---\\n`));
  // Copied in the Finder: two folders with one id in their files.
  write("目标/日语 副本/目标", file("目标/日语/目标"));
  index();
  assert.equal(new Set(goals().map((goal) => goal.id)).size, 2);
  assert.equal(goals().find((goal) => goal.name === "日语")!.id, hand.id);
  // A copy that sorts before the original does not take the original's id either: the index knows whose it is.
  write("目标/0 日语/目标", file("目标/日语/目标"));
  index();
  assert.equal(goals().find((goal) => goal.name === "日语")!.id, hand.id);
  assert.equal(new Set(goals().map((goal) => goal.id)).size, 3);

  assert.deepEqual(op("goal.page", { id: hand.id, which: "route" }), { page: "目标/日语/计划" });
  const removed = op("goal.remove", { id: hand.id });
  assert.ok(removed.entry);
  assert.ok(!existsSync(join(root, "目标/日语")));
  assert.deepEqual(goals().map((goal) => goal.name).sort(), ["0 日语", "日语 副本"]);
  assert.deepEqual(op("goal.restore", { entry: removed.entry }), { ok: true });
  const back = goals().find((goal) => goal.name === "日语")!;
  assert.deepEqual([back.id, detail(back.id).pages.route], [hand.id, "目标/日语/计划"]);
});

test("a property of the goal's file is read among its properties only, whatever the file's line ends", () => {
  // Written on another system: a byte-order mark, and CRLF line ends.
  const far = readGoal("\uFEFF---\r\nzirma-goal: gabc\r\ncreated: \"2026-11-02T09:30\"\r\ntidy: Off\r\n---\r\nLearn it\r\n");
  assert.deepEqual([far.id, far.created, far.tidy, far.sentence], ["gabc", "2026-11-02", false, "Learn it"]);
  // A line of the user's own words that looks like a property is their words.
  const words = readGoal("---\nzirma-goal: gabc\n---\nLearn it\n\n## Why\n\ncreated: 2020-01-01\ntidy: off\n");
  assert.deepEqual([words.created, words.tidy, words.why], [null, true, "created: 2020-01-01\ntidy: off"]);
  assert.equal(readGoal("---\ncreated: someday\n---\nx\n").created, null);

  // So a folder is not taken for an old one by a line of its page: the folders nobody placed stand oldest first.
  const { op, goals, write, index } = setup("en");
  op("goal.create", { name: "Made here" });
  write("Goals/By hand/Goal", "Learn it\n\ncreated: 2020-01-01 was when I first tried\n");
  index();
  assert.deepEqual(goals().map((goal) => goal.name), ["Made here", "By hand"]);
});
