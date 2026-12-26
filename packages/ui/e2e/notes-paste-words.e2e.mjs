/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-paste-words.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). Pasting with Shift held (⇧⌘V) puts only
 * the words into a page: no formatting from the page they were copied on, nothing read as Markdown, no link made of the
 * words picked. They are still only words when the page is opened again. Pasting without Shift is as it was. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const RICH = {
  "text/html": '<h2>Plan</h2><p><b>Bold</b> and <a href="https://example.com/a">a link</a></p><ul><li>one</li></ul>',
  "text/plain": "Plan\nBold and a link\none",
};
const MARKDOWN = "# Not a heading\n- not an item\n**not bold**";
const HELP = { en: ["Markdown help", "Paste the words only, no formatting"], zh: ["Markdown 写法", "只贴文字，不带格式"] };

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): pasted with Shift held, only the words go in`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-paste-words");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base } = await serve({ modules: [notes] });
    mkdirSync(root, { recursive: true });
    for (const name of ["Rich", "Words", "Source"]) writeFileSync(join(root, `${name}.md`), "");
    writeFileSync(join(root, "Address.md"), "see here\n");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    const doc = page.locator(".nt-doc");
    const open = async (title) => {
      await page.goto(`${base}/#p=note.list&item=${title}`);
      await page.waitForFunction((title) => document.querySelector(".nt-title")?.value === title, title);
      await doc.click();
    };
    const paste = async (data, { shift }) => {
      if (shift) await page.keyboard.down("Shift");
      await doc.evaluate((node, data) => {
        const transfer = new DataTransfer();
        for (const [type, value] of Object.entries(data)) transfer.setData(type, value);
        node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
      }, data);
      if (shift) await page.keyboard.up("Shift");
    };
    /** The page's blocks with words in them: tag and words. */
    const blocks = () => doc.evaluate((node) => [...node.children].filter((one) => one.textContent.trim()).map((one) => [one.tagName, one.textContent]));
    const formatted = () => doc.locator("strong, a, h1, h2, h3, .nt-item, .nt-atom").count();
    const saved = async (title, want) => {
      const deadline = Date.now() + 5000;
      let text = "";
      while (Date.now() < deadline) { text = readFileSync(join(root, `${title}.md`), "utf8"); if (want.test(text)) return text; await setTimeout(50); }
      return text;
    };

    // As it was: a paste keeps its formatting.
    await open("Rich");
    await paste(RICH, { shift: false });
    await doc.locator("strong", { hasText: "Bold" }).waitFor();
    assert.equal(await saved("Rich", /- one/), "## Plan\n\n**Bold** and [a link](https://example.com/a)\n\n- one\n");

    // The same, with Shift held: three lines of words.
    await open("Words");
    await paste(RICH, { shift: true });
    assert.deepEqual(await blocks(), [["P", "Plan"], ["P", "Bold and a link"], ["P", "one"]]);
    assert.equal(await formatted(), 0);
    // The next paste without Shift has its formatting again.
    await page.keyboard.press("Enter");
    await paste(RICH, { shift: false });
    await doc.locator("strong", { hasText: "Bold" }).waitFor();

    // Markdown stays as written, also once saved and opened again, and also when it came with HTML of its own.
    await open("Source");
    await paste({ "text/plain": MARKDOWN, "text/html": MARKDOWN.split("\n").map((line) => `<div>${line}</div>`).join("") }, { shift: true });
    const words = MARKDOWN.split("\n").map((line) => ["P", line]);
    assert.deepEqual(await blocks(), words);
    await saved("Source", /not bold/);
    await open("Address");
    await open("Source");
    assert.deepEqual(await blocks(), words);

    // An address over picked words takes their place; without Shift it is put on them as a link.
    await open("Address");
    await page.keyboard.press("ControlOrMeta+a");
    await paste({ "text/plain": "https://example.com/b" }, { shift: true });
    assert.match(await saved("Address", /example/), /^https:\/\/example\.com\/b\s*$/);

    // The card on how to write says so, on a narrow window too, and its lines keep clear of each other.
    await page.setViewportSize({ width: 760, height: 700 });
    const [help, says] = HELP[locale];
    await page.locator(".nt-menu-wrap > .nt-ib").click();
    await page.getByRole("menuitem", { name: help }).click();
    const row = page.locator(".nt-help dl > div", { hasText: says });
    await row.scrollIntoViewIfNeeded();
    assert.match(await row.locator("dt").innerText(), /⇧V$/);
    const clash = await page.locator(".nt-help dl > div").evaluateAll((rows) => rows.filter((one) => {
      const [key, words] = [one.querySelector("dt code"), one.querySelector("dd")].map((part) => part.getBoundingClientRect());
      return key.right > words.left && key.left < words.right && key.bottom > words.top + 1 && key.top < words.bottom - 1;
    }).map((one) => one.textContent));
    assert.deepEqual(clash, []);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-paste-words-${locale}.png`) });
  });
}
