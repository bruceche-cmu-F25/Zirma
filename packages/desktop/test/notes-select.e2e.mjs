/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-select.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-zirma.md 2.4 (Z3):
 * words selected on a page are asked about from the bar over them, with ⌘J, or a page as a whole with `/ask`. The
 * question carries the words as its `selection`, as the page has them now; a change Zirma proposes shows where the
 * words are, and the answer card stays down for it. Since 2.6 (Z4) an answer in words shows under the words too
 * (notes-select-actions.e2e.mjs has the rest of that). */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

const WORDS = {
  en: {
    top: "Pour-over", under: "V60 recipe",
    lines: ["Water at 92 degrees, bloom for **40 seconds**.", "One to fifteen, a medium-fine grind, poured in three slow rounds.", "Stir it gently at the end."],
    typed: " Then wait.", about: /^2 lines of “V60 recipe”$/, one: /^1 line of “V60 recipe”$/, button: /^Ask /, barAsk: /^Ask$/, slash: "ask",
    shorter: "One to fifteen, medium-fine, three pours.", why: "Shorter, same numbers.", change: "Make it shorter", explain: "What does this mean",
    reply: "It means stirring once so the bed settles flat.", whole: "Summarise this page", yes: "Yes",
  },
  zh: {
    top: "手冲", under: "V60 参数",
    lines: ["水温 92 度，闷蒸 **40 秒**。", "粉水比 1:15，研磨中细，分三次慢慢注水。", "最后轻轻搅拌一下。"],
    typed: "再等一会。", about: /^《V60 参数》里的 2 行$/, one: /^《V60 参数》里的 1 行$/, button: /^问 /, barAsk: /^问$/, slash: "问",
    shorter: "粉水比 1:15，中细，注三次。", why: "改短了，数字没变。", change: "改短", explain: "这是什么意思",
    reply: "搅一下是为了让粉层平整。", whole: "总结这一页", yes: "好",
  },
};

/** No two of these boxes share any room. */
const apart = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): selected words are asked about, and what comes of it shows where they are`, async (t) => {
    const words = WORDS[locale];
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-select-test-"));
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const id = `${words.top}/${words.under}`;
    const file = () => (existsSync(join(root, `${id}.md`)) ? readFileSync(join(root, `${id}.md`), "utf8") : null);
    /** What the engine was handed with each question, and the page's file as it was then. A question about selected
     * words waits until the test lets it go on, so the page can be seen while it works. */
    const asked = [];
    let release = () => {};
    const home = openHome({ dataDir, modules: [notes], engine: { submit: async (request) => {
      asked.push({ goal: request.goal, context: request.context, text: file() });
      const selected = request.context?.selection?.text;
      if (selected && request.goal === words.change) {
        await new Promise((resolve) => { release = resolve; });
        const propose = request.tools.find((tool) => tool.name === "propose");
        const said = await propose.execute({ title: words.change, summary: words.why, calls: [{ tool: "note_edit", params: { page: id, find: words.lines[1], replace: words.shorter } }] }, new AbortController().signal);
        assert.match(said, /^Proposed/, said);
        return { reply: words.why };
      }
      return { reply: words.reply };
    } } });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      release();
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
    writeFileSync(join(root, `${id}.md`), `${words.lines.join("\n\n")}\n`);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-select-${locale}-${name}.png`) }); };
    const got = async (count) => {
      const until = Date.now() + 5000;
      while (asked.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(asked.length, count, "the question reached the engine");
      return asked[count - 1];
    };
    const until = async (check, message) => {
      const end = Date.now() + 5000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(message);
    };
    /** Selects the words of the page's blocks `first` to `last` (whole blocks), the way a mouse would. */
    const select = (page, first, last = first) => page.evaluate(([a, b]) => {
      // A mouse puts the cursor in the words first.
      document.querySelector(".nt-doc").focus();
      const blocks = document.querySelectorAll(".nt-doc > *");
      const range = document.createRange();
      range.setStart(blocks[a], 0);
      range.setEnd(blocks[b], blocks[b].childNodes.length);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }, [first, last]);
    const open = async (page) => {
      await page.goto(base + "/#p=note.list");
      await page.locator(".nt-row", { hasText: words.under }).click();
      await page.locator(".nt-title").waitFor();
      await page.locator(".nt-doc p", { hasText: words.lines[2] }).waitFor();
    };

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await open(page);
    const bar = page.locator("main.page > .ask");
    const field = bar.locator(".ask-form input[role=combobox]");
    const about = bar.locator(".ask-about > span");
    const doc = page.locator(".nt-doc");
    const marked = page.locator(".nt-doc .nt-asked");

    // Words typed, not yet saved, then the two lines selected at once: the bar over them has "Ask".
    await doc.locator("p", { hasText: words.lines[1].slice(0, 8) }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(words.typed);
    await select(page, 0, 1);
    const ask = page.locator(".nt-bar .nt-bar-ask");
    await ask.waitFor();
    assert.match(await ask.innerText(), words.barAsk);
    await shot(page, "bar");
    await ask.click();
    // The words go to the bar under the page, with the cursor after them; on the page they stay marked.
    await about.waitFor();
    assert.match(await about.innerText(), words.about);
    assert.ok(await field.evaluate((input) => document.activeElement === input), "the cursor is in the bar");
    assert.equal(await page.locator(".nt-bar").count(), 0, "the selection's own bar is gone");
    assert.match((await marked.allInnerTexts()).join(""), new RegExp(words.lines[1].slice(0, 6)));
    assert.equal(await bar.locator(".ask-chips .suggestion").count(), 3, "likely words, one tap each");
    assert.ok(apart(await bar.locator(".ask-about").boundingBox(), await field.boundingBox()), "the words' label and the field");
    await shot(page, "about");

    // Asked: Zirma is handed the words as the file has them (emphasis and all), and the page as it is now.
    await field.fill(words.change);
    await field.press("Enter");
    const first = await got(1);
    assert.equal(first.goal, words.change);
    assert.deepEqual(first.context.open, { id, title: words.under });
    assert.equal(first.context.selection.id, id);
    assert.match(first.context.selection.title, words.about);
    assert.equal(first.context.selection.text, `${words.lines[0]}\n\n${words.lines[1]}${words.typed}`);
    assert.ok(first.text?.includes(words.typed), `the page was saved before the question went: ${JSON.stringify(first.text)}`);
    // While it works the words stay marked, and no card comes up over the page.
    await page.waitForTimeout(300);
    assert.ok(await marked.count() > 0, "still marked while it works");
    assert.equal(await bar.locator(".ask-card").count(), 0, "no card while it works");
    await shot(page, "working");

    // The change shows where the words are, struck through and the new words beside them; still no card.
    release();
    const ins = page.locator(".nt-doc .nt-sug-ins", { hasText: words.shorter });
    await ins.waitFor();
    assert.match(await page.locator(".nt-doc .nt-sug-del").innerText(), new RegExp(words.lines[1].slice(0, 6)));
    await page.locator(".nt-doc .nt-sug-why", { hasText: words.why }).waitFor();
    await until(async () => (await marked.count()) === 0, "the mark goes once it is answered");
    assert.equal(await bar.locator(".ask-card").count(), 0, "the change is on the page, not in a card");
    await shot(page, "proposed");
    // Yes writes it, and only then.
    assert.ok(!file().includes(words.shorter));
    await page.locator(".nt-doc .nt-sug-card .nt-pri").click();
    await until(() => file().includes(words.shorter), "a yes writes the change");
    await doc.locator("p", { hasText: words.shorter }).waitFor();
    await until(async () => (await page.locator(".nt-doc .nt-sug-ins").count()) === 0, "the suggestion goes once it is taken");

    // ⌘J with one line selected: the same, from the keys. A question that only asks is answered under the words
    // (notes-zirma.md 2.6), not in the card over the bar; the words stay marked until that answer is closed.
    await select(page, 2);
    await page.keyboard.press("Meta+j");
    await about.waitFor();
    assert.match(await about.innerText(), words.one);
    await field.fill(words.explain);
    await field.press("Enter");
    const second = await got(2);
    assert.equal(second.goal, words.explain);
    assert.equal(second.context.selection.text, words.lines[2]);
    await page.locator(".nt-doc .nt-answer .nt-answer-text", { hasText: words.reply }).waitFor();
    assert.equal(await bar.locator(".ask-card").count(), 0, "the answer is under the words");
    await shot(page, "answer");
    await page.locator(".nt-doc .nt-answer .nt-answer-x").click();
    await until(async () => (await marked.count()) === 0 && (await about.count()) === 0, "closed: no longer marked");

    // Let go of from the bar (Escape in the empty field): nothing is asked and nothing stays marked.
    await select(page, 0);
    await page.keyboard.press("Meta+j");
    await about.waitFor();
    assert.ok(await marked.count() > 0);
    await field.press("Escape");
    await until(async () => (await about.count()) === 0 && (await marked.count()) === 0, "let go of");
    assert.equal(asked.length, 2);

    // `/ask` on an empty line: the cursor goes to the bar, and the question is about the page as a whole.
    await doc.locator("p", { hasText: words.lines[2] }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(`/${words.slash}`);
    const option = page.locator(".nt-slash button[role=option]", { has: page.locator("span", { hasText: words.button }) });
    await option.waitFor();
    await shot(page, "slash");
    await page.keyboard.press("Enter");
    await until(() => field.evaluate((input) => document.activeElement === input), "/ask puts the cursor in the bar");
    assert.equal(await about.count(), 0, "nothing picked: the page is what is asked about");
    assert.ok(!(await doc.innerText()).includes(`/${words.slash}`), "the / words go");
    await page.keyboard.type(words.whole);
    await page.keyboard.press("Enter");
    const third = await got(3);
    assert.equal(third.context.selection, undefined);
    assert.equal(third.context.open?.id, id);
    await bar.locator(".ask-card .reply-text", { hasText: words.reply }).waitFor();
    await bar.locator(".ask-close").click();

    // Narrow: the bar over the words stays inside the page's column; in the ask bar, the label and the field share
    // no room. (At 700 and under the app is laid out as on a phone: further down.)
    for (const width of [860, 720]) {
      await page.setViewportSize({ width, height: 700 });
      await page.waitForTimeout(150);
      await select(page, 1);
      await ask.waitFor();
      const over = await page.locator(".nt-bar").boundingBox(), column = await page.locator(".nt-editor-wrap").boundingBox();
      assert.ok(over.x >= column.x - 1 && over.x + over.width <= column.x + column.width + 1, `the bar over the words fits at ${width}: ${JSON.stringify({ over, column })}`);
      await shot(page, `w${width}-bar`);
      await ask.click();
      await about.waitFor();
      assert.ok(apart(await bar.locator(".ask-about").boundingBox(), await field.boundingBox()), `the label and the field at ${width}`);
      assert.ok((await field.boundingBox()).width >= 120, `room to type at ${width}`);
      await shot(page, `w${width}-about`);
      await field.press("Escape");
      await until(async () => (await about.count()) === 0, "let go of");
    }

    // A phone: the bar over the words has it too, and the ask bar comes up in the dock's place with the words in it.
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: true });
    phone.setDefaultTimeout(5000);
    await open(phone);
    await select(phone, 1);
    // Icons only there: the label is the button's name.
    const phoneAsk = phone.locator(".nt-bar .nt-bar-ask");
    await phoneAsk.waitFor();
    const over = await phone.locator(".nt-bar").boundingBox();
    assert.ok(over.x >= 0 && over.x + over.width <= 390, `the bar over the words fits the phone: ${JSON.stringify(over)}`);
    await shot(phone, "phone-bar");
    await phoneAsk.click();
    const dock = phone.locator(".ask[data-dock]");
    await dock.locator(".ask-about > span").waitFor();
    assert.match(await dock.locator(".ask-about > span").innerText(), words.one);
    const row = await dock.locator(".ask-form").boundingBox();
    assert.ok(row.x >= 0 && row.x + row.width <= 390, "the bar fits the phone");
    assert.ok(apart(await dock.locator(".ask-about").boundingBox(), await dock.locator(".ask-form input[role=combobox]").boundingBox()), "the label and the field on a phone");
    assert.ok((await dock.locator(".ask-form input[role=combobox]").boundingBox()).width >= 60, "room to type on a phone");
    await shot(phone, "phone-about");
    await dock.locator(".ask-form input[role=combobox]").fill(words.explain);
    await dock.locator(".ask-form input[role=combobox]").press("Enter");
    const fourth = await got(4);
    assert.equal(fourth.context.selection.text, `${words.shorter}${words.typed}`);
  });
}
