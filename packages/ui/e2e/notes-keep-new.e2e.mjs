/** Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. A page made in the notes and left untouched
 * is not kept; one Zirma was asked about is, even before Zirma has written anything in it: what is chosen on an empty
 * page goes to Zirma's input, not into the page (Bruce, 2026-12-07: a page with only a file brought in, asked to be
 * kept as a note, was gone once he left it). */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = { en: { new: "New page", untitled: "Untitled", keep: "Keep as a note" }, zh: { new: "新页面", untitled: "无标题", keep: "记成笔记" } };

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): a new page left untouched goes; one Zirma was asked about stays`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-keep-new");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base } = await serve({ modules: [notes] });
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "Elsewhere.md"), "Somewhere to go.\n");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const w = WORDS[locale];
    const pages = () => readdirSync(root).filter((name) => name.endsWith(".md")).sort();

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(8000);
    // No model here: what is asked is answered with nothing, as if Zirma had not got to it yet.
    await page.route("**/api/runs", (route) => route.request().method() === "POST" ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.continue());
    await page.goto(`${base}/#p=note.list&item=Elsewhere`);
    const newPage = page.getByRole("button", { name: w.new, exact: true }).first();
    const leave = async () => { await page.locator(".nt-side .nt-node", { hasText: "Elsewhere" }).locator(".nt-node-main").click(); await page.waitForTimeout(800); };

    // Made and left as it was: gone.
    await newPage.click();
    await page.locator(".nt-start").waitFor();
    await page.waitForTimeout(400);
    assert.ok(pages().some((name) => name.startsWith(w.untitled)));
    await leave();
    assert.deepEqual(pages(), ["Elsewhere.md"], "an untouched new page is not kept");

    // Made, and a way to start it chosen (it goes to Zirma's input): kept, though nothing is written in it yet.
    await newPage.click();
    await page.locator(".nt-start").waitFor();
    await page.locator(".nt-start").getByRole("button", { name: w.keep }).click();
    await leave();
    assert.equal(pages().filter((name) => name.startsWith(w.untitled)).length, 1, "a page Zirma was asked about is kept");
    assert.ok(existsSync(join(root, "Elsewhere.md")));
  });
}
