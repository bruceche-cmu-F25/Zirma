/** 「最近删除」: while the notes' trash has pages, a row under the tree opens a card listing them, the last deleted
 * first; each is put back where it was, with the pages under it, and then opened from its row. A name taken since is
 * said in the card. Nothing in the card overlaps, at a desktop's and a phone's width, and the bottom line that said
 * the page was deleted does not lie on the card's words, nor on a phone's drawer of pages where it reaches down to
 * the line (shell/inUse.ts: an open card or drawer is in use).
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { row: "Recently deleted", back: "Put back", open: "Open", pages: "Pages", toast: "Deleted “Cooking”; it’s in Recently deleted", taken: "A page called “Cooking” is there now" },
  zh: { row: "最近删除", back: "放回", open: "打开", pages: "页面", toast: "删掉了《Cooking》，在「最近删除」里", taken: "原处已经有一页叫《Cooking》" },
};
const LONG = "Spark streaming, windows, watermarks and the long way late data takes";

/** Parts of the card that cross each other or leave it. */
const misplaced = (page) => page.evaluate(() => {
  const card = document.querySelector(".nt-deleted").getBoundingClientRect();
  const out = card.left < -1 || card.right > innerWidth + 1 ? ["the card is out of the window"] : [];
  for (const row of document.querySelectorAll(".nt-deleted-list li")) {
    const parts = [...row.querySelectorAll(".nt-deleted-name, small, button")].map((one) => one.getBoundingClientRect());
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].right > card.right + 1) out.push("a part is wider than the card");
      for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i], b = parts[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`parts ${i} and ${j} overlap`);
      }
    }
  }
  return [...new Set(out)];
});

/** The words of the card, and the rows of a drawer of pages. */
const CARD_WORDS = ".nt-deleted .ev-card-head b, .nt-deleted-name, .nt-deleted-words small, .nt-deleted .ev-foot span";
const DRAWER_ROWS = ".nt-side:not(.nt-in-app) .nt-node-main, .nt-side:not(.nt-in-app) .nt-side-head b";
/** Which of the words `pick` finds the bottom line lies on while it shows, and whether it shows. */
const underLine = (page, pick) => page.evaluate((words) => {
  const line = document.querySelector(".tell");
  if (!line || getComputedStyle(line).visibility === "hidden") return { shows: false, covers: [] };
  const a = line.getBoundingClientRect();
  const covers = [...document.querySelectorAll(words)].filter((one) => {
    const b = one.getBoundingClientRect();
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  }).map((one) => one.textContent);
  return { shows: true, covers };
}, pick);

/** A throwaway home node whose notes hold Kafka (with a page under it), a page with a long name, and Cooking. */
async function library(t, locale) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "notes-deleted");
  const root = join(dataDir, "Notes");
  const notes = createNotesModule({ defaultRoot: root });
  const { home, base, op } = await serve({ modules: [notes] });
  mkdirSync(join(root, "Kafka"), { recursive: true });
  writeFileSync(join(root, "Kafka.md"), "Partitions.\n");
  writeFileSync(join(root, "Kafka", "Consumers.md"), "Groups.\n");
  writeFileSync(join(root, `${LONG}.md`), "Windows.\n");
  writeFileSync(join(root, "Cooking.md"), "Pasta.\n");
  indexLibrary(home.world, notes.library(home.world).library);
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  return { browser, root, base, op };
}

/** Deletes the open page, Cooking, from its menu, which says where it went; then Kafka and the long one elsewhere. */
async function deleteThree(page, locale, op) {
  await page.getByRole("button", { name: locale === "en" ? "More" : "更多", exact: true }).first().click();
  await page.getByRole("menuitem", { name: locale === "en" ? "Delete" : "删除" }).click();
  await page.getByText(WORDS[locale].toast).waitFor();
  await op("note.delete", { id: "Kafka" });
  await setTimeout(20);
  await op("note.delete", { id: LONG });
}

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 390]) {
    test(`Notes (${locale}, ${width}px): recently deleted pages are put back`, async (t) => {
      const words = WORDS[locale];
      const { browser, root, base, op } = await library(t, locale);
      const shot = async (name) => { if (process.env.SHOTS) await page.waitForTimeout(300).then(() => page.screenshot({ path: join(process.env.SHOTS, `notes-deleted-${locale}-${width}-${name}.png`) })); };

      const phone = width < 600;
      const page = await browser.newPage({ viewport: { width, height: phone ? 740 : 790 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
      page.setDefaultTimeout(5000);
      await page.goto(`${base}/#p=note.list&item=Cooking`);
      await page.locator(".nt-doc").getByText("Pasta").waitFor();
      const tree = async () => { if (phone) await page.getByRole("button", { name: words.pages }).first().click(); };
      const row = page.locator(".nt-deleted-row");

      // Nothing deleted: no row.
      await tree();
      await page.locator(".nt-side-scroll").first().waitFor();
      assert.equal(await row.count(), 0);
      // The drawer closes on a tap beside it.
      if (phone) { await page.mouse.click(width - 12, 400); await page.locator(".nt-scrim").waitFor({ state: "hidden" }); }

      // Deleting the open page says where it went.
      await deleteThree(page, locale, op);

      await tree();
      await row.getByText("3").waitFor();
      await row.click();
      const card = page.getByRole("dialog", { name: words.row });
      await card.locator(".nt-deleted-name").first().waitFor();
      assert.deepEqual(await card.locator(".nt-deleted-name").allInnerTexts(), [LONG, "Kafka", "Cooking"], "the last deleted first");
      assert.deepEqual(await misplaced(page), []);
      // The line is still due, and keeps off the card: beside it on a wide window, out of sight under a phone's sheet.
      await page.waitForTimeout(250); // the card's entrance (styles.css ev-edit-in)
      assert.equal(await page.locator(".tell").count(), 1, "the line is still due");
      const line = await underLine(page, CARD_WORDS);
      assert.deepEqual(line.covers, [], "the bottom line lies on the card's words");
      if (!phone) assert.ok(line.shows, "beside the card, the line stays");
      await shot("card");

      // Put back with the page under it, then opened from its row.
      const kafka = card.locator("li", { hasText: "Kafka" });
      await kafka.getByRole("button", { name: words.back }).click();
      await kafka.getByRole("button", { name: words.open }).waitFor();
      assert.ok(existsSync(join(root, "Kafka.md")) && existsSync(join(root, "Kafka", "Consumers.md")));

      // A name taken since: said in the card, nothing written over.
      writeFileSync(join(root, "Cooking.md"), "Another.\n");
      await card.locator("li", { hasText: "Cooking" }).getByRole("button", { name: words.back }).click();
      await card.getByRole("alert").getByText(words.taken).waitFor();

      await kafka.getByRole("button", { name: words.open }).click();
      assert.equal(await card.count(), 0);
      await page.waitForFunction(() => new URLSearchParams(location.hash.slice(1)).get("item") === "Kafka");
      await page.locator(".nt-doc").getByText("Partitions").waitFor();
    });
  }
}

// A phone with little height: the drawer's rows reach down to where the bottom line is.
for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}, a short phone): the bottom line keeps off the drawer of pages and the card opened from it`, async (t) => {
    const words = WORDS[locale];
    const { browser, base, op } = await library(t, locale);
    const page = await browser.newPage({ viewport: { width: 390, height: 460 }, isMobile: true, hasTouch: true, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    const shot = async (name) => { if (process.env.SHOTS) await page.waitForTimeout(300).then(() => page.screenshot({ path: join(process.env.SHOTS, `notes-deleted-${locale}-390x460-${name}.png`) })); };
    await page.goto(`${base}/#p=note.list&item=Cooking`);
    await page.locator(".nt-doc").getByText("Pasta").waitFor();
    await deleteThree(page, locale, op);

    // The drawer, opened over the line, is not covered by it: its last row takes a plain tap.
    await page.getByRole("button", { name: words.pages }).first().click();
    const row = page.locator(".nt-deleted-row");
    await row.getByText("3").waitFor();
    await page.waitForTimeout(300); // the drawer's slide (notes.css .nt-side)
    assert.equal(await page.locator(".tell").count(), 1, "the line is still due");
    assert.deepEqual((await underLine(page, DRAWER_ROWS)).covers, [], "the bottom line lies on the drawer's rows");
    await shot("drawer");
    await row.click();

    const card = page.getByRole("dialog", { name: words.row });
    await card.locator(".nt-deleted-name").first().waitFor();
    await page.waitForTimeout(250); // the card's entrance (styles.css ev-edit-in)
    assert.deepEqual((await underLine(page, CARD_WORDS)).covers, [], "the bottom line lies on the card's words");
    await shot("card");
  });
}
