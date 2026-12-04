/** Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

for (const [locale, width] of [["en", 320], ["zh", 390]]) {
  test(`Notes (${locale}, ${width}px): the keyboard leaves the caret and commands in reach, and picture sizes persist`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-mobile-test-"));
    const root = join(dataDir, "Notes");
    const home = openHome({
      dataDir, modules: [createNotesModule({ defaultRoot: root })],
      engine: { submit: async () => assert.fail("Unexpected engine call") },
    });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const made = await fetch(`${base}/api/ops/note.create`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: "seed", input: { title: "Mobile" } }),
    }).then(response => response.json());
    assert.equal(made.result?.id, "Mobile");
    const note = join(root, "Mobile.md");
    const attachments = join(root, "Attachments");
    mkdirSync(attachments, { recursive: true });
    await sharp({ create: { width: 640, height: 320, channels: 3, background: "#778dad" } }).png().toFile(join(attachments, "sample.png"));
    appendFileSync(note, `\n![[sample.png|180]]\n\n![An image](Attachments/sample.png "Caption")\n\n${"A paragraph in a long note.\n\n".repeat(25)}The last line.\n`);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true, locale });
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      const viewport = window.visualViewport;
      // Headless Chrome has no OS keyboard. Simulate iOS exposing a shorter, panned visual viewport.
      const keyboard = { height: null, offset: 0, rootScrolls: 0 };
      const height = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height").get;
      Object.defineProperties(viewport, {
        height: { get: () => keyboard.height ?? height.call(viewport) },
        offsetTop: { get: () => keyboard.offset },
      });
      const scrollTo = window.scrollTo.bind(window);
      window.scrollTo = (...args) => { keyboard.rootScrolls++; return scrollTo(...args); };
      window.testKeyboard = keyboard;
    });
    await page.goto(base + "/#p=note.list");
    await page.locator(".nt-row", { hasText: "Mobile" }).tap();
    const last = page.locator(".nt-doc p", { hasText: "The last line." });
    await last.tap();
    await page.keyboard.press("End");
    await page.evaluate(() => {
      Object.assign(window.testKeyboard, { height: 325, offset: 36, rootScrolls: 0 });
      visualViewport.dispatchEvent(new Event("resize"));
      visualViewport.dispatchEvent(new Event("scroll"));
    });
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-keyboard"));
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.testKeyboard.rootScrolls), 0, "the app does not fight the browser's viewport pan");
    assert.equal(await page.locator(".dock").isVisible(), false);
    await page.waitForFunction(() => {
      const caret = getSelection().getRangeAt(0).getBoundingClientRect();
      const scroll = document.querySelector(".nt-scroll").getBoundingClientRect();
      return caret.top >= scroll.top && caret.bottom <= scroll.bottom - 8;
    });
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("/");
    const menu = page.locator(".nt-slash");
    await menu.waitFor();
    const menuFits = await menu.evaluate(node => {
      const menu = node.getBoundingClientRect();
      const scroll = node.closest(".nt-scroll").getBoundingClientRect();
      return menu.left >= scroll.left && menu.right <= scroll.right && menu.top >= scroll.top && menu.bottom <= scroll.bottom;
    });
    assert.ok(menuFits, "the slash menu fits above the keyboard");
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-keyboard-${locale}.png`) });
    await menu.getByRole("option", { name: locale === "en" ? "Text" : "正文", exact: true }).tap();
    await menu.waitFor({ state: "hidden" });
    await page.evaluate(() => {
      Object.assign(window.testKeyboard, { height: null, offset: 0 });
      visualViewport.dispatchEvent(new Event("resize"));
    });

    const wiki = page.locator(".nt-doc .nt-embed").first();
    const markdown = page.locator(".nt-doc .nt-embed").nth(1);
    const imageWidth = (embed) => embed.locator("img").evaluate(node => node.getBoundingClientRect().width);
    await wiki.locator("img").tap();
    assert.equal(await imageWidth(wiki), 180, "read an existing width annotation");
    const resize = wiki.getByRole("slider", { name: locale === "en" ? "Image width" : "图片宽度" });
    const grip = await resize.boundingBox();
    const touch = await page.context().newCDPSession(page);
    const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - 54, y }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForFunction(() => document.querySelector(".nt-embed img").getBoundingClientRect().width === 126);
    assert.equal(await wiki.locator("img").evaluate(node => node.getBoundingClientRect().height), 63, "keep the aspect ratio");
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-image-${locale}.png`) });

    const before = await imageWidth(markdown);
    await markdown.getByRole("slider").focus();
    await page.keyboard.press("ArrowLeft");
    const after = await imageWidth(markdown);
    assert.equal(after, Math.round(before) - 10);
    const expected = `![An image|${after}](Attachments/sample.png "Caption")`;
    const deadline = Date.now() + 5000;
    while (!readFileSync(note, "utf8").includes(expected) && Date.now() < deadline) await setTimeout(50);
    const saved = readFileSync(note, "utf8");
    assert.ok(saved.includes("![[sample.png|126]]"), saved);
    assert.ok(saved.includes(expected), saved);
    await page.reload();
    if (await page.locator(".nt-row", { hasText: "Mobile" }).isVisible()) await page.locator(".nt-row", { hasText: "Mobile" }).tap();
    assert.equal(await imageWidth(wiki), 126, "the picture width survives a reload");
    assert.equal(await imageWidth(markdown), after);
  });
}
