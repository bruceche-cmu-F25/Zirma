/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-keep-link.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-links-chats.md §6
 * (K5b): a web address shown as a card in a note, or alone on a line of a reply, can be kept among the saved links,
 * only when the user presses 「收进链接」: in a note it waits in the small row that shows while the cursor is on the
 * address's line; in a reply it is a quiet button after the address. Saved already, there is none. A press says so in
 * the bottom line, with a way to take it back. Nothing overlaps, in light and dark, at a phone's width too. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, listClips, saveClip } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const KEEP = "https://example.com/keep-this";
const ROOMY = "https://example.com/a/rather/long/address/that/has/to/be/cut/short/in/a/narrow/card";
const SAVED = "https://www.example.com/saved";
const ASIDE = "https://example.com/from-a-reply";
const WORDS = {
  en: { page: "Reading", line: "Line one.", link: "Link", card: "Card", keep: "Save to Links", done: "Saved to Links", undone: "Taken out of Links", undo: "Undo" },
  zh: { page: "阅读", line: "第一行。", link: "链接", card: "卡片", keep: "收进链接", done: "收进链接了", undone: "从链接里拿掉了", undo: "撤销" },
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
const inside = (inner, outer) => inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;

for (const locale of ["en", "zh"]) {
  test(`Notes and Chats (${locale}): 「收进链接」 keeps an address among the saved links only when pressed`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-keep-link");
    const root = join(dataDir, "Notes");
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, `${w.page}.md`), `${w.line}\n\n${KEEP}\n\n${ROOMY}\n\n${SAVED}\n`);
    const notes = createNotesModule({ defaultRoot: root });
    const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
    const reply = `${locale === "zh" ? "这两篇：" : "These two:"}\n\n${ASIDE}\n\n${SAVED}`;
    const { home, base } = await serve({ modules: [notes, links], engine: { submit: async () => ({ reply }) } });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    assert.ok(!("error" in saveClip(home.world, { url: SAVED })));
    await notes.sync.run(home.world, {}, new AbortController().signal);
    const response = await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "talk-1", goal: "Anything to read?" }) });
    const { run } = await response.json();
    await home.idle();
    const saved = () => listClips(home.world).map((clip) => clip.url).toSorted();

    const shots = process.env.SHOTS;
    for (const [width, scheme] of [[1180, "light"], [390, "dark"], [320, "light"]]) {
      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 820 }, isMobile: phone, hasTouch: phone, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme: scheme });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `notes-keep-link-${locale}-${width}-${name}.png`) }); };
      const tell = page.locator(".tell");

      // In the note: the cursor on an address's line brings up its row; 「收进链接」 after the ways to show it.
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(w.page)}`);
      const doc = page.locator(".nt-doc");
      await doc.locator(`a.nt-card[href='${ROOMY}']`).waitFor();
      const onLine = async (url) => {
        await doc.getByText(w.line).click();
        await page.keyboard.press("End");
        const down = [KEEP, ROOMY, SAVED].indexOf(url) + 1;
        for (let i = 0; i < down; i++) await page.keyboard.press("ArrowDown");
        const card = doc.locator(`a.nt-card[href='${url}']`);
        await card.locator(".nt-forms").waitFor();
        return card;
      };
      const roomy = await onLine(ROOMY);
      await page.evaluate(() => Promise.all(document.getAnimations().map((one) => one.finished)));
      await shot("note");
      // On a narrow page the title needs the room: the row keeps only the ways to show the address.
      assert.deepEqual(await roomy.locator(".nt-forms button:visible").allInnerTexts(), phone ? [w.link, w.card] : [w.link, w.card, w.keep]);
      // Part of the card: inside it, the title cut short rather than covered, and some of it still shown.
      assert.ok(inside(await roomy.locator(".nt-forms").boundingBox(), await roomy.boundingBox()), "the row is inside the card");
      assert.ok((await roomy.locator(".nt-card-title").boundingBox()).width >= 40, "some of the title shows");
      assert.deepEqual(await overlaps(page, `a.nt-card[href='${ROOMY}'] :is(.nt-card-icon, .nt-card-meta, .nt-forms button, .nt-zq)`), []);

      const keep = await onLine(SAVED);
      assert.deepEqual(await keep.locator(".nt-forms button:visible").allInnerTexts(), [w.link, w.card], "saved already: nothing to keep");

      if (width === 1180) {
        const card = await onLine(KEEP);
        await card.locator(".nt-forms").getByRole("button", { name: w.keep }).click();
        await tell.getByText(w.done).waitFor();
        assert.deepEqual(saved(), [KEEP, SAVED]);
        assert.equal(await card.locator(".nt-forms-keep").count(), 0, "the button goes once pressed");
        await shot("note-kept");
        await tell.getByRole("button", { name: w.undo }).click();
        await tell.getByText(w.undone).waitFor();
        assert.deepEqual(saved(), [SAVED]);
      }

      // In a reply: after an address alone on its line, unless it is saved already.
      await page.goto(`${base}/#p=core.chat&c=${run.conversationId}`);
      const said = page.locator(".ch-open .reply-text").last();
      if (phone && !(await said.isVisible())) await page.locator(".ch-row").first().click();
      await said.locator(`a[href='${SAVED}']`).waitFor();
      const button = said.getByRole("button", { name: w.keep });
      assert.equal(await button.count(), 1, "one: the saved one has none");
      assert.equal(await button.evaluate((element) => element.previousElementSibling?.getAttribute("href")), ASIDE, "right after its address");
      assert.ok(inside(await button.boundingBox(), await said.boundingBox()), "inside the reply's column");
      assert.deepEqual(await overlaps(page, ".ch-open .reply-text :is(a, .keep-link, p)"), []);
      await shot("reply");
      if (width === 1180) {
        await button.click();
        await tell.getByText(w.done).waitFor();
        await button.waitFor({ state: "detached" });
        assert.deepEqual(saved(), [ASIDE, SAVED].toSorted());
        await tell.getByRole("button", { name: w.undo }).click();
        await tell.getByText(w.undone).waitFor();
        await said.getByRole("button", { name: w.keep }).waitFor();
        assert.deepEqual(saved(), [SAVED]);
      }
      await context.close();
    }
  });
}
