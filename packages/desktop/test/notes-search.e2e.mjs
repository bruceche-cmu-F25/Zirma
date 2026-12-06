/** ⌘K finds notes best first: the page named by the words before pages that only mention them, however many those
 * are and whenever they were written; and a question none of the notes has every word of goes to the assistant.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): ⌘K ranks the page named by the words first`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-search");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base } = await serve({ modules: [notes] });
    // Forty pages that mention the word, read in before the page named by it.
    mkdirSync(join(root, "Area"), { recursive: true });
    for (let i = 0; i < 40; i++) writeFileSync(join(root, "Area", `Note ${i}.md`), `A line about coffee, number ${i}.\n`);
    mkdirSync(join(root, "Zzz"), { recursive: true });
    writeFileSync(join(root, "Zzz", "Coffee brewing.md"), "My main page.\n");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list`);
    await page.locator(".nt-side").waitFor();
    const palette = page.getByRole("dialog", { name: locale === "en" ? "Search" : "搜索" });

    await page.keyboard.press("Meta+k");
    await palette.getByRole("combobox").fill("coffee");
    const first = palette.locator('[data-kind="note"] .pal-label').first();
    await first.waitFor();
    assert.equal(await first.innerText(), "Coffee brewing");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => new URLSearchParams(location.hash.slice(1)).get("item") === "Zzz/Coffee brewing");

    // A question with a word no note has: no note is offered, so Enter asks the assistant.
    await page.keyboard.press("Meta+k");
    await palette.getByRole("combobox").fill("coffee kyoto weekend");
    await palette.locator('[data-kind="ask"]').waitFor();
    await page.waitForTimeout(400);
    assert.equal(await palette.locator('[data-kind="note"]').count(), 0);
  });
}
