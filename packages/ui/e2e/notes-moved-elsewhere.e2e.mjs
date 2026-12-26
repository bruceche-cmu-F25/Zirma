/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-moved-elsewhere.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). Two windows on one real node. In one a
 * page under another page is being written; in the other the page above it is renamed, moved or deleted. The words
 * being written are kept: the window goes with the page, the cursor staying in a half-typed word; words that were not
 * saved when their page closed are saved where the page is now, or are there when it is opened; and those of a deleted
 * page open again from the bottom line, to be kept as a new page. A new page made under a name another page had is
 * not taken for that one. In Chinese and English, wide and at a phone's width. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { plan: "Plan", renamed: "Plan B", look: "Look", shelf: "Shelf", first: "First line.", more: " Words typed while the page above is renamed", held: "Not saved, will retry: Look", stuck: "Not saved: Look", saved: "Saved: Look", see: "Look", keep: "Save mine as a new page", gone: "This page was deleted elsewhere; your changes are not saved yet.", copy: "Look (mine)", untitled: "Untitled", thought: "A thought for a page of its own." },
  zh: { plan: "计划", renamed: "新计划", look: "看法", shelf: "书架", first: "第一行。", more: "上面那一页改名的时候接着写的这些字一个也不能少", held: "还没存上，稍后自动存：看法", stuck: "没存上：看法", saved: "存上了：看法", see: "看看", keep: "把我的另存一页", gone: "这一页在别处被删了，你的改动还没存。", copy: "看法（我的）", untitled: "无标题", thought: "一个想法，单独放一页。" },
};

/** The window written in, open at the page under the plan. `other`: a second window, open at the plan. */
async function twoWindows(t, name, locale, width = 1180) {
  const w = WORDS[locale];
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, name);
  const root = join(dataDir, "Notes");
  mkdirSync(join(root, w.plan), { recursive: true });
  const notes = createNotesModule({ defaultRoot: root });
  const { home, base, op } = await serve({ modules: [notes] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  writeFileSync(join(root, `${w.plan}.md`), `${w.first}\n`);
  writeFileSync(join(root, w.plan, `${w.look}.md`), `${w.first}\n`);
  writeFileSync(join(root, `${w.shelf}.md`), `${w.first}\n`);
  await notes.sync.run(home.world, {}, new AbortController().signal);
  const open = async (item, size) => {
    const phone = size < 600;
    const context = await browser.newContext({ viewport: { width: size, height: 790 }, isMobile: phone, hasTouch: phone, locale: locale === "en" ? "en-US" : "zh-CN" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(item)}`);
    await page.locator(".nt-doc").getByText(w.first).waitFor();
    return page;
  };
  const page = await open(`${w.plan}/${w.look}`, width);
  return {
    w, op, page, doc: page.locator(".nt-doc"), line: page.locator(".tell"), other: () => open(w.plan, 1180),
    read: (id) => { const file = join(root, `${id}.md`); return existsSync(file) ? readFileSync(file, "utf8") : null; },
    at: () => new URLSearchParams(new URL(page.url()).hash.slice(1)).get("item"),
    /** The cursor at the end of the page's first line. */
    write: async () => { await page.locator(".nt-doc").getByText(w.first).click(); await page.keyboard.press("End"); },
    /** To a page by its address, as back and forward go: the editor closes, saved or not. */
    leave: async () => {
      await page.evaluate((hash) => { location.hash = hash; }, `p=note.list&item=${encodeURIComponent(w.shelf)}`);
      await page.locator(".nt-title").filter({ hasText: w.shelf }).waitFor();
    },
    shot: async (what) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-moved-${what}-${locale}-${width}.png`) }); },
  };
}

async function until(what, done) {
  for (let tries = 0; !(await done()); tries++) {
    assert.ok(tries < 80, what);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

for (const [locale, width] of [["en", 1180], ["zh", 390]]) {
  test(`Notes (${locale}, ${width}px): a page being written goes with the page above it, renamed in another window, and loses no word`, async (t) => {
    const { w, op, page, doc, other, read, at, write, shot } = await twoWindows(t, "notes-moved-typing", locale, width);
    const second = await other();
    await write();
    await doc.evaluate((element) => { element.dataset.same = "yes"; });
    // The other window renames the page above, by its title, while words are being typed here.
    const typing = page.keyboard.type(w.more, { delay: 60 });
    await second.locator(".nt-title").fill(w.renamed);
    await second.locator(".nt-title").press("Enter");
    await typing;
    const moved = `${w.renamed}/${w.look}`;
    await until("the words are in the page's file, where it is now", () => read(moved)?.includes(`${w.first}${w.more}`));
    assert.equal(at(), moved, "the window is at the page's new address");
    assert.equal(read(`${w.plan}/${w.look}`), null, "nothing is written where the page was");
    assert.equal(await page.locator(".nt-banner[role=alert]").count(), 0);
    assert.equal(await page.locator(".tell").count(), 0);
    await shot("renamed");

    // It is the same editor, with the cursor still in the words and ⌘Z still theirs.
    assert.ok(await doc.evaluate((element) => element.dataset.same === "yes" && element.contains(document.activeElement)));
    await page.keyboard.type("!");
    await page.keyboard.press("ControlOrMeta+z");
    assert.doesNotMatch(await doc.textContent(), /!/);

    // The rename taken back in the other window: the page goes back, and what is typed next with it.
    const { result: entries } = await second.evaluate(async (id) => (await fetch("/api/queries/note.history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: { id } }) })).json(), w.renamed);
    await page.keyboard.type("?");
    await op("note.undo", { entry: entries.find((entry) => entry.kind === "rename").id });
    await until("saved where the page went back to", () => read(`${w.plan}/${w.look}`)?.includes("?"));
    await until("the window went back with it", () => at() === `${w.plan}/${w.look}`);
    assert.equal(read(moved), null);
  });

  test(`Notes (${locale}, ${width}px): a new page given the name another had before it was renamed elsewhere is not taken for it`, async (t) => {
    const { w, op, page, doc, read, at } = await twoWindows(t, "notes-moved-name", locale, width);
    const go = (item) => page.evaluate((hash) => { location.hash = hash; }, `p=note.list${item ? `&item=${encodeURIComponent(item)}` : ""}`);
    await op("note.create", { title: w.untitled });
    await go(w.untitled);
    await until("the page not named yet is open", async () => (await page.locator(".nt-title").inputValue().catch(() => "")) === w.untitled);
    await op("note.move", { id: w.untitled, title: w.renamed });
    await until("the window went with it", () => at() === w.renamed);

    // The list of pages comes late, so the new page is open before it is in it.
    await go(null);
    await page.locator(".nt-recent").waitFor();
    let late = () => {};
    const held = new Promise((resolve) => { late = resolve; });
    await page.route("**/api/state**", async (route) => { await held; await route.fallback().catch(() => {}); });
    await page.evaluate((words) => {
      const data = new DataTransfer();
      data.setData("text/plain", words);
      document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, w.thought);
    await until("a new page is open", () => at() !== null);
    await page.waitForTimeout(300);
    assert.equal(at(), w.untitled, "the window stays at the new page");
    late();
    await doc.getByText(w.thought).waitFor();
    await until("the words are saved in the new page", () => read(w.untitled)?.includes(w.thought));
    assert.equal(at(), w.untitled);
    assert.doesNotMatch(read(w.renamed), new RegExp(w.thought));
  });

  test(`Notes (${locale}, ${width}px): words not saved when their page closed follow it when the page above is moved elsewhere`, async (t) => {
    const { w, op, page, doc, line, read, at, write, leave, shot } = await twoWindows(t, "notes-moved-held", locale, width);
    // This window's saves do not get through for a while.
    let down = true;
    await page.route("**/api/notes/save", (route) => (down ? route.abort() : route.fallback()));
    await write();
    await page.keyboard.type(w.more);
    await leave();
    await line.filter({ hasText: w.held }).waitFor();
    // Moved elsewhere meanwhile: the bottom line leads to where the page is now, and the words are in it.
    await op("note.move", { id: w.plan, parent: w.shelf });
    await line.getByRole("button", { name: w.see, exact: true }).click();
    const moved = `${w.shelf}/${w.plan}/${w.look}`;
    await doc.getByText(`${w.first}${w.more}`).waitFor();
    assert.equal(at(), moved);
    await shot("opened");

    // Closed again, still not saved, and renamed back at the top: saved there without being opened.
    await leave();
    await line.filter({ hasText: w.held }).waitFor();
    down = false;
    await op("note.move", { id: `${w.shelf}/${w.plan}`, title: w.renamed, parent: null });
    await until("saved where the page is now", () => read(`${w.renamed}/${w.look}`)?.includes(`${w.first}${w.more}`));
    await line.filter({ hasText: w.saved }).waitFor();
    assert.equal(read(moved), null);
  });

  test(`Notes (${locale}, ${width}px): words of a page deleted elsewhere open again from the bottom line, to be kept as a new page`, async (t) => {
    const { w, op, page, doc, line, read, write, leave, shot } = await twoWindows(t, "notes-moved-deleted", locale, width);
    let down = true;
    await page.route("**/api/notes/save", (route) => (down ? route.abort() : route.fallback()));
    await write();
    await page.keyboard.type(w.more);
    await op("note.delete", { id: w.plan });
    await leave();
    down = false;
    // Said where the user is, whether it was the network or the page being gone that stopped the save.
    await line.filter({ hasText: w.stuck }).waitFor();
    await line.getByRole("button", { name: w.see, exact: true }).click();
    await doc.getByText(`${w.first}${w.more}`).waitFor();
    const banner = page.locator(".nt-banner[role=alert]").filter({ hasText: w.gone });
    await banner.waitFor();
    await shot("deleted");
    await banner.getByRole("button", { name: w.keep }).click();
    await until("kept as a new page", () => read(w.copy)?.includes(`${w.first}${w.more}`));
    await page.locator(".nt-title").filter({ hasText: w.copy }).waitFor();
    // Nothing is held any more: the window may go without asking.
    assert.equal(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }))), false);
  });
}
