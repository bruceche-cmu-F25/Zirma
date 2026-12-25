/** A goal's folder has a cover (docs/design/desk.md §17.4): the page 工作台 of the notes, whose `zirma` blocks say what the
 * theme has. Nothing draws it: the folder opens on its overview (§17.2), its side with the links written on the cover
 * (rows Zirma found and the user has not kept are left out). The notes list nothing of the folder (the tree, Recent). The
 * cover opened in the notes all the same, by its address, is that page and nothing more, with a line that says whose it is
 * and leads to the overview. A folder with no cover opens like any other. Nothing overlaps or leaves the page, in Chinese
 * and English. A real home node on a throwaway world; no model is asked. Run with Chrome installed and ZIRMA_UI_DIR
 * pointing at a Vite build. */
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
    sentence: "三月前拿到一个后端的 offer，能接着做自己想做的方向", name: "求职", folder: "目标/求职", bench: "工作台", jots: "速记",
    door: "题库", door2: "面经汇总", found: "Zirma 找到的", deskOf: "「求职」的总览", toDesk: "去总览", root: "目标", loose: "读书笔记",
  },
  en: {
    sentence: "Land a backend offer by March, in a direction I want to keep working in", name: "Job search", folder: "Goals/Job search", bench: "Workbench", jots: "Quick notes",
    door: "Problems", door2: "Interview notes", found: "Found by Zirma", deskOf: "The overview of “Job search”", toDesk: "Open the overview", root: "Goals", loose: "Reading notes",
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
  return { overlaps, outside, sideways: !!scroll && scroll.scrollWidth > scroll.clientWidth + 1 };
});
const TIDY = { overlaps: 0, outside: 0, sideways: false };

for (const locale of ["zh", "en"]) {
  test(`A goal's cover (${locale}, 1440px): nothing draws it; the theme's side has its links; the notes list nothing of the folder; opened in the notes it leads to the overview`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "workbench-cover-desk");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }) });
    const { home, base, op } = await serve({ modules: [todoModule, notes, goals] });
    const w = WORDS[locale];
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const goal = await op("goal.create", { sentence: w.sentence, name: w.name });
    await op("note.create", { parent: null, title: w.loose });
    // The cover as the user left it: two web links of their own (one kept at the top), one Zirma found that they have
    // not kept, and a quick note.
    const cover = `${w.folder}/${w.bench}`;
    const detail = (await (await fetch(`${base}/api/queries/note.page`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: { id: cover } }) })).json()).result;
    const text = `\`\`\`zirma\nwidget: todos\nsize: main\n\`\`\`\n\n\`\`\`zirma\nwidget: links\n- ${w.door} | https://leetcode.com/problemset | pin\n- ${w.door2} | https://forum.example.net/interviews\n- ${w.found} | https://blog.example.org/found | found\n\`\`\`\n\n\`\`\`zirma\nwidget: note\npage: ${w.jots}\n\`\`\`\n`;
    const saved = await fetch(`${base}/api/notes/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ library: detail.library, id: cover, base: detail.fp, text }) });
    assert.equal(saved.status, 200);

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const broke = [];
    page.on("pageerror", (error) => broke.push(error.message));
    const rows = () => page.locator(".gl-group").nth(1).locator(".gl-row .nt-name").allTextContents();
    const kept = [w.door, w.door2];

    // The folder opens on its overview: no component of the cover, no cover page; its side has the cover's own web links
    // in their order, and not the one Zirma found; the one kept at the top is at hand.
    await page.goto(`${base}/#p=goal.home&item=${goal.id}`);
    await page.locator(".ov-hand-main").first().waitFor();
    assert.deepEqual(await page.locator(".ov-hand-main").allTextContents(), [w.door]);
    assert.equal(await page.locator(".bw, .nt-doc[data-bench]").count(), 0);
    assert.deepEqual(await rows(), kept);
    assert.deepEqual(await untidy(page), TIDY);

    // The notes list nothing of the folder: not in Recent, not in the tree. A page of the notes' own is there.
    const names = async (selector) => (await page.locator(selector).allTextContents()).map((name) => name.trim());
    await page.goto(`${base}/#p=note.list`);
    await page.locator(".nt-recent .nt-row-name", { hasText: w.loose }).waitFor();
    const tree = await names(".nt-side .nt-node-main");
    assert.ok(tree.includes(w.loose) && ![w.root, w.name, w.jots, w.bench].some((own) => tree.includes(own)), tree.join(", "));

    // Opened by its address all the same, the cover is the page it is written as; one line says whose it is, and leads
    // to the folder's overview.
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(cover)}`);
    await page.locator(".notes .nt-doc pre[data-lang=zirma]").first().waitFor();
    assert.equal(await page.locator(".notes .nt-doc pre[data-lang=zirma]").count(), 3);
    assert.equal(await page.locator(".notes .bw, .notes [data-bench]").count(), 0);
    assert.equal(await page.locator(".nt-desk-of span").textContent(), w.deskOf);
    assert.deepEqual(await untidy(page), TIDY);
    await page.locator(".nt-desk-of button", { hasText: w.toDesk }).click();
    await page.locator(".ov-hand-main").first().waitFor();
    assert.equal(await page.locator(".gl-top h1").textContent(), w.name);
    assert.equal(await page.locator(".ov-head h1").textContent(), w.sentence);
    assert.deepEqual(await rows(), kept);
    assert.deepEqual(broke, []);
  });
}

test("A folder with no cover opens on its overview; in the notes a zirma block is a code block, and only a goal's cover leads to a desk", async (t) => {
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

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${base}/#p=goal.home&item=${goal.id}`);
  // The folder opens on its overview all the same, with nothing listed, on a desk and on a phone.
  await page.locator(".ov-todo-add").waitFor();
  assert.equal(await page.locator(".ov-card, .ov-hand-main, .gl-group .gl-row").count(), 0);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator(".dk-chip b", { hasText: "Running" }).waitFor();
  assert.equal(await page.locator(".ov-hand-main").count(), 0);
  await page.setViewportSize({ width: 1440, height: 900 });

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
