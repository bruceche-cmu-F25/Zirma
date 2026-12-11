/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/links-search-everywhere.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). links.md §4.10.3: a search looks through
 * every link, whatever category is open, and the field carries no "in this category" tag. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, ensureTopic, saveClip } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";

test("Links: a search inside a category still finds links in every other one", async (t) => {
  const browser = await chrome(t);
  const links = createLinksModule({ fetcher: async url => ({ url }), icons: async () => null, covers: async () => null });
  const { serve } = throwawayWorld(t, "links-search");
  const { home, base } = await serve({ modules: [links] });
  const topic = (input) => { const made = ensureTopic(home.world, input); assert.ok(!("error" in made), made.error); return made; };
  const apps = topic({ name: "Mac App" });
  const learn = topic({ name: "Learning" });
  saveClip(home.world, { url: "https://example.com/raycast", title: "Raycast launcher", topicId: apps.id });
  saveClip(home.world, { url: "https://example.com/react", title: "React docs", topicId: learn.id });
  saveClip(home.world, { url: "https://example.com/react-native", title: "React Native guide" });
  const shots = process.env.SHOTS;

  for (const locale of ["en", "zh"]) for (const width of [1180, 520]) {
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const page = await browser.newPage({ viewport: { width, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(base + "/#p=link.list");
    // Open "Mac App": from the sidebar on a wide window, from its card on a narrow one.
    const node = page.locator(".lt-node:visible .lt-name, .lc-grid :visible", { hasText: "Mac App" }).first();
    await node.click();
    await page.locator(".lk-col").getByText("Raycast launcher").waitFor();
    assert.equal(await page.locator(".lk-col").getByText("React docs").count(), 0, "the category on screen shows only its own links");

    await page.locator(".lk-field input").fill("react");
    const links = page.locator(".lk-col .lk-group").last();
    await links.getByText("React docs").waitFor();
    await links.getByText("React Native guide").waitFor();
    assert.equal(await page.locator(".lk-scope").count(), 0, "no 'in this category' tag in the field");
    assert.equal(await links.locator(".count").textContent(), "2");
    const overlaps = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".lk-field > *, .lk-col .lk-label, .lk-col li")]
        .map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
      let hits = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
      }
      return hits;
    });
    assert.equal(overlaps, 0, "nothing overlaps");
    if (shots) await page.screenshot({ path: join(shots, `links-search-${locale}-${width}.png`) });
    await page.close();
  }
});
