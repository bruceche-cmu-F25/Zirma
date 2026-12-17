/** Zirma is at a thing's desk (docs/design/workbench.md §16.6, §16.11; D1; §16.17 5–7, V2; desk.md v0.5 §3). The
 * goals page has the bar under it on the folders and on a thing's Home; on its desk the bar is at the foot of the sheet
 * in use, saying what a question there is about. A question says which thing's desk it comes from and which page it is
 * about (the cover, or one of the folder's pages, as a page of the notes), and the tool that reads a desk then needs no
 * goal named. Asked on the Home, the conversation opens at its right, and the Home's 「对话」 lists it there after;
 * asked under a page, it is a sheet of its own beside it, in use, named by the question in its head; asked again under
 * it, it goes on; 「收起」 puts the middle back as it was (§16.19), and ‹ in the top bar brings it back. A conversation
 * begun on a folder's page is that page's, listed in its 「N 段对话」. Left with it in use, the Home's 「上次做到这里」
 * names it. In Chinese and English, wide and narrow, nothing overlaps; on a phone the page keeps its dock. A real home
 * node on a throwaway world; a stand-in answers for the model.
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
    root: "目标", bench: "工作台", plan: "计划", name: "面试", sentence: "三月前把常见题型过一遍", todo: "做完 146，补上 put 的淘汰", placeholder: /^问 /, ask: "桌上现在有什么？", askPage: "这一页还差什么？",
    askMore: "那下一步呢？", reply: "清单里有一件。", goals: "目标", hintThing: "问这件事…", hintPage: "问这一页…", hintMore: "接着问…", about: "面试 · 计划", back: "上一页",
  },
  en: {
    root: "Goals", bench: "Workbench", plan: "Plan", name: "Interviews", sentence: "Cover the common patterns before March", todo: "Finish 146: eviction in put", placeholder: /^Ask /, ask: "What is on the desk now?",
    askPage: "What is this page missing?", askMore: "What next, then?", reply: "One thing is on the list.", goals: "Goals", hintThing: "Ask about this thing…", hintPage: "Ask about this page…", hintMore: "Ask more…",
    about: "Interviews · Plan", back: "Previous page",
  },
};

/** Words that overlap other words or lie outside the window, on the goals page and the bar under it; the one-time hint
 * over the bar's + floats over the page by design and is not counted. */
const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .notes:not(.notes .notes), main.page > .ask")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement, style = getComputedStyle(el);
      if (!node.textContent.trim() || style.visibility === "hidden" || el.closest("[hidden], .nt-widget-source, .pick-tip") || !el.getClientRects().length) continue;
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
    asked.push({ goal: request.goal, context: request.context, thread: request.thread, desk: String(desk) });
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

/** The bar drawn at the foot of a sheet or a conversation (§16.17 5): its field. */
const footField = (page, where) => page.locator(`${where} > .dk-ask .ask-form [role=combobox]`);

for (const locale of ["zh", "en"]) {
  for (const width of [1180, 760]) {
    test(`Goals (${locale}, ${width}px): the bar under the folders and the overview, at the foot of the sheet in use on the desk; a question is a conversation at the overview's right or beside its sheet`, async (t) => {
      const { page, base, w, broke, thing, folder, field, got, under, shot } = await open(t, locale, width);
      const wide = width > 1000;
      const item = () => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item"));
      const until = async (check, message) => {
        for (const end = Date.now() + 5000; !(await check()) && Date.now() < end;) await page.waitForTimeout(40);
        assert.ok(await check(), message);
      };

      // The folders: the bar is there, as on the other pages.
      await page.goto(`${base}/#p=goal.home`);
      await field.waitFor();
      assert.match(await field.getAttribute("placeholder"), w.placeholder);
      await under("the folders");
      assert.deepEqual(await untidy(page), TIDY, "the folders");
      await shot("folders");

      // A thing's overview: the bar under it, asking about the thing; the question is from this thing's desk, with the
      // cover open.
      await page.goto(`${base}/#p=goal.home&item=${thing}`);
      await page.locator(".hm").waitFor();
      assert.equal(await field.getAttribute("placeholder"), w.hintThing);
      await under("the overview");
      assert.deepEqual(await untidy(page), TIDY, "the overview");
      await shot("overview");
      await field.fill(w.ask);
      await field.press("Enter");
      const first = await got(1);
      assert.equal(first.goal, w.ask);
      assert.deepEqual(first.context, { view: "goal.home", title: w.goals, summary: `${w.name}${locale === "zh" ? "：" : ": "}${w.sentence}`, open: { id: `${folder}/${w.bench}`, title: w.bench }, things: "note" });
      assert.match(first.desk, new RegExp(`^${w.name} \\(${thing}\\): `), "the desk's tool needs no goal named");
      assert.match(first.desk, /\nOpen on the desk now: the workbench itself\.\n/);
      assert.ok(first.desk.includes(w.todo), "what is on the cover is read");
      // It opens at the overview's right, the answer in it, the bar at its foot asking more; the overview stays beside
      // it where there is room for both. No card over the bar: the answer is in the conversation.
      const overTalk = page.locator(".ov-talk");
      await overTalk.locator(".conversation").getByText(w.reply).waitFor();
      // Every conversation's head (talk-views.md §2.1 1): its name, its first question here once the name is in, and
      // where it was opened.
      await overTalk.locator(".talk-head-title", { hasText: w.ask }).waitFor();
      assert.equal((await overTalk.locator(".talk-head-place").textContent()).trim(), w.name);
      assert.equal(await footField(page, ".ov-talk").getAttribute("placeholder"), w.hintMore);
      assert.equal(await page.locator(".ask-card").count(), 0);
      assert.equal(await page.locator(".hm").isVisible(), wide, wide ? "the overview beside it" : "too narrow: the conversation alone");
      if (wide) {
        const [left, right] = await page.evaluate(() => [".hm", ".ov-talk"].map((q) => document.querySelector(q).getBoundingClientRect().toJSON()));
        assert.ok(right.left >= left.right - 1 && right.width <= 561 && right.width < (left.width + right.width) / 2, `at the right, no wider than 560 and under half: ${JSON.stringify([left, right])}`);
      }
      assert.deepEqual(await untidy(page), TIDY, "the overview with its conversation");
      await shot("overview-talk");
      // Asked again there, it goes on.
      await footField(page, ".ov-talk").fill(w.askMore);
      await footField(page, ".ov-talk").press("Enter");
      const second = await got(2);
      assert.equal(second.thread, first.thread, "the same conversation");
      await overTalk.locator(".conversation").getByText(w.askMore).waitFor();
      // Closed, the bar is under the Home again; the conversation is the one row of the Home's 「对话」, named by its
      // first question, and pressed there it opens at the right again.
      await overTalk.locator(".talk-head .nt-ib").click();
      await overTalk.waitFor({ state: "detached" });
      await under("the overview, its conversation closed");
      const talkRow = page.locator(".hm-block[data-block=talks] .hm-row");
      await talkRow.first().waitFor();
      assert.equal(await talkRow.count(), 1);
      assert.equal((await talkRow.locator(".hm-name").textContent()).trim(), w.ask);
      await talkRow.click();
      await overTalk.locator(".conversation").getByText(w.askMore).waitFor();
      await overTalk.locator(".talk-head .nt-ib").click();
      await overTalk.waitFor({ state: "detached" });

      // One of the folder's pages: the bar is at its sheet's foot, asking about it; that page is what "this page"
      // means, as a page of the notes.
      await page.goto(`${base}/#p=goal.home&item=${encodeURIComponent(`${thing}/p/${w.plan}`)}`);
      await page.locator(".nt-doc:not([data-bench])").waitFor();
      const pageField = footField(page, ".dk-sheet[data-use]");
      await pageField.waitFor();
      assert.equal(await pageField.getAttribute("placeholder"), w.hintPage);
      assert.equal(await page.locator("main.page > .ask").count(), 0, "no bar under the page");
      const [sheetBox, lineBox] = await page.evaluate(() => [".dk-sheet[data-use]", ".dk-sheet[data-use] > .dk-ask"].map((q) => document.querySelector(q).getBoundingClientRect().toJSON()));
      assert.ok(lineBox.bottom <= sheetBox.bottom + 0.5 && lineBox.bottom >= sheetBox.bottom - 2 && lineBox.left >= sheetBox.left, `the bar is the sheet's foot: ${JSON.stringify([sheetBox, lineBox])}`);
      assert.ok(lineBox.right <= width + 0.5, "the bar is inside the window");
      assert.deepEqual(await untidy(page), TIDY, "a page of the folder");
      await shot("page-line");
      await pageField.fill(w.askPage);
      await pageField.press("Enter");
      const third = await got(3);
      assert.deepEqual(third.context.open, { id: `${folder}/${w.plan}`, title: w.plan });
      assert.equal(third.context.things, "note");
      assert.ok(third.desk.includes(`Open on the desk now: ${w.plan} [page:${folder}/${w.plan}]`), third.desk);
      assert.notEqual(third.thread, first.thread, "a new conversation");
      // It is a sheet beside the page, in use, the bar at its foot; the page stays out. Its head names it by the
      // question, and the address names it.
      const talkSheet = page.locator(".dk-sheet.dk-talk");
      await talkSheet.locator(".conversation").getByText(w.reply).waitFor();
      assert.equal(await talkSheet.getAttribute("data-use"), "true");
      await talkSheet.locator(".talk-head-title", { hasText: w.askPage }).waitFor();
      assert.equal((await talkSheet.locator(".talk-head-place").textContent()).trim(), w.about);
      assert.equal(await footField(page, ".dk-sheet.dk-talk").getAttribute("placeholder"), w.hintMore);
      // The bar moved with its cursor: the next words go straight on.
      await until(() => footField(page, ".dk-sheet.dk-talk").evaluate((el) => el === document.activeElement), "the cursor came along to the conversation's foot");
      assert.equal(await page.locator(".dk-sheet:not(.dk-talk)").count(), 1, "the page stays out");
      // Beside it while the desk has room for two (Desk.tsx ONE_UNDER); else the conversation alone.
      const room = await page.locator(".dk").evaluate((el) => el.getBoundingClientRect().width);
      assert.equal(await page.locator(".dk-sheet:not(.dk-talk)").isVisible(), room >= 820, `the page ${room >= 820 ? "beside it" : "put by"} on a desk ${room}px wide`);
      await until(async () => (await item()) === `${thing}/t/${third.thread}`, "the address names the conversation");
      assert.equal(await page.locator(".topbar .dk-name").count(), 0, "the top bar is the app's own");
      assert.equal(await page.locator(".ask-card").count(), 0);
      assert.deepEqual(await untidy(page), TIDY, "the conversation beside the page");
      await shot("page-talk");
      // Asked under it, it goes on, about the same page.
      await footField(page, ".dk-sheet.dk-talk").fill(w.askMore);
      await footField(page, ".dk-sheet.dk-talk").press("Enter");
      const fourth = await got(4);
      assert.equal(fourth.thread, third.thread);
      assert.deepEqual(fourth.context.open, { id: `${folder}/${w.plan}`, title: w.plan });
      await talkSheet.locator(".conversation").getByText(w.askMore).waitFor();
      assert.equal(await talkSheet.count(), 1);

      // 「收起」: the middle as it was before the question, the bar back at the page.
      await page.locator(".dk .dk-off").click();
      await talkSheet.waitFor({ state: "detached" });
      await pageField.waitFor();
      await until(async () => (await item()) === `${thing}/p/${w.plan}`, "the address names the page again");
      // The conversation begun here is this page's: the home node files it under the note, and the page's 「N 段对话」
      // lists it (on a desk a page has no foot of talks, §16.18 4).
      const refs = async (module) => (await (await fetch(`${base}/api/refs?${new URLSearchParams({ module, id: `${folder}/${w.plan}` })}`)).json()).conversations.length;
      for (const end = Date.now() + 3000; (await refs("note")) < 1 && Date.now() < end;) await page.waitForTimeout(50);
      assert.deepEqual([await refs("note"), await refs("goal")], [1, 0]);
      assert.equal(await page.locator(".dk-sheet #page-talks, .dk-sheet .nt-steps").count(), 0, "no foot of talks, no previous and next");
      await page.locator(".dk-sheet[data-use] .nt-top .nt-jump").click();
      await page.locator(".dk-sheet[data-use] .talks-menu").getByText(w.askPage).waitFor();
      await page.keyboard.press("Escape");
      await page.locator(".talks-menu").waitFor({ state: "detached" });
      assert.deepEqual(await untidy(page), TIDY, "folded");
      await shot("folded");
      // ‹ in the top bar brings it back, in use, beside the page it was asked about.
      await page.getByRole("button", { name: w.back }).click();
      await talkSheet.locator(".conversation").getByText(w.askMore).waitFor();
      assert.equal(await talkSheet.getAttribute("data-use"), "true");
      assert.equal(await page.locator(".dk-sheet:not(.dk-talk)").count(), 1, "the page it was about comes back with it");
      await until(async () => (await item()) === `${thing}/t/${third.thread}`, "the address names the conversation again");
      // Left with the conversation in use, the Home's 「上次做到这里」 names the page and the conversation as they stood,
      // left first, the conversation by its title, with its icon. Where the side is a drawer, it is opened first.
      if ((await page.locator(".dk-chip").count()) && !(await page.locator(".notes[data-drawer]").count())) await page.locator(".dk-chip").first().click();
      await page.locator(".gl-place[data-place=home]").click();
      const halves = page.locator(".hm-block[data-block=last] .hm-last .hm-half");
      await until(async () => ((await halves.last().locator(".hm-name").textContent().catch(() => "")) ?? "").trim() === w.askPage, "「上次做到这里」 names the conversation");
      assert.deepEqual((await halves.locator(".hm-name").allTextContents()).map((one) => one.trim()), [w.plan, w.askPage]);
      assert.equal(await halves.last().locator(".hm-ic svg").count(), 1);
      // Where the side was a drawer, it folds away as the overview comes: measured once it has.
      await until(async () => !(await page.locator(".notes[data-drawer]").count()), "the drawer folded away");
      await page.waitForTimeout(400);
      assert.deepEqual(await untidy(page), TIDY, "the overview, the conversation to go back to");
      await shot("next-talk");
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
