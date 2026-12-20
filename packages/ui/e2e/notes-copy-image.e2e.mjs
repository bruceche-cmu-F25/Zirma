/** A picture copied out of a page is the picture: pasted into another site or app, what arrives is an image (as when a
 * browser copies one), not its name. It went out as `<a>IMG_4617.png</a>`, the editor's own way of writing the node.
 * Pasted back into a page it is the same `![[name]]`, not a second copy of the file. On a phone and a computer, in
 * Chinese and English. Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import sharp from "sharp";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

/** Another site, with a box that says what was pasted into it. */
const OTHER = "https://elsewhere.test/";
const OTHER_PAGE = `<!doctype html><div id="box" contenteditable style="min-height:200px">here</div><script>
  box.addEventListener("paste", (event) => {
    event.preventDefault();
    const files = [...event.clipboardData.files];
    window.pasted = { types: [...event.clipboardData.types], files: files.map((file) => file.type), html: event.clipboardData.getData("text/html") };
    window.size = files[0] ? createImageBitmap(files[0]).then((bitmap) => [bitmap.width, bitmap.height]) : null;
  });
</script>`;

for (const locale of ["en", "zh"]) for (const width of [390, 1180]) {
  test(`Notes (${locale}, ${width}px): a picture copied out of a page pastes elsewhere as the picture`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-copy-image");
    const root = join(dataDir, "Notes");
    mkdirSync(join(root, "Attachments"), { recursive: true });
    await sharp({ create: { width: 640, height: 320, channels: 3, background: "#778dad" } }).png().toFile(join(root, "Attachments", "IMG_4617.png"));
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root })] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const log = (await op("note.create", { title: "Log" })).id;
    const day = (await op("note.create", { title: "Dec 9", parent: log, body: "Above.\n\n![[IMG_4617.png]]\n\nBelow." })).id;
    const phone = width < 800;
    const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: phone, hasTouch: phone, locale });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: OTHER });
    await context.route(`${OTHER}**`, (route) => route.fulfill({ contentType: "text/html", body: OTHER_PAGE }));
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(day)}`);
    const doc = page.locator(".nt-doc");
    const image = doc.locator('.nt-embed img[alt="IMG_4617.png"]');
    await page.waitForFunction(() => document.querySelector(".nt-embed img")?.naturalWidth > 0);

    // Picked, and copied: the clipboard holds the picture, and as HTML the picture at its full address.
    await image.click();
    await page.waitForFunction(() => document.querySelector(".ProseMirror-selectednode.nt-embed") !== null);
    await page.keyboard.press("ControlOrMeta+C");
    const read = () => page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      if (!item?.types.includes("image/png")) return { types: item?.types ?? [] };
      const bitmap = await createImageBitmap(await item.getType("image/png"));
      return { types: item.types, size: [bitmap.width, bitmap.height], html: await (await item.getType("text/html")).text() };
    });
    let held = await read();
    for (let i = 0; i < 50 && !held.size; i++) { await setTimeout(100); held = await read(); }
    assert.deepEqual(held.size, [640, 320], `the picture itself, whole: ${held.types}`);
    assert.match(held.html, new RegExp(`<img[^>]+src="${base}/api/notes/file\\?name=IMG_4617\\.png`), held.html);

    // Pasted on another site: a picture arrives.
    const other = await context.newPage();
    await other.goto(OTHER);
    await other.locator("#box").click();
    await other.keyboard.press("ControlOrMeta+V");
    await other.waitForFunction(() => window.pasted);
    const pasted = await other.evaluate(async () => ({ ...window.pasted, size: await window.size }));
    assert.deepEqual(pasted.files, ["image/png"], JSON.stringify(pasted.types));
    assert.deepEqual(pasted.size, [640, 320]);
    await other.close();

    // Pasted back into the page, under "Below.": the same picture, and no second file kept.
    const file = () => readFileSync(join(root, "Log", "Dec 9.md"), "utf8");
    await doc.locator("p", { hasText: "Below." }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ControlOrMeta+V");
    await doc.locator('.nt-embed img[alt="IMG_4617.png"]').nth(1).waitFor();
    for (let i = 0; i < 100 && (file().match(/!\[\[IMG_4617\.png\]\]/g) ?? []).length < 2; i++) await setTimeout(100);
    assert.equal((file().match(/!\[\[IMG_4617\.png\]\]/g) ?? []).length, 2, file());
    assert.deepEqual(readdirSync(join(root, "Attachments")), ["IMG_4617.png"], "no second copy of the file");
  });
}
