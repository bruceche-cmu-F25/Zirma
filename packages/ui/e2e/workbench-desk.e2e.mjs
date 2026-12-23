/** A thing's Desk (docs/design/desk.md v0.3 §6, §14, v0.5 §3, v0.6; its own address, `<id>/d`). The folder's side has
 * its search, its two places, Home and Desk, the one shown lit, and the folder's pages, the one in use lit and, with two
 * out, each said 左 or 右 (§3.6). A page dragged from there goes beside or in a page's place; the place beside a lone
 * page opens a chooser (§6). A page pressed in the Home's
 * 「笔记」, or found in the side's search, is the main; 「放在旁边」 on a row of the Home puts another beside it, and both
 * can be written in; the top bar is the app's own. A question borrows the place beside the page it was asked under,
 * which stays where it stood; 「收起」 gives back what was there, and ‹ brings the conversation back. 「对调」 changes
 * sides, 「专注」 shows the one in use alone, its name and the other's in its head to turn to. A link in the main opens
 * beside it; a page found in the side takes the place of the one in use and the other stays; ‹ › go back through what
 * the middle showed; 「收起」 puts away what is beside. The side's 「桌面」 names what the Desk was left with, left
 * first, under its name, and leads back to it (v0.7 §3.2). No folder colour on the desk. The thing in use is the page's address, so a question from
 * the bar is about that one. The desk is as it was left when the folder opens again. The seam between two is dragged
 * to share the width (§16.16). A narrow window folds the side away, and a desk too narrow for two shows the one in
 * use. A phone has no desk. In Chinese and English; no words overlap.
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
  zh: { root: "目标", bench: "工作台", plan: "计划", name: "面试", sentence: "三月前把常见题型过一遍", solution: "LRU 题解", material: "缓存淘汰的几种做法", outside: "读书笔记", typed: "先写最简单的版本。", ask: "这一页还差什么？", reply: "还差一个例子。", beside: "放在旁边", none: "从左边点一页，或拖过来", back: "上一页", next: "下一页", swap: "左右对调", focus: "只看这一页", unfocus: "两页并排", left: "左", right: "右", on: "在桌上", here: "换掉这一页" },
  en: { root: "Goals", bench: "Workbench", plan: "Plan", name: "Interviews", sentence: "Cover the common patterns before March", solution: "LRU write-up", material: "Ways to evict a cache", outside: "Reading notes", typed: "Start with the simplest version.", ask: "What is this page missing?", reply: "An example.", beside: "Put beside", none: "Pick a page on the left, or drag one here", back: "Previous page", next: "Next page", swap: "Swap sides", focus: "Just this one", unfocus: "Side by side", left: "Left", right: "Right", on: "On the desk", here: "Put it here instead" },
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
  /** The pages shown, left then right: each one's name, and `:use` on the one in use. */
  const row = async () => (await middle()).map((one) => `${one.title}${one.use ? ":use" : ""}`);
  const item = () => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item"));
  /** The name of one of the two in the shown page's head, while only one shows. */
  const name = (title) => page.locator(".dk .dk-switch-one").filter({ hasText: title });
  /** The thing's Home, by its place in the folder's side (opened first where the side is folded into a drawer). */
  const toHome = async () => {
    if (!(await page.locator(".hm").count())) {
      if ((await page.locator(".dk-chip").count()) && !(await page.locator(".notes[data-drawer]").count())) await page.locator(".dk-chip").first().click();
      await page.locator(".gl-place[data-place=home]").click();
      // Where the side is a drawer, 「主页」 folds it away: it slides shut over the page, and on a runner that draws
      // frames slowly it is still there when the next step looks, its names lying over the page's words.
      await page.waitForFunction(() => [...document.querySelectorAll(".notes[data-part=side]:not([data-side]) > .nt-side")]
        .every((side) => getComputedStyle(side).visibility === "hidden"));
    }
    await page.locator(".hm-block[data-block=notes] li.hm-item").first().waitFor();
  };
  /** A page's row in the Home's 「笔记」, newest first: 「全部 N」 pressed when it is not among the newest few. */
  const homeRow = async (title) => {
    await toHome();
    const notes = page.locator(".hm-block[data-block=notes]");
    const one = notes.locator("li.hm-item").filter({ has: page.locator(".hm-name", { hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) });
    if (!(await one.count()) && (await notes.locator(".hm-all[aria-expanded=false]").count())) await notes.locator(".hm-all").click();
    await one.waitFor();
    return one;
  };
  /** The page pressed on the Home: on the Desk in place of the one in use. */
  const fromHome = async (title) => (await homeRow(title)).locator(".hm-row").click();
  /** 「放在旁边」 on the page's row of the Home: beside the one in use, which stays. */
  const besideFromHome = async (title) => {
    const row = await homeRow(title);
    await row.hover();
    await row.getByRole("button", { name: w.beside }).click();
  };
  /** The page's name typed in the folder's side search, and Enter: in place of the one in use. */
  const found = async (title) => {
    const field = page.locator(".nt-side .nt-find input");
    await field.fill(title);
    await field.press("Enter");
  };
  /** What the side's 「桌面」 says is out on the Desk: the names under it, left then right. */
  const last = () => page.locator(".gl-place[data-place=desk] .gl-out > span").allTextContents();
  return {
    page, base, w, broke, thing, folder, sheets, middle, row, item, name, op, toHome, homeRow, fromHome, besideFromHome, found, last,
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

/** After a question: the conversation borrows the place beside the page it was asked under, in use, `during` left
 * then right (a conversation has no title: null); 「收起」 in the right page's head puts it away and brings back what was beside
 * before, `before` left then right. */
async function talkedAndPutBack(page, shows, during, before) {
  const talk = page.locator(".dk-sheet.dk-talk");
  await talk.locator(".conversation .reply-text").first().waitFor();
  assert.equal(await talk.getAttribute("data-use"), "true");
  await shows(during, "the conversation beside the page asked under");
  // No row of the desk's own over the two: 「收起」 stands in the head of the page at the right, the folder's name
  // nowhere over them (the side is open).
  assert.equal(await page.locator(".dk-strip").count(), 0);
  const right = page.locator(".dk-sheet[data-side=right]");
  assert.equal(await right.locator(":is(.nt-top-in, .talk-head-tools, .dk-web-bar) .dk-off").count(), 1);
  assert.equal(await page.locator(".dk-sheet[data-side=left] .dk-off").count(), 0);
  await right.locator(".dk-off").click();
  await talk.waitFor({ state: "detached" });
  await shows(before, "put away: what was beside before is back");
}

for (const locale of ["zh", "en"]) {
  test(`A desk (${locale}, 1180px): a page from the side is the main, one goes beside it, each page brings back what stood beside it, ‹ › step back`, async (t) => {
    const { page, base, w, broke, thing, folder, sheets, row, item, name, toHome, homeRow, fromHome, besideFromHome, found, last, shows, got, shot } = await open(t, locale, 1180);
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.locator(".dk-mid").waitFor();
    // Whose desk it is is said once, at the head of the side; nothing is in the middle, and the middle says how a page
    // comes to it. The bar holds the desk tabs. The sheets need no extra row above them. The page keeps its own colour, not the folder's.
    assert.equal(await page.locator(".gl-fhead .gl-fname b").textContent(), w.name);
    assert.equal(await page.locator(".gl-objb").count(), 0);
    assert.equal(await page.locator(".dk-spread-none").textContent(), w.none);
    assert.equal(await page.locator(".topbar .dk-name, .topbar .dk-title").count(), 0);
    // No row of the desk's own over the middle (desk.md §14): its buttons stand in the pages' heads.
    assert.equal(await page.locator(".dk-strip").count(), 0);
    assert.equal(await page.locator(".gl-place[data-place=desk]").getAttribute("aria-current"), "page");
    /** The page's own colour, as a plain page has it (tokens.css --bg). */
    const own = await page.evaluate(() => { const probe = document.createElement("i"); probe.style.background = "var(--bg)"; document.body.append(probe); const colour = getComputedStyle(probe).backgroundColor; probe.remove(); return colour; });
    const under = () => page.locator("main.page").evaluate((main) => getComputedStyle(main).backgroundColor);
    assert.equal(await under(), own);
    assert.equal(await page.locator("main.page").getAttribute("data-k"), "violet", "the goals' own slot, not the thing's");
    assert.equal(await page.locator(".dk[data-k]").count(), 0);
    assert.equal(await page.locator(".gl-tab [aria-current]").count(), 1);
    assert.equal(await page.locator(".dk-tab, .gl-place small").count(), 0);
    assert.deepEqual(await untidy(page), TIDY, "nothing in the middle");
    await shot("bench");

    // The Home is the side's other place: nothing is out on the Desk yet, so nothing to go on with, and no page to put
    // beside one in use.
    await page.locator(".gl-place[data-place=home]").click();
    await page.locator(".hm").waitFor();
    assert.equal(await page.locator(".gl-place[data-place=home]").getAttribute("aria-current"), "page");
    assert.equal(await page.locator(".hm-block[data-block=last]").count(), 0, "no way back on the Home itself");
    assert.deepEqual(await last(), [], "「桌面」 names nothing before the Desk is used");
    // From the Home a page is the main: the Desk is shown and lit in the side, one sheet, and the address names it.
    await fromHome(w.solution);
    await shows([w.solution], "a page from the Home is the main");
    assert.deepEqual(await row(), [`${w.solution}:use`]);
    assert.equal(await item(), `${thing}/p/${w.solution}`);
    assert.equal(await page.locator(".gl-place[data-place=desk]").getAttribute("aria-current"), "page");
    assert.equal(await page.locator(".gl-place[data-place=home]").getAttribute("aria-current"), null);
    // The side lists the folder's pages, the one in use lit, and nothing of the desk's own (desk.md v0.6 §3.6); with
    // one page out, the place beside it says how another comes there.
    assert.equal(await page.locator(".nt-side .dk-side-row").count(), 0);
    assert.deepEqual(await page.locator(".nt-side .nt-node[data-current] .nt-name").allTextContents(), [w.solution]);
    assert.equal(await page.locator(".nt-side .nt-by").count(), 0, "one page out: no sides to say");
    assert.equal(await page.locator(".dk-sheet .dk-off span").textContent(), w.beside);
    assert.deepEqual(await untidy(page), TIDY, "one page in the middle");
    await shot("one");

    // Another found in the side's search takes its place.
    await found(w.plan);
    await page.locator(".gl-preview [data-half=main]").click();
    await shows([w.plan], "another page from the side's search is the main in its place");
    assert.deepEqual(await row(), [`${w.plan}:use`]);

    // 「放在旁边」 on a row of the Home: the page goes beside the main, which stays in use, and the Desk is shown.
    await besideFromHome(w.solution);
    const two = await shows([w.plan, w.solution], "put beside from the Home");
    assert.deepEqual(two.map((one) => one.use), [true, false]);
    assert.deepEqual(await row(), [`${w.plan}:use`, w.solution]);
    assert.equal(await item(), `${thing}/p/${w.plan}`);
    assert.deepEqual(await untidy(page), TIDY, "two side by side");
    await shot("two");
    // Back on the Home, the side's 「桌面」 names the two, left first; a page out on the Desk has no 「放在旁边」, another
    // has. 「桌面」 pressed, the Desk is as it was.
    await toHome();
    assert.deepEqual(await last(), [w.plan, w.solution]);
    assert.equal(await (await homeRow(w.plan)).locator(".hm-beside").count(), 0);
    assert.equal(await (await homeRow(w.solution)).locator(".hm-beside").count(), 0);
    assert.equal(await (await homeRow(w.material)).locator(".hm-beside").count(), 1);
    assert.deepEqual(await untidy(page), TIDY, "the Home, the Desk used");
    await shot("home-last");
    await page.locator(".gl-place[data-place=desk]").click();
    assert.deepEqual((await shows([w.plan, w.solution], "back to the Desk as it was")).map((one) => one.use), [true, false]);

    // Writing in the page beside makes it the one in use: the address follows, and a question is about that page, with
    // the main named.
    const right = sheets.filter({ has: page.locator(".nt-title", { hasText: w.solution }) });
    await right.locator(".nt-doc").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(w.typed);
    assert.deepEqual((await shows([w.plan, w.solution])).map((one) => one.use), [false, true]);
    assert.deepEqual(await row(), [w.plan, `${w.solution}:use`]);
    assert.equal(await item(), `${thing}/p/${w.solution}`);
    await right.locator(".nt-doc").evaluate((doc) => { doc.dataset.probe = "kept"; });
    const field = page.locator(".dk-sheet[data-use] > .dk-ask .ask-form [role=combobox]");
    await field.fill(w.ask);
    await field.press("Enter");
    const first = await got(1);
    const { at, ...shown } = first.context.open;
    assert.deepEqual(shown, { id: `${folder}/${w.solution}`, title: w.solution });
    assert.equal(typeof at, "string", "with where the cursor is in it (notes-links-chats.md §5)");
    assert.equal(first.context.things, "note");
    assert.ok(first.context.summary.includes(w.plan), `the page beside is named: ${first.context.summary}`);
    // The answer borrows the place beside the page asked under, which stays where it stood (right): the plan gives way
    // to it. Nothing was drawn again, what was typed is kept. Put away, the plan is back where it was.
    await talkedAndPutBack(page, shows, [null, w.solution], [w.plan, w.solution]);
    assert.equal(await page.locator(".dk-sheet .nt-doc[data-probe=kept]").count(), 1, "the sheet was moved, not drawn again");
    assert.ok((await page.locator(".dk-sheet .nt-doc[data-probe=kept]").textContent()).includes(w.typed));
    // Put away, the conversation is one step back: ‹ in the top bar brings it beside again, as it stood when 「收起」
    // was pressed in the write-up's head (which that press made the one in use), and › puts it away again.
    const back = page.getByRole("button", { name: w.back }), next = page.getByRole("button", { name: w.next });
    await back.click();
    await shows([null, w.solution], "‹: the conversation beside again");
    assert.deepEqual(await row(), ["null", `${w.solution}:use`]);
    await next.click();
    await shows([w.plan, w.solution], "›: put away again");
    await shot("two-asked");

    // 「对调」: the two change sides, each keeping its sheet; the write-up stays in use.
    await page.getByRole("button", { name: w.swap }).click();
    assert.deepEqual(await row(), [`${w.solution}:use`, w.plan]);
    assert.ok((await page.locator(".dk-sheet .nt-doc[data-probe=kept]").textContent()).includes(w.typed), "swapped, not drawn again");

    // A link in the main opens what it names beside it, in place of what was there; the main stays in use.
    await page.locator(".dk-sheet[data-use] .nt-doc").getByText(w.material, { exact: true }).click();
    const linked = await shows([w.solution, w.material], "a link opens beside");
    assert.deepEqual(linked.map((one) => one.use), [true, false]);
    await shot("linked");

    // A page found in the side takes the place of the one in use; the other stays as it is.
    await found(w.plan);
    await page.locator(".gl-preview-body").waitFor();
    await page.keyboard.press("Escape");
    await shows([w.solution, w.material], "a preview leaves both sides alone");
    await found(w.plan);
    await page.locator(".gl-preview [data-half=main]").click();
    await shows([w.plan, w.material], "the plan in the place of the write-up, in use");
    assert.deepEqual(await row(), [`${w.plan}:use`, w.material]);
    await sheets.filter({ has: page.locator(".nt-title", { hasText: w.material }) }).locator(".nt-doc").click();
    await found(w.solution);
    await page.locator(".gl-preview [data-half=beside]").click();
    await shows([w.plan, w.solution], "the write-up in the place of the material, in use");
    assert.deepEqual(await row(), [w.plan, `${w.solution}:use`]);
    assert.equal(await item(), `${thing}/p/${w.solution}`);

    // The top bar's ‹ › go back through what the middle showed, and forward again.
    await back.click();
    await shows([w.plan, w.material], "‹ goes back to what the middle showed");
    assert.equal(await item(), `${thing}/p/${w.material}`);
    await next.click();
    await shows([w.plan, w.solution], "› forward again");

    // 「专注」: the one in use alone; the page's head names both, and the other pressed is shown instead. Side by side again,
    // the two are as they were.
    await page.getByRole("button", { name: w.focus }).click();
    await shows([w.solution], "focused: the one in use alone");
    await name(w.plan).click();
    await shows([w.plan], "the other, by its name in the page's head");
    assert.equal(await item(), `${thing}/p/${w.plan}`);
    assert.deepEqual(await untidy(page), TIDY, "one of two, focused");
    await shot("focus");
    await page.getByRole("button", { name: w.unfocus }).click();
    assert.deepEqual(await row(), [`${w.plan}:use`, w.solution]);

    // 「收起」 puts away what is beside, and the main has the middle; the side's 「桌面」 names the one.
    await page.locator(".dk .dk-off").click();
    await shows([w.plan], "put away");
    assert.deepEqual(await row(), [`${w.plan}:use`]);
    assert.deepEqual(await untidy(page), TIDY, "one page");
    await toHome();
    assert.deepEqual(await last(), [w.plan]);
    assert.deepEqual(broke, []);
  });
}

for (const locale of ["zh", "en"]) {
  test(`A desk (${locale}): the folder opens again as it was left, and a page from outside the folder can be the main`, async (t) => {
    const { page, base, w, broke, thing, row, item, found, besideFromHome, last, shows, got, shot, sheets } = await open(t, locale, 1180);
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.locator(".dk-mid").waitFor();
    await found(w.solution);
    await shows([w.solution]);
    await besideFromHome(w.plan);
    await shows([w.solution, w.plan]);
    // The page beside in use when the window is closed.
    await sheets.filter({ has: page.locator(".nt-title", { hasText: w.plan }) }).locator(".nt-title").click();
    assert.equal(await item(), `${thing}/p/${w.plan}`);

    // Loaded again at the same address: the same two, on the same sides, the same one in use.
    await page.reload();
    assert.deepEqual((await shows([w.solution, w.plan], "after a reload")).map((one) => one.use), [false, true]);
    assert.deepEqual(await row(), [w.solution, `${w.plan}:use`]);
    // The desk's own address typed and loaded by hand (`<id>/d`): the desk as it was left; nothing is emptied.
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.reload();
    assert.deepEqual((await shows([w.solution, w.plan], "its own address, loaded again")).map((one) => one.use), [false, true]);
    assert.deepEqual(await row(), [w.solution, `${w.plan}:use`]);

    // The folder itself goes straight back to the last desk, including the active side.
    await page.locator(".gl-fback").click();
    await page.locator(`.gl-folder[data-id="${thing}"]`).click();
    assert.deepEqual((await shows([w.solution, w.plan], "opened from its folder")).map((one) => one.use), [false, true]);
    assert.deepEqual(await last(), [w.solution, w.plan]);
    assert.match(await item(), new RegExp(`^${thing}/d/b[0-9a-f]{16}/p/${w.plan}$`));

    // A page of the notes from outside the folder, by its own address on this desk: it is the main, the page beside
    // stays, it is shown as the notes show it, and a question is about it.
    await page.goto(`${base}/#p=goal.home&item=${encodeURIComponent(`${thing}/n/${w.outside}`)}`);
    const out = await shows([w.outside, w.plan], "a page from outside the folder is the main");
    assert.deepEqual(out.map((one) => one.use), [true, false]);
    const field = page.locator(".dk-sheet[data-use] > .dk-ask .ask-form [role=combobox]");
    await field.fill(w.ask);
    await field.press("Enter");
    const asked = await got(1);
    assert.deepEqual(asked.context.open, { id: w.outside, title: w.outside });
    await page.locator(".dk-sheet.dk-talk .conversation .reply-text").first().waitFor();
    assert.deepEqual(await untidy(page), TIDY, "a page from outside, asked about");
    await shot("outside");
    await talkedAndPutBack(page, shows, [w.outside, null], [w.outside, w.plan]);

    // A page deleted while it was beside leaves the desk.
    const plan = sheets.filter({ has: page.locator(".nt-title", { hasText: w.plan }) });
    await plan.locator(".nt-menu-wrap > .nt-ib").click();
    await plan.locator(".nt-menu").getByRole("menuitem").last().click();
    await shows([w.outside], "its page deleted, the sheet is gone");
    assert.deepEqual(await row(), [`${w.outside}:use`]);
    assert.deepEqual(broke, []);
  });

  test(`A desk (${locale}, 880px): the side is folded away and the desk has the width; a desk too narrow for two shows the one in use`, async (t) => {
    const { page, base, w, broke, thing, besideFromHome, name, shows, shot } = await open(t, locale, 880);
    /** The two names in the page's head, left then right, `:use` on the one shown. */
    const names = () => page.evaluate(() => [...document.querySelectorAll(".dk .dk-switch-one")].map((one) => `${one.querySelector("span").textContent}${one.getAttribute("aria-pressed") === "true" ? ":use" : ""}`));
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.locator(".dk-mid").waitFor();
    // With the side folded, Pages stands over the empty desk (and later first in the left page's head),
    // and opens the side as a drawer.
    assert.equal(await page.locator(".sidebar .nt-side").count(), 0);
    const drawer = page.locator(".notes[data-part=side] > .nt-side");
    assert.equal(await drawer.evaluate((nav) => getComputedStyle(nav).visibility), "hidden");
    const desk = await page.locator(".dk").boundingBox();
    assert.ok(desk.width > 860, `the desk has the window's width: ${desk.width}`);
    assert.equal(await page.locator(".gl-goal-home").textContent(), w.name);
    assert.equal(await page.locator(".dk-chip b").textContent(), locale === "zh" ? "页面" : "Pages");
    assert.deepEqual(await untidy(page), TIDY, "nothing in the middle, side folded");
    await shot("bench");
    await page.locator(".dk-chip").click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".notes[data-part=side] > .nt-side")).visibility === "visible");
    await page.waitForTimeout(320);
    await shot("drawer");
    // A page found in its search, pressed among what was found, is the main, and the drawer is gone.
    await drawer.locator(".nt-find input").fill(w.solution);
    await drawer.locator(".nt-found .nt-node-main").filter({ hasText: w.solution }).click();
    await shows([w.solution]);
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".notes[data-part=side] > .nt-side")).visibility === "hidden");
    // The Home, by its place in the drawer, which folds away as it goes; 「放在旁边」 on a row there brings the Desk back,
    // the page beside the one in use.
    await besideFromHome(w.plan);
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".notes[data-part=side] > .nt-side")).visibility === "hidden");
    // 880 wide is room for two.
    await shows([w.solution, w.plan], "two side by side at 880");
    assert.deepEqual(await untidy(page), TIDY, "two side by side, side folded");
    await shot("two");

    // The app's sidebar unfolded from the top bar: the pages are a column again, the desk is narrower than two
    // need, and shows the one in use; the other is one press away, its name in the page's head.
    await page.locator(".topbar button").first().click();
    await page.locator(".sidebar .nt-side").waitFor();
    await page.waitForFunction(() => document.querySelector(".dk").getBoundingClientRect().width < 820);
    await shows([w.solution], "one at a time on a narrow desk");
    assert.equal(await page.locator(".dk-chip").count(), 0);
    await page.locator(".dk .dk-switch").waitFor();
    assert.deepEqual(await names(), [`${w.solution}:use`, w.plan]);
    assert.deepEqual(await untidy(page), TIDY, "one at a time");
    await shot("narrow");
    await name(w.plan).click();
    await shows([w.plan], "the other, pressed in the strip");
    assert.deepEqual(await names(), [w.solution, `${w.plan}:use`]);
    assert.deepEqual(await untidy(page), TIDY, "the other of the two");
    assert.deepEqual(broke, []);
  });

  test(`A desk (${locale}, a phone): no desk; the folder is its cover and its pages, as before`, async (t) => {
    const { page, base, w, broke, thing, shot } = await open(t, locale, 390, 780);
    await page.goto(`${base}/#p=goal.home&item=${thing}`);
    await page.locator(".nt-doc[data-bench]").waitFor({ state: "attached" });
    assert.equal(await page.locator(".dk, .dk-title").count(), 0);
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
    const { page, base, w, broke, thing, found, besideFromHome, shows, shot } = await open(t, locale, 1180);
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.locator(".dk-mid").waitFor();
    await found(w.solution);
    await shows([w.solution]);
    assert.equal(await page.locator(".dk-seam").count(), 0, "one page: no seam");
    await besideFromHome(w.plan);
    await shows([w.solution, w.plan]);
    const seam = page.locator(".dk-seam");
    /** The two sheets' widths, left then right, and the seam's own say. */
    const widths = () => page.evaluate(() => ({
      sheets: [...document.querySelectorAll(".dk-mid > .dk-sheet")].map((sheet) => sheet.getBoundingClientRect()).sort((a, b) => a.left - b.left).map((box) => Math.round(box.width)),
      now: document.querySelector(".dk-seam")?.getAttribute("aria-valuenow"),
    }));
    const kept = () => page.evaluate((thing) => {
      const desk = JSON.parse(localStorage.getItem(`zirma.benches.v1.${thing}`)).last;
      return localStorage.getItem(`zirma.desk-split.${thing}/${desk}`);
    }, thing);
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

test("A desk (zh, dark): a page alone is the page itself; two share it across a hairline, on one dotted paper", async (t) => {
  const { page, base, w, broke, thing, found, besideFromHome, shows, shot, sheets } = await open(t, "zh", 1180, 820, "dark");
  await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
  await page.locator(".dk-mid").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.scheme), "dark");
  await found(w.solution);
  await shows([w.solution]);
  /** Each sheet: in use or not, its colour, and whatever would make it a card. */
  const look = () => sheets.evaluateAll((all) => all.map((sheet) => {
    const style = getComputedStyle(sheet);
    return { use: sheet.hasAttribute("data-use"), paper: style.backgroundColor, card: [style.borderTopWidth, style.borderTopLeftRadius, style.boxShadow].join(" ") };
  }));
  const CLEAR = "rgba(0, 0, 0, 0)", NO_CARD = "0px 0px none";
  const [alone] = await look();
  assert.deepEqual([alone.paper, alone.card], [CLEAR, NO_CARD], "alone it is the page itself: its colour, no edge, no lift");
  // The side and the top bar say what is beside it: the page brings no steps to the pages before and after it.
  assert.equal(await page.locator(".dk-sheet .nt-steps").count(), 0, "no previous and next on the desk");
  await besideFromHome(w.plan);
  await shows([w.solution, w.plan]);
  const two = await look();
  assert.ok(two.every((one) => one.card === NO_CARD), `no cards: ${JSON.stringify(two)}`);
  // Both on the desk's paper, the in-use one no lighter (the user, 2026-12-16): the notes' dots, under both.
  assert.deepEqual(two.map((one) => one.paper), [CLEAR, CLEAR], `one paper: ${JSON.stringify(two)}`);
  assert.match(await page.locator(".dk").evaluate((desk) => getComputedStyle(desk).backgroundImage), /radial-gradient/, "the notes' dots");
  assert.equal(Math.round((await page.locator(".dk-seam").boundingBox()).width), 1, "a hairline between them");
  assert.deepEqual(await untidy(page), TIDY);
  await shot("two");
  assert.deepEqual(broke, []);
});

/** A page held over the middle and let go there (desk.md v0.6 §6): the places it can go are drawn once it is held. */
async function dragOnto(page, from, to) {
  await from.hover();
  await page.mouse.down();
  const box = await to.boundingBox();
  const x = box.x + box.width * 0.85, y = box.y + box.height / 3;
  await page.mouse.move(x, y, { steps: 6 });
  await page.locator(".dk-drop").first().waitFor();
  await page.mouse.move(x + 4, y + 4, { steps: 2 });
  await page.mouse.up();
}

for (const locale of ["zh", "en"]) {
  test(`Laying the desk out from the desk (${locale}): a page dragged from the side goes beside or in a page's place; the place beside a lone page opens a chooser`, async (t) => {
    const { page, base, w, broke, thing, found, shows, shot } = await open(t, locale, 1180);
    await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
    await page.locator(".dk-mid").waitFor();
    await found(w.solution);
    await shows([w.solution]);
    const inTree = (title) => page.locator(".nt-side [role=treeitem] .nt-node").filter({ has: page.locator(".nt-name", { hasText: title }) }).first();
    const sides = async () => (await page.locator(".nt-side .nt-node:has(.nt-by)").evaluateAll((all) => all.map((one) => `${one.querySelector(".nt-name").textContent}:${one.querySelector(".nt-by").textContent}`))).sort();

    // Dragged from the side onto the place beside the lone page: beside it. The side says which side each stands on.
    await dragOnto(page, inTree(w.plan), page.locator(".dk-mid"));
    await shows([w.solution, w.plan], "dragged beside");
    assert.deepEqual(await sides(), [`${w.plan}:${w.right}`, `${w.solution}:${w.left}`].sort());
    assert.equal(await page.locator(".dk-room").count(), 0, "two out: no place beside");
    assert.equal(await page.locator(".dk-drop").count(), 0, "the places go when it is let go");
    // Onto the left page: it goes in that one's place, the right one stays. While held, each page says so.
    await inTree(w.material).hover();
    await page.mouse.down();
    const left = await page.locator(".dk-sheet[data-side=left]").boundingBox();
    await page.mouse.move(left.x + left.width / 2, left.y + left.height / 3, { steps: 6 });
    await page.locator(".dk-drop").first().waitFor();
    assert.deepEqual(await page.locator(".dk-drop > span").allTextContents(), [w.here, w.here]);
    assert.deepEqual(await untidy(page), TIDY, "a page held over the desk");
    await shot("held");
    await page.mouse.move(left.x + left.width / 2 + 4, left.y + left.height / 3 + 4, { steps: 2 });
    await page.mouse.up();
    await shows([w.material, w.plan], "dragged in place of the left page");

    // 「收起」: one page again, and the place beside it. Pressed, the chooser: the thing's notes, the one out said so.
    await page.locator(".dk-tools .dk-off").click();
    await shows([w.material]);
    await page.locator(".dk-sheet .dk-off").click();
    const pick = page.locator(".dk-over .dk-pick");
    await pick.waitFor();
    assert.equal(await pick.locator(".dk-pick-find input").evaluate((field) => field === document.activeElement), true, "the field takes the words");
    assert.equal(await pick.locator(".dk-pick-row", { hasText: w.material }).locator(".dk-pick-on").textContent(), w.on);
    assert.deepEqual(await untidy(page), TIDY, "the chooser beside a page");
    await shot("chooser");
    // Esc leaves the desk as it was.
    await page.keyboard.press("Escape");
    assert.equal(await pick.count(), 0);
    await shows([w.material]);
    // A name typed and Enter: that page beside.
    await page.locator(".dk-sheet .dk-off").click();
    await pick.locator(".dk-pick-find input").fill(w.solution);
    await pick.locator(".dk-pick-find input").press("Enter");
    await shows([w.material, w.solution], "found in the chooser, beside");
    assert.deepEqual(broke, []);
  });
}

test("Laying the desk out from the desk (zh, 760px): no room beside, so 「放在旁边」 is a word in the page's head and the chooser covers the page", async (t) => {
  const { page, base, w, broke, thing, fromHome, shows, shot } = await open(t, "zh", 760);
  await page.goto(`${base}/#p=goal.home&item=${thing}`);
  await page.locator(".hm").waitFor();
  await fromHome(w.solution);
  await shows([w.solution]);
  assert.equal(await page.locator(".dk-room").count(), 0);
  await page.locator(".dk-sheet .dk-off", { hasText: w.beside }).click();
  const pick = page.locator(".dk-over .dk-pick");
  await pick.waitFor();
  assert.deepEqual(await untidy(page), TIDY, "the chooser over the page");
  await shot("chooser");
  await pick.locator(".dk-pick-row", { hasText: w.plan }).click();
  await shows([w.plan], "put beside, in use: the one that shows");
  assert.equal(await page.locator(".dk-over").count(), 0);
  assert.deepEqual(broke, []);
});

for (const [locale, width] of [["zh", 1180], ["en", 760]]) {
  test(`A page on the desk opens where it was read and written (${locale}, ${width}px): after the Home and after a reload`, async (t) => {
    const desk = await open(t, locale, width);
    const { page, op, folder, w, thing } = desk;
    const long = locale === "zh" ? "长讲义" : "Long lecture";
    const para = (n) => (locale === "zh" ? `第 ${n} 段：${w.sentence}` : `Part ${n}: ${w.sentence}`);
    await op("note.create", { parent: folder, title: long, body: `${Array.from({ length: 80 }, (_, n) => para(n + 1)).join("\n\n")}\n` });
    await page.goto(`${desk.base}/#p=goal.home&item=${thing}`);
    await page.locator(".hm").waitFor();
    await desk.fromHome(long);
    const sheet = page.locator(".dk-sheet[data-use]");
    await sheet.locator(".nt-doc p").nth(79).waitFor();
    /** What stands at the top of the page in use, and the words of the paragraph the cursor is in. */
    const where = () => page.evaluate(() => {
      const box = document.querySelector(".dk-sheet[data-use] .nt-scroll");
      const top = box.getBoundingClientRect().top;
      const first = [...box.querySelectorAll(".nt-doc > *")].find((block) => block.getBoundingClientRect().bottom > top + 1);
      const node = getSelection()?.anchorNode;
      const caret = node ? (node.nodeType === 3 ? node.parentElement : node).closest(".nt-doc > *") : null;
      return { top: first?.textContent ?? null, caret: caret?.textContent ?? null, focused: !!document.activeElement?.closest(".dk-sheet[data-use] .nt-doc") };
    });
    // Read down to part 40, the cursor put in part 42.
    await sheet.locator(".nt-doc p", { hasText: para(40) }).evaluate((block) => {
      const box = block.closest(".nt-scroll");
      box.scrollTop += block.getBoundingClientRect().top - box.getBoundingClientRect().top;
    });
    await sheet.locator(".nt-doc p", { hasText: para(42) }).click({ position: { x: 12, y: 6 } });
    await page.waitForTimeout(500);
    const left = await where();
    assert.equal(left.top, para(40), "read down to part 40");
    assert.equal(left.caret, para(42));
    const back = async (how) => {
      await sheet.locator(".nt-doc p").nth(79).waitFor();
      const until = Date.now() + 4000;
      let now = await where();
      while ((now.top !== para(40) || now.caret !== para(42)) && Date.now() < until) { await page.waitForTimeout(50); now = await where(); }
      assert.deepEqual([now.top, now.caret], [para(40), para(42)], `back where it was: ${how}`);
      return now;
    };
    // The Home, then the Desk again: by the side's 「桌面」 where the side stands open, else (folded into a drawer that
    // slides shut as the Home is left) by the address it leads to, the page in use. The drawer takes 220ms to go,
    // and its words pass over the page's on the way: nothing is measured until it is out of sight.
    await desk.toHome();
    if (width >= 1000) await page.locator(".gl-place[data-place=desk]").click();
    else {
      await page.goto(`${desk.base}/#p=goal.home&item=${thing}/p/${encodeURIComponent(long)}`);
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".notes[data-part=side] > .nt-side")).visibility === "hidden");
    }
    const after = await back("after the Home");
    assert.equal(after.focused, true, "the cursor is in the page, to go on typing");
    assert.deepEqual(await untidy(page), TIDY);
    await desk.shot("place");
    // Read on to part 60 and leave by a reload: there again.
    await sheet.locator(".nt-doc p", { hasText: para(60) }).evaluate((block) => {
      const box = block.closest(".nt-scroll");
      box.scrollTop += block.getBoundingClientRect().top - box.getBoundingClientRect().top;
    });
    await page.waitForTimeout(500);
    assert.equal((await where()).top, para(60));
    await page.reload();
    await sheet.locator(".nt-doc p").nth(79).waitFor();
    const until = Date.now() + 4000;
    while ((await where()).top !== para(60) && Date.now() < until) await page.waitForTimeout(50);
    assert.equal((await where()).top, para(60), "after a reload");
    assert.deepEqual(desk.broke, []);
  });
}

async function setNext(page, text) {
  await page.locator(".gl-drow:has([aria-current]) .gl-manage").click();
  await page.locator(".gl-edit-next").click();
  await page.locator(".gl-name input").fill(text);
  await page.locator(".gl-name input").press("Enter");
}

for (const locale of ["zh", "en"]) {
  test(`Saved desks (${locale}): edit, switch, reload, close all, restore and archive`, async (t) => {
    const { page, base, w, thing, found, shows, broke, shot, besideFromHome } = await open(t, locale, 1280);
    await page.goto(`${base}/#p=goal.home&item=${thing}`);
    const create = async (name) => {
      await page.locator(".gl-tabs .gl-create").click();
      await page.locator(".gl-name input").fill(name);
      await page.locator(".gl-name input").press("Enter");
      await page.locator(".gl-tab [aria-current]", { hasText: name }).waitFor();
    };
    const first = locale === "zh" ? "写申请" : "Application";
    const second = locale === "zh" ? "准备视频" : "Video";
    const tabs = page.locator(".gl-tab > button:first-child");
    const rows = page.locator(".gl-drow [data-place=desk]");
    await create(first);
    await found(w.solution);
    await shows([w.solution]);
    await besideFromHome(w.plan);
    await shows([w.solution, w.plan]);
    await setNext(page, w.sentence);
    await create(second);
    await shows([]);
    await found(w.material);
    await shows([w.material]);
    assert.equal(await page.locator(".gl-next").count(), 0);
    const editor = page.locator(".dk-sheet [contenteditable=true]").first();
    await editor.pressSequentially("draft42");
    await tabs.first().click();
    await shows([w.solution, w.plan]);
    assert.equal(await page.locator(".side-host .gl-next").textContent(), w.sentence);
    assert.equal(await page.locator(".dk .gl-next").count(), 0);
    await page.locator(".gl-next").click();
    await page.locator(".gl-name input").press("Escape");
    await shot("saved");
    await page.reload();
    await shows([w.solution, w.plan]);
    await page.locator(".gl-next").click();
    assert.equal(await page.locator(".gl-name input").inputValue(), w.sentence);
    await page.locator(".gl-name input").fill("");
    await page.locator(".gl-name input").press("Enter");
    assert.equal(await page.locator(".gl-next").count(), 0);
    await rows.last().click();
    await shows([w.material]);
    assert.match(await editor.textContent(), /draft42/);
    assert.deepEqual(await tabs.allTextContents(), [first, second]);
    await page.locator(".gl-tab .nt-ib:last-child").last().click();
    await shows([w.solution, w.plan]);
    await page.locator(".gl-tab .nt-ib:last-child").click();
    await page.locator(".hm").waitFor();
    assert.equal(await tabs.count(), 0);
    assert.equal(await rows.count(), 2);
    await rows.last().click();
    await shows([w.material]);
    await page.locator(".gl-manage").last().click();
    await page.locator(".gl-options button").last().click();
    await page.locator(".gl-archive").click();
    assert.equal(await rows.count(), 1);
    await page.locator(".gl-options button").last().click();
    await shows([w.material]);
    assert.equal(await rows.count(), 2);
    assert.deepEqual(broke, []);
  });
}

test("Saved desks: copy shared originals, sort tabs separately, rename, search and re-enter from the folder", async (t) => {
  const { page, base, w, thing, found, shows, broke, shot } = await open(t, "zh", 1280);
  await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
  await found(w.solution);
  await shows([w.solution]);
  const edit = async (index, action, name) => {
    await page.locator(".gl-manage").nth(index).click();
    await page.locator(".gl-options button", { hasText: action }).click();
    await page.locator(".gl-name input").fill(name);
    await page.locator(".gl-name input").press("Enter");
    await page.locator(".gl-tab [aria-current]", { hasText: name }).waitFor();
  };
  await edit(0, "重命名", "写申请");
  await edit(0, "复制布局", "准备视频");
  await shows([w.solution]);
  const tabs = page.locator(".gl-tab");
  const rows = page.locator(".gl-drow:has([data-place=desk])");
  const editor = page.locator(".dk-sheet [contenteditable=true]").first();
  await editor.pressSequentially("shared42");
  await tabs.first().locator("button").first().click();
  await shows([w.solution]);
  await page.waitForFunction(() => document.querySelector(".dk-sheet [contenteditable=true]")?.textContent.includes("shared42"));
  await tabs.last().dragTo(tabs.first());
  assert.deepEqual(await tabs.allTextContents(), ["准备视频", "写申请"]);
  assert.deepEqual(await rows.locator(".gl-two > span:first-child").allTextContents(), ["写申请", "准备视频"]);
  await rows.last().dragTo(rows.first());
  assert.deepEqual(await rows.locator(".gl-two > span:first-child").allTextContents(), ["准备视频", "写申请"]);
  await page.keyboard.press("Control+k");
  await page.locator(".gl-finder input").fill("视频");
  await page.locator(".gl-finder input").press("Enter");
  await page.locator(".gl-tab [aria-current]", { hasText: "准备视频" }).waitFor();
  await found(w.material);
  await page.locator(".gl-preview [data-half=main]").click();
  await shows([w.material]);
  await setNext(page, "录一版开场");
  await page.locator(".gl-fback").click();
  await page.locator(".gl-memo").waitFor();
  await page.waitForFunction(() => !document.documentElement.dataset.folder);
  await shot("resume");
  assert.equal(await page.locator(".gl-folder-sub").textContent(), w.material);
  await page.locator(".gl-folder").click();
  await shows([w.material]);
  await page.locator(".gl-fback").click();
  await page.locator(".gl-ways button").last().click();
  await page.locator(".hm").waitFor();
  await page.locator(".gl-fname").click();
  await page.locator(".gl-finder button", { hasText: "写申请" }).click();
  await shows([w.solution]);
  assert.deepEqual(broke, []);
});

test("Saved desks: failed save blocks closing, preview can be cancelled and a side can be brought back after swapping", async t => {
  const { page, base, thing, w, found, shows, broke, besideFromHome, shot } = await open(t, "zh", 1280);
  await page.goto(`${base}/#p=goal.home&item=${thing}/d`);
  await found(w.solution);
  await shows([w.solution]);
  const editor = page.locator(".dk-sheet [contenteditable=true]").first();
  await page.route("**/api/notes/save", route => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await editor.pressSequentially("draft73");
  await page.locator(".gl-tab .nt-ib:last-child").click();
  await page.getByText("笔记还没保存，已保留当前桌面。请重试。").first().waitFor();
  assert.match(await editor.textContent(), /draft73/);
  await page.unroute("**/api/notes/save");
  await besideFromHome(w.plan);
  await shows([w.solution, w.plan]);
  await found(w.material);
  await page.locator(".gl-preview-body", { hasText: w.sentence }).waitFor();
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity));
  await shot("preview");
  await page.locator(".gl-preview [data-half=beside]").click();
  await shows([w.solution, w.material]);
  await page.getByRole("button", { name: w.swap }).click();
  await page.reload();
  await shows([w.material, w.solution]);
  await page.locator(".dk-sheet[data-side=left] .dk-restore").click();
  await shows([w.plan, w.solution]);
  await page.locator(".mode-switch button").first().click();
  await page.locator(".dk").waitFor({ state: "detached" });
  await page.locator(".mode-switch button").last().click();
  await shows([w.plan, w.solution]);
  assert.deepEqual(broke, []);
});

test("The goal bar keeps desk controls together and the current tab visible as the sidebar folds", async t => {
  const { page, base, thing, w, broke, shot } = await open(t, "en", 1280);
  await page.goto(`${base}/#p=goal.home&item=${thing}`);
  const fold = page.locator(".topbar-lead > .icon-btn");
  const home = page.locator(".gl-goal-home");
  await page.locator(".side-foot .nav-item").waitFor();
  assert.equal(await home.isVisible(), false);
  const plus = page.locator(".gl-tabs .gl-create");
  const all = page.locator(".gl-all-desks");
  for (let i = 1; i <= 8; i++) {
    await plus.click();
    await page.locator(".gl-name input").fill(`Interview preparation ${i}`);
    await page.locator(".gl-name input").press("Enter");
    await page.locator(".gl-tab [aria-current]", { hasText: `Interview preparation ${i}` }).waitFor();
    if (i === 1) {
      const add = await plus.boundingBox();
      assert.ok((await all.boundingBox()).x - add.x - add.width < 10);
    }
  }
  const visible = () => page.waitForFunction(() => {
    const strip = document.querySelector(".gl-strip");
    const tab = strip.querySelector(".gl-tab:has([aria-current])").getBoundingClientRect();
    const bounds = strip.getBoundingClientRect();
    return strip.scrollWidth > strip.clientWidth && tab.left >= bounds.left - 1 && tab.right <= bounds.right + 1;
  });
  await page.setViewportSize({ width: 880, height: 820 });
  await visible();
  await shot("overflow");
  await fold.click();
  await home.waitFor();
  assert.equal(await home.textContent(), w.name);
  await visible();
  await page.locator(".gl-tab-next").click();
  await page.locator(".gl-name input").fill("Check the latest draft");
  await page.locator(".gl-name input").press("Enter");
  assert.equal(await page.locator(".gl-tab-next").getAttribute("title"), "Check the latest draft");
  await home.click();
  await page.locator(".hm").waitFor();
  assert.equal(await page.locator(".gl-tab [aria-current]").count(), 0);
  await all.click();
  await page.locator(".gl-options button").first().click();
  await visible();
  await fold.click();
  await page.locator(".side-foot .nav-item").waitFor();
  await visible();
  assert.deepEqual(broke, []);
});
