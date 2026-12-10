/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/links-places-phone.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build).
 *
 * Editing the places on a phone, by touch, with each change taking a while to answer (as over a remote connection):
 * afterwards the page still answers. On the iPhone it did not: Safari sends no pointer events to a disabled button, and
 * a tile that held the pointer while it was disabled kept every later touch. So no tile is ever disabled, and a tile
 * lets go of the pointer as the finger lifts. Chrome lets go by itself, so what is checked is that, not the freeze. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, saveClip } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";

/** Watches every tile from the first page load: whether one was ever disabled, and what holds a pointer now. */
function watch() {
  window.__places = { disabled: 0, held: new Set() };
  const seen = window.__places;
  document.addEventListener("gotpointercapture", (event) => seen.held.add(event.target), true);
  document.addEventListener("lostpointercapture", (event) => seen.held.delete(event.target), true);
  new MutationObserver((changes) => {
    for (const change of changes) if (change.target.matches?.(".lk-place") && change.target.disabled) seen.disabled++;
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ["disabled"], childList: true });
}

for (const locale of ["en", "zh"]) {
  test(`places edited by touch on a phone leave the page answering (${locale})`, async (t) => {
    const zh = locale === "zh";
    const w = zh ? { edit: "编辑", done: "好了", del: "删除" } : { edit: "Edit", done: "Done", del: "Delete" };
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 375, height: 667 }, locale: zh ? "zh-CN" : "en-US", hasTouch: true, isMobile: true });
    page.setDefaultTimeout(5000);
    await page.addInitScript(watch);
    const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
    const { serve } = throwawayWorld(t, "links-places-phone");
    const { home, base } = await serve({ modules: [links] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    for (let i = 0; i < 30; i++) saveClip(home.world, { url: `https://example.org/a${i}`, title: `Article ${i}` });
    // Every change takes a moment, so the tiles are busy while the next touch comes.
    await page.route("**/api/ops/link.*", async (route) => { await new Promise((resolve) => setTimeout(resolve, 300)); await route.fallback(); });
    const touch = await page.context().newCDPSession(page);
    const centre = async (target) => { const box = await target.boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
    const drag = async (source, target) => {
      const from = await centre(source), to = await centre(target);
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      for (let step = 1; step <= 12; step++) {
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (to.x - from.x) * step / 12, y: from.y + (to.y - from.y) * step / 12 }] });
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const seen = () => page.evaluate(() => ({ disabled: window.__places.disabled, held: window.__places.held.size }));
    // A tile is aria-disabled while a change is being sent; the next drag waits for that, as a finger would.
    const settled = () => page.waitForFunction(() => !document.querySelector(".lk-place[aria-disabled]"));
    const nothingHeld = async (when) => assert.equal((await seen()).held, 0, `no tile holds the pointer ${when}`);

    await page.goto(`${base}/#p=link.list`);
    const band = page.locator(".lk-place-band");
    const edit = band.locator("h3").getByRole("button", { name: w.edit, exact: true });
    const done = band.locator("h3").getByRole("button", { name: w.done, exact: true });
    const organizer = band.locator(":scope > .lk-organizer");
    const folder = band.locator(".lk-folder-panel");
    const tile = (parent, name) => parent.getByRole("button", { name, exact: true });
    await edit.tap();

    // Two tiles dragged together make a folder; while that is sent the tiles are not disabled and hold nothing.
    await drag(tile(organizer, "Gmail"), tile(organizer, "Google"));
    await nothingHeld("once the finger lifts");
    await tile(folder, "Google").waitFor();
    // The new folder's name is being typed when a tile inside it is dragged: the name is sent as the field lets go.
    await band.locator(".lk-place-editor input").fill("job");
    await drag(tile(folder, "Gmail"), tile(folder, "Google"));
    await nothingHeld("after a drag inside the folder");
    await settled();
    await drag(tile(folder, "Gmail"), organizer.locator("[data-root-drop]"));
    await nothingHeld("after a drag out of the folder");
    await tile(organizer, "Gmail").waitFor();

    // A tile taken out with its minus, and Done straight after, while that is still being sent.
    await folder.locator(".lk-minus").first().tap();
    await page.locator("dialog.lk-delete-dialog").getByRole("button", { name: w.del, exact: true }).tap();
    await done.tap();
    await edit.waitFor();
    assert.equal((await seen()).disabled, 0, "no tile was ever disabled");
    await nothingHeld("at the end");

    // The page still answers: Edit goes in and out, the search field takes a tap, and the page scrolls.
    await edit.tap();
    await done.tap();
    await page.locator(".lk-save input").first().tap();
    assert.equal(await page.evaluate(() => document.activeElement?.matches(".lk-save input")), true, "the search field takes a tap");
    await page.locator(".lk-save input").first().blur();
    const scroll = page.locator(".lk-scroll");
    await touch.send("Input.synthesizeScrollGesture", { x: 187, y: 480, yDistance: -300, gestureSourceType: "touch" });
    assert.ok(await scroll.evaluate((element) => element.scrollTop) > 0, "the page scrolls under a finger");
  });
}
