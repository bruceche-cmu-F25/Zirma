/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-select-actions.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-zirma.md 2.6 (Z4):
 * selected words can be explained, translated or asked about from the bar over them. The answer shows under the
 * words, in the page, not in the card over the ask bar; what is written next in the bar goes on with the same
 * conversation about the same words. A translation takes the words' place or goes under them only on a click, and
 * not once the words changed. The engine is a fake: what it is handed is what is checked. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

import { readPdfPages } from "../../server/src/pdf.ts";

// Each page has a line in the app's language and one in the other, so a translation goes both ways.
const WORDS = {
  en: {
    top: "Pour-over", under: "V60 recipe",
    lines: ["Bloom for **40 seconds** first, so the gas escapes.", "先闷蒸 40 秒，再分三次注水。", "Stir it gently at the end."],
    tr: { "先闷蒸 40 秒，再分三次注水。": "Bloom for 40 seconds, then pour in three stages.", "Stir it gently": "轻轻搅拌", "Bloom for **40 seconds** first, so the gas escapes.": "先闷蒸 **40 秒**，让气体排出。" },
    buttons: ["Explain", "Translate", "Ask"], explain: "Explain", toLine1: "Translate to English", toLine2: "Translate to Chinese", head1: "English", switchTo: "To English",
    explanation: "Blooming means wetting the grounds first so trapped gas can escape.", follow: "Follow up", chat: "Open in chat", keep: "Add to page", replace: "Replace", below: "Insert below",
    question: "Why 40 seconds?", answer: "Long enough for most of the gas to leave.", simpler: "Simpler", about: /^1 line of “V60 recipe”$/, stale: "The words changed", undo: "Undo",
  },
  zh: {
    top: "手冲", under: "V60 参数",
    lines: ["水温 92 度，闷蒸 **40 秒**。", "Swirl gently so every ground gets wet.", "最后轻轻搅拌一下。"],
    tr: { "Swirl gently so every ground gets wet.": "轻轻晃一晃，让每一粒粉都湿透。", "轻轻搅拌": "Stir gently", "水温 92 度，闷蒸 **40 秒**。": "Water at 92°C, bloom for **40 seconds**." },
    buttons: ["解释", "翻译", "问"], explain: "解释", toLine1: "翻成中文", toLine2: "翻成英文", head1: "中文", switchTo: "换成中文",
    explanation: "闷蒸就是先倒一点水让粉泡一会儿，把里面的气体放掉。", follow: "追问", chat: "在对话里看", keep: "放进页里", replace: "替换", below: "插在下面",
    question: "为什么是 40 秒？", answer: "这么久，大部分气体就放完了。", simpler: "再简单点", about: /^《V60 参数》里的 1 行$/, stale: "原文改过了", undo: "撤销",
  },
};

/** No two of these boxes share any room. */
const apart = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const inside = (inner, outer) => inner.x >= outer.x - 1 && inner.x + inner.width <= outer.x + outer.width + 1;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): selected words are explained, translated and asked about, the answer under them`, async (t) => {
    const words = WORDS[locale];
    // The second line (the other language) and the third (a few words of it in the app's language).
    const line2Part = locale === "en" ? "Stir it gently" : "轻轻搅拌";
    const browser = await chrome(t);
    const { dataDir, serve, onEnd } = throwawayWorld(t, "notes-actions");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const id = `${words.top}/${words.under}`;
    const file = () => (existsSync(join(root, `${id}.md`)) ? readFileSync(join(root, `${id}.md`), "utf8") : "");
    /** What the engine was handed with each turn. The first explanation waits until the test lets it go on. */
    const asked = [];
    let hold = true, release = () => {};
    const { home, base, op } = await serve({ modules: [notes], engine: { submit: async (request) => {
      asked.push({ goal: request.goal, context: request.context, thread: request.thread, history: request.history.length });
      const selection = request.context?.selection;
      if (selection?.action === "explain") {
        if (hold) { hold = false; await new Promise((resolve) => { release = resolve; }); }
        return { reply: words.explanation };
      }
      if (selection?.action === "translate") return { reply: words.tr[selection.text] ?? `(${selection.to}) ${selection.text}` };
      return { reply: words.answer };
    } } });
    onEnd(() => release());
    await op("note.create", { title: words.top });
    await op("note.create", { parent: words.top, title: words.under });
    writeFileSync(join(root, `${id}.md`), `${words.lines.join("\n\n")}\n`);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-actions-${locale}-${name}.png`) }); };
    const until = async (check, message) => {
      const end = Date.now() + 5000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(typeof message === "function" ? await message() : message);
    };
    const got = async (count) => {
      await until(() => asked.length >= count, `turn ${count} reached the engine (${asked.length})`);
      return asked[count - 1];
    };
    /** Selects `text` in the page (not in an answer), the way a mouse would. */
    const select = (page, text) => page.evaluate((text) => {
      const doc = document.querySelector(".nt-doc");
      doc.focus();
      const block = [...doc.children].find((one) => !one.classList.contains("nt-answer-host") && one.textContent.includes(text));
      if (!block) throw new Error(`not on the page: ${text}`);
      // The words may run across a few text nodes (emphasis): find where they start and end.
      const start = block.textContent.indexOf(text), end = start + text.length;
      const range = document.createRange();
      const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let seen = 0;
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const next = seen + node.data.length;
        if (start >= seen && start <= next) range.setStart(node, start - seen);
        if (end >= seen && end <= next) { range.setEnd(node, end - seen); break; }
        seen = next;
      }
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }, text);
    const plain = (markdown) => markdown.replace(/\*\*/g, "");
    const open = async (page) => {
      await page.goto(base + "/#p=note.list");
      await page.locator(".nt-row", { hasText: words.under }).click();
      await page.locator(".nt-title").waitFor();
      await page.locator(".nt-doc p", { hasText: words.lines[1] }).first().waitFor();
    };

    const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await open(page);
    const bar = page.locator("main.page > .ask");
    const field = bar.locator(".ask-form [role=combobox]");
    const about = bar.locator(".ask-about > span");
    const card = page.locator(".nt-doc .nt-answer");
    const marked = page.locator(".nt-doc .nt-asked");
    const block = (text) => page.locator(".nt-doc > p", { hasText: text });
    /** The card sits right under the block that holds the words, before the next one. */
    const under = async (text, next) => {
      const words = await block(text).boundingBox(), box = await card.boundingBox(), after = next ? await block(next).boundingBox() : null;
      return box.y >= words.y + words.height - 1 && (!after || after.y >= box.y + box.height - 1);
    };
    /** Nothing in the card overlaps. Measured all at once, on a still card: box by box, one round trip each, a card
     * still settling (its answer just put in) is measured half before and half after. */
    const tidy = async (where) => {
      await card.evaluate((element) => new Promise((done) => {
        const at = () => JSON.stringify([...element.querySelectorAll("*")].map((one) => one.getBoundingClientRect().toJSON()));
        let before = at();
        const step = () => requestAnimationFrame(() => requestAnimationFrame(() => { const now = at(); if (now === before) done(); else { before = now; step(); } }));
        step();
      }));
      const boxes = await card.evaluate((element) => [...element.querySelectorAll(".nt-answer-head > *, .nt-answer-acts > *")]
        .filter((one) => one.getClientRects().length && getComputedStyle(one).visibility !== "hidden")
        .map((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return { text: one.textContent, box: { x, y, width, height } }; }));
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(apart(boxes[i].box, boxes[j].box), `${where}: "${boxes[i].text}" and "${boxes[j].text}" overlap`);
      assert.ok(inside(await card.boundingBox(), await page.locator(".nt-editor-wrap").boundingBox()), `${where}: the card stays in the page's column`);
    };

    // The bar over selected words: the formatting, then Explain, Translate and Ask, each a word and an icon.
    await select(page, plain(words.lines[0]));
    const z = page.locator(".nt-bar .nt-bar-z");
    await z.first().waitFor();
    assert.deepEqual(await z.allInnerTexts(), words.buttons);
    assert.equal(await page.locator(".nt-bar .nt-bar-z svg").count(), 3, "each has a line icon");
    assert.ok(inside(await page.locator(".nt-bar").boundingBox(), await page.locator(".nt-editor-wrap").boundingBox()), "the bar fits the column");
    await shot(page, "bar");

    // Explain: asked at once, with the words as the file has them; the card is under them while it works, and the
    // card over the ask bar stays down.
    await page.locator('.nt-bar [data-ask="explain"]').click();
    const first = await got(1);
    assert.equal(first.goal, words.explain);
    assert.deepEqual(first.context.selection, { id, title: first.context.selection.title, text: words.lines[0], action: "explain" });
    assert.match(first.context.selection.title, words.about);
    await card.waitFor();
    assert.ok(await under(plain(words.lines[0]), plain(words.lines[1])), "the card is under the words");
    assert.ok(await marked.count() > 0, "the words stay marked");
    assert.match(await about.innerText(), words.about, "the words wait in the bar for a follow-up");
    await shot(page, "explain-working");
    release();
    await card.locator(".nt-answer-text", { hasText: words.explanation }).waitFor();
    const printed = (await readPdfPages(await page.pdf({ format: "A4" }))).pages.join(" ").replace(/\s+/g, " ");
    assert.ok(printed.includes(plain(words.lines[0])), "printing keeps the note's words");
    assert.ok(!printed.includes(words.explanation), "printing leaves out the answer until it is added");
    await page.waitForTimeout(400);
    assert.equal(await bar.locator(".ask-card").count(), 0, "the answer is under the words, not in the card over the bar");
    assert.ok(await marked.count() > 0, "still marked while the answer is open");
    await tidy("explained");
    await shot(page, "explained");

    // Follow up: the bar's next words go on with the same conversation, about the same words.
    await card.getByRole("button", { name: words.follow }).click();
    await until(() => field.evaluate((input) => document.activeElement === input), "the cursor goes to the bar");
    await until(async () => (await bar.locator(".ask-chips .suggestion", { hasText: words.simpler }).count()) > 0,
      async () => `the likely words are follow-ups: ${await bar.evaluate((node) => `${document.activeElement?.outerHTML.slice(0, 120)} | ${node.innerHTML.slice(0, 600)}`)}`);
    await field.fill(words.question);
    await field.press("Enter");
    const second = await got(2);
    assert.equal(second.goal, words.question);
    assert.equal(second.thread, first.thread, "the same conversation");
    assert.equal(second.history, 2, "the explanation is in what the model reads");
    assert.equal(second.context.selection.text, words.lines[0], "the same words, with no click's action");
    assert.equal(second.context.selection.action, undefined);
    await card.locator(".nt-answer-text", { hasText: words.answer }).waitFor();
    assert.equal(await card.locator(".nt-answer-q", { hasText: words.question }).count(), 1, "the follow-up's question is shown");
    assert.match(await about.innerText(), words.about, "still in the bar: the conversation goes on");
    assert.equal(await bar.locator(".ask-card").count(), 0);
    await tidy("followed up");
    await shot(page, "followed");

    // Add to page: the newest answer goes in as a quote under the words, and Undo takes it back.
    await card.getByRole("button", { name: words.keep }).click();
    await until(async () => (await card.count()) === 0 && (await marked.count()) === 0 && (await about.count()) === 0, "kept: the card and the words in the bar go");
    await page.locator(".nt-doc blockquote", { hasText: words.answer }).waitFor();
    await until(() => file().includes(`> ${words.answer}`), () => `saved as a quote: ${file()}`);
    await page.locator(".tell button", { hasText: words.undo }).click();
    await until(() => !file().includes(words.answer), () => `undone: ${file()}`);

    // Translate the line in the other language: to the app's language; the answer is the translation, with
    // Replace / Insert below. Insert below keeps both.
    await select(page, words.lines[1]);
    await page.locator('.nt-bar [data-ask="translate"]').click();
    const third = await got(3);
    assert.equal(third.goal, words.toLine1);
    assert.equal(third.context.selection.action, "translate");
    assert.equal(third.context.selection.to, locale);
    assert.notEqual(third.thread, first.thread, "other words: a new conversation");
    await card.locator(".nt-answer-text", { hasText: words.tr[words.lines[1]] }).waitFor();
    assert.equal(await card.locator(".nt-answer-head b").innerText(), locale === "en" ? "English" : "中文");
    assert.ok(await under(words.lines[1], plain(words.lines[2])), "the translation is under the line");
    await tidy("translated");
    await shot(page, "translated");
    await card.getByRole("button", { name: words.below }).click();
    await until(async () => (await card.count()) === 0, "inserted: the card goes");
    await until(() => file().includes(`${words.lines[1]}\n\n${words.tr[words.lines[1]]}\n`), () => `both kept, the translation under: ${file()}`);

    // Replace: a few words of a line, in their place, the rest of the line as it was.
    await select(page, line2Part);
    await page.locator('.nt-bar [data-ask="translate"]').click();
    const fourth = await got(4);
    assert.equal(fourth.goal, words.toLine2);
    await card.locator(".nt-answer-text", { hasText: words.tr[line2Part] }).waitFor();
    await card.getByRole("button", { name: words.replace }).click();
    await until(() => file().includes(plain(words.lines[2]).replace(line2Part, words.tr[line2Part])), () => `replaced in place: ${file()}`);

    // Words changed after they were asked about: Replace is off, and says why; the other direction is one click,
    // in the same conversation.
    await select(page, plain(words.lines[0]));
    await page.locator('.nt-bar [data-ask="translate"]').click();
    const fifth = await got(5);
    await card.locator(".nt-answer-text").waitFor();
    await block(plain(words.lines[0])).click();
    // Inside the words (typing after them leaves them as they were).
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type("x");
    await card.locator(".nt-answer-stale", { hasText: words.stale }).waitFor();
    assert.ok(await card.getByRole("button", { name: words.replace }).isDisabled(), "no replacing words that changed");
    await tidy("stale");
    await shot(page, "stale");
    await card.getByRole("button", { name: words.switchTo }).click();
    const sixth = await got(6);
    assert.equal(sixth.thread, fifth.thread);
    assert.equal(sixth.context.selection.to, fifth.context.selection.to === "zh" ? "en" : "zh");
    await until(async () => (await card.locator(".nt-answer-turn").count()) === 2, "the new translation follows");

    // Escape in the page lets it go: the card, the mark and the words in the bar.
    await block(plain(words.lines[0]).slice(0, 8)).first().click();
    await page.keyboard.press("Escape");
    await until(async () => (await card.count()) === 0 && (await marked.count()) === 0 && (await about.count()) === 0,
      async () => `let go of: card ${await card.count()}, marked ${await marked.count()}, about ${await about.count()}, focus ${await page.evaluate(() => document.activeElement?.className)}`);

    // Ask: the words go to the bar and the card waits under them for the question; the answer comes there.
    await select(page, words.lines[1]);
    await page.locator('.nt-bar [data-ask="ask"]').click();
    await about.waitFor();
    await card.waitFor();
    await field.fill(words.question);
    await field.press("Enter");
    const seventh = await got(7);
    assert.equal(seventh.context.selection.action, undefined);
    assert.notEqual(seventh.thread, sixth.thread, "new words: a new conversation");
    await card.locator(".nt-answer-text", { hasText: words.answer }).waitFor();
    await page.waitForTimeout(300);
    assert.equal(await bar.locator(".ask-card").count(), 0);
    // Escape in the empty bar takes the words out of it; the answer stays until it is closed.
    await field.press("Escape");
    await until(async () => (await about.count()) === 0, "out of the bar");
    assert.equal(await card.count(), 1, "the answer stays");
    await card.locator(".nt-answer-x").click();
    await until(async () => (await card.count()) === 0 && (await marked.count()) === 0, "closed");

    // Narrower: the bar and the card stay in the column, nothing in them overlaps.
    for (const width of [860, 720]) {
      await page.setViewportSize({ width, height: 760 });
      await page.waitForTimeout(150);
      await select(page, words.lines[1]);
      await z.first().waitFor();
      assert.ok(inside(await page.locator(".nt-bar").boundingBox(), await page.locator(".nt-editor-wrap").boundingBox()), `the bar fits at ${width}`);
      await page.locator('.nt-bar [data-ask="explain"]').click();
      await card.locator(".nt-answer-text").waitFor();
      await tidy(`w${width}`);
      await shot(page, `w${width}`);
      await card.locator(".nt-answer-x").click();
      await until(async () => (await card.count()) === 0, "closed");
    }

    // 「在对话里看」: the conversation says which page and which words the question was about, in a quiet line over
    // the message (desk.md v0.8 §15.1).
    await select(page, words.lines[1]);
    await z.first().waitFor();
    await page.locator('.nt-bar [data-ask="explain"]').click();
    const eighth = await got(8);
    await card.locator(".nt-answer-text").waitFor();
    await card.getByRole("button", { name: words.chat }).click();
    const aboutLine = page.locator(".zirma .turn .asked-about").last();
    await aboutLine.waitFor();
    const quoted = await aboutLine.textContent();
    assert.ok(quoted.startsWith(`${eighth.context.selection.title}${locale === "zh" ? "：" : ": "}`), quoted);
    assert.ok(quoted.includes(eighth.context.selection.text.replace(/\s+/g, " ").trim()), quoted);
    await tidy("asked about, in the conversation");
    await shot(page, "asked-about");

    // A phone: the three are icons only, the bar fits, and the answer card fits the screen.
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: true });
    phone.setDefaultTimeout(5000);
    await open(phone);
    await select(phone, words.lines[1]);
    const phoneZ = phone.locator(".nt-bar .nt-bar-z");
    await phoneZ.first().waitFor();
    assert.deepEqual((await phoneZ.allInnerTexts()).map((text) => text.trim()), ["", "", ""], "icons only");
    const over = await phone.locator(".nt-bar").boundingBox();
    assert.ok(over.x >= 0 && over.x + over.width <= 390, `the bar fits the phone: ${JSON.stringify(over)}`);
    await shot(phone, "phone-bar");
    await phone.locator('.nt-bar [data-ask="translate"]').click();
    const phoneCard = phone.locator(".nt-doc .nt-answer");
    await phoneCard.locator(".nt-answer-text").waitFor();
    const box = await phoneCard.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, "the card fits the phone");
    const acts = await phoneCard.locator(".nt-answer-acts > *").all();
    for (let i = 0; i < acts.length; i++) for (let j = i + 1; j < acts.length; j++) assert.ok(apart(await acts[i].boundingBox(), await acts[j].boundingBox()), "the card's buttons on a phone");
    await shot(phone, "phone-card");
  });
}
