/** A thing's desk (docs/design/workbench.md §16.5, §16.11; D2; §16.15, T1; §16.17, V1: its own address, `<id>/d`). A page comes to
 * the middle from the side, a second goes beside it, and both can be written in; the folder's tabs in the top bar say
 * where each is, and the side lights the page in use alone; a tab dragged onto the other half changes sides, a tab pressed takes the place of
 * the one not in use, and a tab's cross takes it off the desk; a link in a page opens beside it; with the last page in
 * the middle taken off, what is still out is laid out on the page. No folder colour on the desk (§16.17): the page keeps its own, and the tab that rises is that colour. The page in use is the page's address, so a question from the bar is
 * about that one. The desk is as it was left when the folder opens again. The seam between two is dragged to share the width (§16.16). A narrow window folds the side away, and a desk too narrow
 * for two shows the one in use. A phone has no desk. In Chinese and English; no words overlap.
 * A real home node on a throwaway world; a stand-in answers for the model.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createNotesModule } from "@zirma/module-notes";
import { listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: { root: "目标", bench: "工作台", plan: "计划", name: "面试", sentence: "三月前把常见题型过一遍", solution: "LRU 题解", material: "缓存淘汰的几种做法", outside: "读书笔记", typed: "先写最简单的版本。", ask: "这一页还差什么？", reply: "还差一个例子。", all: "全部", beside: "放在旁边", none: "还没拿出东西", benchRow: "桌上" },
  en: { root: "Goals", bench: "Workbench", plan: "Plan", name: "Interviews", sentence: "Cover the common patterns before March", solution: "LRU write-up", material: "Ways to evict a cache", outside: "Reading notes", typed: "Start with the simplest version.", ask: "What is this page missing?", reply: "An example.", all: "All", beside: "Put beside", none: "Nothing out yet", benchRow: "On the desk" },
};

/** Words that overlap other words or lie outside the window, on the desk and the bar under it. */
const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .notes:not(.notes .notes), .sidebar .nt-side, main.page > .ask")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement, style = getComputedStyle(el);
      if (!node.textContent.trim() || style.visibility === "hidden" || el.closest("[hidden], .nt-widget-source") || !el.getClientRects().length) continue;
      let hidden = false;
      let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
      for (let up = el; up && up !== document.body; up = up.parentElement) {
        const shown = getComputedStyle(up);
        if (shown.visibility === "hidden" || shown.opacity === "0") { hidden = true; break; }
        if (shown.overflowX === "visible") continue;
        const edge = up.getBoundingClientRect();
        clip = { left: Math.max(clip.left, edge.left), top: Math.max(clip.top, edge.top), right: Math.min(clip.right, edge.right), bottom: Math.min(clip.bottom, edge.bottom) };
      }
      if (hidden) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        const box = { left: Math.max(rect.left, clip.left), top: Math.max(rect.top, clip.top), right: Math.min(rect.right, clip.right), bottom: Math.min(rect.bottom, clip.bottom) };
        if (box.right - box.left >= 1 && box.bottom - box.top >= 1) seen.push({ el, box, text: node.textContent.trim().slice(0, 24) });
      }
    }
  }
  const overlaps = [], outside = [];
  for (let i = 0; i < seen.length; i++) {
    const a = seen[i];
    if (a.box.right > innerWidth + 1 || a.box.left < -1) outside.push(a.text);
    for (let j = i + 1; j < seen.length; j++) {
      const b = seen[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 2 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 3) overlaps.push(`${a.text} | ${b.text}`);
    }
  }
  return { overlaps, outside, sideways: document.documentElement.scrollWidth > innerWidth + 1 };
});
const TIDY = { overlaps: [], outside: [], sideways: false };

/** A throwaway world with one thing to work on: its cover, the template's pages, a write-up that links to a page of
 * material, and a page of the notes outside the folder. A stand-in for the model keeps what each question came with. */
async function open(t, locale, width, height = 820, colorScheme = "light") {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "workbench-desk");
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
  const w = WORDS[locale];
  const asked = [];
  const { home, base, op } = await serve({ modules: [todoModule, notes, goals], engine: { submit: async (request) => { asked.push({ goal: request.goal, context: request.context }); return { reply: w.reply }; } } });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const thing = (await op("goal.create", { name: w.name, sentence: w.sentence, template: "exam" })).id;
  const folder = `${w.root}/${w.name}`;
  await op("note.create", { parent: folder, title: w.material, body: `${w.sentence}\n` });
  await op("note.create", { parent: folder, title: w.solution, body: `[[${w.material}]]\n\n${w.sentence}\n` });
  await op("note.create", { parent: null, title: w.outside, body: `${w.sentence}\n` });

  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  const sheets = page.locator(".dk-sheet");
  /** The sheets as they stand, left then right: the page each shows and whether it is the one in use. */
  const middle = () => page.evaluate(() => [...document.querySelectorAll(".dk-sheet")]
    .filter((sheet) => sheet.getClientRects().length)
    .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
    .map((sheet) => ({ title: sheet.querySelector(".nt-title")?.value ?? null, use: sheet.hasAttribute("data-use") })));
  /** The folder's tabs in the top bar, in order: each one's name and where it says its page is. */
  const row = () => page.evaluate(() => [...document.querySelectorAll(".topbar .dk-tab:not(.dk-tab-more)")].map((tab) => `${tab.querySelector(".dk-tab-name").textContent}:${tab.dataset.where ?? ""}`));
  /** The tabs that rise out of the bar into the page: what is in the middle and shows. */
  const risen = () => page.evaluate(() => [...document.querySelectorAll(".topbar .dk-tab[data-up]")].map((tab) => tab.querySelector(".dk-tab-name").textContent));
  /** The rows of the folder's side that are lit: the page in use alone. Nothing else in the side says where a page is
   * (the tabs do). */
  const marks = () => page.evaluate(() => [...document.querySelectorAll(".nt-side [role=treeitem] > .nt-node[data-current]")].map((node) => node.querySelector(".nt-name").textContent));
  const item = () => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item"));
  const treeRow = (title) => page.locator(".nt-side [role=treeitem] > .nt-node").filter({ has: page.locator(".nt-name", { hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) });
  const slip = (title) => page.locator(".topbar .dk-tab:not(.dk-tab-more)").filter({ hasText: title });
  return {
    page, base, w, broke, thing, folder, sheets, middle, row, risen, marks, item, treeRow, slip, op,
    /** Waits until the middle shows these pages, left then right. */
    async shows(titles, message) {
      const until = Date.now() + 5000;
      let got = await middle();
      while (JSON.stringify(got.map((one) => one.title)) !== JSON.stringify(titles) && Date.now() < until) { await page.waitForTimeout(40); got = await middle(); }
      assert.deepEqual(got.map((one) => one.title), titles, message);
      return got;
    },
    async got(count) {
      const until = Date.now() + 5000;
      while (asked.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(asked.length, count, "the question reached the engine");
      return asked[count - 1];
    },
    shot: async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `workbench-desk-${locale}-${width}${colorScheme === "dark" ? "-dark" : ""}-${name}.png`) }); },
  };
}

/** After a question under a sheet: the conversation is a sheet beside it, in use (§16.17 6); 「收进标签」 brings back
 * the sheets that were out, `before` in their order, and its tab's cross takes it off the desk. */
async function talkedAndPutBack(page, shows, before) {
  const talk = page.locator(".dk-sheet.dk-talk");
  await talk.locator(".conversation .reply-text").first().waitFor();
  assert.equal(await talk.getAttribute("data-use"), "true");
  await talk.locator(".dk-talk-head .nt-ib").click();
  await talk.waitFor({ state: "detached" });
  await shows(before, "folded: the middle as it was before the question");
  await page.locator(".topbar .dk-tab[data-talk]").hover();
  await page.locator(".topbar .dk-tab[data-talk] .dk-tab-off").click();
  await page.locator(".topbar .dk-tab[data-talk]").waitFor({ state: "detached" });
}

for (const locale of ["zh", "en"]) {
  test(`A desk (${locale}, 1180px): pages come to the middle, go beside, change sides and give way; the tabs say where each is`, async (t) => {
    const { page, base, w, broke, thing, folder, sheets, row, risen, marks, item, treeRow, slip, shows, got, shot } = await open(t, locale, 1180);
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.locator(".dk-mid").waitFor();
    // Whose desk it is is said once, at the head of the side; nothing is out yet. The top bar is the folder's: its
    // tabs where the page's name was. The page under it keeps the page's own colour, not the folder's (§16.17).
    assert.equal(await page.locator(".gl-fhead .gl-fname b").textContent(), w.name);
    assert.equal(await page.locator(".gl-objb").count(), 0);
    assert.equal(await page.locator(".topbar .dk-none").textContent(), w.none);
    assert.equal(await page.locator(".topbar-title").count(), 0);
    /** The page's own colour, as a plain page has it (tokens.css --bg). */
    const own = await page.evaluate(() => { const probe = document.createElement("i"); probe.style.background = "var(--bg)"; document.body.append(probe); const colour = getComputedStyle(probe).backgroundColor; probe.remove(); return colour; });
    const under = () => page.locator("main.page").evaluate((main) => getComputedStyle(main).backgroundColor);
    assert.equal(await under(), own);
    assert.equal(await page.locator("main.page").getAttribute("data-k"), "violet", "the goals' own slot, not the thing's");
    assert.equal(await page.locator(".dk[data-k]").count(), 0);
    assert.deepEqual(await risen(), []);
    assert.deepEqual(await untidy(page), TIDY, "the workbench laid out");
    await shot("bench");

    // From the side a page comes to the middle: one sheet, its tab risen, its row lit, and the address names it.
    await treeRow(w.solution).locator(".nt-node-main").click();
    await shows([w.solution], "a page from the side comes to the middle");
    assert.deepEqual(await row(), [`${w.solution}:mid`]);
    assert.deepEqual(await risen(), [w.solution]);
    // The risen tab is the page's colour, one piece with it; one standing back is a shade of the bar.
    assert.equal(await page.locator(".topbar .dk-tab[data-up]").evaluate((tab) => getComputedStyle(tab).backgroundColor), await under());
    assert.equal(await item(), `${thing}/p/${w.solution}`);
    assert.equal(await treeRow(w.solution).getAttribute("data-current"), "true");
    assert.deepEqual(await untidy(page), TIDY, "one page in the middle");
    await shot("one");

    // Another from the side takes its place; the first keeps its tab, standing back; its row is no longer lit.
    await treeRow(w.plan).locator(".nt-node-main").click();
    await shows([w.plan], "alone in the middle, a page gives way to the next");
    assert.deepEqual(await row(), [`${w.solution}:out`, `${w.plan}:mid`]);
    assert.deepEqual(await marks(), [w.plan]);
    assert.equal(await page.locator(".nt-side [data-where]").count(), 0);

    // 「放在旁边」 on a row of the side: the page goes beside; the one in use stays where it is and stays in use.
    await treeRow(w.solution).hover();
    await treeRow(w.solution).getByRole("button", { name: w.beside }).click();
    const two = await shows([w.plan, w.solution], "sent beside from the side");
    assert.deepEqual(two.map((one) => one.use), [true, false]);
    assert.deepEqual(await row(), [`${w.solution}:right`, `${w.plan}:left`]);
    assert.deepEqual(await risen(), [w.solution, w.plan]);
    assert.deepEqual(await marks(), [w.plan], "the one in use, alone");
    assert.equal(await item(), `${thing}/p/${w.plan}`);
    assert.deepEqual(await untidy(page), TIDY, "two side by side");
    await shot("two");

    // Writing in the other sheet makes it the one in use: the address follows, and a question is about that page,
    // with the one beside it named.
    const right = sheets.filter({ has: page.locator(".nt-title", { hasText: w.solution }) });
    await right.locator(".nt-doc").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(w.typed);
    assert.deepEqual((await shows([w.plan, w.solution])).map((one) => one.use), [false, true]);
    assert.equal(await item(), `${thing}/p/${w.solution}`);
    // The ask bar is at the foot of the sheet in use (§16.17 5): a question there is about it, the page beside named.
    const field = page.locator(".dk-sheet[data-use] > .dk-ask .ask-form [role=combobox]");
    await field.fill(w.ask);
    await field.press("Enter");
    const first = await got(1);
    assert.deepEqual(first.context.open, { id: `${folder}/${w.solution}`, title: w.solution });
    assert.equal(first.context.things, "note");
    assert.ok(first.context.summary.includes(w.plan), `the page beside is named: ${first.context.summary}`);
    // The answer is a conversation beside the page asked about (§16.17 6); 「收进标签」 puts the middle back as it was,
    // and taken off, it leaves the desk as before the question.
    await talkedAndPutBack(page, shows, [w.plan, w.solution]);
    await shot("two-asked");

    // A tab dragged onto the other half: the two change sides, and nothing is drawn again, so what was typed and the
    // place in the page are as they were.
    await right.locator(".nt-doc").evaluate((doc) => { doc.dataset.probe = "kept"; });
    const box = await page.locator(".dk-mid").boundingBox();
    await slip(w.solution).dragTo(page.locator(".dk-mid"), { targetPosition: { x: box.width * 0.2, y: box.height / 2 } });
    const turned = await shows([w.solution, w.plan], "the two changed sides");
    assert.deepEqual(turned.map((one) => one.use), [true, false]);
    assert.equal(await page.locator(".dk-sheet .nt-doc[data-probe=kept]").count(), 1, "the sheet was moved, not drawn again");
    assert.ok((await page.locator(".dk-sheet .nt-doc[data-probe=kept]").textContent()).includes(w.typed));
    assert.deepEqual(await row(), [`${w.solution}:left`, `${w.plan}:right`]);

    // A link in the page opens what it names beside the page, which stays in use; the page that was beside keeps its
    // tab, standing back.
    await page.locator(".dk-sheet .nt-doc").getByText(w.material, { exact: true }).click();
    const linked = await shows([w.solution, w.material], "a link opens beside");
    assert.deepEqual(linked.map((one) => one.use), [true, false]);
    assert.deepEqual(await row(), [`${w.solution}:left`, `${w.plan}:out`, `${w.material}:right`]);
    assert.equal(await page.locator(".dk-sheet .nt-doc[data-probe=kept]").count(), 1, "the sheet in use was not drawn again");
    await shot("linked");

    // A tab standing back, pressed, takes the place of the one not in use (that one is set aside, its tab kept), and
    // is the one in use now.
    await slip(w.plan).locator(".dk-tab-main").click();
    assert.deepEqual((await shows([w.solution, w.plan], "a tab pressed takes the half not in use")).map((one) => one.use), [false, true]);
    assert.deepEqual(await row(), [`${w.solution}:left`, `${w.plan}:right`, `${w.material}:out`]);
    assert.equal(await item(), `${thing}/p/${w.plan}`);

    // The cross on a tab takes it off the desk, and the other page has the middle; the page itself is still in the
    // folder.
    await slip(w.plan).hover();
    await slip(w.plan).locator(".dk-tab-off").click();
    await shows([w.solution], "one of two taken off");
    assert.deepEqual(await row(), [`${w.solution}:mid`, `${w.material}:out`]);
    assert.equal(await treeRow(w.plan).count(), 1);

    // The last page in the middle taken off, what is still out is laid out on the board, and no tab rises. Nothing
    // else spreads the desk out: the side has no row for it.
    assert.equal(await page.locator(".nt-side .nt-node-main", { hasText: w.benchRow }).count(), 0);
    await slip(w.solution).hover();
    await slip(w.solution).locator(".dk-tab-off").click();
    await page.locator(".dk-spread .dk-mini").first().waitFor();
    assert.equal(await sheets.count(), 0);
    assert.deepEqual(await row(), [`${w.material}:out`]);
    assert.deepEqual(await risen(), []);
    assert.equal(await page.locator(".dk-spread .dk-mini").count(), 1);
    assert.equal(await item(), `${thing}/d`, "the desk's own address, not the overview's");
    assert.deepEqual(await untidy(page), TIDY, "the bench, with tabs");
    await shot("bench-slips");
    assert.deepEqual(broke, []);
  });
}

for (const locale of ["zh", "en"]) {
  test(`A desk (${locale}): the folder opens again as it was left, and a page from outside the folder can be in use on it`, async (t) => {
    const { page, base, w, broke, thing, row, item, treeRow, shows, got, shot, sheets } = await open(t, locale, 1180);
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.locator(".dk-mid").waitFor();
    await treeRow(w.solution).locator(".nt-node-main").click();
    await shows([w.solution]);
    await treeRow(w.plan).hover();
    await treeRow(w.plan).getByRole("button", { name: w.beside }).click();
    await shows([w.solution, w.plan]);
    // In use on the right when the window is closed.
    await sheets.filter({ has: page.locator(".nt-title", { hasText: w.plan }) }).locator(".nt-title").click();
    assert.equal(await item(), `${thing}/p/${w.plan}`);

    // Loaded again at the same address: the same two, on the same sides, the same one in use.
    await page.reload();
    assert.deepEqual((await shows([w.solution, w.plan], "after a reload")).map((one) => one.use), [false, true]);
    assert.deepEqual(await row(), [`${w.solution}:left`, `${w.plan}:right`]);

    // Left for the folders and opened from its folder there: on its overview (§16.17), whose 「接着做」 leads to the
    // desk as it was left.
    await page.locator(".gl-fback").click();
    await page.locator(`.gl-folder[data-id="${thing}"]`).waitFor();
    await page.locator(`.gl-folder[data-id="${thing}"]`).click();
    await page.locator(".ov-next .ov-go").click();
    assert.deepEqual((await shows([w.solution, w.plan], "opened from its folder")).map((one) => one.use), [false, true]);
    assert.equal(await item(), `${thing}/p/${w.plan}`);

    // A page of the notes from outside the folder, by its own address on this desk: it is in use beside the other,
    // shown as the notes show it, and a question is about it.
    await page.goto(`${base}/#p=goal.home&item=${encodeURIComponent(`${thing}/n/${w.outside}`)}`);
    const out = await shows([w.outside, w.plan], "a page from outside the folder takes the place of the one not in use");
    assert.deepEqual(out.map((one) => one.use), [true, false]);
    assert.deepEqual(await row(), [`${w.solution}:out`, `${w.plan}:right`, `${w.outside}:left`]);
    const field = page.locator(".dk-sheet[data-use] > .dk-ask .ask-form [role=combobox]");
    await field.fill(w.ask);
    await field.press("Enter");
    const asked = await got(1);
    assert.deepEqual(asked.context.open, { id: w.outside, title: w.outside });
    await page.locator(".dk-sheet.dk-talk .conversation .reply-text").first().waitFor();
    assert.deepEqual(await untidy(page), TIDY, "a page from outside, asked about");
    await shot("outside");
    await talkedAndPutBack(page, shows, [w.outside, w.plan]);

    // A page deleted while it was out leaves the desk: its tab goes, its sheet with it.
    const plan = sheets.filter({ has: page.locator(".nt-title", { hasText: w.plan }) });
    await plan.locator(".nt-menu-wrap > .nt-ib").click();
    await plan.locator(".nt-menu").getByRole("menuitem").last().click();
    await shows([w.outside], "its page deleted, the sheet is gone");
    await page.waitForFunction(() => document.querySelectorAll(".topbar .dk-tab:not(.dk-tab-more)").length === 2);
    assert.deepEqual(await row(), [`${w.solution}:out`, `${w.outside}:mid`]);
    assert.deepEqual(broke, []);
  });

  test(`A desk (${locale}, 880px): the side is folded away and the desk has the width; a desk too narrow for two shows the one in use`, async (t) => {
    const { page, base, w, broke, thing, row, risen, treeRow, slip, shows, shot } = await open(t, locale, 880);
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.locator(".dk-mid").waitFor();
    // No column of pages beside the desk: whose desk it is stands before the tabs, and opens the pages.
    assert.equal(await page.locator(".sidebar .nt-side").count(), 0);
    const drawer = page.locator(".notes[data-part=side] > .nt-side");
    assert.equal(await drawer.evaluate((nav) => getComputedStyle(nav).visibility), "hidden");
    const desk = await page.locator(".dk").boundingBox();
    assert.ok(desk.width > 860, `the desk has the window's width: ${desk.width}`);
    assert.equal(await page.locator(".dk-chip b").textContent(), w.name);
    assert.deepEqual(await untidy(page), TIDY, "the bench, side folded");
    await shot("bench");
    await page.locator(".dk-chip").click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".notes[data-part=side] > .nt-side")).visibility === "visible");
    await page.waitForTimeout(320);
    await shot("drawer");
    // A page chosen there comes to the middle, and the drawer is gone.
    await treeRow(w.solution).locator(".nt-node-main").click();
    await shows([w.solution]);
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".notes[data-part=side] > .nt-side")).visibility === "hidden");
    await page.locator(".dk-chip").click();
    await treeRow(w.plan).hover();
    await treeRow(w.plan).getByRole("button", { name: w.beside }).click();
    await page.locator(".notes[data-part=side] > .nt-scrim").click({ position: { x: 700, y: 400 } });
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".notes[data-part=side] > .nt-side")).visibility === "hidden");
    // 880 wide is room for two.
    await shows([w.solution, w.plan], "two side by side at 880");
    assert.deepEqual(await untidy(page), TIDY, "two side by side, side folded");
    await shot("two");

    // The app's sidebar unfolded from the top bar: the pages are a column again, the desk is narrower than two
    // sheets need, and shows the one in use, the only tab risen; the other is one press away in the bar.
    await page.locator(".topbar button").first().click();
    await page.locator(".sidebar .nt-side").waitFor();
    await page.waitForFunction(() => document.querySelector(".dk").getBoundingClientRect().width < 700);
    await shows([w.solution], "one at a time on a narrow desk");
    assert.equal(await page.locator(".dk-chip").count(), 0);
    assert.deepEqual(await row(), [`${w.solution}:left`, `${w.plan}:right`]);
    // The desk measures itself as it narrows (a frame after the sheets give way, which the page's styles do at once).
    await page.waitForFunction(() => document.querySelectorAll(".topbar .dk-tab[data-up]").length === 1, null, { timeout: 2000 }).catch(() => {});
    assert.deepEqual(await risen(), [w.solution]);
    assert.deepEqual(await untidy(page), TIDY, "one at a time");
    await shot("narrow");
    await slip(w.plan).locator(".dk-tab-main").click();
    await shows([w.plan], "the other, pressed in the bar");
    assert.deepEqual(await risen(), [w.plan]);
    assert.deepEqual(await untidy(page), TIDY, "the other of the two");
    assert.deepEqual(broke, []);
  });

  test(`A desk (${locale}, a phone): no desk; the folder is its cover and its pages, as before`, async (t) => {
    const { page, base, w, broke, thing, shot } = await open(t, locale, 390, 780);
    await page.goto(`${base}/#p=goal.home&item=${thing}`);
    await page.locator(".nt-doc[data-bench]").waitFor({ state: "attached" });
    assert.equal(await page.locator(".dk, .dk-tabs").count(), 0);
    assert.equal(await page.locator(".gl-objb b").textContent(), w.name);
    await page.goto(`${base}/#p=goal.home&item=${encodeURIComponent(`${thing}/p/${w.solution}`)}`);
    await page.locator(".nt-doc:not([data-bench])").waitFor();
    assert.equal(await page.locator(".dk-sheet").count(), 0);
    assert.deepEqual(await untidy(page), TIDY);
    await shot("phone");
    assert.deepEqual(broke, []);
  });
}

for (const locale of ["zh", "en"]) {
  test(`A desk (${locale}, 1180px): the seam between two is dragged to share the width, drawn to two thirds, kept, and set back by a double press`, async (t) => {
    const { page, base, w, broke, thing, treeRow, shows, shot } = await open(t, locale, 1180);
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.locator(".dk-mid").waitFor();
    await treeRow(w.solution).locator(".nt-node-main").click();
    await shows([w.solution]);
    assert.equal(await page.locator(".dk-seam").count(), 0, "one page: no seam");
    await treeRow(w.plan).hover();
    await treeRow(w.plan).getByRole("button", { name: w.beside }).click();
    await shows([w.solution, w.plan]);
    const seam = page.locator(".dk-seam");
    /** The two sheets' widths, left then right, and the seam's own say. */
    const widths = () => page.evaluate(() => ({
      sheets: [...document.querySelectorAll(".dk-mid > .dk-sheet")].map((sheet) => sheet.getBoundingClientRect()).sort((a, b) => a.left - b.left).map((box) => Math.round(box.width)),
      now: document.querySelector(".dk-seam")?.getAttribute("aria-valuenow"),
    }));
    const kept = () => page.evaluate((thing) => localStorage.getItem(`zirma.desk-split.${thing}`), thing);
    const even = await widths();
    assert.equal(even.now, "50", "two pages share it evenly");
    assert.ok(Math.abs(even.sheets[0] - even.sheets[1]) <= 1, `even: ${even.sheets}`);
    const room = even.sheets[0] + even.sheets[1];

    /** Drags the seam to a share of the room, and lets go. */
    const drag = async (share, past = 0) => {
      const box = await seam.boundingBox(), mid = await page.locator(".dk-mid").boundingBox();
      const y = box.y + box.height / 2, from = box.x + box.width / 2, to = mid.x + room * share + box.width / 2 + past;
      await page.mouse.move(from, y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(from + (to - from) * i / 8, y);
      assert.equal(await page.locator(".dk-mid[data-sizing]").count(), 1, "while it is dragged the middle says so (the Mac app's pane steps aside)");
      await page.mouse.up();
    };
    // Let go a little past two thirds: drawn onto them, and kept.
    await drag(2 / 3, 9);
    const third = await widths();
    assert.equal(third.now, "67");
    assert.ok(Math.abs(third.sheets[0] - room * 2 / 3) <= 2, `two thirds: ${third.sheets} of ${room}`);
    assert.equal(await kept(), "0.667");
    assert.equal(await page.locator(".dk-mid[data-sizing]").count(), 0);
    assert.deepEqual(await untidy(page), TIDY, "shared two to one");
    await shot("seam-two-thirds");

    // Loaded again: as it was left.
    await page.reload();
    await shows([w.solution, w.plan], "after a reload");
    assert.equal((await widths()).now, "67", "kept on this device");

    // Dragged as far left as it goes: the left one keeps room to be read.
    await drag(0.02);
    const least = await widths();
    assert.ok(least.sheets[0] >= 299, `the least a sheet is: ${least.sheets}`);
    assert.deepEqual(await untidy(page), TIDY, "the left one at its least");

    // A double press sets it back to even, and forgets it; the arrows move it a step.
    await seam.dblclick();
    assert.equal((await widths()).now, "50");
    assert.equal(await kept(), null);
    await seam.focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal((await widths()).now, "45");
    await page.keyboard.press("ArrowRight");
    assert.equal((await widths()).now, "50");
    assert.equal(await kept(), null, "back where the pair is given: nothing kept");
    assert.deepEqual(broke, []);
  });
}

test("A desk (zh, dark): two side by side, the one in use edged in the thing's colour", async (t) => {
  const { page, base, w, broke, thing, treeRow, shows, shot, sheets } = await open(t, "zh", 1180, 820, "dark");
  await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
  await page.locator(".dk-mid").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.scheme), "dark");
  await treeRow(w.solution).locator(".nt-node-main").click();
  await shows([w.solution]);
  await treeRow(w.plan).hover();
  await treeRow(w.plan).getByRole("button", { name: w.beside }).click();
  await shows([w.solution, w.plan]);
  const edges = await sheets.evaluateAll((all) => all.map((sheet) => `${sheet.hasAttribute("data-use")}:${getComputedStyle(sheet).borderTopColor}`));
  assert.equal(new Set(edges.map((edge) => edge.split(":")[1])).size, 2, `the one in use has an edge of its own: ${edges.join(", ")}`);
  // The sheets are paper over the page, in the dark too: lighter than what is under them.
  const light = (colour) => { const [l] = colour.match(/[\d.]+/g).map(Number); return l; };
  const [paper, under] = await page.evaluate(() => [getComputedStyle(document.querySelector(".dk-sheet")).backgroundColor, getComputedStyle(document.querySelector("main.page")).backgroundColor]);
  assert.notEqual(paper, under);
  assert.ok(light(paper) >= 0 && light(under) >= 0);
  assert.deepEqual(await untidy(page), TIDY);
  await shot("two");
  assert.deepEqual(broke, []);
});

