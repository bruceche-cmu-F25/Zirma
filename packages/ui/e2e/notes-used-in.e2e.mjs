/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-used-in.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-links-chats.md §6
 * (K5a): an open link on the Links page, and a conversation's head on the Chats page, say in one quiet line which
 * pages of the notes use them, 「用在 Kafka · 分布式系统」, the user's pages by name; a name opens that page. The
 * line follows the notes: put the conversation in another page and it says so. Nothing overlaps, in light and dark,
 * at a phone's width too. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, recordPage, saveClip } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const URL_ = "https://www.example.com/log";
const WORDS = {
  en: { used: "Used in", kafka: "Kafka", systems: "Distributed systems", trips: "Trips", open: "Open Kafka" },
  zh: { used: "用在", kafka: "卡夫卡", systems: "分布式系统", trips: "出行", open: "打开《卡夫卡》" },
};

/** Visible boxes among `selector` that share room with another (one inside another is not counted). */
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].flatMap((element) => {
    const box = element.getBoundingClientRect();
    return box.width && box.height && getComputedStyle(element).opacity !== "0" ? [{ element, box, name: `${element.className} "${element.textContent.slice(0, 24)}"` }] : [];
  });
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
    if (a.box.right - 1 > b.box.left && b.box.right - 1 > a.box.left && a.box.bottom - 1 > b.box.top && b.box.bottom - 1 > a.box.top) hits.push(`${a.name} × ${b.name}`);
  }
  return hits;
}, selector);
/** As the notes order them: by name in lower case, character by character. */
const byName = (a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1);
const inside = (inner, outer) => inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;

for (const locale of ["en", "zh"]) {
  test(`Links and Chats (${locale}): which pages of the notes use a link or a conversation, a name opening that page`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-used-in");
    const root = join(dataDir, "Notes");
    mkdirSync(root, { recursive: true });
    const notes = createNotesModule({ defaultRoot: root });
    const links = createLinksModule({ fetcher: async (url) => ({ url, title: "How a log keeps order", description: "Appends only, read in order." }), icons: async () => null, covers: async () => null });
    const { home, base, op } = await serve({ modules: [notes, links], engine: { submit: async () => ({ reply: "Noted." }) } });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const made = saveClip(home.world, { url: URL_ });
    assert.ok(!("error" in made), made.error);
    recordPage(home.world, made.clip.id, { title: "How a log keeps order" });

    const response = await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "talk-1", goal: "Why do logs keep order?" }) });
    const { run } = await response.json();
    await home.idle();
    const chat = run.conversationId;
    home.world.db.prepare("UPDATE core_conversations SET title = ? WHERE id = ?").run("Log order", chat);

    // Two pages use the link, written two ways; one of them holds the conversation too. A third uses neither.
    writeFileSync(join(root, `${w.kafka}.md`), `Logs.\n\n${URL_}\n\n[Log order](zirma://chat/${chat})\n`);
    writeFileSync(join(root, `${w.systems}.md`), "Read [this](https://WWW.example.com/log?utm_source=feed#intro) first.\n");
    writeFileSync(join(root, `${w.trips}.md`), "Packing list.\n");
    await notes.sync.run(home.world, {}, new AbortController().signal);

    const shots = process.env.SHOTS;
    // The pages the conversation is in: one at first, two once the first window has put it in another.
    let chatPages = [w.kafka];
    for (const [width, scheme] of [[1180, "light"], [390, "dark"], [320, "light"]]) {
      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 820 }, isMobile: phone, hasTouch: phone, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme: scheme });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `notes-used-in-${locale}-${width}-${name}.png`) }); };

      // The open link: the line under what the page says of itself, both pages by name, in the card's width.
      await page.goto(`${base}/#p=link.list`);
      await page.locator(".links .lr-row").filter({ hasText: "How a log keeps order" }).locator(".lr-open").click();
      const card = page.locator(".lk-popcard");
      const used = card.locator(".used-in");
      await used.waitFor();
      assert.equal((await used.locator(".used-in-label").textContent()).trim(), w.used);
      assert.deepEqual(await used.locator(".used-in-page").allTextContents(), [w.systems, w.kafka].toSorted(byName));
      assert.ok(inside(await used.boundingBox(), await card.boundingBox()), "inside the card");
      assert.deepEqual(await overlaps(page, ".lk-popcard :is(.lk-desc, .used-in, .lk-acts, .lk-title, .lk-where), .used-in :is(svg, .used-in-label, .used-in-sep, .used-in-page)"), []);
      await page.evaluate(() => Promise.all(document.getAnimations().map((one) => one.finished)));
      await shot("link");

      // A name opens that page, and the card goes.
      await used.getByRole("button", { name: w.kafka }).click();
      await page.waitForURL((url) => url.hash.includes("p=note.list"));
      assert.match(decodeURIComponent(page.url()), new RegExp(`item=${w.kafka}`));
      assert.equal(await card.count(), 0, "the card is closed");
      await page.locator(".nt-title, .nt-doc").first().waitFor();

      // The conversation's head: under its name, the one page that has it.
      await page.goto(`${base}/#p=core.chat&c=${chat}`);
      const head = page.locator(".ch-open .talk-head");
      if (phone && !(await head.isVisible())) await page.locator(".ch-row", { hasText: "Log order" }).click();
      const line = head.locator(".used-in");
      await line.waitFor();
      assert.deepEqual(await line.locator(".used-in-page").allTextContents(), chatPages);
      assert.equal(await line.getByRole("button", { name: w.kafka }).getAttribute("title"), w.open);
      assert.ok(inside(await line.boundingBox(), await head.boundingBox()), "inside the head");
      assert.deepEqual(await overlaps(page, ".ch-open .talk-head :is(.talk-head-pick, .talk-head-place, .used-in, .talk-head-tools, .icon-btn), .used-in :is(svg, .used-in-label, .used-in-page)"), []);
      await shot("chat");

      // Put in another page, the head says so too, without opening it again.
      if (width === 1180) {
        await op("note.append", { id: w.trips, text: `[Log order](zirma://chat/${chat})` });
        chatPages = [w.kafka, w.trips].toSorted(byName);
        await page.waitForFunction((names) => JSON.stringify([...document.querySelectorAll(".ch-open .talk-head .used-in-page")].map((one) => one.textContent)) === JSON.stringify(names), chatPages);
        await shot("chat-two");
        await line.getByRole("button", { name: w.trips }).click();
        await page.waitForURL((url) => decodeURIComponent(url.hash).includes(`item=${w.trips}`));
      }
      await context.close();
    }
  });
}
