/** The phone's two side sheets: the app's sidebar (the dock's three lines) and the Notes page's drawer of pages. Each
 * slides in from the left and back out, and with reduced motion is simply there or not. The drawer is a sheet over
 * the whole screen, as the sidebar is: boxed into the page under its head and above the dock's band, its edges and
 * its scrim's showed as lines across the screen. In Chinese and English at 320 and 390 px; nothing in either sheet
 * lies over anything else. Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

for (const locale of ["zh", "en"]) for (const width of [320, 390]) for (const motion of ["no-preference", "reduce"]) {
  test(`Phone sheets (${locale}, ${width}px, motion ${motion}): slide in and out, the drawer from edge to edge`, async (t) => {
    const moving = motion === "no-preference";
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "phone-sheets");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    for (const title of ["Goals", "学习", "A page with a title longer than the drawer is wide"]) await op("note.create", { title });
    const page = await browser.newPage({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true, locale, reducedMotion: motion });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list`);
    await page.locator(".dock").waitFor();
    const height = 740;

    // The sidebar: it slides in as it is drawn, and is still drawn, sliding out, once closed.
    await page.locator(".dock-tabs button").first().tap();
    const sidebar = page.locator(".sidebar[data-visible]");
    await sidebar.waitFor();
    assert.equal(await sidebar.evaluate((one) => getComputedStyle(one).animationName), moving ? "sheet-in" : "none");
    await page.locator(".scrim").tap({ position: { x: width - 10, y: height / 2 } });
    assert.equal(await page.locator(".sidebar[data-leaving]").count(), moving ? 1 : 0, moving ? "sliding out" : "gone at once");
    if (moving) assert.equal(await page.locator(".sidebar[data-leaving]").evaluate((one) => getComputedStyle(one).animationName), "sheet-out");
    await sidebar.waitFor({ state: "detached" });
    await page.locator(".scrim").waitFor({ state: "detached" });

    // The Notes drawer: from the top of the screen to its foot, its scrim too; it slides, and closed it is out of reach.
    const drawer = page.locator(".nt-side");
    const scrim = page.locator(".nt-scrim");
    assert.equal(await drawer.isVisible(), false);
    await page.locator(".nt-only-narrow").first().tap();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".nt-side")).transform === "none");
    assert.equal(await drawer.evaluate((one) => getComputedStyle(one).transitionDuration), moving ? "0.28s" : "0s");
    for (const [name, box] of [["drawer", await drawer.boundingBox()], ["scrim", await scrim.boundingBox()]]) {
      assert.equal(box.y, 0, `the ${name} starts at the top of the screen`);
      assert.equal(box.y + box.height, height, `the ${name} reaches the foot of the screen`);
    }
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `phone-drawer-${locale}-${width}-${motion}.png`) });
    const boxes = await drawer.locator(".nt-side-head b, .nt-find, .nt-node").evaluateAll((all) => all.map((one) => { const b = one.getBoundingClientRect(); return { t: one.textContent, x: b.x, y: b.y, width: b.width, height: b.height }; }));
    assert.ok(boxes.length >= 4, `the drawer lists its pages: ${boxes.length}`);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      assert.ok(apart(boxes[i], boxes[j]), `${boxes[i].t} / ${boxes[j].t}`);
    }
    await scrim.tap({ position: { x: width - 10, y: height / 2 } });
    await drawer.waitFor({ state: "hidden" });
    assert.equal(await scrim.isVisible(), false);
  });
}
