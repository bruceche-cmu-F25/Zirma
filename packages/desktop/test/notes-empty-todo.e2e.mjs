/** A to-do just made, with nothing typed in it yet, does not stop the page being saved (it used to: "this page was not
 * saved: it would read back differently", and nothing else on the page was saved either until it had words). Run with
 * Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

for (const [locale, width] of [["zh", 390], ["en", 1100]]) {
  test(`Notes (${locale}, ${width}px): a page with an empty to-do is saved`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-empty-todo");
    const root = join(dataDir, "Notes");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root })] });
    await op("note.create", { title: "Progress" });
    const file = join(root, "Progress.md");
    appendFileSync(file, "\nharder better faster stronger\n\nJust do it\n\n\n学习list\n");
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const touch = width < 500;
    const page = await browser.newPage({ viewport: { width, height: 740 }, isMobile: touch, hasTouch: touch, locale });
    page.setDefaultTimeout(5000);
    await page.goto(base + "/#p=note.list");
    const row = page.locator(".nt-row", { hasText: "Progress" });
    if (touch) await row.tap(); else await row.click();
    const last = page.locator(".nt-doc p", { hasText: "学习list" });
    if (touch) await last.tap(); else await last.click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    // `[] ` makes the line a to-do, as the to-do button does; nothing is typed after it.
    await page.keyboard.type("[] ");
    await page.locator(".nt-item.nt-task").waitFor();
    // Words written elsewhere on the page while the to-do is still empty are saved too.
    const first = page.locator(".nt-doc p", { hasText: "Just do it" });
    if (touch) await first.tap(); else await first.click();
    await page.keyboard.press("End");
    await page.keyboard.type("!");
    const deadline = Date.now() + 5000;
    let text = "";
    while (Date.now() < deadline) {
      text = readFileSync(file, "utf8");
      if (text.includes("Just do it!") && /学习list\n\n- \[ \] ?\n$/.test(text)) break;
      await page.waitForTimeout(100);
    }
    assert.match(text, /Just do it!/, "the other words were saved");
    assert.match(text, /学习list\n\n- \[ \] ?\n$/, "the empty to-do was saved");
    assert.equal(await page.locator(".nt-banner").count(), 0, "no 'not saved' banner");

    // Opened again, it is still an empty to-do.
    await page.reload();
    await page.locator(".nt-doc").waitFor();
    assert.equal(await page.locator(".nt-item.nt-task").count(), 1);
    assert.equal((await page.locator(".nt-item.nt-task .nt-item-text").textContent()).trim(), "");
  });
}
