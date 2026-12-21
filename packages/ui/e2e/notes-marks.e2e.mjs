/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-marks.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-agent.md §3.2 and
 * §3.7 (N3): what Zirma wrote on a page carries a small mark at its right, one per write; the mark opens the
 * conversation it came from at the reply that wrote it, or the history when no conversation can be opened (a job's
 * write); pointing at that reply lights the blocks it wrote; a block the user changes loses its mark as they type. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexOne, recordEdit } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { page: "Kafka", talk: "Zirma wrote this · see the conversation", history: "Zirma wrote this · see the history", fromTalk: "See the conversation" },
  zh: { page: "卡夫卡", talk: "Zirma 写的 · 看是哪段对话", history: "Zirma 写的 · 看历史", fromTalk: "看对话" },
};
const OWN = "My own line about partitions.";
const WROTE = "## Combiners\n\nA combiner is a local reducer.\n\nIt runs on the map side.";
const JOB = "A partition is ordered within itself.";

/** Zirma's panel has stopped moving: no `data-moving`, and where it is holds for two frames. */
const still = async (page) => {
  await page.locator(".workspace:not([data-moving])").waitFor();
  await page.waitForFunction(() => new Promise((done) => {
    const at = () => JSON.stringify(document.querySelector(".zirma")?.getBoundingClientRect() ?? null);
    const before = at();
    requestAnimationFrame(() => requestAnimationFrame(() => done(at() === before)));
  }));
};

/** Each mark: inside the window and the page column, and clear of every block's text. */
const misplaced = (page) => page.evaluate(() => {
  const column = document.querySelector(".nt-editor-wrap").closest(".nt-page, .nt-main, main")?.getBoundingClientRect() ?? { left: 0, right: innerWidth };
  const words = [];
  const texts = document.createTreeWalker(document.querySelector(".nt-doc"), NodeFilter.SHOW_TEXT);
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(text);
    words.push(...[...range.getClientRects()].filter((box) => box.width && box.height));
  }
  return [...document.querySelectorAll(".nt-mark")].flatMap((mark, i) => {
    const box = mark.getBoundingClientRect();
    const problems = [];
    if (box.left < 0 || box.right > innerWidth || box.right > column.right) problems.push(`mark ${i} outside (${Math.round(box.left)}–${Math.round(box.right)} of ${Math.round(column.right)})`);
    if (words.some((text) => box.right - 1 > text.left && text.right - 1 > box.left && box.bottom - 1 > text.top && text.bottom - 1 > box.top)) problems.push(`mark ${i} over the words`);
    return problems;
  });
});

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): Zirma's blocks carry a mark that leads to where they came from`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-marks");
    const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
    const { home, base, op } = await serve({ modules: [notes], engine: { submit: async () => ({ reply: "Added a section on combiners." }) } });
    await op("note.create", { title: words.page });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    // A question asked on the page, and the section the reply put on it (as note tools record it, in that turn).
    const response = await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "marks-1", goal: "Add combiners", context: { view: "note.list", open: { id: words.page } } }) });
    const { run } = await response.json();
    await home.idle();
    const { library } = notes.library(home.world);
    // The page's file written as the step would write it; the fixture needs none of the writer's checks.
    const write = (text, from) => {
      const read = library.read(words.page);
      writeFileSync(library.file(words.page), text);
      return home.world.tx(() => { indexOne(home.world, library, words.page); return recordEdit(home.world, words.page, read.text, text, "alfred", "Added", undefined, from); });
    };
    // The user's own line first, saved by them.
    writeFileSync(library.file(words.page), `${OWN}\n`);
    indexOne(home.world, library, words.page);
    write(`${OWN}\n\n${WROTE}\n`, { conversation: run.conversationId, run: run.id });
    // Then a job of Zirma's (nothing the user can open) added a line.
    const job = write(`${OWN}\n\n${WROTE}\n\n${JOB}\n`);

    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-marks-${locale}-${name}.png`) }); };
    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(words.page)}`);

    // One mark per write, at its first block; none at the user's own line.
    const marks = page.locator(".nt-doc .nt-mark");
    await marks.first().waitFor();
    assert.equal(await marks.count(), 2);
    assert.deepEqual(await marks.evaluateAll((all) => all.map((mark) => mark.parentElement.textContent)), ["Combiners", JOB]);
    assert.equal(await marks.nth(0).getAttribute("title"), words.talk);
    assert.equal(await marks.nth(1).getAttribute("title"), words.history);
    await still(page);
    assert.deepEqual(await misplaced(page), []);
    await shot(page, "page");

    // The first opens the conversation at the reply that wrote it; pointing at that reply lights all it wrote.
    await marks.nth(0).click();
    await page.locator('.workspace[data-zirma="open"]').waitFor();
    await page.waitForFunction((id) => location.hash.includes(`c=${id}`), run.conversationId);
    await page.locator(`#run-${run.id}[data-highlighted]`).waitFor();
    await still(page);
    assert.deepEqual(await misplaced(page), [], "beside the panel");
    await page.locator(`#run-${run.id}`).hover();
    await page.waitForFunction(() => document.querySelectorAll(".nt-doc [data-lit]").length === 3);
    assert.deepEqual(await page.locator(".nt-doc [data-lit]").allTextContents(), ["Combiners", "A combiner is a local reducer.", "It runs on the map side."]);
    await shot(page, "lit");
    await page.mouse.move(5, 400);
    await page.waitForFunction(() => !document.querySelector(".nt-doc [data-lit]"));

    // The job's opens the history at its entry, which says it came from no conversation.
    await marks.nth(1).click();
    await page.locator(`#h-${job}[data-sought]`).waitFor();
    assert.equal(await page.locator(`#h-${job} .nt-entry-acts .nt-btn`, { hasText: words.fromTalk }).count(), 0);
    // The section's entry leads to its conversation.
    assert.equal(await page.locator(".nt-entry .nt-btn", { hasText: words.fromTalk }).count(), 1);
    await page.locator(".nt-history-head .nt-ib").click();

    // Narrow beside the panel, and on a phone: the marks stay in the page and off the words.
    for (const width of [820, 390]) {
      await page.setViewportSize({ width, height: 760 });
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(words.page)}`);
      await marks.first().waitFor();
      if (width < 700) await page.locator(".workspace > .zirma").waitFor({ state: "detached" });
      await still(page);
      assert.deepEqual(await misplaced(page), [], `${width}px`);
      await shot(page, `w${width}`);
    }

    // A block the user changes is theirs: its mark goes as they type.
    await page.locator(".nt-doc p", { hasText: JOB }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Mostly.");
    await page.waitForFunction(() => document.querySelectorAll(".nt-doc .nt-mark").length === 1);
  });
}
