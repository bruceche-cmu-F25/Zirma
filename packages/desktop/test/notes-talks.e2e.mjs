/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-talks.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-agent.md §3.1 and
 * §3.1b (N2): a page's conversations (the ones begun on it, §3.10 #1) are listed at its foot, with a way down to them from its top and from Zirma's
 * panel; opening a page holds its latest conversation in the panel while that is under two hours old, else a new one
 * with the last offered; conversations say quietly when they happened. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { l16: "Lecture 16", l17: "Lecture 17", jump: "2 conversations", foot: "Talked about on this page", fresh: "Start a new one", place: "Notes · Lecture 17", last: /^Last time on this page: Shuffles · Yesterday$/, yesterday: /^Yesterday \d\d:\d\d$/, ago: /^(30 min ago|Yesterday)$/ },
  zh: { l16: "第 16 讲", l17: "第 17 讲", jump: "2 段对话", foot: "在这页上聊过", fresh: "新开一段", place: "笔记 · 第 17 讲", last: /^上次在这页聊：Shuffles · 昨天$/, yesterday: /^昨天 \d\d:\d\d$/, ago: /^(30 分钟前|昨天)$/ },
};
const HOUR = 60 * 60_000;
/** Zirma's panel has stopped moving (it slides out from the side): no `data-moving`, and where it is holds for two frames.
 * Overlaps are only checked on a still layout, not mid-slide, which a slow machine catches. */
const still = async (page) => {
  await page.locator(".workspace:not([data-moving])").waitFor();
  await page.waitForFunction(() => new Promise((done) => {
    const at = () => JSON.stringify(document.querySelector(".zirma")?.getBoundingClientRect() ?? null);
    const before = at();
    requestAnimationFrame(() => requestAnimationFrame(() => done(at() === before)));
  }));
};

/** Visible text boxes on the page that share room with another: none should. Inline links that wrap are left out. */
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].flatMap((element) => {
    const rects = element.getClientRects();
    const style = getComputedStyle(element);
    if (rects.length !== 1 || style.visibility === "hidden" || style.opacity === "0") return [];
    const box = rects[0];
    return box.width && box.height ? [{ element, box, name: `${element.className || element.tagName} "${element.textContent.slice(0, 30)}"` }] : [];
  });
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
    if (a.box.right - 1 > b.box.left && b.box.right - 1 > a.box.left && a.box.bottom - 1 > b.box.top && b.box.bottom - 1 > a.box.top) hits.push(`${a.name} × ${b.name}`);
  }
  return hits;
}, selector);
const HEAD = ".talk-head-pick, .talk-head-place, .talk-head-tools, .alf-last, .turn-when";
const PARTS = `.nt-top-in > *, .nt-top-in .nt-jump, .nt-talk > *, ${HEAD}, .ch-row > *`;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): a page's conversations at its foot, the way down to them, and which one the panel holds`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-talks");
    const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
    const { home, base, op } = await serve({ modules: [notes], engine: { submit: async () => ({ reply: "Combiners run on the map side." }) } });
    await op("note.create", { title: words.l16, text: "Shuffles move data between stages." });
    await op("note.create", { title: words.l17, text: "A combiner is a local reducer." });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    // Four conversations, as the panel and the bar make them: asked on Lecture 17 half an hour ago; one that brought
    // Lecture 17 in three hours ago; one begun on Lecture 17 two hours ago and gone on with on Lecture 16; and one
    // asked on Lecture 16 yesterday. Lecture 17 lists the two begun on it, Lecture 16 only its own.
    let sent = 0;
    const ask = async (title, context, before, conversationId) => {
      const response = await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `talk-${++sent}`, goal: title, context, ...(conversationId ? { conversationId } : {}) }) });
      const { run } = await response.json();
      await home.idle();
      const at = new Date(Date.now() - before).toISOString();
      home.world.db.prepare("UPDATE core_conversations SET title = ?, updated_at = ? WHERE id = ?").run(title, at, run.conversationId);
      home.world.db.prepare("UPDATE core_runs SET created_at = ?, updated_at = ? WHERE conversation_id = ?").run(at, at, run.conversationId);
      home.world.db.prepare("UPDATE core_conversation_refs SET at = ? WHERE conversation_id = ?").run(at, run.conversationId);
      return run.conversationId;
    };
    const combiner = await ask("Combiners", { view: "note.list", open: { id: words.l17 } }, HOUR / 2);
    await ask("Two lectures", { view: "note.list", scope: { title: "Two", pages: [words.l16, words.l17] } }, 3 * HOUR);
    const walked = await ask("Map side", { view: "note.list", open: { id: words.l17 } }, 2 * HOUR);
    await ask("Map side", { view: "note.list", open: { id: words.l16 } }, 2 * HOUR, walked);
    // Yesterday at noon, whatever the time now: "25 hours ago" is the day before yesterday just after midnight.
    const noon = new Date(); noon.setDate(noon.getDate() - 1); noon.setHours(12, 0, 0, 0);
    const shuffles = await ask("Shuffles", { view: "note.list", open: { id: words.l16 } }, Date.now() - noon.getTime());
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-talks-${locale}-${name}.png`) }); };
    const selected = (page) => new URL(page.url()).hash.match(/[#&]c=([^&]+)/)?.[1] ?? null;

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(words.l17)}`);

    // Lecture 17: the two begun on it at the foot, the newest first; the one that only brought it in is not there.
    const jump = page.locator(".nt-top .nt-jump");
    await jump.waitFor();
    assert.equal((await jump.textContent()).trim(), words.jump);
    const foot = page.locator("#page-talks");
    assert.equal((await foot.locator("h3").textContent()).trim(), words.foot);
    const rows = foot.locator(".nt-talk:not(.nt-talk-new)");
    assert.deepEqual(await rows.locator(".nt-talk-title").allTextContents(), ["Combiners", "Map side"]);
    // Half an hour ago is yesterday just after midnight.
    assert.match((await rows.nth(0).locator(".nt-ago").textContent()).trim(), words.ago);
    assert.equal((await foot.locator(".nt-talk-new").textContent()).trim(), words.fresh);
    // The latest, half an hour old, is the one a question here goes on with.
    await page.waitForFunction((id) => location.hash.includes(`c=${id}`), combiner);
    assert.equal(await rows.nth(0).getAttribute("aria-current"), "true");

    // Down from the top: the foot comes into view and lights up.
    await jump.click();
    await page.waitForFunction(() => document.getElementById("page-talks")?.hasAttribute("data-flash"));
    await page.waitForFunction(() => { const box = document.getElementById("page-talks").getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; });
    await still(page);
    assert.deepEqual(await overlaps(page, PARTS), []);
    await shot(page, "foot");

    // A row opens its conversation in the panel; the panel's head says its name and where it is open, and its ⌄ lists
    // the page's conversations, to change to another (talk-views.md §2.1 1).
    await rows.nth(1).click();
    await page.locator('.workspace[data-zirma="open"]').waitFor();
    assert.equal(selected(page), walked);
    const head = page.locator(".zirma > .talk-head");
    assert.equal((await head.locator(".talk-head-title").textContent()).trim(), "Map side");
    assert.equal((await head.locator(".talk-head-place").textContent()).trim(), words.place);
    await head.locator("button.talk-head-pick").click();
    assert.deepEqual(await head.locator(".talks-menu > button:not(.talks-menu-fresh) > span").allTextContents(), ["Combiners", "Map side"]);
    await head.locator(".talks-menu > button", { hasText: "Combiners" }).click();
    await page.waitForFunction((id) => location.hash.includes(`c=${id}`), combiner);
    assert.equal(selected(page), combiner);
    // The first turn says when the conversation began; a message says its time while pointed at.
    await page.locator(".zirma .turn-when").waitFor();
    assert.match(await page.locator(".zirma .said").first().getAttribute("data-time"), /^\d\d:\d\d$/);

    // Lecture 16: its last conversation is a day old, so the panel holds a new one and offers the last.
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(words.l16)}&c=${combiner}`);
    const last = page.locator(".alf-last");
    await last.waitFor();
    assert.equal(selected(page), null, "half an hour in another page's conversation is not this page's");
    // Gone on with here, begun on Lecture 17: still Lecture 17's.
    assert.deepEqual(await page.locator("#page-talks .nt-talk:not(.nt-talk-new) .nt-talk-title").allTextContents(), ["Shuffles"]);
    assert.match((await last.textContent()).trim(), words.last);
    await still(page);
    assert.deepEqual(await overlaps(page, PARTS), []);
    await shot(page, "last");
    await last.click();
    assert.equal(selected(page), shuffles);
    await page.locator(".alf-last").waitFor({ state: "detached" });
    assert.match((await page.locator(".zirma .turn-when").first().textContent()).trim(), words.yesterday);
    // A new one on purpose: the panel empties and the last is offered again.
    await page.locator("#page-talks .nt-talk-new").click();
    await last.waitFor();
    assert.equal(selected(page), null);

    // Narrow, beside the panel, and on a phone: nothing at the top, the foot or the panel's head shares room.
    for (const width of [820, 390]) {
      await page.setViewportSize({ width, height: 760 });
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(words.l17)}`);
      await page.locator("#page-talks .nt-talk").first().waitFor();
      // The panel that was open beside the page goes back to the side first.
      if (width < 700) await page.locator(".workspace > .zirma").waitFor({ state: "detached" });
      else await page.waitForFunction(() => !document.querySelector(".workspace[data-moving]"));
      await page.locator("#page-talks").scrollIntoViewIfNeeded();
      await still(page);
      assert.deepEqual(await overlaps(page, PARTS), [], `${width}px`);
      await shot(page, `w${width}`);
    }
    // On a phone the panel covers the page: going down to the conversations puts it away first.
    await page.locator("#page-talks .nt-talk").first().click();
    await page.locator('.workspace[data-sheet="zirma"]').waitFor();
    await still(page);
    // The sheet covers the page, so only its own parts are compared; its head's list of the page's conversations too.
    assert.deepEqual(await overlaps(page, HEAD), [], "the panel's head on a phone");
    await page.locator(".zirma button.talk-head-pick").click();
    await page.locator(".zirma .talks-menu").waitFor();
    assert.deepEqual(await overlaps(page, ".talks-menu > button > *"), [], "the list of the page's conversations on a phone");
    await shot(page, "w390-talks");
    await page.keyboard.press("Escape");

    // The Chats page says when each conversation last moved, where its list has room beside the titles: on a phone,
    // not in the narrow column beside a desktop's conversation.
    await page.goto(`${base}/#p=core.chat`);
    const times = page.locator(".ch-row .ch-ago");
    await times.first().waitFor();
    // Before 3 a.m. the three-hour-old one says yesterday too.
    const said = await times.allTextContents();
    assert.equal(said.length, 4);
    assert.match(said[0], words.ago);
    assert.match(said[1], locale === "en" ? /^(2 h ago|Yesterday)$/ : /^(2 小时前|昨天)$/);
    assert.match(said[2], locale === "en" ? /^(3 h ago|Yesterday)$/ : /^(3 小时前|昨天)$/);
    assert.equal(said[3], locale === "en" ? "Yesterday" : "昨天");
    assert.deepEqual(await overlaps(page, ".ch-row > *"), []);
    await shot(page, "chats-phone");
    await page.setViewportSize({ width: 1180, height: 790 });
    await page.locator(".ch-row").first().waitFor();
    const narrow = await page.locator(".ch-list").evaluateAll((lists) => lists.filter((list) => list.getBoundingClientRect().width < 260 && [...list.querySelectorAll(".ch-ago")].some((time) => time.getClientRects().length)).length);
    assert.equal(narrow, 0, "a narrow list keeps its room for the titles");
    assert.deepEqual(await overlaps(page, ".ch-row > *"), []);
    await shot(page, "chats");
  });
}
