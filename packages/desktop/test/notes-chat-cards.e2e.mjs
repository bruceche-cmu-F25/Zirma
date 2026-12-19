/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-chat-cards.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-links-chats.md §4
 * (K3): a conversation put in a page is a card with Zirma's mark, its title as it is now, and the day and what was
 * first asked under it; a click opens it beside the page; one the home node does not have is faded and says so; one
 * in a sentence is a word. 「对话」 in the + list puts some in; 「放进笔记」 on the Chats page puts one at the end of
 * a page chosen, as the user's own line that can be taken back. The card's square says to Zirma what to do with it.
 * Nothing overlaps, in light and dark, at a phone's width too. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: {
    page: "Plans", other: "Trips", line: "Line one.", asked: /^Dec 3 · You asked: Where should the offsite be\?$/, gone: "This conversation is gone",
    filter: "conver", pick: "From Chats", put: "Put in", starters: ["Put its conclusions in", "Write it up as notes"], more: "More for “Budget”",
    putIn: "Put in a note", which: "Put in which page", done: "Put in “Trips”", undo: "Undo",
  },
  zh: {
    page: "计划", other: "出行", line: "第一行。", asked: /^12月3日 · 你问：Where should the offsite be\?$/, gone: "这段对话不在了",
    filter: "对话", pick: "从对话里选", put: "放进来", starters: ["把结论放进来", "记成笔记"], more: "「Budget」的更多操作",
    putIn: "放进笔记", which: "放进哪一页", done: "放进了「出行」", undo: "撤销",
  },
};

/** Visible boxes among `selector` that share room with another (one inside another is not counted). */
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].flatMap((element) => {
    const box = element.getBoundingClientRect();
    return box.width && box.height && getComputedStyle(element).opacity !== "0" ? [{ element, box, name: `${element.className} "${element.textContent.slice(0, 24)}"` }] : [];
  });
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
    if (a.box.right - 1 > b.box.left && b.box.right - 1 > a.box.left && a.box.bottom - 1 > b.box.top && b.box.bottom - 1 > a.box.top) hits.push(`${a.name} × ${b.name}`);
  }
  return hits;
}, selector);
const inWindow = (box, size) => box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width + 0.5 && box.y + box.height <= size.height + 0.5;
const CARD_PARTS = ".nt-chat .nt-card-icon, .nt-chat .nt-card-title, .nt-chat .nt-card-sub, .nt-chat-word, .nt-doc p";

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): conversations put in a page as cards, from the + list and from the Chats page`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-chat-cards");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base, op } = await serve({ modules: [notes], engine: { submit: async () => ({ reply: "Noted." }) } });
    await op("note.create", { title: w.page });
    await op("note.create", { title: w.other });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    // Two conversations, begun on 3 December (Budget moved last); the page names the first by an older title, and one
    // this home node never had.
    let sent = 0;
    const talk = async (title, goal, moved) => {
      const response = await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `talk-${++sent}`, goal }) });
      const { run } = await response.json();
      await home.idle();
      const began = new Date(new Date().getFullYear(), 11, 3, 9).toISOString();
      home.world.db.prepare("UPDATE core_conversations SET title = ?, created_at = ?, updated_at = ? WHERE id = ?").run(title, began, moved, run.conversationId);
      return run.conversationId;
    };
    const offsite = await talk("Offsite", "Where should the offsite be?", new Date(Date.now() - 2 * 86_400_000).toISOString());
    const budget = await talk("Budget", "How much can we spend?", new Date(Date.now() - 3_600_000).toISOString());
    const path = join(root, `${w.page}.md`), otherPath = join(root, `${w.other}.md`);
    const start = `${w.line}\n\n[Offsite, as first named](zirma://chat/${offsite})\n\n[Old talk](zirma://chat/nope_1)\n\nSee [Offsite](zirma://chat/${offsite}) for where.\n`;
    const file = (at = path) => readFileSync(at, "utf8");
    const until = async (check, message) => {
      const end = Date.now() + 5000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(typeof message === "function" ? await message() : message);
    };
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-chat-cards-${locale}-${name}.png`) }); };

    for (const [scheme, size] of [["light", { width: 1180, height: 820 }], ["dark", { width: 390, height: 780 }], ["light", { width: 320, height: 640 }]]) {
      writeFileSync(path, start);
      const where = `${scheme} ${size.width}px`;
      const broke = [];
      /** The note on a page of its own: nothing an earlier step opened beside it (on a phone Zirma's panel covers the
       * page, and a change of the address's hash alone would leave it there). */
      const open = async () => {
        const fresh = await browser.newPage({ viewport: size, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme: scheme });
        fresh.setDefaultTimeout(5000);
        fresh.on("pageerror", (error) => broke.push(error.message));
        await fresh.goto(`${base}/#p=note.list&item=${encodeURIComponent(w.page)}`);
        await fresh.locator(".nt-card.nt-chat").first().waitFor();
        return fresh;
      };
      let page = await open();
      let cards = page.locator(".nt-card.nt-chat");
      await until(async () => (await cards.first().locator(".nt-card-title").textContent()) === "Offsite", `${where}: the card follows the conversation's title`);

      // The card: Zirma's mark, the title as it is now, the day it began and what was first asked.
      assert.equal(await cards.count(), 2, `${where}: two lines that are only a conversation are cards`);
      assert.equal(await cards.first().locator(".nt-chat-mark svg").count(), 1);
      await until(async () => w.asked.test(await cards.first().locator(".nt-card-sub").textContent()), async () => `${where}: sub reads "${await cards.first().locator(".nt-card-sub").textContent()}"`);
      // One the home node does not have: faded, its file's title, 「不在了」.
      const gone = cards.nth(1);
      await until(async () => (await gone.getAttribute("class")).includes("nt-chat-gone"), `${where}: an unknown conversation is shown as gone`);
      assert.equal(await gone.locator(".nt-card-title").textContent(), "Old talk");
      assert.equal(await gone.locator(".nt-card-sub").textContent(), w.gone);
      // In a sentence: a word with the mark.
      assert.equal((await page.locator(".nt-chat-word").textContent()).trim(), "Offsite");
      assert.deepEqual(await overlaps(page, CARD_PARTS), [], `${where}: nothing in the page overlaps`);
      for (const box of await cards.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON()))) assert.ok(box.x >= 0 && box.x + box.width <= size.width + 0.5, `${where}: a card stays in the window`);
      await shot(page, `${scheme}-${size.width}-cards`);

      // A click opens it beside the page; the gone one does nothing.
      await gone.click({ force: true });
      assert.ok(!new URL(page.url()).hash.includes("nope_1"), `${where}: a gone conversation does not open`);
      await cards.first().locator(".nt-card-title").click();
      await page.waitForFunction((id) => location.hash.includes(`c=${id}`), offsite);
      assert.equal(file(), start, `${where}: looking changes nothing in the file`);

      if (size.width === 1180) {
        // The card's square: Zirma is told what to do with that conversation, by its address.
        await page.close();
        page = await open();
        cards = page.locator(".nt-card.nt-chat");
        await cards.first().hover();
        await cards.first().locator(".nt-zq").click();
        const menu = page.locator(".nt-zq-menu");
        await menu.waitFor();
        assert.deepEqual(await menu.locator("[role=menuitem]").allInnerTexts(), w.starters);
        await menu.locator("[role=menuitem]").first().click();
        await until(() => home.world.db.prepare("SELECT goal FROM core_runs ORDER BY created_at DESC, rowid DESC LIMIT 1").get().goal.includes(`zirma://chat/${offsite}`), "the square names the conversation to Zirma");
        await home.idle();
        // That talk is put away, and the two are as they were, so the lists below are the same in every pass.
        home.world.db.prepare("UPDATE core_conversations SET archived_at = ? WHERE id NOT IN (?, ?)").run(new Date().toISOString(), offsite, budget);
        home.world.db.prepare("UPDATE core_conversations SET updated_at = ? WHERE id = ?").run(new Date(Date.now() - 2 * 86_400_000).toISOString(), offsite);
      }

      // 「对话」 in the + list: the everyday conversations, the latest first; the chosen one goes in as its card.
      await page.close();
      page = await open();
      cards = page.locator(".nt-card.nt-chat");
      await page.locator(".nt-doc").getByText(w.line, { exact: true }).click();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await page.keyboard.insertText("/");
      await page.locator(".nt-slash").waitFor();
      await page.keyboard.type(w.filter);
      await page.waitForFunction(() => document.querySelectorAll(".nt-slash [role=option]").length === 1);
      await page.keyboard.press("Enter");
      const pick = page.locator(".nt-linkpick");
      await pick.waitFor();
      assert.equal((await pick.locator(".ev-card-head b").textContent()).trim(), w.pick);
      assert.deepEqual(await pick.locator(".nt-linkpick-title").allInnerTexts(), ["Budget", "Offsite"], `${where}: the latest first`);
      // On a phone it comes up from the foot of the screen: measured once it is up.
      await pick.evaluate((card) => Promise.all(card.getAnimations().map((one) => one.finished)));
      const pickBox = await pick.boundingBox();
      assert.ok(inWindow(pickBox, size), `${where}: the card is in the window (${JSON.stringify(pickBox)})`);
      assert.deepEqual(await overlaps(page, ".nt-linkpick .nt-linkpick-title, .nt-linkpick small, .nt-linkpick .ev-foot > *"), [], `${where}: the picker's words do not overlap`);
      await pick.locator("li", { hasText: "Budget" }).locator("button").click();
      await shot(page, `${scheme}-${size.width}-pick`);
      await pick.getByRole("button", { name: w.put, exact: true }).click();
      await pick.waitFor({ state: "detached" });
      await until(() => file().startsWith(`${w.line}\n\n[Budget](zirma://chat/${budget})\n`), () => `${where}: the file reads ${JSON.stringify(file())}`);
      await until(async () => (await cards.count()) === 3, `${where}: the new line is a card`);
      assert.deepEqual(broke, [], `${where}: no errors`);
      await page.close();
    }

    // 「放进笔记」 on the Chats page: a page chosen, the card at its end as the user's own line, and a way to take it back.
    writeFileSync(otherPath, "Packing list.\n");
    const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=core.chat`);
    // The row is a button itself, so its ⋯ (shown while the row is pointed at) is found by its label.
    await page.locator(".ch-row", { hasText: "Budget" }).hover();
    await page.locator(`.ch-more[aria-label="${w.more}"]`).click();
    await page.locator(".ch-menu").getByRole("menuitem", { name: w.putIn }).click();
    const choose = page.locator(".nt-linkpick");
    await choose.waitFor();
    assert.equal((await choose.locator(".ev-card-head b").textContent()).trim(), w.which);
    assert.equal(await choose.locator(".ev-foot").count(), 0, "one page: a press puts it there");
    await choose.evaluate((card) => Promise.all(card.getAnimations().map((one) => one.finished)));
    // The card brings its own look: the rows are laid out as in Notes, though the Chats page loads no notes styles.
    assert.equal(await choose.locator(".nt-linkpick-list button").first().evaluate((one) => getComputedStyle(one).display), "flex");
    await shot(page, "chats-choose");
    await choose.locator("li", { hasText: w.other }).locator("button").click();
    const said = page.locator(".tell");
    await said.getByText(w.done).waitFor();
    await until(() => file(otherPath) === `Packing list.\n\n[Budget](zirma://chat/${budget})\n`, () => `the other page reads ${JSON.stringify(file(otherPath))}`);
    const last = home.world.db.prepare("SELECT actor, summary FROM note_history WHERE page = ? ORDER BY at DESC, rowid DESC LIMIT 1").get(w.other);
    assert.deepEqual({ ...last }, { actor: "user", summary: "chat.put" }, "the user's own step, not Zirma's");
    await shot(page, "chats-done");
    await said.getByRole("button", { name: w.undo }).click();
    await until(() => file(otherPath) === "Packing list.\n", "taken back");
  });
}
