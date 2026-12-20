/** A PDF put in a page (docs/design/notes-interaction.md §3.2, pdfPages.ts): `![[slides.pdf]]` is a card with its first
 * page small, its name and its number of pages; pressed, it opens under the card to read, page under page, each drawn
 * as it comes near and let go of when far; from there over the whole window and back. `![[slides.pdf#page=3]]` is
 * that page as a picture and opens the reader there. A file that is not a PDF PDF.js opens stays a file's chip.
 * The pages are drawn in the browser: the file is asked for in parts, the character map a Chinese font names is
 * fetched from beside the interface, and nothing is asked of another site. The PDFs are made here, by hand.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

/** A PDF of `count` pages, 300 × 400: each says "Slide N" over a blue block. The first also has two Chinese characters
 * in a font the PDF only names (STSong-Light, with the predefined map UniGB-UCS2-H): drawing them needs that map.
 * It carries 400 KB no page uses, as a lecture carries its other pages' pictures: a reader that takes only what it
 * draws leaves them where they are. */
function slides(count) {
  const objects = [];
  const add = (object) => { objects.push(object); return objects.length; };
  const catalog = add(""), tree = add("");
  const latin = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const described = add("<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>");
  const descendant = add(`<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor ${described} 0 R /DW 1000 >>`);
  const chinese = add(`<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [${descendant} 0 R] >>`);
  add(`<< /Length 400000 >>\nstream\n${"0".repeat(400000)}\nendstream`);
  const kids = Array.from({ length: count }, (_, index) => {
    const stream = `0.2 0.4 0.8 rg 30 40 240 120 re f 0 g BT /F1 28 Tf 30 340 Td (Slide ${index + 1}) Tj ET${index === 0 ? " BT /F2 24 Tf 30 250 Td <4E2D6587> Tj ET" : ""}`;
    const contents = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    return add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 300 400] /Contents ${contents} 0 R /Resources << /Font << /F1 ${latin} 0 R /F2 ${chinese} 0 R >> >> >>`);
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => { const at = body.length; body += `${index + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

const WORDS = {
  en: { pages: "PDF · 12 pages", at: (n) => `Page ${n} of 12`, third: "slides.pdf · page 3", close: "Close", full: "Full screen", back: "Exit full screen" },
  zh: { pages: "PDF · 12 页", at: (n) => `第 ${n} / 12 页`, third: "slides.pdf · 第 3 页", close: "收起", full: "全屏", back: "退出全屏" },
};
const PAGE = ["Slides:", "", "![[slides.pdf]]", "", "One page of it:", "", "![[slides.pdf#page=3]]", "", "![[broken.pdf]]", "", "After.", ""].join("\n");

/** Whether a canvas has anything drawn on it that is not white. */
const inked = (canvas) => {
  const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0 && (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200)) return true;
  return false;
};

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 390]) {
    test(`Notes (${locale}, ${width}px): a PDF is a card that opens to read in the page`, async (t) => {
      const browser = await chrome(t);
      const { dataDir, serve } = throwawayWorld(t, "notes-pdf");
      const root = join(dataDir, "Notes");
      const notes = createNotesModule({ defaultRoot: root });
      const { home, base } = await serve({ modules: [notes] });
      const w = WORDS[locale];
      mkdirSync(root, { recursive: true });
      writeFileSync(join(root, "Deck.md"), PAGE);
      writeFileSync(join(root, "slides.pdf"), slides(12));
      writeFileSync(join(root, "broken.pdf"), "%PDF-1.4\nnot really\n");
      indexLibrary(home.world, notes.library(home.world).library);
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: phone ? 740 : 900 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
      const outside = [], answers = [];
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => { outside.push(route.request().url()); return route.abort(); });
      context.on("response", (response) => answers.push({ path: new URL(response.url()).pathname, status: response.status(), type: response.headers()["content-type"] ?? "" }));
      const tab = await context.newPage();
      tab.setDefaultTimeout(8000);
      const refused = [];
      tab.on("console", (message) => { if (/Content Security Policy|Refused to/i.test(message.text())) refused.push(message.text().slice(0, 200)); });
      await tab.goto(`${base}/#p=note.list&item=Deck`);
      const doc = tab.locator(".nt-doc");

      // The card: its name, its pages, its first page drawn small.
      const card = doc.locator(".nt-pdf-card", { hasText: "slides.pdf" });
      await card.locator(".nt-card-sub", { hasText: w.pages }).waitFor();
      assert.equal(await card.locator(".nt-card-title").innerText(), "slides.pdf");
      await card.locator(".nt-pdf-thumb[data-drawn] canvas").waitFor();
      assert.ok(await card.locator(".nt-pdf-thumb canvas").evaluate(inked), "the first page is drawn on the card");
      // One page of it, as a picture as wide as the page gives it.
      const sheet = doc.locator(".nt-pdf-sheet");
      await sheet.locator(".nt-pdf-thumb[data-drawn] canvas").waitFor();
      assert.equal(await sheet.locator(".nt-pdf-tag").innerText(), w.third);
      assert.ok(await sheet.locator("canvas").evaluate(inked));
      // What is not a PDF that opens: the file, as a file. (Nothing of a PDF is asked for until it is near the screen.)
      await doc.getByText("After.").scrollIntoViewIfNeeded();
      await doc.locator(".nt-pdf-none a.nt-file", { hasText: "broken.pdf" }).waitFor();
      await doc.getByText("Slides:").scrollIntoViewIfNeeded();

      // Inside the page's column, nothing wider than the window, the picture no taller than its page's shape.
      const fits = await tab.evaluate(() => {
        const column = document.querySelector(".nt-doc").getBoundingClientRect();
        const inside = [...document.querySelectorAll(".nt-pdf, .nt-pdf-none")].every((one) => { const box = one.getBoundingClientRect(); return box.left >= column.left - 1 && box.right <= column.right + 1; });
        const picture = document.querySelector(".nt-pdf-sheet").getBoundingClientRect();
        return inside && document.documentElement.scrollWidth <= innerWidth && Math.abs(picture.height / picture.width - 400 / 300) < 0.03 && picture.height <= innerHeight * 0.7 + 2;
      });
      assert.ok(fits);
      if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `notes-pdf-${locale}-${width}.png`) });
      await setTimeout(800);
      assert.equal(readFileSync(join(root, "Deck.md"), "utf8"), PAGE, "looking writes nothing");

      // Drawn in the browser: the file came in parts, the Chinese font's map from beside the interface, PDF.js's
      // worker as a script, and nothing was asked of another site or refused by the page's own rules.
      const file = answers.filter((one) => one.path === "/api/notes/file");
      assert.ok(file.some((one) => one.status === 206), `the PDF was asked for in parts: ${file.map((one) => one.status).join(" ")}`);
      assert.ok(answers.some((one) => /\/assets\/pdfjs-[\d.]+\/cmaps\/UniGB-UCS2-H\.bcmap$/.test(one.path) && one.status === 200), "the character map was fetched");
      const worker = answers.find((one) => /\/assets\/pdf\.worker\.min-[\w-]+\.mjs$/.test(one.path));
      assert.ok(worker && worker.status === 200 && /^text\/javascript/.test(worker.type), `the worker is served as a script: ${JSON.stringify(worker)}`);
      assert.deepEqual(outside, []);
      assert.deepEqual(refused, []);

      // Printed: the card is a line, the page its picture; nothing of the reader.
      const printed = await tab.evaluate(() => {
        window.dispatchEvent(new Event("beforeprint"));
        const copy = document.getElementById("nt-print");
        const said = { lines: [...copy.querySelectorAll(".nt-print-played")].map((one) => one.textContent), picture: copy.querySelector("img.nt-print-sheet")?.src.slice(0, 22), alt: copy.querySelector("img.nt-print-sheet")?.alt, left: copy.querySelectorAll(".nt-pdf, canvas").length };
        window.dispatchEvent(new Event("afterprint"));
        return said;
      });
      assert.deepEqual(printed, { lines: [`slides.pdf · ${w.pages}`], picture: "data:image/png;base64,", alt: w.third, left: 0 });

      // Pressed, the card opens under itself: every page has its place, the first is drawn, the line says where.
      await card.click();
      const reader = doc.locator(".nt-pdf-reader");
      await reader.locator(".nt-pdf-page").first().locator("canvas").waitFor();
      assert.equal(await card.getAttribute("aria-expanded"), "true");
      assert.equal(await reader.locator(".nt-pdf-page").count(), 12);
      assert.equal(await reader.locator(".nt-pdf-where").innerText(), w.at(1));
      assert.deepEqual(await reader.locator(".nt-pdf-acts button").allInnerTexts(), [w.close, w.full]);
      const windowed = await reader.locator(".nt-pdf-pages").evaluate((node) => ({ height: node.clientHeight, scrolls: node.scrollHeight > node.clientHeight * 3, inside: node.getBoundingClientRect().right <= innerWidth }));
      assert.ok(windowed.height <= 600 && windowed.scrolls && windowed.inside, JSON.stringify(windowed));
      // The card, the line that says where, and the top of the pages are on screen together.
      const together = await tab.evaluate(() => {
        const card = document.querySelector(".nt-pdf-card").getBoundingClientRect(), bar = document.querySelector(".nt-pdf-bar").getBoundingClientRect(), pages = document.querySelector(".nt-pdf-pages").getBoundingClientRect();
        return bar.top >= card.bottom - 1 && pages.top >= bar.bottom - 1 && bar.bottom <= innerHeight && card.top >= 0;
      });
      assert.ok(together);
      if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `notes-pdf-${locale}-${width}-open.png`) });
      // To the end: the last page is drawn, the first let go of, and the line follows.
      await reader.locator(".nt-pdf-pages").evaluate((node) => { node.scrollTop = node.scrollHeight; });
      await reader.locator(".nt-pdf-where", { hasText: w.at(12) }).waitFor();
      await reader.locator(".nt-pdf-page").last().locator("canvas").waitFor();
      assert.ok(await reader.locator(".nt-pdf-page").last().locator("canvas").evaluate(inked));
      await tab.waitForFunction(() => !document.querySelector(".nt-pdf-page canvas")?.closest("[data-page='1']"));
      assert.ok(await reader.locator(".nt-pdf-page canvas").count() <= 6, "only the pages near the window are kept drawn");

      // Over the whole window, at the same page; Escape comes back to the page, still there.
      await reader.getByRole("button", { name: w.full, exact: true }).click();
      const full = tab.locator("dialog.nt-pdf-full[open]");
      await full.waitFor();
      assert.deepEqual(await full.locator(".nt-pdf-acts button:visible").allInnerTexts(), [w.back]);
      const covers = await full.evaluate((node) => { const box = node.getBoundingClientRect(); return box.left === 0 && box.top === 0 && Math.round(box.width) === innerWidth && Math.round(box.height) === innerHeight; });
      assert.ok(covers, "the reader covers the window");
      await full.locator(".nt-pdf-where", { hasText: /1[12]/ }).waitFor();
      await full.locator(".nt-pdf-page").last().locator("canvas").waitFor();
      // Wider now, the page is drawn again at that width, not the small drawing stretched.
      await tab.waitForFunction(() => { const canvas = document.querySelector("dialog.nt-pdf-full .nt-pdf-page:last-child canvas"); return canvas && canvas.width >= canvas.clientWidth * Math.min(devicePixelRatio, 2) * 0.95; });
      if (process.env.SHOTS) await tab.screenshot({ path: join(process.env.SHOTS, `notes-pdf-${locale}-${width}-full.png`) });
      await tab.keyboard.press("Escape");
      await tab.waitForFunction(() => !document.querySelector("dialog.nt-pdf-full"));
      await doc.locator(".nt-pdf .nt-pdf-reader .nt-pdf-where", { hasText: /1[12]/ }).waitFor();
      assert.deepEqual(await reader.locator(".nt-pdf-acts button").allInnerTexts(), [w.close, w.full]);
      // Closed: the card alone again.
      await reader.getByRole("button", { name: w.close, exact: true }).click();
      assert.equal(await doc.locator(".nt-pdf-reader").count(), 0);
      assert.equal(await card.getAttribute("aria-expanded"), "false");

      // The page put in as a picture opens the reader at that page.
      await sheet.click();
      await doc.locator(".nt-pdf-reader .nt-pdf-where", { hasText: w.at(3) }).waitFor();
      await doc.locator(".nt-pdf-reader .nt-pdf-page[data-page='3'] canvas").waitFor();
      assert.equal(readFileSync(join(root, "Deck.md"), "utf8"), PAGE, "reading writes nothing");
      assert.deepEqual(refused, []);
    });
  }
}
