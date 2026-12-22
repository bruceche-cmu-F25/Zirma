/** Run after npm run build:ui, with Chrome installed: node packages/ui/e2e/line-lands.e2e.mjs
 * Words typed in the line under Today and the calendar land on the page at once, as they do on the todo page
 * (docs/design/one-line.md 2.8), on a real node with a stand-in model. In Chinese on a desktop, English on a phone.
 * - Today: they are a todo for today that says Zirma is reading; no hour is offered on it meanwhile. An event said
 *   outright is written in and never shows as something that waits; one whose hour is a guess waits where Today shows
 *   what waits, with its reason and its yes and no.
 * - Calendar: they are at the top of today, and over the page when today is not on it. Read, an event is at its hour;
 *   a guessed one is dashed there and its card says why; what was only a todo is said to be in Todos.
 * - A question lands on neither. Nothing overlaps and nothing reaches past the window.
 * Screenshots go to SHOTS when set. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { getRun, openProposal, updateSettings, withCoreContext } from "@zirma/core";
import { calendarModule } from "@zirma/module-calendar";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const shots = process.env.SHOTS?.replace(/\/$/, "");
const pad = (n) => String(n).padStart(2, "0");
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const at = (date, time) => new Date(`${date}T${time}`).toISOString();

/** A Google with one calendar of the user's own, that keeps what is written to it. */
function standInGoogle() {
  const events = [];
  return {
    accounts: () => [{ email: "me@example.com", capabilities: ["calRead", "calWrite"] }],
    session: async () => ({
      async get(url) { return url.includes("/calendarList") ? { items: [{ id: "me@example.com", summary: "Me", primary: true, accessRole: "owner" }] } : { items: events }; },
      async send(method, _url, body) {
        if (method === "POST") events.push({ ...body, etag: "\"e1\"", status: "confirmed", organizer: { self: true, email: "me@example.com" } });
        return { status: 200, body: { id: body?.id ?? "gone", htmlLink: "https://calendar.google.com/e" } };
      },
    }),
  };
}

const WORDS = {
  zh: {
    reading: "Zirma 在读", parcel: "取快递", parcelToday: "「取快递」记在今天", parcelCal: "「取快递」记在今天，在待办里",
    meeting: "今天下午3点和李雷开会", meetingTitle: "和李雷开会", written: "「和李雷开会」记在今天 15:00，也进了日历",
    brunch: "今天早上吃早茶", brunchTitle: "吃早茶", guess: "09:00 是估的", asked: "这周哪天最空？", answer: "周四最空。",
  },
  en: {
    reading: "Zirma is reading", parcel: "Pick up the parcel", parcelToday: "“Pick up the parcel” → Today", parcelCal: "“Pick up the parcel” → Today, in Todos",
    meeting: "meet Li Lei today at 3pm", meetingTitle: "Meet Li Lei", written: "“Meet Li Lei” → Today 15:00, and in the calendar",
    brunch: "brunch today in the morning", brunchTitle: "Brunch", guess: "09:00 is a guess", asked: "Which day this week is freest?", answer: "Thursday.",
  },
};

for (const [locale, width] of [["zh", 1180], ["en", 390]]) for (const where of ["today", "calendar"]) {
  test(`words said on ${where} land there and are made right (${locale}, ${width}px)`, async (t) => {
    const words = WORDS[locale], phone = width < 600;
    const { serve, onEnd } = throwawayWorld(t, "line-lands");
    const gates = new Map(), asked = [];
    /** Holds a sentence's reading until the test lets it go. */
    const hold = (goal) => { let release; gates.set(goal, new Promise((resolve) => { release = resolve; })); onEnd(() => release()); return release; };
    const google = standInGoogle();
    let world, eventNo = 0;
    const propose = (request, title, from, to) => {
      const { run } = getRun(world, request.turn);
      const steps = [{ op: "calendar.add", preview: title, input: { account: "me@example.com", calendarId: "me@example.com", calendar: "Me", title, when: { start: at(day(0), from), end: at(day(0), to) }, eventId: `event0123456789abcdefghij${pad(++eventNo)}` } }];
      withCoreContext({ actor: "alfred", run: { id: run.id, owner: run.leaseOwner } }, () => {
        const proposal = openProposal(world, { title, summary: "", steps, conversationId: run.conversationId });
        todoModule.proposed(world, { id: proposal.id, steps, replaced: [] });
      });
      return { reply: "ok" };
    };
    const model = {
      [words.parcel]: async () => ({ reply: "ok" }),
      [words.meeting]: async (request) => propose(request, words.meetingTitle, "15:00", "16:00"),
      [words.brunch]: async (request) => propose(request, words.brunchTitle, "09:00", "10:00"),
      [words.asked]: async () => ({ reply: words.answer }),
    };
    const { home, base } = await serve({ modules: [todoModule, calendarModule], services: () => ({ google }), engine: {
      models: async () => [{ id: "stand-in", provider: "test", name: "Stand-in", reasoning: false }],
      submit: async (request) => {
        asked.push([request.goal, request.context?.selection?.action === "landed", request.context?.view]);
        await gates.get(request.goal);
        return model[request.goal](request);
      },
    } });
    world = home.world;
    updateSettings(world, { locale, firstRunAt: new Date().toISOString() });
    await home.syncModule("calendar");

    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width, height: 860 }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    page.setDefaultTimeout(8000);
    const seen = [];
    page.on("pageerror", (error) => seen.push(error.message));
    const shoot = async (name) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: `${shots}/${where}-${name}-${locale}.png` }); } };
    /** The page's own words on top of each other, and anything past the window's right edge. */
    const tidy = async () => assert.deepEqual(await page.evaluate((root) => {
      const boxes = [...document.querySelectorAll(`${root} :is(.today-text b, .today-text span, .today-when, .today-go, .today-hi, .door, .todo-slip-what, .todo-slip button, .cal-reads > span, .cal-reads small, .wk-allday .ev, .cal-note > span)`)]
        .filter((el) => el.checkVisibility()).flatMap((el) => [...el.getClientRects()]).filter((box) => box.width && box.height);
      let overlaps = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
      }
      return { overlaps, wide: [...document.querySelectorAll(`${root} *`)].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length };
    }, where === "today" ? ".today" : ".calendar"), { overlaps: 0, wide: 0 });

    await page.goto(base + (where === "today" ? "/" : "/#p=calendar.week"));
    await page.locator(where === "today" ? ".today-lede" : ".calendar .cal-bar").waitFor();
    const field = page.locator(".ask-form [role=combobox]");
    const type = async (text) => {
      if (phone && !(await field.isVisible())) await page.locator(".dock-zirma").click();
      await field.fill(text);
      await field.press("Enter");
    };
    const tell = page.locator(".tell");
    /** The words as they are drawn while being read. */
    const being = (text) => page.locator(where === "today" ? ".today-row" : ".cal-reads:visible", { hasText: text }).filter({ hasText: words.reading });

    // Down at once, as typed; no card, and the line is free.
    const parcelRead = hold(words.parcel);
    await type(words.parcel);
    await being(words.parcel).waitFor();
    assert.equal(await field.inputValue(), "", "the line is cleared for the next sentence");
    assert.equal(await page.locator(".ask-card").count(), 0, "no card comes up for a line put down");
    if (where === "today") assert.equal(await being(words.parcel).locator(".today-act").count(), 0, "no hour is offered while it is read");
    if (where === "today") assert.equal(await page.locator(".today-group[data-g=zirma]").count(), 0, "its row says it is being read; it is not counted again");
    await tidy();
    await shoot("reading");
    if (where === "calendar" && !phone) {
      // Another week: today is not on it, so the words are over the page.
      const away = page.locator(".cal-reading[data-away]", { hasText: words.parcel });
      assert.equal(await away.count(), 0);
      await page.locator(".cal-nav button").last().click();
      await away.waitFor();
      await tidy();
      await page.locator(".cal-nav button").first().click();
      await being(words.parcel).waitFor();
    }
    parcelRead();
    await tell.locator("span").getByText(where === "today" ? words.parcelToday : words.parcelCal, { exact: true }).waitFor();
    await being(words.parcel).waitFor({ state: "detached" });
    if (where === "today") await page.locator(".today-row", { hasText: words.parcel }).waitFor();

    // Said outright: straight in, and it never waited on the user here.
    if (where === "today") await page.evaluate(() => {
      window.asks = 0;
      new MutationObserver(() => { if (document.querySelector(".today .todo-slip, .today-lede[data-notice-item]")) window.asks++; }).observe(document.querySelector(".today"), { childList: true, subtree: true, attributes: true });
    });
    await type(words.meeting);
    await tell.locator("span").getByText(words.written, { exact: true }).waitFor();
    if (where === "today") {
      assert.equal(await page.evaluate(() => window.asks), 0, "an event written straight in is never shown as waiting");
      await home.syncModule("calendar");
      // The event and its todo are one row.
      await page.locator(".today-row", { hasText: words.meetingTitle }).first().waitFor();
      assert.equal(await page.locator(".today-row", { hasText: words.meetingTitle }).count(), 1);
    } else {
      await page.locator(".ev:not([data-proposed]), .agenda-ev:not([data-proposed])").filter({ hasText: words.meetingTitle }).locator("visible=true").first().waitFor();
    }
    await tidy();

    // Its hour is a guess: one tap, where the page shows it.
    await type(words.brunch);
    if (where === "today") {
      const slip = page.locator(".today .todo-slip", { hasText: words.guess });
      await slip.waitFor();
      assert.equal(await page.locator(".today .todo-slip").count(), 1, "one place to decide it");
      await tidy();
      await shoot("guess");
      await slip.locator(".keep").click();
      await slip.waitFor({ state: "detached" });
    } else {
      const dashed = page.locator(":is(.ev, .agenda-ev)[data-proposed]", { hasText: words.brunchTitle }).locator("visible=true").first();
      await dashed.waitFor();
      await tidy();
      await shoot("guess");
      await dashed.click();
      const card = page.getByRole("dialog");
      await card.getByText(words.guess).waitFor();
      await shoot("card");
      await card.locator(".ev-foot button").last().click();
      await card.waitFor({ state: "detached" });
      await page.locator(":is(.ev, .agenda-ev)[data-proposed]").first().waitFor({ state: "detached" });
    }

    // A question lands nowhere: its answer comes up over the line.
    await type(words.asked);
    await page.locator(".ask-card .reply-text", { hasText: words.answer }).waitFor();
    const view = where === "today" ? "core.today" : "calendar.week";
    assert.deepEqual(asked, [[words.parcel, true, view], [words.meeting, true, view], [words.brunch, true, view], [words.asked, false, view]]);
    assert.deepEqual(seen, [], "no error on the page");
  });
}
