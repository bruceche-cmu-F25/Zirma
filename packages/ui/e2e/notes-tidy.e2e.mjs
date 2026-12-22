/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-tidy.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-zirma.md 2.2, 2.3 (Z2):
 * what is pasted lands as it is, on Recent, in an empty page or in the bar under the page; one line at the top of the
 * page offers to tidy it, and only a press sends the page to the model; what comes back replaces the page, can be
 * compared with the original and taken back; a page changed meanwhile is not written over. The model here is a
 * stand-in that hands in a fixed page: how well a real one tidies is scripts/eval's to say. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, oldRules, tidyStates } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: {
    untitled: "Untitled", top: "Pour-over", under: "V60 recipe",
    pasted: ["Wednesday sync with Lin about the release", "Lin: the docs will be ready by Friday", "Me: I will build the package on Thursday", "Sam: the changelog still needs a pass", "Decision: we ship next Tuesday"],
    tidied: "## Decision\n\nWe ship next Tuesday.\n\n## Who said what\n\n- Lin: the docs will be ready by Friday\n- Me: I will build the package on Thursday\n- Sam: the changelog still needs a pass\n",
    name: "Release sync", heading: "Decision", offer: /^Pasted: \d+ characters$/, sends: /sends this page to the model/, running: /^Tidying this page$/, done: /^Tidied this page$/,
    held: /You changed this page meanwhile/, made: /^Kept what you pasted as this page$/, thought: "Try the lighter roast next week.", extra: "One more line of mine.",
    keep: "Keep what I pasted as a page in my notes", chip: /characters$/, webOff: /web is switched off/, rule: "Meetings: decisions first.", back: /^Back to /,
    starters: ["Keep as a note", "Explain it to me", "Just the key points", "Make a comparison table"], starter: "Make a timeline",
  },
  zh: {
    untitled: "无标题", top: "手冲", under: "V60 参数",
    pasted: ["周三和林晓对了一下发布的事", "林晓：文档周五前给", "我：周四把包打好", "小山：更新日志还要再过一遍", "结论：下周二发"],
    tidied: "## 结论\n\n下周二发。\n\n## 谁说了什么\n\n- 林晓：文档周五前给\n- 我：周四把包打好\n- 小山：更新日志还要再过一遍\n",
    name: "发布对齐", heading: "结论", offer: /^贴进来 \d+ 字$/, sends: /发给你选的模型/, running: /^在整理这一页$/, done: /^整理了这一页$/,
    held: /你刚改过这一页/, made: /^把你贴的记成了这一页$/, thought: "下周试试浅一点的豆子。", extra: "我自己又加的一行。",
    keep: "把贴进来的这段记成一页笔记", chip: /字$/, webOff: /联网关着/, rule: "会议记录：结论在前。", back: /^回到/,
    starters: ["记成笔记", "讲给我听", "只要要点", "做成对照表"], starter: "列成时间线",
  },
};

/** No two of these boxes share any room. */
const apart = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

/** ⌘V with these words on the clipboard, wherever the cursor is (the page itself when it is nowhere). */
const paste = (page, text) => page.evaluate((words) => {
  const data = new DataTransfer();
  data.setData("text/plain", words);
  const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body;
  target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}, text);

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): pasted words land as they are, are tidied on a press, and it can all be taken back`, async (t) => {
    const words = WORDS[locale];
    const pasted = words.pasted.join("\n");
    const browser = await chrome(t);
    const { dataDir, serve, onEnd } = throwawayWorld(t, "notes-tidy");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    /** The stand-in model: a tidying waits until the test lets it go on, so the line can be seen while it works. */
    const tidyings = [], asked = [];
    let release = () => {};
    const { home, base, op } = await serve({ modules: [notes], engine: { submit: async (request) => {
      const tidy = request.tools.find((tool) => tool.name === "note_tidy");
      if (tidy) {
        tidyings.push(request);
        await new Promise((resolve) => { release = resolve; });
        const said = await tidy.execute({ text: words.tidied, title: words.name }, new AbortController().signal);
        // The third time, it also says where the page belongs, after it has written it.
        const name = /\[\[(.+?)\]\]/.exec(said)?.[1];
        if (tidyings.length === 3 && name) await request.tools.find((tool) => tool.name === "note_suggest_move").execute({ page: name, under: words.top, reason: words.heading }, new AbortController().signal);
        return { reply: said };
      }
      asked.push(request);
      const add = request.tools.find((tool) => tool.name === "note_add");
      return { reply: await add.execute({ title: words.name, text: words.tidied }, new AbortController().signal) };
    } } });
    onEnd(() => release());
    await op("note.create", { title: words.top });
    await op("note.create", { parent: words.top, title: words.under });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    // Words on tidying this user wrote before writing-style.md v0.4: still followed, and shown in Settings to remove.
    home.world.db.prepare("INSERT INTO note_rules (one, tidy, at) VALUES (1, ?, ?)").run(words.rule, new Date().toISOString());
    const file = (id) => (existsSync(join(root, `${id}.md`)) ? readFileSync(join(root, `${id}.md`), "utf8") : null);
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-tidy-${locale}-${name}.png`) }); };
    const until = async (check, message) => {
      const end = Date.now() + 5000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(`${message} (${JSON.stringify({ tidy: tidyStates(home.world), line: await pageNow?.locator(".nt-tidy").getAttribute("data-kind").catch(() => null), at: pageNow?.url() })})`);
    };
    let pageNow = null;

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    pageNow = page;
    await page.goto(base + "/#p=note.list");
    await page.locator(".nt-recent, .nt-empty").first().waitFor();
    const line = page.locator(".nt-tidy");
    const title = page.locator(".nt-title");
    const doc = page.locator(".nt-doc");

    // ⌘V on Recent, the cursor nowhere: a new page with the words in it, as they were pasted. Nothing was sent.
    await paste(page, pasted);
    await title.waitFor();
    assert.equal(await title.inputValue(), words.untitled);
    await line.waitFor();
    assert.equal(await line.getAttribute("data-kind"), "offer");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.offer);
    assert.match(await line.locator(".nt-tidy-under").innerText(), words.sends, "the first time, it says what a press sends");
    for (const said of words.pasted) await doc.getByText(said, { exact: true }).waitFor();
    await until(() => words.pasted.every((said) => file(words.untitled)?.includes(said)), "the pasted words are saved");
    assert.equal(tidyings.length, 0, "nothing goes to the model before the press");
    await shot(page, "offer");

    // Nothing about how to write is set from the line (writing-style.md v0.4): a page is changed on the page.
    assert.equal(await line.locator(".nt-tidy-under button").count(), 0, "no rules to open from the line");

    // The press: the line says it is being tidied, and the page can still be read.
    await line.locator(".nt-pri").click();
    await until(() => tidyings.length === 1, "the press started a tidying");
    assert.ok(tidyings[0].goal.includes(words.rule), "the model is told the user's old words, with the request");
    await until(async () => (await line.getAttribute("data-kind")) === "running", "the line says it is working");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.running);
    // The words leave Zirma's name to its mark, which is read out as it, and has a light going round it meanwhile.
    const mark = line.locator(":scope > svg");
    assert.equal(await mark.getAttribute("aria-label"), "Zirma");
    assert.equal(await mark.locator(".mark-light").count(), 1, "a light goes round the mark while it works");
    // As wide as its words: the page stays the main thing.
    assert.ok((await line.boundingBox()).width < (await doc.boundingBox()).width / 2, "the slip is only as wide as what it says");
    await doc.getByText(words.pasted[0], { exact: true }).waitFor();
    await shot(page, "running");

    // Done: the page is the tidied one, under the name it was given, and the line offers the original and undo.
    release();
    await until(async () => (await line.getAttribute("data-kind").catch(() => null)) === "done", "the line says it is done");
    await until(async () => (await title.inputValue()) === words.name, "the page has its name");
    await doc.locator("[data-level=\"2\"]", { hasText: words.heading }).first().waitFor();
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.done);
    assert.equal(await mark.locator(".mark-light").count(), 0, "the light is gone once it is done");
    assert.equal(file(words.untitled), null);
    assert.ok(file(words.name).endsWith(words.tidied));
    assert.equal(await page.locator(".nt-banner").count(), 0, "following the page to its new name shows no \"gone\" banner");
    await shot(page, "done");
    for (const width of [860, 720]) {
      await page.setViewportSize({ width, height: 700 });
      await page.waitForTimeout(150);
      const [said, acts, whole, column] = [await line.locator(".nt-tidy-said").boundingBox(), await line.locator(".nt-tidy-acts").boundingBox(), await line.boundingBox(), await page.locator(".nt-doc-wrap").boundingBox()];
      assert.ok(apart(said, acts), `the line's words and its buttons at ${width}`);
      assert.ok(whole.x >= column.x - 1 && whole.x + whole.width <= column.x + column.width + 1, `the line is inside the page's column at ${width}`);
      const buttons = await line.locator(".nt-tidy-acts > *").evaluateAll((all) => all.map((one) => { const box = one.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height }; }));
      for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) assert.ok(apart(buttons[i], buttons[j]), `buttons ${i} and ${j} at ${width}`);
      await shot(page, `done-w${width}`);
    }
    await page.setViewportSize({ width: 1180, height: 790 });

    // The original, beside what it became.
    await line.locator(".nt-tidy-acts .nt-btn").first().click();
    const sheet = page.locator(".nt-sheet pre");
    await sheet.waitFor();
    assert.ok((await sheet.innerText()).includes(words.pasted[3]));
    await shot(page, "original");
    await page.locator(".nt-sheet .nt-ib").click();
    // It is in the page's history too, said as what it was.
    await page.locator(".nt-menu-wrap > .nt-ib").click();
    await page.locator(".nt-menu [role=menuitem][aria-pressed]").click();
    await page.locator(".nt-entry .nt-entry-acts .nt-btn").first().waitFor();
    assert.ok((await page.locator(".nt-entry").count()) >= 2);
    await shot(page, "history");
    await page.locator(".nt-history .nt-ib").click();

    // Undo: the pasted words and the old name are back, and the page can be tidied again.
    await line.locator(".nt-tidy-acts .nt-btn").nth(1).click();
    await until(async () => (await title.inputValue()) === words.untitled, "the name went back");
    await doc.getByText(words.pasted[0], { exact: true }).waitFor();
    assert.equal(file(words.name), null);
    await until(async () => (await line.getAttribute("data-kind").catch(() => null)) === "offer", "it is offered again");
    assert.equal(await line.locator(".nt-tidy-under span").count(), 0, "what a press sends is said only the first time");

    // Tidied again, but the page is changed while the model works: the result is not put in, it waits.
    await line.locator(".nt-pri").click();
    await until(() => tidyings.length === 2, "the second press started a tidying");
    await doc.click();
    await page.keyboard.press("Meta+ArrowDown");
    await page.keyboard.press("Enter");
    await page.keyboard.type(words.extra);
    await until(() => file(words.untitled)?.includes(words.extra), "the user's line is saved");
    release();
    await until(async () => (await line.getAttribute("data-kind").catch(() => null)) === "held", "the result waits");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.held);
    assert.ok(file(words.untitled).includes(words.extra), "the page is as the user has it");
    await shot(page, "held");
    await line.locator(".nt-tidy-acts .nt-btn").first().click();
    await sheet.waitFor();
    assert.ok((await sheet.innerText()).includes(words.heading));
    // Escape puts it away too, as every card over the page (shell/Pop).
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
    await line.locator(".nt-pri").click();
    await until(async () => (await title.inputValue()) === words.name, "the held result was put in");
    assert.ok(file(words.name).endsWith(words.tidied));
    // The × closes the line.
    await line.locator(".nt-ib").click();
    await until(async () => (await line.count()) === 0, "the line is closed");

    // One step up: from a page to the page it is in, and from there to Recent.
    await page.goto(base + `/#p=note.list&item=${encodeURIComponent(`${words.top}/${words.under}`)}`);
    await until(async () => (await title.inputValue().catch(() => "")) === words.under, "the page under another opened");
    const back = page.locator(".nt-back");
    assert.match(await back.getAttribute("aria-label"), words.back);
    await back.click();
    await until(async () => (await title.inputValue()) === words.top, "back goes to the page above");
    await back.click();
    await page.locator(".nt-recent").waitFor();
    assert.equal(await back.count(), 0, "Recent has nowhere to go back to");

    // A sentence pasted into an empty page is just the user's line: nothing is offered.
    await paste(page, words.thought);
    await doc.getByText(words.thought, { exact: true }).waitFor();
    await page.waitForTimeout(300);
    assert.equal(await line.count(), 0);

    // A page that is only an address, with the web switched off: nothing is sent, and the line says why.
    home.web.update({ on: false });
    await page.goto(base + "/#p=note.list");
    await page.locator(".nt-recent").waitFor();
    await paste(page, "https://example.invalid/pour-over");
    await line.waitFor();
    await line.locator(".nt-pri").click();
    await until(async () => (await line.getAttribute("data-kind")) === "note", "the line says why it was not tidied");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.webOff);
    assert.equal(tidyings.length, 2);
    home.web.update({ on: true });

    // The bar under the page: many lines pasted there do not go into the one-line field; they sit above it as a chip,
    // and Enter has a page made of them. The page opens, says where it came from, and can be taken back: the words
    // are then in the bar again.
    await page.goto(base + "/#p=note.list");
    await page.locator(".nt-recent").waitFor();
    const bar = page.locator("main.page > .ask");
    const field = bar.locator(".ask-form [role=combobox]");
    await field.click();
    await paste(page, pasted);
    const chip = bar.locator(".attach-chip");
    await chip.waitFor();
    assert.equal(await field.inputValue(), "");
    await until(async () => (await chip.getAttribute("data-state")) === "ready", "the pasted words are ready to go");
    assert.match(await chip.locator(".attach-note").innerText(), words.chip);
    await shot(page, "bar-chip");
    const pagesBefore = asked.length;
    await field.press("Enter");
    await until(() => asked.length === pagesBefore + 1, "the message went");
    assert.equal(asked.at(-1).goal, words.keep);
    await until(async () => (await title.inputValue().catch(() => "")).startsWith(words.name), "the page made of them opened");
    await until(async () => (await line.getAttribute("data-kind").catch(() => null)) === "made", "the line says where the page came from");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.made);
    const madeName = await title.inputValue();
    await shot(page, "made");
    await line.locator(".nt-tidy-acts .nt-btn").click();
    await page.locator(".nt-recent").waitFor();
    await until(() => file(madeName) === null, "the page was taken back");
    await chip.waitFor();
    await shot(page, "given-back");

    // In Settings, under the notes: nothing to write but the ways to start a page, one line each; the old words are a
    // row, read and removed there (writing-style.md v0.4).
    await page.locator(".attach-chip button").click();
    await page.keyboard.press("Meta+,");
    await page.locator("#set-tab-notes").click();
    const old = page.locator(".set-notes-old");
    await old.waitFor();
    assert.equal(await page.locator("#set-pane-notes textarea").count(), 0, "no text to write in Settings");
    const ways = page.locator(".set-starters");
    const saidWays = () => JSON.parse(home.world.db.prepare("SELECT starters FROM note_rules WHERE one = 1").get().starters ?? "null");
    const shown = () => ways.locator("li:has(.area-tool) input").evaluateAll((all) => all.map((one) => one.value));
    assert.deepEqual(await shown(), words.starters);
    // One changed in place (saved on Enter), one removed, one added at the foot; then back to the sample.
    const first = ways.locator("li:has(.area-tool) input").first();
    await first.fill(`${words.starters[0]}2`);
    await first.press("Enter");
    await until(() => saidWays()?.[0] === `${words.starters[0]}2`, "a way changed in place is saved");
    await ways.locator("li:has(.area-tool) .area-tool").last().click();
    await until(() => saidWays()?.length === 3, "a way removed");
    await ways.locator("form input").fill(words.starter);
    await ways.locator("form .set-button").click();
    await until(async () => (await shown()).at(-1) === words.starter, "a way added at the foot");
    assert.deepEqual(saidWays(), [`${words.starters[0]}2`, ...words.starters.slice(1, 3), words.starter]);
    await shot(page, "settings-starters");
    await page.locator(".set-starters-head .set-button").click();
    await until(async () => JSON.stringify(await shown()) === JSON.stringify(words.starters), "back to the sample");
    assert.equal(saidWays(), null);
    await old.scrollIntoViewIfNeeded();
    await old.locator(".set-button.ghost").first().click();
    assert.equal(await old.locator(".nt-old-text").innerText(), words.rule);
    await shot(page, "settings");
    await page.setViewportSize({ width: 720, height: 700 });
    await old.scrollIntoViewIfNeeded();
    const parts = await page.locator(".set-starters-head > *, .set-starters .area-line > *, .set-notes-old > *").evaluateAll((all) => all.map((one) => { const box = one.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height }; }));
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) assert.ok(apart(parts[i], parts[j]), `the writing rows' parts ${i}, ${j} in Settings`);
    await shot(page, "settings-w720");
    // Removing asks once more, then the row goes and the guide is followed again.
    await old.locator(".set-button").nth(1).click();
    await old.locator(".set-button.danger").click();
    await until(async () => (await page.locator(".set-notes-old").count()) === 0, "the old words are removed");
    assert.equal(oldRules(home.world).keep, null);
    await page.setViewportSize({ width: 1180, height: 790 });

    // A phone: the same line, its words and buttons each with their own room.
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: true });
    phone.setDefaultTimeout(5000);
    await phone.goto(base + "/#p=note.list");
    await phone.locator(".nt-recent").waitFor();
    await paste(phone, pasted);
    const phoneLine = phone.locator(".nt-tidy");
    await phoneLine.waitFor();
    const fits = async (name) => {
      const [said, acts, whole] = [await phoneLine.locator(".nt-tidy-said").boundingBox(), await phoneLine.locator(".nt-tidy-acts").boundingBox(), await phoneLine.boundingBox()];
      assert.ok(apart(said, acts), `${name}: the line's words and its buttons on a phone`);
      assert.ok(whole.x >= 0 && whole.x + whole.width <= 390, `${name}: the line fits the phone`);
      assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name}: nothing is wider than the phone`);
      await shot(phone, `phone-${name}`);
    };
    await fits("offer");
    await phoneLine.locator(".nt-pri").click();
    await until(() => tidyings.length === 3, "the press on the phone started a tidying");
    release();
    await until(async () => (await phoneLine.getAttribute("data-kind").catch(() => null)) === "done", "done on the phone");
    await fits("done");
    // Where it thinks the page belongs came after the page was read again: it is shown all the same, under the line.
    const move = phone.locator(".nt-sug-move");
    await move.waitFor();
    assert.ok(apart(await phoneLine.boundingBox(), await move.boundingBox()), "the line and the suggestion under it");
    await shot(phone, "phone-move");
    // It is a proposal now (docs/design/notes-suggestions.md S2): a yes moves the page under the other, and the window
    // goes with it.
    await move.locator(".nt-pri").click();
    await move.waitFor({ state: "detached" });
    await phone.waitForFunction((top) => decodeURIComponent(location.hash).includes(`item=${top}/`), words.top);
  });
}
