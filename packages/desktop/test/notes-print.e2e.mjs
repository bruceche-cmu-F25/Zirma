/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-print.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep the PDFs). Printing a note (⌘P, the page's ⋯ menu,
 * the Mac app's File → Print; notes/print.ts): the open page alone, its name and its words as drawn (the explained
 * block, p.N), all of it however long, none of the app around it. Chrome prints it to a PDF here; its words are read
 * back with the app's own PDF reader. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";
import { readPdfPages } from "../../server/src/pdf.ts";

const WORDS = {
  en: { print: "Print / save as PDF", app: ["Recent", "New page", "Ask Zirma"] },
  zh: { print: "打印 / 存成 PDF", app: ["最近", "新页面", "问 Zirma"] },
};

// Long enough to run over a page and past the bottom of the window.
const LINES = Array.from({ length: 60 }, (_, i) => `- Point ${i + 1}: the margin is two over the norm of w [[Attachments/L20.pdf#page=2|p.2]]`);
const PAGE = ["![[L20.pdf]]", "", "## Key points", "", ...LINES, "", "> [!explain] Explained", "> Like the widest road between two fields of beans.", ""].join("\n");

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): printing prints the open note alone, all of it`, async (t) => {
    const words = WORDS[locale];
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-print-test-"));
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const home = openHome({ dataDir, modules: [notes], engine: { submit: async () => ({ reply: "" }) } });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    mkdirSync(join(root, "ML"), { recursive: true });
    writeFileSync(join(root, "ML.md"), "A course.\n");
    writeFileSync(join(root, "ML", "Lecture 20 SVM.md"), PAGE);
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(8000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent("ML/Lecture 20 SVM")}`);
    await page.locator(".nt-doc").getByText("Point 60", { exact: false }).waitFor();
    // The ⋯ menu has it.
    await page.locator(".nt-menu-wrap > .nt-ib").click();
    await page.getByRole("menuitem", { name: words.print }).waitFor();
    await page.keyboard.press("Escape");

    // Chrome prints the page as ⌘P would; the copy is laid out only while printing.
    const pdf = await page.pdf({ format: "A4" });
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `notes-print-${locale}.pdf`), pdf);
    const { pages } = await readPdfPages(new Uint8Array(pdf));
    const text = pages.join("\n");
    assert.ok(pages.length >= 2, `the whole page, over more than one sheet (${pages.length})`);
    assert.match(text, /Lecture 20 SVM/, "its name");
    assert.match(text, /Key points/);
    assert.match(text, /Point 1: the margin/);
    assert.match(text, /Point 60: the margin/, "all of it, not cut at the window");
    assert.match(text, /widest road between two fields of beans/, "the explained block");
    assert.match(text, /p\.2/, "where a line comes from");
    for (const app of words.app) assert.ok(!text.includes(app), `none of the app around it: "${app}"`);
    assert.equal(await page.locator("#nt-print").count(), 0, "the copy goes once printing is done");
  });
}
