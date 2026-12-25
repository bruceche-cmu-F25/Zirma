/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/palette-links.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). ⌘K finds the saved links and their
 * categories (docs/design/links.md §4.10.3): a link opens its web page, a category the Links page at it, also from the
 * Links page while something is searched for there. The ask bar lists no links. No text runs over another. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, ensureTopic, saveClip } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { projects: "Projects", shed: "Garden shed with a rather long name of its own", week: "Cloud cover this week", chapters: "How a cloud forms, told in twelve short chapters with a long name", host: "Where to host a small site", note: "the cloud, or a box at home", section: "Links" },
  zh: { projects: "项目", shed: "花园小屋，名字起得比较长的那一个", week: "Cloud 一周云量", chapters: "Cloud 是怎么形成的，一共十二小节，名字也很长的那一篇", host: "小网站放在哪里好", note: "放 cloud 上，还是家里的机器", section: "链接" },
};

/** Texts in the palette's rows that run over the next one, or out of their row. */
const crossed = (page) => page.evaluate(() => [...document.querySelectorAll(".pal li button")].flatMap((row) => {
  const box = row.getBoundingClientRect();
  const parts = [...row.children].map((part) => part.getBoundingClientRect()).filter((part) => part.width);
  return parts.flatMap((part, index) => (part.right > box.right + 0.5 || (parts[index + 1] && part.right > parts[index + 1].left + 0.5) ? [row.textContent] : []));
}));

for (const locale of ["en", "zh"]) {
  test(`⌘K finds saved links and their categories (${locale})`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
    const { serve } = throwawayWorld(t, "palette-links");
    const { home, base } = await serve({ modules: [links] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const topic = (input) => { const made = ensureTopic(home.world, input); assert.ok(!("error" in made), made.error); return made; };
    const projects = topic({ name: w.projects });
    const shed = topic({ name: w.shed, parentId: projects.id });
    saveClip(home.world, { url: "https://example.com/host", title: w.host, note: w.note });
    saveClip(home.world, { url: "https://example.com/chapters", title: w.chapters, topicId: shed.id });
    saveClip(home.world, { url: "https://example.com/week", title: w.week, topicId: projects.id });

    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, locale: locale === "zh" ? "zh-CN" : "en-US" });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      // No web page is opened in a test: only which one would be.
      await page.addInitScript(() => { window.opened = []; window.open = (url) => { window.opened.push(url); return null; }; });
      await page.goto(`${base}/#p=core.today`);
      await page.locator(".workspace").waitFor();
      const search = async (words) => { await page.keyboard.press("ControlOrMeta+k"); await page.locator(".pal input").fill(words); };
      const rows = page.locator(".pal [data-kind=link]");

      await search("cloud");
      await rows.nth(2).waitFor();
      const found = await rows.locator(".pal-label").allInnerTexts();
      assert.deepEqual([[...found.slice(0, 2)].sort(), found[2]], [[w.chapters, w.week].sort(), w.host], "those named so, then the one with the word in its note");
      assert.ok((await page.locator(".pal .pal-head").allInnerTexts()).includes(w.section));
      assert.equal(await rows.nth(2).locator("small").textContent(), "example.com");
      assert.deepEqual(await crossed(page), []);
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `palette-links-${locale}-${width}.png`) });
      await rows.nth(2).click();
      assert.deepEqual(await page.evaluate(() => window.opened), ["https://example.com/host"]);
      assert.equal(await page.locator(".pal").count(), 0);

      // A category, from the Links page too, where a search in its own field would hide it.
      await page.goto(`${base}/#p=link.list`);
      await page.locator(".lk-field input").fill("cloud");
      await page.locator(".lk-col").getByText(w.host).waitFor();
      await search(w.projects);
      const category = page.locator(".pal [data-kind=category]").first();
      assert.equal(await category.locator(".pal-label").textContent(), w.projects);
      assert.deepEqual(await crossed(page), []);
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `palette-category-${locale}-${width}.png`) });
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelector(".lk-field input")?.value === "");
      await page.locator(".lk-col").getByText(w.week).waitFor();
      assert.equal(await page.locator(".lk-col").getByText(w.host).count(), 0, "the page is at the category");
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `palette-category-open-${locale}-${width}.png`) });

      // The ask bar is for talking to Zirma: it lists no links.
      if (width > 720) {
        await page.keyboard.press("ControlOrMeta+j");
        await page.keyboard.type("cloud");
        await page.waitForTimeout(300);
        assert.equal(await page.locator("[data-kind=link], [data-kind=category]").count(), 0);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  });
}
