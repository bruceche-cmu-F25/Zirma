/** The place for long-term things is a folder for each (docs/design/workbench.md §3, §4.3, §7, §16.14; desk.md §17.1).
 * The goals page opens on the folders, its side beside them (workbench-side.e2e.mjs looks at that, at the groups, and at
 * putting one away): each drawn as a folder in its colour (a blank tab at the left end of its board; on its front its
 * name, and its icon once one is chosen; no paper showing; what it is for is said when the pointer rests on it), and
 * 「新的」 last, which asks a new folder's name. A folder is dragged among the others to where it should stand, and stands
 * there after the page is read again. A new one opens on its main thread, any other on its overview (docs/design/desk.md
 * §17.2, §17.3), in one movement that leaves nothing behind. Where there is a desk the side beside it holds the way back,
 * the overview and the main thread, the folder's pages and its links; a page pressed there opens in the notes' editor. On a
 * phone, which has no desk (workbench-phone.e2e.mjs), a page opens on the notes' own page. The notes list nothing of a
 * thing's folder, while ⌘K and a `[[link]]` still lead to its pages, in the thing's place, and a
 * page of the notes can be put into a thing. Nothing overlaps or leaves the page, in Chinese and English, wide and at
 * 320px. A real home node on a throwaway world; no model is asked.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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
    root: "目标", goal: "目标", bench: "工作台", deskRow: "桌上", picture: "世界观", plan: "计划", now: "近况", all: "全部主题", groups: ["笔记", "链接"], top: ["总览", "主线"], old: "架子",
    sentence: "三月前把 Hot 100 刷完，面试时中等题能手写出来", rest: "学日语", loose: "读书笔记", door: "题库", fresh: "新的事",
    table: "题目表",
    todos: ["刷 5 道滑动窗口", "复盘周赛第三题：为什么超时"], archive: "归档",
    into: "放进一件事…", inThing: "在「LeetCode」里", put: "放进了「LeetCode」",
  },
  en: {
    root: "Goals", goal: "Goal", bench: "Workbench", deskRow: "On the desk", picture: "Big picture", plan: "Plan", now: "Now", all: "All folders", groups: ["Notes", "Links"], top: ["Overview", "Main thread"], old: "Shelf",
    sentence: "Finish the Hot 100 by March and write a medium problem by hand in an interview", rest: "Japanese", loose: "Reading notes", door: "Problems site", fresh: "Something new",
    table: "Problems",
    todos: ["Five sliding-window problems", "Go over contest problem three: why it timed out"], archive: "Archive",
    into: "Put into a goal…", inThing: "In “LeetCode”", put: "Put into “LeetCode”",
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

/** A throwaway world with a thing to work on (a big picture, a plan and a table, two to-dos, a link, the note Zirma keeps), a
 * thing put away, and a page of the notes' own that links to a page of the first; and a page open on it. */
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

  const thing = (await op("goal.create", { name: "LeetCode", sentence: w.sentence })).id;
  const folder = `${w.root}/LeetCode`;
  for (const which of ["picture", "route"]) await op("goal.page", { id: thing, which });
  await op("note.create", { parent: folder, title: w.table });
  for (const title of w.todos) await op("goal.attach", { id: thing, part: `todo:${(await op("todo.add", { title })).id}` });
  await write(`${folder}/${w.bench}`, (text) => `${text}\n\`\`\`zirma\nwidget: links\n- ${w.door} | ${URL_OF_DOOR}\n\`\`\`\n`);
  // The note Zirma keeps, as a tidying leaves it: it names the page the user stopped in.
  await write((await op("note.create", { parent: folder, title: w.now })).id, () => `---\nzirma-tidied: 2026-12-09T08:00:00.000Z\nstopped: ${folder}/${w.table}\n---\n…\n`);
  const rest = (await op("goal.create", { name: w.rest })).id;
  await op("goal.archive", { id: rest });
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
    /** The folder's pages as its side has them (desk.md §17.3). */
    sidePages: async () => (await page.locator(".gl-tree .nt-node-main").allTextContents()).map((name) => name.trim()),
  };
}

for (const locale of ["zh", "en"]) {
  for (const width of [1440, 320]) {
    test(`The folders (${locale}, ${width}px): one for each thing, new ones, a folder open on its overview and pages`, async (t) => {
      const { page, base, w, broke, root, thing, folder, file, wide, names, address, sidePages } = await open(t, locale, width);
      await page.goto(`${base}/#p=goal.home`);
      const upper = ".gl-folders";
      await page.locator(`${upper} .gl-folder`).first().waitFor();

      // The thing worked on: a folder with its name under it, and no other word or mark;
      // its sentence is what it says when the pointer rests on it. The one put away is not here. The last place is
      // 「新的」.
      assert.deepEqual(await names(`${upper} .gl-folder`), ["LeetCode"], "its name is all a folder says");
      assert.equal(await page.locator(`${upper} .gl-f-face svg`).count(), 0);
      assert.equal(await page.locator(`${upper} .gl-f-open`).getAttribute("title"), `LeetCode\n${w.sentence}`);
      assert.equal(await page.locator(`${upper} > *`).last().evaluate((last) => last.classList.contains("gl-folder-new")), true);
      // Each is drawn as a small folder: a board, a sheet of paper with its top edge in sight, and a front as wide as the
      // board that covers the rest of both; the name is under it, not on it.
      // (Measured once the folders have shut: they stand open for a moment when the page first opens on them.)
      assert.ok(await page.evaluate(() => document.getAnimations().length) > 0, "the folders shut as the page opens");
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const shape = await page.locator(`${upper} .gl-folder`).first().evaluate((one) => {
        const box = (selector) => one.querySelector(selector).getBoundingClientRect(), near = (a, b) => Math.abs(a - b) <= 1;
        const art = box(".gl-f-art"), back = box(".gl-f-back"), sheet = box(".gl-f-sheet"), front = box(".gl-f-front"), name = box(".gl-folder-name");
        return {
          back: ["left", "right", "top", "bottom"].every((side) => near(back[side], art[side])),
          front: near(front.left, back.left) && near(front.right, back.right) && near(front.bottom, back.bottom) && front.top > back.top + back.height / 5,
          sheet: sheet.left > front.left && sheet.right < front.right && sheet.top > back.top + 8 && sheet.top < front.top - 3 && sheet.bottom < front.bottom,
          name: name.top > art.bottom && near((name.left + name.right) / 2, (art.left + art.right) / 2),
          small: art.width <= 121,
        };
      });
      assert.deepEqual(shape, { back: true, front: true, sheet: true, name: true, small: true });
      // The place for a new one is a folder's outline, as large as a folder, dashed.
      const sizes = await page.evaluate(() => [".gl-folder", ".gl-folder-new"].map((one) => { const art = document.querySelector(`${one} .gl-f-back`).getBoundingClientRect(); return [Math.round(art.width), Math.round(art.height)]; }));
      assert.deepEqual(sizes[1], sizes[0], "the place for a new one is a folder's size");
      assert.deepEqual(await page.locator(".gl-folder-new .gl-f-back path").evaluate((one) => [getComputedStyle(one).fill, getComputedStyle(one).strokeDasharray]), ["none", "4px, 4px"]);
      // The page has no name of its own for them: the old word is nowhere on it.
      assert.equal(await page.getByText(w.old, { exact: true }).count(), 0);
      // The sidebar is there, as on every page, and can be folded; the search is in it.
      const sidebar = () => page.locator(".sidebar[data-visible]").count();
      if (wide) {
        assert.equal(await sidebar(), 1);
        assert.equal(await page.locator(".gl-nav input").count(), 1);
        assert.equal(await page.locator(".topbar-lead > .icon-btn").count(), 1);
      }
      assert.deepEqual(await untidy(page), TIDY);

      // New folders: named in a card over the page, each opens on its main thread, which asks what it is for
      // (goal-start.e2e.mjs), or where there is no desk on its overview; with nothing in it but the goal's own page and
      // its cover, which no list shows.
      const fresh = (n) => `${w.fresh} ${n}`;
      for (const n of [1, 2, 3]) {
        await page.locator(".gl-folder-new").click();
        const card = page.locator(".gl-card");
        await card.locator("input").fill(fresh(n));
        if (n === 1) assert.deepEqual(await untidy(page), TIDY);
        await card.locator("button[type=submit]").click();
        await page.locator(wide ? ".gl-top h1" : ".dk-chip b", { hasText: fresh(n) }).waitFor();
        if (wide) {
          await page.locator(".dk-talk-blank").waitFor();
          await page.locator(".gl-nav button", { hasText: w.top[0] }).click();
        }
        await page.locator(".ov").waitFor();
        assert.deepEqual(readdirSync(join(root, `${w.root}/${fresh(n)}`)).sort(), [`${w.goal}.md`, `${w.bench}.md`].sort());
        assert.equal(await page.locator(".ov-card, .ov-hand, .ov-todo-name").count(), 0);
        if (wide) assert.deepEqual(await sidePages(), []);
        // Back to the folders: the way back in the side, or the address where there is no side.
        if (wide) await page.locator(".gl-back").click();
        else await page.goto(`${base}/#p=goal.home`);
        await page.locator(`${upper} .gl-folder-name`, { hasText: fresh(n) }).waitFor();
      }
      assert.equal(await page.locator(`${upper} .gl-folder-name`).count(), 4);
      // The papers settled in once, when the folders first came into view: not again each time they are come back to.
      assert.equal(await page.locator(".gl-folders[data-arriving]").count(), 0);
      assert.deepEqual(await untidy(page), TIDY);

      // A folder is dragged among the others: the last one to the first place. The others make room, it stands
      // there, nothing opens, and the order is the same after the page is read again.
      assert.deepEqual(await names(`${upper} .gl-folder-name`), ["LeetCode", fresh(1), fresh(2), fresh(3)]);
      const middle = async (name) => { const box = await page.locator(`${upper} .gl-folder`, { hasText: name }).boundingBox(); return [box.x + box.width / 2, box.y + box.height * 0.7]; };
      // (Once the way back out of the last folder has run its course: the page takes no press while it moves.)
      await page.waitForFunction(() => !document.documentElement.dataset.folder && document.getAnimations().length === 0);
      const [fromX, fromY] = await middle(fresh(3)), [toX, toY] = await middle("LeetCode");
      await page.mouse.move(fromX, fromY);
      await page.mouse.down();
      await page.mouse.move(fromX - 20, fromY - 4, { steps: 3 });
      assert.equal(await page.locator(".gl-held").count(), 1);
      await page.mouse.move(toX, toY, { steps: 8 });
      await page.mouse.up();
      const moved = [fresh(3), "LeetCode", fresh(1), fresh(2)];
      await page.waitForFunction((want) => [...document.querySelectorAll(".gl-shelf .gl-folder-name")].map((one) => one.textContent).join("|") === want && !document.querySelector(".gl-held, [data-sorting]"), moved.join("|"));
      assert.deepEqual(address(), ["goal.home", null], "letting go opens nothing");
      await page.reload();
      await page.locator(`${upper} .gl-folder`).first().waitFor();
      assert.deepEqual(await names(`${upper} .gl-folder-name`), moved);
      assert.deepEqual(await untidy(page), TIDY);

      // A folder open: its overview. Going in is one movement (a view transition from the sheet
      // in the folder to what it opens on), which leaves no mark behind it.
      await page.evaluate(() => { window.moved = []; const real = document.startViewTransition.bind(document); document.startViewTransition = (work) => { window.moved.push(document.documentElement.dataset.folder); return real(work); }; });
      await page.locator(`${upper} .gl-folder`, { hasText: "LeetCode" }).click();
      await page.locator(".ov-todo").first().waitFor();
      assert.deepEqual(address(), ["goal.home", thing]);
      await page.waitForFunction(() => !document.documentElement.dataset.folder);
      assert.deepEqual(await page.evaluate(() => window.moved), ["open"]);
      assert.deepEqual(await untidy(page), TIDY);
      // In the folder's colour: its own icon, on the overview and in the bar, and nothing else of the page.
      if (wide) assert.equal(await page.locator(".ov-face").getAttribute("data-k"), await page.locator(".gl-top .topbar-title .gl-mark").getAttribute("data-k"));
      if (wide) {
        // Open, the sidebar has gone into the folder, and no longer lists the things: the way back, the overview and the
        // main thread, its notes and its links (desk.md §17.3).
        assert.equal(await sidebar(), 1);
        assert.equal(await page.locator(".side-host input").count(), 0);
        assert.deepEqual([await page.locator(".gl-back").textContent(), await page.locator(".gl-group-name").allTextContents(), await page.locator(".gl-row .nt-name").allTextContents()], [w.all, w.groups, [...w.top, w.door]]);
        assert.deepEqual((await sidePages()).sort(), [w.picture, w.plan, w.table, w.now].sort(), "the folder's pages, the cover not among them");
        await page.locator(".gl-tree .nt-node-main", { hasText: w.plan }).click();
      } else await page.goto(`${base}/#p=goal.home&item=${thing}/p/${encodeURIComponent(w.plan)}`);
      // A page opens in the notes' editor, in the thing's place. With a desk it is a sheet in its middle; without one,
      // one step above it is the overview.
      await page.locator(".notes[data-scope] .nt-title").waitFor();
      assert.equal(await page.locator(".nt-title").inputValue(), w.plan);
      assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.plan}`]);
      assert.deepEqual(await untidy(page), TIDY);
      if (wide) {
        assert.deepEqual(await names(".gl-tree .nt-node[data-current] .nt-node-main"), [w.plan]);
        await page.locator(".gl-nav button", { hasText: w.top[0] }).click();
      } else await page.locator(".nt-crumb button").first().click();
      await page.locator(".ov-todo").first().waitFor();
      assert.deepEqual(address(), ["goal.home", thing]);
      if (wide) {
        // Left on the overview: what was out is there to go back to.
        await page.locator(".ov-card").first().click();
        await page.locator(".dk-sheet .nt-title").waitFor();
        assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.plan}`]);
      }

      // Out by the way back: the same movement back, into the folder it came out of.
      if (wide) {
        await page.locator(".gl-nav .gl-row button").first().click();
        await page.locator(".ov").waitFor();
        await page.locator(".gl-back").click();
        await page.locator(`${upper} .gl-folder-name`, { hasText: "LeetCode" }).waitFor();
        await page.waitForFunction(() => !document.documentElement.dataset.folder);
        assert.deepEqual(await page.evaluate(() => window.moved), ["open", "close"]);
        assert.equal(await page.locator(".gl-folder[data-moving]").count(), 0);
        assert.deepEqual(address(), ["goal.home", null]);
        assert.deepEqual([await sidebar(), await page.locator(".gl-nav input").count()], [1, 1], "the shelf's side again");
        await page.goto(`${base}/#p=goal.home&item=${thing}`);
      }
      // Put away, in the thing's card: it leaves the shelf, and its file says so.
      await page.locator(wide ? ".gl-settings" : ".dk-chip").click();
      await page.locator(".gl-card .gl-put", { hasText: w.archive }).waitFor();
      assert.deepEqual(await untidy(page), TIDY);
      await page.locator(".gl-card .gl-put").click();
      await page.waitForFunction((want) => [...document.querySelectorAll(".gl-shelf .gl-folder-name")].map((one) => one.textContent).join("|") === want, moved.filter((name) => name !== "LeetCode").join("|"));
      assert.match(file(`${folder}/${w.goal}`), /^state: archived$/m);
      assert.deepEqual(broke, []);
    });

    test(`A thing's pages and the notes (${locale}, ${width}px): not listed there; found by ⌘K and by a link, in the thing's place; a page put into a thing`, async (t) => {
      const { page, base, w, broke, root, thing, folder, wide, names, address } = await open(t, locale, width);
      /** The name of the page in use: on a desk another may be out beside it. */
      const title = page.locator(wide ? ".dk-sheet[data-use] .nt-title" : ".notes[data-scope] .nt-title");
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
      await title.waitFor();
      assert.equal(await title.inputValue(), w.table);
      assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.table}`]);
      await page.keyboard.press("ControlOrMeta+k");
      await page.locator(wide ? ".gl-finder input" : ".pal input").fill(w.bench);
      // (What the notes find comes a moment after the words: the thing's other pages would be there by then.)
      await page.waitForTimeout(400);
      // (A workbench with no name of its own is called that too, and is found as the workbench it is; and with nothing
      // found, a new theme can be made by that name.)
      assert.equal(await page.locator(wide ? '.gl-finder .gl-row:not(:has([data-icon="desk"], [data-icon="plus"]))' : ".pal [role=option][data-kind=note]", { hasText: w.bench }).count(), 0);
      await page.keyboard.press("Escape");

      // A link on a page of the notes to a thing's page still leads there.
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(w.loose)}`);
      const link = page.locator(".notes .nt-doc .nt-wiki", { hasText: w.table });
      await link.waitFor();
      assert.equal(await link.evaluate((one) => one.classList.contains("nt-missing")), false);
      await link.click();
      await title.waitFor();
      assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.table}`]);

      // A thing's page opened in the notes all the same, by its address: one line says where it is and leads there.
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(`${folder}/${w.plan}`)}`);
      await page.locator(".notes:not([data-scope]) .nt-desk-of").waitFor();
      assert.equal(await page.locator(".nt-desk-of span").textContent(), w.inThing);
      assert.deepEqual(await untidy(page), TIDY);
      await page.locator(".nt-desk-of button").click();
      await title.waitFor();
      assert.deepEqual(address(), ["goal.home", `${thing}/p/${w.plan}`]);

      // 「放进一件事」: a page of the notes moves into the thing's folder and is open there; the line at the foot puts
      // it back where it was.
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(w.loose)}`);
      await page.locator(".notes:not([data-scope]) .nt-title").waitFor();
      await page.locator(".nt-menu-wrap > .nt-ib").click();
      await page.locator(".nt-menu [role=menuitem]", { hasText: w.into }).click();
      assert.deepEqual(await names(".nt-move-list button"), ["LeetCode"]);
      await page.locator(".nt-move-list button", { hasText: "LeetCode" }).click();
      await title.waitFor();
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
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "folder-colours.png") });
  assert.equal(await choices.count(), 7);
  const choice = page.locator('.gl-hue[aria-pressed="false"]').first();
  const hue = await choice.getAttribute("data-k");
  const swatch = () => page.locator(`.gl-hue[data-k="${hue}"]`).evaluate(el =>
    ["::after", "::before"].map(part => getComputedStyle(el, part).backgroundColor));
  const light = await swatch();
  assert.notEqual(light[0], light[1]);
  await choice.click();
  await page.locator(".gl-card button[type=submit]").click();
  await page.locator(`.ov-face[data-k="${hue}"]`).waitFor();
  await page.locator(".gl-back").click();
  const folder = page.locator(`.gl-shelf .gl-folder[data-id="${thing}"][data-k="${hue}"]`);
  const surfaces = () => folder.evaluate(el =>
    [getComputedStyle(el.querySelector(".gl-f-front")).backgroundColor, getComputedStyle(el.querySelector(".gl-f-back path")).fill]);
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
