/** A picture pasted or dropped into a page is drawn as the picture, on a phone and on a computer, and the page's file
 * keeps it as `![[name]]` on a line of its own: pasted at the end of a sentence it was saved inside it
 * (`Words.![[a.png]]`), and pasted in the middle of one it cut the sentence without a line break. The page is in a
 * folder and the picture is kept in the library's Attachments, as on the iPhone where this was seen: a screenshot
 * pasted from the photo library, named as the phone names it. Run with Chrome installed and ZIRMA_UI_DIR pointing at
 * a Vite build. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import sharp from "sharp";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

/** A tall phone screenshot, 16 bits a channel as an iPhone's are. */
const SHOT = await sharp({ create: { width: 1206, height: 2622, channels: 3, background: "#778dad" } }).toColourspace("rgb16").png().toBuffer();
const SMALL = await sharp({ create: { width: 320, height: 200, channels: 3, background: "#ad8d77" } }).png().toBuffer();

for (const locale of ["en", "zh"]) for (const width of [390, 1180]) {
  test(`Notes (${locale}, ${width}px): pasted and dropped pictures are pictures, each on a line of its own`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-paste-image");
    const root = join(dataDir, "Notes");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root })] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const log = (await op("note.create", { title: "Log" })).id;
    const day = (await op("note.create", { title: "Dec 9", parent: log, body: "First line.\n\nBefore after." })).id;
    const phone = width < 800;
    const page = await browser.newPage({ viewport: { width, height: 800 }, isMobile: phone, hasTouch: phone, locale });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(day)}`);
    const doc = page.locator(".nt-doc");
    const file = () => readFileSync(join(root, "Log", "Dec 9.md"), "utf8");
    const saved = async (text) => { for (let i = 0; i < 100 && !file().includes(text); i++) await setTimeout(100); assert.ok(file().includes(text), file()); };
    const put = (kind, name, bytes, at) => doc.evaluate((node, { kind, name, b64, at }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type: "image/png" }));
      if (kind === "paste") node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
      else node.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true }));
    }, { kind, name, b64: bytes.toString("base64"), at });
    const drawn = async (name) => {
      const image = doc.locator(`.nt-embed img[alt="${name}"]`);
      await image.waitFor();
      await page.waitForFunction((name) => document.querySelector(`.nt-embed img[alt="${name}"]`)?.naturalWidth > 0, name);
      assert.equal(await doc.locator(".nt-broken").count(), 0, "no picture fell back to its name");
      const box = await image.boundingBox();
      assert.ok(box.width > 40 && box.x + box.width <= width, `the picture is drawn inside the page: ${JSON.stringify(box)}`);
    };

    // At the end of a sentence: the sentence, then the picture on the next line.
    const first = doc.locator("p", { hasText: "First line." });
    await first.click();
    await page.keyboard.press("End");
    await put("paste", "IMG_4617.png", SHOT);
    await drawn("IMG_4617.png");
    await saved("First line.\n\n![[IMG_4617.png]]\n\nBefore after.");

    // In the middle of a sentence, just before a space: its two halves on either side of the picture, the second
    // without the space. The editor takes the caret from the page on `selectionchange`, after the keys; pasted before
    // that, the picture went in a key late (`Before |after.`), and the split before the space, whose page was never
    // saved (#262), was tested only one run in five. So the paste waits for the `selectionchange` that leaves the caret
    // at `Before|`: the editor's own listener, added first, has read it by then.
    const second = doc.locator("p", { hasText: "Before after." });
    await second.click();
    await page.keyboard.press("End");
    const caret = await page.evaluateHandle(() => ({ read: new Promise((done) => {
      const at = () => {
        const { anchorNode, anchorOffset } = getSelection();
        if (anchorNode?.textContent === "Before after." && anchorOffset === "Before".length) { document.removeEventListener("selectionchange", at); done(); }
      };
      document.addEventListener("selectionchange", at);
    }) }));
    for (let i = 0; i < " after.".length; i++) await page.keyboard.press("ArrowLeft");
    await caret.evaluate((caret) => caret.read);
    await put("paste", "board.png", SMALL);
    await drawn("board.png");
    await saved("Before\n\n![[board.png]]\n\nafter.");

    // Dropped on the first line's words: the same, a line of its own after them.
    const words = await first.boundingBox();
    await put("drop", "dropped.png", SMALL, { x: words.x + words.width - 2, y: words.y + words.height / 2 });
    await drawn("dropped.png");
    await saved("First line.\n\n![[dropped.png]]\n\n![[IMG_4617.png]]");
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-paste-image-${locale}-${width}.png`) });
  });
}
