/** A to-do's "to todos" sits beside its words, not in them: on a phone the words wrap before it, it never takes a line
 * of its own, and Enter at a to-do's end still starts the next one. Run with Chrome installed and ZIRMA_UI_DIR pointing
 * at a Vite build. */
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const TASKS = [
  "买菜",
  "周五之前把这份报告的第二部分改完，再发给老师看一下",
  "Finish the second part of the report before Friday and send it over",
  "打电话给房东问一下下个月的房租",
  "abcdefghijklmnopqrstuvwxyzabcdefghij",
];

for (const [locale, width, touch] of [["zh", 390, true], ["en", 320, true], ["zh", 1100, false]]) {
  test(`Notes (${locale}, ${width}px): a to-do's "to todos" stays beside its words`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-todo-wrap");
    const root = join(dataDir, "Notes");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: root }), todoModule] });
    await op("note.create", { title: "Tasks" });
    appendFileSync(join(root, "Tasks.md"), `\n${TASKS.map((words) => `- [ ] ${words}`).join("\n")}\n`);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width, height: 740 }, isMobile: touch, hasTouch: touch, locale });
    page.setDefaultTimeout(5000);
    await page.goto(base + "/#p=note.list");
    const row = page.locator(".nt-row", { hasText: "Tasks" });
    if (touch) await row.tap(); else await row.click();
    await page.locator(".nt-to-todo").first().waitFor({ state: "attached" });
    if (!touch) await page.locator(".nt-item.nt-task").first().hover();

    const rows = await page.evaluate(() => [...document.querySelectorAll(".nt-item.nt-task")].map((item) => {
      const text = item.querySelector(".nt-item-text");
      const chip = item.querySelector(".nt-to-todo, .nt-in-todo");
      const range = document.createRange();
      range.selectNodeContents(text);
      const lines = [...range.getClientRects()].filter((rect) => rect.width > 0);
      const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      return { words: text.textContent, item: box(item), text: box(text), chip: chip && { ...box(chip), in: text.contains(chip), opacity: getComputedStyle(chip).opacity },
        firstLine: lines.length ? { top: Math.min(...lines.map((r) => r.top)), bottom: Math.min(...lines.map((r) => r.bottom)) } : null,
        lineCount: new Set(lines.map((r) => Math.round(r.top))).size };
    }));
    assert.deepEqual(rows.map((one) => one.words), TASKS, "the chip is not part of the words");
    for (const one of rows) {
      assert.ok(one.chip, `${one.words}: has its chip`);
      assert.equal(one.chip.in, false, `${one.words}: the chip is beside the words, not in them`);
      assert.ok(one.chip.left >= one.text.right - 0.5, `${one.words}: the chip does not overlap the words`);
      assert.ok(one.chip.right <= one.item.right + 0.5, `${one.words}: the chip stays inside the row`);
      assert.ok(one.chip.top >= one.firstLine.top - 4 && one.chip.bottom <= one.firstLine.bottom + 4, `${one.words}: the chip is level with the first line`);
    }
    // The shortest to-dos fit on one line: nothing below them, as there was when the chip dropped onto a line of its own.
    for (const short of width >= 390 ? [rows[0], rows[3]] : [rows[0]]) assert.ok(short.item.bottom - short.item.top < 40, `${short.words}: one line high`);
    if (touch) assert.ok(Number(rows[0].chip.opacity) > 0.5, "on a touch screen the chip shows without hovering");

    // Put one on the todo list: once the list has it, its row says so (the page reads that from the todo list).
    const fourth = page.locator(".nt-item.nt-task").nth(3);
    if (touch) await fourth.locator(".nt-to-todo").tap(); else { await fourth.hover(); await fourth.locator(".nt-to-todo").click(); }
    await fourth.locator(".nt-in-todo").waitFor();

    // Enter at the end of the first to-do starts a new one below it, with its own chip once it has words.
    const first = page.locator(".nt-item.nt-task").first().locator(".nt-item-text");
    if (touch) await first.tap(); else await first.click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(locale === "zh" ? "新的一行" : "A new one");
    const after = page.locator(".nt-item.nt-task");
    await page.waitForFunction((count) => document.querySelectorAll(".nt-item.nt-task").length === count, TASKS.length + 1);
    assert.equal(await after.nth(0).locator(".nt-item-text").textContent(), TASKS[0]);
    assert.equal(await after.nth(1).locator(".nt-item-text").textContent(), locale === "zh" ? "新的一行" : "A new one");
    assert.equal(await after.nth(1).locator(".nt-to-todo").count(), 1, "the new to-do has its own chip");
    assert.equal(await after.nth(4).locator(".nt-in-todo").count(), 1, "the one on the list still says so");
  });
}
