/** A note's ··· menu, and the menus it opens (its icon, where to move it), shut on a press anywhere outside them or on
 * Escape, not only on a second press of ···; pressing ··· while it is open still shuts it. Run with Chrome installed
 * and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

for (const [locale, width] of [["zh", 390], ["en", 1100]]) {
  test(`Notes (${locale}, ${width}px): the page's ··· menu shuts on a press outside it`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-menu-away");
    const root = join(dataDir, "Notes");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root })] });
    await op("note.create", { title: "Progress" });
    appendFileSync(join(root, "Progress.md"), "\nharder better faster stronger\n\nJust do it\n");
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const touch = width < 500;
    const page = await browser.newPage({ viewport: { width, height: 740 }, isMobile: touch, hasTouch: touch, locale });
    page.setDefaultTimeout(5000);
    const press = (locator) => touch ? locator.tap() : locator.click();
    // The words' first letters: on a phone the menu covers the middle of the line.
    const pressStart = (locator) => touch ? locator.tap({ position: { x: 4, y: 8 } }) : locator.click({ position: { x: 4, y: 8 } });
    await page.goto(base + "/#p=note.list");
    await press(page.locator(".nt-row", { hasText: "Progress" }));
    const more = page.locator(".nt-menu-wrap > .nt-ib");
    const menu = page.locator(".nt-menu-wrap > .nt-menu");
    const words = page.locator(".nt-doc p", { hasText: "Just do it" });

    // A press on the page's words shuts it.
    await press(more);
    await menu.waitFor();
    await pressStart(words);
    await menu.waitFor({ state: "detached" });
    assert.equal(await more.getAttribute("aria-expanded"), "false");

    // A press on ··· while it is open shuts it (it does not shut and open again).
    await press(more);
    await menu.waitFor();
    await press(more);
    await menu.waitFor({ state: "detached" });

    // Escape shuts it.
    await press(more);
    await menu.waitFor();
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });

    // A press inside it does what the item says: the icon menu opens in its place, and a press outside shuts that too.
    await press(more);
    await press(page.getByRole("menuitem", { name: locale === "zh" ? /图标/ : /icon/i }));
    const icons = page.locator(".nt-menu.nt-icons");
    await icons.waitFor();
    await pressStart(page.locator(".nt-doc p", { hasText: "harder" }));
    await icons.waitFor({ state: "detached" });

    // So does the box to pick where to move it.
    await press(more);
    await press(page.getByRole("menuitem", { name: locale === "zh" ? /移到/ : /move/i }));
    const moving = page.locator(".nt-menu.nt-move");
    await moving.waitFor();
    await pressStart(words);
    await moving.waitFor({ state: "detached" });
  });
}
