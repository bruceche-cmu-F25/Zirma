/** A link in a page to an address a page may not open (`javascript:`, `data:`) is shown as its source and never opens;
 * a web link beside it still does. Pages are written by Zirma too, from what it read on the web, so such a link can
 * come from a page it read. Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const LINE = "see [the site](https://example.com/) and [click me](javascript:alert(document.domain)) or [this](data:text/html,hi) here";

for (const [locale, width] of [["zh", 390], ["en", 1100]]) {
  test(`Notes (${locale}, ${width}px): a script link is its source and never opens; a web link opens`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-link-schemes");
    const root = join(dataDir, "Notes");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root })] });
    await op("note.create", { title: "Links" });
    const file = join(root, "Links.md");
    appendFileSync(file, `\n${LINE}\n`);
    const before = readFileSync(file, "utf8");
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const touch = width < 500;
    const page = await browser.newPage({ viewport: { width, height: 740 }, isMobile: touch, hasTouch: touch, locale });
    page.setDefaultTimeout(5000);
    // What the page asks the browser to open, in place of opening it.
    await page.addInitScript(() => {
      window.__opened = [];
      window.open = (url) => { window.__opened.push(String(url)); return null; };
    });
    await page.goto(base + "/#p=note.list");
    const row = page.locator(".nt-row", { hasText: "Links" });
    if (touch) await row.tap(); else await row.click();
    await page.locator(".nt-doc p", { hasText: "see" }).waitFor();

    assert.equal(await page.locator(".nt-doc a[href^='javascript' i], .nt-doc a[href^='data' i]").count(), 0, "no link to a script or a data address");
    assert.equal(await page.locator(".nt-doc a.nt-link[href='https://example.com/']").count(), 1, "the web link is a link");
    const script = page.locator(".nt-doc .nt-atom", { hasText: "javascript:alert(document.domain)" });
    assert.equal(await script.count(), 1, "the script link is shown as its source");

    if (touch) await script.tap(); else await script.click();
    const web = page.locator(".nt-doc a.nt-link[href='https://example.com/']");
    if (touch) await web.tap(); else await web.click();
    assert.deepEqual(await page.evaluate(() => window.__opened), ["https://example.com/"], "only the web link opened");

    // Words do not run into each other at this width: each piece's boxes, one per line it wraps onto.
    const pieces = await page.locator(".nt-doc p", { hasText: "see" }).locator("a, .nt-atom").evaluateAll((els) => els.map((el) =>
      [...el.getClientRects()].map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }))));
    for (const [i, one] of pieces.entries()) for (const other of pieces.slice(i + 1)) for (const a of one) for (const b of other) {
      const overlap = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      assert.ok(!overlap, `pieces ${JSON.stringify(a)} and ${JSON.stringify(b)} overlap`);
    }
    assert.equal(readFileSync(file, "utf8"), before, "the file is as it was");
  });
}
