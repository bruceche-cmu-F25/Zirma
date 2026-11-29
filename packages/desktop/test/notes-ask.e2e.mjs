/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-ask.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-zirma.md 2.1 (Z1): the
 * Notes page has the ask bar under it and Zirma's panel beside it, as the other pages do. Typing finds note pages
 * first, Enter asks, and a question carries the page that is open, with its words as they stand. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

const WORDS = {
  en: { top: "Pour-over", under: "V60 recipe", long: "Pour-over notes from the long weekend at the roastery with far too many details", placeholder: /^Find a page, or ask /, typed: "Bloom for 40 seconds.", ask: "Summarise this page", other: "what did I write about grinders", reply: "Three lines about the bloom." },
  zh: { top: "手冲", under: "V60 参数", long: "手冲那个长周末在烘焙店里记下来的一大堆很细很细的东西还有好多别的", placeholder: /^找一页，或问 /, typed: "闷蒸四十秒。", ask: "总结这一页", other: "我写过磨豆机的什么", reply: "闷蒸那三行。" },
};

/** No two of these boxes share any room. */
const apart = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): the ask bar is under the page, finds its pages, and asks about the one that is open`, async (t) => {
    const words = WORDS[locale];
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-ask-test-"));
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    /** What the engine was handed with each question, and the open page's file as it was then. */
    const asked = [];
    const home = openHome({ dataDir, modules: [notes], engine: { submit: async (request) => {
      const open = request.context?.open;
      const file = open ? join(root, `${open.id}.md`) : null;
      asked.push({ goal: request.goal, context: request.context, text: file && existsSync(file) ? readFileSync(file, "utf8") : null });
      return { reply: words.reply };
    } } });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    let n = 0;
    const op = async (name, input) => {
      const response = await fetch(`${base}/api/ops/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `seed-${++n}`, input }) });
      const answer = (await response.json()).result;
      assert.ok(answer?.id, `${name}: ${JSON.stringify(answer)}`);
      return answer;
    };
    await op("note.create", { title: words.top });
    await op("note.create", { parent: words.top, title: words.under });
    await op("note.create", { title: words.long });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-ask-${locale}-${name}.png`) }); };
    const got = async (count) => {
      const until = Date.now() + 5000;
      while (asked.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(asked.length, count, "the question reached the engine");
      return asked[count - 1];
    };

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(base + "/#p=note.list");
    const bar = page.locator("main.page > .ask");
    const field = bar.locator(".ask-form input[role=combobox]");
    await field.waitFor();
    assert.match(await field.getAttribute("placeholder"), words.placeholder, "the bar says what it is for here");
    assert.equal(await page.locator(".workspace").getAttribute("data-alfred"), "closed");
    // The bar is a row under the page, not over it.
    const under = async (message) => {
      const [body, row] = [await page.locator("main.page > .page-body").boundingBox(), await bar.locator(".ask-form").boundingBox()];
      assert.ok(row.y >= body.y + body.height - 1, `${message}: ${JSON.stringify({ body, row })}`);
      assert.ok(row.x >= 0 && row.x + row.width <= page.viewportSize().width, `${message}: the bar is inside the window`);
    };
    await under("Recent");

    // Typing a page's name lists the pages named so, the one named exactly so first; the last row asks.
    await field.fill(words.top.toLowerCase());
    const rows = bar.locator(".ask-found button[role=option]");
    await rows.first().waitFor();
    const labels = await rows.locator("span").allTextContents();
    assert.equal(labels[0], words.top);
    assert.equal(labels[1], words.long, "a name that only starts with the words comes after");
    assert.equal(await rows.last().getAttribute("aria-selected"), "true", "Enter asks: a note's name is not taken for where to go");
    // A long name is cut, not spilled over the key hint beside it.
    const cut = await rows.nth(1).evaluate((row) => { const box = row.getBoundingClientRect(), name = row.querySelector("span").getBoundingClientRect(); return name.right <= box.right && name.height < 30; });
    assert.ok(cut, "a long page name stays on its line");
    await shot(page, "found");

    // Enter: asked from Recent, no page is open.
    await field.press("Enter");
    const first = await got(1);
    assert.equal(first.goal, words.top.toLowerCase());
    assert.equal(first.context.view, "note.list");
    assert.equal(first.context.open, undefined, "nothing is open on Recent");
    await bar.locator(".ask-card .reply-text", { hasText: words.reply }).waitFor();
    await shot(page, "answer");
    await bar.locator(".ask-close").click();

    // A found page opens on a click.
    await field.fill(words.under.slice(0, 3));
    await rows.first().click();
    const title = page.locator(".nt-title");
    await title.waitFor();
    assert.equal(await title.inputValue(), words.under);
    assert.equal(await field.inputValue(), "");

    // Words typed in the page, then ⌘J and a question at once: Zirma is told which page, and reads it as it stands.
    const doc = page.locator(".nt-doc");
    await doc.click();
    await page.keyboard.type(words.typed);
    await page.keyboard.press("Meta+j");
    assert.ok(await field.evaluate((input) => document.activeElement === input), "⌘J puts the cursor in the bar");
    await page.keyboard.type(words.ask);
    await page.keyboard.press("Enter");
    const second = await got(2);
    assert.deepEqual(second.context.open, { id: `${words.top}/${words.under}`, title: words.under });
    assert.equal(second.context.selection, undefined, "the open page is not a thing picked for this turn");
    assert.ok(second.text?.includes(words.typed), `the page was saved before the question went: ${JSON.stringify(second.text)}`);
    await bar.locator(".ask-card .reply-text", { hasText: words.reply }).waitFor();
    await under("a page");
    // A toast of the page's own (the assistant changed one of its pages meanwhile) is not said under the card.
    const toast = page.locator(".nt-toast");
    if (await toast.isVisible()) assert.ok(apart(await toast.boundingBox(), await bar.locator(".ask-card").boundingBox()), "the toast and the card");
    await shot(page, "page-answer");
    await bar.locator(".ask-close").click();

    // Zirma's panel opens beside the page (⌘.), and the bar gives way to it; what is asked there carries the page too.
    await page.keyboard.press("Meta+.");
    await page.locator('.workspace[data-alfred="open"]').waitFor();
    assert.equal(await bar.count(), 0);
    assert.equal(await title.inputValue(), words.under, "the page stays beside the panel");
    const composer = page.locator(".composer textarea").last();
    await composer.fill(words.other);
    await composer.press("Enter");
    const third = await got(3);
    assert.equal(third.context.open?.id, `${words.top}/${words.under}`);
    await shot(page, "panel");
    await page.keyboard.press("Meta+.");
    await field.waitFor();
    // The reply has been read by now. Reading it is not something the turn did: no line for it under the reply.
    await bar.locator(".ask-card .reply-text").waitFor();
    await page.waitForTimeout(600);
    assert.equal(await bar.locator(".ask-did").count(), 0, "a read reply shows no receipt of being read");

    // Narrow: nothing of the page's own (its help button, the path and buttons above) shares room with the bar.
    // (At 700 and under the app is laid out as on a phone: further down.)
    for (const width of [860, 720]) {
      await page.setViewportSize({ width, height: 700 });
      await page.waitForTimeout(150);
      await field.waitFor();
      await under(`${width} wide`);
      const row = await bar.locator(".ask-form").boundingBox();
      for (const selector of [".nt-help-btn", ".nt-top-in", ".nt-title"]) {
        const one = page.locator(selector).first();
        if (await one.isVisible()) assert.ok(apart(row, await one.boundingBox()), `${selector} and the bar at ${width}`);
      }
      assert.ok((await field.boundingBox()).width >= 120, `room to type at ${width}`);
      await shot(page, `w${width}`);
    }

    // A conversation page is still its own: no bar under Chats.
    await page.setViewportSize({ width: 1180, height: 790 });
    await page.goto(base + "/#p=core.chat");
    await page.locator('main.page[data-page="core.chat"]').waitFor();
    assert.equal(await page.locator("main.page > .ask").count(), 0);

    // A phone: Zirma's button brings the bar up in the dock's place, as on the other pages.
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: true });
    phone.setDefaultTimeout(5000);
    await phone.goto(base + `/#p=note.list`);
    await phone.locator(".dock-alfred").waitFor();
    await phone.locator(".nt-row", { hasText: words.under }).click();
    await phone.locator(".nt-title").waitFor();
    await phone.locator(".dock-alfred").click();
    const dockField = phone.locator(".ask[data-dock] .ask-form input[role=combobox]");
    await dockField.waitFor();
    assert.equal(await phone.locator(".workspace").getAttribute("data-sheet"), null, "the bar, not the panel's sheet");
    await dockField.fill(words.ask);
    await shot(phone, "phone");
    const box = await phone.locator(".ask[data-dock] .ask-form").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, "the bar fits the phone");
    await dockField.press("Enter");
    const fourth = await got(4);
    assert.equal(fourth.context.open?.id, `${words.top}/${words.under}`);
    await phone.locator(".ask-card .reply-text", { hasText: words.reply }).waitFor();
    await shot(phone, "phone-answer");
  });
}
