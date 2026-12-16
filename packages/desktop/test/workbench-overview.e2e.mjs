/** A thing's overview (docs/design/workbench.md §16.17; V1): what opening its folder shows first. A plain page of the
 * app, no tabs: the thing's mark, name and what it is for, the days to its deadline; 「接着」, what its desk was left
 * with and the way back to it; how far along it is; and the components of its workbench page as cards in rows of
 * three, two, one, by the overview's width: to-dos and links show their first four rows, the quick note one line under
 * the last thing noted. The side has a row for the overview and one for the desk; a page pressed there goes on the
 * desk. Links: one is saved by its address (it is saved in Links too), picked from what Links holds, kept at the top,
 * and taken off this desk (Links keeps it); opening one marks it seen in Links. A `doors` block of before is read as
 * links with its file unchanged. 「摆桌子」, at the overview's top right, arranges the cards where they are.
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
    cards: "卡片", todosName: "清单", linksName: "链接", noteName: "速记", more: (n) => `还有 ${n} 件`, moreLinks: (n) => `还有 ${n} 条`, fewer: "收起",
    over: "概览", desk: "工作台", nextNone: "工作台上还空着", go: "接着做", back: "上一页",
    week: (n) => `本周做完 ${n} 件`, left: (n) => `还有 ${n} 天`, saved: "存下了，链接里也有", had: "已经在这张桌上", off: "从这张桌上拿掉了，链接里还在", putN: (n) => `放上了 ${n} 条`,
    arrange: "摆桌子", done: "摆好了", noLinks: "还没有链接", seen: "看过", unread: "没看", pinned: "钉住的", notAddress: "这不是网址", page: "页", spreadNone: "从侧栏点一页放上来",
    extra: "系统设计入门", beside: "放在旁边", door: "常去的题库", added: "整理这周的面经", other: "跑步",
  },
  en: {
    root: "Goals", bench: "Workbench", jots: "Quick notes", name: "Interviews", sentence: "Cover the common patterns before March", solution: "LRU write-up", material: "Ways to evict a cache",
    todos: ["Do problem 146: LRU cache", "Review linked list inserts and deletes", "Watch the second half of lecture 9", "Sort out this week's mistakes", "Send the write-up to a classmate", "Book a mock interview"], who: "A classmate",
    links: ["Problem bank", "Data structures course", "Ways to write an LRU", "Common linked list problems", "Interview notes, collected", "Hash table handout"],
    cards: "Cards", todosName: "To-dos", linksName: "Links", noteName: "Quick note", more: (n) => `${n} more`, moreLinks: (n) => `${n} more`, fewer: "Fewer",
    over: "Overview", desk: "Workbench", nextNone: "The workbench is empty", go: "Carry on", back: "Previous page",
    week: (n) => `${n} done this week`, left: (n) => `${n} d left`, saved: "Saved, in Links too", had: "Already on this desk", off: "Taken off this desk; still in Links", putN: (n) => `${n} put on`,
    arrange: "Arrange", done: "Done", noLinks: "No links yet", seen: "Seen", unread: "Unread", pinned: "Pinned", notAddress: "That is not a web address", page: "Page", spreadNone: "Pick a page in the side to put it here",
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

/** A throwaway world with one thing to work on: its workbench page with to-dos, links and a quick note, six to-dos on
 * it (one waits on someone, two more were finished this week), six links saved in Links (two of them looked at), a
 * deadline, and two pages. `cover`: the workbench page's own words, in place of the ones made here. */
async function open(t, locale, width, { height = 860, colorScheme = "light", cover, links: seedLinks = true } = {}) {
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
  // Its big picture and its method have words: opening the thing goes to its overview (docs/design/desk.md §4.1 7).
  const made = await query("goal.detail", { id: thing });
  for (const pageId of [made.pages.picture, made.pages.route]) {
    const read = await query("note.page", { id: pageId });
    const said = await fetch(`${base}/api/notes/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ library: read.library, id: pageId, base: read.fp, text: `${w.sentence}\n` }) });
    assert.equal(said.status, 200, "the big picture and the method are written");
  }

  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  // A link opens in the user's own browser: here, a tab of its own, which reaches nothing and is shut at once.
  const opened = [];
  context.on("page", (tab) => { if (tab !== page) { opened.push(tab); void tab.close().catch(() => undefined); } });
  const col = page.locator(".ov-cards");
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
  const side = async () => {
    if (!(await page.locator(".dk-chip").count())) return;
    if (!(await page.locator(".notes[data-drawer]").count())) await page.locator(".dk-chip").click();
    await page.waitForFunction(() => { const drawer = document.querySelector(".notes[data-drawer] .nt-side"); return !!drawer && drawer.getBoundingClientRect().left >= 0 && !drawer.getAnimations({ subtree: true }).some((one) => one.playState === "running"); });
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
    /** Where the overview's first row ( 「接着」 and how far along) and the cover's cards are. */
    boxes: () => page.evaluate(() => {
      const box = (el) => el?.getBoundingClientRect().toJSON() ?? null;
      return { next: box(document.querySelector(".ov-next")), progress: box(document.querySelector(".ov-progress")), cards: [...document.querySelectorAll(".ov-cards .nt-doc > .nt-widget")].map(box) };
    }),
    /** The side's rows to the thing's two places to work in, its overview and its desk: their words, whether each is
     * lit, and anything after the words (the desk's says nothing of how many: §16.19). */
    places: () => page.locator(".gl-place:is([data-place=over], [data-place=desk])").evaluateAll((all) => all.map((one) => [one.querySelector("span").textContent, one.getAttribute("aria-current") === "page", one.querySelector("small")?.textContent ?? ""])),
    /** Waits until the address is this item of the goals page. */
    async at(item) { await page.waitForFunction((want) => new URLSearchParams(location.hash.slice(1)).get("item") === want, item); },
    /** Opens the folder's side where it is folded away, and waits until the drawer it is then has come in whole. */
    side,
    /** Presses one of what is done to the workbench page less often, behind the ··· by the folder's name. */
    async tool(item) {
      await page.locator(".gl-fhead-tools > .nt-menu-wrap > .nt-ib").click();
      await page.locator(`.gl-fhead-tools .nt-menu ${item}`).click();
    },
    /** Sends a page of the folder beside the one in use, from its row in the side (a drawer when the side is folded). */
    async beside(title) {
      await side();
      await treeRow(title).hover();
      await treeRow(title).getByRole("button", { name: w.beside }).click();
      if (await page.locator(".nt-scrim").isVisible()) await page.locator(".nt-scrim").click({ position: { x: 600, y: 300 } });
    },
    shot: async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `overview-${locale}-${width}${colorScheme === "dark" ? "-dark" : ""}-${name}.png`) }); },
  };
}

// A walk through every state for a look (SHOTS=<folder>); the tests below say what must hold.
if (process.env.LOOK) {
  for (const [locale, width, colorScheme] of [["zh", 1440, "light"], ["en", 1440, "light"], ["zh", 1440, "dark"], ["en", 1180, "light"], ["zh", 1000, "light"], ["en", 880, "light"], ["zh", 760, "dark"]]) {
    test(`look ${locale} ${width} ${colorScheme}`, async (t) => {
      const desk = await open(t, locale, width, { colorScheme });
      const { page, w, piece } = desk;
      const check = async (name) => { await page.waitForTimeout(450); await desk.shot(name); const tidy = await untidy(page); if (JSON.stringify(tidy) !== JSON.stringify(TIDY)) console.log(`UNTIDY ${locale} ${width} ${name}: ${JSON.stringify(tidy)}`); };
      await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/o`);
      await piece("todos").locator(".bw-todo").first().waitFor();
      await check("1-overview");
      await piece("links").locator(".bw-link").nth(2).hover();
      await check("1a-hover");
      await page.locator(".ov-tools .bench-arrange").click();
      await page.locator(".bench-tray").waitFor();
      await check("2-arranging");
      await page.locator(".ov-tools .nt-pri").click();
      if (await page.locator(".gl-fhead-tools > .nt-menu-wrap > .nt-ib").isVisible()) {
        await desk.tool(".bench-as");
        await check("3-source");
        await page.locator(".ov-tools .bench-as").click();
        await desk.tool("[role=menuitem]:nth-last-child(2)");
        await check("4-history");
        await page.locator(".nt-history .nt-ib").first().click();
      }
      // A page on the desk, then back: 「接着」 says where the desk was left.
      await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/p/${encodeURIComponent(w.solution)}`);
      await page.locator(".dk-sheet .nt-doc").waitFor();
      await check("5-desk");
      await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/o`);
      await page.locator(".ov-next .ov-go").waitFor();
      await check("6-next");
      console.log(`broke ${locale} ${width}: ${JSON.stringify(desk.broke)}`);
    });
  }
}

for (const locale of ["zh", "en"]) {
  test(`The overview (${locale}, 1440px): opening the folder shows it, no tabs; where the thing stands, then the cards in rows of three; a page from the side goes on the desk, and 「接着」 leads back to it`, async (t) => {
    const desk = await open(t, locale, 1440);
    const { page, w, col, piece } = desk;
    // From the folders: a folder whose big picture and method are written opens on its overview (desk.md §4.1 7).
    await page.goto(`${desk.base}/#p=goal.home`);
    await page.locator(`.gl-folder[data-id="${desk.thing}"]`).click();
    await desk.at(`${desk.thing}/o`);
    await piece("todos").locator(".bw-todo").first().waitFor();
    await piece("links").locator(".bw-link").first().waitFor();

    // A plain page: no tabs in the top bar, not in the folder's colour. Its head: the name with nothing before it,
    // what the thing is for, the days to its deadline.
    assert.equal(await page.locator(".topbar .dk-name").count(), 0);
    assert.equal(await page.locator("main.page[data-held]").count(), 0);
    assert.equal(await page.locator(".ov-head > :first-child").getAttribute("class"), "ov-title");
    assert.equal(await page.locator(".ov-title h1").textContent(), w.name);
    assert.ok((await page.locator(".ov-title p").textContent()).includes(w.sentence));
    assert.equal(await page.locator(".ov-left").textContent(), w.left(DAYS_LEFT));
    // The side: whose folder it is, a small folder and its name; the search and 新建, and under them its two places,
    // the overview lit; nothing of the cards in it.
    assert.deepEqual(await page.locator(".gl-fname > *").evaluateAll((all) => all.map((one) => one.localName)), ["svg", "b"]);
    assert.equal(await page.locator(".gl-fhead + .nt-find + .gl-places").count(), 1, "the places stand under the search");
    assert.deepEqual(await desk.places(), [[w.over, true, ""], [w.desk, false, ""]]);
    assert.equal(await page.locator(".nt-side .bw").count(), 0);
    assert.equal(await page.locator(".nt-side [role=treeitem] > .nt-node[data-current]").count(), 0, "no page is in use on the overview");
    // 「接着」 with nothing done on the desk yet, and how far along: two finished this week.
    assert.equal(await page.locator(".ov-next .ov-next-at").textContent(), w.nextNone);
    assert.equal(await page.locator(".ov-progress .ov-week b").textContent(), w.week(2));
    // The cards: the cover's components, in its order, three to a row, as tall as the tallest in the row; 「接着」
    // takes two columns of the first row, how far along the third.
    assert.deepEqual(await col.locator(".nt-doc > .nt-widget .bw-name").allTextContents(), [w.todosName, w.linksName, w.noteName]);
    assert.equal(await col.getAttribute("aria-label"), w.cards);
    const laid = await desk.boxes();
    assert.equal(new Set(laid.cards.map((one) => Math.round(one.top))).size, 1, `one row: ${JSON.stringify(laid.cards)}`);
    assert.equal(new Set(laid.cards.map((one) => Math.round(one.height))).size, 1, `as tall as each other: ${JSON.stringify(laid.cards)}`);
    assert.ok(Math.abs(laid.next.width - (laid.cards[0].width * 2 + 14)) <= 2 && Math.abs(laid.progress.left - laid.cards[2].left) <= 2, JSON.stringify(laid));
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
    // The quick note: one line to write on; nothing has folds any more.
    assert.equal(await piece("note").locator("textarea").getAttribute("rows"), "1");
    assert.equal(await col.locator(".bw-fold").count(), 0);
    assert.deepEqual(await untidy(page), TIDY, "the overview");
    await desk.shot("1-overview");

    // A to-do ticked on its card is done on the todo list, and how far along counts it.
    await piece("todos").locator(".check").nth(0).click();
    await page.waitForFunction((said) => document.querySelector(".ov-progress .ov-week b")?.textContent === said, w.week(3));
    assert.equal(listTodos(desk.home.world, { includeDone: true }).find((todo) => todo.title === w.todos[0]).done, true);

    // A page pressed in the side goes on the desk as its main: its name in the top bar, the desk lit in the side, the
    // page lit.
    await desk.treeRow(w.solution).click();
    await desk.at(`${desk.thing}/p/${w.solution}`);
    await desk.shows([w.solution], "the page on the desk");
    assert.equal(await page.locator(".ov").count(), 0);
    assert.equal(await page.locator(".topbar .dk-name").count(), 1);
    assert.deepEqual(await desk.places(), [[w.over, false, ""], [w.desk, true, ""]]);
    assert.deepEqual(await page.locator(".nt-side [role=treeitem] > .nt-node[data-current] .nt-name").allTextContents(), [w.solution]);
    await desk.beside(w.material);
    await desk.shows([w.solution, w.material], "two side by side");

    // Back on the overview, from its row: the desk stays as it was left; 「接着」 says so.
    await page.locator(".gl-place[data-place=over]").click();
    await desk.at(`${desk.thing}/o`);
    await page.locator(".ov-next .ov-go").waitFor();
    assert.deepEqual(await desk.places(), [[w.over, true, ""], [w.desk, false, ""]]);
    assert.equal(await page.locator(".ov-next .ov-next-at").textContent(), w.solution);
    assert.ok((await page.locator(".ov-next .ov-next-meta").textContent()).includes(w.material), "what stands beside it");
    assert.equal((await page.locator(".ov-next .ov-go").textContent()).trim(), w.go);
    assert.equal(await page.locator(".topbar .dk-name").count(), 0);
    assert.deepEqual(await untidy(page), TIDY, "the overview with a desk to go back to");
    await desk.shot("2-next");
    // 「接着做」: the desk as it was left.
    await page.locator(".ov-next .ov-go").click();
    await desk.at(`${desk.thing}/p/${w.solution}`);
    await desk.shows([w.solution, w.material], "as it was left");
    // The side's row to the desk does the same; a page already in use, pressed from the overview, goes to the desk too.
    await page.locator(".gl-place[data-place=over]").click();
    await page.locator(".ov-next").waitFor();
    await desk.treeRow(w.solution).click();
    await desk.shows([w.solution, w.material], "already in use: the desk, as it was");
    assert.deepEqual(desk.broke, []);
  });

  test(`A thing's links (${locale}, 1440px): one saved by its address is in Links too, one is picked from Links, kept at the top, taken off this desk; opening one marks it seen`, async (t) => {
    const desk = await open(t, locale, 1440);
    const { page, w, piece, clips } = desk;
    await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/o`);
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
    await desk.shot("3-save");
    // An address: it is saved in Links (not looked at yet), and its row is on the cover page.
    await card.locator("input").first().fill("blog.example.org/consistent-hashing#part-2");
    await card.locator("button[type=submit]").click();
    await card.waitFor({ state: "detached" });
    assert.equal(await page.locator(".tell").first().textContent().then((said) => said.includes(w.saved)), true);
    const fresh = "https://blog.example.org/consistent-hashing";
    await desk.inLinks((all) => all.some((clip) => clip.url === fresh && clip.state === "unread"), "saved in Links");
    await desk.kept((text) => text.includes(`- ${clips[5].url}\n- ${fresh}\n`), "its row is the last of the block");
    await page.waitForFunction((n) => document.querySelectorAll(".ov-cards .bw-link").length === n, 7);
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
    await page.waitForFunction((n) => document.querySelectorAll(".ov-cards .bw-link").length === n, 7);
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
    await page.waitForFunction((title) => [...document.querySelectorAll(".ov-cards .bw-link")].find((one) => one.textContent.includes(title))?.querySelector(".bw-dot")?.dataset.s === "seen", w.links[4]);
    assert.equal(await link.locator(".bw-dot").getAttribute("aria-label"), w.seen);
    assert.equal(desk.opened.length, 1, "it opened in a tab of its own");
    assert.equal(await page.locator(".ov").count(), 1, "and the overview is still there");
    assert.deepEqual(desk.broke, []);
  });

  test(`The overview (${locale}, narrow): two cards to a row, then one; 「摆桌子」 at its top right arranges the cards where they are`, async (t) => {
    const desk = await open(t, locale, 760, { colorScheme: locale === "zh" ? "dark" : "light" });
    const { page, w, col, piece } = desk;
    await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/o`);
    await piece("todos").locator(".bw-todo").first().waitFor();

    // Under 900px the side starts folded, and the overview has no name before tabs: its name is on the page.
    assert.equal(await page.locator(".dk-chip").count(), 0);
    // Two to a row: 「接着」 and how far along share the first; the cards two and one.
    const two = await desk.boxes();
    assert.ok(Math.abs(two.next.top - two.progress.top) <= 1 && Math.abs(two.next.width - two.progress.width) <= 2, JSON.stringify(two));
    assert.deepEqual(two.cards.map((one) => Math.round(one.top)).map((top, _n, all) => top === all[0]), [true, true, false]);
    assert.deepEqual(await untidy(page), TIDY, "two to a row");
    await desk.shot("4-two");

    // 「摆桌子」, at the overview's top right: the cards are arranged where they are.
    await page.locator(".ov-tools .bench-arrange").click();
    await page.locator(".bench-tray").waitFor();
    assert.deepEqual(await untidy(page), TIDY, "the cards being arranged");
    await desk.shot("5-arranging");
    // The links one place up: the page's blocks change places, and nothing else of them changes.
    await piece("links").locator(".bw-tools .bw-tool").nth(0).click();
    await desk.kept((text) => /^```zirma\nwidget: links\n[\s\S]*```\n\n```zirma\nwidget: todos\nsize: main\n```\n\n```zirma\nwidget: note\n/.test(text), "the links stand first");
    await page.locator(".ov-tools .nt-pri").click();
    await page.locator(".bench-tray").waitFor({ state: "detached" });
    assert.deepEqual(await col.locator(".nt-doc > .nt-widget .bw-name").allTextContents(), [w.linksName, w.todosName, w.noteName], "in the order they were arranged into");

    // One to a row on a narrower overview: the app's sidebar unfolded beside it.
    await page.locator(".topbar .icon-btn[aria-pressed]").first().click();
    await page.waitForFunction(() => { const all = [...document.querySelectorAll(".ov-cards .nt-doc > .nt-widget")].map((one) => one.getBoundingClientRect().left); return all.length === 3 && new Set(all.map(Math.round)).size === 1; });
    assert.deepEqual(await untidy(page), TIDY, "one to a row");
    await desk.shot("6-one");
    assert.deepEqual(desk.broke, []);
  });
}

test("A doors block of before is read as links with its file unchanged; its first change writes it as a links block", async (t) => {
  const w = WORDS.zh;
  const doors = `\`\`\`zirma\nwidget: todos\nsize: main\n\`\`\`\n\n\`\`\`zirma\nwidget: doors\n- ${w.door} | ${SITES[0]}\n- ${w.material}.md\n\`\`\`\n`;
  const desk = await open(t, "zh", 1440, { cover: doors });
  const { page, piece, col } = desk;
  await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/o`);
  const links = col.locator(".bw[data-kind=doors]");
  await links.locator(".bw-link").first().waitFor();

  // Drawn as the thing's links: a door to a site is a link kept at the top, under the name it was given; a door to a
  // page is that page. Nothing is offered as doors any more.
  assert.equal(await links.locator(".bw-name").textContent(), w.linksName);
  assert.deepEqual(await links.locator(".bw-link").evaluateAll((all) => all.map((one) => [one.querySelector(".bw-link-words > span").textContent, one.querySelector(".bw-link-words small").textContent, !!one.querySelector(".bw-pin")])),
    [[w.door, "problems.example.com", true], [w.material, w.page, false]]);
  assert.equal(desk.file(), doors, "reading it changed nothing in the file");
  // The page goes on the desk, as anything opened from a card does.
  await links.locator("button.bw-link-go").click();
  await desk.shows([w.material], "the page a door led to, on the desk");
  assert.equal(desk.file(), doors);
  await page.locator(".gl-place[data-place=over]").click();
  await links.locator(".bw-link").first().waitFor();
  // Opened from here, the site is marked seen in Links, where it was saved: still nothing in the file.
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
  await page.locator(".ov-tools .bench-arrange").click();
  assert.deepEqual(await page.locator(".bench-tray .chip").allTextContents(), [w.todosName, w.linksName, w.noteName]);
  assert.deepEqual(desk.broke, []);
});

test("A thing with nothing finished this week and no route or deadline has no progress card; its desk with nothing in the middle says how a page comes to it", async (t) => {
  const desk = await open(t, "en", 1440, { links: false });
  const { page, w, col } = desk;
  const other = (await desk.op("goal.create", { name: w.other, template: "blank" })).id;
  await page.goto(`${desk.base}/#p=goal.home&item=${other}/o`);
  await col.locator(".bw[data-kind=note]").waitFor();
  assert.deepEqual(await col.locator(".nt-doc > .nt-widget .bw-name").allTextContents(), [w.noteName]);
  assert.deepEqual([await page.locator(".ov-progress").count(), await page.locator(".ov-left").count()], [0, 0], "nothing true to say yet: no card, no days");
  // 「接着」 has the whole row then.
  const laid = await desk.boxes();
  assert.ok(Math.abs(laid.next.width - laid.cards[0].width) > 100, JSON.stringify(laid));
  assert.deepEqual(await untidy(page), TIDY);
  // Its desk, with nothing out: the middle says how a page comes to it; the side's row says nothing of how many.
  await page.locator(".gl-place[data-place=desk]").click();
  await desk.at(`${other}/d`);
  assert.equal(await page.locator(".dk-spread-none").textContent(), w.spreadNone);
  assert.deepEqual(await desk.places(), [[w.over, false, ""], [w.desk, true, ""]]);

  // The first thing's overview, with no links yet: the component says so, and its + is on its head.
  await page.goto(`${desk.base}/#p=goal.home&item=${desk.thing}/o`);
  await desk.piece("links").locator(".bw-empty").waitFor();
  assert.equal(await desk.piece("links").locator(".bw-empty").textContent(), w.noLinks);
  assert.equal(await desk.piece("links").locator(".bw-slot .bw-tool").count(), 1);
  // A page from the side takes the place of the one alone in the middle; ‹ in the top bar brings it back.
  await desk.treeRow(w.solution).click();
  await desk.shows([w.solution], "a page from the side is the main");
  await desk.treeRow(w.material).click();
  await desk.shows([w.material], "another takes its place");
  await page.getByRole("button", { name: w.back }).click();
  await desk.shows([w.solution], "‹ brings the one before back");
  await desk.at(`${desk.thing}/p/${w.solution}`);
  assert.deepEqual(await untidy(page), TIDY, "one page in the middle");
  await desk.shot("7-back");
  // 「接着」 on the overview then names it, and leads back to it.
  await page.locator(".gl-place[data-place=over]").click();
  await page.locator(".ov-next .ov-go").waitFor();
  assert.equal(await page.locator(".ov-next .ov-next-at").textContent(), w.solution);
  await page.locator(".ov-next .ov-go").click();
  await desk.shows([w.solution], "back on the desk");
  assert.deepEqual(desk.broke, []);
});
