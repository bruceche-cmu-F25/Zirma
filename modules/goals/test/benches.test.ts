/** A thing's workbenches as pages under its cover (docs/design/desk.md §17.7): made, renamed, archived, ordered and added
 * to; read back from the files alone, whatever another app did to them; and kept out of what lists the thing's pages.
 * Every library is a temporary folder of made-up goals. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import { invokeOp, Refused, runQuery } from "@zirma/module-kit";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { createGoalsModule, deskOf, indexGoals, type BenchItem, type GoalBench, type GoalRecent, type GoalsSnapshot } from "../src/index.ts";

function setup(locale: "zh" | "en" = "zh") {
  const root = mkdtempSync(join(tmpdir(), "zirma-goal-benches-test-"));
  const notes = createNotesModule({ defaultRoot: root });
  const module = createGoalsModule({ notes });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  const { library } = notes.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [notes, module], { op: name, requestId: `r${++n}`, input }).result as { id: string; benches: GoalBench[] };
  const goal = op("goal.create", { name: "学机器学习" }).id;
  const folder = locale === "zh" ? "目标/学机器学习" : "Goals/学机器学习";
  const benches = () => (module.snapshot!(world) as GoalsSnapshot).goals.find((one) => one.id === goal)!.benches;
  return {
    root, world, notes, module, library, op, goal, folder, benches,
    names: () => benches().map((bench) => bench.name),
    items: (bench: string) => (runQuery([module], world, "goal.bench", { id: goal, bench }) as { items: BenchItem[] }).items,
    path: (page: string) => join(root, `${page}.md`),
    file: (page: string) => readFileSync(join(root, `${page}.md`), "utf8"),
    page: (title: string) => { op("note.create", { parent: folder, title }); return `${folder}/${title}`; },
    index: () => indexGoals(world, notes),
  };
}

test("a bench is a page under the cover: what is on it, its line and its place are in the files, and nowhere else", () => {
  const { op, goal, folder, benches, items, file, page, world, index } = setup();
  const notePage = page("反向传播");
  const on: BenchItem[] = [{ kind: "page", page: notePage }, { kind: "web", url: "https://course.example.edu/lecture-9?a=1#p" }, { kind: "chat", id: "8f2c" }];
  const made = op("goal.bench_make", { id: goal, bench: "b1", name: "推一遍反向传播", next: "从第三行接着推", items: on });
  assert.deepEqual(made.benches, [{ id: "b1", name: "推一遍反向传播", next: "从第三行接着推", archived: false, parent: null, page: `${folder}/工作台/推一遍反向传播` }]);
  assert.match(file(`${folder}/工作台/推一遍反向传播`), /^---\nzirma-bench: b1\ncreated: \d{4}-\d\d-\d\d\nnext: 从第三行接着推\n---\n```zirma\nwidget: links\n- 目标\/学机器学习\/反向传播\.md\n- https:\/\/course\.example\.edu\/lecture-9\?a=1#p\n- zirma:\/\/chat\/8f2c\n```\n$/);
  assert.match(file(`${folder}/工作台`), /^---\n(?:.*\n)*?benches: b1\n---\n```zirma\nwidget: todos/);
  assert.deepEqual(items("b1"), on);
  // The index thrown away and built again from the files says the same.
  world.db.prepare("DELETE FROM goal_goals").run();
  index();
  assert.deepEqual(benches(), made.benches);
  // Asked again after an answer that never arrived: still one.
  assert.deepEqual(op("goal.bench_make", { id: goal, bench: "b1", name: "推一遍反向传播", items: on }).benches, made.benches);
});

test("two of a name, a name no file can have, one with quotes, and none: each shows as the user wrote it", () => {
  const { op, goal, folder, names, benches } = setup();
  const said = ["同名", "同名", "A/B: 对照?", "说「\"好\"」\\n", "???", ""];
  said.forEach((name, at) => op("goal.bench_make", { id: goal, bench: `b${at}`, name, next: `"${name}" \\` }));
  assert.deepEqual(names(), ["同名", "同名", "A/B: 对照?", "说「\"好\"」\\n", "???", "桌面"]);
  assert.deepEqual(benches().map((bench) => bench.next), said.map((name) => `"${name}" \\`));
  assert.equal(new Set(benches().map((bench) => bench.page)).size, said.length);
  assert.equal(benches()[1].page, `${folder}/工作台/同名 2`);
  // Given the name its page has already, or one like it: the page is not moved about for nothing.
  op("goal.bench_change", { id: goal, bench: "b1", name: "同名 2" });
  assert.deepEqual([names()[1], benches()[1].page], ["同名 2", `${folder}/工作台/同名 2`]);
  op("goal.bench_change", { id: goal, bench: "b1", name: "同名" });
  assert.deepEqual([names()[1], benches()[1].page], ["同名", `${folder}/工作台/同名 2`]);
});

test("renamed, archived and put in order: the id and what is on it stay", () => {
  const { op, goal, folder, names, benches, items, root } = setup("en");
  for (const [id, name] of [["a", "One"], ["b", "Two"], ["c", "Three"]]) op("goal.bench_make", { id: goal, bench: id, name, items: [{ kind: "chat", id: `talk-${id}` }] });
  assert.deepEqual(op("goal.bench_order", { id: goal, benches: ["c", "nobody", "a"] }).benches.map((bench) => bench.id), ["c", "a", "b"]);
  op("goal.bench_change", { id: goal, bench: "a", name: "one", next: "read   it", archived: true });
  assert.deepEqual(benches()[1], { id: "a", name: "one", next: "read   it", archived: true, parent: null, page: `${folder}/Workbench/One` }, "only its capitals changed: the file stays");
  assert.deepEqual(readdirSync(join(root, folder, "Workbench")).sort(), ["One.md", "Three.md", "Two.md"]);
  op("goal.bench_change", { id: goal, bench: "a", archived: false, next: "" });
  assert.deepEqual([benches()[1].archived, benches()[1].next, items("a")], [false, "", [{ kind: "chat", id: "talk-a" }]]);
  // Renamed in the Finder: the file's name is the name, the order holds by the id.
  op("goal.bench_change", { id: goal, bench: "b", name: "Two: again" });
  renameSync(join(root, folder, "Workbench", "Two again.md"), join(root, folder, "Workbench", "Elsewhere.md"));
  op("goal.bench_change", { id: goal, bench: "c", next: "x" });
  assert.deepEqual(names(), ["Three", "one", "Elsewhere"]);
  assert.throws(() => op("goal.bench_change", { id: goal, bench: "gone", name: "x" }), (error: unknown) => error instanceof Refused && error.code === "missing");
});

test("more put on a bench goes after what it holds, once; a copy starts with all of it and goes its own way", () => {
  const { op, goal, folder, items, path, file, page, notes, world } = setup();
  const a = page("甲"), b = page("乙");
  op("goal.bench_make", { id: goal, bench: "one", name: "一", items: [{ kind: "page", page: a }] });
  // Another app adds a word of its own and a row by the page's path in the folder.
  writeFileSync(path(`${folder}/工作台/一`), file(`${folder}/工作台/一`).replace("```\n", "- 乙.md\n```\n\n别动这一行。\n").replace("```zirma\n- 乙.md\n```\n\n别动这一行。\n", "```zirma\n"));
  op("goal.bench_add", { id: goal, bench: "one", items: [{ kind: "page", page: b }, { kind: "web", url: "https://example.org" }, { kind: "web", url: "https://example.org/" }, { kind: "page", page: a }] });
  const text = file(`${folder}/工作台/一`);
  assert.equal(items("one").filter((item) => item.kind === "web").length, 1, text);
  assert.equal(items("one").filter((item) => item.kind === "page" && item.page === a).length, 1, text);
  op("goal.bench_make", { id: goal, bench: "two", name: "一 副本", from: "one" });
  assert.deepEqual(items("two"), items("one"));
  op("goal.bench_add", { id: goal, bench: "two", items: [{ kind: "chat", id: "c9" }] });
  assert.equal(items("one").some((item) => item.kind === "chat"), false);
  // A page renamed, and the thing itself renamed: both benches still lead there.
  notes.move(world, { id: a, title: "甲之二" });
  op("goal.update", { id: goal, name: "机器学习" });
  for (const bench of ["one", "two"]) assert.ok(items(bench).some((item) => item.kind === "page" && item.page === "目标/机器学习/甲之二"), JSON.stringify(items(bench)));
  assert.ok(notes.pages(world).some((one) => one.id === "目标/机器学习/甲之二"));
});

test("a bench whose page is in another's folder is under it; one copied in the Finder gets an id of its own; a page of the user's there is a page", () => {
  const { op, goal, folder, benches, path, file, root, index, world, module, library } = setup();
  op("goal.bench_make", { id: goal, bench: "up", name: "上" });
  op("goal.bench_make", { id: goal, bench: "low", name: "下" });
  const bench = join(root, folder, "工作台");
  mkdirSync(join(bench, "上"));
  renameSync(path(`${folder}/工作台/下`), join(bench, "上", "下.md"));
  writeFileSync(join(bench, "上", "下 copy.md"), file(`${folder}/工作台/上/下`));
  writeFileSync(join(bench, "随手.md"), "我自己的一页\n");
  index();
  const [up, low, copy, ...more] = benches();
  assert.deepEqual([up.id, up.parent, low.id, low.parent, low.page], ["up", null, "low", "up", `${folder}/工作台/上/下`]);
  assert.deepEqual([copy.name, copy.parent, more], ["下 copy", "up", []]);
  assert.notEqual(copy.id, "low");
  index();
  assert.equal(benches()[2].id, copy.id, "the id it was given is kept in its page");
  // Read into the notes, the user's page is listed as theirs; the benches are not.
  op("note.create", { parent: folder, title: "笔记" });
  indexLibrary(world, library);
  const recent = (runQuery([module], world, "goal.recent", {}) as GoalRecent[]).map((one) => one.page);
  assert.ok(recent.includes(`${folder}/笔记`) && recent.includes(`${folder}/工作台/随手`), recent.join());
  assert.ok(!recent.some((page) => benches().some((one) => one.page === page)));
});

test("Zirma's view of the desk lists no bench among the pages; a folder whose cover was deleted gets one with the next bench", () => {
  const { op, goal, folder, world, library, page, benches, path } = setup();
  page("笔记");
  op("goal.bench_make", { id: goal, bench: "one", name: "一" });
  assert.deepEqual(deskOf(world, { library }, goal).pages.filter((one) => one.includes("工作台")), []);
  rmSync(path(`${folder}/工作台`));
  op("goal.bench_make", { id: goal, bench: "two", name: "二" });
  assert.ok(existsSync(path(`${folder}/工作台`)));
  assert.deepEqual(benches().map((bench) => bench.id), ["one", "two"]);
});
