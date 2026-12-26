/** Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build: node packages/ui/e2e/notes-recent-fits.e2e.mjs
 * Recent, the notes' home page, with a link saved (so 「从链接导入」 stands beside the heading), in both languages, on a
 * phone and on a desktop:
 * - The heading is one word on one line: the buttons beside it never squeeze it (on a phone "Recent" was broken as
 *   "Rece / nt"); those with no room go under it, and nothing lies over anything else.
 * - A row's first words show only with room for a few of them. Beside a long name there are none: one letter of them
 *   read as a fault. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, saveClip } from "@zirma/module-links";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const LONG = "A page with a very long name that takes all the room there is in its row and leaves none for words after it";

for (const locale of ["en", "zh"]) {
  for (const width of [375, 1280]) {
    test(`Notes (${locale}, ${width}px): Recent's heading stays whole, and a row shows first words only with room for them`, async (t) => {
      const browser = await chrome(t);
      const { dataDir, serve } = throwawayWorld(t, "notes-recent-fits");
      const root = join(dataDir, "Notes");
      const notes = createNotesModule({ defaultRoot: root });
      const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
      const { home, base } = await serve({ modules: [notes, links] });
      const saved = saveClip(home.world, { url: "https://example.com/a", title: "A saved link" });
      assert.ok(!("error" in saved), saved.error);
      mkdirSync(root, { recursive: true });
      writeFileSync(join(root, "Plain.md"), "Some first words of the page.\n");
      writeFileSync(join(root, `${LONG}.md`), "Short.\n");
      indexLibrary(home.world, notes.library(home.world).library);
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 800 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      await page.goto(`${base}/#p=note.list`);
      await page.locator(".nt-recent .nt-row").first().waitFor();

      const head = await page.locator(".nt-recent-head").evaluate((row) => {
        const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
        const title = row.querySelector(".nt-title-static");
        return {
          title: box(title), lines: Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight)),
          buttons: [...row.querySelectorAll(".nt-btn")].filter((button) => button.getBoundingClientRect().width > 0).map(box),
          page: document.documentElement.clientWidth, sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      assert.equal(head.lines, 1, "the heading is on one line");
      // A phone has both buttons (the tree's New page is in the drawer); a desktop only the import.
      assert.equal(head.buttons.length, phone ? 2 : 1);
      const over = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      for (const [index, button] of head.buttons.entries()) {
        assert.ok(!over(button, head.title), "no button over the heading");
        assert.ok(button.left >= 0 && button.right <= head.page, "each button is in the page");
        for (const other of head.buttons.slice(index + 1)) assert.ok(!over(button, other), "no button over another");
      }
      assert.equal(head.sideways, 0, "nothing scrolls sideways");

      // What each row shows of its page's first words, and in how much room.
      const firsts = Object.fromEntries(await page.locator(".nt-recent .nt-row").evaluateAll((rows) => rows.map((row) => {
        const words = row.querySelector(".nt-row-first > span");
        return [row.querySelector(".nt-row-name").textContent, { shown: !!words && words.getBoundingClientRect().width > 0, room: row.querySelector(".nt-row-first").getBoundingClientRect().width }];
      })));
      assert.equal(firsts[LONG].shown, false, "no first words beside a name that takes the row");
      // A phone's rows are the name and the time alone.
      assert.equal(firsts.Plain.shown, !phone);
      for (const [name, { shown, room }] of Object.entries(firsts)) if (shown) assert.ok(room > 60, `${name}: first words only with room for a few (${room}px)`);
    });
  }
}
