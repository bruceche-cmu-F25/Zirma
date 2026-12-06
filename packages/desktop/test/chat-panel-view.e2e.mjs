/** Zirma's panel beside a page, with a long reply (a table, code with copy buttons) and a picture sent with the
 * question: the window never scrolls past its own height, the table reads by rows and columns, and the picture opens
 * over the page (not in place of it: a phone's home-screen app has no back button). Run with Chrome installed and
 * ZIRMA_UI_DIR pointing at a Vite build; SHOTS=<dir> keeps screenshots. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

const rows = (zh) => Array.from({ length: 12 }, (_, i) => zh ? `| 问题 ${i + 1}：同组一个分区能给几个消费者？ | **同一时间最多一个**；但一个消费者可以负责多个分区 |` : `| Question ${i + 1}: how many consumers per partition? | **At most one at a time**; one consumer may own several |`).join("\n");
const reply = (zh) => `${zh ? "## 1. RUN：构建镜像时执行" : "## 1. RUN: at build time"}\n\n\`\`\`dockerfile\nRUN apt-get update && apt-get install -y curl\nRUN pip install flask\n\`\`\`\n\n${zh ? "| 考点 | 答题要点 |" : "| Point | Answer |"}\n| --- | --- |\n${rows(zh)}\n\n\`\`\`dockerfile\nCMD ["python", "app.py"]\n\`\`\`\n${"\n…\n".repeat(12)}`;

for (const locale of ["zh", "en"]) {
  test(`Zirma's panel (${locale}): no scroll past the window, a clear table, a picture over the page`, async (t) => {
    const zh = locale === "zh";
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-panel-view-test-"));
    const home = openHome({
      dataDir, modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })],
      engine: { submit: async () => ({ reply: reply(zh) }) },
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
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;

    const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, locale: zh ? "zh-CN" : "en-US" });
    page.setDefaultTimeout(8000);
    await page.goto(base + "/#p=note.list");
    await page.locator("main.page > .ask .ask-form [role=combobox]").waitFor();
    await page.keyboard.press("Meta+.");
    const panel = page.locator(".zirma");
    const composer = panel.locator(".composer");
    await composer.locator("textarea").waitFor();
    // The panel slides out first, and what is in it is put in place again while it does: a file given to the input
    // before then goes to one that is thrown away. Wait for the panel to be out.
    await page.waitForFunction(() => !document.querySelector(".workspace")?.dataset.moving);
    const picture = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#7f97b8" } }).png().toBuffer();
    await composer.locator('input[type="file"]').setInputFiles({ name: "kafka.png", mimeType: "image/png", buffer: picture });
    await composer.locator(".attach-chip[data-state=ready]").waitFor().catch(async (error) => {
      const chips = await composer.locator(".attach-chip").evaluateAll((all) => all.map((chip) => `${chip.getAttribute("data-state")}: ${chip.textContent?.trim()}`));
      throw new Error(`the picture did not get ready; its chip: ${JSON.stringify(chips)}`, { cause: error });
    });
    await composer.locator("textarea").fill(zh ? "帮我整理考点" : "List the exam points");
    await composer.locator("textarea").press("Enter");
    await panel.locator(".reply-text .md-table").waitFor();
    await page.waitForTimeout(300);

    // A long reply with copy buttons: the window stays its own height (no scrollbar onto nothing).
    const [height, inner] = await page.evaluate(() => [document.scrollingElement.scrollHeight, innerHeight]);
    assert.equal(height, inner, "the window does not scroll");
    const head = await panel.locator(".md th").first().evaluate((node) => getComputedStyle(node).backgroundColor);
    assert.notEqual(head, "rgba(0, 0, 0, 0)", "the table's head is tinted");
    if (shots) {
      await panel.locator(".md-table").scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(shots, `panel-table-${locale}.png`) });
    }

    // The picture sent with the question opens over the page; the page stays where it was.
    const url = page.url();
    const chip = panel.locator(".sent-files .attach-open");
    await chip.click();
    const view = page.getByRole("dialog", { name: "kafka.png" });
    await view.waitFor();
    assert.equal(page.url(), url, "no navigation away from the app");
    const shown = await view.locator("img").boundingBox();
    assert.ok(shown.width > 400, "shown large");
    if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `panel-picture-${locale}.png`) }); }
    await page.keyboard.press("Escape");
    await view.waitFor({ state: "detached" });

    // On a phone, in a chat: the picture fits the screen, the close button is in reach, and the chat is still there.
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, locale: zh ? "zh-CN" : "en-US" });
    phone.setDefaultTimeout(8000);
    await phone.goto(base + "/#p=core.chat");
    await phone.getByRole("button", { name: zh ? "新对话" : "New conversation" }).tap();
    const box = phone.locator(".composer").last();
    await box.locator("textarea").waitFor();
    await box.locator('input[type="file"]').setInputFiles({ name: "kafka.png", mimeType: "image/png", buffer: picture });
    await box.locator(".attach-chip[data-state=ready]").waitFor();
    await box.locator("textarea").fill(zh ? "看看这张图" : "Look at this picture");
    await box.locator("textarea").press("Enter");
    const sent = phone.locator(".sent-files .attach-open").last();
    await sent.waitFor();
    await phone.locator(".reply-text").last().waitFor();
    await phone.waitForFunction(() => location.hash.includes("c="));
    const before = phone.url();
    await sent.tap();
    const onPhone = phone.getByRole("dialog", { name: "kafka.png" });
    await onPhone.waitFor();
    const [shownOnPhone, close] = await Promise.all([onPhone.locator("img").boundingBox(), onPhone.getByRole("button").boundingBox()]);
    assert.ok(shownOnPhone.x >= 0 && shownOnPhone.x + shownOnPhone.width <= 390 && shownOnPhone.y + shownOnPhone.height <= 800, JSON.stringify(shownOnPhone));
    assert.ok(close.x + close.width <= 390 && close.y >= 0 && close.width >= 40);
    if (shots) { await phone.waitForTimeout(250); await phone.screenshot({ path: join(shots, `panel-picture-${locale}-phone.png`) }); }
    await onPhone.getByRole("button").tap();
    await onPhone.waitFor({ state: "detached" });
    assert.equal(phone.url(), before, "back in the chat, where it was");
    assert.ok(await sent.isVisible());
  });
}
