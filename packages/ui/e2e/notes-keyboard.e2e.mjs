/** What a phone keeps in reach while a page is written in (docs/design/notes-interaction.md §6, keyboardBar.tsx): the
 * dock's own two bubbles, over the keyboard, with a note's few tools in the pill. A to-do with one press (words again
 * with a second, a nested item keeping its depth); something brought in through the phone's own chooser, put where
 * the cursor is; the keyboard put away; and Zirma in its circle, which takes the cursor to Zirma's line. They look as
 * the dock does, sit just over the keyboard with the cursor's line in sight above, and no press on them takes the
 * cursor out of the words. There is no list of ours on a phone: the rest is typed, or done at a computer.
 * Headless Chrome has no keyboard: the test plays one the way notes-mobile.e2e.mjs does (a shorter visual viewport).
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld, settled } from "./browser.mjs";

const WORDS = {
  en: { bar: "Tools while writing", todo: "To-do", add: "Bring in a photo or a file", hide: "Hide the keyboard", ask: "Ask Zirma" },
  zh: { bar: "写字时的工具", todo: "待办", add: "放进来：照片、拍照或文件", hide: "收起键盘", ask: "问 Zirma" },
};
const PAGE = ["First line.", "", "- an item", "    - a nested item", "", ...Array.from({ length: 24 }, () => ["A paragraph in a long note.", ""]).flat(), "Last line.", ""].join("\n");
/** A PNG of one pixel, as a photo picked on the phone. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

for (const [locale, width] of [["en", 320], ["zh", 390]]) {
  test(`Notes (${locale}, ${width}px): the dock's two bubbles over the phone's keyboard hold a note's few tools`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-keyboard");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base } = await serve({ modules: [notes] });
    const w = WORDS[locale];
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "Mobile.md"), PAGE);
    writeFileSync(join(root, "Empty.md"), "");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const file = () => readFileSync(join(root, "Mobile.md"), "utf8");

    const context = await browser.newContext({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true, locale: locale === "en" ? "en-US" : "zh-CN" });
    await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      const viewport = window.visualViewport;
      const keyboard = { height: null, offset: 0 };
      const height = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height").get;
      Object.defineProperties(viewport, { height: { get: () => keyboard.height ?? height.call(viewport) }, offsetTop: { get: () => keyboard.offset } });
      window.testKeyboard = keyboard;
    });
    /** The keyboard up (the visible part 325 tall, panned 36 down, as iOS does) or down. */
    const keyboard = async (up) => {
      await page.evaluate((shown) => {
        Object.assign(window.testKeyboard, shown ? { height: 325, offset: 36 } : { height: null, offset: 0 });
        visualViewport.dispatchEvent(new Event("resize"));
        visualViewport.dispatchEvent(new Event("scroll"));
      }, up);
      await page.waitForFunction((shown) => document.documentElement.hasAttribute("data-keyboard") === shown, up);
      await page.waitForTimeout(150);
    };
    const inWords = () => page.evaluate(() => !!document.activeElement?.closest(".nt-doc"));

    await page.goto(`${base}/#p=note.list&item=Mobile`);
    const doc = page.locator(".nt-doc");
    const bar = page.locator(".nt-kbar");
    await doc.getByText("First line.").waitFor();
    // What the dock's bubbles measure, with no keyboard up: the note's two are to be the same.
    const dock = await page.evaluate(() => {
      const pill = document.querySelector(".dock .dock-tabs").getBoundingClientRect(), zirma = document.querySelector(".dock .dock-zirma").getBoundingClientRect();
      return { pill: pill.height, zirma: [zirma.width, zirma.height], left: pill.left, right: innerWidth - zirma.right };
    });
    assert.equal(await bar.count(), 0, "nothing of it before the page is written in");
    await doc.getByText("Last line.").tap();
    await page.keyboard.press("End");
    assert.equal(await bar.isVisible(), false, "nor with the cursor in it while no keyboard is up");
    await keyboard(true);

    // Two bubbles, as the dock's: a pill of three at the left, Zirma's circle at the right; nothing else.
    await bar.waitFor();
    assert.equal(await bar.getAttribute("aria-label"), w.bar);
    const pill = bar.locator(".dock-tabs"), zirma = bar.locator(".dock-zirma");
    assert.deepEqual(await pill.locator("button").evaluateAll((all) => all.map((one) => one.getAttribute("aria-label"))), [w.todo, w.add, w.hide]);
    assert.equal(await zirma.getAttribute("aria-label"), w.ask);
    assert.equal(await bar.locator(":scope > *").count(), 2);
    assert.equal(await page.locator(".dock").evaluate((node) => getComputedStyle(node).opacity === "0" || getComputedStyle(node).display === "none"), true, "the dock itself is out of sight meanwhile");
    const placed = await page.evaluate(() => {
      const box = document.querySelector(".nt-kbar").getBoundingClientRect();
      const pill = document.querySelector(".nt-kbar .dock-tabs").getBoundingClientRect(), zirma = document.querySelector(".nt-kbar .dock-zirma").getBoundingClientRect();
      const caret = getSelection().getRangeAt(0).getBoundingClientRect();
      const keys = [...document.querySelectorAll(".nt-kbar .dock-tabs button")].map((one) => one.getBoundingClientRect());
      const foot = visualViewport.offsetTop + visualViewport.height;
      return {
        overKeyboard: Math.abs(box.bottom - foot) <= 1 && zirma.bottom <= foot - 6,
        caretAbove: caret.bottom <= box.top && caret.top >= visualViewport.offsetTop,
        pill: pill.height, zirma: [zirma.width, zirma.height], left: pill.left, right: innerWidth - zirma.right,
        apart: zirma.left - pill.right >= 12, fingers: keys.every((key) => key.width >= 44 && key.height >= 44),
        // No band behind them: the page shows through.
        clear: getComputedStyle(document.querySelector(".nt-kbar")).backgroundColor === "rgba(0, 0, 0, 0)",
      };
    });
    assert.deepEqual(placed, { overKeyboard: true, caretAbove: true, pill: dock.pill, zirma: dock.zirma, left: dock.left, right: dock.right, apart: true, fingers: true, clear: true });
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-kbar-${locale}-${width}.png`) });

    // A to-do with one press, words again with a second; the cursor stays in the words and the keyboard up.
    const press = (label) => bar.getByRole("button", { name: label, exact: true });
    await press(w.todo).tap();
    await doc.locator(".nt-item.nt-task", { hasText: "Last line." }).waitFor();
    assert.equal(await press(w.todo).getAttribute("aria-pressed"), "true");
    assert.ok(await inWords());
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-kbar-${locale}-${width}-todo.png`) });
    await press(w.todo).tap();
    await doc.locator("p", { hasText: "Last line." }).waitFor();
    assert.equal(await press(w.todo).getAttribute("aria-pressed"), "false");
    assert.ok(await inWords() && await page.evaluate(() => document.documentElement.hasAttribute("data-keyboard")));

    // A nested list item made a to-do stays nested.
    await doc.getByText("a nested item").scrollIntoViewIfNeeded();
    await doc.getByText("a nested item").tap();
    await page.waitForFunction((label) => document.querySelector(`.nt-kbar button[aria-label="${label}"]`)?.getAttribute("aria-pressed") === "false", w.todo);
    await press(w.todo).tap();
    const nested = doc.locator(".nt-item.nt-task", { hasText: "a nested item" });
    await nested.waitFor();
    assert.equal(await nested.evaluate((node) => node.style.getPropertyValue("--depth")), "1");
    for (let i = 0; i < 50 && !file().includes("- [ ] a nested item"); i++) await setTimeout(100);
    assert.match(file(), /^- an item\n {2,4}- \[ \] a nested item$/m);

    // Something brought in: the phone's own chooser, for anything (it offers its photos, its camera, its files); what
    // is picked lands where the cursor is. No list of ours opens for it.
    await doc.getByText("Last line.").scrollIntoViewIfNeeded();
    await doc.getByText("Last line.").tap();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    const chooser = page.waitForEvent("filechooser");
    await press(w.add).tap();
    const picked = await chooser;
    assert.equal(await picked.element().getAttribute("accept"), null);
    assert.equal(await page.locator(".nt-slash, .nt-ksheet").count(), 0);
    await picked.setFiles({ name: "board.png", mimeType: "image/png", buffer: PIXEL });
    await doc.locator(".nt-embed img").waitFor();
    for (let i = 0; i < 50 && !file().includes("![[board.png]]"); i++) await setTimeout(100);
    assert.ok(file().trimEnd().endsWith("Last line.\n\n![[board.png]]"), file().slice(-60));

    // The rest of the list is still a `/` away, for when it is wanted on a phone.
    await doc.getByText("First line.").scrollIntoViewIfNeeded();
    await doc.getByText("First line.").tap();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("/");
    await page.locator(".nt-slash").waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");

    // Zirma: with no words picked, the cursor goes to Zirma's line; the bubbles are the words', so they go, and the
    // dock's own are in their place, Zirma at the head of its line (shell/Dock.tsx).
    await bar.waitFor();
    const before = await zirma.boundingBox();
    await zirma.tap();
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "combobox" && !document.activeElement.closest(".nt-doc"));
    assert.equal(await bar.count(), 0);
    await settled(page.locator(".dock"));
    const line = await page.locator(".dock .dock-line").boundingBox(), after = await page.locator(".dock .dock-zirma").boundingBox();
    assert.ok(Math.abs(line.x + line.width - before.x - before.width) <= 1 && Math.abs(line.y + line.height - before.y - before.height) <= 2, `the line opens where Zirma was: ${JSON.stringify([before, line])}`);
    assert.ok(Math.abs(after.x - line.x) <= 1, `Zirma is at its head: ${JSON.stringify([line, after])}`);

    // The keyboard put away: the cursor leaves the words (a phone's keyboard goes down with it), and the bubbles with it.
    await doc.getByText("First line.").tap();
    await bar.waitFor();
    await press(w.hide).tap();
    await page.waitForFunction(() => !document.activeElement?.closest(".nt-doc"));
    await keyboard(false);
    assert.equal(await bar.count(), 0);
    assert.equal(await page.locator(".dock").evaluate((node) => getComputedStyle(node).display !== "none" && getComputedStyle(node).opacity !== "0"), true, "the dock is back");

    // An empty page: its hint is written in its empty first line, so a tap on it puts the cursor in the words, and the
    // bubbles come with the keyboard.
    await page.goto(`${base}/#p=note.list&item=Empty`);
    await page.locator(".nt-start").waitFor();
    await page.locator(".nt-doc > :first-child").tap();
    await page.waitForFunction(() => !!document.activeElement?.closest(".nt-doc"));
    await keyboard(true);
    await bar.waitFor();
    await keyboard(false);
  });
}
