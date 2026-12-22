/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-undo-refused.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/refusals.md R3 (1.3 #1): a
 * change in a page's history that can no longer be taken back is said on the bottom line with why, in the user's
 * language, never passed over: the page changed there since, or the change is no longer kept. Wide and on a phone,
 * the line stays in the window. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary, savePage } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { more: "More", history: "History", undo: "Undo", changed: "The page changed there since; can’t undo this", gone: "This page is gone" },
  zh: { more: "更多", history: "历史", undo: "撤回", changed: "这一页后来又改过，撤不回了", gone: "这一页已经不在了" },
};

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 390]) {
    test(`Notes (${locale}, ${width}px): an undo the page has moved on from says why on the bottom line`, async (t) => {
      const words = WORDS[locale];
      const browser = await chrome(t);
      const { dataDir, serve } = throwawayWorld(t, "notes-undo-refused");
      const root = join(dataDir, "Notes");
      const notes = createNotesModule({ defaultRoot: root });
      const { home, base } = await serve({ modules: [notes] });
      mkdirSync(root, { recursive: true });
      writeFileSync(join(root, "Kafka.md"), "First line.\n\nSecond line.\n");
      const { library, id } = notes.library(home.world);
      indexLibrary(home.world, library);
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      // A change of the user's, and then the same line written again by another app.
      savePage(home.world, library, id, { library: id, id: "Kafka", base: library.read("Kafka").fp, text: "First line, changed.\n\nSecond line.\n" });
      writeFileSync(join(root, "Kafka.md"), "First line, changed again elsewhere.\n\nSecond line.\n");
      indexLibrary(home.world, library);

      const page = await browser.newPage({ viewport: { width, height: 760 }, locale: locale === "en" ? "en-US" : "zh-CN" });
      page.setDefaultTimeout(5000);
      await page.goto(`${base}/#p=note.list&item=Kafka`);
      await page.locator(".nt-doc").getByText("Second line.").waitFor();
      await page.getByRole("button", { name: words.more, exact: true }).first().click();
      await page.getByRole("menuitem", { name: words.history }).click();
      const undo = page.locator(".nt-history .nt-entry .nt-btn", { hasText: words.undo }).first();
      await undo.waitFor();
      const told = page.locator(".tell");

      // The lines it touched are not as it left them: refused, and said why.
      await undo.click();
      await told.getByText(words.changed).waitFor();
      assert.match(await library.read("Kafka").text, /changed again elsewhere/, "the page is as the other app left it");
      const box = await told.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, "the line is in the window");
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-undo-refused-${locale}-${width}.png`) });

      // The change is no longer kept (its texts were let go) while the list still shows it: said too, not passed over.
      home.world.db.prepare("DELETE FROM note_history WHERE page = 'Kafka'").run();
      await undo.click();
      await told.getByText(words.gone).waitFor();
    });
  }
}
