/** Run after npm run build:ui with Chrome installed (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep
 * screenshots). A link pasted into the field on top of Links starts with no category, whatever category's page is
 * open or the last link went to (links.md §4.10.7): with auto-file on the field says Zirma will file it, and it waits
 * for Zirma; one picked in the field is kept there, and the next paste starts from none again; a pick can be cleared.
 * Each save says where the link went. In zh and en, wide and at a phone's width. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { listAreas, updateSettings } from "@zirma/core";
import { createLinksModule, ensureTopic, setAutoFile } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: { auto: "自动分类", none: "不归类", kept: "收下了 ·", save: "保存链接" },
  en: { auto: "Auto-file", none: "No category", kept: "Kept ·", save: "Save link" },
};

test("Links: a pasted link starts with no category, on any category's page and after any save", async (t) => {
  const browser = await chrome(t);
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const { serve } = throwawayWorld(t, "links-paste-category");
  const { home, base } = await serve({ modules: [links] });
  const w = home.world;
  const fitness = ensureTopic(w, { name: "健身", area: listAreas(w)[0].id });
  assert.ok(!("error" in fitness));
  const row = (url) => w.db.prepare("SELECT topic_id, filed_by, file_queue FROM link_items WHERE url = ?").get(url);
  const shots = process.env.SHOTS;
  let n = 0;

  for (const locale of ["zh", "en"]) {
    for (const width of [1180, 390]) {
      const say = WORDS[locale];
      updateSettings(w, { locale, firstRunAt: new Date().toISOString() });
      setAutoFile(w, true);
      const page = await browser.newPage({ viewport: { width, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: width < 500, isMobile: width < 500 });
      page.setDefaultTimeout(5000);
      // 健身 is the page open, kept from an earlier visit.
      await page.addInitScript((id) => { try { localStorage.setItem("zirma.links.node", JSON.stringify(id)); } catch { /* fresh */ } }, fitness.id);
      await page.goto(base + "/#p=link.list");
      const field = page.locator(".lk-field input");
      const pill = page.locator(".lk-field .add-pill");
      const save = page.locator(".lk-field .add-go");
      const tell = (text) => page.locator(".tell", { hasText: text }).first();
      const paste = async (url) => { await field.fill(url); await pill.waitFor(); };
      const pillText = async () => (await pill.locator(".add-pill-text").textContent()).trim();

      // 1. On 健身's page, with auto-file on: none, said as Zirma's to file; kept waiting for Zirma.
      const first = `https://example.com/${locale}-${width}-${++n}`;
      await paste(first);
      assert.equal(await pillText(), say.auto, "auto-file on: the pill says Zirma will file it");
      assert.equal(await pill.getAttribute("data-set"), null, "nothing is chosen");
      if (shots) await page.screenshot({ path: join(shots, `paste-${locale}-${width}-auto.png`) });
      await save.click();
      await tell(`${say.kept} ${say.auto}`).waitFor();
      assert.deepEqual({ ...row(first) }, { topic_id: null, filed_by: null, file_queue: 1 }, "kept with no category, waiting for auto-file");

      // 2. 健身 picked in the field: kept there; the next paste starts from none again.
      const second = `https://example.com/${locale}-${width}-${++n}`;
      await paste(second);
      await pill.locator(".choice-trigger").click();
      await page.getByRole("option", { name: /健身/ }).click();
      assert.equal(await pillText(), "健身");
      await save.click();
      await tell(`${say.kept} `).filter({ hasText: "健身" }).waitFor();
      assert.equal(row(second).topic_id, fitness.id, "kept under the category picked");
      assert.equal(row(second).filed_by, "user");
      await paste(`https://example.com/${locale}-${width}-${++n}`);
      assert.equal(await pillText(), say.auto, "the next paste does not keep the last category");

      // 3. A pick can be taken back: clearing it is none, not the open page's category.
      await pill.locator(".choice-trigger").click();
      await page.getByRole("option", { name: /健身/ }).click();
      await pill.locator(".add-pill-clear").click();
      assert.equal(await pillText(), say.auto, "cleared, it is none again");
      const third = await field.inputValue();
      await save.click();
      await tell(`${say.kept} ${say.auto}`).nth(0).waitFor();
      await page.waitForFunction(() => !document.querySelector(".lk-field input")?.value);
      assert.equal(row(third).topic_id, null, "a cleared pick keeps it under no category");

      // 4. Auto-file off: none is plainly none.
      setAutoFile(w, false);
      await page.reload();
      await paste(`https://example.com/${locale}-${width}-${++n}`);
      assert.equal(await pillText(), say.none);
      if (shots) await page.screenshot({ path: join(shots, `paste-${locale}-${width}-off.png`) });
      await page.close();
    }
  }
});
