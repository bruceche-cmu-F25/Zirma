/** Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build: node packages/ui/e2e/links-recent-count.e2e.mjs
 * 「刚收的」 on the Links overview (docs/design/links.md: at most five, the newest first) says how many there are, the
 * number the tree in the sidebar gives it, not how many it lists. With more than five it offers the rest, and that
 * opens 「刚收的」 itself; with five or fewer there is nothing more to offer. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, saveClip } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = { en: { recent: "Just saved", all: "See all" }, zh: { recent: "刚收的", all: "查看全部" } };

test("Links: Just saved counts all of them, as the tree does, and offers the rest past five", async (t) => {
  const browser = await chrome(t);
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const { serve } = throwawayWorld(t, "links-recent-count");
  const { home, base } = await serve({ modules: [links] });
  const save = (n) => { const made = saveClip(home.world, { url: `https://example.com/${n}`, title: `Saved link ${n}` }); assert.ok(!("error" in made), made.error); };
  for (const n of [1, 2, 3, 4]) save(n);

  const open = async (locale, width) => {
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const context = await browser.newContext({ viewport: { width, height: 800 }, ...(width < 600 ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
    await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=link.list`);
    const group = page.locator(".lk-col .lk-group", { has: page.locator(".lk-label", { hasText: WORDS[locale].recent }) });
    await group.waitFor();
    return { page, group };
  };

  // Four: all listed, the number is four, nothing more to see.
  {
    const { page, group } = await open("en", 1280);
    assert.equal((await group.locator(".lk-label .count").textContent()).trim(), "4");
    assert.equal(await group.locator(".lr-row").count(), 4);
    assert.equal(await group.locator(".lk-see").count(), 0);
    await page.context().close();
  }

  for (const n of [5, 6, 7]) save(n);
  for (const [locale, width] of [["en", 1280], ["zh", 375]]) {
    const w = WORDS[locale];
    const { page, group } = await open(locale, width);
    // Seven saved: five listed, and the number is seven.
    assert.equal(await group.locator(".lr-row").count(), 5);
    assert.equal((await group.locator(".lk-label .count").textContent()).trim(), "7");
    // The tree in the sidebar (a desktop) says the same for the same thing.
    if (width >= 600) await page.locator(".side-host .lt-in-app .lt-node", { hasText: w.recent }).locator(".lt-count", { hasText: "7" }).waitFor({ state: "attached" });
    // The label's words keep clear of each other and of the page's edge.
    const label = await group.locator(".lk-label").evaluate((row) => ({ fits: row.scrollWidth <= row.clientWidth + 1, right: row.getBoundingClientRect().right, page: document.documentElement.clientWidth }));
    assert.ok(label.fits && label.right <= label.page, "the label fits its row");
    // The rest: 「刚收的」 itself, all seven.
    const see = group.locator(".lk-see");
    assert.equal((await see.textContent()).trim(), w.all);
    await see.click();
    await page.locator(".lk-crumbs", { hasText: w.recent }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll(".lk-col .lr-row").length === 7);
    await page.context().close();
  }
});
