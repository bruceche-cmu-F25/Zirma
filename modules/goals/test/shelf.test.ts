/** The shelf of long-term things (docs/design/desk.md §17.1): a folder's colour, the groups it can stand in, and what
 * putting it away stops and leaves. Every library is a temporary folder of made-up goals. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, createAutomation, deleteAutomation, listAutomations, openWorld, updateAutomation, type World } from "@zirma/core";
import { invokeOp, runQuery } from "@zirma/module-kit";
import { createNotesModule, createPage, savePage } from "@zirma/module-notes";
import { createGoalsModule, GOAL_HUES, indexGoals, type GoalDetail, type GoalsKept, type GoalsSnapshot } from "../src/index.ts";

function setup(locale: "zh" | "en" = "zh") {
  const root = mkdtempSync(join(tmpdir(), "zirma-goal-shelf-test-"));
  const notes = createNotesModule({ defaultRoot: root });
  const module = createGoalsModule({ notes });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  const { library, id: libraryId } = notes.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [notes, module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const snapshot = () => module.snapshot!(world) as GoalsSnapshot;
  const detail = (id: string) => runQuery([module], world, "goal.detail", { id }) as GoalDetail;
  const file = (path: string) => readFileSync(join(root, `${path}.md`), "utf8");
  /** A file put in the folder from outside (another app), read at the next look. */
  const drop = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, `${path}.md`), text); };
  /** The user writes a page of theirs: made if it is not there, saved over what it says if it is. */
  const write = (page: string, text: string) => {
    const read = library.read(page);
    if (!read) createPage(world, library, { parent: page.slice(0, page.lastIndexOf("/")), title: page.slice(page.lastIndexOf("/") + 1), text });
    else assert.ok(savePage(world, library, libraryId, { library: libraryId, id: page, base: read.fp, text }).ok);
  };
  return { root, world, notes, module, library, op, snapshot, detail, file, drop, write, index: () => indexGoals(world, notes) };
}

test("a folder has a colour of its own, and may be put away; both are said in its file", () => {
  const { op, snapshot, detail, file, drop, index } = setup();
  const ids = GOAL_HUES.map((_, n) => op("goal.create", { name: `第 ${n + 1} 件` }).id as string);
  // Each new folder takes a colour no folder has yet; the eighth, the one fewest have.
  assert.deepEqual(snapshot().goals.map((goal) => goal.hue), [...GOAL_HUES]);
  assert.match(file("目标/第 2 件/目标"), /\ncolor: green\n---\n/);
  assert.equal(detail(op("goal.create", { name: "第 8 件" }).id as string).hue, "blue");
  assert.ok(snapshot().goals.every((goal) => goal.state === "active"));

  // Another colour; put away, and back.
  op("goal.update", { id: ids[1], hue: "pink" });
  assert.deepEqual(op("goal.archive", { id: ids[1] }), { stopped: 0 });
  assert.match(file("目标/第 2 件/目标"), /\ncolor: pink\nstate: archived\n---\n/);
  assert.deepEqual([detail(ids[1]).state, detail(ids[1]).hue], ["archived", "pink"]);
  assert.deepEqual(snapshot().goals.filter((goal) => goal.state !== "active").map((goal) => goal.id), [ids[1]]);
  assert.deepEqual(op("goal.unarchive", { id: ids[1] }), { started: 0 });
  assert.doesNotMatch(file("目标/第 2 件/目标"), /state:/, "on the shelf is what a file that says nothing means");
  assert.equal(detail(ids[1]).state, "active");
  assert.throws(() => op("goal.archive", { id: "gnone" }), { name: "Refused", code: "missing" });

  // What a file said before v0.11, set down or finished, is put away, and the file stays as it is until it is put back.
  // Anything else reads as nothing said.
  drop("目标/手写的/目标", "---\nstate: Paused\ncolor: teal\n---\n每周跑三次\n");
  drop("目标/做完的/目标", "---\nstate: done\n---\n一句话\n");
  drop("目标/乱写的/目标", "---\nstate: someday\ncolor: chartreuse\n---\n一句话\n");
  index();
  const named = (name: string) => snapshot().goals.find((goal) => goal.name === name)!;
  assert.deepEqual([named("手写的").state, named("手写的").hue, named("做完的").state], ["archived", "teal", "archived"]);
  assert.match(file("目标/手写的/目标"), /state: Paused/);
  op("goal.unarchive", { id: named("手写的").id });
  assert.doesNotMatch(file("目标/手写的/目标"), /state:/);
  const odd = named("乱写的");
  assert.equal(odd.state, "active");
  assert.ok((GOAL_HUES as readonly string[]).includes(odd.hue), "a colour that stays with it");
  index();
  assert.equal(named("乱写的").hue, odd.hue);
});

test("groups: a name the user gave, said in the files of the folders in it; its place and an empty one are kept apart", () => {
  const { op, snapshot, file, drop, index } = setup();
  const [a, b, c] = ["甲", "乙", "丙"].map((name) => op("goal.create", { name }).id as string);
  const inGroups = () => Object.fromEntries(snapshot().goals.map((goal) => [goal.name, goal.group]));
  assert.deepEqual(snapshot().groups, []);

  // Made empty, it is there; asked twice, it is one. A folder dragged to it says so in its file.
  assert.deepEqual(op("goal.group_make", { name: "  在 学 " }), { name: "在 学" });
  op("goal.group_make", { name: "在 学" });
  op("goal.group_make", { name: "在做" });
  assert.deepEqual(snapshot().groups, ["在 学", "在做"]);
  assert.throws(() => op("goal.group_make", { name: "  " }), { name: "Refused", code: "invalid" });
  op("goal.place", { ids: [b, c, a], into: { id: b, group: "在 学" } });
  op("goal.place", { ids: [b, c, a], into: { id: c, group: "在 学" } });
  op("goal.place", { ids: [b, c, a], into: { id: a, group: "在做" } });
  assert.match(file("目标/乙/目标"), /\ngroup: 在 学\n/);
  assert.deepEqual([inGroups(), snapshot().goals.map((goal) => goal.name)], [{ 甲: "在做", 乙: "在 学", 丙: "在 学" }, ["乙", "丙", "甲"]]);

  // Another name goes for all in it, one put away too; not one that is taken. A name a file cannot say plainly is quoted.
  op("goal.archive", { id: c });
  assert.deepEqual(op("goal.group_rename", { name: "在 学", to: "学: \"慢慢\" 来" }), { name: "学: \"慢慢\" 来" });
  assert.deepEqual([snapshot().groups, inGroups()], [["学: \"慢慢\" 来", "在做"], { 甲: "在做", 乙: "学: \"慢慢\" 来", 丙: "学: \"慢慢\" 来" }]);
  assert.throws(() => op("goal.group_rename", { name: "在做", to: "学: \"慢慢\" 来" }), { name: "Refused", code: "invalid" });
  assert.throws(() => op("goal.group_rename", { name: "没有", to: "有" }), { name: "Refused", code: "missing" });
  op("goal.group_order", { names: ["在做"] });
  assert.deepEqual(snapshot().groups, ["学: \"慢慢\" 来", "在做"], "one named alone stays where it is");
  op("goal.group_order", { names: ["在做", "学: \"慢慢\" 来", "没有"] });
  assert.deepEqual(snapshot().groups, ["在做", "学: \"慢慢\" 来"]);

  // Let go: its folders are in none. What it answers makes it again as it was.
  const gone = op("goal.group_remove", { name: "学: \"慢慢\" 来" }) as { at: number; goals: string[] };
  assert.deepEqual([gone, inGroups(), snapshot().groups], [{ at: 1, goals: [b, c] }, { 甲: "在做", 乙: null, 丙: null }, ["在做"]]);
  assert.doesNotMatch(file("目标/乙/目标"), /group:/);
  op("goal.group_make", { name: "学", ...gone, at: 0 });
  assert.deepEqual([snapshot().groups, inGroups()], [["学", "在做"], { 甲: "在做", 乙: "学", 丙: "学" }]);

  // A new folder may be made in one. One a file names by itself, as a folder brought from elsewhere does, comes last, and
  // is not there for a folder put away.
  op("goal.create", { name: "丁", group: "在做" });
  assert.equal(inGroups().丁, "在做");
  drop("目标/别处来的/目标", "---\ngroup: 以后\n---\n一句话\n");
  drop("目标/收起的/目标", "---\ngroup: 从前\nstate: archived\n---\n一句话\n");
  index();
  assert.deepEqual(snapshot().groups, ["学", "在做", "以后"]);
});

test("put away and back, a folder has the group, the workbenches and the place it had, and the automations stopped with it go on", () => {
  const { op, snapshot, world } = setup();
  const [a, b, c] = ["甲", "乙", "丙"].map((name) => op("goal.create", { name }).id as string);
  op("goal.place", { ids: [a, b, c], into: { id: b, group: "在学" } });
  op("goal.bench_make", { id: b, bench: "b1", name: "推导", items: [{ kind: "page", page: "目标/乙/计划" }, { kind: "web", url: "https://example.com/" }] });
  const every = { at: "09:00", days: [1, 2, 3, 4, 5, 6, 7] };
  const [on, off, other] = ["找课", "提醒", "浇花"].map((name) => createAutomation(world, { name, goal: name, schedule: every }).id);
  updateAutomation(world, off, { enabled: false });
  for (const id of [on, off]) op("goal.attach", { id: b, part: `automation:${id}` });
  const running = () => listAutomations(world).filter((one) => one.enabled).map((one) => one.id).sort();
  const before = snapshot();

  // Only what runs on its goal stops, and it says how many; asked twice, nothing more does.
  assert.deepEqual(op("goal.archive", { id: b }), { stopped: 1 });
  assert.deepEqual(running(), [other]);
  assert.deepEqual(op("goal.archive", { id: b }), { stopped: 0 });
  // Meanwhile the others are dragged about: its place among them is kept.
  op("goal.place", { ids: [c, a] });
  assert.deepEqual(snapshot().goals.map((goal) => goal.name), ["丙", "乙", "甲"]);
  op("goal.place", { ids: [a, c] });

  assert.deepEqual(op("goal.unarchive", { id: b }), { started: 1 });
  assert.deepEqual(running(), [on, other].sort(), "the one the user had turned off stays off");
  assert.deepEqual(snapshot(), before);

  // One turned on again by hand, and one deleted, while it was away: nothing to start.
  op("goal.archive", { id: b });
  updateAutomation(world, on, { enabled: true });
  assert.deepEqual(op("goal.unarchive", { id: b }), { started: 0 });
  op("goal.archive", { id: b });
  deleteAutomation(world, on);
  assert.deepEqual(op("goal.unarchive", { id: b }), { started: 0 });
});

test("put back, only what is still on its goal goes on; a folder that came back by its file alone has its automations again", async () => {
  const { op, world, module, file, write, snapshot } = setup();
  const [a, b] = ["甲", "乙"].map((name) => op("goal.create", { name }).id as string);
  const every = { at: "09:00", days: [1, 2, 3, 4, 5, 6, 7] };
  const [stays, moved, off] = ["找课", "提醒", "浇花"].map((name) => createAutomation(world, { name, goal: name, schedule: every }).id);
  for (const id of [stays, moved, off]) op("goal.attach", { id: a, part: `automation:${id}` });
  const running = () => listAutomations(world).filter((one) => one.enabled).map((one) => one.id).sort();
  op("goal.archive", { id: a });
  op("goal.detach", { part: `automation:${off}` });
  op("goal.attach", { id: b, part: `automation:${moved}` });
  op("goal.archive", { id: b });
  assert.deepEqual([op("goal.unarchive", { id: a }), running()], [{ started: 1 }, [stays]], "the other's folder is still put away, and the last is on no goal");

  op("goal.archive", { id: a });
  write("目标/甲/目标", file("目标/甲/目标").replace("state: archived\n", ""));
  await module.sync!.run(world, {}, AbortSignal.timeout(1000));
  assert.deepEqual([snapshot().goals.find((goal) => goal.id === a)!.state, running()], ["active", [stays]]);
  // The user turns it off: nothing remembered from before turns it on again.
  updateAutomation(world, stays, { enabled: false });
  await module.sync!.run(world, {}, AbortSignal.timeout(1000));
  op("goal.archive", { id: a });
  assert.deepEqual([op("goal.unarchive", { id: a }), running()], [{ started: 0 }, []]);
});

test("a group only a file names stays when its last folder is dragged out; made again, it passes over a folder deleted since", () => {
  const { op, snapshot, drop, index } = setup();
  const a = op("goal.create", { name: "甲" }).id as string;
  drop("目标/带来的/目标", "---\ngroup: 从前\n---\n一句话\n");
  index();
  const brought = snapshot().goals.find((goal) => goal.name === "带来的")!.id;
  op("goal.place", { ids: [a, brought], into: { id: brought, group: null } });
  assert.deepEqual(snapshot().groups, ["从前"]);
  assert.deepEqual(op("goal.group_make", { name: "在学", goals: ["gnone", a] }), { name: "在学" });
  assert.equal(snapshot().goals.find((goal) => goal.id === a)!.group, "在学");
});

test("what every goal has from elsewhere is read in one go, for the search", () => {
  const { op, world, module } = setup();
  const [a, b] = ["甲", "乙"].map((name) => op("goal.create", { name }).id as string);
  op("goal.list_add", { id: a, list: "kept", items: [{ kind: "web", url: "https://example.com/course" }] });
  const kept = runQuery([module], world, "goal.kept", {}) as GoalsKept;
  assert.deepEqual([kept[a].map((one) => one.kind === "web" && one.url), kept[b]], [["https://example.com/course"], []]);
});

test("The folders stand in the order the user put them in: placed ones first, the rest after, the oldest first", () => {
  const { op, snapshot, index } = setup();
  const order = () => snapshot().goals.map((goal) => goal.name);
  const a = op("goal.create", { name: "甲" }).id as string;
  const b = op("goal.create", { name: "乙" }).id as string;
  const c = op("goal.create", { name: "丙" }).id as string;
  assert.deepEqual(order(), ["丙", "乙", "甲"], "never placed: by the day they were made, then by name");
  assert.deepEqual(op("goal.place", { ids: [c, a, b] }), { ok: true });
  assert.deepEqual(order(), ["丙", "甲", "乙"]);
  // One made afterwards comes after the placed ones. Those a list leaves out stay where they are, and the ones it has
  // take each other's places.
  const d = op("goal.create", { name: "丁" }).id as string;
  assert.deepEqual(order(), ["丙", "甲", "乙", "丁"]);
  op("goal.place", { ids: [d, "no-such-goal", d] });
  assert.deepEqual(order(), ["丙", "甲", "乙", "丁"]);
  op("goal.place", { ids: [d, c, b] });
  assert.deepEqual(order(), ["丁", "甲", "丙", "乙"]);
  // The order is the user's and in no file: reading the folders again leaves it.
  index();
  assert.deepEqual(order(), ["丁", "甲", "丙", "乙"]);
});
