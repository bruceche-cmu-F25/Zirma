/** The shelf and its side (docs/design/desk.md §17.1, first half): the search over themes, workbenches, notes and links;
 * every theme, those put away, and the views lately open, gone back to in one press as they were left; the folders in the
 * groups the user makes, dragged from one to another; a folder put away and put back with all it had. In both languages,
 * wide, narrow and dark, on a real home node over a throwaway world with five themes; no model is asked, no site reached.
 * (What a folder looks like and opens on: workbench-shelf.e2e.mjs.)
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createAutomation, listAutomations, updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createLinksModule, listClips } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";
import { untidy } from "./goalWorld.mjs";

const WORDS = {
  zh: {
    root: "目标", cover: "工作台", goalPage: "目标", title: "目标", find: "搜索", all: "全部主题", away: "已归档", recent: "最近", settings: "设置", more: "更多", overview: "总览", beside: "放在旁边",
    names: ["机器学习", "学数据库", "读《城市与人》", "写一篇随笔", "摄影练习"], groups: ["在学", "在做"], fresh: "以后", again: "慢慢来",
    derive: "反向传播的推导", symbols: "符号表", loss: "损失函数笔记", street: "第二章 街道", bench: "推导逻辑回归", link: "从零写神经网络", auto: "每周找一篇新论文",
    archive: "归档", back: "放回去", archived: "「机器学习」归档了，停了 1 个自动任务", returned: "「机器学习」放回去了，1 个自动任务接着做", none: "还没有归档的。",
    newGroup: "新分组", groupName: "分组的名字", rename: "改名", up: "上移", down: "下移", remove: "去掉分组", noGroup: "不分组", moveTo: "移到", removed: "去掉了分组", empty: "把文件夹拖到这里", taken: "已经有",
    book: "写一本小书", make: "新的主题「写一本小书」",
  },
  en: {
    root: "Goals", cover: "Workbench", goalPage: "Goal", title: "Goals", find: "Search", all: "All folders", away: "Archived", recent: "Recent", settings: "Settings", more: "More", overview: "Overview", beside: "Put beside",
    names: ["Machine learning", "Databases", "Reading “Cities and people”", "An essay", "Photography"], groups: ["Learning", "Making"], fresh: "Later", again: "No hurry",
    derive: "Deriving backpropagation", symbols: "Symbols", loss: "Notes on loss functions", street: "Chapter two, streets", bench: "Derive logistic regression", link: "Networks from scratch", auto: "A new paper every week",
    archive: "Archive", back: "Put back", archived: "Archived “Machine learning”; 1 automation stopped", returned: "“Machine learning” is back; 1 automation goes on", none: "Nothing archived yet.",
    newGroup: "New group", groupName: "The group's name", rename: "Rename", up: "Move up", down: "Move down", remove: "Remove the group", noGroup: "No group", moveTo: "Move to", removed: "Removed the group", empty: "Drag a folder here", taken: "already",
    book: "Write a small book", make: "New folder “Write a small book”",
  },
};
const SITE = "https://course.example.edu/zero-to-hero";
const TIDY = { overlaps: [], outside: [], sideways: false };
const only = (name) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

/** Five themes, in two groups when `grouped` (the last in none): the first with three notes, a link, an automation and a
 * workbench of two of its notes; the third with a note. And a window on them. */
async function open(t, { locale, width, height = 820, colorScheme = "light", grouped = true, touch = false }) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "workbench-side");
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }), links: (world) => listClips(world) });
  const w = WORDS[locale];
  const { home, base, op } = await serve({ modules: [todoModule, links, notes, goals] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const ids = [], folder = (n) => `${w.root}/${w.names[n]}`, page = (title, n = 0) => ({ kind: "page", page: `${folder(n)}/${title}` });
  for (const name of w.groups) if (grouped) await op("goal.group_make", { name });
  for (const [n, name] of w.names.entries()) {
    ids.push((await op("goal.create", { name, ...(grouped && n < 4 ? { group: w.groups[n < 3 ? 0 : 1] } : {}) })).id);
    if (n < 4) await op("note.icon", { id: `${folder(n)}/${w.cover}`, icon: ["flask", "code", "book", "leaf"][n] });
  }
  await op("goal.place", { ids });
  for (const title of [w.derive, w.symbols, w.loss]) await op("note.create", { parent: folder(0), title, body: title === w.derive ? Array.from({ length: 60 }, (_, n) => `${title} ${n + 1}\n`).join("\n") : `${title}\n` });
  await op("note.create", { parent: folder(2), title: w.street, body: `${w.street}\n` });
  await op("link.save", { url: SITE, title: w.link });
  await op("goal.list_add", { id: ids[0], list: "kept", items: [{ kind: "web", url: SITE }] });
  await op("goal.bench_make", { id: ids[0], bench: "derive", name: w.bench, items: [page(w.derive), page(w.symbols)] });
  const auto = createAutomation(home.world, { name: w.auto, goal: w.auto, schedule: { at: "09:00", days: [1] } }).id;
  await op("goal.attach", { id: ids[0], part: `automation:${auto}` });

  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme, hasTouch: touch });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const broke = [], opened = [];
  const world = {
    base, op, w, ids, broke, opened, home,
    running: () => listAutomations(home.world).some((one) => one.id === auto && one.enabled),
    file: (n) => readFileSync(join(dataDir, "Notes", folder(n), `${w.goalPage}.md`), "utf8"),
    there: (id) => existsSync(join(dataDir, "Notes", `${id}.md`)),
    folder,
    /** A window of the app: what it keeps on this device stays when one is shut and another opened. */
    async window(item = "") {
      const tab = await context.newPage();
      tab.setDefaultTimeout(6000);
      tab.on("pageerror", (error) => broke.push(error.message));
      await tab.goto(`${base}/#p=goal.home${item && `&item=${encodeURIComponent(item)}`}`);
      return use(tab);
    },
  };
  context.on("page", (other) => { if (other.url() && !other.url().startsWith(base) && other.url() !== "about:blank") opened.push(other.url()); });
  const use = (tab) => {
    const becomes = async (is, wanted, message = "it becomes so") => {
      let now = await is();
      for (const end = Date.now() + 5000; JSON.stringify(now) !== JSON.stringify(wanted) && Date.now() < end; now = await is()) await tab.waitForTimeout(40);
      assert.deepEqual(now, wanted, message);
    };
    const one = {
      page: tab, becomes,
      item: () => tab.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item")),
      /** The shelf as it is drawn: each row's heading ("" for the ones in no group) and the folders in it. */
      shelf: () => tab.locator(".gl-shelf section").evaluateAll((all) => Object.fromEntries(all.map((row) => [row.querySelector("h2")?.textContent ?? "", [...row.querySelectorAll(".gl-folder-name")].map((name) => name.textContent)]))),
      stands: (wanted, message) => becomes(one.shelf, wanted, message),
      folder: (name) => tab.locator(".gl-folder").filter({ has: tab.locator(".gl-folder-name", { hasText: only(name) }) }),
      heading: (name) => tab.locator(".gl-shelf-h").filter({ has: tab.locator("h2", { hasText: only(name) }) }),
      /** The side's rows, or the search's over the page: each name, with the small words after or under it. */
      rows: (at = ".gl-nav") => tab.locator(`${at} .nt-node`).evaluateAll((all) => all.map((row) => {
        const small = row.querySelector(".nt-name small")?.textContent, name = row.querySelector(".nt-name");
        return [name.firstChild.textContent, small, row.hasAttribute("data-current") ? "current" : null].filter(Boolean).join("|");
      })),
      recent: () => one.rows(`.gl-group[aria-label="${w.recent}"]`),
      row: (name, at = ".gl-nav") => tab.locator(`${at} .nt-node`).filter({ has: tab.locator(".nt-name", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }) }).first(),
      press: (name, at) => one.row(name, at).locator(".nt-node-main").click(),
      /** Off the pages a movement is under way between: it takes no press meanwhile. */
      still: () => tab.waitForFunction(() => !document.documentElement.dataset.folder && document.getAnimations().every((it) => it.playState !== "running" || it.effect?.getTiming().iterations === Infinity)),
      async menu(of) { await of.hover(); await of.locator("[aria-haspopup=menu]").click(); await tab.locator("[role=menuitem]").first().waitFor(); },
      offers: () => tab.locator("[role=menuitem]").allTextContents(),
      async choose(name) { await tab.locator("[role=menuitem]", { hasText: only(name) }).first().click(); },
      async named(name) { const field = tab.locator(".gl-naming"); await field.fill(name); await field.press("Enter"); await field.waitFor({ state: "detached" }); },
      async told(words, press = false) { const line = tab.locator(".tell", { hasText: words }); await line.waitFor(); if (press) await line.getByRole("button").first().click(); },
      middle: () => tab.evaluate(() => [...document.querySelectorAll(".dk-sheet")].filter((sheet) => sheet.getClientRects().length)
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((sheet) => sheet.querySelector(".nt-title")?.value ?? "")),
      async back() { await one.still(); await tab.locator(".gl-back").first().click(); await tab.locator(".gl-shelf").waitFor(); await one.still(); },
      /** A folder picked up and taken to a point of something, `held` looked at, then let go. */
      async drag(name, to, [across, down] = [0.5, 0.5], held) {
        await one.still();
        const start = await one.folder(name).boundingBox(), x0 = start.x + start.width / 2, y0 = start.y + start.height * 0.6;
        await tab.mouse.move(x0, y0);
        await tab.mouse.down();
        await tab.mouse.move(x0 + 12, y0 + 4, { steps: 3 });
        await tab.locator(".gl-held").waitFor();
        const end = await to.boundingBox();
        await tab.mouse.move(end.x + end.width * across, end.y + end.height * down + start.height * 0.1, { steps: 10 });
        await held?.();
        await tab.mouse.up();
        await tab.locator(".gl-held").waitFor({ state: "detached" });
      },
      async tidy(message) { await one.still(); assert.deepEqual(await untidy(tab), TIDY, message); },
      async shot(name) { await one.still(); if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `shelf-${locale}-${width}${colorScheme === "dark" ? "-dark" : ""}-${name}.png`) }); },
    };
    return one;
  };
  return world;
}

for (const locale of ["zh", "en"]) {
  test(`The shelf's side (${locale}, 1180px): the search, every folder, those put away, and the views lately open, as they were left`, async (t) => {
    const world = await open(t, { locale, width: 1180 }), { w, broke } = world;
    let app = await world.window();
    await app.stands({ "": [w.names[4]], [w.groups[0]]: w.names.slice(0, 3), [w.groups[1]]: [w.names[3]] });
    // The search on top, then two pages; no 「最近」 while nothing was open; the settings at the foot, once.
    assert.deepEqual(await app.rows(), [`${w.all}|current`, w.away]);
    assert.equal(await app.page.locator(".gl-nav input").getAttribute("placeholder"), w.find);
    assert.equal(await app.page.locator(".sidebar[data-visible]").count(), 1);
    assert.equal(await app.page.locator(".sidebar").getByText(w.settings, { exact: true }).count(), 1);
    assert.deepEqual(await app.page.locator(".gl-top").textContent(), w.title);
    assert.equal(await app.page.locator(".gl-top button").count(), 0, "the side has the search");
    await app.tidy("the shelf");
    await app.shot("1-shelf");

    // Only its overview looked at: no view to go back to.
    await app.folder(w.names[1]).click();
    await app.page.locator(".ov").waitFor();
    await app.back();
    assert.deepEqual(await app.recent(), []);

    // Its workbench opened; then, in another theme, a note by itself; then two notes of the first with no name.
    await app.folder(w.names[0]).click();
    await app.page.locator(".ov-card-main", { hasText: w.bench }).click();
    await app.becomes(app.middle, [w.derive, w.symbols]);
    await app.back();
    await app.folder(w.names[2]).click();
    await app.press(w.street);
    await app.becomes(app.middle, [w.street]);
    await app.back();
    assert.deepEqual(await app.recent(), [`${w.street}|${w.names[2]}`, `${w.bench}|${w.names[0]}`]);
    await app.folder(w.names[0]).click();
    await app.press(w.loss);
    await app.becomes(app.middle, [w.loss]);
    await app.menu(app.row(w.derive));
    await app.choose(w.beside);
    await app.becomes(app.middle, [w.loss, w.derive]);
    /** How far down the long note is read. */
    const long = () => app.page.locator(".dk-sheet").filter({ has: app.page.locator(".nt-title", { hasText: only(w.derive) }) }).locator(".nt-scroll");
    const read = () => long().evaluate((one) => Math.round(one.scrollTop / 20));
    // It was left at its top on the workbench, and opens there again, under its title; at rest, it is read on.
    assert.equal(await long().evaluate(async (one) => {
      for (let frame = 0; frame < 12; frame++) await new Promise((next) => requestAnimationFrame(next));
      return one.scrollTop;
    }), 0, "a long note left at its top shows its title");
    await long().evaluate((one) => one.scrollTo(0, 600));
    await app.becomes(read, 30);
    await app.back();
    assert.deepEqual(await app.recent(), [`${w.derive}|${w.names[0]}`, `${w.street}|${w.names[2]}`, `${w.bench}|${w.names[0]}`]);
    // Each by the icon of what it is: two things, a note, a workbench.
    assert.deepEqual(await app.page.locator(`.gl-group[aria-label="${w.recent}"] .gl-mark`).evaluateAll((all) => all.map((mark) => mark.querySelector("svg")?.dataset.icon ?? "page")), ["desk", "page", "desk"]);
    // A workbench goes by its folder's colour wherever it is named: here, in the search, in the bar over it.
    const hue = await app.folder(w.names[0]).getAttribute("data-k"), hues = (at) => app.page.locator(`${at} .gl-mark:has([data-icon="desk"], [data-icon="home"])`).evaluateAll((all) => all.map((mark) => mark.dataset.k));
    assert.notEqual(hue, "violet", "not the goals' own colour, which would say nothing");
    assert.deepEqual(await hues(`.gl-group[aria-label="${w.recent}"]`), [hue, hue]);
    const search = app.page.locator(".nt-find-field input");
    await search.fill(w.bench);
    await app.becomes(() => hues(".gl-find"), [hue]);
    await search.fill("");
    await app.tidy("with 最近");
    await app.shot("2-recent");

    // The app shut and opened again: one press, and the two are where they were; with no name, and with one.
    await app.page.close();
    app = await world.window();
    await app.page.locator(".gl-folder").first().waitFor();
    await app.press(w.derive);
    await app.becomes(app.middle, [w.loss, w.derive], "the two with no name, the same way round");
    await app.becomes(read, 30, "read as far as it was");
    await app.back();
    await app.press(w.bench);
    await app.becomes(app.middle, [w.derive, w.symbols]);
    assert.deepEqual(await app.page.locator(".gl-top-bench").textContent(), w.bench);
    assert.deepEqual([await hues(".gl-top"), await hues(".gl-nav")], [[hue], [hue]], "and the overview's icon with it");
    await app.back();
    assert.deepEqual(await app.recent(), [`${w.bench}|${w.names[0]}`, `${w.street}|${w.names[2]}`], "the latest first; a theme has one with no name, and what is opened after it takes its place");
    assert.deepEqual(broke, []);
  });

  test(`The tree in the shelf's side (${locale}, 1180px): every theme in its group and its workbenches under it, folded until unfolded; each row leads to what it names`, async (t) => {
    const world = await open(t, { locale, width: 1180, height: 560 }), { w, ids, op, broke } = world;
    let app = await world.window();
    await app.page.locator(".gl-folder").first().waitFor();
    const fold = (name) => app.row(name).locator(".nt-tw").click(), triangle = (name) => app.row(name).locator(".nt-tw").count();
    const [photos, essay] = [w.names[4], w.names[3]], learning = w.names.slice(0, 3);
    // Folded, for the page beside it has the same folders. Unfolded: as they stand on the shelf.
    assert.deepEqual(await app.rows(), [`${w.all}|current`, w.away]);
    await fold(w.all);
    assert.deepEqual(await app.rows(), [`${w.all}|current`, photos, w.groups[0], ...learning, w.groups[1], essay, w.away]);
    assert.deepEqual([await triangle(w.names[0]), await triangle(w.names[1]), await triangle(w.groups[0])], [1, 0, 1], "a triangle only where there is something inside");
    await fold(w.names[0]);
    assert.deepEqual((await app.rows()).slice(3, 6), [w.names[0], w.bench, w.names[1]]);
    // Each further in than the last: what is under the shelf begins under its name, then a step for each.
    const lefts = await Promise.all([w.all, w.groups[0], w.names[0], w.bench].map(async (name) => (await app.row(name).locator(".nt-node-main").boundingBox()).x));
    assert.deepEqual(lefts.map((left) => Math.round(left - lefts[0])), [0, 32, 46, 60]);
    await app.tidy("the tree");
    await app.shot("10-tree");
    await fold(w.groups[0]);
    assert.deepEqual((await app.rows()).slice(1, 5), [photos, w.groups[0], w.groups[1], essay]);
    await fold(w.groups[0]);

    // The app shut and opened again: as unfolded as it was.
    await app.page.close();
    app = await world.window();
    await app.page.locator(".gl-folder").first().waitFor();
    assert.deepEqual(await app.rows(), [`${w.all}|current`, photos, w.groups[0], w.names[0], w.bench, w.names[1], w.names[2], w.groups[1], essay, w.away]);

    // A group: its place on the shelf, clear of the bar at the foot; from the folders put away too.
    const there = () => app.page.evaluate((name) => {
      const row = [...document.querySelectorAll(".gl-shelf section")].find((one) => one.getAttribute("aria-label") === name)?.getBoundingClientRect();
      return !!row && row.top >= document.querySelector(".gl-scroll").getBoundingClientRect().top && row.bottom <= document.querySelector("main.page > .ask").getBoundingClientRect().top;
    }, w.groups[1]);
    assert.equal(await there(), false, "it begins out of sight");
    await app.press(w.groups[1]);
    await app.becomes(there, true);
    await app.press(w.away);
    await app.becomes(app.item, "archived");
    await app.press(w.groups[1]);
    await app.becomes(app.item, null);
    await app.becomes(there, true);
    // A theme: its overview. A workbench: straight to its two.
    await app.press(essay);
    await app.page.locator(".ov").waitFor();
    await app.back();
    await app.press(w.bench);
    await app.becomes(app.middle, [w.derive, w.symbols]);
    await app.back();
    // What was lately open is a list of its own, under the tree and those put away, however far that is unfolded.
    assert.deepEqual((await app.rows()).slice(0, 10), [`${w.all}|current`, photos, w.groups[0], w.names[0], w.bench, w.names[1], w.names[2], w.groups[1], essay, w.away]);
    assert.equal((await app.recent())[0], `${w.bench}|${w.names[0]}`);
    await app.tidy("the tree with 最近 under it");
    await app.shot("11-tree-recent");
    // Put away, a theme leaves the tree with what was under it.
    await op("goal.archive", { id: ids[0] });
    await app.becomes(async () => (await app.rows()).slice(1, 6), [photos, w.groups[0], w.names[1], w.names[2], w.groups[1]]);
    assert.deepEqual(broke, []);
  });

  test(`The shelf's search (${locale}, 1180px): themes, workbenches, notes and links by name, straight there; a new one by a name nothing has`, async (t) => {
    const world = await open(t, { locale, width: 1180 }), { w, ids, broke, op } = world;
    await op("goal.archive", { id: ids[1] });
    const app = await world.window(), { page } = app;
    await page.locator(".gl-folder").first().waitFor();
    // ⌘K goes to the field; what it finds stands where the rows were.
    await page.keyboard.press("ControlOrMeta+k");
    const field = page.locator(".gl-nav input");
    assert.equal(await field.evaluate((one) => one === document.activeElement), true);
    assert.equal(await page.locator(".gl-finder").count(), 0);
    await field.fill(w.names[0]);
    assert.deepEqual(await app.rows(), [w.names[0]]);
    await field.fill(w.bench);
    assert.deepEqual(await app.rows(), [`${w.bench}|${w.names[0]}`]);
    await field.fill(w.link);
    await app.becomes(app.rows, [`${w.link}|${w.names[0]}`]);
    // One put away says so, and is found all the same. Every word typed counts, in any order; the cover is no note.
    await field.fill(w.names[1]);
    assert.deepEqual(await app.rows(), [`${w.names[1]}|${w.away}`]);
    await field.fill(w.cover);
    assert.ok(!(await app.rows()).some((row) => row.startsWith(w.cover)));
    await field.fill(locale === "zh" ? "推导" : "deriv");
    assert.deepEqual(await app.rows(), [`${w.bench}|${w.names[0]}`, `${w.derive}|${w.names[0]}`]);
    await app.tidy("what it found");
    await app.shot("3-search");
    // ↓ goes through them; Enter in the field is the first.
    await field.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement.querySelector(".nt-name").firstChild.textContent), w.derive);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await field.press("Enter");
    await app.becomes(app.middle, [w.derive, w.symbols], "a workbench opens as it is");
    // In a theme ⌘K brings the search over the page: what was open lately and every theme, then what is typed.
    await app.still();
    await page.keyboard.press("ControlOrMeta+k");
    await page.locator(".gl-finder .nt-node").first().waitFor();
    assert.deepEqual(await app.rows(".gl-finder"), [`${w.bench}|${w.names[0]}`, w.names[4], w.names[0], w.names[2], w.names[3]], "as they stand on the shelf");
    await app.tidy("the search over a theme");
    await app.shot("4-finder");
    await page.locator(".gl-finder input").fill(w.street);
    await page.locator(".gl-finder input").press("Enter");
    await app.becomes(app.middle, [w.street]);
    await app.back();
    // Escape empties it, and the rows are back.
    await field.fill("zzz");
    await field.press("Escape");
    assert.equal(await field.inputValue(), "");
    assert.equal((await app.rows())[0], `${w.all}|current`);

    // A name nothing has: the one row makes a theme with it.
    await field.fill(w.book);
    assert.deepEqual(await app.rows(), [w.make]);
    await field.press("Enter");
    const card = page.locator(".gl-card");
    await card.waitFor();
    assert.equal(await card.locator("input").first().inputValue(), w.book);
    await app.tidy("the card for a new one");
    assert.deepEqual(broke, []);
  });

  test(`Groups (${locale}, 1180px): made, named, ordered and let go of; a folder dragged from one to another, or sent by its menu`, async (t) => {
    const world = await open(t, { locale, width: 1180, grouped: false }), { w, broke } = world;
    const app = await world.window(), { page } = app, [ml, db, city, essay, photo] = w.names, [learning, making] = w.groups;
    // No group: the folders as they always were, with no heading, and the way to make one at the foot.
    await app.stands({ "": w.names });
    assert.equal(await page.locator(".gl-shelf-h").count(), 0);
    await app.shot("5-none");
    const fresh = page.locator(".gl-quiet", { hasText: w.newGroup });
    await fresh.click();
    assert.equal(await page.locator(".gl-naming").getAttribute("placeholder"), w.groupName);
    await page.keyboard.press("Escape");
    await fresh.waitFor();
    await fresh.click();
    await app.named(learning);
    await app.stands({ "": w.names, [learning]: [] });

    // Dragged over it: it stands there, faint, before it is let go; nothing opens; its file says so, and so does the
    // page read again.
    await app.drag(ml, page.locator(".gl-shelf section").nth(1).locator(".gl-folder-new"), [0.3, 0.5], async () => {
      assert.deepEqual(await app.shelf(), { "": [db, city, essay, photo], [learning]: [ml] });
      assert.equal(await page.locator(".gl-folder[data-held] .gl-folder-name").first().textContent(), ml);
      await page.waitForTimeout(260);
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `shelf-${locale}-1180-6-held.png`) });
    });
    await app.stands({ "": [db, city, essay, photo], [learning]: [ml] });
    assert.equal(await app.item(), null, "letting go opens nothing");
    await app.becomes(async () => /^group: (.*)$/m.exec(world.file(0))?.[1], learning);
    // Another by its menu; dragged before it, among its own.
    await app.menu(app.folder(db));
    assert.deepEqual(await app.offers(), [w.archive, learning]);
    await app.tidy("a folder's menu");
    await app.shot("7-menu");
    await app.choose(learning);
    await app.stands({ "": [city, essay, photo], [learning]: [ml, db] });
    await app.drag(db, app.folder(ml), [0.2, 0.5]);
    await app.stands({ "": [city, essay, photo], [learning]: [db, ml] });
    // Escape puts one back where it was.
    await app.still();
    { const box = await app.folder(essay).boundingBox(); await page.mouse.move(box.x + 60, box.y + 90); await page.mouse.down(); await page.mouse.move(box.x + 90, box.y + 330, { steps: 6 }); await page.keyboard.press("Escape"); await page.mouse.up(); await page.locator(".gl-held").waitFor({ state: "detached" }); }
    await app.stands({ "": [city, essay, photo], [learning]: [db, ml] });
    // The empty one that a second group is, until something is in it; the group's own menu.
    await fresh.click();
    await app.named(making);
    await app.stands({ "": [city, essay, photo], [learning]: [db, ml], [making]: [] });
    await app.menu(app.heading(learning));
    assert.deepEqual(await app.offers(), [w.rename, w.down, w.remove]);
    await app.choose(w.down);
    await app.becomes(async () => Object.keys(await app.shelf()), ["", making, learning]);
    assert.equal(await page.locator(".gl-folders-none").textContent(), w.empty);
    await app.tidy("an empty group");
    await app.shot("8-empty");
    await app.menu(app.heading(learning));
    await app.choose(w.up);
    await app.becomes(async () => Object.keys(await app.shelf()), ["", learning, making]);
    // Its name again: one another has is refused, and said.
    await app.menu(app.heading(learning));
    await app.choose(w.rename);
    await app.named(making);
    await app.told(w.taken);
    await app.menu(app.heading(learning));
    await app.choose(w.rename);
    await app.named(w.again);
    await app.stands({ "": [city, essay, photo], [w.again]: [db, ml], [making]: [] });
    // Let go: its folders are in none; taken back, it is as it was.
    await app.menu(app.heading(w.again));
    await app.choose(w.remove);
    await app.becomes(async () => Object.keys(await app.shelf()), ["", making]);
    await app.told(w.removed, true);
    await app.becomes(app.shelf, { "": [city, essay, photo], [w.again]: [db, ml], [making]: [] });
    // The last place makes one in its own group.
    await page.locator(".gl-folder-new").click();
    await page.locator(".gl-card input").first().fill(w.book);
    await page.locator(".gl-card button[type=submit]").click();
    await page.locator(".gl-top h1", { hasText: w.book }).waitFor();
    await app.back();
    await app.stands({ "": [city, essay, photo], [w.again]: [db, ml], [making]: [w.book] });
    // Out of its group: dragged above the first heading.
    await app.drag(ml, app.folder(photo), [1.6, 0.5]);
    await app.stands({ "": [city, essay, photo, ml], [w.again]: [db], [making]: [w.book] });
    await page.reload();
    await app.stands({ "": [city, essay, photo, ml], [w.again]: [db], [making]: [w.book] }, "and after it is read again");
    // A finger scrolls the shelf; it drags nothing.
    await app.folder(city).locator(".gl-f-open").dispatchEvent("pointerdown", { pointerType: "touch", button: 0, clientX: 300, clientY: 200 });
    await page.evaluate(() => dispatchEvent(new PointerEvent("pointermove", { clientX: 420, clientY: 330 })));
    assert.equal(await page.locator(".gl-held").count(), 0);
    assert.deepEqual(broke, []);
  });

  test(`Put away and put back (${locale}, 1180px): the group, the workbench, the place and the automation it had`, async (t) => {
    const world = await open(t, { locale, width: 1180 }), { w, broke } = world;
    const app = await world.window(), { page } = app, ml = w.names[0];
    const whole = { "": [w.names[4]], [w.groups[0]]: w.names.slice(0, 3), [w.groups[1]]: [w.names[3]] }, without = { ...whole, [w.groups[0]]: w.names.slice(1, 3) };
    await app.stands(whole);
    await app.folder(ml).click();
    await page.locator(".ov-card-main", { hasText: w.bench }).click();
    await app.becomes(app.middle, [w.derive, w.symbols]);
    await app.back();
    await app.press(w.away);
    await page.locator(".gl-hint", { hasText: w.none }).waitFor();
    assert.equal(await app.item(), "archived");
    assert.deepEqual([(await app.rows())[1], await page.locator(".gl-top").textContent()], [`${w.away}|current`, w.away]);
    await app.press(w.all);

    // Put away: it is off the shelf and out of 「最近」, its automation stops, and it says so once, with the way back.
    await app.menu(app.folder(ml));
    await app.choose(w.archive);
    await app.stands(without);
    assert.deepEqual([await app.recent(), world.running()], [[], false]);
    await app.told(w.archived, true);
    await app.stands(whole);
    await app.becomes(async () => world.running(), true);
    // Again, from the right button's menu; it is on its own page, and opens from there as any does.
    await app.folder(ml).click({ button: "right" });
    await app.choose(w.archive);
    await app.stands(without);
    assert.match(world.file(0), /^state: archived$/m);
    await app.press(w.away);
    await app.becomes(() => page.locator(".gl-folder-name").allTextContents(), [ml]);
    await app.tidy("those put away");
    await page.locator(".tell").waitFor({ state: "detached", timeout: 9000 });
    await app.shot("9-away");
    await app.folder(ml).locator(".gl-f-open").click();
    await page.locator(".ov").waitFor();
    // Its card says what it can be: put back. Here from the page of those put away, though.
    await page.locator(".gl-settings").click();
    assert.equal(await page.locator(".gl-card .gl-put").textContent(), w.back);
    await page.keyboard.press("Escape");
    await page.locator(".gl-card").waitFor({ state: "detached" });
    await app.back();
    await app.press(w.away);
    await app.folder(ml).locator(".gl-f-more").click();
    await app.told(w.returned);
    await page.locator(".gl-hint", { hasText: w.none }).waitFor();
    await app.press(w.all);
    await app.stands(whole);
    assert.deepEqual([await app.recent(), world.running()], [[`${w.bench}|${ml}`], true]);
    await app.press(w.bench);
    await app.becomes(app.middle, [w.derive, w.symbols]);
    // From its card, inside: it leaves for the shelf.
    await app.press(w.overview);
    await page.locator(".gl-settings").click();
    await page.locator(".gl-card .gl-put").click();
    await app.stands(without);
    assert.deepEqual(broke, []);
  });

  test(`The shelf in a narrow window (${locale}, dark): with its side folded away the search and the way to those put away are on the page`, async (t) => {
    const world = await open(t, { locale, width: 760, colorScheme: "dark" }), { w, ids, broke, op } = world;
    await op("goal.archive", { id: ids[1] });
    const app = await world.window(), { page } = app;
    await page.locator(".gl-folder").first().waitFor();
    assert.equal(await page.locator(".sidebar[data-visible]").count(), 0, "a window under 900 starts with the sidebar folded");
    await app.tidy("a narrow shelf");
    await app.shot("1-shelf");
    await page.locator(".gl-top-find").click();
    await page.locator(".gl-finder input").fill(w.street);
    assert.deepEqual(await app.rows(".gl-finder"), [`${w.street}|${w.names[2]}`]);
    await app.tidy("the search over it");
    await app.shot("2-finder");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.locator(".gl-finder").waitFor({ state: "detached" });
    await page.locator(".gl-shelf-foot .gl-quiet", { hasText: w.away }).click();
    await app.becomes(() => page.locator(".gl-folder-name").allTextContents(), [w.names[1]]);
    await app.tidy("those put away, narrow");
    await app.shot("3-away");
    await page.locator(".gl-shelf-back").click();
    await page.locator(".gl-shelf-h").first().waitFor();
    // Unfolded, it is as wide windows have it.
    await page.locator(".topbar .icon-btn").first().click();
    await page.locator(".gl-nav input").waitFor();
    assert.equal(await page.locator(".gl-top-find").count(), 0);
    await app.row(w.all).locator(".nt-tw").click();
    await app.row(w.names[0]).locator(".nt-tw").click();
    await app.tidy("with its side out, the tree unfolded");
    await app.shot("4-side");
    assert.deepEqual(broke, []);
  });

  test(`The shelf on a phone (${locale}, 390px): its groups, and a folder's menu under a finger`, async (t) => {
    const world = await open(t, { locale, width: 390, height: 780, touch: true }), { w, broke } = world;
    const app = await world.window();
    await app.stands({ "": [w.names[4]], [w.groups[0]]: w.names.slice(0, 3), [w.groups[1]]: [w.names[3]] });
    await app.tidy("a phone");
    await app.shot("1-shelf");
    await app.folder(w.names[3]).locator(".gl-f-more").tap();
    await app.choose(w.groups[0]);
    await app.stands({ "": [w.names[4]], [w.groups[0]]: w.names.slice(0, 4), [w.groups[1]]: [] });
    assert.deepEqual(broke, []);
  });
}
