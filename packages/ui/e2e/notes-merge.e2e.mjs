/** Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build (SHOTS=<dir> to keep screenshots).
 * docs/design/notes.md 4.4 #1, as settled on 2026-12-06: a page whose file changed elsewhere while it was being written
 * in. When the two changed different blocks, both are kept: what changed elsewhere comes into the editor, the page is
 * saved with both, a short line says so, and ⌘Z takes back only the user's own typing. When both changed the same
 * block, nothing is merged: the page asks, as before. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const SAID = { merged: /^(别处的改动已合进来|Merged changes made elsewhere)$/, changed: /^(这一页在别处改过|This page changed elsewhere)/ };
const PAGE = "One.\n\nTwo.\n\nThree.\n";

for (const [locale, width] of [["en", 1180], ["zh", 390]]) {
  test(`Notes (${locale}, ${width}px): changes made elsewhere to other blocks are merged in; to the same block, the page asks`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-merge");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base } = await serve({ modules: [notes] });
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "Merge.md"), PAGE);
    writeFileSync(join(root, "Clash.md"), PAGE);
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;
    const file = (name) => readFileSync(join(root, `${name}.md`), "utf8");

    const page = await browser.newPage({ viewport: { width, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(8000);
    const broke = [];
    page.on("pageerror", (error) => broke.push(error.message));
    /** The next save finds the file as another app just wrote it. */
    const elsewhere = async (name, text) => {
      let once = false;
      await page.route("**/api/notes/save", async (route) => {
        if (!once) { once = true; writeFileSync(join(root, `${name}.md`), text); }
        await route.continue();
      });
    };
    const typeAfter = async (words, typed) => {
      await page.locator(".nt-doc").getByText(words, { exact: true }).click();
      await page.keyboard.press("End");
      await page.keyboard.type(typed);
    };

    // Different blocks: the user writes in the first, another app changed the last.
    await page.goto(`${base}/#p=note.list&item=Merge`);
    await page.locator(".nt-doc").getByText("Three.", { exact: true }).waitFor();
    await elsewhere("Merge", "One.\n\nTwo.\n\nThree, changed elsewhere.\n");
    await typeAfter("One.", " Mine");
    await page.locator(".tell span").filter({ hasText: SAID.merged }).waitFor();
    await page.locator(".nt-doc").getByText("Three, changed elsewhere.", { exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector(".nt-banner"));
    await page.unroute("**/api/notes/save");
    await page.waitForTimeout(1200);
    assert.equal(file("Merge"), "One. Mine\n\nTwo.\n\nThree, changed elsewhere.\n", "both are saved");
    if (shots) await page.screenshot({ path: join(shots, `notes-merge-${locale}-${width}.png`) });
    // ⌘Z takes back the user's typing, not what came from elsewhere.
    await page.locator(".nt-doc").getByText("One. Mine", { exact: true }).click();
    for (let i = 0; i < 8 && await page.locator(".nt-doc").getByText("One. Mine", { exact: true }).count(); i++) await page.keyboard.press("ControlOrMeta+z");
    await page.locator(".nt-doc").getByText("One.", { exact: true }).waitFor();
    assert.equal(await page.locator(".nt-doc").getByText("Three, changed elsewhere.", { exact: true }).count(), 1);
    await page.waitForTimeout(1200);
    assert.equal(file("Merge"), "One.\n\nTwo.\n\nThree, changed elsewhere.\n");

    // The same block: nothing is merged, the page asks, and the file is as the other app left it.
    await page.goto(`${base}/#p=note.list&item=Clash`);
    await page.locator(".nt-doc").getByText("Two.", { exact: true }).waitFor();
    await elsewhere("Clash", "One.\n\nTwo, changed elsewhere.\n\nThree.\n");
    await typeAfter("Two.", " Mine");
    await page.locator(".nt-banner span").filter({ hasText: SAID.changed }).waitFor();
    assert.equal(file("Clash"), "One.\n\nTwo, changed elsewhere.\n\nThree.\n");
    await page.unroute("**/api/notes/save");
    // Navigation must wait on a conflict, but keeping a copy must still work.
    await page.locator(".nt-back").click();
    assert.equal(await page.locator(".nt-title").inputValue(), "Clash");
    await page.locator(".nt-banner .nt-pri").click();
    await page.waitForFunction(() => {
      const title = document.querySelector(".nt-title")?.value;
      return title && title !== "Clash";
    });
    const copy = await page.locator(".nt-title").inputValue();
    assert.match(file(copy), /Two\. Mine/);
    assert.equal(file("Clash"), "One.\n\nTwo, changed elsewhere.\n\nThree.\n");
    assert.deepEqual(broke, []);
  });
}
