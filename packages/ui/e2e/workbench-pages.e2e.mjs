/** A thing's desks as pages of its folder (docs/design/desk.md §17.7, §17.8). Three desks kept in this browser from before
 * are shown at once and written into the folder, also when the connection is lost half way and the window loaded again:
 * three, each with all it had. A computer that never had them open lists the same ones, in the same order, and opens
 * one on what was put on it. What one does to them the other shows; what is done without a connection is there once
 * it is back. No list of pages has them.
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
  zh: { folder: "目标/学机器学习", name: "学机器学习", bench: "工作台", pages: ["反向传播", "梯度检查", "分类器"], desks: ["推一遍: 反向传播", "做一个分类器", "旧的一张"], next: "从第三行接着推", renamed: "分类器第二版", fresh: "读论文", offline: "没网时开的", unnamed: "桌面" },
  en: { folder: "Goals/Learn ML", name: "Learn ML", bench: "Workbench", pages: ["Backprop", "Gradient check", "Classifier"], desks: ["Derive: backprop", "Build a classifier", "An old one"], next: "Go on from line three", renamed: "Classifier, again", fresh: "Read papers", offline: "Made with no connection", unnamed: "Desk" },
};

const until = async (is, message) => {
  const end = Date.now() + 8000;
  while (!(await is())) { assert.ok(Date.now() < end, typeof message === "function" ? await message() : message); await new Promise((resolve) => setTimeout(resolve, 40)); }
};

for (const [locale, width, colorScheme] of [["zh", 1280, "light"], ["en", 1100, "dark"]]) {
  test(`Desks are pages of the folder (${locale}, ${width}px): taken over from this browser across a lost connection, the same on another computer`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "workbench-pages");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
    const { home, base, op } = await serve({ modules: [todoModule, notes, goals] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const thing = (await op("goal.create", { name: w.name, template: "blank" })).id;
    const page = (n) => `${w.folder}/${w.pages[n]}`;
    for (const title of w.pages) await op("note.create", { parent: w.folder, title, body: `${title}\n` });
    const benchDir = join(root, w.folder, w.bench);
    const files = () => (existsSync(benchDir) ? readdirSync(benchDir).filter((name) => name.endsWith(".md")).map((name) => name.slice(0, -3)).sort() : []);
    const file = (name) => readFileSync(join(benchDir, `${name}.md`), "utf8");

    /** A computer: its own browser storage, `kept` in it from before. */
    const computer = async (kept = {}) => {
      const context = await browser.newContext({ viewport: { width, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme });
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
      await context.addInitScript((all) => { for (const [key, value] of Object.entries(all)) if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value)); }, kept);
      const tab = await context.newPage();
      tab.setDefaultTimeout(6000);
      const broke = [];
      tab.on("pageerror", (error) => broke.push(error.message));
      const names = () => tab.locator(".gl-drow .gl-place[data-place=desk] .gl-two > span:first-child").allTextContents();
      const sheets = () => tab.evaluate(() => [...document.querySelectorAll(".dk-sheet")].filter((one) => one.getClientRects().length)
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((one) => one.querySelector(".nt-title")?.value ?? null));
      const desk = (name) => tab.locator(".gl-drow .gl-place[data-place=desk]", { hasText: name });
      return {
        context, tab, broke, names, desk,
        lists: (wanted, message) => until(async () => JSON.stringify(await names()) === JSON.stringify(wanted), async () => `${message}: ${JSON.stringify(await names())}`),
        shows: (wanted, message) => until(async () => JSON.stringify(await sheets()) === JSON.stringify(wanted), async () => `${message}: ${JSON.stringify(await sheets())}`),
        shot: async (name) => { if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `workbench-pages-${locale}-${name}.png`) }); },
      };
    };

    // Three desks as this browser kept them before: one with no name and two pages out, one with one page, and one put
    // away. The archived one had a page the first two never had out.
    const layout = (main, beside = null, more = {}) => ({ main, beside, use: "main", near: {}, links: [], talks: [], ...more });
    const old = {
      [`zirma.desks.v1.${thing}`]: { rows: [
        { id: "first", name: w.desks[0], next: w.next, archived: false },
        { id: "4f1c-9a", name: w.desks[1], next: "", archived: false },
        { id: "4f1c-9b", name: w.desks[2], next: "", archived: true },
      ], tabs: ["4f1c-9a", "first"], last: "first", folded: [] },
      [`zirma.desk.${thing}/first`]: layout(page(0), page(1), { links: ["https://course.example.edu/lecture-9"], talks: ["c0nv"] }),
      [`zirma.desk.${thing}/4f1c-9a`]: layout(page(2)),
      [`zirma.desk.${thing}/4f1c-9b`]: layout(page(1), null, { beforeMain: [page(0)] }),
      [`zirma.desk-split.${thing}/first`]: 0.6,
    };
    const a = await computer(old);
    // The first is made and its answer is lost; nothing after it goes through.
    let calls = 0, cut = true;
    await a.context.route("**/api/ops/goal.bench_make", async (route) => {
      if (!cut) return route.continue();
      if (++calls === 1) await route.fetch();
      return route.abort();
    });
    await a.tab.goto(`${base}/#p=goal.home&item=${thing}/d/first`);
    await a.shows([w.pages[0], w.pages[1]], "an address from before leads to its desk, as it was left");
    await a.lists(w.desks.slice(0, 2), "both open desks, before any is written");
    await until(() => files().length === 1 && calls >= 3, () => `one written: ${files()}; ${calls} calls`);
    cut = false;
    await a.tab.reload();
    await until(() => files().length === 3, () => `three written: ${files()}`);
    await a.shows([w.pages[0], w.pages[1]], "loaded again");
    await a.lists(w.desks.slice(0, 2), "loaded again");
    assert.deepEqual(await a.tab.locator(".gl-tab > button:first-child").allTextContents(), [w.desks[1], w.desks[0]], "the tabs in their own order");
    const derive = w.desks[0].replace(":", "");
    assert.deepEqual(files(), [derive, w.desks[1], w.desks[2]].sort());
    const rows = file(derive).split("\n").filter((line) => line.startsWith("- "));
    assert.deepEqual(rows, [`- ${page(0)}.md`, `- ${page(1)}.md`, "- https://course.example.edu/lecture-9", "- zirma://chat/c0nv"]);
    assert.match(file(derive), new RegExp(`\nnext: ${w.next}\n`));
    assert.match(file(w.desks[2]), /\narchived: "?yes"?\n/);
    assert.deepEqual(file(w.desks[2]).split("\n").filter((line) => line.startsWith("- ")), [`- ${page(1)}.md`, `- ${page(0)}.md`]);
    await a.shot("taken-over");

    // Another computer, with nothing of these desks in it: the same list, and a desk opens on what was put on it.
    const b = await computer();
    await b.tab.goto(`${base}/#p=goal.home&item=${thing}`);
    await b.lists(w.desks.slice(0, 2), "on another computer");
    assert.equal(await b.tab.locator(".gl-archive").count(), 1, "and the one put away");
    const listed = await b.tab.locator(".hm-block[data-block=notes] .hm-name").allTextContents();
    assert.deepEqual(listed.sort(), [...w.pages].sort(), "none of them is one of the folder's notes");
    await b.desk(w.desks[0]).click();
    await b.shows([w.pages[0]], "the first thing put on it");
    await until(async () => (await b.tab.evaluate(() => decodeURIComponent(location.hash))).endsWith(`/p/${w.pages[0]}`), "and the address says so");
    await b.shot("another-computer");

    // What one does, the other shows.
    await b.tab.locator(".gl-tabs .gl-create").click();
    await b.tab.locator(".gl-name input").fill(w.fresh);
    await b.tab.locator(".gl-name input").press("Enter");
    await a.lists([...w.desks.slice(0, 2), w.fresh], "made on the other computer");
    await a.tab.locator(".gl-drow", { hasText: w.desks[1] }).locator(".gl-manage").click();
    await a.tab.locator(".gl-options button").first().click();
    await a.tab.locator(".gl-name input").fill(w.renamed);
    await a.tab.locator(".gl-name input").press("Enter");
    await b.lists([w.desks[0], w.renamed, w.fresh], "renamed on the first");
    assert.ok(files().includes(w.renamed) && !files().includes(w.desks[1]), files().join());

    // Without a connection: there at once, in the folder once it is back, and one page on it.
    await a.context.setOffline(true);
    await a.tab.locator(".gl-tabs .gl-create").click();
    await a.tab.locator(".gl-name input").fill(w.offline);
    await a.tab.locator(".gl-name input").press("Enter");
    await a.lists([w.desks[0], w.renamed, w.fresh, w.offline], "made with no connection");
    await a.context.setOffline(false);
    await until(() => files().includes(w.offline), () => `sent once it is back: ${files()}`);
    await b.lists([w.desks[0], w.renamed, w.fresh, w.offline], "and on the other computer");
    assert.equal(files().length, 5);
    assert.deepEqual(a.broke, []);
    assert.deepEqual(b.broke, []);
  });
}
