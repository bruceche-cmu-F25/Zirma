/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-pick.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-agent.md §3.5 (N4):
 * the 「页」 button beside the paperclip opens a search and a list inside the input, the likely pages first; a tick
 * puts the page in as a chip at once, the page open now is in from the start; the question goes with those pages,
 * and its conversation keeps them; in the panel the chips change them for the next message; taking out the last one
 * leaves the conversation. Nothing overlaps, at a desk's width, beside the panel and on a phone. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { here: "This page", suggested: "Suggested", done: "Done", add: "Bring in pages", plus: "Add files or pages" },
  zh: { here: "这一页", suggested: "建议", done: "好了", add: "带上几页", plus: "加文件或页" },
};

/** Visible boxes among `selector` that share room: none should. */
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].flatMap((element) => {
    const rects = element.getClientRects();
    if (rects.length !== 1 || getComputedStyle(element).visibility === "hidden") return [];
    // What a scrolled list hides is not on the screen: each box is cut to the lists it is in.
    let { left, top, right, bottom } = rects[0];
    for (let up = element.parentElement; up; up = up.parentElement) {
      if (getComputedStyle(up).overflowY === "visible") continue;
      const clip = up.getBoundingClientRect();
      left = Math.max(left, clip.left); top = Math.max(top, clip.top); right = Math.min(right, clip.right); bottom = Math.min(bottom, clip.bottom);
    }
    const box = { left, top, right, bottom };
    return right - left > 1 && bottom - top > 1 ? [{ element, box, name: `${element.className || element.tagName} "${element.textContent.slice(0, 24)}"` }] : [];
  });
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
    if (a.box.right - 1 > b.box.left && b.box.right - 1 > a.box.left && a.box.bottom - 1 > b.box.top && b.box.bottom - 1 > a.box.top) hits.push(`${a.name} × ${b.name}`);
  }
  const out = [...document.querySelectorAll(selector)].filter((element) => { const box = element.getBoundingClientRect(); return box.width && (box.left < -1 || box.right > innerWidth + 1); });
  return [...hits, ...out.map((element) => `${element.className} out of the window`)];
}, selector);
const PARTS = ".pick-chip > *, .pick-row > span, .pick-foot > *, .pick-search, .ask-form > *, .composer-bar > *";

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): pages picked in the input go with the question, and change for the next one`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-pick");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const asked = [];
    const { home, base } = await serve({ modules: [notes], engine: { submit: async (request) => {
      asked.push(request.context);
      return { reply: `From ${request.context?.scope?.pages.length ?? 0} pages.` };
    } } });
    mkdirSync(join(root, "Course"), { recursive: true });
    writeFileSync(join(root, "Kafka.md"), "Partitions, as in [[Course/L17]].\n");
    writeFileSync(join(root, "Course.md"), "Tuesdays.\n");
    writeFileSync(join(root, "Course", "L16.md"), "- shuffles\n");
    writeFileSync(join(root, "Course", "L17.md"), "- combiners\n");
    writeFileSync(join(root, "Cooking.md"), "- pasta\n");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-pick-${locale}-${name}.png`) }); };

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=Kafka`);
    await page.locator(".nt-doc").getByText("Partitions").waitFor();
    const ask = page.locator("main.page > .ask");

    // The button beside the paperclip opens the list in the input: the page open now is in, the linked one suggested.
    // The one + (notes-interaction.md §4.4): a file, or pages.
    await ask.getByRole("button", { name: words.plus }).click();
    await ask.getByRole("menuitem", { name: words.add }).click();
    const picker = ask.locator(".pages-pick");
    await picker.waitFor();
    assert.deepEqual(await ask.locator(".pick-chip > span").allInnerTexts(), [words.here]);
    assert.equal(await picker.locator(".pick-head").first().innerText(), words.suggested);
    assert.equal(await picker.locator(".pick-row").first().innerText(), "L17", "what the page links to comes first");
    assert.ok(await picker.locator(".pick-search").evaluate((field) => field === document.activeElement), "the cursor is in the search");
    await shot(page, "open");
    assert.deepEqual(await overlaps(page, PARTS), []);
    // Searching lists only what matches; Enter ticks the first; the list stays.
    await page.keyboard.type("16");
    assert.deepEqual(await picker.locator(".pick-row").allInnerTexts(), ["L16"]);
    await page.keyboard.press("Enter");
    assert.deepEqual(await ask.locator(".pick-chip > span").allInnerTexts(), [words.here, "L16"]);
    assert.equal(await picker.locator(".pick-row").first().getAttribute("aria-checked"), "true");
    await picker.getByRole("button", { name: words.done }).click();
    await picker.waitFor({ state: "detached" });
    assert.equal(await ask.locator(".pick-chip").count(), 2, "the chips stay");

    // The question goes with those pages; its conversation is named after them and opens in the panel.
    await ask.locator(".ask-form [role=combobox]").fill("What links them?");
    await page.keyboard.press("Enter");
    await page.locator(".conv-scope").waitFor();
    assert.deepEqual(asked.at(-1).scope.pages, ["Kafka", "Course/L16"]);
    const conversation = await page.waitForFunction(() => location.hash.match(/[#&]c=([^&]+)/)?.[1]).then((handle) => handle.jsonValue());
    await page.getByText("From 2 pages.").first().waitFor();

    // In the panel: the same chips; one more page for the next question, in the same conversation.
    const composer = page.locator(".zirma .composer");
    await composer.locator(".pick-chip").nth(1).waitFor();
    assert.equal(await composer.locator(".pick-chip").count(), 2);
    await composer.getByRole("button", { name: words.plus }).click();
    await composer.getByRole("menuitem", { name: words.add }).click();
    await composer.locator(".pages-pick .pick-row", { hasText: /^L17$/ }).first().click();
    assert.equal(await composer.locator(".pick-chip").count(), 3);
    assert.deepEqual(await overlaps(page, PARTS), [], "the panel's composer with the list open");
    await shot(page, "panel");
    // Starting to type folds the list away.
    await composer.locator("textarea").fill("And L17?");
    await composer.locator(".pages-pick").waitFor({ state: "detached" });
    await page.keyboard.press("Enter");
    await page.getByText("From 3 pages.").first().waitFor();
    assert.deepEqual(asked.at(-1).scope.pages, ["Kafka", "Course/L16", "Course/L17"]);
    assert.equal(home.world.db.prepare("SELECT COUNT(DISTINCT conversation_id) AS n FROM core_runs").get().n, 1, "one conversation");
    assert.equal(await page.evaluate(() => location.hash.match(/[#&]c=([^&]+)/)?.[1]), conversation);

    // Taking every page out leaves it: the next question is a new one, about no pages.
    for (let n = 3; n > 0; n--) await composer.locator(".pick-chip button").first().click();
    await page.waitForFunction(() => !/[#&]c=/.test(location.hash));
    assert.equal(await composer.locator(".pick-chip").count(), 0);

    // Beside the panel, in its composer, and on a phone, in the bar the Zirma bubble brings up: the list stays in the
    // window, nothing overlaps.
    for (const width of [820, 390]) {
      await page.setViewportSize({ width, height: 760 });
      await page.goto(`${base}/#p=note.list&item=Kafka`);
      await page.locator(".nt-doc").getByText("Partitions").waitFor();
      let input = composer;
      if (width < 700) {
        await page.locator(".dock-zirma").click();
        input = page.locator(".ask[data-dock]");
      }
      await input.getByRole("button", { name: words.plus }).click();
      await input.getByRole("menuitem", { name: words.add }).click();
      await input.locator(".pages-pick").waitFor();
      // Overlaps only on a still layout: the panel may still be sliding away.
      await page.locator(".workspace:not([data-moving])").waitFor();
      // Only the input in use: on a phone the panel's composer waits off the side.
      const where = width < 700 ? ".ask[data-dock]" : ".zirma .composer";
      assert.deepEqual(await overlaps(page, PARTS.split(", ").map((part) => `${where} ${part}`).join(", ")), [], `${width}px`);
      await shot(page, `w${width}`);
      await page.keyboard.press("Escape");
      await input.locator(".pages-pick").waitFor({ state: "detached" });
    }
  });
}
