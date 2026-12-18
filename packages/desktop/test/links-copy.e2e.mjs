/** After npm run build:ui, run with node packages/desktop/test/links-copy.e2e.mjs and Chrome installed
 * (ZIRMA_UI_DIR=<dir> to use another build). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, saveClip } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";

const url = "https://www.example.com/a/page";

for (const locale of ["en", "zh"]) {
  for (const width of [390, 1100]) {
    test(`an open link copies its address and keeps the rest in quiet menus, delete in red, in two rows at most, nothing overlapping (${locale}, ${width}px)`, async (t) => {
      const zh = locale === "zh";
      const w = zh ? { copy: "复制链接", copied: "已复制", more: "更多", remove: "删除", seen: "看过" } : { copy: "Copy link", copied: "Copied", more: "More", remove: "Delete", seen: "Seen" };
      const browser = await chrome(t);
      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: phone, hasTouch: phone, locale: zh ? "zh-CN" : "en-US" });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const links = createLinksModule({ fetcher: async () => ({ url, title: "A page worth keeping", description: "What the page says of itself, long enough to wrap onto a second line on a phone." }), icons: async () => null, covers: async () => null });
      const { serve } = throwawayWorld(t, "links-copy");
      const { home, base } = await serve({ modules: [links] });
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      saveClip(home.world, { url });
      await links.sync.run(home.world, {}, new AbortController().signal);
      await page.goto(`${base}/#p=link.list`);

      await page.locator(".links .lr-row").filter({ hasText: "A page worth keeping" }).locator(".lr-open").click();
      const card = page.locator(".lk-popcard");
      // Our own menus only, never the browser's; and every control gives a little while it is held down.
      assert.equal(await page.locator("select").count(), 0, "No native select");
      for (const control of await card.locator(".lk-acts").locator(".lk-btn, .lk-pick, .lk-icon-btn").all()) {
        const box = await control.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(160);
        const held = await control.evaluate((element) => getComputedStyle(element).transform);
        await page.mouse.move(0, 0);
        await page.mouse.up();
        assert.notEqual(held, "none", "A held control gives a little");
      }
      const copy = card.getByRole("button", { name: w.copy });
      await copy.click();
      await card.getByRole("button", { name: w.copied }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), url);

      // Whether it was read is one quiet menu, not a row of buttons.
      await card.locator(".lk-acts .lk-pick").first().click();
      assert.equal(await page.getByRole("listbox").evaluate((menu) => menu.tagName), "DIV", "The state menu is our own");
      await page.getByRole("option", { name: w.seen }).click();
      await card.locator('.lk-dot[data-s="seen"]').waitFor();

      // Delete waits in the card's menu, in red.
      await card.getByRole("button", { name: w.more }).click();
      assert.equal(await card.getByRole("button", { name: w.more }).getAttribute("aria-expanded"), "true");
      const remove = card.getByRole("menuitem", { name: w.remove });
      const [red, now] = await remove.evaluate((button) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--now)";
        button.append(probe);
        const colours = [getComputedStyle(button).color, getComputedStyle(probe).color];
        probe.remove();
        return colours;
      });
      assert.equal(red, now, "Delete is drawn in the colour of danger");
      await card.getByRole("button", { name: w.more }).click();
      await remove.waitFor({ state: "detached" });

      // No two actions overlap, and none runs past the card.
      const boxes = await card.locator(".lk-acts").evaluate((row) => {
        const edge = row.getBoundingClientRect();
        return { right: edge.right, items: [...row.querySelectorAll(".lk-btn, .lk-pick, .lk-icon-btn")].map((item) => item.getBoundingClientRect().toJSON()) };
      });
      // On a phone too, the actions take two rows at most.
      assert.ok(new Set(boxes.items.map((box) => Math.round(box.top + box.height / 2))).size <= 2, "Actions take two rows at most");
      for (const [index, a] of boxes.items.entries()) {
        assert.ok(a.right <= boxes.right + 1, `Action ${index} stays inside the card`);
        for (const b of boxes.items.slice(index + 1)) {
          const apart = a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
          assert.ok(apart, "Actions do not overlap");
        }
      }
    });
  }
}
