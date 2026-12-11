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

for (const locale of ["zh", "en"]) {
  test(`A long title wraps on a phone (${locale}, 320px), and stays one line of words`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "phone-notes-title");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const long = "A rather long page title that does not fit on one line of a phone";
    await op("note.create", { title: long, body: "Some words." });
    const page = await browser.newPage({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true, locale });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(long)}`);
    const title = page.locator(".nt-title");
    await title.waitFor();
    const box = await title.boundingBox();
    assert.equal(await title.inputValue(), long);
    assert.ok(box.x + box.width <= 320, "within the screen");
    assert.ok(await title.evaluate((one) => one.scrollHeight <= one.clientHeight + 1 && one.clientHeight > 60), "every word in sight, on more than one line");
    const words = await page.locator(".nt-doc").boundingBox();
    assert.ok(box.y + box.height <= words.y, "the page's words start under the whole title");
    // A line break pasted in is a space: a title stays one line of words.
    await title.fill("Two\nlines");
    assert.equal(await title.inputValue(), "Two lines");
  });
}

// Made in this order; the last one made is first by no name order, in either language, so choosing "Last edited
// first" is seen to change the row.
const KIDS = ["Dec 1", "Dec 2", "Dec 3", "Dec 6", "Dec 8", "Dec 9", "Nov 29", "Nov 30", "Partitions", "关于分区的思考", "两种做法的对比", "读过的书", "Reading list"];

for (const locale of ["zh", "en"]) for (const width of [320, 390]) {
  test(`The pages under a page are one row to swipe on a phone (${locale}, ${width}px), their order in the menu`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "phone-notes-kids");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    await op("note.create", { title: "Log", body: "Some words." });
    for (const title of KIDS) await op("note.create", { title, parent: "Log" });
    const page = await browser.newPage({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true, locale });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=Log`);
    const row = page.locator(".nt-kids");
    await row.locator(".nt-kid").first().waitFor();

    const tops = await row.locator(".nt-kid").evaluateAll((all) => [...new Set(all.map((one) => Math.round(one.getBoundingClientRect().top)))]);
    assert.equal(tops.length, 1, "one row");
    assert.ok(await row.evaluate((one) => one.scrollWidth > one.clientWidth), "the rest is a swipe away");
    const box = await row.boundingBox();
    assert.ok(box.x <= 0.5 && box.x + box.width >= width - 0.5, "from edge to edge");
    assert.equal(await row.locator(".nt-order").isVisible(), false, "the order is not in the row");
    const words = await page.locator(".nt-doc").boundingBox();
    assert.ok(box.y + box.height <= words.y, "the words start under the row");
    await row.evaluate((one) => { one.scrollLeft = one.scrollWidth; });
    assert.ok(await row.evaluate((one) => one.scrollLeft > 0), "it scrolls");

    // The order, at the menu's foot: Last edited first puts the page made last at the front; the menu closes.
    await page.locator(".page-head .nt-menu-wrap > .nt-ib").tap();
    const group = page.locator(".nt-menu-order");
    assert.equal(await group.isVisible(), true);
    assert.equal(await group.locator("[role=menuitemradio]").count(), 4);
    const menu = await page.locator(".nt-menu").boundingBox();
    assert.ok(menu.x >= 0 && menu.x + menu.width <= width, "the menu is on the screen");
    assert.notEqual(await row.locator(".nt-kid").first().textContent(), KIDS.at(-1), "not yet last edited first");
    await group.locator("[role=menuitemradio]").nth(3).tap();
    await page.locator(".nt-menu").waitFor({ state: "detached" });
    await page.waitForFunction((last) => document.querySelector(".nt-kids .nt-kid")?.textContent === last, KIDS.at(-1));
    await page.locator(".page-head .nt-menu-wrap > .nt-ib").tap();
    assert.equal(await group.locator("[aria-checked=true]").count(), 1);
    assert.equal(await group.locator("[role=menuitemradio]").nth(3).getAttribute("aria-checked"), "true");
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `phone-kids-${locale}-${width}.png`) });
  });
}

test("A wide page keeps the pages under it in rows, the order beside them and not in the menu", async (t) => {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "notes-kids-wide");
  const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })] });
  updateSettings(home.world, { locale: "en", firstRunAt: new Date().toISOString() });
  await op("note.create", { title: "Log" });
  for (const title of KIDS) await op("note.create", { title, parent: "Log" });
  const page = await browser.newPage({ viewport: { width: 1100, height: 740 } });
  page.setDefaultTimeout(5000);
  await page.goto(`${base}/#p=note.list&item=Log`);
  const row = page.locator(".nt-kids");
  await row.locator(".nt-kid").first().waitFor();
  assert.equal(await row.locator(".nt-order").isVisible(), true);
  assert.equal(await row.evaluate((one) => one.scrollWidth <= one.clientWidth), true, "nothing to swipe");
  await page.locator(".nt-top .nt-menu-wrap > .nt-ib").click();
  assert.equal(await page.locator(".nt-menu-order").isVisible(), false);
});
