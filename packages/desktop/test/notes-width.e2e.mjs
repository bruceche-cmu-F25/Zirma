/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-width.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). The path, buttons and title of a note span
 * the page; its words keep a reading width, dragged by the bar on their right edge, kept on this device, reset by a
 * double-click. Narrow, the words take the page and the bar is gone. */
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

const WORDS = "A line of words long enough to reach the right edge of the column it is in, and then some more words after that so it wraps. ".repeat(4);

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): the head spans the page, the words keep the width the bar beside them sets`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-width-test-"));
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const home = openHome({ dataDir, modules: [notes], engine: { submit: async () => assert.fail("Unexpected engine call") } });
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
    const made = await fetch(`${base}/api/ops/note.create`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "seed-1", input: { title: "Wide" } }) }).then((response) => response.json());
    assert.ok(made.result?.id, JSON.stringify(made));
    // A page is a Markdown file: its words are written there, as an editor elsewhere would.
    assert.deepEqual(readdirSync(root).filter((name) => name.endsWith(".md")), ["Wide.md"]);
    appendFileSync(join(root, "Wide.md"), `\n${WORDS}\n\n${WORDS}\n`);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;

    const page = await browser.newPage({ viewport: { width: 1500, height: 820 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(base + "/#p=note.list");
    await page.locator(".side-host .nt-in-app .nt-node-main", { hasText: "Wide" }).click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "Wide");
    await page.locator(".nt-doc p", { hasText: "A line of words" }).first().waitFor();
    const box = (selector) => page.locator(selector).first().boundingBox();
    const text = () => box(".nt-text").then((one) => Math.round(one.width));

    // The head and the bar above it reach the page's right edge; the words stop at the normal reading width.
    const [wrap, title, more] = await Promise.all([box(".nt-doc-wrap"), box(".nt-title"), page.getByRole("button", { name: locale === "en" ? "More" : "更多" }).boundingBox()]);
    assert.equal(await text(), 680);
    assert.ok(title.width > 680 + 200, `the title spans the page (${title.width})`);
    assert.ok(more.x + more.width > wrap.x + wrap.width - 60, "⋯ at the page's right edge");
    if (shots) await page.screenshot({ path: join(shots, `notes-width-${locale}-normal.png`) });

    // Dragged wider, the words follow and the width is kept on this device.
    const bar = page.getByRole("separator", { name: locale === "en" ? "Text width" : "正文宽度" });
    const grip = await bar.boundingBox();
    const y = grip.y + 120;
    await page.mouse.move(grip.x + grip.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2 + 120, y, { steps: 6 });
    await page.mouse.move(grip.x + grip.width / 2 + 200, y, { steps: 6 });
    await page.mouse.up();
    assert.equal(await text(), 880);
    if (shots) await page.screenshot({ path: join(shots, `notes-width-${locale}-wide.png`) });
    await page.reload();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "Wide");
    assert.equal(await text(), 880, "kept after a reload");

    // The keys move it too; a double-click puts it back.
    await bar.focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal(await text(), 864);
    await bar.dblclick();
    assert.equal(await text(), 680);

    // Wider than the page: the words take what there is, and a drag starts from there, not from the width chosen.
    await bar.focus();
    await page.keyboard.press("End");
    const all = await text();
    assert.ok(all < 1600 && all > 680, `as wide as the page allows (${all})`);
    await page.keyboard.press("ArrowLeft");
    assert.equal(await text(), all - 16);

    // Narrow (under 720 the page lays out as on a phone): no bar, the words take the page, the head does not overlap.
    await page.setViewportSize({ width: 600, height: 820 });
    await page.waitForTimeout(150);
    assert.equal(await bar.isVisible(), false);
    const [narrowWrap, narrowText, narrowTitle, top] = await Promise.all([box(".nt-doc-wrap"), box(".nt-text"), box(".nt-title"), box(".nt-top-in")]);
    assert.ok(Math.abs(narrowWrap.width - 40 - narrowText.width) <= 1, "the words take the page");
    assert.ok(top.y + top.height <= narrowTitle.y, "the bar above sits above the title");
    if (shots) await page.screenshot({ path: join(shots, `notes-width-${locale}-narrow.png`) });
  });
}
