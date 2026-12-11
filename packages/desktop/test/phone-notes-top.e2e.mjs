/** The top of a note on a phone. The note's buttons (the drawer of pages, one level up, the page's menu) are in the
 * page's head with 笔记 and its arrows (the menu at the right edge, after them): one row, not a second one under it. The pages above the open one stand on a
 * line above its title. With a notch the head keeps clear of it once, and the drawer, a sheet over the whole screen,
 * keeps clear of it in its own head. The notch is Chrome's safe-area emulation: 59 px at the top, as on an iPhone with
 * a Dynamic Island. While the keyboard is up the head stays, without the notch's room. A tapped button does not stay
 * grey: a phone keeps the button under the finger "hovered" after the tap, so the hover's grey is only for a pointer
 * that hovers (a mouse still gets it). A wider window keeps the note's own row. In Chinese and English at 320 and 390
 * px; nothing in the head lies over anything else, and 笔记 stays on one line. Run with Chrome installed and
 * ZIRMA_UI_DIR pointing at a Vite build. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const notch = 59;
const clear = "rgba(0, 0, 0, 0)";
const background = (locator) => locator.evaluate((one) => getComputedStyle(one).backgroundColor);
const apart = (a, b) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;

async function notes(t, locale) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "phone-notes-top");
  const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  await op("note.create", { title: "Log" });
  await op("note.create", { title: "Dec 1", parent: "Log" });
  return { browser, base };
}

for (const locale of ["zh", "en"]) for (const width of [320, 390]) {
  test(`Phone note's top (${locale}, ${width}px): the note's buttons in the page's head, one row`, async (t) => {
    const { browser, base } = await notes(t, locale);
    const page = await browser.newPage({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true, locale });
    page.setDefaultTimeout(5000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: notch, bottom: 34 } });
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent("Log/Dec 1")}`);
    const head = page.locator(".page > .page-head");
    await head.locator(".nt-back").waitFor();

    assert.equal(await page.locator(".nt-top").count(), 0, "no row of its own under the head");
    assert.deepEqual(await head.locator(".page-head-start > *").evaluateAll((all) => all.map((one) => one.classList.contains("nt-back") ? "up" : "drawer")), ["drawer", "up"]);
    assert.equal(await head.locator(".page-head-end .nt-menu-wrap").count(), 1, "the page's menu");
    assert.equal(await head.evaluate((one) => one.lastElementChild.className), "page-head-end", "at the right edge, after the arrows");
    const box = await head.boundingBox();
    assert.ok(box.y + box.height > notch && box.y + box.height < notch + 60, `the head keeps clear of the notch once: ${box.y + box.height}`);
    const parts = await head.locator(".page-head-start > *, .page-heading, .page-history, .page-head-end > :not(:empty)").evaluateAll((all) => all.map((one) => {
      const b = one.getBoundingClientRect();
      return { name: one.className, x: b.x, y: b.y, width: b.width, height: b.height };
    }));
    assert.equal(parts.length, 5, "the drawer, up, 笔记, the arrows, the menu");
    for (let i = 0; i < parts.length; i++) {
      assert.ok(parts[i].x >= 0 && parts[i].x + parts[i].width <= width, `${parts[i].name} is on the screen`);
      for (let j = i + 1; j < parts.length; j++) assert.ok(apart(parts[i], parts[j]), `${parts[i].name} / ${parts[j].name}`);
    }
    assert.ok(await head.locator("h1").evaluate((one) => one.getBoundingClientRect().height) < 40, "笔记 on one line");
    assert.deepEqual(await page.locator(".nt-path .nt-crumb").allTextContents(), ["Log"], "the page above, over the title");
    const path = await page.locator(".nt-path").boundingBox();
    const title = await page.locator(".nt-title").boundingBox();
    assert.ok(path.y + path.height <= title.y, "the path line is above the title");

    // The menu opens under its button, on the screen.
    await head.locator(".nt-menu-wrap > .nt-ib").tap();
    const menu = await page.locator(".nt-menu").boundingBox();
    assert.ok(menu.y >= box.y + box.height - 1 && menu.x >= 0 && menu.x + menu.width <= width, "the menu under the head, on the screen");
    await head.locator(".nt-menu-wrap > .nt-ib").tap();

    // One level up, from Dec 1 to Log: the button stays where the finger was, and is not left grey.
    await head.locator(".nt-back").tap();
    await page.waitForFunction(() => location.hash.endsWith("item=Log"));
    const back = head.locator(".nt-back");
    assert.equal(await back.evaluate((one) => one.matches(":hover")), true, "the phone keeps the tapped button hovered");
    assert.equal(await background(back), clear, "and it is not grey for it");
    assert.equal(await page.locator(".nt-path").count(), 0, "a page at the top has no path line");
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `phone-note-top-${locale}-${width}.png`) });

    // While the keyboard is up the head stays, the buttons in it, with no room for the notch. Set and read in one
    // step: the app's own keyboard watch (viewport.ts) measures again after a focus change and would take it off.
    const up = await head.evaluate((one) => {
      document.documentElement.setAttribute("data-keyboard", "");
      const seen = { shown: one.getClientRects().length > 0, top: parseFloat(getComputedStyle(one).paddingTop) };
      document.documentElement.removeAttribute("data-keyboard");
      return seen;
    });
    assert.deepEqual(up, { shown: true, top: 4 });

    // The drawer covers the screen from its top, so its head is the one that keeps clear of the notch.
    await head.locator(".nt-only-narrow").tap();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".nt-side")).transform === "none");
    const side = await page.locator(".nt-side-head").evaluate((one) => ({ top: parseFloat(getComputedStyle(one).paddingTop), y: one.getBoundingClientRect().y }));
    assert.equal(side.y, 0);
    assert.equal(side.top, notch, "the drawer's head keeps clear of the notch");
  });
}

test("A wider window keeps the note's own row, and a mouse over its button still greys it", async (t) => {
  const { browser, base } = await notes(t, "en");
  const page = await browser.newPage({ viewport: { width: 1100, height: 740 } });
  page.setDefaultTimeout(5000);
  await page.goto(`${base}/#p=note.list&item=${encodeURIComponent("Log/Dec 1")}`);
  const back = page.locator(".nt-top .nt-back");
  await back.waitFor();
  assert.deepEqual(await page.locator(".nt-top .nt-crumb").allTextContents(), ["Log"]);
  assert.equal(await page.locator(".nt-path").count(), 0);
  assert.equal(await background(back), clear);
  await back.hover();
  assert.notEqual(await background(back), clear, "hovered with a mouse");
});
