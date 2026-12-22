/** A phone with a note open and Zirma's sheet over it (an answer's 「展开对话」): typed in, the sheet keeps its head and
 * its composer in sight above the keyboard. To show a field the browser slides the page up (iOS); in a note that slide
 * is followed (notes-mobile.e2e.mjs), but a field in the sheet over the note is brought back to the top, as on any
 * other page. Followed there too, the sheet's head went off the top of the screen and the note showed under its
 * composer. Headless Chrome has no keyboard: the test plays one the way notes-mobile.e2e.mjs does (a shorter visual
 * viewport, slid down), and a scroll back to the top undoes the slide, as on an iPhone.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build; SHOTS=<dir> keeps what the phone shows. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { page: "Study plan", ask: "Look over this page", reply: "Here is what this page says, in a few lines.", open: "Open the conversation", close: "Close" },
  zh: { page: "学习计划", ask: "帮我看看这一页", reply: "这一页说的是这些，几句话讲完。", open: "展开对话", close: "收起" },
};
/** The keyboard as an iPhone brings it up for a field low on the screen: the visible part shorter, and slid down. */
const KEYBOARD = { height: 420, offset: 300 };

for (const [locale, width] of [["en", 320], ["zh", 390]]) {
  test(`Notes (${locale}, ${width}px): Zirma's sheet over a note keeps its head and composer in sight while typing`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-phone-sheet");
    const reply = Array.from({ length: 20 }, () => words.reply).join("\n\n");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })], engine: { submit: async () => ({ reply }) } });
    await op("note.create", { title: words.page });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      const viewport = window.visualViewport;
      const keyboard = { height: null, offset: 0, rootScrolls: 0 };
      const height = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height").get;
      Object.defineProperties(viewport, {
        height: { get: () => keyboard.height ?? height.call(viewport) },
        offsetTop: { get: () => keyboard.offset },
      });
      const scrollTo = window.scrollTo.bind(window);
      window.scrollTo = (...args) => {
        keyboard.rootScrolls++;
        keyboard.offset = 0;
        viewport.dispatchEvent(new Event("scroll"));
        return scrollTo(...args);
      };
      window.testKeyboard = keyboard;
    });
    const keyboardUp = () => page.evaluate((up) => {
      Object.assign(window.testKeyboard, up, { rootScrolls: 0 });
      visualViewport.dispatchEvent(new Event("resize"));
      visualViewport.dispatchEvent(new Event("scroll"));
    }, KEYBOARD);
    const keyboardDown = () => page.evaluate(() => {
      Object.assign(window.testKeyboard, { height: null, offset: 0 });
      document.activeElement?.blur();
      visualViewport.dispatchEvent(new Event("resize"));
    });

    await page.goto(base + "/#p=note.list");
    await page.locator(".nt-row", { hasText: words.page }).tap();
    await page.locator(".nt-title").waitFor();
    await page.locator(".dock-zirma").tap();
    const field = page.locator(".ask[data-dock] .ask-form [role=combobox]");
    await field.fill(words.ask);
    await field.press("Enter");
    await page.locator(".ask-card").getByRole("button", { name: words.open }).tap();
    const sheet = page.locator('.workspace[data-sheet="zirma"] > .zirma');
    await sheet.locator(".reply-text").first().waitFor();

    await sheet.locator(".composer textarea").tap();
    await keyboardUp();
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-keyboard"));
    await page.waitForTimeout(150);
    const seen = await page.evaluate(() => {
      const box = (selector) => { const { top, bottom } = document.querySelector(selector).getBoundingClientRect(); return { top, bottom }; };
      return { scrolls: window.testKeyboard.rootScrolls, top: visualViewport.offsetTop, height: visualViewport.height,
        head: box(".zirma .talk-head"), composer: box(".zirma .composer"), reply: box(".zirma .reply-text > :last-child"), vvTop: getComputedStyle(document.documentElement).getPropertyValue("--vv-top") };
    });
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-phone-sheet-${locale}.png`), clip: { x: 0, y: seen.top, width, height: seen.height } });
    assert.ok(seen.scrolls > 0, "the browser's slide is undone for a field in the sheet");
    assert.equal(seen.vvTop, "0px", "the note behind is not moved down with it");
    assert.ok(seen.head.top >= seen.top, `the sheet's head is on the screen (${JSON.stringify(seen)})`);
    assert.ok(seen.composer.bottom <= seen.top + seen.height, `the composer is above the keyboard (${JSON.stringify(seen)})`);
    assert.ok(seen.reply.bottom <= seen.composer.top, `the end of the reply stays in sight above the composer (${JSON.stringify(seen)})`);
    await keyboardDown();

    // Someone reading further up stays where they were.
    const top = () => sheet.locator(".turn").first().evaluate((turn) => Math.round(turn.getBoundingClientRect().top));
    await sheet.locator(".turn").first().evaluate((turn) => turn.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(100);
    const before = await top();
    await sheet.locator(".composer textarea").focus();
    await keyboardUp();
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-keyboard"));
    await page.waitForTimeout(150);
    assert.equal(await top(), before, "a reader further up is not taken to the end");
    await keyboardDown();

    // The note's own words still follow the slide, as before (notes-mobile.e2e.mjs).
    await sheet.locator(".talk-head").getByRole("button", { name: words.close, exact: true }).tap();
    await page.locator(".workspace:not([data-sheet])").waitFor();
    await page.locator(".nt-doc").tap();
    await keyboardUp();
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-keyboard"));
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.testKeyboard.rootScrolls), 0, "typing in the note, the slide is the browser's");
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--vv-top")), `${KEYBOARD.offset}px`);
  });
}
