/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-draft.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-agent.md §3.3, §3.3b
 * (N6): an empty page of the user's says what can be done, takes files, and offers the user's ways to start it; a
 * click puts the words in the bar, files go to the bar and the same ways show above it; sent with no words, the first
 * is meant. On a page with words, files sent with no words are only looked at, from the bar and from Zirma's panel, and
 * the page stays as it is until one of the ways is pressed. What Zirma then writes into the empty page is said at its top, 「起草了这一页」, and taking it back
 * leaves the page empty again. The 「页」 button explains itself once. Nothing overlaps, in Chinese and English, at a
 * desk's width and on a phone. The model is a stand-in that writes the page with note_put, as the real one is told to. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { runTools } from "@zirma/module-kit";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { page: "Kafka", hint: "Write something…", drop: "Drop a link, PDF or picture here", starters: ["Keep as a note", "Explain it to me", "Just the key points", "Make a comparison table"], drafted: "Drafted this page", undo: "Undo", tip: "Bring other pages into the talk", look: "Take a look at this" },
  zh: { page: "Kafka", hint: "写点什么…", drop: "把链接、PDF、图片拖到这里", starters: ["记成笔记", "讲给我听", "只要要点", "做成对照表"], drafted: "起草了这一页", undo: "撤回", tip: "带上别的页一起聊", look: "看看这个" },
};
const DRAFT = "## Partitions\n\n- a topic is split into partitions";

/** Visible boxes among `selector` that share room or leave the window: none should. */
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
  const out = boxes.filter(({ box }) => box.left < -1 || box.right > innerWidth + 1).map(({ name }) => `${name} out of the window`);
  return [...hits, ...out];
}, selector);
const START = ".nt-start > *, .nt-start-drop > *, .nt-start-chips > *";

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): an empty page offers ways to start it, and Zirma's draft can be taken back`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-draft");
    const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
    const asked = [];
    let world;
    const { home, base, op } = await serve({
      modules: [notes],
      engine: {
        // The stand-in writes the open page with note_put, in the turn, as the model is told to draft an empty page.
        submit: async (request, signal) => {
          asked.push(request.goal);
          await runTools(world, [notes]).find((tool) => tool.name === "note_put").execute({ text: DRAFT }, signal);
          return { reply: "Drafted." };
        },
      },
    });
    world = home.world;
    await op("note.create", { title: words.page });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const { library } = notes.library(home.world);
    const text = () => library.read(words.page).text;
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-draft-${locale}-${name}.png`) }); };

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(words.page)}`);
    const start = page.locator(".nt-start");
    await start.getByText(words.drop).waitFor();
    // The hint is written in the empty first line, where the words will go, and it ends above the drop box.
    assert.equal(await page.locator(".nt-doc > :first-child").evaluate((p) => getComputedStyle(p, "::before").content), JSON.stringify(words.hint));
    assert.deepEqual(await start.locator(".nt-start-chips .suggestion").allInnerTexts(), words.starters);
    assert.deepEqual(await overlaps(page, START), []);

    // The 「页」 button explains itself, once: closed, it stays closed after a reload.
    const tip = page.locator("main.page > .ask .pick-tip");
    await tip.getByText(words.tip).waitFor();
    assert.deepEqual(await overlaps(page, ".pick-tip, .ask-form > *"), []);
    await shot(page, "empty");
    await tip.getByRole("button").click();
    await tip.waitFor({ state: "detached" });

    // A way to start, clicked: its words in the bar, the cursor there.
    const bar = page.locator("main.page > .ask .ask-form [role=combobox]");
    await start.getByRole("button", { name: words.starters[1] }).click();
    await page.waitForFunction((want) => document.activeElement?.value === want, words.starters[1]);
    await bar.fill("");

    // A file chosen in the page goes to the bar; the ways to start show above it.
    await start.locator("input[type=file]").setInputFiles({ name: "slides.txt", mimeType: "text/plain", buffer: Buffer.from("Kafka splits a topic into partitions.") });
    await page.locator("main.page > .ask .attach-chip[data-state=ready]").waitFor();
    await bar.focus();
    const chips = page.locator("main.page > .ask .ask-chips .suggestion");
    await chips.first().waitFor();
    assert.deepEqual(await chips.allInnerTexts(), words.starters);
    assert.deepEqual(await overlaps(page, ".ask-over > *, .ask-chips > *, .attach-chips > *"), []);
    await shot(page, "dropped");

    // Sent with no words: the first way is meant. Zirma drafts the page; its top says so.
    await page.keyboard.press("Enter");
    const line = page.locator('.nt-tidy[data-kind="drafted"]');
    await line.getByText(words.drafted).waitFor();
    assert.equal(asked.at(-1), words.starters[0]);
    await page.locator(".nt-doc").getByText("Partitions", { exact: true }).waitFor();
    await start.waitFor({ state: "detached" });
    assert.match(text(), /## Partitions\n\n- a topic is split into partitions\n$/);
    assert.deepEqual(await overlaps(page, '.nt-tidy[data-kind="drafted"] > *, .nt-tidy[data-kind="drafted"] .nt-tidy-acts > *'), []);
    await shot(page, "drafted");

    // Taken back: the page is empty again, and offers the ways to start it.
    await line.getByRole("button", { name: words.undo }).click();
    await line.waitFor({ state: "detached" });
    await start.waitFor();
    assert.equal(text().replace(/^---\n[\s\S]*?\n---\n?/, "").trim(), "", "only its properties left");

    // Reloaded: the tip stays gone. On a phone and beside a narrow page, the empty page's parts fit.
    for (const width of [820, 390]) {
      await page.setViewportSize({ width, height: 760 });
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(words.page)}`);
      await start.getByText(words.drop).waitFor();
      assert.equal(await page.locator(".nt-doc > :first-child").evaluate((p) => getComputedStyle(p, "::before").content), JSON.stringify(words.hint), `the hint in the empty line at ${width}px`);
      // Drawn, not only there: the hint is as wide as its words and not clipped away.
      assert.ok(await page.locator(".nt-doc > :first-child").evaluate((p) => { const s = getComputedStyle(p, "::before"); return s.overflow === "visible" && s.display !== "none" && s.visibility === "visible"; }), "the hint is drawn");
      const line = await page.locator(".nt-doc > :first-child").boundingBox();
      assert.ok(line.y + line.height <= (await page.locator(".nt-start-drop").boundingBox()).y, `the hint's line is above the drop box at ${width}px`);
      assert.equal(await page.locator(".pick-tip").count(), 0);
      assert.deepEqual(await overlaps(page, START), [], `${width}px`);
      await shot(page, `w${width}`);
    }
  });

  test(`Notes (${locale}): files sent with no words on a page with words are looked at, and the page is left as it is`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-look");
    const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
    const asked = [];
    const { home, base, op } = await serve({ modules: [notes], engine: { submit: async (request) => { asked.push(request.goal); return { reply: "A list of three topics." }; } } });
    await op("note.create", { title: words.page });
    const { library } = notes.library(home.world);
    writeFileSync(join(dataDir, "Notes", `${words.page}.md`), "Partitions keep their order.\n");
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const before = library.read(words.page).text;
    const file = { name: "topics.txt", mimeType: "text/plain", buffer: Buffer.from("orders, payments, users") };

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(words.page)}`);
    await page.locator(".nt-doc").getByText("Partitions keep").waitFor();
    const until = async (count) => { for (let i = 0; i < 100 && asked.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 40)); assert.equal(asked.length, count); };

    // From the bar under the page.
    const bar = page.locator("main.page > .ask");
    await bar.locator("input[type=file]").first().setInputFiles(file);
    await bar.locator(".attach-chip[data-state=ready]").waitFor();
    await bar.locator(".ask-form [role=combobox]").press("Enter");
    await until(1);
    assert.equal(asked[0], words.look);

    // From the panel; the message says what was meant.
    await page.keyboard.press("ControlOrMeta+.");
    const panel = page.locator(".zirma");
    await panel.locator(".composer textarea").waitFor();
    await page.waitForFunction(() => !document.querySelector(".workspace")?.dataset.moving);
    const put = async () => {
      await panel.locator('.composer input[type="file"]').first().setInputFiles(file);
      await panel.locator(".composer .attach-chip[data-state=ready]").waitFor();
    };
    await put();
    assert.deepEqual(await panel.locator(".suggestion").allInnerTexts(), words.starters, "the ways to start stay one press away");
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-draft-${locale}-look.png`) });
    await panel.locator(".composer textarea").press("Enter");
    await until(2);
    assert.equal(asked[1], words.look);
    await panel.locator(".said", { hasText: words.look }).last().waitFor();
    assert.equal(library.read(words.page).text, before, "nothing is written in the page");

    // One of the ways, pressed, is said as it is.
    await panel.locator(".reply-text").last().waitFor();
    await put();
    await panel.locator(".suggestion", { hasText: words.starters[0] }).click();
    await until(3);
    assert.equal(asked[2], words.starters[0]);
  });
}
