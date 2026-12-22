/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-colors.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-links-chats.md §3
 * (K2): selected words get one of six colours or a yellow highlight from the bar over them. The bar's first button
 * says so: several colours under its A, one when the words have one, and its word beside a full-width column. It
 * opens a row of dots and a highlight; the same colour again takes it off; Escape or a press outside shuts the row;
 * ⌘⇧H highlights. The file says `<span style="color:red">` and `==…==`; the page draws the app's own hues, in light
 * and dark, and the row and the bar stay in the window and apart at a phone's width. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { title: "Logs", line: "A definition worth marking: the log is the truth.", other: "Everything else is a view of it.", red: "the log", lit: "worth marking", colour: "Colour", red_: "Red", highlight: "Highlight", buttons: ["Colour", "B", "I", "S"] },
  zh: { title: "日志", line: "要记住的定义：日志才是真相。", other: "别的都是它的一个视图。", red: "日志才是真相", lit: "要记住的定义", colour: "颜色", red_: "红", highlight: "高亮", buttons: ["颜色", "B", "I", "S"] },
};

/** No two of these boxes share any room. */
const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const inWindow = (box, size) => box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width + 0.5 && box.y + box.height <= size.height + 0.5;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): selected words take a colour or a highlight from the bar over them`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-colors");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base, op } = await serve({ modules: [notes] });
    await op("note.create", { title: words.title });
    const path = join(root, `${words.title}.md`);
    writeFileSync(path, `${words.line}\n\n${words.other}\n`);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const file = () => readFileSync(path, "utf8");
    const until = async (check, message) => {
      const end = Date.now() + 5000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(typeof message === "function" ? await message() : message);
    };
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-colors-${locale}-${name}.png`) }); };
    /** Selects `text` in the page, the way a mouse would. */
    const select = (page, text) => page.evaluate((text) => {
      const doc = document.querySelector(".nt-doc");
      doc.focus();
      const block = [...doc.children].find((one) => one.textContent.includes(text));
      if (!block) throw new Error(`not on the page: ${text}`);
      const start = block.textContent.indexOf(text), end = start + text.length;
      const range = document.createRange();
      const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let seen = 0;
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const next = seen + node.data.length;
        if (start >= seen && start <= next) range.setStart(node, start - seen);
        if (end >= seen && end <= next) { range.setEnd(node, end - seen); break; }
        seen = next;
      }
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }, text);

    for (const [scheme, size] of [["light", { width: 1180, height: 820 }], ["dark", { width: 390, height: 780 }], ["light", { width: 320, height: 640 }]]) {
      writeFileSync(path, `${words.line}\n\n${words.other}\n`);
      const page = await browser.newPage({ viewport: size, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme: scheme });
      page.setDefaultTimeout(5000);
      await page.goto(base + "/#p=note.list");
      await page.locator(".nt-row", { hasText: words.title }).first().click();
      await page.locator(".nt-doc p", { hasText: words.other }).first().waitFor();
      const where = `${scheme} ${size.width}px`;
      const bar = page.locator(".nt-bar");
      const palette = page.locator(".nt-palette");

      // The bar's first button is the colour; the row it opens has the default, six colours and the highlight.
      await select(page, words.red);
      await bar.waitFor();
      const first = await bar.locator("button").evaluateAll((buttons) => buttons.slice(0, 4).map((one) => one.getAttribute("aria-label") ?? one.textContent.trim()));
      assert.deepEqual(first, words.buttons, `${where}: colour first, then the formatting`);
      const button = bar.getByRole("button", { name: words.colour });
      const line = () => button.locator(".nt-aa-line i").evaluateAll((parts) => new Set(parts.map((one) => getComputedStyle(one).backgroundColor)).size);
      assert.equal(await line(), 4, `${where}: several colours under the A, not a line that reads as underline`);
      assert.equal(await button.locator(".nt-bar-word").isVisible(), size.width === 1180, `${where}: its word where there is room`);
      await button.click();
      await palette.waitFor();
      assert.equal(await palette.locator("button[data-color]").count(), 7, `${where}: the default and six colours`);
      const [rowBox, barBox] = [await palette.boundingBox(), await bar.boundingBox()];
      assert.ok(apart(rowBox, barBox), `${where}: the row of colours is clear of the bar`);
      assert.ok(inWindow(rowBox, size) && inWindow(barBox, size), `${where}: both in the window (${JSON.stringify({ rowBox, barBox })})`);
      // Near the top of the page the row opens under the words, never under the top bar.
      const columnTop = await page.locator(".nt-scroll").first().evaluate((one) => one.getBoundingClientRect().top);
      assert.ok(rowBox.y >= columnTop - 0.5, `${where}: the row is in the page's column, not under the top bar (${rowBox.y} < ${columnTop})`);
      await shot(page, `${scheme}-${size.width}-open`);

      // Escape shuts the row; the words stay selected, the bar stays.
      await page.keyboard.press("Escape");
      await palette.waitFor({ state: "detached" });
      assert.ok(await bar.isVisible(), `${where}: the bar is still over the words`);

      // Red: the file says the colour's name; the page draws it in a hue of its own, not the words' colour.
      await bar.getByRole("button", { name: words.colour }).click();
      await palette.getByRole("button", { name: words.red_, exact: true }).click();
      await until(() => file().includes(`<span style="color:red">${words.red}</span>`), () => `saved red: ${file()}`);
      const tint = await page.evaluate(() => {
        const coloured = document.querySelector(".nt-doc .nt-c[data-color=red]");
        const plain = document.querySelector(".nt-doc p");
        return { coloured: coloured && getComputedStyle(coloured).color, plain: getComputedStyle(plain).color };
      });
      assert.ok(tint.coloured && tint.coloured !== tint.plain, `${where}: red is drawn (${JSON.stringify(tint)})`);
      assert.ok(!(await palette.count()), `${where}: picking a colour shuts the row`);

      // The same colour again takes it off.
      await select(page, words.red);
      await until(async () => await line() === 1, `${where}: the words' own colour under the A`);
      await shot(page, `${scheme}-${size.width}-red`);
      await bar.getByRole("button", { name: words.colour }).click();
      assert.equal(await palette.getByRole("button", { name: words.red_, exact: true }).getAttribute("aria-pressed"), "true", `${where}: the words' colour is the pressed one`);
      await palette.getByRole("button", { name: words.red_, exact: true }).click();
      await until(() => !file().includes("<span") && file().includes(words.red), () => `red taken off: ${file()}`);

      // A press outside shuts the row.
      await select(page, words.red);
      await bar.getByRole("button", { name: words.colour }).click();
      await palette.waitFor();
      await page.mouse.click(size.width - 6, size.height - 6);
      await palette.waitFor({ state: "detached" });

      // ⌘⇧H highlights; the highlight is drawn behind the words.
      await select(page, words.lit);
      await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+H" : "Control+Shift+H");
      await until(() => file().includes(`==${words.lit}==`), () => `saved highlighted: ${file()}`);
      const lit = await page.evaluate(() => { const one = document.querySelector(".nt-doc mark.nt-hl"); return one && getComputedStyle(one).backgroundColor; });
      assert.ok(lit && lit !== "rgba(0, 0, 0, 0)", `${where}: the highlight is drawn (${lit})`);
      // Coloured too, from the row, on top of the highlight; the file reads back as both.
      await select(page, words.lit);
      await bar.getByRole("button", { name: words.colour }).click();
      await palette.locator("button[data-color=blue]").click();
      await until(() => file().includes(`<span style="color:blue">==${words.lit}==</span>`), () => `saved blue and highlighted: ${file()}`);
      await page.locator(".nt-doc p", { hasText: words.other }).first().click();
      await bar.waitFor({ state: "detached" });
      await shot(page, `${scheme}-${size.width}-page`);
      await page.close();
    }
  });
}
