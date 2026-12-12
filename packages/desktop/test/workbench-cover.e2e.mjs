/** A goal's desk is its folder's cover (docs/design/workbench.md §4, §5; W1): the page 工作台 of the notes, whose
 * `zirma` blocks the notes' editor draws as components, laid out in three places (a main component and a column of
 * small ones; one column when narrow). The first three: the goal's to-dos (ticked off, added, said to wait on
 * someone), its doors (a web address, a page of the folder), and a quick note kept on a page of the folder. What is
 * done on the desk is written to the page as plain Markdown, and 「原文」 shows the page as the blocks it is. A door
 * to a page of the folder opens it in the folder, whose pages are listed at the left with the workbench first; the
 * notes list nothing of the folder (W2: the tree, Recent). The cover opened in the notes all the same, by its
 * address, is that page and nothing more, with a line that says whose workbench it is and leads there: components
 * are drawn on a goal's desk only. Nothing overlaps or leaves the page, in Chinese and English, wide and at 320px.
 * A real home node on a throwaway world; no model is asked.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createNotesModule } from "@zirma/module-notes";
import { listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: {
    sentence: "三月前拿到一个后端的 offer，能接着做自己想做的方向", name: "求职", folder: "目标/求职", bench: "工作台", jots: "速记", picture: "世界观",
    todos: ["改简历：把推荐系统那个项目写清楚，量化结果放在第一行", "刷 5 道滑动窗口", "约 B 公司的内推"], waits: "等 D 公司回信", who: "D 公司的招聘", senior: "学长",
    added: "整理面经：一致性哈希", jot: "二面问了一致性哈希，把虚拟节点那段补上。", door: "题库", noDoors: "还没有门", nowhere: "不是网址，也没有这一页", page: "页", none: "这件事还没有工作台",
    deskOf: "「求职」的工作台", toDesk: "去工作台", all: "全部", root: "目标", loose: "读书笔记",
  },
  en: {
    sentence: "Land a backend offer by March, in a direction I want to keep working in", name: "Job search", folder: "Goals/Job search", bench: "Workbench", jots: "Quick notes", picture: "Big picture",
    todos: ["Rework the résumé: put the recommender project first, with its measured results in the opening line", "Five sliding-window problems", "Ask for a referral at Company B"], waits: "Hear back from Company D", who: "Company D's recruiter", senior: "A senior",
    added: "Write up the interview: consistent hashing", jot: "The second round asked about consistent hashing. Fill in the part on virtual nodes.", door: "Problems", noDoors: "No doors yet", nowhere: "Not a web address, and no page by that name", page: "Page", none: "No workbench here yet",
    deskOf: "The workbench of “Job search”", toDesk: "Open the workbench", all: "All", root: "Goals", loose: "Reading notes",
  },
};

/** Words that overlap other words, words outside the window, and a page that scrolls sideways. */
const untidy = (page) => page.evaluate(() => {
  const root = document.querySelector(".goals, .notes");
  const seen = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement, style = getComputedStyle(el);
    if (!node.textContent.trim() || style.visibility === "hidden" || el.closest("[hidden], .nt-widget-source") || !el.getClientRects().length) continue;
    // Words cut short by their own box (a path's name with an ellipsis) take only the room that box gives them.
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
  return { overlaps, outside, sideways: scroll.scrollWidth > scroll.clientWidth + 1 };
});
const TIDY = { overlaps: 0, outside: 0, sideways: false };

for (const locale of ["zh", "en"]) {
  for (const width of [1180, 320]) {
    test(`A goal's desk (${locale}, ${width}px): its cover's components in three places, used, and written to the page`, async (t) => {
      const browser = await chrome(t);
      const { dataDir, serve } = throwawayWorld(t, "workbench-cover");
      const root = join(dataDir, "Notes");
      const notes = createNotesModule({ defaultRoot: root });
      const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
      const { home, base, op } = await serve({ modules: [todoModule, notes, goals] });
      const w = WORDS[locale];
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      const file = (name) => readFileSync(join(root, `${w.folder}/${name}.md`), "utf8");

      const goal = await op("goal.create", { sentence: w.sentence, name: w.name });
      for (const title of w.todos) await op("goal.attach", { id: goal.id, part: `todo:${(await op("todo.add", { title })).id}` });
      await op("goal.attach", { id: goal.id, part: `todo:${(await op("todo.add", { title: w.waits, waitingOn: w.who })).id}` });
      // A todo that is not this goal's is not on its desk.
      await op("todo.add", { title: "Elsewhere" });
      // A page of the notes' own, beside the goal's folder.
      await op("note.create", { parent: null, title: w.loose });

      const context = await browser.newContext({ viewport: { width, height: 900 }, locale: locale === "en" ? "en-US" : "zh-CN" });
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const broke = [];
      page.on("pageerror", (error) => broke.push(error.message));
      await page.goto(`${base}/#p=goal.home&item=${goal.id}/desk`);
      const desk = page.locator(".nt-doc[data-bench]");
      await desk.locator(".bw-todo").first().waitFor();

      // Three places: the to-dos are the main component; the doors and the quick note are the small ones, beside it
      // when there is room and under it when there is not.
      const placed = () => desk.locator("> .nt-widget").evaluateAll((all) => all.map((one) => { const box = one.getBoundingClientRect(); return { kind: one.dataset.kind, place: one.dataset.place, left: box.left, top: box.top, bottom: box.bottom, right: box.right }; }));
      const [main, doors, note] = await placed();
      assert.deepEqual([main.kind, main.place, doors.kind, doors.place, note.kind, note.place], ["todos", "main", "doors", "small", "note", "small"]);
      if (width > 900) assert.ok(doors.left >= main.right && note.left >= main.right && Math.abs(doors.top - main.top) < 2 && note.top >= doors.bottom, "the small ones are a column beside the main component");
      else assert.ok(doors.top >= main.bottom && note.top >= doors.bottom && Math.abs(doors.left - main.left) < 2, "one column: the main component, then the small ones");
      assert.deepEqual(await untidy(page), TIDY);

      // The to-dos: the user's own first, then what waits on someone; a todo of no goal is not here.
      const mine = () => desk.locator(".bw-todo:not([data-waits]) .bw-title").allTextContents();
      const waiting = () => desk.locator(".bw-todo[data-waits] .bw-title").allTextContents();
      assert.deepEqual(await mine(), w.todos);
      assert.deepEqual(await waiting(), [w.waits]);
      assert.match(await desk.locator(".bw-todo[data-waits] .bw-when").textContent(), new RegExp(w.who));

      // Ticked off: it is done on the todo list, and the line at the foot takes it back.
      await desk.locator(".bw-todo .check").nth(1).click();
      await page.waitForFunction((n) => document.querySelectorAll(".bw-todo:not([data-waits])").length === n, w.todos.length - 1);
      assert.equal(listTodos(home.world, { includeDone: true }).find((todo) => todo.title === w.todos[1]).done, true);
      await page.locator(".tell button").click();
      await page.waitForFunction((n) => document.querySelectorAll(".bw-todo:not([data-waits])").length === n, w.todos.length);
      assert.equal(listTodos(home.world, { includeDone: true }).find((todo) => todo.title === w.todos[1]).done, false);

      // One added, in a card over the page: it is the todo list's, put on this goal.
      await desk.locator(".bw[data-kind=todos] .bw-add").click();
      await page.locator(".bw-card input").first().fill(w.added);
      assert.deepEqual(await page.locator(".bw-card").evaluate((card) => { const box = card.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth; }), true);
      await page.locator(".bw-card button[type=submit]").click();
      await page.waitForFunction((n) => document.querySelectorAll(".bw-todo:not([data-waits])").length === n, w.todos.length + 1);
      assert.ok((await mine()).includes(w.added));

      // Said to wait on someone: it moves under the others; 「回了」 brings it back.
      await desk.locator("button.bw-title", { hasText: w.todos[2] }).click();
      await page.locator(".bw-card input").fill(w.senior);
      await page.locator(".bw-card button[type=submit]").click();
      await page.waitForFunction(() => document.querySelectorAll(".bw-todo[data-waits]").length === 2);
      assert.equal(listTodos(home.world).find((todo) => todo.title === w.todos[2]).waitingOn, w.senior);
      await desk.locator(".bw-todo[data-waits]", { hasText: w.todos[2] }).locator(".bw-lite").click();
      await page.waitForFunction(() => document.querySelectorAll(".bw-todo[data-waits]").length === 1);

      // Doors: none yet. One to a site, then one to a page of the folder; each is a row of the block in the file.
      assert.equal(await desk.locator(".bw[data-kind=doors] .bw-empty").textContent(), w.noDoors);
      await desk.locator(".bw[data-kind=doors] button").click();
      await page.locator(".bw-card input").first().fill("leetcode.com/problemset");
      await page.locator(".bw-card input").nth(1).fill(w.door);
      await page.locator(".bw-card button[type=submit]").click();
      await desk.locator("a.bw-door").waitFor();
      assert.deepEqual(await desk.locator("a.bw-door").evaluate((door) => [door.href, door.target, door.querySelector("b").textContent, door.querySelector("small").textContent]), ["https://leetcode.com/problemset", "_blank", w.door, "leetcode.com"]);
      await desk.locator(".bw[data-kind=doors] .bw-add").click();
      await page.locator(".bw-chips .chip", { hasText: w.picture }).click();
      await page.locator(".bw-card button[type=submit]").click();
      await desk.locator("button.bw-door").waitFor();
      assert.deepEqual(await desk.locator("button.bw-door").evaluate((door) => [door.querySelector("b").textContent, door.querySelector("small").textContent]), [w.picture, w.page]);
      // Words that lead nowhere are refused in the card, and nothing is written.
      await desk.locator(".bw[data-kind=doors] .bw-add").click();
      await page.locator(".bw-card input").first().fill("nowhere at all");
      await page.locator(".bw-card button[type=submit]").click();
      assert.equal(await page.locator(".bw-problem").textContent(), w.nowhere);
      await page.keyboard.press("Escape");
      await page.locator(".bw-card").waitFor({ state: "detached" });
      await page.waitForFunction(() => !document.querySelector(".gl-saved")?.textContent);
      const doorRows = `widget: doors\n- ${w.door} | https://leetcode.com/problemset\n- ${w.picture}.md\n`;
      await assert.doesNotReject(async () => { for (let tries = 0; !file(w.bench).includes(doorRows); tries++) { if (tries > 40) throw new Error(file(w.bench)); await page.waitForTimeout(50); } });

      // A quick note: its page is made by the first note, under today's heading; the second goes under the same day.
      const slip = desk.locator(".bw-slip textarea");
      await slip.fill(w.jot);
      await desk.locator(".bw-slip-row .nt-btn").click();
      await desk.locator(".bw-slip-row .bw-lite").waitFor();
      assert.equal(await slip.inputValue(), "");
      assert.match(file(w.jots), new RegExp(`^---\\ncreated: \\d{4}-\\d\\d-\\d\\d\\n---\\n## \\d{4}-\\d\\d-\\d\\d\\n\\n${w.jot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n$`));
      await slip.fill("2");
      await slip.press("ControlOrMeta+Enter");
      await page.waitForFunction(() => document.querySelector(".bw-slip textarea").value === "");
      assert.match(file(w.jots), /\n\n2\n$/);
      assert.equal(file(w.jots).match(/^## /gm).length, 1);
      assert.deepEqual(await untidy(page), TIDY);

      // 「原文」, behind ···: the page as the blocks it is, plain Markdown; and back.
      await page.locator(".gl-bench-tools .nt-ib").click();
      await page.locator(".nt-menu .bench-as").click();
      await page.locator(".nt-doc pre[data-lang=zirma]").first().waitFor();
      assert.equal(await page.locator(".nt-doc .bw").count(), 0);
      assert.deepEqual(await page.locator(".nt-doc pre[data-lang=zirma]").allTextContents(), ["widget: todos\nsize: main", `widget: doors\n- ${w.door} | https://leetcode.com/problemset\n- ${w.picture}.md`, `widget: note\npage: ${w.jots}`]);
      assert.deepEqual(await untidy(page), TIDY);
      await page.locator(".chip.bench-as").click();
      await desk.locator(".bw-todo").first().waitFor();
      assert.equal(file(w.bench).replace(/^---\n[\s\S]*?\n---\n/, ""), `\`\`\`zirma\nwidget: todos\nsize: main\n\`\`\`\n\n\`\`\`zirma\n${doorRows}\`\`\`\n\n\`\`\`zirma\nwidget: note\npage: ${w.jots}\n\`\`\`\n`);

      // A door to a page opens it in the folder (W2): the notes' own editor, on the goals page, with the folder's
      // pages at the left and its workbench first among them, listed once.
      await desk.locator("button.bw-door").click();
      await page.locator(".notes[data-scope] .nt-title").waitFor();
      assert.equal(await page.locator(".notes .nt-title").inputValue(), w.picture);
      const address = new URLSearchParams(new URL(page.url()).hash.slice(1));
      assert.deepEqual([address.get("p"), address.get("item")], ["goal.home", `${goal.id}/p/${w.picture}`]);
      const names = async (selector) => (await page.locator(selector).allTextContents()).map((name) => name.trim());
      if (width > 900) {
        // Over the folder's pages: the way back to the folders and whose folder it is, said once (workbench.md §16.5);
        // then the workbench, first among the rows.
        assert.deepEqual([await page.locator(".gl-fback").textContent(), await page.locator(".gl-fname b").textContent()], [w.all, w.name]);
        const tree = await names(".nt-side .nt-node-main .nt-name");
        assert.equal(tree[0], w.bench, tree.join(", "));
        assert.ok(tree.includes(w.picture) && tree.includes(w.jots) && tree.filter((name) => name === w.bench).length === 1, tree.join(", "));
      }
      // The notes list nothing of the folder: not in Recent, not in the tree. A page of the notes' own is there.
      await page.goto(`${base}/#p=note.list`);
      await page.locator(".nt-recent .nt-row-name", { hasText: w.loose }).waitFor();
      const recent = await names(".nt-recent .nt-row-name");
      assert.ok(!recent.some((name) => [w.jots, w.bench, w.picture].some((own) => name.endsWith(own))), recent.join(", "));
      if (width > 900) {
        const tree = await names(".nt-side .nt-node-main");
        assert.ok(tree.includes(w.loose) && ![w.root, w.name, w.jots, w.bench].some((own) => tree.includes(own)), tree.join(", "));
      }
      // Opened by its address all the same, it is the page it is written as, no desk; one line says whose workbench
      // it is, and leads back to it.
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(`${w.folder}/${w.bench}`)}`);
      const inNotes = page.locator(".notes .nt-doc");
      await inNotes.locator("pre[data-lang=zirma]").first().waitFor();
      assert.equal(await inNotes.locator("pre[data-lang=zirma]").count(), 3);
      assert.equal(await page.locator(".notes .bw, .notes [data-bench]").count(), 0);
      assert.equal(await page.locator(".nt-desk-of span").textContent(), w.deskOf);
      assert.deepEqual(await untidy(page), TIDY);
      await page.locator(".nt-desk-of button", { hasText: w.toDesk }).click();
      await page.locator(".notes[data-scope] .nt-doc[data-bench] .bw-todo").first().waitFor();
      assert.equal(await page.locator(".notes[data-scope] .bw-door").count(), 2);
      assert.deepEqual(broke, []);
    });
  }
}

test("A folder with no cover offers one; in the notes a zirma block is a code block, and only a goal's cover leads to a desk", async (t) => {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "workbench-none");
  const root = join(dataDir, "Notes");
  const notes = createNotesModule({ defaultRoot: root });
  const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
  const { home, base, op } = await serve({ modules: [todoModule, notes, goals] });
  updateSettings(home.world, { locale: "en", firstRunAt: new Date().toISOString() });
  const goal = await op("goal.create", { sentence: "Run three times a week", name: "Running" });
  // As a folder made before goals had covers: its cover goes to the trash, as the user would delete it.
  await op("note.delete", { id: "Goals/Running/Workbench" });
  // Two pages that are no goal's: one with components written in it, one that only has a cover's name.
  const write = async (title, text) => {
    const made = await op("note.create", { parent: null, title });
    const detail = (await (await fetch(`${base}/api/queries/note.page`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: { id: made.id } }) })).json()).result;
    const saved = await fetch(`${base}/api/notes/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ library: detail.library, id: made.id, base: detail.fp, text }) });
    assert.equal(saved.status, 200);
  };
  await write("Loose", "Before.\n\n```zirma\nwidget: doors\n- https://example.com/a\n```\n\n```zirma\nwidget: timeline\nuntil: 2027-03-01\n```\n\nAfter.\n");
  await write("Workbench", "```zirma\nwidget: note\n```\n");

  const context = await browser.newContext({ viewport: { width: 1180, height: 900 }, locale: "en-US" });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${base}/#p=goal.home&item=${goal.id}/desk`);
  await page.locator(".gl-empty-title", { hasText: WORDS.en.none }).waitFor();
  await page.locator(".gl-empty .nt-btn").click();
  await page.locator(".nt-doc[data-bench] .bw[data-kind=note]").waitFor();
  assert.match(readFileSync(join(root, "Goals/Running/Workbench.md"), "utf8"), /widget: todos\nsize: main/);

  // In the notes a zirma block is the code block it is written as, like any other.
  await page.goto(`${base}/#p=note.list&item=Loose`);
  const doc = page.locator(".notes .nt-doc");
  await doc.locator("pre[data-lang=zirma]").first().waitFor();
  assert.deepEqual(await doc.locator("> *").evaluateAll((all) => all.filter((one) => one.textContent.trim()).map((one) => one.tagName)), ["P", "PRE", "PRE", "P"]);
  assert.equal(await page.locator(".notes .bw, .notes .nt-widget, .nt-desk-of").count(), 0);
  assert.deepEqual(await doc.locator("pre[data-lang=zirma]").allTextContents(), ["widget: doors\n- https://example.com/a", "widget: timeline\nuntil: 2027-03-01"]);
  // A page that has a cover's name but is in no goal's folder is a page like any other: listed, and leading nowhere.
  await page.goto(`${base}/#p=note.list&item=Workbench`);
  await page.locator(".notes .nt-doc pre[data-lang=zirma]").waitFor();
  assert.equal(await page.locator(".nt-desk-of, .notes .bw").count(), 0);
  const tree = (await page.locator(".nt-side .nt-node-main").allTextContents()).map((name) => name.trim());
  assert.ok(tree.includes("Workbench") && tree.includes("Loose"), tree.join(", "));
});
