/** Enter on an iPhone: the editor lets the phone split the line itself, then takes that back and splits the page's own
 * words. In a block the page draws (a list item, a callout) that split must be seen, or the
 * half the phone moved is lost from the file and the block it made stays in the row, halving its width. Chrome says it
 * is an iPhone here, so the editor takes the same path. Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite
 * build. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";

/** Where Enter is pressed: a block, how many letters in, and what the file says after it. At a line's start Enter puts
 * an empty line above, which Markdown does not keep. */
const CASES = [
  { name: "the end of a to-do", body: "- [ ] 修好搜索 links", block: ".nt-item-text", at: 10, after: "- [ ] 修好搜索 links\n- [ ] " },
  { name: "the middle of a to-do", body: "- [ ] 修好搜索 links", block: ".nt-item-text", at: 4, after: "- [ ] 修好搜索\n- [ ] links" },
  { name: "the start of a to-do", body: "- [ ] 修好搜索 links", block: ".nt-item-text", at: 0, after: "- [ ] 修好搜索 links" },
  { name: "the middle of a bullet", body: "- 苹果香蕉橙子葡萄", block: ".nt-item-text", at: 4, after: "- 苹果香蕉\n- 橙子葡萄" },
  { name: "the middle of a numbered item", body: "1. 苹果香蕉橙子葡萄", block: ".nt-item-text", at: 4, after: "1. 苹果香蕉\n2. 橙子葡萄" },
  { name: "the middle of a callout", body: "> [!note] 标题\n> 苹果香蕉橙子葡萄", block: ".nt-callout-body", at: 4, after: "> [!note] 标题\n> 苹果香蕉\n\n> [!note] 标题\n> 橙子葡萄" },
];

for (const { name, body, block, at, after } of CASES) {
  test(`Notes on an iPhone: Enter at ${name} keeps every word`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-phone-enter");
    const root = join(dataDir, "Notes");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root }), todoModule] });
    await op("note.create", { title: "Enter" });
    const file = join(root, "Enter.md");
    const head = readFileSync(file, "utf8").trimEnd();
    writeFileSync(file, `${head}\n\n${body}\n`);
    updateSettings(home.world, { locale: "zh", firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width: 402, height: 740 }, isMobile: true, hasTouch: true, locale: "zh", userAgent: IPHONE });
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "vendor", { get: () => "Apple Computer, Inc." }));
    page.setDefaultTimeout(5000);
    await page.goto(base + "/#p=note.list");
    await page.locator(".nt-row", { hasText: "Enter" }).tap();
    await page.locator(".nt-doc").tap();
    await page.locator(block).evaluate((el, offset) => {
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let left = offset, node = text.nextNode();
      while (node && left > node.data.length) { left -= node.data.length; node = text.nextNode(); }
      getSelection().collapse(node, left);
    }, at);
    await page.waitForTimeout(100);
    const blocks = await page.locator(".nt-doc > *").count();
    await page.keyboard.press("Enter");
    await page.waitForFunction((count) => document.querySelectorAll(".nt-doc > *").length === count, blocks + 1);

    const saved = () => readFileSync(file, "utf8").slice(head.length).trim();
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && saved() !== after.trim()) await page.waitForTimeout(100);
    assert.equal(saved(), after.trim(), "the file has every word");

    // Nothing the phone put in a block is left there: one place for words in each.
    const drawn = await page.locator(".nt-item, .nt-callout").evaluateAll((all) => all.map((el) => el.querySelectorAll(".nt-item-text, .nt-callout-body").length));
    assert.deepEqual(drawn, drawn.map(() => 1), "each block has one place for its words");
  });
}
