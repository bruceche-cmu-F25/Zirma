/** The small pieces beside the work on a thing's desk (docs/design/workbench.md §16.4, §16.5, §16.11; D3). The
 * components of the thing's workbench page stand in a column at the right of the middle and stay there while a page
 * is open; each folds to a line; to-dos and links show their first four rows. With two pages side by side the column
 * narrows by itself to a rail of icons and counts, a press shows one piece beside the rail until a press elsewhere,
 * and one button keeps the column wide or puts it away. A desk under 1000px always has the rail.
 * Links: one is saved by its address (it is saved in Links too), picked from what Links holds, kept at the top, and
 * taken off this desk (Links keeps it); opening one marks it seen in Links. A `doors` block of before is read as
 * links with its file unchanged. 「摆桌子」 arranges the column. The row at its foot counts what was done this week.
 * In Chinese and English, light and dark; no words overlap.
 * A real home node on a throwaway world; nothing asks a model, and no site is reached.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
    root: "目标", bench: "工作台", jots: "速记", name: "面试", sentence: "三月前把常见题型过一遍", solution: "LRU 题解", material: "缓存淘汰的几种做法",
    todos: ["做 146 题：LRU 缓存", "复习链表的增删", "看第 9 讲的后半段", "整理这周的错题", "把题解发给同学看", "约一次模拟面试"], who: "陈同学",
    links: ["题库", "数据结构课", "LRU 的几种写法", "链表常见题型", "面经汇总", "哈希表讲义"],
    pieces: "手边", todosName: "清单", linksName: "链接", noteName: "速记", more: (n) => `还有 ${n} 件`, moreLinks: (n) => `还有 ${n} 条`, fewer: "收起",
    week: (n) => `本周 ${n} 件`, left: (n) => `还有 ${n} 天`, saved: "存下了，链接里也有", had: "已经在这张桌上", off: "从这张桌上拿掉了，链接里还在", putN: (n) => `放上了 ${n} 条`,
    arrange: "摆桌子", done: "摆好了", noLinks: "还没有链接", seen: "看过", unread: "没看", pinned: "钉住的", notAddress: "这不是网址", page: "页", spreadNone: "从左边点一页，它到中间来",
    extra: "系统设计入门", beside: "放在旁边", door: "常去的题库", added: "整理这周的面经", other: "跑步",
  },
  en: {
    root: "Goals", bench: "Workbench", jots: "Quick notes", name: "Interviews", sentence: "Cover the common patterns before March", solution: "LRU write-up", material: "Ways to evict a cache",
    todos: ["Do problem 146: LRU cache", "Review linked list inserts and deletes", "Watch the second half of lecture 9", "Sort out this week's mistakes", "Send the write-up to a classmate", "Book a mock interview"], who: "A classmate",
    links: ["Problem bank", "Data structures course", "Ways to write an LRU", "Common linked list problems", "Interview notes, collected", "Hash table handout"],
    pieces: "At hand", todosName: "To-dos", linksName: "Links", noteName: "Quick note", more: (n) => `${n} more`, moreLinks: (n) => `${n} more`, fewer: "Fewer",
    week: (n) => `${n} this week`, left: (n) => `${n} d left`, saved: "Saved, in Links too", had: "Already on this desk", off: "Taken off this desk; still in Links", putN: (n) => `${n} put on`,
    arrange: "Arrange", done: "Done", noLinks: "No links yet", seen: "Seen", unread: "Unread", pinned: "Pinned", notAddress: "That is not a web address", page: "Page", spreadNone: "Pick a page at the left to bring it here",
    extra: "A primer on system design", beside: "Put beside", door: "The problem bank I use", added: "Write up this week's interviews", other: "Running",
  },
};
/** The sites of the sample links: none is reached (the page's own requests to anything but the node are refused). */
const SITES = ["https://problems.example.com/lru-cache", "https://course.example.edu/lecture-9", "https://blog.example.org/lru-ways", "https://problems.example.com/linked-lists", "https://forum.example.net/interviews", "https://course.example.edu/hash-tables"];
/** One more in Links that is on no desk: what 「从链接里选」 offers besides. */
const EXTRA = "https://docs.example.com/system-design";
const DAYS_LEFT = 80;

const localDay = (at) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

/** Words that overlap other words or lie outside the window, on the desk and the bar under it. */
const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .notes:not(.notes .notes), .sidebar .nt-side, main.page > .ask, .ev-pop")) {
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
  // What is shown beside the rail lies over the work on purpose, and the line that says the column is being arranged
  // stays at its top while the cards scroll under it: the words of each such layer are checked among themselves.
  const layer = (el) => (el.closest(".ev-pop") ? "pop" : el.closest(".dk-arrange-top") ? "top" : el.closest(".bw[data-peek], .nt-menu, .nt-history, .dk-col[data-over]") ? "over" : "page");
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

/** A throwaway world with one thing to work on: its workbench page with to-dos, links and a quick note, six to-dos on
 * it (one waits on someone, two more were finished this week), six links saved in Links (two of them looked at), a
 * deadline, and two pages. `cover`: the workbench page's own words, in place of the ones made here. */
async function open(t, locale, width, { height = 860, colorScheme = "light", cover, links: seedLinks = true } = {}) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "workbench-pieces");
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
  await op("note.create", { parent: folder, title: w.material, body: `${w.sentence}\n` });
  await op("note.create", { parent: folder, title: w.solution, body: `[[${w.material}]]\n\n${w.sentence}\n` });
  // Six open to-dos on the thing, the last waiting on someone; two more finished this week.
  for (const [n, title] of w.todos.entries()) {
    const made = await op("todo.add", { title, ...(n === w.todos.length - 1 ? { waitingOn: w.who } : {}) });
    await op("goal.attach", { id: thing, part: `todo:${made.id}` });
  }
  for (const title of ["done-1", "done-2"]) {
    const made = await op("todo.add", { title });
    await op("goal.attach", { id: thing, part: `todo:${made.id}` });
    await op("todo.complete", { id: made.id });
  }
  // Six links in Links, the first two looked at; the workbench page holds them as rows, the first two kept at the top.
  const clips = [];
  if (seedLinks) {
    for (const [n, url] of SITES.entries()) {
      const { clip } = await op("link.save", { url, title: w.links[n] });
      if (n < 2) await op("link.update", { id: clip.id, patch: { state: "seen" } });
      clips.push(clip);
    }
    await op("link.save", { url: EXTRA, title: w.extra });
  }
  const query = async (name, input) => (await (await fetch(`${base}/api/queries/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input }) })).json()).result;
  const coverId = `${folder}/${w.bench}`;
  const rows = clips.map((clip, n) => `- ${clip.url}${n < 2 ? " | pin" : ""}\n`).join("");
  const words = cover ?? `\`\`\`zirma\nwidget: todos\nsize: main\n\`\`\`\n\n\`\`\`zirma\nwidget: links\n${rows}\`\`\`\n\n\`\`\`zirma\nwidget: note\npage: ${w.jots}\n\`\`\`\n`;
  const detail = await query("note.page", { id: coverId });
  const saved = await fetch(`${base}/api/notes/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ library: detail.library, id: coverId, base: detail.fp, text: words }) });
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
  const col = page.locator(".dk-col");
  const piece = (kind) => col.locator(`.bw[data-kind=${kind}]`);
  const treeRow = (title) => page.locator(".nt-side [role=treeitem] > .nt-node").filter({ has: page.locator(".nt-name", { hasText: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) });
  /** The workbench page's file as it is kept, without its properties. */
  const file = () => readFileSync(join(dataDir, "Notes", `${coverId}.md`), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
  /** Waits until the file reads so. */
  const kept = async (expected, message) => {
    const until = Date.now() + 5000;
    while (!expected(file()) && Date.now() < until) await page.waitForTimeout(40);
    assert.ok(expected(file()), `${message}: ${file()}`);
  };
  /** Waits until Links holds what is asked of it. */
  const inLinks = async (expected, message) => {
    const until = Date.now() + 5000;
    let now = listClips(home.world);
    while (!expected(now) && Date.now() < until) { await page.waitForTimeout(40); now = listClips(home.world); }
    assert.ok(expected(now), `${message}: ${JSON.stringify(now.map((clip) => [clip.url, clip.state]))}`);
    return now;
  };
  /** The pages in the middle, left then right. */
  const middle = () => page.evaluate(() => [...document.querySelectorAll(".dk-sheet")].filter((sheet) => sheet.getClientRects().length)
    .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((sheet) => sheet.querySelector(".nt-title")?.value ?? null));
  return {
    page, base, w, broke, thing, folder, col, piece, treeRow, file, kept, inLinks, clips, op, home, opened, middle,
    /** Waits until the middle shows these pages, left then right. */
    async shows(titles, message) {
      const until = Date.now() + 5000;
      while (JSON.stringify(await middle()) !== JSON.stringify(titles) && Date.now() < until) await page.waitForTimeout(40);
      assert.deepEqual(await middle(), titles, message);
    },
    /** Sends a page of the folder beside the one in use, from its row in the side (a drawer when the side is folded). */
    async beside(title) {
      if (!(await page.locator(".nt-side").first().isVisible())) await page.locator(".dk-chip").click();
      await treeRow(title).hover();
      await treeRow(title).getByRole("button", { name: w.beside }).click();
      if (await page.locator(".nt-scrim").isVisible()) await page.locator(".nt-scrim").click({ position: { x: 600, y: 300 } });
    },
    /** Waits until the piece shown beside the rail has come in whole (it fades in), so that its words are looked at. */
    shown: () => page.waitForFunction(() => { const peek = document.querySelector(".dk-col .bw[data-peek]"); return !!peek && getComputedStyle(peek).opacity === "1" && !peek.getAnimations().some((one) => one.playState === "running"); }),
    /** The rail's buttons: what each says of its piece in a word. */
    rail: () => col.locator(".dk-pieces .bw-rb:not(.dk-col-foot .bw-rb)").evaluateAll((all) => all.map((one) => one.querySelector("b")?.textContent ?? "")),
    /** How the column stands: wide, a rail, or put away. */
    stands: () => col.getAttribute("data-as"),
    async standsAs(as, message) {
      const until = Date.now() + 5000;
      while ((await col.getAttribute("data-as")) !== as && Date.now() < until) await page.waitForTimeout(40);
      assert.equal(await col.getAttribute("data-as"), as, message);
    },
    shot: async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `pieces-${locale}-${width}${colorScheme === "dark" ? "-dark" : ""}-${name}.png`) }); },
  };
}

const BESIDE = { zh: "放在旁边", en: "Put beside" };

// A walk through every state for a look (SHOTS=<folder>); the tests below say what must hold.
if (process.env.LOOK) {
  for (const [locale, width, colorScheme] of [["zh", 1440, "light"], ["en", 1440, "light"], ["zh", 1440, "dark"], ["zh", 1180, "light"], ["en", 880, "light"], ["zh", 880, "dark"]]) {
    test(`look ${locale} ${width} ${colorScheme}`, async (t) => {
      const desk = await open(t, locale, width, { colorScheme });
      const { page, w, col, piece } = desk;
      const check = async (name) => { await page.waitForTimeout(450); await desk.shot(name); const tidy = await untidy(page); if (JSON.stringify(tidy) !== JSON.stringify(TIDY)) console.log(`UNTIDY ${locale} ${width} ${name}: ${JSON.stringify(tidy)}`); };
      await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/p/${encodeURIComponent(w.solution)}`);
      await page.locator(".dk-sheet .nt-doc").waitFor();
      await page.locator(".dk-col .bw-todo, .dk-col .bw-rb").first().waitFor();
      await page.waitForTimeout(400);
      await check("1-one");
      const as = await desk.stands();
      if (as === "full") {
        await piece("links").locator(".bw-more").click();
        await col.evaluate((el) => { el.scrollTop = el.scrollHeight; });
        await check("1b-more");
        await col.evaluate((el) => { el.scrollTop = 0; });
        await piece("links").locator(".bw-fold").click();
        await check("1c-folded");
        await piece("links").locator(".bw-fold").click();
        await piece("links").locator(".bw-link").nth(2).hover();
        await check("1d-hover");
        await piece("links").locator(".bw-slot .bw-tool").click();
        await page.locator(".ev-pop").waitFor();
        await check("1e-save");
        await page.locator(".ev-pop .bw-foot-lead").click();
        await page.locator(".nt-linkpick").waitFor();
        await check("1f-pick");
        await page.keyboard.press("Escape");
      }
      // Two side by side: the rail.
      if (!(await page.locator(".nt-side").first().isVisible())) await page.locator(".dk-chip").click();
      await desk.treeRow(w.material).hover();
      await desk.treeRow(w.material).getByRole("button", { name: BESIDE[locale] }).click();
      if (await page.locator(".nt-scrim").isVisible()) await page.locator(".nt-scrim").click({ position: { x: 600, y: 300 } });
      await page.waitForTimeout(500);
      await check("2-two");
      if ((await desk.stands()) === "rail") {
        await col.locator(".bw-rb").nth(1).click();
        await page.waitForTimeout(300);
        await check("2b-peek-links");
        await col.locator(".bw-rb").nth(0).click();
        await page.waitForTimeout(300);
        await check("2c-peek-todos");
        await page.locator(".dk-sheet .nt-doc").first().click();
        await page.waitForTimeout(200);
        const tally = col.locator(".bw-rb").filter({ has: page.locator("[data-icon=tally]") });
        if (await tally.count()) { await tally.click(); await page.waitForTimeout(250); await check("2d-peek-progress"); await page.keyboard.press("Escape"); }
        await col.locator(".dk-col-foot .bw-rb").click();
        await page.waitForTimeout(200);
        await check("2e-menu");
        await page.keyboard.press("Escape");
        await page.locator(".dk-turn").click();
        await page.waitForTimeout(300);
        await check("2f-turned");
      }
      // Arranged, the page as it is written, the history, put away, laid out.
      await page.locator(".dk-turn").click();
      await page.waitForTimeout(300);
      await check("3-next-turn");
      while ((await desk.stands()) === "away") { await page.locator(".dk-pull").click(); await page.waitForTimeout(200); }
      const railed = (await desk.stands()) === "rail";
      if (railed) { await col.locator(".dk-col-foot .bw-rb").click(); await page.locator(".nt-menu .bench-arrange").click(); } else await col.locator(".dk-col-foot .bench-arrange").click();
      await page.waitForTimeout(300);
      await col.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await check("4-arranging");
      await col.locator(".dk-arrange-top .nt-pri").click();
      if ((await desk.stands()) === "rail") await col.locator(".dk-col-foot .bw-rb").click(); else await col.locator(".dk-col-foot .nt-ib").click();
      await page.locator(".nt-menu .bench-as").click();
      await page.waitForTimeout(300);
      await check("5-source");
      await page.locator(".dk-source-top .chip").click();
      await page.waitForTimeout(200);
      if ((await desk.stands()) === "rail") await col.locator(".dk-col-foot .bw-rb").click(); else await col.locator(".dk-col-foot .nt-ib").click();
      await page.locator(".nt-menu [role=menuitem]").filter({ hasText: locale === "zh" ? "历史" : "History" }).click();
      await page.waitForTimeout(300);
      await check("6-history");
      await page.locator(".nt-history .nt-ib").click();
      // Nothing in the middle: what is out is laid out.
      if (!(await page.locator(".nt-side").first().isVisible())) await page.locator(".dk-chip").click();
      await page.locator(".nt-side").getByText(w.bench, { exact: true }).click();
      if (await page.locator(".nt-scrim").isVisible()) await page.locator(".nt-scrim").click({ position: { x: 600, y: 300 } });
      await page.waitForTimeout(400);
      await check("7-laid-out");
      console.log(`broke ${locale} ${width}: ${JSON.stringify(desk.broke)}`);
    });
  }
}

for (const locale of ["zh", "en"]) {
  test(`The small pieces (${locale}, 1440px): a column beside the work; each folds; it narrows by itself beside two pages, is kept wide, and is put away`, async (t) => {
    const desk = await open(t, locale, 1440);
    const { page, w, col, piece } = desk;
    await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/p/${encodeURIComponent(w.solution)}`);
    await page.locator(".dk-sheet .nt-doc").waitFor();
    await piece("todos").locator(".bw-todo").first().waitFor();
    await piece("links").locator(".bw-link").first().waitFor();

    // One page in the middle, and at its right the small pieces: a column of cards, in the page's order, each named.
    await desk.standsAs("full", "wide beside one page");
    const boxes = await page.evaluate(() => ({ mid: document.querySelector(".dk-mid").getBoundingClientRect().toJSON(), col: document.querySelector(".dk-col").getBoundingClientRect().toJSON() }));
    assert.ok(boxes.col.left >= boxes.mid.right && Math.round(boxes.col.width) === 288, JSON.stringify(boxes));
    assert.deepEqual(await col.locator(".nt-doc > .nt-widget .bw-name").allTextContents(), [w.todosName, w.linksName, w.noteName]);
    assert.equal(await col.getAttribute("aria-label"), w.pieces);
    // To-dos and links show their first four rows; the rest are one press away, and fold back.
    assert.deepEqual(await piece("todos").locator(".bw-title").allTextContents(), w.todos.slice(0, 4));
    assert.equal(await piece("todos").locator(".bw-more").textContent(), w.more(2));
    await piece("todos").locator(".bw-more").click();
    assert.deepEqual(await piece("todos").locator(".bw-title").allTextContents(), w.todos, "the user's own, then the one that waits on someone");
    assert.equal(await piece("todos").locator(".bw-more").textContent(), w.fewer);
    await piece("todos").locator(".bw-more").click();
    assert.equal(await piece("todos").locator(".bw-todo").count(), 4);
    // Links: the ones kept at the top first, marked so; the others say whether they have been looked at, in Links' words.
    const rows = () => piece("links").locator(".bw-link").evaluateAll((all) => all.map((one) => [one.querySelector(".bw-link-words > span").textContent, one.querySelector(".bw-link-words small").textContent, one.querySelector(".bw-pin") ? "pin" : one.querySelector(".bw-dot")?.dataset.s ?? ""]));
    assert.deepEqual(await rows(), [[w.links[0], "problems.example.com", "pin"], [w.links[1], "course.example.edu", "pin"], [w.links[2], "blog.example.org", "unread"], [w.links[3], "problems.example.com", "unread"]]);
    assert.deepEqual([await piece("links").locator(".bw-pin").first().getAttribute("aria-label"), await piece("links").locator(".bw-dot").first().getAttribute("aria-label")], [w.pinned, w.unread]);
    assert.equal(await piece("links").locator(".bw-more").textContent(), w.moreLinks(2));
    // The quick note is one line. At the foot: what was finished this week, and the days to the deadline.
    assert.equal(await piece("note").locator("textarea").getAttribute("rows"), "1");
    assert.deepEqual([await col.locator(".dk-stat b").textContent(), await col.locator(".dk-due").textContent()], [w.week(2), w.left(DAYS_LEFT)]);
    assert.deepEqual(await untidy(page), TIDY, "one page and the column");
    await desk.shot("1-column");

    // A piece folds to one line, which keeps what it says of itself; it is still folded when the page is read again.
    await piece("links").locator(".bw-fold").click();
    assert.equal(await piece("links").getAttribute("data-shut"), "true");
    assert.deepEqual([await piece("links").locator(".bw-fact").textContent(), await piece("links").locator(".bw-link").first().isVisible()], ["6", false]);
    assert.deepEqual(await untidy(page), TIDY, "a piece folded");
    await page.reload();
    await piece("todos").locator(".bw-todo").first().waitFor();
    assert.equal(await piece("links").getAttribute("data-shut"), "true", "kept on this device");
    await piece("links").locator(".bw-fold").click();
    await piece("links").locator(".bw-link").first().waitFor();

    // A second page beside the first: the column gives way by itself, to a rail of icons and counts.
    await desk.beside(w.material);
    await desk.shows([w.solution, w.material], "two side by side");
    await desk.standsAs("rail", "narrowed beside two pages");
    assert.equal(Math.round((await col.boundingBox()).width), 46);
    assert.deepEqual(await desk.rail(), ["5", "6", "", "2"], "to-dos in the user's hands, links, the quick note (which says nothing), done this week");
    assert.equal(await col.locator(".bw:visible").count(), 0, "no card shows until one is pressed");
    assert.deepEqual(await untidy(page), TIDY, "two pages and the rail");
    await desk.shot("2-rail");
    // A press shows that piece beside the rail, over the work, until a press elsewhere.
    await col.locator(".bw-rb").nth(1).click();
    await piece("links").locator(".bw-link").first().waitFor();
    await desk.shown();
    assert.equal(await piece("links").getAttribute("data-peek"), "true");
    const peek = await piece("links").boundingBox(), rail = await col.boundingBox();
    assert.ok(peek.x + peek.width <= rail.x && peek.x > 0 && Math.round(peek.width) === 300, JSON.stringify({ peek, rail }));
    assert.equal(await col.locator(".bw-rb").nth(1).getAttribute("aria-expanded"), "true");
    assert.deepEqual(await untidy(page), TIDY, "a piece shown beside the rail");
    await desk.shot("3-peek");
    await col.locator(".bw-rb").nth(0).click();
    await piece("todos").locator(".bw-todo").first().waitFor();
    assert.equal(await piece("links").isVisible(), false, "one at a time");
    await page.locator(".dk-sheet .nt-doc").first().click();
    await piece("todos").waitFor({ state: "hidden" });
    await col.locator(".bw-rb").nth(3).click();
    assert.equal(await col.locator(".dk-progress[data-peek] .dk-stat b").textContent(), w.week(2));
    await page.keyboard.press("Escape");
    await col.locator(".dk-progress[data-peek]").waitFor({ state: "detached" });

    // The button at the end of the row keeps it wide beside the two; back to one page, that is let go.
    await page.locator(".dk-turn").click();
    await desk.standsAs("full", "kept wide beside two pages");
    await desk.shows([w.solution, w.material], "both pages are still there");
    assert.deepEqual(await untidy(page), TIDY, "two pages and the column kept wide");
    // The cross on the other's tab takes it off the desk (§16.15: no buttons on a sheet).
    await page.locator(".topbar .dk-tab", { hasText: w.material }).hover();
    await page.locator(".topbar .dk-tab", { hasText: w.material }).locator(".dk-tab-off").click();
    await desk.shows([w.solution], "one taken off");
    await desk.standsAs("full", "wide beside one page");
    await desk.beside(w.material);
    await desk.standsAs("rail", "it gives way again the next time");

    // Wide, the same button puts the whole column away; a handle at the desk's edge brings it back.
    await page.locator(".topbar .dk-tab", { hasText: w.material }).hover();
    await page.locator(".topbar .dk-tab", { hasText: w.material }).locator(".dk-tab-off").click();
    await desk.standsAs("full", "wide again");
    await page.locator(".dk-turn").click();
    await desk.standsAs("away", "put away");
    assert.equal(await col.isVisible(), false);
    assert.equal(await page.locator(".dk-pull").textContent(), w.pieces);
    assert.deepEqual(await untidy(page), TIDY, "the column put away");
    await page.reload();
    await page.locator(".dk-pull").waitFor();
    assert.equal(await desk.stands(), "away", "kept on this device");
    await page.locator(".dk-pull").click();
    await desk.standsAs("full", "brought back");
    await piece("todos").locator(".bw-todo").first().waitFor();
    assert.deepEqual(desk.broke, []);
  });

  test(`A thing's links (${locale}, 1440px): one saved by its address is in Links too, one is picked from Links, kept at the top, taken off this desk; opening one marks it seen`, async (t) => {
    const desk = await open(t, locale, 1440);
    const { page, w, piece, clips } = desk;
    await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/p/${encodeURIComponent(w.solution)}`);
    await piece("links").locator(".bw-link").first().waitFor();
    await piece("links").locator(".bw-more").click();
    const names = () => piece("links").locator(".bw-link-words > span").allTextContents();
    assert.deepEqual(await names(), w.links);
    const before = desk.file();

    // 「存一条」, the + on the component's head: a card over the page. Words that are no address are refused in it.
    await piece("links").locator(".bw-slot .bw-tool").click();
    const card = page.locator(".ev-pop .bw-card");
    await card.locator("input").first().fill("nowhere at all");
    await card.locator("button[type=submit]").click();
    assert.equal(await card.locator(".bw-problem").textContent(), w.notAddress);
    assert.deepEqual(await untidy(page), TIDY, "the card to save a link");
    await desk.shot("4-save");
    // An address: it is saved in Links (not looked at yet), and its row is on the cover page.
    await card.locator("input").first().fill("blog.example.org/consistent-hashing#part-2");
    await card.locator("button[type=submit]").click();
    await card.waitFor({ state: "detached" });
    assert.equal(await page.locator(".tell").first().textContent().then((said) => said.includes(w.saved)), true);
    const fresh = "https://blog.example.org/consistent-hashing";
    await desk.inLinks((all) => all.some((clip) => clip.url === fresh && clip.state === "unread"), "saved in Links");
    await desk.kept((text) => text.includes(`- ${clips[5].url}\n- ${fresh}\n`), "its row is the last of the block");
    await page.waitForFunction((n) => document.querySelectorAll(".dk-col .bw-link").length === n, 7);
    // Taken back from the line at the foot: its row goes, and so does the link this press saved.
    await page.locator(".tell button").first().click();
    await desk.kept((text) => text === before, "the page reads as before");
    await desk.inLinks((all) => !all.some((clip) => clip.url === fresh), "and Links no longer has it");

    // 「从链接里选」: what Links holds, in the notes' own card; the one chosen is put on, and nothing is saved twice.
    await piece("links").locator(".bw-slot .bw-tool").click();
    await card.locator(".bw-foot-lead").click();
    const pick = page.locator(".nt-linkpick");
    await pick.locator("[role=option]", { hasText: w.extra }).click();
    assert.deepEqual(await untidy(page), TIDY, "the card to pick from Links");
    await pick.locator(".nt-pri").click();
    await pick.waitFor({ state: "detached" });
    await desk.kept((text) => text.includes(`- ${clips[5].url}\n- ${EXTRA}\n`), "the picked link's row");
    assert.equal(await page.locator(".tell").first().textContent().then((said) => said.includes(w.putN(1))), true);
    assert.equal((await desk.inLinks(() => true, "")).filter((clip) => clip.url === EXTRA).length, 1);
    await page.waitForFunction((n) => document.querySelectorAll(".dk-col .bw-link").length === n, 7);
    assert.deepEqual(await names(), [...w.links, w.extra]);
    // One already on this desk is not put on twice.
    await piece("links").locator(".bw-slot .bw-tool").click();
    await card.locator("input").first().fill(clips[2].url);
    await card.locator("button[type=submit]").click();
    await card.waitFor({ state: "detached" });
    await page.waitForFunction((said) => document.querySelector(".tell")?.textContent.includes(said), w.had);
    assert.equal(await piece("links").locator(".bw-link").count(), 7);

    // Kept at the top: a mark after its row, and it stands with the others kept there; and let go again.
    const third = piece("links").locator(".bw-link").nth(2);
    await third.hover();
    assert.deepEqual(await untidy(page), TIDY, "a row under the pointer");
    await third.locator(".bw-link-tools .bw-tool").first().click();
    await desk.kept((text) => text.includes(`- ${clips[2].url} | pin\n`), "the row is marked");
    assert.equal(await piece("links").locator(".bw-link[data-pin]").count(), 3);
    await piece("links").locator(".bw-link").nth(2).hover();
    await piece("links").locator(".bw-link").nth(2).locator(".bw-link-tools .bw-tool").first().click();
    await desk.kept((text) => text.includes(`- ${clips[2].url}\n`), "the mark is gone");

    // Taken off this desk: its row alone. Links keeps the link; the line at the foot puts the row back where it was.
    await piece("links").locator(".bw-link").nth(3).hover();
    await piece("links").locator(".bw-link").nth(3).locator(".bw-link-tools .bw-tool").last().click();
    await desk.kept((text) => !text.includes(clips[3].url), "its row is gone");
    assert.equal(await page.locator(".tell").first().textContent().then((said) => said.includes(w.off)), true);
    assert.ok((await desk.inLinks(() => true, "")).some((clip) => clip.url === clips[3].url), "Links still has it");
    assert.deepEqual(await names(), [...w.links.slice(0, 3), ...w.links.slice(4), w.extra]);
    await page.locator(".tell button").first().click();
    await desk.kept((text) => text.includes(`- ${clips[2].url}\n- ${clips[3].url}\n- ${clips[4].url}\n`), "back between its neighbours");

    // Opened from here (in the user's own browser), Links is told it has been looked at.
    const link = piece("links").locator(".bw-link", { hasText: w.links[4] });
    assert.deepEqual([await link.locator("a").getAttribute("href"), await link.locator("a").getAttribute("target"), await link.locator(".bw-dot").getAttribute("data-s")], [clips[4].url, "_blank", "unread"]);
    await link.locator("a").click();
    await desk.inLinks((all) => all.find((clip) => clip.url === clips[4].url)?.state === "seen", "marked seen in Links");
    await page.waitForFunction((title) => [...document.querySelectorAll(".dk-col .bw-link")].find((one) => one.textContent.includes(title))?.querySelector(".bw-dot")?.dataset.s === "seen", w.links[4]);
    assert.equal(await link.locator(".bw-dot").getAttribute("aria-label"), w.seen);
    assert.equal(desk.opened.length, 1, "it opened in a tab of its own");
    assert.deepEqual(await desk.middle(), [w.solution], "and the desk is as it was");
    assert.deepEqual(desk.broke, []);
  });

  test(`The small pieces (${locale}, 880px): a narrow desk always has the rail; a piece shown beside it is used there; the column is arranged over the work`, async (t) => {
    const desk = await open(t, locale, 880, { colorScheme: locale === "zh" ? "dark" : "light" });
    const { page, w, col, piece } = desk;
    await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/p/${encodeURIComponent(w.solution)}`);
    await page.locator(".dk-sheet .nt-doc").waitFor();
    await col.locator(".bw-rb").first().waitFor();

    // Under 1000px the column is the rail whatever is in the middle; the button puts it away and brings it back.
    await desk.standsAs("rail", "a rail beside one page");
    await page.waitForFunction(() => document.querySelectorAll(".dk-pieces .bw-rb b").length >= 3);
    assert.deepEqual(await desk.rail(), ["5", "6", "", "2"]);
    assert.deepEqual(await untidy(page), TIDY, "one page and the rail");
    await desk.shot("1-rail");
    await page.locator(".dk-turn").click();
    await desk.standsAs("away", "a narrow desk cannot keep it wide: it is put away");
    await page.locator(".dk-turn").click();
    await desk.standsAs("rail", "and comes back as the rail");

    // The to-dos, shown beside the rail: one ticked there is done on the todo list, and the counts follow.
    await col.locator(".bw-rb").nth(0).click();
    await piece("todos").locator(".bw-todo").first().waitFor();
    await desk.shown();
    assert.deepEqual(await untidy(page), TIDY, "the to-dos beside the rail");
    await desk.shot("2-peek");
    await piece("todos").locator(".check").nth(0).click();
    await page.waitForFunction(() => document.querySelector(".dk-pieces .bw-rb b")?.textContent === "4");
    // (What was done this week is read again when the todo list says it changed, a moment after the tick.)
    await page.waitForFunction(() => document.querySelector(".dk-pieces .bw-rb [data-icon=tally] + b")?.textContent === "3");
    assert.deepEqual(await desk.rail(), ["4", "6", "", "3"], "one fewer to do, one more done this week");
    assert.equal(listTodos(desk.home.world, { includeDone: true }).find((todo) => todo.title === w.todos[0]).done, true);
    // One added from its head, in a card over the page: the piece is still shown when the card is gone.
    await piece("todos").locator(".bw-slot .bw-tool").click();
    await page.locator(".ev-pop .bw-card input").first().fill(w.added);
    assert.deepEqual(await untidy(page), TIDY, "the card to add a to-do");
    await page.locator(".ev-pop .bw-card button[type=submit]").click();
    await page.locator(".ev-pop").waitFor({ state: "detached" });
    await page.waitForFunction(() => document.querySelector(".dk-pieces .bw-rb b")?.textContent === "5");
    assert.equal(await piece("todos").isVisible(), true);
    await page.locator(".dk-sheet .nt-doc").first().click();
    await piece("todos").waitFor({ state: "hidden" });

    // 「摆桌子」, behind the rail's ···: the column lies over the work, whole, until it is done.
    await col.locator(".dk-col-foot .bw-rb").click();
    await page.locator(".nt-menu .bench-arrange").click();
    await page.locator(".bench-tray").waitFor();
    assert.deepEqual([await col.getAttribute("data-as"), await col.getAttribute("data-over")], ["full", "true"]);
    assert.deepEqual(await untidy(page), TIDY, "the column being arranged");
    await desk.shot("3-arranging");
    // The links one place up: the page's blocks change places, and nothing else of them changes.
    await piece("links").locator(".bw-tools .bw-tool").nth(0).click();
    await desk.kept((text) => /^```zirma\nwidget: links\n[\s\S]*```\n\n```zirma\nwidget: todos\nsize: main\n```\n\n```zirma\nwidget: note\n/.test(text), "the links stand first");
    await col.locator(".dk-arrange-top .nt-pri").click();
    await desk.standsAs("rail", "done: the rail again");
    assert.equal(await col.getAttribute("data-over"), null);
    await page.waitForFunction(() => document.querySelectorAll(".dk-pieces .bw-rb b").length >= 3);
    assert.deepEqual(await desk.rail(), ["6", "5", "", "3"], "in the order they were arranged into");
    assert.deepEqual(await untidy(page), TIDY, "the rail after arranging");
    assert.deepEqual(desk.broke, []);
  });
}

test("A doors block of before is read as links with its file unchanged; its first change writes it as a links block", async (t) => {
  const w = WORDS.zh;
  const doors = `\`\`\`zirma\nwidget: todos\nsize: main\n\`\`\`\n\n\`\`\`zirma\nwidget: doors\n- ${w.door} | ${SITES[0]}\n- ${w.material}.md\n\`\`\`\n`;
  const desk = await open(t, "zh", 1440, { cover: doors });
  const { page, piece, col } = desk;
  await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/p/${encodeURIComponent(w.solution)}`);
  const links = col.locator(".bw[data-kind=doors]");
  await links.locator(".bw-link").first().waitFor();

  // Drawn as the thing's links: a door to a site is a link kept at the top, under the name it was given; a door to a
  // page is that page. Nothing is offered as doors any more.
  assert.equal(await links.locator(".bw-name").textContent(), w.linksName);
  assert.deepEqual(await links.locator(".bw-link").evaluateAll((all) => all.map((one) => [one.querySelector(".bw-link-words > span").textContent, one.querySelector(".bw-link-words small").textContent, !!one.querySelector(".bw-pin")])),
    [[w.door, "problems.example.com", true], [w.material, w.page, false]]);
  assert.equal(desk.file(), doors, "reading it changed nothing in the file");
  // The page opens beside the work, as anything opened from a piece does.
  await links.locator("button.bw-link-go").click();
  await desk.shows([w.solution, w.material], "the page a door led to, beside the page in use");
  assert.equal(desk.file(), doors);
  // Opened from here, the site is marked seen in Links, where it was saved: still nothing in the file.
  await page.locator(".dk-turn").click();
  await desk.standsAs("full", "kept wide to see the links");
  await links.locator("a.bw-link-go").click();
  await desk.inLinks((all) => all.find((clip) => clip.url === SITES[0])?.state === "seen", "seen in Links");
  assert.equal(desk.file(), doors);

  // The first change made from here (the site no longer kept at the top) writes the block as the links it reads as.
  await links.locator(".bw-link").first().hover();
  await links.locator(".bw-link").first().locator(".bw-link-tools .bw-tool").first().click();
  await desk.kept((text) => text === doors.replace("widget: doors", "widget: links"), "a links block, the site's row without the mark");
  await piece("links").locator(".bw-link").first().waitFor();
  assert.equal(await piece("links").locator(".bw-pin").count(), 0);
  await piece("links").locator(".bw-link").first().hover();
  await piece("links").locator(".bw-link").first().locator(".bw-link-tools .bw-tool").first().click();
  await desk.kept((text) => text.includes(`widget: links\n- ${w.door} | ${SITES[0]} | pin\n- ${w.material}.md\n`), "kept at the top again, said in its row");
  // 「摆桌子」 offers links, the to-dos and the quick note to put on: no doors.
  await col.locator(".dk-col-foot .bench-arrange").click();
  assert.deepEqual(await page.locator(".bench-tray .chip").allTextContents(), [w.todosName, w.linksName, w.noteName]);
  assert.deepEqual(desk.broke, []);
});

test("A thing with nothing finished this week and no deadline has no progress row; with nothing out, the middle says how a page comes to it", async (t) => {
  const desk = await open(t, "en", 1440, { links: false });
  const { page, w, col } = desk;
  const other = (await desk.op("goal.create", { name: w.other, template: "blank" })).id;
  await page.goto(`${desk.base}/#p=goal.home&item=${other}`);
  await col.locator(".bw[data-kind=note]").waitFor();
  assert.equal(await page.locator(".dk-spread-none").textContent(), w.spreadNone);
  assert.deepEqual(await col.locator(".nt-doc > .nt-widget .bw-name").allTextContents(), [w.noteName]);
  assert.equal(await col.locator(".dk-progress").count(), 0, "nothing true to say yet: no row");
  assert.deepEqual(await untidy(page), TIDY);
  // The first thing's desk, with no links yet: the component says so, and its + is on its head.
  await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}`);
  await desk.piece("links").locator(".bw-empty").waitFor();
  assert.equal(await desk.piece("links").locator(".bw-empty").textContent(), w.noLinks);
  assert.equal(await desk.piece("links").locator(".bw-slot .bw-tool").count(), 1);
  assert.deepEqual([await col.locator(".dk-stat b").textContent(), await col.locator(".dk-due").textContent()], [w.week(2), w.left(DAYS_LEFT)]);
  // What is out is laid out in the middle once the last page there is taken off (its tab's cross): a page from the
  // side takes the place of the one alone in the middle, which stays out, and is then taken off.
  await desk.treeRow(w.solution).click();
  await desk.shows([w.solution], "a page from the side comes to the middle");
  await desk.treeRow(w.material).click();
  await desk.shows([w.material], "another takes its place");
  await page.locator(".topbar .dk-tab", { hasText: w.material }).hover();
  await page.locator(".topbar .dk-tab", { hasText: w.material }).locator(".dk-tab-off").click();
  await page.locator(".dk-mini").waitFor();
  assert.deepEqual(await page.locator(".dk-mini .dk-mini-name > span").allTextContents(), [w.solution]);
  assert.deepEqual(await untidy(page), TIDY, "what is out, laid out");
  await desk.shot("5-laid-out");
  await page.locator(".dk-mini").click();
  await desk.shows([w.solution], "pressed, it comes back to the middle");
  assert.deepEqual(desk.broke, []);
});
