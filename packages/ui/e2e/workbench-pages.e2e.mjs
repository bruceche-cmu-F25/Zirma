/** A theme's workbenches are pages of its folder (docs/design/desk.md §17.7): kept while the connection is lost half way
 * and the window loaded again, there is still one of each, on its two. Another computer has the same ones in the same
 * order. What one does the other shows; what is done without a connection is there once it is back. No list of pages has
 * the workbenches.
 * A real home node on a throwaway world. Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createNotesModule } from "@zirma/module-notes";
import { listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: { folder: "目标/学机器学习", name: "学机器学习", bench: "工作台", pages: ["反向传播", "梯度检查", "分类器"], desks: ["推一遍: 反向传播", "做一个分类器"], renamed: "分类器第二版", fresh: "读论文", offline: "没网时开的", overview: "总览", last: "上次", rename: "改名", beside: "放在旁边" },
  en: { folder: "Goals/Learn ML", name: "Learn ML", bench: "Workbench", pages: ["Backprop", "Gradient check", "Classifier"], desks: ["Derive: backprop", "Build a classifier"], renamed: "Classifier, again", fresh: "Read papers", offline: "Made with no connection", overview: "Overview", last: "Last time", rename: "Rename", beside: "Put beside" },
};

const until = async (is, message) => {
  const end = Date.now() + 8000;
  while (!(await is())) { assert.ok(Date.now() < end, typeof message === "function" ? await message() : message); await new Promise((resolve) => setTimeout(resolve, 40)); }
};

for (const [locale, width, colorScheme] of [["zh", 1280, "light"], ["en", 1100, "dark"]]) {
  test(`Workbenches in the folder (${locale}, ${width}px): made once across a lost connection, and the same on another computer`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "workbench-pages");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
    const { home, base, op } = await serve({ modules: [todoModule, notes, goals] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const thing = (await op("goal.create", { name: w.name })).id;
    const page = (n) => `${w.folder}/${w.pages[n]}`;
    for (const title of w.pages) await op("note.create", { parent: w.folder, title, body: `${title}\n` });
    const benchDir = join(root, w.folder, w.bench);
    const files = () => (existsSync(benchDir) ? readdirSync(benchDir).filter((name) => name.endsWith(".md")).map((name) => name.slice(0, -3)).sort() : []);
    const file = (name) => readFileSync(join(benchDir, `${name}.md`), "utf8");

    /** A computer: its own browser storage. */
    const computer = async () => {
      const context = await browser.newContext({ viewport: { width, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme });
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
      const tab = await context.newPage();
      tab.setDefaultTimeout(6000);
      const broke = [];
      tab.on("pageerror", (error) => broke.push(error.message));
      /** The workbenches there are: the pictures on the overview, 「上次」 aside. */
      const names = async () => (await tab.locator(".ov-card-main").evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")))).filter((one) => one !== w.last);
      const sheets = () => tab.evaluate(() => [...document.querySelectorAll(".dk-sheet")].filter((one) => one.getClientRects().length)
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((one) => one.querySelector(".nt-title")?.value ?? null));
      const picture = (name) => tab.locator(".ov-card", { has: tab.locator(`[aria-label="${name}"]`) });
      return {
        context, tab, broke, names, picture,
        /** To the overview, and what it has. */
        over: async () => { await tab.locator(".gl-nav button", { hasText: w.overview }).first().click(); await tab.locator(".ov").waitFor(); },
        lists: (wanted, message) => until(async () => JSON.stringify(await names()) === JSON.stringify(wanted), async () => `${message}: ${JSON.stringify(await names())}`),
        shows: (wanted, message) => until(async () => JSON.stringify(await sheets()) === JSON.stringify(wanted), async () => `${message}: ${JSON.stringify(await sheets())}`),
        shot: async (name) => { if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `workbench-pages-${locale}-${name}.png`) }); },
      };
    };

    const two = async (on, first, second) => {
      await on.tab.locator(".gl-tree .nt-node-main", { hasText: w.pages[first] }).click();
      await on.shows([w.pages[first]], "pressed, it fills");
      await on.tab.locator(".gl-tree .nt-node", { hasText: w.pages[second] }).click({ button: "right" });
      await on.tab.locator("[role=menuitem]", { hasText: w.beside }).click();
      await on.shows([w.pages[first], w.pages[second]], "the two");
    };
    const keep = async (on, name) => {
      await on.tab.locator(".gl-top-keep").click();
      await on.tab.locator(".gl-naming").fill(name);
      await on.tab.locator(".gl-naming").press("Enter");
      await on.tab.locator(".gl-top-bench", { hasText: name }).waitFor();
      await on.over();
    };
    const a = await computer();
    await a.tab.goto(`${base}/#p=goal.home&item=${thing}`);
    await a.tab.locator(".ov").waitFor();
    // The first is made and its answer is lost; nothing after it goes through.
    let calls = 0, cut = true;
    await a.context.route("**/api/ops/goal.bench_make", async (route) => {
      if (!cut) return route.continue();
      if (++calls === 1) await route.fetch();
      return route.abort();
    });
    await two(a, 0, 1);
    await keep(a, w.desks[0]);
    await two(a, 2, 0);
    await keep(a, w.desks[1]);
    await a.lists(w.desks, "both, before the second is written");
    await until(() => files().length === 1 && calls >= 3, () => `one written: ${files()}; ${calls} calls`);
    cut = false;
    await a.tab.reload();
    await until(() => files().length === 2, () => `both written: ${files()}`);
    await a.lists(w.desks, "loaded again");
    const derive = w.desks[0].replace(":", "");
    assert.deepEqual(files(), [derive, w.desks[1]].sort());
    const rows = (name) => file(name).split("\n").filter((line) => line.startsWith("- "));
    assert.deepEqual([rows(derive), rows(w.desks[1])], [[`- ${page(0)}.md`, `- ${page(1)}.md`], [`- ${page(2)}.md`, `- ${page(0)}.md`]]);
    await a.shot("kept");

    // Another computer, with nothing of these in it: the same ones, and one opens on its two.
    const b = await computer();
    await b.tab.goto(`${base}/#p=goal.home&item=${thing}`);
    await b.lists(w.desks, "on another computer");
    assert.deepEqual((await b.tab.locator(".gl-tree .nt-node-main").allTextContents()).map((one) => one.trim()).sort(), [...w.pages].sort(), "none of them is one of the folder's notes");
    await b.picture(w.desks[0]).locator(".ov-card-main").click();
    await b.shows([w.pages[0], w.pages[1]], "its two");
    await b.shot("another-computer");
    await b.over();

    // What one does, the other shows.
    await two(b, 2, 1);
    await keep(b, w.fresh);
    await a.lists([...w.desks, w.fresh], "made on the other computer");
    await a.picture(w.desks[1]).click({ button: "right" });
    await a.tab.locator(".gl-menu [role=menuitem]", { hasText: w.rename }).click();
    await a.tab.locator(".gl-naming").fill(w.renamed);
    await a.tab.locator(".gl-naming").press("Enter");
    await b.lists([w.desks[0], w.renamed, w.fresh], "renamed on the first");
    assert.ok(files().includes(w.renamed) && !files().includes(w.desks[1]), files().join());

    // Without a connection: there at once, in the folder once it is back.
    await two(a, 1, 2);
    await a.context.setOffline(true);
    await keep(a, w.offline);
    await a.lists([w.desks[0], w.renamed, w.fresh, w.offline], "made with no connection");
    await a.context.setOffline(false);
    await until(() => files().includes(w.offline), () => `sent once it is back: ${files()}`);
    await b.lists([w.desks[0], w.renamed, w.fresh, w.offline], "and on the other computer");
    assert.equal(files().length, 4);
    assert.deepEqual(a.broke, []);
    assert.deepEqual(b.broke, []);
  });
}
