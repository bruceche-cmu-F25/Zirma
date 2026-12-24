/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/quick-cards.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). The cards that keep a note or
 * a link from any page, when the home node is slow to answer: a card put away while it is being kept is over with. Its
 * answer closes no card opened since, and clears no words written since; when it could not be kept, that is said, and
 * the words are there again. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { chrome, settled, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: { note: "记一页笔记", link: "收一个链接", one: "会议一\n第一段", two: "会议二\n这句只写在新草稿里", titles: ["会议一", "会议二"], retry: "重试" },
  en: { note: "New note", link: "Save a link", one: "First meeting\nOne paragraph", two: "Next meeting\nA new unsaved line", titles: ["First meeting", "Next meeting"], retry: "Retry" },
};
const FIRST = "https://example.com/first", SECOND = "https://example.com/second";

async function open(t, locale, width) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "quick-cards");
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const { home, base } = await serve({ modules: [todoModule, createNotesModule({ defaultRoot: join(dataDir, "Notes") }), links] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const page = await browser.newPage({ viewport: { width, height: 800 }, locale });
  page.setDefaultTimeout(5000);
  await page.goto(base + "/#p=todo.list");
  const card = page.locator(".quick-keep"), field = page.locator(".quick-keep textarea, .quick-keep input"), told = page.locator(".tell");
  return {
    page, card, field, told,
    shot: async (name) => { await settled(page); if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `quick-${locale}-${width}-${name}.png`) }); },
    async pick(label) {
      await page.locator(".top-menu > button").click();
      await page.locator(".top-menu-card").getByRole("menuitem", { name: label }).click();
      await card.waitFor();
    },
    async putAway() { await page.keyboard.press("Escape"); await card.waitFor({ state: "detached" }); },
    /** The next answer to `op` waits for `go`; `fail`: the home node takes nothing and says it broke. */
    async slow(op, { fail = false } = {}) {
      const asked = Promise.withResolvers(), go = Promise.withResolvers();
      await page.route(`**/api/ops/${op}`, async (route) => {
        const response = fail ? { status: 500, contentType: "application/json", body: JSON.stringify({ error: "broken" }) } : { response: await route.fetch() };
        asked.resolve();
        await go.promise;
        await route.fulfill(response);
      }, { times: 1 });
      return { asked: asked.promise, go: go.resolve };
    },
    notes: () => home.world.db.prepare("SELECT id FROM note_pages").all().map((row) => row.id),
    urls: () => home.world.db.prepare("SELECT url FROM link_items WHERE url LIKE 'https://example.com/%' ORDER BY url").all().map((row) => row.url),
  };
}

for (const [locale, width] of [["zh", 1180], ["en", 760]]) {
  const say = WORDS[locale];

  test(`Quick cards (${locale}, ${width}px): a note kept late leaves the next one alone`, async (t) => {
    const { page, field, told, pick, putAway, slow, notes, card, shot } = await open(t, locale, width);
    const answer = await slow("note.create");
    await pick(say.note);
    await field.fill(say.one);
    await field.press("ControlOrMeta+Enter");
    await answer.asked;
    assert.equal(await field.inputValue(), say.one, "still shown while it is being kept");
    await putAway();
    await pick(say.note);
    assert.equal(await field.inputValue(), "", "the words being kept are not offered again");
    await field.fill(say.two);
    answer.go();
    await told.getByText(say.titles[0]).waitFor();
    assert.equal(await field.inputValue(), say.two);
    await shot("late");
    await putAway();
    await pick(say.note);
    assert.equal(await field.inputValue(), say.two, "put away, it is still there");
    await field.press("ControlOrMeta+Enter");
    await card.waitFor({ state: "detached" });
    await told.getByText(say.titles[1]).waitFor();
    assert.deepEqual(notes().filter((id) => say.titles.some((title) => id.startsWith(title))).sort(), [...say.titles].sort(), "each kept once");
    await pick(say.note);
    assert.equal(await field.inputValue(), "");
    await page.keyboard.press("Escape");
  });

  test(`Quick cards (${locale}, ${width}px): a note or a link kept late closes no other card`, async (t) => {
    const { field, told, pick, putAway, slow, card, urls } = await open(t, locale, width);
    const note = await slow("note.create"), link = await slow("link.save");
    await pick(say.note);
    await field.fill(say.one);
    await field.press("ControlOrMeta+Enter");
    await note.asked;
    await putAway();
    await pick(say.link);
    await field.fill(FIRST);
    note.go();
    await told.getByText(say.titles[0]).waitFor();
    assert.equal(await field.inputValue(), FIRST);
    await field.press("Enter");
    await link.asked;
    await putAway();
    await pick(say.link);
    await field.fill(SECOND);
    link.go();
    await told.waitFor({ state: "attached" });
    await told.getByText(say.titles[0]).waitFor({ state: "detached" });
    assert.equal(await field.inputValue(), SECOND);
    await field.press("Enter");
    await card.waitFor({ state: "detached" });
    assert.deepEqual(urls(), [FIRST, SECOND]);
  });

  test(`Quick cards (${locale}, ${width}px): not kept after the card was put away, it is said and the words come back`, async (t) => {
    const { page, field, told, pick, putAway, slow, card, notes, urls, shot } = await open(t, locale, width);
    // Nothing written since: the card opens on them again.
    let answer = await slow("note.create", { fail: true });
    await pick(say.note);
    await field.fill(say.one);
    await field.press("ControlOrMeta+Enter");
    await answer.asked;
    await putAway();
    answer.go();
    await page.locator(".tell[data-kind=failed]").waitFor();
    await pick(say.note);
    assert.equal(await field.inputValue(), say.one);
    // Another one begun since: both are there.
    answer = await slow("note.create", { fail: true });
    await field.press("ControlOrMeta+Enter");
    await answer.asked;
    await putAway();
    await pick(say.note);
    await field.fill(say.two);
    answer.go();
    await page.waitForFunction((words) => document.querySelector(".quick-keep textarea")?.value === words, `${say.one}\n\n${say.two}`);
    await shot("back");
    // In the card itself, as before: the words stay and the card says why.
    answer = await slow("note.create", { fail: true });
    await field.press("ControlOrMeta+Enter");
    await answer.asked;
    answer.go();
    await page.locator(".quick-keep .ev-error:not(:empty)").waitFor();
    assert.equal(await field.inputValue(), `${say.one}\n\n${say.two}`);
    assert.ok(await field.isEnabled());
    assert.deepEqual(notes().filter((id) => say.titles.some((title) => id.startsWith(title))), []);
    await putAway();

    // A link's card has no draft: the line offers to try it again.
    answer = await slow("link.save", { fail: true });
    await pick(say.link);
    await field.fill(FIRST);
    await field.press("Enter");
    await answer.asked;
    await putAway();
    answer.go();
    await told.getByRole("button", { name: say.retry }).click();
    await page.locator(".tell[data-kind=said]").waitFor();
    assert.deepEqual(urls(), [FIRST]);
    assert.equal(await card.count(), 0);
  });
}
