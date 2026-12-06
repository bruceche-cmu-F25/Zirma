/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-put.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-agent.md §3.4 (N5):
 * every answer in Zirma's panel, beside one of the user's pages, offers 「放进这一页」; it goes where the cursor was,
 * else under the part the question named, else at the end; the user's words stay as they were; it is marked as
 * Zirma's, said in a line at the top of the page with 并进去 / 重新整理 / undo, and undo leaves the page as it was. Nothing overlaps, at a desk's
 * width, beside a narrow page and on a phone. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { put: "Put on this page", done: "Put on this page · +1", undo: "Undo", merge: "Merge in", retidy: "Tidy again" },
  zh: { put: "放进这一页", done: "放进了这一页 · 1 段", undo: "撤回", merge: "并进去", retidy: "重新整理" },
};
const PAGE = "# Kafka\n\nMy own line about partitions.\n\n## Consumers\n\n- one group per app\n\n## Brokers\n\nThree of them.\n";
const REPLY = "Followers copy the leader.";

/** Visible boxes among `selector` that share room: none should. */
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].flatMap((element) => {
    const rects = element.getClientRects();
    if (rects.length !== 1 || getComputedStyle(element).visibility === "hidden") return [];
    const { left, top, right, bottom } = rects[0];
    return right - left > 1 && bottom - top > 1 ? [{ element, box: { left, top, right, bottom }, name: `${element.className || element.tagName} "${element.textContent.slice(0, 24)}"` }] : [];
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
const PARTS = ".zirma .run-meta > *, .zirma .reply-tools > *, .zirma .reply-put > *";

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): an answer in the panel goes into the page, where it belongs, and can be taken back`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-put");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base } = await serve({ modules: [notes], engine: { submit: async () => ({ reply: REPLY }) } });
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "Kafka.md"), PAGE);
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const { library } = notes.library(home.world);
    const text = () => library.read("Kafka").text;
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-put-${locale}-${name}.png`) }); };

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=Kafka`);
    await page.locator(".nt-doc").getByText("Three of them.").waitFor();

    // A question about one part of the page, asked from the bar; its conversation, opened in the panel beside the
    // page, has the button under the answer.
    const ask = page.locator("main.page > .ask");
    await ask.locator(".ask-form [role=combobox]").fill("How do brokers stay in sync?");
    await page.keyboard.press("Enter");
    await page.getByText(REPLY).first().waitFor();
    // Opened from the page's foot, where its conversations are listed.
    const openTalk = async () => {
      await page.locator("#page-talks .nt-talk").first().click();
      await page.locator('.workspace[data-zirma="open"]').waitFor();
      await page.locator(".zirma").getByText(REPLY).first().waitFor();
    };
    await openTalk();
    const put = page.locator(".zirma .reply-put");
    await put.waitFor();
    assert.equal(await put.innerText(), words.put);
    await page.locator(".workspace:not([data-moving])").waitFor();
    assert.deepEqual(await overlaps(page, PARTS), []);
    await shot(page, "button");

    // The cursor was never in the page: it goes under the part the question named (Brokers, at the end of it).
    await put.click();
    const line = page.locator('.nt-tidy[data-kind="put"]');
    await line.getByText(words.done).waitFor();
    // Merged in, or the whole page tidied again: a press away, on the same line (§3.4).
    for (const name of [words.merge, words.retidy, words.undo]) await line.getByRole("button", { name }).waitFor();
    assert.deepEqual(await overlaps(page, '.nt-tidy[data-kind="put"] > *, .nt-tidy[data-kind="put"] .nt-tidy-acts > *'), []);
    assert.equal(text(), `${PAGE}\n${REPLY}\n`);
    await page.locator(".nt-doc p", { hasText: REPLY }).waitFor();
    await page.locator(".nt-doc .nt-mark").first().waitFor();
    await shot(page, "put");
    // Undo: the page as it was.
    await line.getByRole("button", { name: words.undo }).click();
    await line.waitFor({ state: "detached" });
    await page.locator(".nt-doc p", { hasText: REPLY }).waitFor({ state: "detached" });
    assert.equal(text(), PAGE);

    // With the cursor in the user's own line, it goes right after it; their words stay as they were.
    await page.locator(".nt-doc p", { hasText: "My own line" }).click();
    await put.click();
    await line.getByText(words.done).waitFor();
    assert.equal(text(), PAGE.replace("partitions.\n\n", `partitions.\n\n${REPLY}\n\n`));
    await page.locator(".nt-doc p", { hasText: REPLY }).waitFor();

    // Beside a narrow page and on a phone, in the panel the Zirma bubble brings up: the button fits, nothing overlaps.
    for (const width of [820, 390]) {
      await page.setViewportSize({ width, height: 760 });
      await page.goto(`${base}/#p=note.list&item=Kafka`);
      await page.locator(".nt-doc").getByText("Three of them.").waitFor();
      await openTalk();
      await page.locator(".zirma .reply-put").first().waitFor();
      await page.locator(".workspace:not([data-moving])").waitFor();
      assert.deepEqual(await overlaps(page, PARTS), [], `${width}px`);
      await shot(page, `w${width}`);
    }
  });
}
