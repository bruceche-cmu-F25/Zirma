/** The goals' sidebar (docs/design/workbench.md §16.14). On the folders screen the sidebar is there, as it is beside
 * an open folder, with only what the folders do not show: 「最近」, the pages lately written in across the things (a
 * thing's own file, cover and note left out), each in its thing's colour with when it was written; the templates at
 * its foot. The things themselves are not listed again. A page pressed opens its folder's desk with that page in the
 * middle, and the sidebar goes into the folder; 「全部」 comes back out. The search field finds things and their pages,
 * opens the first, or starts a new thing with the name typed. The templates' card renames (not to a name another
 * has), deletes with the way back, and brings back the first ones. In Chinese and English, light and dark,
 * wide and narrow; no words overlap. A real home node on a throwaway world; nothing asks a model.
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
  zh: {
    recent: "最近", templates: "模板", all: "全部", find: "搜索或新建", deskRow: "桌上", note: "近况", written: "第一章读完了",
    things: [["面试", "三月前把常见题型过一遍"], ["跑步", "每周跑三次"], ["学日语", "一年内能读懂工作邮件"], ["读完一本书", "十二月读完"]],
    page: "读书笔记", fresh: "写一本小书", taken: "已经有这个名字的模板", renamed: "刷题",
    samples: ["刷题备考", "求职", "空白"], restore: "恢复原来的几个", table: "题目表", manage: "管理模板",
  },
  en: {
    recent: "Recent", templates: "Templates", all: "All", find: "Search or create", deskRow: "On the desk", note: "Now", written: "Finished the first chapter",
    things: [["Interviews", "Cover the common patterns before March"], ["Running", "Run three times a week"], ["Japanese", "Read work mail within a year"], ["A book read", "Finish one by December"]],
    page: "Reading notes", fresh: "Write a small book", taken: "A template already has this name", renamed: "Practice",
    samples: ["Exam prep", "Job search", "Blank"], restore: "Bring back the first ones", table: "Problems", manage: "Manage templates",
  },
};

/** Words that overlap other words or lie outside the window. A card over the page is checked by itself. */
const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .sidebar .side-host, main.page > .ask, .ev-pop")) {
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
  const layer = (el) => (el.closest(".ev-pop") ? "pop" : "page");
  const overlaps = [], outside = [];
  for (let i = 0; i < seen.length; i++) {
    const a = seen[i];
    if (a.box.right > innerWidth + 1 || a.box.left < -1) outside.push(a.text);
    for (let j = i + 1; j < seen.length; j++) {
      const b = seen[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el) || layer(a.el) !== layer(b.el)) continue;
      if (Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 2 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 3) overlaps.push(`${a.text} | ${b.text}`);
    }
  }
  return { overlaps, outside, sideways: document.documentElement.scrollWidth > innerWidth + 1 };
});
const TIDY = { overlaps: [], outside: [], sideways: false };
/** Waits until what comes in on its own (a card fading in, the sidebar sliding) has come in: a card's words are
 * looked at, and photographed, as they stand. */
const settled = (page) => page.waitForFunction(() => document.getAnimations().every((one) => one.playState !== "running" || one.effect?.getTiming().iterations === Infinity));

/** A throwaway world with four things: two being worked on (the first from the exam template, with its pages), one
 * put down, one done; then a page written in the second thing, the newest of all, and the note Zirma keeps in the
 * first, which 「最近」 leaves out. */
async function open(t, locale, width, colorScheme = "light") {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "workbench-side");
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
  const w = WORDS[locale];
  const { home, base, op } = await serve({ modules: [todoModule, notes, goals] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const ids = [], folders = [];
  for (const [n, [name, sentence]] of w.things.entries()) {
    ids.push((await op("goal.create", { name, sentence, template: n === 0 ? "exam" : "blank" })).id);
    folders.push(`${locale === "zh" ? "目标" : "Goals"}/${name}`);
  }
  await op("goal.update", { id: ids[2], state: "paused" });
  await op("goal.update", { id: ids[3], state: "done" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await op("note.create", { parent: folders[0], title: w.note, body: "…\n" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await op("note.create", { parent: folders[1], title: w.page, body: `${w.written}\n` });

  const context = await browser.newContext({ viewport: { width, height: 820 }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  const side = page.locator(".side-host > .gl-side");
  /** The sidebar's rows as they are drawn: each name, and what stands at its right. */
  const rows = () => side.locator(".nt-side-scroll .nt-node").evaluateAll((all) => all.map((row) => `${row.querySelector(".nt-name").textContent}${row.querySelector(".gl-side-aside") ? `|${row.querySelector(".gl-side-aside").textContent}` : ""}`));
  const address = () => { const hash = new URLSearchParams(new URL(page.url()).hash.slice(1)); return [hash.get("p"), hash.get("item")]; };
  return {
    page, base, w, broke, ids, side, rows, address, home, op,
    shot: async (name) => { await settled(page); if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `side-${locale}-${width}${colorScheme === "dark" ? "-dark" : ""}-${name}.png`) }); },
  };
}

for (const locale of ["zh", "en"]) {
  test(`The goals' sidebar (${locale}, 1440px): no thing listed twice; 「最近」 opens a page on its thing's desk, the sidebar goes in, 「全部」 comes out`, async (t) => {
    const { page, base, w, broke, ids, side, rows, address, shot } = await open(t, locale, 1440);
    await page.goto(`${base}/#p=goal.home`);
    await side.locator(".gl-side-row").first().waitFor();
    await page.locator(".gl-folder").first().waitFor();

    // Beside the folders, the sidebar, holding only what they do not show: no row is one of the things.
    assert.equal(await page.locator(".sidebar[data-visible]").count(), 1);
    assert.deepEqual(await side.locator(".nt-label").allTextContents(), [w.recent]);
    const listed = await rows();
    for (const [name] of w.things) assert.ok(!listed.some((row) => row.split("|")[0] === name), `${name} is the folder in the middle, not a row: ${listed.join(", ")}`);
    // 「最近」: the newest first, each with when it was written; the note Zirma keeps is not among them.
    assert.equal(listed[0].split("|")[0], w.page, listed.join(", "));
    assert.match(listed[0].split("|")[1], /^\d\d:\d\d$/, "written today: the time");
    assert.ok(listed.some((row) => row.startsWith(w.table)), listed.join(", "));
    assert.ok(!listed.some((row) => row.startsWith(`${w.note}|`)), listed.join(", "));
    // Each page in its thing's colour, as the thing's folder is.
    assert.equal(await side.locator(".gl-side-row").first().getAttribute("data-k"), await page.locator(`.gl-folder[data-id="${ids[1]}"]`).getAttribute("data-k"));
    // No row for the templates at its foot (the user, 2026-12-16): they are reached from the card for a new thing.
    assert.equal(await side.getByText(w.templates, { exact: true }).count(), 0);
    assert.deepEqual(await untidy(page), TIDY, "the folders and their sidebar");
    await shot("1-folders");

    // A page pressed: its thing's folder opens (one movement, as from the folder), with that page in the middle, and
    // the sidebar has gone into the folder.
    await page.evaluate(() => { window.moved = []; const real = document.startViewTransition.bind(document); document.startViewTransition = (work) => { window.moved.push(document.documentElement.dataset.folder); return real(work); }; });
    await side.locator(".gl-side-row").first().locator(".nt-node-main").click();
    await page.locator(".dk-sheet .nt-title").waitFor();
    await page.waitForFunction(() => !document.documentElement.dataset.folder);
    assert.equal(await page.locator(".dk-sheet .nt-title").inputValue(), w.page);
    assert.equal(await page.locator(".gl-fname b").textContent(), w.things[1][0]);
    assert.equal(address()[1].startsWith(`${ids[1]}/p/`), true);
    assert.equal(await side.count(), 0, "the sidebar is the folder's now");
    // The folder's side lists its pages (desk.md v0.6 §3.6), the one in use lit; the top bar is the app's own and names
    // nothing of the desk, and the side has no row for what is in the middle.
    assert.equal(await page.locator(".side-host [role=treeitem] .nt-node[data-current] .nt-name", { hasText: w.page }).count(), 1);
    assert.equal(await page.locator(".side-host .nt-node-main .nt-name", { hasText: w.deskRow }).count(), 0);
    assert.equal(await page.locator(".topbar .dk-name").count(), 0);
    assert.deepEqual(await page.evaluate(() => window.moved), ["open"]);
    assert.deepEqual(await untidy(page), TIDY, "inside the folder");
    await shot("2-inside");
    // 「全部」 comes back out.
    await page.locator(".gl-fback").click();
    await side.locator(".gl-side-row").first().waitFor();
    await page.waitForFunction(() => !document.documentElement.dataset.folder);
    assert.deepEqual(address(), ["goal.home", null]);
    assert.deepEqual(await page.evaluate(() => window.moved), ["open", "close"]);
    assert.deepEqual(broke, []);
  });

  test(`The goals' sidebar (${locale}, 1440px): search finds things and their pages or starts a new thing; templates are renamed, deleted and brought back`, async (t) => {
    const { page, base, w, broke, side, rows, shot } = await open(t, locale, 1440);
    await page.goto(`${base}/#p=goal.home`);
    await side.locator(".gl-side-row").first().waitFor();
    const field = side.locator(".nt-find input");
    assert.equal(await field.getAttribute("placeholder"), w.find);

    // A thing's name, put down ones included: its row.
    await field.fill(w.things[2][0].slice(0, 2));
    assert.deepEqual(await rows(), [w.things[2][0]]);
    // A page's name: the page, with the thing it is in; Enter opens it on that thing's desk.
    await field.fill(w.page);
    assert.deepEqual(await rows(), [`${w.page}|${w.things[1][0]}`]);
    await field.press("Enter");
    await page.locator(".dk-sheet .nt-title").waitFor();
    assert.equal(await page.locator(".dk-sheet .nt-title").inputValue(), w.page);
    await page.locator(".gl-fback").click();
    await side.locator(".gl-side-row").first().waitFor();
    await page.waitForFunction(() => !document.documentElement.dataset.folder);
    // Escape empties it.
    await field.fill("x");
    await field.press("Escape");
    assert.equal(await field.inputValue(), "");
    // A name nothing has: the one row offers to start it, and the card for a new thing starts with that name.
    await field.fill(w.fresh);
    assert.equal(await side.locator(".gl-side-row").count(), 0);
    await field.press("Enter");
    const card = page.locator(".gl-card");
    await card.waitFor();
    assert.equal(await card.locator("input").first().inputValue(), w.fresh);
    await settled(page);
    assert.deepEqual(await untidy(page), TIDY, "the new card from the sidebar");

    // The templates, from the card for a new thing: renamed in place; not to a name another has.
    await card.getByRole("button", { name: w.manage }).click();
    const tpls = page.locator(".gl-card[role=dialog]");
    await tpls.waitFor();
    assert.deepEqual(await tpls.locator(".gl-tpl-pick b").allTextContents(), w.samples);
    await settled(page);
    assert.deepEqual(await untidy(page), TIDY, "the templates' card");
    await shot("3-templates");
    await tpls.locator(".gl-tpl").first().locator(".nt-ib").first().click();
    const name = tpls.locator(".gl-tpl-rename input");
    await name.fill(w.samples[1]);
    await name.press("Enter");
    assert.equal(await tpls.locator(".gl-problem").textContent(), w.taken);
    await name.fill(w.renamed);
    await name.press("Enter");
    await page.waitForFunction((want) => [...document.querySelectorAll(".gl-card .gl-tpl-pick b")].map((one) => one.textContent).join("|") === want, [w.renamed, ...w.samples.slice(1)].join("|"));
    // Deleted, with the way back at the foot of the window.
    await tpls.locator(".gl-tpl").last().locator(".nt-ib").last().click();
    await page.waitForFunction(() => document.querySelectorAll(".gl-card .gl-tpl").length === 2);
    await page.locator(".tell button").first().click();
    await page.waitForFunction(() => document.querySelectorAll(".gl-card .gl-tpl").length === 3);
    // The first ones brought back: the rename is gone too.
    await tpls.locator(".gl-remove", { hasText: w.restore }).click();
    await page.waitForFunction((want) => [...document.querySelectorAll(".gl-card .gl-tpl-pick b")].map((one) => one.textContent).join("|") === want, w.samples.join("|"));
    assert.equal(await tpls.locator(".gl-remove").count(), 0);
    await tpls.locator(".nt-pri").click();
    await tpls.waitFor({ state: "detached" });
    assert.deepEqual(broke, []);
  });

  test(`The goals' sidebar (${locale}, 880px, dark): folded at first, as every sidebar is in a narrow window; brought back beside the folders`, async (t) => {
    const { page, base, w, broke, side, rows, shot } = await open(t, locale, 880, "dark");
    await page.goto(`${base}/#p=goal.home`);
    await page.locator(".gl-folder").first().waitFor();
    assert.equal(await page.locator(".sidebar[data-visible]").count(), 0, "a window under 900 starts with the sidebar folded");
    await page.locator(".topbar-lead > .icon-btn").click();
    await side.locator(".gl-side-row").first().waitFor();
    assert.equal((await rows())[0].split("|")[0], w.page);
    assert.deepEqual(await untidy(page), TIDY, "a narrow window with the sidebar");
    await shot("4-narrow");
    assert.deepEqual(broke, []);
  });
}

test("A phone has no sidebar: the folders as before", async (t) => {
  const { page, base, broke, side } = await open(t, "zh", 390);
  await page.goto(`${base}/#p=goal.home`);
  await page.locator(".gl-folder").first().waitFor();
  assert.equal(await side.count(), 0);
  assert.deepEqual(await untidy(page), TIDY);
  assert.deepEqual(broke, []);
});
