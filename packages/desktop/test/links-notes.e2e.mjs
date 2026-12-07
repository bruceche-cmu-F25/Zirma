/** Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build (SHOTS=<dir> to keep screenshots).
 * docs/design/links-notes.md LN1: links saved in Links, put in a note page from its list (「从链接里选」: a web page as
 * its card, a video as its cover, each on a line of its own), and a link kept as a note from its card in Links (a new
 * page holding it, opened, asking once at its top whether Zirma should write it up). No site is reached. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, recordPage, saveClip } from "@zirma/module-links";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const ARTICLE = "https://example.com/what-is-rag", VIDEO = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const WORDS = {
  en: { filter: "saved", title: "From Links", find: "lecture", chosen: "2 chosen", put: "Put in", keep: "Keep as a note", ask: "Have Zirma make notes of it?" },
  zh: { filter: "从链接", title: "从链接里选", find: "lecture", chosen: "选了 2 条", put: "放进来", keep: "记成笔记", ask: "要 Zirma 记成笔记吗？" },
};

for (const [locale, width] of [["en", 1180], ["zh", 390]]) {
  test(`Links into notes (${locale}, ${width}px): saved links put in a page; a link kept as a note`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "links-notes");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root, readCard: async () => ({ title: "A page" }) });
    const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
    const { home, base } = await serve({ modules: [notes, links] });
    const w = WORDS[locale];
    const save = (url, title) => { const made = saveClip(home.world, { url }); assert.ok(!("error" in made), made.error); recordPage(home.world, made.clip.id, { title }); return made.clip.id; };
    save(ARTICLE, "What is RAG");
    save(VIDEO, "Lecture 1: Introduction");
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "Reading.md"), "Start.\n");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const file = (name) => readFileSync(join(root, `${name}.md`), "utf8");
    const shots = process.env.SHOTS;

    const phone = width < 600;
    const context = await browser.newContext({ viewport: { width, height: 820 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
    await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const broke = [];
    page.on("pageerror", (error) => broke.push(error.message));

    // In a note: the list has 「从链接里选」; it lists the saved links, the latest first, and finds by title.
    await page.goto(`${base}/#p=note.list&item=Reading`);
    await page.locator(".nt-doc").getByText("Start.", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("/");
    await page.locator(".nt-slash").waitFor();
    await page.keyboard.type(w.filter);
    await page.waitForFunction(() => document.querySelectorAll(".nt-slash [role=option]").length === 1);
    await page.keyboard.press("Enter");
    const pick = page.locator(".nt-linkpick");
    await pick.waitFor();
    const rows = pick.locator("[role=option]");
    assert.deepEqual(await pick.locator(".nt-linkpick-title").allInnerTexts(), ["Lecture 1: Introduction", "What is RAG"]);
    const box = await pick.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1, "the card is inside the window");
    await pick.locator("input").fill(w.find);
    assert.deepEqual(await pick.locator(".nt-linkpick-title").allInnerTexts(), ["Lecture 1: Introduction"]);
    await pick.locator("input").fill("");
    // Both chosen, the article first: they go in in that order, each on a line of its own.
    await rows.filter({ hasText: "What is RAG" }).locator("button").click();
    await rows.filter({ hasText: "Lecture 1" }).locator("button").click();
    await pick.getByText(w.chosen).waitFor();
    if (shots) await page.screenshot({ path: join(shots, `links-notes-pick-${locale}-${width}.png`) });
    await pick.getByRole("button", { name: w.put }).click();
    await pick.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.querySelectorAll(".nt-doc .nt-card, .nt-doc .nt-video").length >= 2).catch(() => {});
    await page.waitForTimeout(1200);
    assert.equal(file("Reading"), `Start.\n\n${ARTICLE}\n\n![](${VIDEO})\n`);

    // In Links: an open link's card keeps it as a note: a new page holding it, opened, asking whether Zirma should.
    await page.goto(`${base}/#p=link.list`);
    await page.locator("main").getByText("What is RAG", { exact: true }).first().click();
    const keep = page.locator(".lk-popcard").getByRole("button", { name: w.keep, exact: true });
    await keep.waitFor();
    if (shots) { await page.waitForTimeout(500); await page.screenshot({ path: join(shots, `links-notes-card-${locale}-${width}.png`) }); }
    await keep.click();
    await page.waitForFunction(() => { const hash = new URLSearchParams(location.hash.slice(1)); return hash.get("p") === "note.list" && hash.get("item") === "What is RAG"; });
    const asked = page.locator(".nt-tidy[data-kind=keep]");
    await asked.waitFor();
    assert.equal(await asked.locator(".nt-tidy-said").innerText(), w.ask);
    assert.match(file("What is RAG"), new RegExp(`^---\\ncreated: \\d{4}-\\d{2}-\\d{2}\\n---\\n${ARTICLE.replaceAll(".", "\\.")}\\n$`));
    if (shots) await page.screenshot({ path: join(shots, `links-notes-kept-${locale}-${width}.png`) });
    assert.deepEqual(broke, []);
  });
}
