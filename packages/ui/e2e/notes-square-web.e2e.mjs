/** Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build (SHOTS=<dir> to keep screenshots).
 * docs/design/notes-interaction.md §7.3: Zirma's square on a web card. Asking about the page first keeps its words as
 * a text file in the notes (Bruce, 2026-12-06: 「原文副本也存一下」), so the page as it was stays when the site changes;
 * what is said to Zirma names that copy, with the address after it. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const URL_RAG = "https://example.com/rag";
const WORDS = { en: { keep: "Keep as a note", said: (file) => `Keep as a note: [[${file}]] (from ${URL_RAG})` }, zh: { keep: "记成笔记", said: (file) => `记成笔记：[[${file}]]（原网页 ${URL_RAG}）` } };

for (const [locale, width] of [["en", 1180], ["zh", 390]]) {
  test(`Notes (${locale}, ${width}px): asking about a web card keeps a copy of its words and names that copy`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-square-web");
    const root = join(dataDir, "Notes");
    const read = [];
    const notes = createNotesModule({
      defaultRoot: root,
      readCard: async () => ({ title: "What is RAG", site: "Example" }),
      readWeb: async (url) => { read.push(url); return { url, title: "What is RAG", text: "RAG first finds the passages that matter, then writes its answer from them. When it finds the wrong ones, the answer is wrong too." }; },
    });
    const { home, base } = await serve({ modules: [notes] });
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "Reading.md"), `${URL_RAG}\n`);
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const w = WORDS[locale];

    const phone = width < 600;
    const context = await browser.newContext({ viewport: { width, height: 820 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
    await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const broke = [];
    page.on("pageerror", (error) => broke.push(error.message));
    await page.goto(`${base}/#p=note.list&item=Reading`);
    const square = page.locator(".nt-doc .nt-zq");
    await square.waitFor({ state: "attached" });
    if (phone) await square.tap(); else { await square.hover({ force: true }); await square.click(); }
    const menu = page.locator(".nt-zq-menu");
    await menu.waitFor();
    const sent = page.waitForRequest((request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/runs").then((request) => request.postDataJSON().goal);
    await menu.getByRole("menuitem", { name: w.keep }).click();
    const goal = await sent;
    assert.deepEqual(read, [URL_RAG], "the page was read once, to keep it");
    const kept = join(root, "Attachments", "What is RAG.txt");
    assert.ok(existsSync(kept), "a copy of its words is in the notes");
    assert.match(readFileSync(kept, "utf8"), /^https:\/\/example\.com\/rag\n/);
    assert.equal(goal, w.said("What is RAG.txt"));
    assert.deepEqual(broke, []);
  });
}
