/** A tapped button does not stay grey on a phone. After a tap a phone keeps the button under the finger "hovered" until
 * the next touch somewhere else, so a button that stays on screen after the tap (it picks a day, opens a menu, moves a
 * row, switches the language) would keep the hover's grey. The hover's look is only for a pointer that hovers: on a
 * phone the tapped button is hovered and not grey, and a mouse over the same buttons on a desktop still greys them. Checked on four surfaces: the todo page's week strip, the Links page's menu button, a settings row's
 * tool, the sidebar's language button. In Chinese and English at 390 px. Run with Chrome installed and ZIRMA_UI_DIR
 * pointing at a Vite build. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { updateSettings } from "@zirma/core";
import { createLinksModule, saveClip } from "@zirma/module-links";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

/** The hover's grey (--wash) as the page computes it, and an element's background. */
const wash = (page) => page.evaluate(() => {
  const probe = document.body.appendChild(document.createElement("div"));
  probe.style.background = "var(--wash)";
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
});
const background = (locator) => locator.evaluate((one) => getComputedStyle(one).backgroundColor);

/** The button under the finger, as a phone keeps it hovered: its class and its background. */
const underFinger = (page) => page.evaluate(() => {
  const hovered = [...document.querySelectorAll(":hover")].at(-1)?.closest("button");
  return hovered ? { name: hovered.className, background: getComputedStyle(hovered).backgroundColor } : null;
});

async function world(t, locale) {
  const browser = await chrome(t);
  const { serve } = throwawayWorld(t, "touch-hover");
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const { home, base, op } = await serve({ modules: [todoModule, links] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  saveClip(home.world, { url: "https://example.org/a", title: "Article" });
  await op("todo.add", { title: "Call the bank" });
  return { browser, base };
}

for (const locale of ["zh", "en"]) {
  test(`Phone (${locale}, 390px): a tapped button that stays on screen is not left grey`, async (t) => {
    const { browser, base } = await world(t, locale);
    const page = await browser.newPage({ viewport: { width: 390, height: 740 }, isMobile: true, hasTouch: true, locale });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=todo.list`);
    await page.locator(".dock").waitFor();
    assert.equal(await page.evaluate(() => matchMedia("(hover: hover)").matches), false, "a phone's finger does not hover");
    const grey = await wash(page);

    // The todo page: a day in the week strip, tapped, stays where it was.
    const day = page.locator(".todo-cell:not([data-today])").first();
    await day.tap();
    assert.equal(await day.evaluate((one) => one.matches(":hover")), true, "the phone keeps the tapped day hovered");
    assert.notEqual(await background(day), grey, "the tapped day is not grey");

    // The Links page: the menu button opens its menu and stays where it was, open and once the menu is shut.
    await page.goto(`${base}/#p=link.list`);
    const more = page.locator(".lk-more-wrap .lk-icon-btn");
    await more.tap();
    await page.waitForFunction(() => document.querySelector(".lk-more-wrap .lk-icon-btn")?.getAttribute("aria-expanded") === "true");
    assert.notEqual(await background(more), grey, "the menu button is not grey while its menu is open");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector(".lk-more-wrap .lk-icon-btn")?.getAttribute("aria-expanded") === "false");
    assert.equal(await more.evaluate((one) => one.matches(":hover")), true, "the phone keeps the menu button hovered");
    assert.notEqual(await background(more), grey, "the menu button is not grey");

    // Settings: a row's tool moves the row; the tool under the finger is not grey.
    await page.goto(`${base}/#p=core.settings`);
    const down = page.locator(".area-tool:not(:disabled)").nth(1);
    await down.scrollIntoViewIfNeeded();
    await down.tap();
    const tool = await underFinger(page);
    assert.match(tool?.name ?? "", /area-tool/, `the finger is on a row's tool: ${JSON.stringify(tool)}`);
    assert.notEqual(tool.background, grey, "the row's tool is not grey");

    // The sidebar: the language button switches the language and stays where it was.
    await page.locator(".dock-tabs button").first().tap();
    const lang = page.locator(".sidebar[data-visible] .lang");
    const before = await lang.textContent();
    await lang.tap();
    await page.waitForFunction((was) => document.querySelector(".sidebar[data-visible] .lang")?.textContent !== was, before);
    assert.equal(await lang.evaluate((one) => one.matches(":hover")), true, "the phone keeps the language button hovered");
    assert.notEqual(await background(lang), grey, "the language button is not grey");
  });
}

test("Desktop (1100px): a mouse over the same buttons still greys them", async (t) => {
  const { browser, base } = await world(t, "en");
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  page.setDefaultTimeout(5000);
  await page.goto(`${base}/#p=todo.list`);
  const day = page.locator(".todo-cell:not([data-today])").first();
  await day.waitFor();
  assert.equal(await page.evaluate(() => matchMedia("(hover: hover)").matches), true, "a mouse hovers");
  const grey = await wash(page);
  assert.notEqual(await background(day), grey);
  await day.hover();
  assert.equal(await background(day), grey, "a day under the mouse is grey");

  await page.goto(`${base}/#p=link.list`);
  const more = page.locator(".lk-more-wrap .lk-icon-btn");
  await more.waitFor();
  assert.notEqual(await background(more), grey);
  await more.hover();
  assert.equal(await background(more), grey, "the menu button under the mouse is grey");

  await page.goto(`${base}/#p=core.settings`);
  const tool = page.locator(".area-tool:not(:disabled)").first();
  await tool.waitFor();
  assert.notEqual(await background(tool), grey);
  await tool.hover();
  assert.equal(await background(tool), grey, "a row's tool under the mouse is grey");
});
