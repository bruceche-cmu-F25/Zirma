/** Zirma is at a thing's desk (docs/design/workbench.md §16.6, §16.11; D1). The goals page has the bar under it, on
 * the folders and in an open folder: a question asked there says which thing's desk it comes from and which page is
 * in the middle (the cover, or one of the folder's pages, as a page of the notes), and the tool that reads a desk
 * then needs no goal named. A conversation begun on a folder's page is listed at that page's foot. The bar is under
 * the page and inside the window, in Chinese and English, wide and narrow; on a phone the page keeps its dock and
 * nothing overlaps. A real home node on a throwaway world; a stand-in answers for the model.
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
  zh: { root: "目标", bench: "工作台", plan: "计划", name: "面试", sentence: "三月前把常见题型过一遍", todo: "做完 146，补上 put 的淘汰", placeholder: /^问 /, ask: "桌上现在有什么？", askPage: "这一页还差什么？", reply: "清单里有一件。", goals: "目标" },
  en: { root: "Goals", bench: "Workbench", plan: "Plan", name: "Interviews", sentence: "Cover the common patterns before March", todo: "Finish 146: eviction in put", placeholder: /^Ask /, ask: "What is on the desk now?", askPage: "What is this page missing?", reply: "One thing is on the list.", goals: "Goals" },
};

/** Words that overlap other words or lie outside the window, on the goals page and the bar under it. */
const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .notes, main.page > .ask")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement, style = getComputedStyle(el);
      if (!node.textContent.trim() || style.visibility === "hidden" || el.closest("[hidden], .nt-widget-source") || !el.getClientRects().length) continue;
      let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
      for (let up = el; up && up !== document.body; up = up.parentElement) {
        if (getComputedStyle(up).overflowX === "visible") continue;
        const edge = up.getBoundingClientRect();
        clip = { left: Math.max(clip.left, edge.left), top: Math.max(clip.top, edge.top), right: Math.min(clip.right, edge.right), bottom: Math.min(clip.bottom, edge.bottom) };
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        const box = { left: Math.max(rect.left, clip.left), top: Math.max(rect.top, clip.top), right: Math.min(rect.right, clip.right), bottom: Math.min(rect.bottom, clip.bottom) };
        if (box.right - box.left >= 1 && box.bottom - box.top >= 1) seen.push({ el, box });
      }
    }
  }
  let overlaps = 0, outside = 0;
  for (let i = 0; i < seen.length; i++) {
    const a = seen[i];
    if (a.box.right > innerWidth + 1 || a.box.left < -1) outside++;
    for (let j = i + 1; j < seen.length; j++) {
      const b = seen[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 2 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 3) overlaps++;
    }
  }
  return { overlaps, outside };
});
const TIDY = { overlaps: 0, outside: 0 };

/** A throwaway world with one thing to work on (a cover, a plan, a to-do on it), and a stand-in for the model that
 * keeps what each question came with and what the desk's tool said when called with no goal named. */
async function open(t, locale, width, height = 800) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "workbench-line");
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
  const w = WORDS[locale];
  const asked = [];
  const { home, base, op } = await serve({ modules: [todoModule, notes, goals], engine: { submit: async (request, signal) => {
    const desk = await request.tools.find((tool) => tool.name === "goal_desk").execute({}, signal);
    asked.push({ goal: request.goal, context: request.context, desk: String(desk) });
    return { reply: w.reply };
  } } });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const thing = (await op("goal.create", { name: w.name, sentence: w.sentence, template: "exam" })).id;
  const folder = `${w.root}/${w.name}`;
  await op("goal.attach", { id: thing, part: `todo:${(await op("todo.add", { title: w.todo })).id}` });

  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN" });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  const bar = page.locator("main.page > .ask");
  const field = bar.locator(".ask-form [role=combobox]");
  return {
    page, base, w, broke, thing, folder, bar, field,
    /** The question that reached the stand-in, once `count` have. */
    async got(count) {
      const until = Date.now() + 5000;
      while (asked.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(asked.length, count, "the question reached the engine");
      return asked[count - 1];
    },
    /** The bar is a row under the page's body and inside the window. Measured until it holds (at most 3 s): a slow
     * machine lays the page out late. */
    async under(message) {
      const measure = async () => [await page.locator("main.page > .page-body").boundingBox(), await bar.locator(".ask-form").boundingBox()];
      let [body, row] = await measure();
      for (const until = Date.now() + 3000; (!body || !row || row.y < body.y + body.height - 1) && Date.now() < until; [body, row] = await measure()) await page.waitForTimeout(50);
      assert.ok(body && row && row.y >= body.y + body.height - 1, `${message}: the bar is under the page ${JSON.stringify({ body, row })}`);
      assert.ok(row.x >= 0 && row.x + row.width <= page.viewportSize().width + 0.5, `${message}: the bar is inside the window`);
    },
    shot: async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `workbench-line-${locale}-${width}-${name}.png`) }); },
  };
}

for (const locale of ["zh", "en"]) {
  for (const width of [1180, 760]) {
    test(`Goals (${locale}, ${width}px): the bar is under the folders and under an open folder; a question says whose desk and which page`, async (t) => {
      const { page, base, w, broke, thing, folder, field, got, under, shot } = await open(t, locale, width);

      // The folders: the bar is there, as on the other pages.
      await page.goto(`${base}/#p=goal.home`);
      await field.waitFor();
      assert.match(await field.getAttribute("placeholder"), w.placeholder);
      await under("the folders");
      assert.deepEqual(await untidy(page), TIDY, "the folders");
      await shot("folders");

      // An open folder, on its cover: asked from here, the question is from this thing's desk, with the cover open.
      await page.goto(`${base}/#p=goal.home&item=${thing}`);
      await page.locator(".nt-doc[data-bench]").waitFor({ state: "attached" });
      await under("the cover");
      assert.deepEqual(await untidy(page), TIDY, "the cover");
      await shot("cover");
      await field.fill(w.ask);
      await field.press("Enter");
      const first = await got(1);
      assert.equal(first.goal, w.ask);
      assert.deepEqual(first.context, { view: "goal.home", title: w.goals, summary: `${w.name}${locale === "zh" ? "：" : ": "}${w.sentence}`, open: { id: `${folder}/${w.bench}`, title: w.bench }, things: "note" });
      assert.match(first.desk, new RegExp(`^${w.name} \\(${thing}\\): `), "the desk's tool needs no goal named");
      assert.match(first.desk, /\nOpen on the desk now: the workbench itself\.\n/);
      assert.ok(first.desk.includes(w.todo), "what is on the cover is read");
      await page.locator(".ask-over, .zirma-panel").first().waitFor();
      assert.deepEqual(await untidy(page), TIDY, "the cover, answered");
      await shot("cover-answered");

      // One of the folder's pages: that page is what "this page" means, as a page of the notes.
      await page.goto(`${base}/#p=goal.home&item=${encodeURIComponent(`${thing}/p/${w.plan}`)}`);
      await page.locator(".nt-doc:not([data-bench])").waitFor();
      await under("a page of the folder");
      await field.fill(w.askPage);
      await field.press("Enter");
      const second = await got(2);
      assert.deepEqual(second.context.open, { id: `${folder}/${w.plan}`, title: w.plan });
      assert.equal(second.context.things, "note");
      assert.ok(second.desk.includes(`Open on the desk now: ${w.plan} [page:${folder}/${w.plan}]`), second.desk);
      // The conversation begun here is this page's: the home node files it under the note, wherever it was open.
      const refs = async (module) => (await (await fetch(`${base}/api/refs?${new URLSearchParams({ module, id: `${folder}/${w.plan}` })}`)).json()).conversations.length;
      for (const until = Date.now() + 3000; (await refs("note")) < 1 && Date.now() < until;) await page.waitForTimeout(50);
      assert.deepEqual([await refs("note"), await refs("goal")], [1, 0]);
      // And the page lists it at its foot, as a page of the notes does.
      await page.locator("#page-talks").getByText(w.askPage).waitFor();
      assert.deepEqual(await untidy(page), TIDY, "a page of the folder, answered");
      await shot("page-answered");
      assert.deepEqual(broke, []);
    });
  }

  test(`Goals (${locale}, a phone): the page keeps its dock, and nothing overlaps`, async (t) => {
    const { page, base, thing, broke, shot } = await open(t, locale, 390, 780);
    await page.goto(`${base}/#p=goal.home&item=${thing}`);
    await page.locator(".nt-doc[data-bench]").waitFor({ state: "attached" });
    await page.locator(".dock-zirma").first().waitFor();
    assert.deepEqual(await untidy(page), TIDY);
    await shot("phone");
    assert.deepEqual(broke, []);
  });
}
