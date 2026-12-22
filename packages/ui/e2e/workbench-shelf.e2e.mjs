/** The place for long-term things is a folder for each (docs/design/workbench.md §3, §4.3, §7, §16.14; W2). The goals
 * page opens on the folders, under no name of its own, with no sidebar (workbench-side.e2e.mjs
 * looks at it): each drawn as a folder in its colour (a blank tab at the left end
 * of its board; on its front its name and how many pages it holds; no paper showing; what it is for is said when the
 * pointer rests on it), the ones put down on a lower row, faded, and 「新的」 last, which
 * starts a folder from a template. A folder is dragged among the others to where it should stand, and stands there
 * after the page is read again. Where there is a desk a folder opens on its Home (docs/design/desk.md v0.5 §3), in one
 * movement that leaves nothing behind: its pages are the Home's notes, newest first, and the side beside it holds only
 * where to go and the search (§3.6), no list of pages; a page pressed on the Home, or found with the side's search,
 * opens in the notes' editor, on the desk. On a phone, which has no desk, a folder opens on its cover by itself, and
 * there 「摆桌子」 rearranges the bench by hand (the order, which one is the main one, taken off and put back, added),
 * every change written to the cover page; a bench is kept as a template, and templates are deleted and brought back
 * (the cover's arranging is a phone's alone now, so that test runs on a phone only). The notes
 * list nothing of a thing's folder, while ⌘K and a `[[link]]` still lead to its pages, in the thing's place, and a
 * page of the notes can be put into a thing. Nothing overlaps or leaves the page, in Chinese and English, wide and at
 * 320px. A real home node on a throwaway world; no model is asked.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createLinksModule } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: {
    root: "目标", bench: "工作台", deskRow: "桌上", jots: "速记", picture: "世界观", plan: "计划", now: "近况", all: "全部", restingLabel: "停下的", old: "架子",
    sentence: "三月前把 Hot 100 刷完，面试时中等题能手写出来", rest: "学日语", loose: "读书笔记", door: "题库", door2: "力扣题库", fresh: "新的事",
    templates: ["刷题备考", "求职", "空白"], pagesOf: [["世界观", "计划", "题目表"], ["世界观", "计划", "投递表", "简历"], []], table: "题目表",
    todos: ["刷 5 道滑动窗口", "复盘周赛第三题：为什么超时"], lastToday: "今天做过", paused: "停下", isMain: "主件",
    saveAs: "存成模板", history: "历史", mine: "我的摆法", shape: "清单 · 链接 · 速记", into: "放进一件事…", inThing: "在「LeetCode」里", put: "放进了「LeetCode」",
  },
  en: {
    root: "Goals", bench: "Workbench", deskRow: "On the desk", jots: "Quick notes", picture: "Big picture", plan: "Plan", now: "Now", all: "All", restingLabel: "Put down", old: "Shelf",
    sentence: "Finish the Hot 100 by March and write a medium problem by hand in an interview", rest: "Japanese", loose: "Reading notes", door: "Problems site", door2: "The problem set", fresh: "Something new",
    templates: ["Exam prep", "Job search", "Blank"], pagesOf: [["Big picture", "Plan", "Problems"], ["Big picture", "Plan", "Applications", "Résumé"], []], table: "Problems",
    todos: ["Five sliding-window problems", "Go over contest problem three: why it timed out"], lastToday: "Worked on today", paused: "Put down", isMain: "Main",
    saveAs: "Save as template", history: "History", mine: "My layout", shape: "To-dos · Links · Quick note", into: "Put into a goal…", inThing: "In “LeetCode”", put: "Put into “LeetCode”",
  },
};
const URL_OF_DOOR = "https://leetcode.com/problemset";

/** Words that overlap other words, words outside the window, and a page that scrolls sideways; in the card over the
 * page when one is open. */
const untidy = (page) => page.evaluate(() => {
  const root = document.querySelector(".ev-pop") ?? document.querySelector(".goals, .notes");
  const seen = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement, style = getComputedStyle(el);
    if (!node.textContent.trim() || style.visibility === "hidden" || el.closest("[hidden], .nt-widget-source") || !el.getClientRects().length) continue;
    // Words cut short by their own box (a name with an ellipsis) take only the room that box gives them.
    let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    for (let up = el; up && up !== root; up = up.parentElement) {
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
  const scroll = document.querySelector(".gl-scroll, .nt-scroll");
  return { overlaps, outside, sideways: !!scroll && scroll.scrollWidth > scroll.clientWidth + 1 };
});
const TIDY = { overlaps: 0, outside: 0, sideways: false };

/** A throwaway world with a thing to work on (from the exam template: two to-dos, a link, the note Zirma keeps), a
 * thing put down, and a page of the notes' own that links to a page of the first; and a page open on it. */
async function open(t, locale, width) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "workbench-shelf");
  const root = join(dataDir, "Notes");
  const notes = createNotesModule({ defaultRoot: root });
  const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const { home, base, op } = await serve({ modules: [todoModule, links, notes, goals] });
  const w = WORDS[locale];
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const write = async (id, change) => {
    const detail = (await (await fetch(`${base}/api/queries/note.page`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: { id } }) })).json()).result;
    const saved = await fetch(`${base}/api/notes/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ library: detail.library, id, base: detail.fp, text: change(detail.text) }) });
    assert.equal(saved.status, 200);
  };

  const thing = (await op("goal.create", { name: "LeetCode", sentence: w.sentence, template: "exam" })).id;
  const folder = `${w.root}/LeetCode`;
  for (const title of w.todos) await op("goal.attach", { id: thing, part: `todo:${(await op("todo.add", { title })).id}` });
  await write(`${folder}/${w.bench}`, (text) => text.replace("widget: links\n", `widget: links\n- ${w.door} | ${URL_OF_DOOR}\n`));
  // The note Zirma keeps, as a tidying leaves it: it names the page the user stopped in.
  await write((await op("note.create", { parent: folder, title: w.now })).id, () => `---\nzirma-tidied: 2026-12-09T08:00:00.000Z\nstopped: ${folder}/${w.table}\n---\n…\n`);
  const rest = (await op("goal.create", { name: w.rest, template: "blank" })).id;
  await op("goal.update", { id: rest, state: "paused" });
  await write((await op("note.create", { parent: null, title: w.loose })).id, () => `[[${w.table}]]\n`);

  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: locale === "en" ? "en-US" : "zh-CN" });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  const file = (path) => readFileSync(join(root, `${path}.md`), "utf8");
  return {
    page, base, op, w, broke, root, thing, rest, folder, file,
    wide: width > 900,
    names: async (selector) => (await page.locator(selector).allTextContents()).map((name) => name.trim()),
    /** Where the page is: the workspace and what is open in it. */
    address: () => { const hash = new URLSearchParams(new URL(page.url()).hash.slice(1)); return [hash.get("p"), hash.get("item")]; },
    /** The cover's blocks as the file has them, once it says `wanted`. */
    async wrote(wanted, path = `${folder}/${w.bench}`) {
      const blocks = () => [...file(path).matchAll(/```zirma\n([\s\S]*?)\n```/g)].map((block) => block[1]);
      for (let tries = 0; JSON.stringify(blocks()) !== JSON.stringify(wanted); tries++) {
        if (tries > 60) assert.deepEqual(blocks(), wanted);
        await page.waitForTimeout(50);
      }
    },
    /** The names of the Home's notes, all of them (「全部 N」 opened where there are more than show). */
    async homeNotes() {
      const block = page.locator(".hm-block[data-block=notes]");
      await block.waitFor();
      if (await block.locator(".hm-all[aria-expanded=false]").count()) await block.locator(".hm-all").click();
      return (await block.locator(".hm-row .hm-name").allTextContents()).map((name) => name.trim());
    },
    /** A page's row in the Home's notes, by its title. */
    noteRow: (title) => page.locator(".hm-block[data-block=notes] .hm-row").filter({ has: page.locator(".hm-name", { hasText: new RegExp(`^${title}$`) }) }),
    /** The bench as it is drawn: each component's name and place, in the page's order. */
    placed: () => page.locator(".nt-doc[data-bench] > .nt-widget").evaluateAll((all) => all.filter((one) => one.dataset.place !== "off").map((one) => `${one.dataset.kind} ${one.dataset.place}`)),
  };
}

for (const locale of ["zh", "en"]) {
  for (const width of [1440, 320]) {
    test(`The folders (${locale}, ${width}px): one for each thing, a new one from each template, a folder open on its bench and pages`, async (t) => {
      const { page, base, w, broke, root, thing, folder, file, wide, names, address, placed, homeNotes, noteRow } = await open(t, locale, width);
      await page.goto(`${base}/#p=goal.home`);
      const upper = ".gl-folders:not([data-resting])";
      await page.locator(`${upper} .gl-folder`).first().waitFor();

      // The thing worked on: a folder with its name on its front and under it how many pages it holds, as many as its
      // Home lists (not the workbench, nor the goal's own file), and no other words on it; its sentence and one line
      // from the note Zirma keeps are what it says when the pointer rests on it. The one put down is on the lower
      // row. The last place of the upper row is 「新的」. Each has a colour of its own.
      assert.deepEqual(await names(`${upper} .gl-folder-name`), ["LeetCode"]);
      await page.locator(`${upper} .gl-folder-sub`).waitFor();
      const count = locale === "zh" ? "4 页" : "4 pages";
      assert.deepEqual(await names(`${upper} .gl-folder-sub`), [count]);
      assert.deepEqual(await names(`${upper} .gl-folder`), [`LeetCode${count}`], "its name and that line are all a folder says");
      await page.waitForFunction((said) => document.querySelector(".gl-folder")?.title.includes(said), w.lastToday);
      assert.ok((await page.locator(`${upper} .gl-folder`).getAttribute("title")).startsWith(`LeetCode\n${w.sentence}`));
      assert.deepEqual(await names("[data-resting] .gl-folder-name"), [w.rest]);
      assert.equal(await page.locator(`${upper} > *`).last().evaluate((last) => last.classList.contains("gl-folder-new")), true);
      const hues = await page.locator(".gl-folder[data-k]").evaluateAll((all) => all.map((one) => one.dataset.k));
      assert.equal(new Set(hues).size, 2, hues.join(", "));
      // Each is drawn as a folder and nothing more: a board with a blank tab at its left end, and a front that
      // leans toward the reader, so it is wider than the board, with the name on it. No paper shows: the sheet that
      // grows into the workbench lies behind the front. The one put down is the same size.
      // (Measured once the folders have shut: they stand open for a moment when the page first opens on them.)
      assert.ok(await page.evaluate(() => document.getAnimations().length) > 0, "the folders shut as the page opens");
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const shape = await page.locator(`${upper} .gl-folder`).first().evaluate((one) => {
        const box = (selector) => one.querySelector(selector).getBoundingClientRect();
        const back = box(".gl-f-back"), sheet = box(".gl-f-sheet"), front = box(".gl-f-front"), tab = box(".gl-f-tab"), name = box(".gl-folder-name");
        return {
          tab: tab.bottom >= back.top && tab.top < back.top - 12 && Math.abs(tab.left - back.left) <= 1 && tab.right < back.left + back.width * 0.6 && one.querySelector(".gl-f-tab").textContent === "",
          front: front.left < back.left - 2 && front.right > back.right + 2 && front.top > back.top + 8,
          name: name.left >= front.left && name.right <= front.right && name.top > front.top && name.bottom < front.bottom,
          hidden: sheet.top >= front.top && sheet.bottom <= front.bottom && sheet.left > front.left && sheet.right < front.right,
        };
      });
      assert.deepEqual(shape, { tab: true, front: true, name: true, hidden: true });
      const tall = (selector) => page.locator(selector).first().evaluate((one) => one.getBoundingClientRect().height);
      assert.ok(Math.abs(await tall("[data-resting] .gl-folder") - await tall(`${upper} .gl-folder`)) <= 1, "one put down is the same folder, only faded");
      // The place for a new one is a folder's outline: as tall as a folder, a tab at the left of its board, dashed.
      assert.ok(Math.abs(await tall(".gl-folder-new") - await tall(`${upper} .gl-folder`)) <= 1, "the place for a new one is a folder's size");
      const outline = await page.locator(".gl-folder-new").evaluate((one) => {
        const tab = one.querySelector(".gl-fn-tab").getBoundingClientRect(), body = one.querySelector(".gl-fn-body").getBoundingClientRect();
        return { tab: tab.bottom >= body.top && tab.top < body.top - 12 && Math.abs(tab.left - body.left) <= 1 && tab.right < body.left + body.width * 0.6,
          dashed: getComputedStyle(one.querySelector(".gl-fn-body")).borderTopStyle === "dashed" && getComputedStyle(one.querySelector(".gl-fn-tab")).borderTopStyle === "dashed" };
      });
      assert.deepEqual(outline, { tab: true, dashed: true });
      // The page has no name of its own for them: the old word is nowhere on it.
      assert.equal(await page.getByText(w.old, { exact: true }).count(), 0);
      // Only the open folder has a sidebar. The workspace switch remains available on the shelf.
      const sidebar = () => page.locator(".sidebar[data-visible]").count();
      if (wide) {
        assert.equal(await sidebar(), 0);
        assert.equal(await page.locator(".gl-search").count(), 1);
        assert.equal(await page.locator(".topbar-lead > .icon-btn").count(), 0);
      }
      assert.deepEqual(await untidy(page), TIDY);

      // A new folder from each template: named in a card over the page, it opens with the template's pages in its
      // folder: on its Home, which lists them among its notes, where there is a desk; on a phone, on the bench the
      // template lays out.
      for (const [index, template] of w.templates.entries()) {
        await page.locator(".gl-folder-new").click();
        const card = page.locator(".gl-card");
        await card.locator("input").first().fill(`${w.fresh} ${index + 1}`);
        assert.deepEqual(await card.locator(".gl-tpl-pick b").allTextContents(), w.templates);
        // Nothing laid out unasked (desk.md v0.7 §3.3): the template that starts with no pages is the one picked.
        assert.deepEqual(await card.locator(".gl-tpl-pick[aria-checked=true] b").allTextContents(), [w.templates.at(-1)]);
        await card.locator(".gl-tpl-pick", { hasText: template }).click();
        assert.equal(await card.locator(".gl-tpl-pick", { hasText: template }).getAttribute("aria-checked"), "true");
        if (index === 0) assert.deepEqual(await untidy(page), TIDY);
        await card.locator("button[type=submit]").click();
        if (wide) {
          // The Home: the template's pages among its notes, the cover not; no component of the cover is drawn.
          await page.locator(".hm-head h1", { hasText: `${w.fresh} ${index + 1}` }).waitFor();
          // (The pages are listed once the notes have been read again with the new folder in them.)
          let listed = await homeNotes();
          for (let tries = 0; tries < 60 && !w.pagesOf[index].every((title) => listed.includes(title)); tries++) { await page.waitForTimeout(50); listed = await homeNotes(); }
          for (const title of w.pagesOf[index]) assert.ok(listed.includes(title), `${title} in ${listed.join(", ")}`);
          assert.ok(!listed.includes(w.bench), listed.join(", "));
          assert.equal(await page.locator(".nt-doc[data-bench], .bw").count(), 0);
        } else {
          // By itself (a phone) a cover has its main component.
          await page.locator(".nt-doc[data-bench] .bw").first().waitFor();
          assert.deepEqual(await placed(), index === 2 ? ["note main"] : ["todos main", "links small", "note small"]);
        }
        for (const title of [w.bench, ...w.pagesOf[index]]) assert.ok(existsSync(join(root, `${w.root}/${w.fresh} ${index + 1}/${title}.md`)), title);
        // Back to the folders: the row over the folder's pages, or the address where there is no side.
        if (wide) await page.locator(".gl-fback").click();
        else await page.goto(`${base}/#p=goal.home`);
        await page.locator(`${upper} .gl-folder-name`, { hasText: `${w.fresh} ${index + 1}` }).waitFor();
      }
      assert.equal(await page.locator(`${upper} .gl-folder-name`).count(), 4);
      // The papers settled in once, when the folders first came into view: not again each time they are come back to.
      assert.equal(await page.locator(".gl-folders[data-arriving]").count(), 0);
      assert.deepEqual(await untidy(page), TIDY);

      // A folder is dragged among the others: the last one to the first place. The others make room, it stands
      // there, nothing opens, and the order is the same after the page is read again.
      const fresh = (n) => `${w.fresh} ${n}`;
      assert.deepEqual(await names(`${upper} .gl-folder-name`), ["LeetCode", fresh(1), fresh(2), fresh(3)]);
      const middle = async (name) => { const box = await page.locator(`${upper} .gl-folder`, { hasText: name }).boundingBox(); return [box.x + box.width / 2, box.y + box.height * 0.7]; };
      // (Once the way back out of the last folder has run its course: the page takes no press while it moves.)
      await page.waitForFunction(() => !document.documentElement.dataset.folder && document.getAnimations().length === 0);
      const [fromX, fromY] = await middle(fresh(3)), [toX, toY] = await middle("LeetCode");
      await page.mouse.move(fromX, fromY);
      await page.mouse.down();
      await page.mouse.move(fromX - 20, fromY - 4, { steps: 3 });
      assert.equal(await page.locator(".gl-folder[data-dragging]").count(), 1);
      await page.mouse.move(toX, toY, { steps: 8 });
      await page.mouse.up();
      const moved = [fresh(3), "LeetCode", fresh(1), fresh(2)];
      await page.waitForFunction((want) => [...document.querySelectorAll(".gl-folders:not([data-resting]) .gl-folder-name")].map((one) => one.textContent).join("|") === want && !document.querySelector("[data-dragging], [data-sorting]"), moved.join("|"));
      assert.deepEqual(address(), ["goal.home", null], "letting go opens nothing");
      assert.equal(await page.locator(".gl-folder").evaluateAll((all) => all.filter((one) => one.style.translate).length), 0);
      await page.reload();
      await page.locator(`${upper} .gl-folder`).first().waitFor();
      assert.deepEqual(await names(`${upper} .gl-folder-name`), moved);
      assert.deepEqual(await untidy(page), TIDY);

      // A folder open: its Home (its workbench on a phone). Going in is one movement (a view transition from the sheet
      // in the folder to what it opens on), which leaves no mark behind it.
      await page.evaluate(() => { window.moved = []; const real = document.startViewTransition.bind(document); document.startViewTransition = (work) => { window.moved.push(document.documentElement.dataset.folder); return real(work); }; });
      await page.locator(`${upper} .gl-folder`, { hasText: "LeetCode" }).click();
      await page.locator(wide ? ".hm-block[data-block=notes] .hm-row" : ".nt-doc[data-bench] .bw-todo").first().waitFor();
      assert.deepEqual(address(), ["goal.home", thing]);
      await page.waitForFunction(() => !document.documentElement.dataset.folder);
      assert.deepEqual(await page.evaluate(() => window.moved), ["open"]);
      assert.deepEqual(await untidy(page), TIDY);
      // In the folder's colour: its head at the left of its pages and its Home; over the bench, on a tab, where there is
      // no side.
      assert.equal(await page.locator(wide ? ".hm" : ".gl-objb").getAttribute("data-k"), await page.locator(".gl-fhead").getAttribute("data-k"));
      assert.equal(await page.locator(".gl-objb").count(), wide ? 0 : 1);
      if (wide) {
        // Open, the sidebar has gone into the folder, and no longer lists the things: the way back, whose folder it
        // is, the search and the rows to the Home and the Desk, then the folder's pages as a tree (desk.md v0.6 §3.6).
        assert.equal(await sidebar(), 1);
        assert.equal(await page.locator(".side-host > .gl-side").count(), 0);
        assert.deepEqual([await page.locator(".gl-fback").textContent(), await page.locator(".gl-fname b").textContent()], [w.all, "LeetCode"]);
        assert.equal(await page.locator(".nt-side .nt-find input").count(), 1);
        assert.deepEqual(await page.locator(".nt-side .gl-place[data-place]").evaluateAll((all) => all.map((one) => one.dataset.place)), ["home", "desk"]);
        assert.equal(await page.locator(".nt-side .dk-side-row").count(), 0);
        // The folder's pages are the Home's notes, the cover not among them; the side lists the same pages.
        assert.deepEqual((await homeNotes()).sort(), [w.picture, w.plan, w.table, w.now].sort());
        assert.deepEqual((await page.locator(".nt-side [role=treeitem] .nt-name").allTextContents()).sort(), [w.picture, w.plan, w.table, w.now].sort(), "the folder's pages in the side");
        await noteRow(w.plan).click();
      } else await page.goto(`${base}/#p=goal.home&item=${thing}/p/${encodeURIComponent(w.plan)}`);
      // A page opens in the notes' editor, in the thing's place. With a desk it is a sheet in the middle and the bench
      // is its row in the side (workbench.md §16.5); without one, one step above it is the bench.
      await page.locator(".notes[data-scope] .nt-title").waitFor();
      assert.equal(await page.locator(".nt-title").inputValue(), w.plan);
      assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.plan}`]);
      assert.deepEqual(await untidy(page), TIDY);
      if (wide) {
        // The side's row to the Home leads back to the thing's own.
        await page.locator(".gl-place").first().click();
      } else await page.locator(".nt-crumb button").first().click();
      await page.locator(wide ? ".hm-block[data-block=notes] .hm-row" : ".nt-doc[data-bench] .bw-todo").first().waitFor();
      assert.deepEqual(address(), ["goal.home", thing]);
      if (wide) {
        // A page found with the side's search: Enter opens the first page whose name has the words, on the desk.
        await page.locator(".nt-side .nt-find input").fill(w.table);
        await page.locator(".nt-side .nt-find input").press("Enter");
        await page.locator(".gl-preview [data-half=main]", { hasText: w.plan }).click();
        await page.waitForFunction((want) => document.querySelector(".notes[data-scope] .nt-title")?.value === want, w.table);
        assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.table}`]);
        await page.locator(".gl-place").first().click();
        await page.locator(".hm-block[data-block=notes] .hm-row").first().waitFor();
      }

      // Put down, in the thing's card: it is on the lower row, and its file says so. Leaving the folder by the row
      // over its pages is the same movement back, into the folder it came out of.
      await page.locator(wide ? ".gl-settings" : ".gl-objb").click();
      await page.locator(".gl-card .chip", { hasText: w.paused }).click();
      assert.deepEqual(await untidy(page), TIDY);
      await page.locator(".gl-card button[type=submit]").click();
      await page.locator(".gl-card").waitFor({ state: "detached" });
      if (wide) {
        await page.locator(".gl-fback").click();
        await page.locator("[data-resting] .gl-folder-name", { hasText: "LeetCode" }).waitFor();
        await page.waitForFunction(() => !document.documentElement.dataset.folder);
        assert.deepEqual(await page.evaluate(() => window.moved), ["open", "close"]);
        assert.equal(await page.locator(".gl-folder[data-moving]").count(), 0);
        assert.deepEqual(address(), ["goal.home", null]);
        assert.equal(await sidebar(), 0, "back out to the full shelf");
      } else await page.goto(`${base}/#p=goal.home`);
      await page.locator("[data-resting] .gl-folder-name", { hasText: "LeetCode" }).waitFor();
      assert.match(file(`${folder}/${locale === "zh" ? "目标" : "Goal"}`), /^state: paused$/m);
      assert.deepEqual(broke, []);
    });

    // The cover's arranging is a phone's alone: where there is a desk the folder opens on its Home, which arranges
    // nothing (desk.md v0.5 §3.1).
    if (width < 700) test(`Arranging a bench (${locale}, ${width}px): the order, which one is the main one, taken off and put back, added; kept as a template`, async (t) => {
      const { page, base, w, broke, thing, names, wrote, placed } = await open(t, locale, width);
      const todos = "widget: todos", links = `widget: links\n- ${w.door} | ${URL_OF_DOOR}`, note = `widget: note\npage: ${w.jots}`;
      await page.goto(`${base}/#p=goal.home&item=${thing}`);
      const desk = page.locator(".nt-doc[data-bench]");
      await desk.locator(".bw-todo").first().waitFor();
      await wrote([`${todos}\nsize: main`, links, note]);
      /** What is done to the cover less often: behind the ··· over the cover. */
      const tools = ".gl-bench-tools";

      // 「摆桌子」: each component shows what can be done to it, and under the bench is what can be put on.
      await page.locator(".bench-arrange").click();
      await page.locator(".bench-tray").waitFor();
      assert.equal(await page.locator(".bench-tray .chip").count(), 3);
      assert.deepEqual(await untidy(page), TIDY);
      const main = todos, last = `${note}\nsize: main`;
      assert.equal(await desk.locator(".bw[data-kind=todos] .bw-tag").textContent(), w.isMain);
      // Another made the main one: it says so in the page, and the one that was no longer does.
      await desk.locator(".bw[data-kind=note] .bw-lite").click();
      await wrote([todos, links, `${note}\nsize: main`]);
      assert.deepEqual(await placed(), ["todos small", "links small", "note main"]);
      // The order among the small ones: one place up.
      await desk.locator(".bw[data-kind=links] .bw-tool").nth(0).click();
      await wrote([links, main, last]);
      assert.deepEqual(await placed(), ["links small", "todos small", "note main"]);
      assert.deepEqual(await untidy(page), TIDY);
      const lastPlace = "note main";

      // Taken off: its rows stay in the page, and it waits under the bench to be put back as it was.
      await desk.locator(".bw[data-kind=links] .bw-tools .bw-tool").last().click();
      await wrote([`widget: links\nhidden: yes\n- ${w.door} | ${URL_OF_DOOR}`, main, last]);
      assert.deepEqual(await placed(), ["todos small", lastPlace]);
      assert.equal(await page.locator(".bench-tray .chip").count(), 4);
      await page.locator(".bench-tray .chip").first().click();
      await wrote([links, main, last]);
      assert.deepEqual(await placed(), ["links small", "todos small", lastPlace]);
      // One added from the row under the bench is a new block of the page; taken off with nothing of its own, it is
      // gone from the page, and the line at the foot brings it back. What is put on are the kinds drawn now: no doors.
      assert.deepEqual(await names(".bench-tray .chip"), [w.shape.split(" · ")[0], w.shape.split(" · ")[1], w.shape.split(" · ")[2]]);
      await page.locator(".bench-tray .chip").nth(1).click();
      await wrote([links, main, last, "widget: links"]);
      await desk.locator(".bw[data-kind=links]").last().locator(".bw-tools .bw-tool").last().click();
      await wrote([links, main, last]);
      await page.locator(".tell button").first().click();
      await wrote([links, main, last, "widget: links"]);
      await desk.locator(".bw[data-kind=links]").last().locator(".bw-tools .bw-tool").last().click();
      await wrote([links, main, last]);

      // Held by its handle and dropped on the lower half of another small one, it goes after it.
      const under = await desk.locator(".bw[data-kind=todos]").boundingBox();
      // (Let go near its left edge: the line at the foot, which still says what was just taken off, lies over its middle.)
      await desk.locator(".bw[data-kind=links] .bw-grip").dragTo(desk.locator(".bw[data-kind=todos]"), { targetPosition: { x: 24, y: under.height - 8 } });
      await wrote([main, links, last]);
      assert.deepEqual(await placed(), ["todos small", "links small", lastPlace]);

      // 「摆好了」: the bench is used again; a link leads out.
      await page.locator(".gl-bench-tools .nt-pri").click();
      await page.locator(".bench-tray").waitFor({ state: "detached" });
      assert.equal(await desk.locator("a.bw-link-go").getAttribute("href"), URL_OF_DOOR);
      assert.equal(await desk.locator(".bw-tools, .bw-grip, .bw-tag").count(), 0);
      assert.deepEqual(await untidy(page), TIDY);

      // The cover has a history, behind ···: what was done to the bench is there to take back.
      await page.locator(`${tools} .nt-ib`).click();
      await page.locator(".nt-menu button", { hasText: w.history }).click();
      await page.locator(".nt-history .nt-entry").first().waitFor();
      assert.ok(await page.locator(".nt-history .nt-entry").count() >= 2);
      await page.locator(".nt-history-head .nt-ib").click();
      await page.locator(".nt-history").waitFor({ state: "detached" });

      // 「存成模板」: how the bench is laid out, under a name, without what is on it.
      await page.locator(`${tools} .nt-ib`).click();
      await page.locator(".nt-menu button", { hasText: w.saveAs }).click();
      await page.locator(".gl-card input").fill(w.mine);
      assert.deepEqual(await untidy(page), TIDY);
      await page.locator(".gl-card button[type=submit]").click();
      await page.locator(".gl-card").waitFor({ state: "detached" });
      await page.goto(`${base}/#p=goal.home&item=new`);
      const fresh = page.locator(".gl-card");
      await fresh.locator(".gl-tpl-pick", { hasText: w.mine }).waitFor();
      assert.deepEqual(await fresh.locator(".gl-tpl-pick b").allTextContents(), [...w.templates, w.mine]);
      assert.match(await fresh.locator(".gl-tpl-pick", { hasText: w.mine }).locator("small").textContent(), new RegExp(`^${w.shape}`));
      assert.deepEqual(await untidy(page), TIDY);
      // A folder from it: laid out the same way, with no link of the other's.
      await fresh.locator("input").first().fill(w.fresh);
      await fresh.locator(".gl-tpl-pick", { hasText: w.mine }).click();
      await fresh.locator("button[type=submit]").click();
      await page.locator(".nt-doc[data-bench] .bw[data-kind=note]").waitFor();
      assert.deepEqual(await placed(), ["todos small", "links small", lastPlace]);
      assert.equal(await page.locator(".bw-link").count(), 0);

      // Templates are the user's: one deleted (the line at the foot brings it back), and the first ones restored.
      await page.goto(`${base}/#p=goal.home&item=new`);
      await fresh.locator(".gl-tpl-pick", { hasText: w.mine }).waitFor();
      await fresh.locator(".gl-tpl", { hasText: w.templates[0] }).locator(".nt-ib").click();
      await page.waitForFunction(() => document.querySelectorAll(".gl-tpl").length === 3);
      assert.deepEqual(await names(".gl-card .gl-tpl-pick b"), [w.templates[1], w.templates[2], w.mine]);
      await page.locator(".tell button").first().click();
      await page.waitForFunction(() => document.querySelectorAll(".gl-tpl").length === 4);
      await fresh.locator(".gl-tpl", { hasText: w.mine }).locator(".nt-ib").click();
      await page.waitForFunction(() => document.querySelectorAll(".gl-tpl").length === 3);
      await fresh.locator(".gl-tpl", { hasText: w.templates[2] }).locator(".nt-ib").click();
      await page.waitForFunction(() => document.querySelectorAll(".gl-tpl").length === 2);
      await fresh.locator(".gl-remove").click();
      await page.waitForFunction(() => document.querySelectorAll(".gl-tpl").length === 3);
      assert.deepEqual(await names(".gl-card .gl-tpl-pick b"), w.templates);
      assert.equal(await fresh.locator(".gl-remove").count(), 0);
      assert.deepEqual(broke, []);
    });

    test(`A thing's pages and the notes (${locale}, ${width}px): not listed there; found by ⌘K and by a link, in the thing's place; a page put into a thing`, async (t) => {
      const { page, base, w, broke, root, thing, folder, wide, names, address } = await open(t, locale, width);
      // The notes list their own page and nothing of the things: not in Recent, not in the tree.
      await page.goto(`${base}/#p=note.list`);
      await page.locator(".nt-recent .nt-row-name", { hasText: w.loose }).waitFor();
      const recent = await names(".nt-recent .nt-row-name");
      assert.ok(!recent.some((name) => [w.table, w.plan, w.picture, w.bench, w.now].some((own) => name.endsWith(own))), recent.join(", "));
      if (wide) {
        const tree = await names(".nt-side .nt-node-main");
        assert.ok(tree.includes(w.loose) && ![w.root, "LeetCode", w.rest, w.table, w.plan].some((own) => tree.includes(own)), tree.join(", "));
      }
      assert.deepEqual(await untidy(page), TIDY);

      // ⌘K still finds a thing's page by its words, and opens it in the thing's place; the cover is not offered.
      await page.keyboard.press("ControlOrMeta+k");
      await page.locator(".pal input").fill(w.table);
      await page.locator(".pal [role=option][data-kind=note]", { hasText: w.table }).first().click();
      await page.locator(".notes[data-scope] .nt-title").waitFor();
      assert.equal(await page.locator(".nt-title").inputValue(), w.table);
      assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.table}`]);
      await page.keyboard.press("ControlOrMeta+k");
      await page.locator(wide ? ".gl-finder input" : ".pal input").fill(w.bench);
      // (What the notes find comes a moment after the words: the thing's other pages would be there by then.)
      await page.waitForTimeout(400);
      assert.equal(await page.locator(wide ? ".gl-finder .gl-side-row" : ".pal [role=option][data-kind=note]", { hasText: w.bench }).count(), 0);
      await page.keyboard.press("Escape");

      // A link on a page of the notes to a thing's page still leads there.
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(w.loose)}`);
      const link = page.locator(".notes .nt-doc .nt-wiki", { hasText: w.table });
      await link.waitFor();
      assert.equal(await link.evaluate((one) => one.classList.contains("nt-missing")), false);
      await link.click();
      await page.locator(".notes[data-scope] .nt-title").waitFor();
      assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.table}`]);

      // A thing's page opened in the notes all the same, by its address: one line says where it is and leads there.
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(`${folder}/${w.plan}`)}`);
      await page.locator(".notes:not([data-scope]) .nt-desk-of").waitFor();
      assert.equal(await page.locator(".nt-desk-of span").textContent(), w.inThing);
      assert.deepEqual(await untidy(page), TIDY);
      await page.locator(".nt-desk-of button").click();
      await page.locator(".notes[data-scope] .nt-title").waitFor();
      assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.plan}`]);

      // 「放进一件事」: a page of the notes moves into the thing's folder and is open there; the line at the foot puts
      // it back where it was.
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(w.loose)}`);
      await page.locator(".notes:not([data-scope]) .nt-title").waitFor();
      await page.locator(".nt-menu-wrap > .nt-ib").click();
      await page.locator(".nt-menu [role=menuitem]", { hasText: w.into }).click();
      assert.deepEqual(await names(".nt-move-list button"), ["LeetCode"]);
      await page.locator(".nt-move-list button", { hasText: "LeetCode" }).click();
      await page.locator(".notes[data-scope] .nt-title").waitFor();
      assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.loose}`]);
      assert.ok(existsSync(join(root, `${folder}/${w.loose}.md`)) && !existsSync(join(root, `${w.loose}.md`)));
      assert.ok((await page.locator(".tell").textContent()).includes(w.put));
      await page.locator(".tell button").first().click();
      await page.locator(".notes:not([data-scope]) .nt-title").waitFor();
      assert.deepEqual(address(), ["note.list", w.loose]);
      assert.ok(existsSync(join(root, `${w.loose}.md`)) && !existsSync(join(root, `${folder}/${w.loose}.md`)));
      assert.equal(readFileSync(join(root, `${w.loose}.md`), "utf8").includes(`[[${w.table}]]`), true);
      assert.deepEqual(broke, []);
    });
  }
}

test("The seven theme swatches preview both folder surfaces and the chosen colour survives a scheme change", async t => {
  const { page, base, thing, broke } = await open(t, "zh", 1180);
  await page.goto(`${base}/#p=goal.home&item=${thing}`);
  await page.locator(".gl-settings").click();
  const choices = page.locator(".gl-hue");
  await choices.first().waitFor();
  assert.equal(await choices.count(), 7);
  const choice = page.locator('.gl-hue[aria-pressed="false"]').first();
  const hue = await choice.getAttribute("data-k");
  const swatch = () => page.locator(`.gl-hue[data-k="${hue}"]`).evaluate(el =>
    ["::after", "::before"].map(part => getComputedStyle(el, part).backgroundColor));
  const light = await swatch();
  assert.notEqual(light[0], light[1]);
  await choice.click();
  await page.locator(".gl-card button[type=submit]").click();
  await page.locator(`.gl-fhead[data-k="${hue}"]`).waitFor();
  await page.locator(".gl-fback").click();
  const folder = page.locator(`.gl-folder[data-id="${thing}"][data-k="${hue}"]`);
  const surfaces = () => folder.evaluate(el =>
    [".gl-f-front", ".gl-f-back"].map(part => getComputedStyle(el.querySelector(part)).backgroundColor));
  await folder.waitFor();
  await page.waitForFunction(() => !document.documentElement.dataset.folder);
  assert.deepEqual(await surfaces(), light);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator('[data-scheme="dark"] .gl-folder').first().waitFor();
  const dark = await surfaces();
  assert.notDeepEqual(dark, light);
  await folder.click();
  await page.locator(".gl-settings").click();
  await page.locator(`.gl-hue[data-k="${hue}"][aria-pressed="true"]`).waitFor();
  assert.deepEqual(await swatch(), dark);
  assert.deepEqual(broke, []);
});
