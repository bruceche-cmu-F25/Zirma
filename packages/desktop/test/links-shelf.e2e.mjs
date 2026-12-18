/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/links-shelf.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, saveClip } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";

for (const locale of ["en", "zh"]) {
  test(`list rows start their text on one line, video covers fill their 16:9 frame, and filters can be cleared after their last match changes (${locale})`, async (t) => {
    const zh = locale === "zh";
    const w = zh
      ? { unfiled: "没分类", cards: "卡片", article: /文章/, del: "删除", cancel: "取消", empty: "这里没有。", todo: "想做", later: "待看" }
      : { unfiled: "Not filed", cards: "Cards", article: /Article/, del: "Delete", cancel: "Cancel", empty: "Nothing here.", todo: "To do", later: "Watch later" };
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: zh ? "zh-CN" : "en-US" });
    page.setDefaultTimeout(5000);
    // A picture of its own for each link: one picture several links share is a site's banner, and is not shown.
    const pngs = await page.evaluate(() => Array.from({ length: 8 }, (_, n) => {
      const canvas = document.createElement("canvas");
      canvas.width = 480;
      canvas.height = 360;
      const paint = canvas.getContext("2d");
      paint.fillStyle = `hsl(${n * 45} 60% 50%)`;
      paint.fillRect(0, 0, 480, 360);
      return canvas.toDataURL("image/png").split(",")[1];
    }));
    let drawn = 0;
    const links = createLinksModule({
      fetcher: async (url) => ({ url, cover: "https://example.org/poster.png" }),
      icons: async () => null,
      covers: async () => ({ type: "image/png", bytes: Buffer.from(pngs[drawn++ % pngs.length], "base64") }),
    });
    const { serve } = throwawayWorld(t, "links");
    const { home, base } = await serve({ modules: [links] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    saveClip(home.world, { url: "https://example.org/article", title: "Sample article" });
    saveClip(home.world, { url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", title: "First video" });
    saveClip(home.world, { url: "https://www.youtube.com/watch?v=bbbbbbbbbbb", title: "Second video" });
    // The chips over a list come with six links or more.
    for (const id of ["c", "d", "e", "f"]) saveClip(home.world, { url: `https://www.youtube.com/watch?v=${id.repeat(11)}`, title: `Video ${id}` });
    await links.sync.run(home.world, {}, new AbortController().signal);
    await page.goto(`${base}/#p=link.list`);

    // What is not filed, as rows first: a row with a cover and a row with a site's icon start their text on one line.
    await page.locator(".lc-card").filter({ hasText: w.unfiled }).click();
    await page.locator(".lk-col .lr-cover img").first().waitFor();
    await page.locator(".lk-col .lr-open > .lr-mark").first().waitFor();
    const starts = await page.locator(".lk-col .lr-text").evaluateAll((texts) => texts.map((text) => Math.round(text.getBoundingClientRect().left)));
    assert.ok(starts.length > 1 && starts.every((left) => left === starts[0]), `text starts at ${starts.join(", ")}`);

    // Then as cards.
    await page.locator(".lk-views").getByRole("button", { name: w.cards, exact: true }).click();
    const poster = page.locator(".lg-cover img").first();
    const size = await poster.evaluate(async (img) => {
      await img.decode();
      const frame = img.parentElement.getBoundingClientRect();
      const image = img.getBoundingClientRect();
      return { natural: [img.naturalWidth, img.naturalHeight], width: frame.width, height: frame.height, imageWidth: image.width, imageHeight: image.height };
    });
    assert.deepEqual(size.natural, [480, 360]);
    assert.ok(size.width > 0 && Math.abs(size.height - size.width * 9 / 16) < 1, "frame remains 16:9");
    assert.ok(Math.abs(size.imageHeight - size.height) < 1 && Math.abs(size.imageWidth - size.width) < 1, "poster fills the frame");

    const filters = page.locator(".lk-filters");
    const list = page.locator(".lk-col");
    const tile = (name) => list.locator(".lg-open").filter({ hasText: name });
    const opened = page.locator(".lk-popcard");
    const confirm = page.locator("dialog.lk-delete-dialog");
    // The only article is deleted while the list is narrowed to articles: the chip stays, so it can be taken off.
    await filters.getByRole("button", { name: w.article }).click();
    await tile("Sample article").click();
    await opened.locator(".lk-more-wrap > button").click();
    await opened.locator(".lk-acts").getByRole("menuitem", { name: w.del, exact: true }).click();
    await confirm.getByRole("button", { name: w.cancel }).click();
    await opened.locator(".lk-main").press("Backspace");
    await confirm.getByRole("button", { name: w.del, exact: true }).click();
    await list.getByText(w.empty, { exact: true }).waitFor();
    await filters.getByRole("button", { name: w.article }).click();
    await tile("Second video").waitFor();

    // The same for a state: the last link to do is marked otherwise while the list shows only those.
    await tile("First video").click();
    await opened.locator(".lk-acts .lk-pick").first().click();
    await page.getByRole("option", { name: w.todo, exact: true }).click();
    await page.keyboard.press("Escape");
    await opened.waitFor({ state: "detached" });
    await filters.getByRole("button", { name: w.todo, exact: true }).click();
    assert.equal(await list.locator(".lg-tile").count(), 1);
    await tile("First video").click();
    await opened.locator(".lk-acts .lk-pick").first().click();
    await page.getByRole("option", { name: w.later, exact: true }).click();
    await page.keyboard.press("Escape");
    await list.getByText(w.empty, { exact: true }).waitFor();
    await filters.getByRole("button", { name: w.todo, exact: true }).click();
    await tile("First video").waitFor();
    await tile("Second video").waitFor();
  });
}
