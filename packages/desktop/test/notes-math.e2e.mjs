/** Math in a page is drawn (math.ts): a formula in a line, and a `$$…$$` block, shown as formulas; the file is not
 * touched by looking. A click on the block shows its source, which is edited as written and drawn again when the
 * cursor leaves. A formula wider than a phone's column scrolls inside it.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const PAGE = [
  "The margin is $\\frac{2}{\\lVert w \\rVert}$ wide.",
  "",
  "$$",
  "\\min_{w,b} \\frac{1}{2}\\lVert w \\rVert^2 \\quad \\text{s.t.}\\quad y_i(w^\\top x_i + b) \\ge 1, \\; i = 1, \\dots, n",
  "$$",
  "",
  "After.",
  "",
].join("\n");

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 390]) {
    test(`Notes (${locale}, ${width}px): math is drawn, and a formula's source is edited`, async (t) => {
      const browser = await chrome(t);
      const { dataDir, serve } = throwawayWorld(t, "notes-math");
      const root = join(dataDir, "Notes");
      const notes = createNotesModule({ defaultRoot: root });
      const { home, base } = await serve({ modules: [notes] });
      mkdirSync(root, { recursive: true });
      writeFileSync(join(root, "Margins.md"), PAGE);
      indexLibrary(home.world, notes.library(home.world).library);
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      const file = () => readFileSync(join(root, "Margins.md"), "utf8");

      const phone = width < 600;
      const page = await browser.newPage({ viewport: { width, height: phone ? 740 : 790 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
      page.setDefaultTimeout(5000);
      await page.goto(`${base}/#p=note.list&item=Margins`);
      const doc = page.locator(".nt-doc");
      await doc.locator(".nt-math-inline .katex").waitFor();
      const block = doc.locator(".nt-rawblock[data-math]");
      await block.locator(".nt-math .katex-display").waitFor();
      assert.equal(await block.locator(".nt-raw").isVisible(), false, "the source is not shown while the cursor is elsewhere");
      assert.equal(await doc.locator(".nt-math-inline").getAttribute("title"), "$\\frac{2}{\\lVert w \\rVert}$");
      // Inside the column, a wide formula scrolling in itself.
      const fits = await page.evaluate(() => {
        const math = document.querySelector(".nt-math").getBoundingClientRect();
        const column = document.querySelector(".nt-doc").getBoundingClientRect();
        return math.left >= column.left - 1 && math.right <= column.right + 1 && math.right <= innerWidth;
      });
      assert.ok(fits);
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-math-${locale}-${width}.png`) });
      await setTimeout(1000);
      assert.equal(file(), PAGE, "looking writes nothing");

      // A click on the formula: its source, with the cursor at its end; a word added to the formula's line.
      await block.locator(".nt-math").click();
      await block.locator(".nt-raw").waitFor();
      assert.match(await block.locator(".nt-raw").innerText(), /\\min_\{w,b\}/);
      // From the end of the block, back over the closing "$$" and its line break (End would stop at a wrapped line).
      for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
      await page.keyboard.type(" + c");
      await doc.getByText("After.").click();
      await block.locator(".nt-math .katex-display").waitFor();
      assert.equal(await block.locator(".nt-raw").isVisible(), false);
      for (let i = 0; i < 50 && !file().includes("\\dots, n + c\n$$"); i++) await setTimeout(100);
      assert.equal(file(), PAGE.replace("\\dots, n\n", "\\dots, n + c\n"), "only the formula's line changed");
    });
  }
}
