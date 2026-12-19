/** Run after npm run build:ui, with Chrome installed: node packages/desktop/test/today-told.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). With Today in front, what Zirma would
 * come up to say is said on the page, where the thing lives, and no card comes up over it
 * (docs/design/today-and-inbox.md 3.1d): a reminder lights the event's own row, whose hour reads as the minutes
 * left; a welcome back is the greeting line; a result is under 「刚办完」. On another page the card still comes up.
 * The page has light lines only: one after each group's name, one between its two columns; and one light sheet, under
 * its first block, with the day as a strip of hours in its right half on a wide page. In Chinese and English,
 * wide and on a phone; no words overlap. No home node: the page is handed a state with the notices in it. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const DEVICE = "web-told-test";
const now = new Date(); now.setHours(10, 30, 0, 0);
const at = (hour, minute = 0) => { const d = new Date(now); d.setHours(hour, minute, 0, 0); return d.toISOString(); };
const DAY = now.toLocaleDateString("en-CA");
const WORDS = {
  zh: { lunch: "和 Leo 午饭", review: "设计评审", todo: "交报销", done: "比较三家宽带", left: "10 分钟", back: /^欢迎回来。你离开了 3 小时：/, finished: /刚办完/ },
  en: { lunch: "Lunch with Leo", review: "Design review", todo: "File expenses", done: "Broadband compared", left: "10 min", back: /^Welcome back\. /, finished: /just finished/ },
};

function stateFor(locale) {
  const w = WORDS[locale];
  const source = { account: "me@example.com", syncedAt: at(8), error: null, reconnect: false };
  const event = (id, title, from, to, more = {}) => ({ id, account: "me@example.com", calendarId: "primary", calendar: "Me", title, allDay: false, startDate: DAY, endDate: DAY, start: from, end: to, attendees: 0, k: "blue", editable: true, invited: false, ...more });
  const notice = (id, kind, payload) => ({ id, eventSeq: 1, kind, state: "claimed", createdAt: at(10, 29), updatedAt: at(10, 29), claimedBy: DEVICE, claimUntil: null, expiresAt: null, payload });
  return {
    protocol: 1, cursor: 0, receipts: {}, automations: [], projects: [], proposals: [], runs: [],
    views: { todo: [{ id: "list", title: "Todos" }], calendar: [{ id: "week", title: "Calendar" }] },
    areas: [], settings: { locale, preferredName: null, model: null, thinking: null, firstRunAt: at(7) },
    conversations: [{ id: "c1", title: w.done, createdAt: at(7), updatedAt: at(10, 20), archivedAt: null, model: null, thinking: null, busy: 0, attention: 0, lastGoal: null, projectId: null, mode: null, base: null, unreadReplyId: "x" }],
    notices: [
      notice("n-remind", "reminder", { items: [{ source: "event", id: "e-lunch", title: w.lunch, at: at(10, 40), location: "Gates 4401" }] }),
      notice("n-back", "welcome", { since: at(7, 30), awayMs: 3 * 3_600_000, runs: { completed: 1, failed: 0, interrupted: 0, goals: [w.done], results: [{ runId: "r1", conversationId: "c1", at: at(10, 20), name: w.done }] }, changes: {}, waiting: 0 }),
      notice("n-done", "run_result", { runId: "r1", conversationId: "c1", goal: w.done }),
    ],
    modules: {
      calendar: { today: DAY, from: DAY, to: DAY, pending: [], sources: [{ ...source, canWrite: false, calendars: [] }],
        events: [event("e-lunch", w.lunch, at(10, 40), at(11, 40), { location: "Gates 4401" }), event("e-review", w.review, at(14), at(15))] },
      todo: { today: DAY, todos: [{ id: "t1", title: w.todo, done: false, createdAt: at(7), revision: "1", due: DAY }] },
    },
  };
}

/** Words that run into other words, are cut short, or lie outside the page. */
const untidy = (page) => page.evaluate(() => {
  const edge = document.querySelector(".today").getBoundingClientRect();
  const boxes = [...document.querySelectorAll(".today-when, .today-text, .today-go, .today-name > span, .today-name small, .today-fold, .today-count, .today-brief span, .today-hi, .today-next, .today-btn")]
    .filter((el) => el.getClientRects().length && el.textContent.trim()).map((el) => ({ el, r: el.getBoundingClientRect() }));
  const bad = [];
  for (const { el, r } of boxes) if (r.left < edge.left - 0.5 || r.right > edge.right + 0.5) bad.push(`outside the page: ${el.textContent.slice(0, 20)}`);
  for (const { el } of boxes) if (el.matches(".today-when, .today-name small") && el.scrollWidth > el.clientWidth + 1) bad.push(`cut short: ${el.textContent}`);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) bad.push(`${a.el.textContent.slice(0, 16)} × ${b.el.textContent.slice(0, 16)}`);
  }
  return bad;
});

for (const locale of ["zh", "en"]) for (const [width, height, phone] of [[1280, 900, false], [390, 780, true]]) {
  test(`Today (${locale}, ${width}px): a reminder, a welcome back and a result are said on the page, not over it`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const open = async (address) => {
      const page = await browser.newPage({ viewport: { width, height }, locale: locale === "zh" ? "zh-CN" : "en-US", serviceWorkers: "block", ...(phone ? { isMobile: true, hasTouch: true } : {}) });
      page.setDefaultTimeout(8000);
      await page.addInitScript((device) => localStorage.setItem("zirma.device", device), DEVICE);
      await page.clock.setFixedTime(now);
      const acknowledged = [];
      await withoutNode(page, stateFor(locale));
      page.on("request", (request) => { const found = /\/api\/notices\/([^/]+)\/acknowledge$/.exec(new URL(request.url()).pathname); if (found) acknowledged.push(found[1]); });
      await page.goto(`https://zirma.test/${address}`);
      // A returning user is greeted over the workspace first; a key sends that away.
      await page.locator("main.page").waitFor();
      await page.waitForTimeout(400);
      await page.keyboard.press("Escape");
      await page.locator(".welcome").waitFor({ state: "detached" });
      return { page, acknowledged };
    };
    /** Long enough for Zirma to have come up, had it been going to (its hop, then the card). */
    const settle = (page) => page.waitForTimeout(2200);

    const { page: today, acknowledged } = await open("#p=core.today");
    // The reminder: the event's own row is lit, and its hour reads as the minutes left, the hour said after.
    const lunch = today.locator(".today-group[data-g=day] .today-row").filter({ hasText: w.lunch });
    await lunch.and(today.locator("[data-new]")).waitFor();
    assert.equal(await lunch.locator(".today-when").textContent(), w.left);
    assert.match(await lunch.locator(".today-text span").textContent(), /^10:40 · Gates 4401$/);
    assert.equal(await today.locator(".today-group[data-g=day] .today-row").filter({ hasText: w.review }).locator(".today-when").textContent(), "14:00", "an hour further off stays an hour");
    // The welcome back is the greeting line; what it counts is under 「刚办完」, opened, lit.
    assert.match(await today.locator(".today-hi").textContent(), w.back);
    const done = today.locator(".today-group[data-g=zirma] .today-more .today-row").filter({ hasText: w.done });
    await done.and(today.locator("[data-new]")).waitFor();
    assert.equal(await today.locator(".today-count").filter({ hasText: w.finished }).getAttribute("aria-expanded"), "true");
    await settle(today);
    assert.equal(await today.locator(".says .speech").count(), 0, "nothing comes up over Today");
    assert.deepEqual([...acknowledged].sort(), ["n-back", "n-done", "n-remind"], "said on the page is told");
    assert.deepEqual(await untidy(today), []);
    // Light lines only: one after each group's name; on a wide page, one between the two columns.
    const lines = await today.evaluate(() => ({
      names: [...document.querySelectorAll(".today-name")].map((name) => { const line = getComputedStyle(name, "::after"); return `${line.height} ${Math.round(parseFloat(line.width)) > 8}`; }),
      between: getComputedStyle(document.querySelector(".today-side")).borderLeftWidth,
    }));
    assert.ok(lines.names.length >= 2 && lines.names.every((line) => line === "1px true"), `a line after every name: ${lines.names}`);
    assert.equal(lines.between, phone ? "0px" : "1px");
    // The first block's sheet: on a wide page the day as a strip is in its right half, with now on it and the two
    // events; a phone has the sentence alone.
    const strip = today.locator(".today-head .today-strip");
    assert.equal(await strip.isVisible(), !phone);
    if (!phone) {
      assert.equal(await strip.locator(".today-strip-block").count(), 2);
      assert.equal(await strip.locator(".today-strip-now").count(), 1);
      const [sheet, bar, sentence] = [await today.locator(".today-head").boundingBox(), await strip.locator(".today-strip-bar").boundingBox(), await today.locator(".today-next").boundingBox()];
      assert.ok(bar.x >= sentence.x + sentence.width && bar.x + bar.width <= sheet.x + sheet.width, `the strip is beside the sentence, inside the sheet: ${JSON.stringify({ bar, sentence, sheet })}`);
    }
    if (process.env.SHOTS) await today.screenshot({ path: join(process.env.SHOTS, `today-told-${locale}-${width}.png`) });
    await today.close();

    // The same notices with another page in front: Zirma comes up to say them, as before.
    const { page: elsewhere } = await open("#p=todo.list");
    // Whichever of the three it says first.
    await elsewhere.locator(".says .speech").waitFor();
  });
}
