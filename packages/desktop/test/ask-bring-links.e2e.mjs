/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/ask-bring-links.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-links-chats.md §6
 * (K5c): every input's + is a small menu with 「从链接里选」; the saved links are chosen on the card the notes put links
 * in a page with, saying 「带上」; they wait in the input as chips, each with its ×; the message goes with them, for
 * Zirma to read, and shows them under its words afterwards. Links alone are a message too. Where pages can be brought
 * in, that stays in the menu. Nothing overlaps, in light and dark, at a phone's width too. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, saveClip, updateClip } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const LINKS = [
  { url: "https://example.com/kafka-internals", title: "How Kafka keeps its log" },
  { url: "https://example.org/raft", title: "Raft, in plain words" },
  { url: "https://example.net/a-rather-long-page-name-that-has-to-be-cut-short", title: "A rather long title for one saved page that has to be cut short somewhere in a narrow input" },
];
const WORDS = {
  en: { plus: "Add files or links", plusNotes: "Add files, links or pages", file: "File", links: "From Links", pages: "Bring in pages", put: "Bring", find: "Find a title, site or category", ask: "What do these two say?", look: "Read these links", leave: (title) => `Leave out ${title}` },
  zh: { plus: "加文件或链接", plusNotes: "加文件、链接或页", file: "文件", links: "从链接里选", pages: "带上几页", put: "带上", find: "找标题、网站或分类", ask: "这两篇说了什么", look: "读一下这几条链接", leave: (title) => `不带《${title}》` },
};

/** Visible boxes among `selector` that share room, or leave the window: none should. */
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
  const out = boxes.filter(({ box }) => box.left < -1 || box.right > innerWidth + 1);
  return [...hits, ...out.map(({ name }) => `${name} out of the window`)];
}, selector);
const CHIPS = ".pick-chip > *, .attach-chip";
const still = (page) => page.evaluate(() => Promise.all(document.getAnimations().map((one) => one.finished)));

for (const locale of ["en", "zh"]) {
  test(`Ask (${locale}): 「从链接里选」 in the input's + brings saved links to the message, for Zirma to read`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "ask-bring-links");
    const root = join(dataDir, "Notes");
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "Kafka.md"), "Partitions.\n");
    const notes = createNotesModule({ defaultRoot: root });
    const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
    const asked = [];
    const { home, base } = await serve({ modules: [notes, links], engine: { submit: async (request) => {
      asked.push({ goal: request.goal, links: request.context?.links ?? null });
      return { reply: locale === "zh" ? "读过了。" : "Read them." };
    } } });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    // Saved one after another, the latest first on the card.
    for (const link of LINKS) {
      const saved = saveClip(home.world, link);
      assert.ok(!("error" in saved));
      updateClip(home.world, saved.clip.id, { title: link.title });
    }
    await notes.sync.run(home.world, {}, new AbortController().signal);
    const shots = process.env.SHOTS;

    for (const [width, scheme] of [[1180, "light"], [390, "dark"], [320, "light"]]) {
      const phone = width < 700;
      const context = await browser.newContext({ viewport: { width, height: 820 }, isMobile: phone, hasTouch: phone, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme: scheme });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const shot = async (name) => { if (shots) { await still(page); await page.screenshot({ path: join(shots, `ask-bring-links-${locale}-${width}-${name}.png`) }); } };
      const card = page.locator(".nt-linkpick");
      const choose = async (input, titles) => {
        await input.getByRole("button", { name: w.plus, exact: true }).click();
        const menu = input.locator(".add-menu");
        assert.deepEqual(await menu.getByRole("menuitem").allInnerTexts(), [w.file, w.links], "no pages to bring in here");
        await menu.getByRole("menuitem", { name: w.links }).click();
        await card.waitFor();
        assert.equal(await card.getByRole("button", { name: w.put }).isDisabled(), true, "nothing chosen yet");
        for (const title of titles) await card.getByText(title, { exact: true }).click();
        // Drawn as on the notes page, wherever it opens: its button a filled one.
        assert.notEqual(await card.getByRole("button", { name: w.put }).evaluate((button) => getComputedStyle(button).backgroundColor), "rgba(0, 0, 0, 0)");
        assert.deepEqual(await overlaps(page, ".nt-linkpick .nt-linkpick-list li *, .nt-linkpick .ev-foot > *, .nt-linkpick .ev-card-head > *"), [], `${width}px: the card`);
        await shot(`card-${titles.length}`);
        await card.getByRole("button", { name: w.put }).click();
        await card.waitFor({ state: "detached" });
      };

      // The bar under Today (on a phone, the one the Zirma bubble brings up).
      await page.goto(`${base}/#p=core.today`);
      if (phone) await page.locator(".dock-zirma").click();
      const bar = page.locator(phone ? ".ask[data-dock]" : ".ask").first();
      await choose(bar, [LINKS[0].title, LINKS[2].title, LINKS[1].title]);
      const chips = bar.locator(".bring-chip");
      assert.deepEqual(await chips.allInnerTexts(), [LINKS[0].title, LINKS[2].title, LINKS[1].title], "in the order chosen");
      assert.deepEqual(await overlaps(page, `.ask ${CHIPS.split(", ").join(", .ask ")}`), [], `${width}px: chips in the bar`);
      await shot("bar-chips");
      await bar.getByRole("button", { name: w.leave(LINKS[2].title) }).click();
      assert.deepEqual(await chips.allInnerTexts(), [LINKS[0].title, LINKS[1].title]);
      const field = bar.locator("textarea");
      let before = asked.length;
      // Each width its own question, so its own conversation.
      const question = `${w.ask} ${width}`;
      await field.fill(question);
      await field.press("Enter");
      await chips.first().waitFor({ state: "detached" });
      await home.idle();
      assert.equal(asked.length, before + 1, "sent once");
      assert.deepEqual(asked.at(-1), { goal: question, links: [{ url: LINKS[0].url, title: LINKS[0].title }, { url: LINKS[1].url, title: LINKS[1].title }] });

      // The conversation it went to shows them under the words, each a link to its page; its own input brings more.
      const conversation = [...home.world.db.prepare("SELECT conversation_id AS id FROM core_runs ORDER BY created_at DESC, rowid DESC LIMIT 1").all()][0].id;
      await page.goto(`${base}/#p=core.chat&c=${conversation}`);
      const open = page.locator(".ch-open");
      if (phone && !(await open.isVisible())) await page.locator(".ch-row", { hasText: question }).click();
      await open.getByText(question, { exact: true }).first().waitFor();
      const sent = open.locator(".sent-links").first();
      await sent.waitFor();
      assert.deepEqual(await sent.locator("a").evaluateAll((links) => links.map((link) => [link.textContent, link.getAttribute("href"), link.target])),
        [[LINKS[0].title, LINKS[0].url, "_blank"], [LINKS[1].title, LINKS[1].url, "_blank"]]);
      assert.deepEqual(await overlaps(page, ".ch-open .sent-links a, .ch-open .said-text"), [], `${width}px: under the words`);
      await shot("sent");
      const composer = open.locator(".composer");
      await choose(composer, [LINKS[2].title]);
      assert.deepEqual(await composer.locator(".bring-chip").allInnerTexts(), [LINKS[2].title]);
      assert.equal(await page.locator(".ask .bring-chip").count(), 0, "held in the input it was chosen in");
      assert.deepEqual(await overlaps(page, `.ch-open .composer ${CHIPS.split(", ").join(", .ch-open .composer ")}, .ch-open .composer-bar > *`), [], `${width}px: chips in the composer`);
      await shot("composer-chips");
      // Links alone: they are to be read.
      before = asked.length;
      await composer.locator("button.send").click();
      await composer.locator(".bring-chip").waitFor({ state: "detached" });
      await home.idle();
      assert.equal(asked.length, before + 1, "sent once");
      assert.deepEqual(asked.at(-1), { goal: w.look, links: [{ url: LINKS[2].url, title: LINKS[2].title }] });
      await open.locator(".sent-links").nth(1).waitFor();

      // On a note, where pages can be brought in too, the menu has all three.
      if (!phone) {
        await page.goto(`${base}/#p=note.list&item=Kafka`);
        await page.locator(".nt-doc").getByText("Partitions").waitFor();
        const input = page.locator(".zirma .composer, .ask").filter({ has: page.getByRole("button", { name: w.plusNotes }) }).first();
        await input.getByRole("button", { name: w.plusNotes }).click();
        assert.deepEqual(await input.locator(".add-menu").getByRole("menuitem").allInnerTexts(), [w.file, w.links, w.pages]);
        assert.deepEqual(await overlaps(page, ".add-menu > button"), []);
        await shot("notes-menu");
      }
      await context.close();
    }
  });
}
