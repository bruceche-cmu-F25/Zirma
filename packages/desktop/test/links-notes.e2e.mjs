/** Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build (SHOTS=<dir> to keep screenshots).
 * docs/design/links-notes.md LN1, as Bruce asked for it on 2026-12-07 (「在 notes 里加，从 links import」): links saved
 * in Links brought into the notes from the notes. 「从链接导入」 on the notes' home and in their side makes each chosen
 * link a page of its own (a web page's asks whether Zirma should make notes of it); 「从链接里选」 on an empty page and
 * in the + list puts links in the page, a web page as its card and a video as its cover. No site is reached. */
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, recordPage, saveClip } from "@zirma/module-links";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const ARTICLE = "https://example.com/what-is-rag", VIDEO = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const WORDS = {
  en: { import: "Import from Links", choose: "From Links", filter: "saved", find: "lecture", chosen: "2 chosen", put: "Put in", brought: "2 pages brought in", ask: "Have Zirma make notes of it?" },
  zh: { import: "从链接导入", choose: "从链接里选", filter: "从链接", find: "lecture", chosen: "选了 2 条", put: "放进来", brought: "放进来了 2 页", ask: "要 Zirma 记成笔记吗？" },
};
const body = (text) => new RegExp(`^---\\ncreated: \\d{4}-\\d{2}-\\d{2}\\n---\\n${text.replace(/[.?()[\]]/g, "\\$&")}\\n$`);

for (const [locale, width] of [["en", 1180], ["zh", 390]]) {
  test(`Links into notes (${locale}, ${width}px): imported as pages from the notes, or put in a page`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "links-notes");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root, readCard: async () => ({ title: "A page" }) });
    const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
    const { home, base } = await serve({ modules: [notes, links] });
    const w = WORDS[locale];
    const save = (url, title) => { const made = saveClip(home.world, { url }); assert.ok(!("error" in made), made.error); recordPage(home.world, made.clip.id, { title }); };
    save(ARTICLE, "What is RAG");
    save(VIDEO, "Lecture 1: Introduction");
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "Reading.md"), "Start.\n");
    writeFileSync(join(root, "Empty.md"), "");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const file = (name) => readFileSync(join(root, `${name}.md`), "utf8");
    // A page's file name is its title made safe for a file (a colon goes).
    const fileStarting = (start) => readFileSync(join(root, readdirSync(root).find((one) => one.startsWith(start) && one.endsWith(".md"))), "utf8");
    const shots = process.env.SHOTS;

    const phone = width < 600;
    const context = await browser.newContext({ viewport: { width, height: 820 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
    await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const broke = [];
    page.on("pageerror", (error) => broke.push(error.message));
    const shot = async (name) => { if (shots) { await page.waitForTimeout(300); await page.screenshot({ path: join(shots, `links-notes-${name}-${locale}-${width}.png`) }); } };
    const pick = page.locator(".nt-linkpick");
    const choose = async (...titles) => {
      await pick.waitFor();
      for (const title of titles) await pick.locator("[role=option]", { hasText: title }).locator("button").click();
    };

    // On the notes' home, plainly: 「从链接导入」. Both chosen: a page each, said; the web page's asks to be written up.
    await page.goto(`${base}/#p=note.list`);
    const importButton = page.locator(".nt-recent-head").getByRole("button", { name: w.import });
    await importButton.waitFor();
    if (!phone) await page.locator(".nt-side").getByRole("button", { name: w.import }).waitFor();
    await shot("home");
    await importButton.click();
    await choose("What is RAG", "Lecture 1");
    assert.deepEqual(await pick.locator(".nt-linkpick-title").allInnerTexts(), ["Lecture 1: Introduction", "What is RAG"], "the latest first");
    const box = await pick.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1, "the card is inside the window");
    await pick.getByText(w.chosen).waitFor();
    await shot("import");
    await pick.getByRole("button", { name: w.put }).click();
    await page.locator(".tell span", { hasText: w.brought }).waitFor();
    assert.match(file("What is RAG"), body(ARTICLE));
    assert.match(fileStarting("Lecture 1"), body(`![](${VIDEO})`));
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent("What is RAG")}`);
    await page.locator(".nt-tidy[data-kind=keep] .nt-tidy-said", { hasText: w.ask }).waitFor();
    await shot("imported");

    // On an empty page, beside 「选文件」: 「从链接里选」 puts the link in this page, which asks the same.
    await page.goto(`${base}/#p=note.list&item=Empty`);
    await page.locator(".nt-start").getByRole("button", { name: w.choose }).click();
    await choose("What is RAG");
    await pick.getByRole("button", { name: w.put }).click();
    await page.locator(".nt-tidy[data-kind=keep] .nt-tidy-said", { hasText: w.ask }).waitFor();
    await page.waitForTimeout(1200);
    assert.equal(file("Empty"), `${ARTICLE}\n`);

    // In a page with words, the + list has it too: found by title, both put in, one to a line.
    await page.goto(`${base}/#p=note.list&item=Reading`);
    await page.locator(".nt-doc").getByText("Start.", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("/");
    await page.locator(".nt-slash").waitFor();
    await page.keyboard.type(w.filter);
    await page.waitForFunction(() => document.querySelectorAll(".nt-slash [role=option]").length === 1);
    await page.keyboard.press("Enter");
    await pick.waitFor();
    await pick.locator("input").fill(w.find);
    assert.deepEqual(await pick.locator(".nt-linkpick-title").allInnerTexts(), ["Lecture 1: Introduction"]);
    await pick.locator("input").fill("");
    await choose("What is RAG", "Lecture 1");
    await pick.getByRole("button", { name: w.put }).click();
    await pick.waitFor({ state: "detached" });
    await page.waitForTimeout(1200);
    assert.equal(file("Reading"), `Start.\n\n${ARTICLE}\n\n![](${VIDEO})\n`);
    assert.deepEqual(broke, []);
  });
}
