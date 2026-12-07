/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/panel-hint.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). The example in Zirma's panel's empty
 * input (docs/design/notes-agent.md §3.3b #3) stays while a page is open, even as the page is written and saved, and
 * the next one shows when another page is opened; a long example stays on the input's one line, cut with an
 * ellipsis, beside a narrow panel too. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): the panel's example stays while a page is open and is kept to one line`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "panel-hint");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base } = await serve({ modules: [notes] });
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "Kafka.md"), "Partitions.\n");
    writeFileSync(join(root, "Cooking.md"), "Pasta.\n");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=Kafka`);
    await page.locator(".nt-doc").getByText("Partitions").waitFor();
    await page.keyboard.press("Meta+.");
    const field = page.locator(".zirma .composer textarea");
    await field.waitFor();
    const first = await field.getAttribute("placeholder");
    assert.ok(first, "the empty input shows an example");

    // Writing on the page (its words change, then it is saved): the example stays.
    await page.locator(".nt-doc").getByText("Partitions").click();
    await page.keyboard.press("End");
    for (const key of " and offsets") {
      await page.keyboard.type(key);
      assert.equal(await field.getAttribute("placeholder"), first, `after typing "${key}"`);
    }
    await page.waitForTimeout(1500);
    assert.equal(await field.getAttribute("placeholder"), first, "after the page is saved");

    // Another page: the next example.
    await page.goto(`${base}/#p=note.list&item=Cooking`);
    await page.locator(".nt-doc").getByText("Pasta").waitFor();
    await page.waitForFunction((first) => document.querySelector(".zirma .composer textarea")?.placeholder !== first, first);

    // One line, whatever the example's length, at a narrow width too.
    for (const width of [1180, 760]) {
      await page.setViewportSize({ width, height: 790 });
      const style = await field.evaluate((element) => {
        const placeholder = getComputedStyle(element, "::placeholder");
        return { whiteSpace: placeholder.whiteSpace, textOverflow: placeholder.textOverflow, rows: element.rows };
      });
      if (shots) await page.screenshot({ path: join(shots, `panel-hint-${locale}-${width}.png`) });
      assert.deepEqual(style, { whiteSpace: "nowrap", textOverflow: "ellipsis", rows: 1 });
    }
  });
}
