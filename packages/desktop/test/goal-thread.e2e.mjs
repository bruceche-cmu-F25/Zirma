/** A long-term thing's main thread (docs/design/desk.md §4, §4.1; M1). A new thing opens on it: the app's own first
 * question, the side's five places, its big picture and method grey with 「还没有」. The first word, said in the bar at
 * its foot, begins the thread, a question about the thing itself, and only the thread's turns carry what Zirma is told
 * to do there. A draft comes under the turn that wrote it, as the notes draw a suggestion; 「改一下」 puts it in the bar,
 * and the turn that writes it again shows only what was said; 「定下」 writes the page, which can be taken back, and the
 * draft is one line. Both pages agreed, the head says so with the way to each, and opening the thing goes to its
 * overview. On the paper of every conversation. In Chinese and English, wide and narrow, light and dark; nothing
 * overlaps. A real home node on a throwaway world; a stand-in answers for the model, writing drafts with the real tool.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: {
    root: "目标", name: "读懂 Transformer", sentence: "三月前能把注意力讲清楚", picture: "世界观", route: "方法", plan: "计划", thread: "主线", none: "还没有",
    opening: "先说说，为什么想做这件事？", why: "工作里老碰到大模型，想弄明白它到底怎么回事。", reply: "那做到什么样算好？我猜是能把注意力讲给别人听。",
    drafted: "写好了世界观的草稿。", draft1: "想弄明白大模型为什么能工作，不只是会用它。\n\n做到能把注意力讲给别人听，算好。\n\n不追新论文，先把原论文和它背后的基础弄扎实。\n\n每周留两个晚上，一个读，一个写代码。",
    change: "加一句：能自己写一个小的", draft2: "想弄明白大模型为什么能工作，不只是会用它。\n\n做到两件事算好：能把注意力讲给别人听；能自己写一个小的。",
    changeSay: "世界观哪里要改？说一句…", revisePrefix: "修改你之前的提议", agreed: "世界观定下了", how: "怎么做呢？", routeDraft: "## 打底\n- 线代过一遍\n\n## 原论文\n- 逐段读", routeDone: "写好了方法的草稿。",
    setSub: "两页都定下了。方向要变，回这里说。",
  },
  en: {
    root: "Goals", name: "Transformers", sentence: "Explain attention by March", picture: "Big picture", route: "Method", plan: "Plan", thread: "Main thread", none: "not yet",
    opening: "First: why do you want to do this?", why: "Large models keep coming up at work. I want to see what they really are.", reply: "What would count as good? My guess: you can explain attention to someone.",
    drafted: "Drafted the big picture.", draft1: "I want to see why large models work, not only use them.\n\nGood: I can explain attention to someone.\n\nNo chasing new papers. The original paper and the basics under it first.\n\nTwo evenings a week, one reading, one coding.",
    change: "Add: I can write a small one", draft2: "I want to see why large models work, not only use them.\n\nGood: I can explain attention, and write a small one.",
    changeSay: "What should change in the big picture? Say it…", revisePrefix: "Change your earlier proposal", agreed: "Big picture agreed", how: "And how?", routeDraft: "## Basics\n- Linear algebra once over\n\n## The paper\n- Read it part by part", routeDone: "Drafted the method.",
    setSub: "Both pages are agreed. To change direction, come back here.",
  },
};

/** Words that overlap other words or lie outside the window, in the side, the middle and the bar. */
const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .notes:not(.notes .notes), .sidebar .nt-side, main.page > .ask")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!node.textContent.trim() || getComputedStyle(el).visibility === "hidden" || el.closest("[hidden]") || !el.getClientRects().length) continue;
      let hidden = false;
      let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
      for (let up = el; up && up !== document.body; up = up.parentElement) {
        const shown = getComputedStyle(up);
        if (shown.visibility === "hidden" || shown.opacity === "0") { hidden = true; break; }
        if (shown.overflowX === "visible" && shown.overflowY === "visible") continue;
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

/** A throwaway world with one new thing (no template: its big picture and plan are empty), and a stand-in for the model
 * that answers the first word with a question, drafts the big picture when told why, writes it again when asked to
 * change it, and drafts the method when asked how. It keeps what each turn was told. */
async function open(t, locale, width, { height = 820, colorScheme = "light" } = {}) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "goal-thread");
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const goals = createGoalsModule({ notes });
  const w = WORDS[locale];
  const asked = [];
  const { home, base, op } = await serve({ modules: [todoModule, notes, goals], engine: { submit: async (request, signal) => {
    asked.push({ goal: request.goal, context: request.context, instructions: request.instructions });
    const draft = (params) => request.tools.find((tool) => tool.name === "goal_draft").execute(params, signal);
    if (request.goal.startsWith(w.revisePrefix)) { await draft({ page: "picture", text: w.draft2 }); return { reply: w.drafted }; }
    if (request.goal === w.how) { await draft({ page: "route", text: w.routeDraft }); return { reply: w.routeDone }; }
    if (asked.length === 1) return { reply: w.reply };
    await draft({ page: "picture", text: w.draft1 });
    return { reply: w.drafted };
  } } });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const thing = (await op("goal.create", { name: w.name, sentence: w.sentence, template: "blank" })).id;
  const folder = `${w.root}/${w.name}`;

  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  return {
    page, base, w, broke, thing, folder, asked,
    /** The bar at the main thread's foot. */
    field: page.locator(".th > .dk-ask .ask-form [role=combobox]"),
    item: () => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item")),
    async at(item) { await page.waitForFunction((want) => new URLSearchParams(location.hash.slice(1)).get("item") === want, item); },
    /** The side's places: which, lit, and grey with 「还没有」. */
    places: () => page.locator(".gl-place").evaluateAll((all) => all.map((one) => [one.dataset.place, one.getAttribute("aria-current") === "page", one.querySelector("small")?.textContent ?? ""])),
    /** A page of the folder as its file says, without its properties; empty while there is none (a blank thing's
     * big picture is made with its first agreed draft). */
    file: (name) => { const path = join(dataDir, "Notes", `${folder}/${name}.md`); return existsSync(path) ? readFileSync(path, "utf8").replace(/^---\n[\s\S]*?\n---\n/, "") : ""; },
    async got(count) {
      const until = Date.now() + 6000;
      while (asked.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(asked.length, count, "the turn reached the engine");
      return asked[count - 1];
    },
    shot: async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `goal-thread-${locale}-${width}-${colorScheme}-${name}.png`) }); },
  };
}

/** Opens the side where it is a drawer, so its rows can be pressed. */
async function sideOpen(page) {
  if (await page.locator(".gl-place").first().isVisible()) return;
  await page.locator(".dk-chip, .nt-drawer-open, .topbar [aria-label]").first().click().catch(() => undefined);
}

for (const locale of ["zh", "en"]) {
  for (const width of [1440, 820]) {
    test(`The main thread (${locale}, ${width}px): a new thing opens on it; the first word begins it; a draft is agreed or changed under its turn; both agreed, the thing opens on its overview`, async (t) => {
      const desk = await open(t, locale, width);
      const { page, base, w, broke, thing, field, got } = desk;
      const tidy = async (message) => assert.deepEqual(await untidy(page), TIDY, message);

      // A new thing: its big picture and plan have no words, so its id alone opens its main thread, and the address
      // says so. The app's own first question; nothing has been asked of a model.
      await page.goto(`${base}/#p=goal.home&item=${thing}`);
      await desk.at(`${thing}/m`);
      await page.locator(".th .th-opening").waitFor();
      assert.equal(await page.locator(".th-opening").textContent(), w.opening);
      assert.equal(await page.locator(".th-head h1").textContent(), w.thread);
      assert.equal(desk.asked.length, 0);
      // On the paper of every conversation, not in the thing's colour.
      assert.equal(await page.locator(".th.talk-paper").count(), 1);
      assert.equal(await page.locator(".th[data-k], .th [data-k]").count(), 0);
      if (width > 1000) {
        assert.deepEqual(await desk.places(), [["thread", true, ""], ["picture", false, w.none], ["route", false, w.none], ["over", false, ""], ["desk", false, ""]]);
        // The two pages are rows of their own, not in the tree.
        const tree = await page.locator(".nt-side .nt-node-main .nt-name").allTextContents();
        assert.ok(!tree.includes(w.picture) && !tree.includes(w.plan), tree.join(", "));
      }
      await tidy("the start");
      await desk.shot("1-start");

      // The first word, in the bar at its foot: a question about the thing itself, which begins the thread.
      await field.fill(w.why);
      await field.press("Enter");
      const first = await got(1);
      assert.deepEqual({ open: first.context.open, things: first.context.things }, { open: { id: thing, title: w.name }, things: "goal" });
      assert.match(first.instructions, /main thread of one of the user's long-term things/);
      await page.locator(".th .conversation").getByText(w.reply).waitFor();
      // The opening stays above the turns.
      assert.equal(await page.locator(".th .turns-before .th-opening").count(), 1);

      // Told why, Zirma drafts the big picture: under the turn that wrote it, the page not yet written.
      await field.fill(w.why);
      await field.press("Enter");
      await got(2);
      const draft = page.locator(".th-draft");
      await draft.waitFor();
      assert.equal(await draft.locator(".th-draft-head b").textContent(), w.picture);
      assert.equal(desk.file(w.picture).trim(), "");
      // Its page's row in the side, still grey, brings it into view where it is in the thread (desk.md §4.1 7).
      // (In a shorter window, so that the draft is out of view at the thread's top.)
      if (width > 1000) {
        await page.setViewportSize({ width, height: 520 });
        const turns = page.locator(".th .turns");
        await turns.evaluate((list) => { list.style.scrollBehavior = "auto"; list.scrollTop = 0; });
        await page.waitForTimeout(100);
        assert.ok(await page.evaluate(() => document.querySelector(".th-draft").getBoundingClientRect().top > document.querySelector(".th .turns").getBoundingClientRect().bottom), "the draft is out of view");
        await page.locator(".gl-place[data-place=picture]").click();
        await desk.at(`${thing}/m`);
        await page.waitForFunction(() => {
          const list = document.querySelector(".th .turns").getBoundingClientRect(), card = document.querySelector(".th-draft").getBoundingClientRect();
          return card.top >= list.top - 1 && card.bottom <= list.bottom + 1;
        });
        await page.setViewportSize({ width, height: 820 });
      }
      // A long draft shows its start until opened.
      await draft.locator(".th-more").click();
      assert.equal(await draft.getAttribute("data-open"), "true");
      await tidy("a draft, open");
      await desk.shot("2-draft");

      // 「改一下」: the draft goes in the bar, which asks what should change; the turn that writes it again shows only
      // what was said, and the new draft takes the old one's place.
      await draft.locator(".nt-btn", { hasText: locale === "zh" ? "改一下" : "Change it" }).click();
      await page.waitForFunction((want) => document.querySelector(".th > .dk-ask .ask-form [role=combobox]")?.getAttribute("placeholder") === want, w.changeSay);
      await tidy("a draft in the bar");
      await field.fill(w.change);
      await field.press("Enter");
      const third = await got(3);
      assert.ok(third.goal.startsWith(w.revisePrefix));
      await page.locator(".th .said", { hasText: w.change }).waitFor();
      await page.waitForFunction((prefix) => ![...document.querySelectorAll(".th .said")].some((one) => one.textContent.includes(prefix)), w.revisePrefix);
      await page.waitForFunction((text) => document.querySelectorAll(".th-draft").length === 1 && document.querySelector(".th-draft .th-draft-body").textContent.includes(text), w.draft2.split("\n\n")[1].slice(0, 12));

      // 「定下」: the page is written; the draft is one line; the line at the foot can take it back; the side's row is
      // no longer grey.
      await page.locator(".th-draft .nt-pri").click();
      await page.locator(".th-receipt").waitFor();
      assert.ok((await page.locator(".th-receipt span").textContent()).startsWith(w.agreed));
      await page.locator(".th-draft").waitFor({ state: "detached" });
      assert.equal(desk.file(w.picture).trim(), w.draft2);
      await page.locator(".tell", { hasText: w.agreed }).waitFor();
      if (width > 1000) await page.waitForFunction(() => !document.querySelector('.gl-place[data-place="picture"]')?.dataset.none);
      await tidy("agreed");

      // The method, the same way: both agreed, the head says so, with the way to each.
      await field.fill(w.how);
      await field.press("Enter");
      await got(4);
      await page.locator(".th-draft").waitFor();
      await page.locator(".th-draft .nt-pri").click();
      await page.locator(".th-settled button").nth(1).waitFor();
      assert.equal(await page.locator(".th-head p").textContent(), w.setSub);
      assert.ok(desk.file(w.plan).includes(w.routeDraft.split("\n")[0]));
      await tidy("both agreed");
      await desk.shot("3-set");

      // The way to the big picture: its page as the main on the desk, its row lit.
      await page.locator(".th-settled button").first().click();
      await desk.at(`${thing}/p/${encodeURIComponent(w.picture)}`.replace(/%20/g, " ")).catch(async () => desk.at(`${thing}/p/${w.picture}`));
      await page.locator(".dk-sheet .nt-title").waitFor();
      assert.equal(await page.locator(".dk-sheet .nt-title").inputValue(), w.picture);
      if (width > 1000) assert.equal(await page.locator('.gl-place[data-place="picture"]').getAttribute("aria-current"), "page");

      // Both pages written: the thing's id alone now opens its overview.
      await page.goto(`${base}/#p=goal.home&item=${thing}`);
      await desk.at(`${thing}/o`);
      await page.locator(".ov").waitFor();
      // And the main thread is where it was left, a row away.
      await sideOpen(page);
      await page.locator(".gl-place[data-place=thread]").click();
      await desk.at(`${thing}/m`);
      await page.locator(".th-receipt").nth(1).waitFor();
      assert.deepEqual(broke, []);
    });
  }

  test(`The main thread (${locale}, dark): the paper and a draft read in the dark`, async (t) => {
    const desk = await open(t, locale, 1180, { colorScheme: "dark" });
    const { page, base, w, broke, thing, field, got } = desk;
    await page.goto(`${base}/#p=goal.home&item=${thing}`);
    await page.locator(".th .th-opening").waitFor();
    await field.fill(w.why);
    await field.press("Enter");
    await got(1);
    await field.fill(w.why);
    await field.press("Enter");
    await got(2);
    await page.locator(".th-draft").waitFor();
    assert.deepEqual(await untidy(page), TIDY);
    await desk.shot("dark");
    assert.deepEqual(broke, []);
  });
}
