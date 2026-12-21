/** After npm run build:ui, run with node packages/ui/e2e/links-card-cover.e2e.mjs and Chrome installed
 * (ZIRMA_UI_DIR=<dir> to use another build). */
import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { updateSettings } from "@zirma/core";
import { createLinksModule, saveClip } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";

const url = "https://www.example.com/apply";
// The picture a page publishes for sharing, as large as a saved cover is kept (fetch.ts shrinkCover): far wider than
// the card's cover box.
const picture = { type: "image/png", bytes: new Uint8Array(await sharp({ create: { width: 640, height: 336, channels: 3, background: "#f4f1e8" } }).png().toBuffer()) };

const inside = (inner, outer) => inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5
  && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;
const apart = (a, b) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;

for (const locale of ["en", "zh"]) {
  for (const width of [390, 1100]) {
    test(`an open link draws the page's picture small and wide beside its title, over nothing it says (${locale}, ${width}px)`, async (t) => {
      const zh = locale === "zh";
      const browser = await chrome(t);
      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, locale: zh ? "zh-CN" : "en-US" });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const links = createLinksModule({
        fetcher: async () => ({ url, title: "Apply to the programme", description: "What the page says of itself, long enough to wrap onto a second line on a phone.", cover: "https://www.example.com/share.png" }),
        icons: async () => null, covers: async () => picture,
      });
      const { serve } = throwawayWorld(t, "links-card-cover");
      const { home, base } = await serve({ modules: [links] });
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      saveClip(home.world, { url });
      await links.sync.run(home.world, {}, new AbortController().signal);
      await page.goto(`${base}/#p=link.list`);

      await page.locator(".links .lr-row").filter({ hasText: "Apply to the programme" }).locator(".lr-open").click();
      const card = page.locator(".lk-popcard .lk-card");
      const img = card.locator(".lk-cover img");
      await img.waitFor();
      await page.waitForFunction(() => document.querySelector(".lk-popcard .lk-cover img")?.complete);
      // Measured once the card has finished coming in.
      await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
      assert.equal(await card.getAttribute("data-cover"), "wide");

      const [cover, shown, box, title, more] = await Promise.all([card.locator(".lk-cover"), img, card, card.locator(".lk-text"), card.locator(".lk-more")].map((part) => part.boundingBox()));
      assert.ok(cover.width > cover.height, `The picture lies wide: ${JSON.stringify(cover)}`);
      assert.ok(cover.width <= 150.5, `The picture stays small: ${cover.width}px`);
      assert.ok(inside(shown, cover), `The picture keeps to its box: ${JSON.stringify({ shown, cover })}`);
      assert.ok(inside(cover, box), "The box keeps to the card");
      assert.ok(apart(cover, title), "The picture sits beside the title, not under it");
      assert.ok(apart(cover, more), "The picture is over nothing the open card says");
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/links-card-cover-${locale}-${width}.png` });
    });
  }
}
