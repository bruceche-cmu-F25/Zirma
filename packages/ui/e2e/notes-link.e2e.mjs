/** Typing `[[` in a page lists pages to link (notes.md 4.3): best first, the folder of each under its name; choosing
 * one puts in a link by its name, or by its path when two pages share the name; a name no page has is linked dashed;
 * Escape leaves the words as typed. The list stays inside the window at a phone's width, its lines apart.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { list: "Link to a page", fresh: (name) => `New page “${name}”` },
  zh: { list: "链接到页面", fresh: (name) => `新页面《${name}》` },
};

/** Lines of the list that cross each other, or the list out of the window. */
const misplaced = (page) => page.evaluate(() => {
  const menu = document.querySelector(".nt-slash");
  const box = menu.getBoundingClientRect();
  const out = box.left < -1 || box.right > innerWidth + 1 ? ["the list is out of the window"] : [];
  const parts = [...menu.querySelectorAll("button .nt-slash-words > *")].map((one) => one.getBoundingClientRect());
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i], b = parts[j];
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`lines ${i} and ${j} overlap`);
    if (a.right > box.right + 1 || b.right > box.right + 1) out.push("a line is wider than the list");
  }
  return [...new Set(out)];
});

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 390]) {
    test(`Notes (${locale}, ${width}px): [[ lists pages to link`, async (t) => {
      const words = WORDS[locale];
      const browser = await chrome(t);
      const { dataDir, serve } = throwawayWorld(t, "notes-link");
      const root = join(dataDir, "Notes");
      const notes = createNotesModule({ defaultRoot: root });
      const { home, base } = await serve({ modules: [notes] });
      for (const folder of ["Course", "Reading", "Work"]) mkdirSync(join(root, folder), { recursive: true });
      writeFileSync(join(root, "Kafka.md"), "Partitions.\n");
      writeFileSync(join(root, "Course.md"), "Tuesdays.\n");
      writeFileSync(join(root, "Course", "L16 shuffles and the long way data goes between machines.md"), "- shuffles\n");
      writeFileSync(join(root, "Course", "L17.md"), "- combiners\n");
      writeFileSync(join(root, "Reading", "Notes.md"), "- books\n");
      writeFileSync(join(root, "Work", "Notes.md"), "- meetings\n");
      // Edited in this order: L16, Reading, Work, L17.
      const now = Date.now() / 1000;
      [["Course", "L16 shuffles and the long way data goes between machines.md"], ["Reading", "Notes.md"], ["Work", "Notes.md"], ["Course", "L17.md"]]
        .forEach((path, i) => utimesSync(join(root, ...path), now - 400 + i * 100, now - 400 + i * 100));
      indexLibrary(home.world, notes.library(home.world).library);
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      const file = () => readFileSync(join(root, "Kafka.md"), "utf8");
      const saved = async (words) => {
        for (let i = 0; i < 50 && !file().includes(words); i++) await setTimeout(100);
        assert.ok(file().includes(words), `${words} in ${JSON.stringify(file())}`);
      };

      const phone = width < 600;
      const page = await browser.newPage({ viewport: { width, height: phone ? 740 : 790 }, ...(phone ? { isMobile: true, hasTouch: true } : {}), locale: locale === "en" ? "en-US" : "zh-CN" });
      page.setDefaultTimeout(5000);
      await page.goto(`${base}/#p=note.list&item=Kafka`);
      const line = page.locator(".nt-doc p", { hasText: "Partitions" });
      await line.click();
      await page.keyboard.press("End");
      const menu = page.getByRole("listbox", { name: words.list });
      const labels = () => menu.locator(".nt-slash-words > span").allInnerTexts();
      const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-link-${locale}-${width}-${name}.png`) }); };

      // The names that begin with what was typed, the last edited first; then a page by that name not made yet.
      await page.keyboard.type(" [[L1");
      await menu.waitFor();
      assert.deepEqual((await labels()).slice(0, 2), ["L17", "L16 shuffles and the long way data goes between machines"]);
      assert.deepEqual(await misplaced(page), []);
      await page.keyboard.press("Enter");
      await saved("Partitions. [[L17]]");
      assert.equal(await menu.count(), 0);

      // Two pages called Notes: each with its folder; the one chosen goes in by its path.
      await page.keyboard.type(" [[notes");
      await menu.waitFor();
      assert.deepEqual(await menu.locator("button small").allInnerTexts(), ["Work", "Reading"]);
      await shot("same-name");
      assert.deepEqual(await misplaced(page), []);
      await menu.getByRole("option").filter({ hasText: "Reading" }).click();
      await saved("[[Reading/Notes|Notes]]");

      // A name no page has: linked as it is, dashed until the page is made.
      await page.keyboard.type(" [[Spark");
      await menu.getByRole("option", { name: words.fresh("Spark") }).click();
      await saved("[[Spark]]");
      await page.locator(".nt-doc .nt-wiki.nt-missing", { hasText: "Spark" }).waitFor();

      // Escape: the list goes, the words stay as typed.
      await page.keyboard.type(" [[Kaf");
      await menu.waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await menu.count(), 0);
      assert.match(await line.innerText(), /Spark \[\[Kaf$/);
    });
  }
}
