/** A thing's Home (docs/design/desk.md v0.5 §3): what opening its folder shows first where there is a desk (760px and
 * up). A plain page of the app, no tabs, no picture: the thing's name and what it is for, no days counted down to its
 * deadline, then four blocks that are always there in the same order: 「上次做到这里」, only once the Desk has been
 * used, one band that leads back to the Desk as it was left, naming the one or two pages it was left with; 「笔记」,
 * the folder's pages newest first (not its cover); 「链接」, tiles of the web links written on the cover; 「对话」, the
 * conversations about the thing. Each shows its newest few, and 「全部 N」 opens the rest where they are, 「收起」
 * folds them back; an empty block says so and offers the one way to fill it (a new page opens on the Desk; 开始 puts
 * the cursor in the ask bar). A page pressed on the Home goes on the Desk; 「放在旁边」 puts it beside the one in use.
 * The side holds only where to go: the way back, the folder's name, the search and the rows to the Home and the Desk,
 * no list of pages (§3.6); going between the Home and the Desk moves neither the side nor the title. A link opens in
 * the user's browser (here, a tab of its own: headless Chrome has no browser pane). The + of the links takes an address
 * and writes it at the end of the cover's links (saved in Links too; taken back, both go), the cover made first for a
 * folder that has none; 放入文件, or files dropped on the Home, put files in the folder, each a page among the notes
 * drawn with the file's icon.
 * The cover's own components (to-dos, links saved, picked, kept at the top and taken off, the quick note, 「摆桌子」,
 * 「原文」, templates) are a phone's alone now: workbench-cover.e2e.mjs and workbench-shelf.e2e.mjs look at them there.
 * In Chinese and English, light and dark, wide and at 760px; no words overlap.
 * A real home node on a throwaway world; nothing asks a model, and no site is reached.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createLinksModule, listClips } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: {
    root: "目标", bench: "工作台", name: "面试", sentence: "三月前把常见题型过一遍", solution: "LRU 题解", material: "缓存淘汰的几种做法", plan: "计划",
    links: ["题库", "数据结构课", "LRU 的几种写法", "链表常见题型", "面经汇总", "哈希表讲义", "系统设计入门", ...Array.from({ length: 6 }, (_, n) => `第 ${n + 1} 周`)], older: ["复习计划", "错题本", "模拟面试", "简历", "公司清单"], found: "Zirma 找到的",
    blocks: ["上次做到这里", "笔记", "链接", "对话"], all: "全部", fewer: "收起",
    over: "主页", desk: "桌面", go: "接着做", beside: "放在旁边", left: (n) => `还有 ${n} 天`,
    none: ["还没有笔记", "还没有链接", "还没有对话"], make: ["新建", "开始"], putFile: "放入文件", addLink: "添加", saved: "存下了，链接里也有", had: "已经在这张桌上", notAddress: "这不是网址", dropped: (n) => `放进来了 ${n} 页`, other: "跑步",
  },
  en: {
    root: "Goals", bench: "Workbench", name: "Interviews", sentence: "Cover the common patterns before March", solution: "LRU write-up", material: "Ways to evict a cache", plan: "Plan",
    links: ["Problem bank", "Data structures course", "Ways to write an LRU", "Common linked list problems", "Interview notes, collected", "Hash table handout", "A primer on system design", ...Array.from({ length: 6 }, (_, n) => `Week ${n + 1}`)], older: ["Review plan", "Mistakes", "Mock interviews", "Résumé", "Companies"], found: "Found by Zirma",
    blocks: ["Where you left off", "Notes", "Links", "Talks"], all: "Show all", fewer: "Show less",
    over: "Home", desk: "Desk", go: "Continue", beside: "Put beside", left: (n) => `${n} d left`,
    none: ["No notes yet", "No links yet", "No talks yet"], make: ["New", "Start"], putFile: "Put in files", addLink: "Add", saved: "Saved, in Links too", had: "Already on this desk", notAddress: "That is not a web address", dropped: (n) => `${n} pages put in`, other: "Running",
  },
};
/** The sites of the sample links: none is reached (the page's own requests to anything but the node are refused). */
const SITES = ["https://problems.example.com/lru-cache", "https://course.example.edu/lecture-9", "https://blog.example.org/lru-ways", "https://problems.example.com/linked-lists", "https://forum.example.net/interviews", "https://course.example.edu/hash-tables", "https://docs.example.com/system-design",
  ...Array.from({ length: 6 }, (_, n) => `https://course.example.edu/week-${n + 1}`)];
const DAYS_LEFT = 80;
/** How many of each block the Home shows before 「全部」. */
const SHOWN = { notes: 9, links: 9 };

const localDay = (at) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

/** Words that overlap other words or lie outside the window, on the desk and the bar under it; the one-time hint over
 * the bar's + floats over the page by design and is not counted. */
const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .notes:not(.notes .notes), .sidebar .nt-side, main.page > .ask, .ev-pop")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement, style = getComputedStyle(el);
      if (!node.textContent.trim() || style.visibility === "hidden" || el.closest("[hidden], .nt-widget-source, .pick-tip") || !el.getClientRects().length) continue;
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
  // A menu and the history lie over the page on purpose, and so does the side where it is a drawer (a narrow desk);
  // while the cards are arranged, what can be put on stays at the foot as they scroll under it: the words of each such
  // layer are checked among themselves.
  const layer = (el) => (el.closest(".ev-pop") ? "pop" : el.closest(".nt-menu, .nt-history") ? "over" : `${el.closest(".notes[data-drawer] .nt-side") ? "drawer " : ""}${el.closest(".bench-tray") ? "foot" : "page"}`);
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

/** A throwaway world with one thing to work on, from the exam template (its pages 世界观, 计划, 题目表 and the thing's
 * own page): a deadline, two pages written after it, and its cover with seven web links of the user's own (the first
 * two kept at the top) and one Zirma found that the user has not kept; and a page open on it. */
async function open(t, locale, width, { height = 860, colorScheme = "light" } = {}) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "workbench-overview");
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }), links: (world) => listClips(world) });
  const w = WORDS[locale];
  const { home, base, op } = await serve({ modules: [todoModule, links, notes, goals] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const thing = (await op("goal.create", { name: w.name, sentence: w.sentence, template: "exam" })).id;
  const deadline = new Date();
  deadline.setDate(deadline.getDate() + DAYS_LEFT);
  await op("goal.update", { id: thing, deadline: localDay(deadline) });
  const folder = `${w.root}/${w.name}`;
  // (A moment between them: the Home orders pages by when they last changed.)
  for (const title of w.older) { await new Promise((done) => setTimeout(done, 20)); await op("note.create", { parent: folder, title, body: `${title}\n` }); }
  await new Promise((done) => setTimeout(done, 20));
  await op("note.create", { parent: folder, title: w.material, body: `${w.sentence}\n` });
  await new Promise((done) => setTimeout(done, 20));
  await op("note.create", { parent: folder, title: w.solution, body: `[[${w.material}]]\n\n${w.sentence}\n` });
  const query = async (name, input) => (await (await fetch(`${base}/api/queries/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input }) })).json()).result;
  const coverId = `${folder}/${w.bench}`;
  const rows = SITES.map((url, n) => `- ${w.links[n]} | ${url}${n < 2 ? " | pin" : ""}\n`).join("") + `- ${w.found} | https://blog.example.org/found | found\n`;
  const detail = await query("note.page", { id: coverId });
  const saved = await fetch(`${base}/api/notes/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ library: detail.library, id: coverId, base: detail.fp, text: `\`\`\`zirma\nwidget: todos\nsize: main\n\`\`\`\n\n\`\`\`zirma\nwidget: links\n${rows}\`\`\`\n` }) });
  assert.equal(saved.status, 200, "the workbench page is written");

  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  // A link opens in the user's own browser: here, a tab of its own, which reaches nothing and is shut at once.
  const opened = [];
  context.on("page", (tab) => { if (tab !== page) { opened.push(tab); void tab.close().catch(() => undefined); } });
  const block = (name) => page.locator(`.hm-block[data-block=${name}]`);
  /** A page's row among the Home's notes, by its title. */
  const noteItem = (title) => block("notes").locator(".hm-item").filter({ has: page.locator(".hm-name", { hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) });
  const side = async () => {
    if (!(await page.locator(".dk-chip").count())) return;
    if (!(await page.locator(".notes[data-drawer]").count())) await page.locator(".dk-chip").first().click();
    await page.waitForFunction(() => { const drawer = document.querySelector(".notes[data-drawer] .nt-side"); return !!drawer && drawer.getBoundingClientRect().left >= 0 && !drawer.getAnimations({ subtree: true }).some((one) => one.playState === "running"); });
  };
  /** The pages in the middle, left then right. */
  const middle = () => page.evaluate(() => [...document.querySelectorAll(".dk-sheet")].filter((sheet) => sheet.getClientRects().length)
    .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((sheet) => sheet.querySelector(".nt-title")?.value ?? null));
  return {
    page, base, w, broke, thing, folder, op, home, opened, middle, block, noteItem, side, dataDir, coverId,
    /** Waits until the middle shows these pages, left then right. */
    async shows(titles, message) {
      const until = Date.now() + 5000;
      while (JSON.stringify(await middle()) !== JSON.stringify(titles) && Date.now() < until) await page.waitForTimeout(40);
      assert.deepEqual(await middle(), titles, message);
    },
    /** The Home's blocks, in order: what each is and the name over it. */
    blocks: () => page.locator(".hm-block").evaluateAll((all) => all.map((one) => [one.dataset.block, one.querySelector(".hm-block-h h2").textContent])),
    /** The titles of the Home's notes as they show. */
    notes: async () => (await block("notes").locator(".hm-row .hm-name").allTextContents()).map((name) => name.trim()),
    /** The side's rows to the thing's two places: their words, whether each is lit, and anything after the words. */
    places: () => page.locator(".gl-place").evaluateAll((all) => all.map((one) => [one.querySelector("span").textContent, one.getAttribute("aria-current") === "page", one.querySelector("small")?.textContent ?? ""])),
    /** Waits until the address is this item of the goals page. */
    async at(item) { await page.waitForFunction((want) => new URLSearchParams(location.hash.slice(1)).get("item") === want, item); },
    /** Back to the Home from the Desk, by the side's row (in its drawer where the side is folded away); `used`: the
     * Desk has had something, so the Home has 「上次做到这里」. */
    async toHome(used = true) {
      await side();
      await page.locator(".gl-place[data-place=home]").click();
      await page.locator(used ? ".hm-block[data-block=last]" : ".hm-block[data-block=notes]").waitFor();
      // (Once the drawer, where the side was one, has gone.)
      await page.waitForFunction(() => !document.querySelector(".notes[data-drawer]") && !document.getAnimations().some((one) => one.playState === "running"));
    },
    shot: async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `overview-${locale}-${width}${colorScheme === "dark" ? "-dark" : ""}-${name}.png`) }); },
  };
}

for (const locale of ["zh", "en"]) {
  test(`The Home (${locale}, 1440px): the name, then the notes, the links and the talks in that order, the newest few of each and 「全部」 for the rest; a page goes on the Desk, 「放在旁边」 beside it, and 「上次做到这里」 leads back`, async (t) => {
    const desk = await open(t, locale, 1440);
    const { page, w, block } = desk;
    // From the folders: a folder opens on its Home, the thing's id alone.
    await page.goto(`${desk.base}/#p=goal.home`);
    await page.locator(`.gl-folder[data-id="${desk.thing}"]`).click();
    await desk.at(desk.thing);
    await block("notes").locator(".hm-row").first().waitFor();
    await block("links").locator(".hm-tile").first().waitFor();

    // A plain page: no tabs in the top bar, not in the folder's colour, no picture. Its head: the name, what the thing
    // is for, and no days counted down to its deadline though it has one; nothing to read failed.
    assert.equal(await page.locator(".topbar .dk-name").count(), 0);
    assert.equal(await page.locator("main.page[data-held]").count(), 0);
    assert.equal(await page.locator(".hm-head h1").textContent(), w.name);
    assert.ok((await page.locator(".hm-head p").textContent()).endsWith(w.sentence));
    assert.equal(await page.locator(".hm img, .hm svg image, .hm .read-failed").count(), 0);
    assert.ok(!(await page.locator(".hm").textContent()).includes(w.left(DAYS_LEFT)));
    // None of the cover's components is drawn: the cover is a phone's.
    assert.equal(await page.locator(".bw, .nt-doc[data-bench], .ov-cards").count(), 0);
    // Nothing done on the Desk yet: no 「上次做到这里」; the notes, the links and the talks, named as the app's places.
    assert.deepEqual(await desk.blocks(), [["notes", w.blocks[1]], ["links", w.blocks[2]], ["talks", w.blocks[3]]]);
    // The side: whose folder it is, a small folder and its name; the search, and under it the two places, the Home lit;
    // then the folder's pages as a tree, nothing of the web pages or the talks (desk.md v0.6 §3.6).
    assert.deepEqual(await page.locator(".gl-fname > *").evaluateAll((all) => all.map((one) => one.localName)), ["svg", "b"]);
    assert.equal(await page.locator(".gl-fhead + .nt-find + .gl-places").count(), 1, "the places stand under the search");
    assert.deepEqual(await desk.places(), [[w.over, true, ""], [w.desk, false, ""]]);
    assert.equal(await page.locator(".nt-side .dk-side-row, .nt-side .bw").count(), 0);
    assert.ok(await page.locator(".nt-side [role=treeitem]").count() > 0, "the folder's pages in the side");
    assert.ok((await page.locator(".nt-side [role=tree]").textContent()).includes(w.material), "a page named in the side");

    // The notes: the folder's pages, newest first, nine of them, and how many there are by the block's name, then 「全部」;
    // the cover is not among them.
    assert.deepEqual((await desk.notes()).slice(0, 2), [w.solution, w.material]);
    assert.equal((await desk.notes()).length, SHOWN.notes);
    assert.equal(await block("notes").locator(".hm-row .hm-when").count(), SHOWN.notes, "each says when it last changed");
    const more = block("notes").locator(".hm-all");
    const total = Number(await block("notes").locator(".hm-n").textContent());
    assert.equal(total, 10, "the template's pages but the thing's own, and the seven written after");
    assert.deepEqual([(await more.textContent()).trim(), await more.getAttribute("aria-expanded")], [w.all, "false"]);
    await more.click();
    const every = await desk.notes();
    assert.equal(every.length, total);
    assert.ok(every.includes(w.plan) && !every.includes(w.bench), every.join(", "));
    assert.deepEqual([(await more.textContent()).trim(), await more.getAttribute("aria-expanded")], [w.fewer, "true"]);
    assert.deepEqual(await untidy(page), TIDY, "all the notes");
    await more.click();
    assert.equal((await desk.notes()).length, SHOWN.notes, "folded back");
    // The links: the cover's own, as tiles in its order, nine of them and 「全部」; the one Zirma found is not one.
    assert.deepEqual(await block("links").locator(".hm-tile-name").allTextContents(), w.links.slice(0, SHOWN.links));
    assert.equal((await block("links").locator(".hm-all").textContent()).trim(), w.all);
    assert.equal(Number(await block("links").locator(".hm-n").textContent()), w.links.length);
    await block("links").locator(".hm-all").click();
    assert.deepEqual(await block("links").locator(".hm-tile-name").allTextContents(), w.links);
    await block("links").locator(".hm-all").click();
    // No talk yet: the block says so and offers to start one. A + is by a block's name only once it has something; the
    // notes have 放入文件 by it as well.
    assert.equal(await block("talks").locator(".hm-empty").evaluate((one) => one.firstChild.textContent), w.none[2]);
    assert.equal((await block("talks").locator(".hm-empty button").textContent()).trim(), w.make[1]);
    assert.deepEqual([await block("notes").locator(".hm-add").count(), await block("links").locator(".hm-add").count(), await block("talks").locator(".hm-add").count()], [2, 1, 0]);
    assert.deepEqual(await untidy(page), TIDY, "the Home");
    await desk.shot("1-home");

    // A link opens in the user's own browser, and the Home stays.
    await block("links").locator(".hm-tile").nth(2).click();
    for (let n = 0; n < 50 && !desk.opened.length; n++) await page.waitForTimeout(40);
    assert.equal(desk.opened.length, 1, "it opened in a tab of its own");
    assert.equal(await page.locator(".hm").count(), 1, "and the Home is still there");

    // A page pressed on the Home goes on the Desk: the Desk lit in the side; the top bar stays the app's own.
    await desk.noteItem(w.solution).locator(".hm-row").click();
    await desk.at(`${desk.thing}/p/${w.solution}`);
    await desk.shows([w.solution], "the page on the desk");
    assert.equal(await page.locator(".hm").count(), 0);
    assert.equal(await page.locator(".topbar .dk-name").count(), 0);
    assert.deepEqual(await desk.places(), [[w.over, false, ""], [w.desk, true, ""]]);
    /** The side's rows and the title in the middle at its left: where each stands, and the title's size. Going
     * between the Home and the Desk moves none of them (the user, 2026-12-16: 「来回切换视图不对齐」). */
    const frame = (title) => page.evaluate((title) => {
      const at = (el) => { const box = el.getBoundingClientRect(); return [Math.round(box.left), Math.round(box.top)]; };
      return { side: [...document.querySelectorAll(".gl-fhead button, .gl-place")].map(at), title: at(document.querySelector(title)) };
    }, title);
    const onDesk = await frame(".dk-sheet .nt-title");

    // Back on the Home: 「上次做到这里」 first, naming the page; the side stands where it did.
    await desk.toHome();
    assert.deepEqual((await frame(".hm-head h1")).side, onDesk.side, "the side stands where it did on the Desk");
    assert.deepEqual(await desk.blocks(), [["last", w.blocks[0]], ["notes", w.blocks[1]], ["links", w.blocks[2]], ["talks", w.blocks[3]]]);
    assert.deepEqual(await page.locator(".hm-last .hm-half .hm-name").allTextContents(), [w.solution]);
    assert.ok((await page.locator(".hm-last .hm-go").textContent()).includes(w.go));
    assert.deepEqual(await desk.places(), [[w.over, true, ""], [w.desk, false, ""]]);
    // 「放在旁边」 on each page that is not on the Desk, shown under the pointer: none on the one in use.
    assert.equal(await desk.noteItem(w.solution).locator(".hm-beside").count(), 0);
    await desk.noteItem(w.material).hover();
    const beside = desk.noteItem(w.material).locator(".hm-beside");
    assert.equal(await beside.getAttribute("aria-label"), w.beside);
    await page.waitForFunction(() => [...document.querySelectorAll(".hm-beside")].some((one) => getComputedStyle(one).opacity === "1"));
    assert.deepEqual(await untidy(page), TIDY, "a page under the pointer");
    await beside.click();
    await desk.shows([w.solution, w.material], "two side by side");
    assert.deepEqual(await desk.places(), [[w.over, false, ""], [w.desk, true, ""]]);

    // Back on the Home: the band names both, left one first; pressed anywhere, the Desk as it was left.
    await desk.toHome();
    assert.deepEqual(await page.locator(".hm-last .hm-half .hm-name").allTextContents(), [w.solution, w.material]);
    assert.deepEqual(await untidy(page), TIDY, "the Home with a desk to go back to");
    await desk.shot("2-last");
    await page.locator(".hm-last .hm-half").nth(1).click();
    await desk.at(`${desk.thing}/p/${w.solution}`);
    await desk.shows([w.solution, w.material], "as it was left");
    // Another page pressed on the Home takes the place of the one in use.
    await desk.toHome();
    // (Folded among 「全部」 when it is not among the newest three: opened first.)
    if (!(await desk.noteItem(w.plan).count())) await block("notes").locator(".hm-all").click();
    await desk.noteItem(w.plan).locator(".hm-row").click();
    await page.waitForFunction((want) => [...document.querySelectorAll(".dk-sheet .nt-title")].some((one) => one.value === want), w.plan);
    assert.ok((await desk.middle()).includes(w.plan) && !(await desk.middle()).includes(w.solution), JSON.stringify(await desk.middle()));
    assert.deepEqual(desk.broke, []);
  });

  test(`The Home (${locale}, 760px${locale === "zh" ? ", dark" : ""}): a narrow desk, the side folded away; the four blocks in one column, nothing overlaps, and the way back from the Desk`, async (t) => {
    const desk = await open(t, locale, 760, { colorScheme: locale === "zh" ? "dark" : "light" });
    const { page, w, block } = desk;
    await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}`);
    await block("notes").locator(".hm-row").first().waitFor();
    await block("links").locator(".hm-tile").first().waitFor();

    // Under 900px the side starts folded: the folder's name stands over the Home's, the way to its side.
    assert.equal(await page.locator(".hm-strip .dk-chip b").textContent(), w.name);
    assert.deepEqual(await desk.blocks(), [["notes", w.blocks[1]], ["links", w.blocks[2]], ["talks", w.blocks[3]]]);
    // One column: each block under the one before, as wide as the others.
    const laid = await page.locator(".hm-block").evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON()));
    assert.ok(laid.every((one, n) => n === 0 || (one.top >= laid[n - 1].bottom && Math.abs(one.left - laid[0].left) < 2)), JSON.stringify(laid));
    assert.deepEqual(await untidy(page), TIDY, "the Home, narrow");
    await block("notes").locator(".hm-all").click();
    await block("links").locator(".hm-all").click();
    assert.deepEqual(await untidy(page), TIDY, "everything open, narrow");
    await desk.shot("3-narrow");
    // The side, opened as a drawer: the places and the search, then the pages.
    await desk.side();
    assert.equal(await page.locator(".notes[data-drawer] .nt-side .gl-place").count(), 2);
    assert.ok(await page.locator(".notes[data-drawer] .nt-side [role=treeitem]").count() > 0);
    assert.deepEqual(await untidy(page), TIDY, "the side's drawer");
    await page.locator(".gl-place[data-place=desk]").click();
    await page.locator(".dk-spread-none").waitFor();

    // A page from the Home on the Desk, another beside it; back on the Home 「上次做到这里」 names both.
    await desk.toHome(false);
    assert.equal(await page.locator(".hm-block[data-block=last]").count(), 0, "an empty Desk is nothing to go back to");
    await desk.noteItem(w.material).locator(".hm-row").click();
    await desk.shows([w.material], "on the desk");
    await desk.toHome();
    await desk.noteItem(w.solution).hover();
    await desk.noteItem(w.solution).locator(".hm-beside").click();
    // (A desk this narrow shows one of the two at a time, with both names in its head to turn to the other.)
    await page.waitForFunction(() => document.querySelectorAll(".dk-sheet").length === 2);
    await desk.toHome();
    assert.deepEqual(await page.locator(".hm-last .hm-half .hm-name").allTextContents(), [w.material, w.solution]);
    assert.deepEqual(await untidy(page), TIDY, "the way back, narrow");
    await desk.shot("4-last");
    // A narrower Home still: the app's sidebar unfolded beside it.
    await page.locator(".topbar .icon-btn[aria-pressed]").first().click();
    await page.waitForTimeout(400);
    assert.deepEqual(await untidy(page), TIDY, "with the app's sidebar");
    await desk.shot("5-sidebar");
    await page.locator(".hm-last").click();
    await desk.at(`${desk.thing}/p/${w.material}`);
    await page.waitForFunction(() => document.querySelectorAll(".dk-sheet").length === 2);
    assert.deepEqual(desk.broke, []);
  });
}

test("A thing just made: its Home has the three blocks, all empty, saying so (its own page is not one of its notes); 新建 makes a page and opens it on the Desk, 开始 puts the cursor in the ask bar; the side's search opens a page", async (t) => {
  const desk = await open(t, "en", 1440);
  const { page, w, block } = desk;
  const other = (await desk.op("goal.create", { name: w.other, template: "blank" })).id;
  await page.goto(`${desk.base}/#p=goal.home&item=${other}`);
  await block("notes").locator(".hm-empty").waitFor();
  // Nothing to go back to, no 「全部」. The page every thing has, its own, is not one of its notes: the three blocks
  // say they have nothing yet, and offer the ways to fill them.
  assert.deepEqual(await desk.blocks(), [["notes", w.blocks[1]], ["links", w.blocks[2]], ["talks", w.blocks[3]]]);
  assert.deepEqual(await desk.notes(), []);
  assert.equal(await page.locator(".hm-last, .hm-all, .hm-tile").count(), 0);
  assert.deepEqual(await page.locator(".hm-empty").evaluateAll((all) => all.map((one) => one.firstChild.textContent)), w.none);
  assert.deepEqual((await page.locator(".hm-empty button").allTextContents()).map((said) => said.trim()), [w.make[0], w.putFile, w.addLink, w.make[1]]);
  assert.equal(await page.locator(".hm-add").count(), 0, "no + by an empty block");
  assert.deepEqual(await untidy(page), TIDY, "a Home just made");
  await desk.shot("6-empty");
  // 开始: the cursor in the ask bar, where the next question starts a talk.
  await block("talks").locator(".hm-empty button").click();
  await page.waitForFunction(() => !!document.activeElement?.closest(".ask"));
  // 新建 in the empty notes: a page made in the folder, open on the Desk.
  await block("notes").locator(".hm-empty button", { hasText: w.make[0] }).click();
  await page.waitForFunction((at) => (new URLSearchParams(location.hash.slice(1)).get("item") ?? "").startsWith(`${at}/p/`), other);
  await page.locator(".dk-sheet .nt-title").waitFor();
  // Written in (an empty page is not kept), it is one of the thing's notes, the newest.
  await page.locator(".dk-sheet .ProseMirror, .dk-sheet [contenteditable=true]").first().pressSequentially("x");
  await desk.toHome();
  await page.waitForFunction((want) => [...document.querySelectorAll(".hm-block[data-block=notes] .hm-row .hm-name")].map((one) => one.textContent).join("|") === want, ["Untitled"].join("|"));

  // In the first thing, the side's search: Enter opens the first page whose name has the words, on the Desk.
  await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}`);
  await block("notes").locator(".hm-row").first().waitFor();
  await page.locator(".nt-side .nt-find input").fill(w.material.split(" ")[2]);
  await page.locator(".nt-side .nt-find input").press("Enter");
  await desk.at(`${desk.thing}/p/${w.material}`);
  await desk.shows([w.material], "the page found, on the desk");
  assert.deepEqual(desk.broke, []);
});

test("Adding on the Home (zh): an address written into the cover's links and saved in Links, taken back, said twice, not an address; files put in, by the button and dropped on the Home, each a page among the notes; a folder without a cover gets one for its first link", async (t) => {
  const desk = await open(t, "zh", 1440);
  const { page, w, block } = desk;
  const cover = () => readFileSync(join(desk.dataDir, "Notes", `${desk.coverId}.md`), "utf8");
  const until = async (ok, message) => {
    const end = Date.now() + 5000;
    while (!(await ok()) && Date.now() < end) await page.waitForTimeout(40);
    assert.ok(await ok(), message);
  };
  await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}`);
  await block("links").locator(".hm-tile").first().waitFor();

  // Words that are no address: said under the field, which stays.
  await block("links").hover();
  await block("links").locator(".hm-add").click();
  const field = block("links").locator(".hm-addlink input");
  await field.fill("明天再看");
  await field.press("Enter");
  assert.equal((await block("links").locator(".hm-wrong").textContent()).trim(), w.notAddress);
  // An address: saved in Links, written at the end of the cover's links, a tile of the Home.
  await field.fill("https://new.example.com/reading");
  await field.press("Enter");
  await until(() => cover().includes("- https://new.example.com/reading\n"), "written into the cover's links");
  assert.ok(listClips(desk.home.world).some((clip) => clip.url.startsWith("https://new.example.com/reading")), "saved in Links");
  assert.equal(await block("links").locator(".hm-addlink").count(), 0, "the field goes once it is written");
  assert.equal((await page.locator(".tell").textContent()).includes(w.saved), true);
  await block("links").locator(".hm-all").click();
  await until(async () => (await block("links").locator(".hm-tile-name").allTextContents()).includes("new.example.com"), "a tile of its own");
  // Taken back: the row goes, and the link in Links, which this press saved.
  await page.locator(".tell button").click();
  await until(() => !cover().includes("new.example.com"), "the row taken off");
  await until(() => !listClips(desk.home.world).some((clip) => clip.url.startsWith("https://new.example.com")), "and the link in Links");
  // One the cover has already: said so, nothing written.
  const before = cover();
  await block("links").hover();
  await block("links").locator(".hm-add").click();
  await field.fill("https://problems.example.com/lru-cache");
  await field.press("Enter");
  await page.locator(".tell", { hasText: w.had }).waitFor();
  assert.equal(cover(), before);

  // 放入文件: a page in the folder holding the file, opened on the Desk; among the notes with the file's icon.
  await page.locator(".hm > input[type=file]").setInputFiles({ name: "第五讲 讲义.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
  await desk.at(`${desk.thing}/p/第五讲 讲义`);
  assert.ok(existsSync(join(desk.dataDir, "Notes", desk.folder, "第五讲 讲义.md")), "a page in the folder");
  await desk.toHome();
  assert.equal((await desk.notes())[0], "第五讲 讲义");
  assert.equal(await desk.noteItem("第五讲 讲义").locator(".hm-ic[data-own]").count(), 0, "drawn with the file's icon, not a page's");
  // Two files dropped on the Home: two pages, and how many is said.
  await page.locator(".hm").evaluate((home) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["a,b\n1,2\n"], "成绩.csv", { type: "text/csv" }));
    transfer.items.add(new File([new Uint8Array([137, 80, 78, 71])], "白板.png", { type: "image/png" }));
    home.dispatchEvent(new DragEvent("dragover", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    home.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
  });
  await page.locator(".tell", { hasText: w.dropped(2) }).waitFor();
  await until(async () => { const names = await desk.notes(); return names.includes("成绩") && names.includes("白板"); }, "both among the notes");
  assert.deepEqual(await untidy(page), TIDY, "the Home with files");
  await desk.shot("7-added");

  // A folder with no cover yet: its first link makes one.
  const bare = (await desk.op("goal.create", { name: "读论文", template: "blank" })).id;
  const bareCover = join(desk.dataDir, "Notes", w.root, "读论文", `${w.bench}.md`);
  await page.goto(`${desk.base}/#p=goal.home&item=${bare}`);
  // (Loaded afresh: the open page's list of things does not have the one just made through the API.)
  await page.reload();
  await block("links").locator(".hm-empty button").click();
  await block("links").locator(".hm-addlink input").fill("arxiv.example.org/abs/1");
  await block("links").locator(".hm-addlink input").press("Enter");
  await until(() => existsSync(bareCover) && readFileSync(bareCover, "utf8").includes("arxiv.example.org/abs/1"), "a cover made, the link in it");
  await block("links").locator(".hm-tile").first().waitFor();
  assert.deepEqual(desk.broke, []);
});
