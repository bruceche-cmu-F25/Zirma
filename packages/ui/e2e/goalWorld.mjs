/** One theme to try goal mode on (docs/design/desk.md §17), for workbench-overview, workbench-desk and workbench-phone.e2e.mjs: a
 * real home node on a throwaway world, with a theme whose folder has five notes (one with a page under it); a note taken
 * from outside it and two links; three things at hand; seven to-dos of the user's and one waited on; and three
 * workbenches, the last one archived. A stand-in answers for the model and keeps what each question came with; no site is
 * reached. With it, the ways to press, drag and read that they need. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createLinksModule, listClips } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

export const WORDS = {
  zh: {
    root: "目标", cover: "工作台", name: "学机器学习", sentence: "能自己推一遍，再从零写出来", untitled: "无标题", overview: "总览", main: "主线", notes: "笔记", linksIn: "链接",
    derive: "反向传播的推导", loss: "损失函数笔记", papers: "要读的论文", symbols: "符号表", week: "第三周小结", draft: "草稿", outside: "链式法则", links: ["从零写神经网络", "可视化解释", "第九讲 讲义"],
    benches: { first: "推一遍反向传播", second: "对着符号表看损失", third: "期中复习" }, todos: ["把第三行接着推完", "读完第九讲的讲义", "用数值检查一遍梯度", "整理这周的问题", "挑一个小数据集", "写一个最小的训练循环", "画出损失曲线"], waiting: "等助教回邮件", ask: "这里还差什么？", askMore: "那先补哪个？", reply: "还差一个例子。",
  },
  en: {
    root: "Goals", cover: "Workbench", name: "Machine learning", sentence: "Derive it by hand, then write it from scratch", untitled: "Untitled", overview: "Overview", main: "Main thread", notes: "Notes", linksIn: "Links",
    derive: "Deriving backpropagation", loss: "Notes on loss functions", papers: "Papers to read", symbols: "Symbols", week: "Week three in short", draft: "Rough work", outside: "Chain rule", links: ["Networks from scratch", "Seen in pictures", "Lecture nine"],
    benches: { first: "Derive backpropagation", second: "Losses beside the symbols", third: "Midterm review" }, todos: ["Finish the third line of the derivation", "Read the notes of lecture nine", "Check the gradients by number", "Sort this week's questions", "Pick a small data set", "Write the smallest training loop", "Plot the loss"], waiting: "Wait for the assistant's mail", ask: "What is missing here?", askMore: "Which one first?", reply: "An example.",
  },
};
export const SITES = ["https://course.example.edu/zero-to-hero", "https://blog.example.org/in-pictures", "https://course.example.edu/lecture-9"];

/** Words that overlap other words or lie outside the window, on the page, its side, the bar and whatever is open over
 * them, each layer checked among itself; the one-time hint over the bar's + floats over the page by design. */
export const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .notes:not(.notes .notes), .side-host .gl-nav, .gl-top, main.page > .ask, .ev-pop, .gl-float")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement, style = getComputedStyle(el);
      if (!node.textContent.trim() || style.visibility === "hidden" || el.closest("[hidden], .nt-widget-source, .pick-tip") || !el.getClientRects().length) continue;
      let hidden = false;
      // Words cut short by their own box (a name with an ellipsis) take only the room that box gives them.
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
  const layer = (el) => el.closest(".gl-float, .ev-pop, .nt-menu")?.className ?? (el.closest(".notes[data-drawer] .nt-side") ? "drawer" : "page");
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

/** The exact name, as a pattern. */
const only = (name) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

/** The world, and a window on it. `shots`: the start of its pictures' names (SHOTS=<folder> keeps them). */
export async function goalWorld(t, { locale, width, height = 820, colorScheme = "light", touch = false, phone = false, shots }) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, shots);
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }), links: (world) => listClips(world) });
  const w = WORDS[locale], asked = [];
  const { home, base, op } = await serve({ modules: [todoModule, links, notes, goals], engine: { submit: async (request) => { asked.push({ goal: request.goal, context: request.context, thread: request.thread }); return { reply: w.reply }; } } });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const goal = (await op("goal.create", { name: w.name, sentence: w.sentence })).id;
  const folder = `${w.root}/${w.name}`, inFolder = (title) => `${folder}/${title}`;
  // (A moment between them: the folder's other notes are listed by when they last changed.)
  for (const title of [w.derive, w.papers, w.symbols, w.week, w.loss]) { await op("note.create", { parent: folder, title, body: title === w.derive ? `[[${w.loss}]]\n\n${w.sentence}\n` : `${w.sentence}\n` }); await new Promise((done) => setTimeout(done, 20)); }
  await op("note.create", { parent: inFolder(w.derive), title: w.draft, body: `${w.sentence}\n` });
  await op("note.create", { parent: null, title: w.outside, body: `${w.sentence}\n` });
  for (const [n, url] of SITES.entries()) await op("link.save", { url, title: w.links[n] });
  const page = (title) => ({ kind: "page", page: title === w.outside ? title : inFolder(title) }), web = (n) => ({ kind: "web", url: SITES[n] });
  await op("goal.list_add", { id: goal, list: "kept", items: [page(w.outside), web(0), web(1)] });
  await op("goal.list_add", { id: goal, list: "hand", items: [page(w.derive), page(w.outside), web(0)] });
  const today = new Date(), on = (days) => { const at = new Date(today); at.setDate(at.getDate() + days); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`; };
  // (The first is long past its day, and says so no louder than the others.)
  for (const [n, title] of w.todos.entries()) { const { id } = await op("todo.add", { title, ...(n < 2 ? { due: on(n ? 1 : -3) } : {}) }); await op("goal.attach", { id: goal, part: `todo:${id}` }); }
  { const { id } = await op("todo.add", { title: w.waiting }); await op("todo.update", { id, patch: { waitingOn: w.waiting } }); await op("goal.attach", { id: goal, part: `todo:${id}` }); }
  await op("goal.bench_make", { id: goal, bench: "first", name: w.benches.first, items: [page(w.derive), page(w.outside)] });
  await op("goal.bench_make", { id: goal, bench: "second", name: w.benches.second, items: [page(w.loss), page(w.symbols)] });
  await op("goal.bench_make", { id: goal, bench: "third", name: w.benches.third, items: [page(w.week), page(w.papers)] });
  await op("goal.bench_change", { id: goal, bench: "third", archived: true });

  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme, hasTouch: touch || phone, isMobile: phone });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const tab = await context.newPage();
  tab.setDefaultTimeout(6000);
  const broke = [], opened = [];
  tab.on("pageerror", (error) => broke.push(error.message));
  // A link opens in the user's own browser: here, a tab of its own, which reaches nothing and is shut at once.
  context.on("page", (other) => { if (other !== tab) { opened.push(other); void other.close().catch(() => undefined); } });

  /** Waits until `is` answers `wanted`. */
  const becomes = async (is, wanted, message = "it becomes so") => {
    let now = await is();
    for (const end = Date.now() + 5000; JSON.stringify(now) !== JSON.stringify(wanted) && Date.now() < end; now = await is()) await tab.waitForTimeout(40);
    assert.deepEqual(now, wanted, message);
  };
  const marked = (one) => [one.querySelector(".nt-name").textContent, ...["current", "lit", "gone"].filter((mark) => one.hasAttribute(`data-${mark}`))].join(":");
  /** The rows of the side, or of one group of it: each name, with how it is marked. */
  const rows = (at) => tab.locator(`${at} .nt-node`).evaluateAll((all, read) => all.map(new Function(`return ${read}`)()), marked.toString());
  const group = (label) => rows(`.gl-group[aria-label="${label}"]`);
  const world = {
    page: tab, base, op, home, w, goal, folder, inFolder, asked, opened, broke, becomes, group, context,
    /** What the side says is out: the names lit, `:current` on the one in use. */
    lit: async () => (await rows(".gl-nav")).filter((one) => /:(current|lit)$/.test(one)),
    go: (item = goal) => tab.goto(`${base}/#p=goal.home&item=${encodeURIComponent(item)}`),
    item: () => tab.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item")),
    /** A page of the notes as its file says. */
    file: (id) => readFileSync(join(dataDir, "Notes", `${id}.md`), "utf8"),
    there: (id) => existsSync(join(dataDir, "Notes", `${id}.md`)),
    clips: () => listClips(home.world).map((clip) => clip.url),
    /** The overview's own page in the notes: its lists' rows, as they are written. */
    kept: () => world.file(inFolder(w.cover)).split("\n").filter((line) => line.startsWith("- ")).map((line) => line.slice(2)),
    /** A row of the side: a page in the tree, one from elsewhere, or a link. */
    row: (name) => tab.locator(".gl-nav .nt-node").filter({ has: tab.locator(".nt-name", { hasText: only(name) }) }),
    /** A row pressed. */
    press: (name) => world.row(name).locator(".nt-node-main").click(),
    /** A row's ···, or a picture's or a tile's: its menu open. */
    async menu(of) { await of.hover(); await of.locator(":scope > [aria-haspopup=menu]").click(); await tab.locator("[role=menuitem]").first().waitFor(); },
    /** The theme's two lists, and its workbenches, as the home node has them. */
    things: async () => (await (await fetch(`${base}/api/queries/goal.things`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: { id: goal } }) })).json()).result,
    benches: async () => (await (await fetch(`${base}/api/state`)).json()).modules.goal.goals.find((one) => one.id === goal).benches,
    /** 接着做: the names of the pictures, 上次 among them; and one of them. */
    pictures: () => tab.locator(".ov-card-main > b").allTextContents(),
    picture: (name) => tab.locator(".ov-card").filter({ has: tab.locator(".ov-card-main > b", { hasText: only(name) }) }),
    /** 接下来 and 手边, as they stand. */
    todos: () => tab.locator(".ov-todo-name").allTextContents(),
    todo: (name) => tab.locator(".ov-todo").filter({ has: tab.locator(".ov-todo-name", { hasText: only(name) }) }),
    hand: () => tab.locator(".ov-hand-main > span").allTextContents(),
    tile: (name) => tab.locator(".ov-hand").filter({ has: tab.locator(".ov-hand-main > span", { hasText: only(name) }) }),
    /** What the top bar says: the theme, and the workbench open in it. */
    top: () => tab.locator(".gl-top .topbar-title > span:last-child, .gl-top-bench > span:last-child").allTextContents(),
    /** What the middle shows, left then right, `:use` on the one in use: a page by its title, a web page and a
     * conversation by the name in their heads. */
    middle: () => tab.evaluate(() => [...document.querySelectorAll(".dk-sheet")].filter((sheet) => sheet.getClientRects().length)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .map((sheet) => `${sheet.querySelector(".nt-title")?.value ?? sheet.querySelector(".talk-head-title, .dk-web-name")?.textContent ?? ""}${sheet.hasAttribute("data-use") ? ":use" : ""}`)),
    shows: (wanted, message) => becomes(world.middle, wanted, message),
    sheet: (title) => tab.locator(".dk-sheet").filter({ has: tab.locator(".nt-title", { hasText: only(title) }) }),
    /** One of what an open menu offers, pressed. */
    async choose(name) { await tab.locator("[role=menuitem]", { hasText: only(name) }).first().click(); },
    /** The name asked where it will stand. */
    async named(name) { const field = tab.locator(".gl-naming"); await field.fill(name); await field.press("Enter"); await field.waitFor({ state: "detached" }); },
    /** The line at the foot that says so, and its button pressed. */
    async told(words, press = false) { const line = tab.locator(".tell", { hasText: words }); await line.waitFor(); if (press) await line.getByRole("button").first().click(); },
    /** Held from one place and let go at a part of another (0 to 1 across and down). `held`: looked at before it is let go. */
    async drag(from, to, [across, down] = [0.5, 0.5], held) {
      const start = await from.boundingBox();
      await tab.mouse.move(start.x + Math.min(40, start.width / 3), start.y + start.height / 2);
      await tab.mouse.down();
      await tab.mouse.move(start.x + Math.min(60, start.width / 2), start.y + start.height / 2 + 6, { steps: 3 });
      const end = await to.boundingBox(), x = end.x + end.width * across, y = end.y + end.height * down;
      await tab.mouse.move(x, y, { steps: 8 });
      // (The place it is over is known once the pointer moves over it.)
      await tab.mouse.move(x + 2, y, { steps: 2 });
      await held?.();
      await tab.mouse.up();
    },
    /** Something dragged in from elsewhere, an address or files, let go on a place; `steps`: only as far as that. */
    dropFrom: (selector, { url, files = [] }, steps = ["dragenter", "dragover", "drop"]) => tab.locator(selector).first().evaluate((place, { url, files, steps }) => {
      const data = new DataTransfer(), box = place.getBoundingClientRect(), at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, bubbles: true, cancelable: true, dataTransfer: data };
      if (url) { data.setData("text/uri-list", url); data.setData("text/plain", url); }
      for (const [name, type, text] of files) data.items.add(new File([text], name, { type }));
      for (const step of steps) place.dispatchEvent(new DragEvent(step, at));
    }, { url, files, steps }),
    /** The side, opened first where it is folded into a drawer. */
    async side() {
      if (!(await tab.locator(".dk-chip").count()) || (await tab.locator(".notes[data-drawer]").count())) return;
      await tab.locator(".dk-chip").first().click();
      await tab.waitForFunction(() => { const drawer = document.querySelector(".notes[data-drawer] .nt-side"); return !!drawer && drawer.getBoundingClientRect().left >= 0 && !drawer.getAnimations({ subtree: true }).some((one) => one.playState === "running"); });
    },
    /** The drawer, where the side was one, is out of sight: it slides shut over the page. */
    folded: () => tab.waitForFunction(() => [...document.querySelectorAll(".notes[data-part=side]:not([data-side]) > .nt-side")].every((side) => getComputedStyle(side).visibility === "hidden")),
    /** Nothing overlaps or leaves the window, once what moves has stopped. */
    async tidy(message) {
      await tab.waitForFunction(() => document.getAnimations().every((one) => one.playState !== "running" || one.effect?.getTiming().iterations === Infinity));
      assert.deepEqual(await untidy(tab), TIDY, message);
    },
    async question(count) {
      for (const end = Date.now() + 5000; asked.length < count && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(asked.length, count, "the question reached the engine");
      return asked[count - 1];
    },
    shot: async (name) => { if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `${shots}-${locale}-${width}${colorScheme === "dark" ? "-dark" : ""}-${name}.png`) }); },
  };
  return world;
}
