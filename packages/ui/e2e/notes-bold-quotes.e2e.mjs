/** Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build: node packages/desktop/test/notes-bold-quotes.e2e.mjs
 * (SHOTS=<dir> to keep screenshots). docs/design/notes-seams.md §3.3 (M1): a word in quotes made bold in a note is
 * saved, and the page opened again shows it bold. In Chinese, bold beside the quotes is written inside them
 * (`这是“**重点**”吗`), the way every reader gets it right; in English, with spaces around, it is written as it is.
 * §9 item 3 (M2): the same bold written by another app or by Zirma outside the quotes (`这是**“重点”**吗`) shows bold
 * too, and stays as written while the user changes the line beside it. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const CASES = {
  zh: { title: "引号", line: "这是“重点”吗，还有（注意）这里", picks: [["“重点”", "重点"], ["（注意）", "注意"]], file: "这是“**重点**”吗，还有（**注意**）这里" },
  en: { title: "Quotes", line: "He said “this” twice, then (that) once", picks: [["“this”", "“this”"], ["(that)", "(that)"]], file: "He said **“this”** twice, then **(that)** once" },
};

for (const locale of ["zh", "en"]) {
  test(`Notes (${locale}): a word in quotes made bold is saved, and shows bold when the page is opened again`, async (t) => {
    const { line, picks, file, title } = CASES[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-bold-quotes");
    const root = join(dataDir, "Notes");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root })] });
    const made = await op("note.create", { title, parent: null });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-bold-quotes-${locale}-${name}.png`) }); };

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    const address = `${base}/#p=note.list&item=${encodeURIComponent(made.id)}`;
    await page.goto(address);
    await page.waitForFunction((title) => document.querySelector(".nt-title")?.value === title, title);
    const doc = page.locator(".nt-doc");
    await doc.click();
    await page.keyboard.type(line);
    // Each word with its quotes or brackets selected, as a user drags over them, and made bold.
    for (const [picked] of picks) {
      await doc.evaluate((node, picked) => {
        // Where the words are, across the text nodes the bold before them split the line into.
        const texts = [];
        const walker = document.createTreeWalker(node.querySelector("p"), NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) texts.push(text);
        const place = (offset) => {
          for (const text of texts) {
            if (offset <= text.length) return [text, offset];
            offset -= text.length;
          }
          throw new Error(`no ${picked} in the line`);
        };
        const at = texts.map((text) => text.data).join("").indexOf(picked);
        const range = document.createRange();
        range.setStart(...place(at));
        range.setEnd(...place(at + picked.length));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      }, picked);
      await page.keyboard.press("ControlOrMeta+b");
    }
    assert.deepEqual(await doc.locator("strong").allTextContents(), picks.map(([picked]) => picked), "bold as the user chose it");
    await shot(page, "typed");

    const path = join(root, `${made.id}.md`);
    const deadline = Date.now() + 5000;
    while (!readFileSync(path, "utf8").includes(file) && Date.now() < deadline) await setTimeout(50);
    assert.equal(readFileSync(path, "utf8").split("\n---\n\n").at(-1).trim(), file, "saved, below the page's properties");
    assert.equal(await page.locator(".nt-save-failed, [data-save=\"failed\"]").count(), 0);

    // Opened again, wide and narrow: the words are bold.
    for (const width of [1180, 390]) {
      await page.setViewportSize({ width, height: 790 });
      await page.goto("about:blank");
      await page.goto(address);
      await doc.locator("strong").first().waitFor();
      assert.equal(await doc.locator("p").first().textContent(), line, `${width}: the same words`);
      assert.deepEqual(await doc.locator("strong").allTextContents(), picks.map(([, shown]) => shown), `${width}: bold after opening again`);
      await shot(page, `reopened-${width}`);
    }
  });
}

for (const locale of ["zh", "en"]) {
  test(`Notes (${locale}): bold written outside quotes or before a colon by another app shows bold, and stays as written beside an edit`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-bold-read");
    const root = join(dataDir, "Notes");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root })] });
    const made = await op("note.create", { title: locale === "zh" ? "别处写的" : "Written elsewhere", parent: null });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const path = join(root, `${made.id}.md`);
    const written = "这是**“重点”**吗，他说**（注意）**然后\n\n**今天：**内容\n\n";
    writeFileSync(path, `${written}第三段\n`);
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-bold-read-${locale}-${name}.png`) }); };
    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    const address = `${base}/#p=note.list&item=${encodeURIComponent(made.id)}`;
    const doc = page.locator(".nt-doc");

    for (const width of [1180, 320]) {
      await page.setViewportSize({ width, height: 790 });
      await page.goto("about:blank");
      await page.goto(address);
      await doc.locator("p", { hasText: "第三段" }).waitFor();
      assert.deepEqual(await doc.locator("strong").allTextContents(), ["“重点”", "（注意）", "今天："], `${width}: bold as meant`);
      assert.ok(!(await doc.textContent()).includes("*"), `${width}: no stars among the words`);
      await shot(page, `${width}`);
    }

    // The user adds to the third line; the two lines above stay as they were written.
    await doc.locator("p", { hasText: "第三段" }).click();
    await page.keyboard.press("End");
    await page.keyboard.type("改了");
    const deadline = Date.now() + 5000;
    while (!readFileSync(path, "utf8").includes("第三段改了") && Date.now() < deadline) await setTimeout(50);
    assert.equal(readFileSync(path, "utf8"), `${written}第三段改了\n`);
    assert.equal(await page.locator(".nt-save-failed, [data-save=\"failed\"]").count(), 0);
  });
}
