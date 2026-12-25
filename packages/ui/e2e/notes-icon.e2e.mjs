/** A page's icon, chosen twice in a row from its ··· menu: the tree in the side draws the second one, in this window
 * and in another that is open, though both choices are one change in the page's history. Run with Chrome installed and
 * ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, listHistory } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

test("Notes: a second icon chosen right after the first is drawn in the tree of every window", async (t) => {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "notes-icon");
  const root = join(dataDir, "Notes");
  const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root })] });
  await op("note.create", { title: "Progress" });
  updateSettings(home.world, { locale: "en", firstRunAt: new Date().toISOString() });

  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 740 }, locale: "en" });
    page.setDefaultTimeout(5000);
    await page.goto(base + "/#p=note.list");
    const row = page.locator(".nt-side .nt-node-main", { hasText: "Progress" });
    await row.waitFor();
    return { page, row };
  };
  const here = await open(), there = await open();
  await here.row.click();

  /** Chooses an icon by its name, and waits until each window's tree draws the shape its button has. */
  const choose = async (name) => {
    await here.page.locator(".nt-menu-wrap > .nt-ib").click();
    await here.page.getByRole("menuitem", { name: /icon/i }).click();
    const button = here.page.locator(".nt-menu.nt-icons").getByRole("menuitemradio", { name, exact: true });
    const shape = await button.locator("path").getAttribute("d");
    await button.click();
    for (const { row } of [here, there]) await row.locator(`.nt-glyph path[d="${shape}"]`).waitFor();
  };
  await choose("book");
  await choose("cup");

  assert.match(readFileSync(join(root, "Progress.md"), "utf8"), /^icon: cup$/m);
  assert.equal(listHistory(home.world, "Progress").filter((entry) => entry.kind === "edit").length, 1, "one change in the page's history");
});
