/** Run after npm run build:ui, with Chrome installed: node packages/ui/e2e/calendar-day.e2e.mjs
 * The calendar's hours are the whole day, 00:00 to 24:00, opened on eight in the morning, on a real node with a
 * stand-in Google. The week in Chinese on a desktop, today in English on a phone.
 * - It opens on 08:00 and scrolls both ways to the ends of the day. An hour before dawn takes a new event, and
 *   starting one does not scroll the page.
 * - A tap on a phone starts one too: the card it opens stays open.
 * - It opens on an earlier event when these days have one, and on now when now would be out of sight.
 * - A page that was too narrow for the week opens on 08:00 too once there is room.
 * - An event carried while the page scrolls is put down on the hour under the pointer.
 * Screenshots go to SHOTS when set. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { calendarModule } from "@zirma/module-calendar";
import { chrome, throwawayWorld } from "./browser.mjs";

const shots = process.env.SHOTS?.replace(/\/$/, "");
const HOUR = 48;
const pad = (n) => String(n).padStart(2, "0");
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const at = (date, time) => new Date(`${date}T${time}`);

/** A Google with one calendar of the user's own; `changes` is what was sent to it. */
function standInGoogle(entries) {
  const changes = [];
  const events = entries.map(([id, summary, date, from, to]) => ({
    id, summary, status: "confirmed", etag: "\"e1\"", organizer: { self: true, email: "me@example.com" },
    start: { dateTime: at(date, from).toISOString() }, end: { dateTime: at(date, to).toISOString() },
  }));
  return { changes, google: {
    accounts: () => [{ email: "me@example.com", capabilities: ["calRead", "calWrite"] }],
    session: async () => ({
      async get(url) {
        if (url.includes("/calendarList")) return { items: [{ id: "me@example.com", summary: "Me", primary: true, accessRole: "owner" }] };
        return events.find((event) => url.includes(`/events/${event.id}`)) ?? { items: events };
      },
      async send(method, url, body) { changes.push({ method, url, body }); return { status: 200, body: { ...events[0], ...body } }; },
    }),
  } };
}

async function open(t, { locale, width, height = 760, hour = "10:20", events = [], view }) {
  const { serve } = throwawayWorld(t, "calendar-day");
  const { google, changes } = standInGoogle(events);
  const { home, base } = await serve({ modules: [calendarModule], services: () => ({ google }) });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  await home.syncModule("calendar");
  const browser = await chrome(t);
  const phone = width < 600;
  const page = await browser.newPage({ viewport: { width, height }, ...(phone && view === "today" ? { isMobile: true, hasTouch: true } : {}) });
  page.setDefaultTimeout(8000);
  const seen = [];
  page.on("pageerror", (error) => seen.push(error.message));
  t.after(() => assert.deepEqual(seen, [], "no error on the page"));
  await page.clock.setFixedTime(at(day(0), hour));
  await page.addInitScript((saved) => localStorage.setItem("zirma.calendar.view", saved), view);
  await page.goto(`${base}/#p=calendar.week`);
  await page.locator(".calendar .cal-bar").waitFor();
  return { page, changes, shoot: async (name) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: `${shots}/calendar-day-${name}-${locale}.png` }); } } };
}

/** The hours whose labels are whole on the page, under the row of days, and whether now's line is among them. */
const inSight = (page) => page.evaluate(() => {
  const grid = document.querySelector(".week-grid").getBoundingClientRect(), under = document.querySelector(".wk-top").getBoundingClientRect().bottom;
  const labels = [...document.querySelectorAll(".wk-gutter div")].filter((label) => {
    const text = document.createRange();
    text.selectNodeContents(label);
    const box = text.getBoundingClientRect();
    return box.top >= under - .5 && box.bottom <= grid.bottom + .5;
  }).map((label) => label.textContent);
  const now = document.querySelector(".wk-now")?.getBoundingClientRect();
  return { first: labels[0], last: labels.at(-1), now: !!now && now.top >= under && now.bottom <= grid.bottom };
});
const scrollTo = (page, to) => page.locator(".week-grid").evaluate((grid, y) => { grid.scrollTop = y; }, to);

for (const [locale, width, height, view] of [["zh", 1180, 760, "week"], ["en", 390, 844, "today"]]) {
  test(`the whole day is there, opened on eight (${locale}, ${width}px)`, async (t) => {
    const { page, shoot } = await open(t, { locale, width, height, view });
    await page.locator(".week-grid").waitFor();
    assert.equal(await page.locator(".wk-gutter div").count(), 24);
    let sight = await inSight(page);
    assert.equal(sight.first, "08:00");
    assert.equal(sight.now, true);
    await shoot("opened");

    await scrollTo(page, 0);
    assert.equal((await inSight(page)).first, "00:00", "up to midnight");
    await shoot("top");
    await scrollTo(page, 9999);
    sight = await inSight(page);
    assert.equal(sight.last, "23:00", "down to midnight");
    const ends = await page.evaluate(() => document.querySelector(".week-grid").getBoundingClientRect().bottom - document.querySelector(".wk-body").getBoundingClientRect().bottom);
    assert.ok(ends >= 0, "the last hour is whole");
    await shoot("bottom");
    assert.equal(await page.evaluate(() => [...document.querySelectorAll(".calendar *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length), 0, "nothing past the window");

    // An hour before dawn is an hour like the others, and the page stays where it is.
    await scrollTo(page, 3 * HOUR);
    // Pressed by its place in the window (a locator's click may scroll the page first), on a phone by a finger.
    const column = await page.locator(".wk-col[data-today]").boundingBox();
    const hours = (await page.locator(".wk-body").boundingBox()).y;
    const spot = [column.x + 20, column.y + 5 * HOUR + 10];
    await (view === "today" ? page.touchscreen.tap(...spot) : page.mouse.click(...spot));
    await page.locator(".ev[data-draft]").waitFor();
    assert.match(await page.locator(".ev[data-draft] small").textContent(), /05:00.*06:00/);
    assert.ok(Math.abs((await page.locator(".wk-body").boundingBox()).y - hours) <= 1, "the hours stay where they were");
    await shoot("new");
  });
}

test("on a phone in the evening now is above the dock", async (t) => {
  const { page, shoot } = await open(t, { locale: "zh", width: 390, height: 844, hour: "21:10", view: "today" });
  await page.locator(".wk-now").waitFor();
  const now = await page.locator(".wk-now").boundingBox(), dock = await page.locator(".dock-zirma").boundingBox();
  assert.ok(now.y + now.height <= dock.y, `now at ${now.y}, the dock from ${dock.y}`);
  await shoot("evening-phone");
});

test("late in the evening it opens on now", async (t) => {
  const { page, shoot } = await open(t, { locale: "zh", width: 1180, height: 600, hour: "22:30", view: "week" });
  await page.locator(".week-grid").waitFor();
  assert.equal((await inSight(page)).now, true);
  await shoot("evening");
  await page.locator(".cal-nav button").last().click();
  await page.locator(".wk-now").waitFor({ state: "detached" });
  assert.equal((await inSight(page)).first, "08:00", "another week opens on the morning");
});

test("an early event opens the page on its hour", async (t) => {
  const { page } = await open(t, { locale: "en", width: 1180, view: "week", events: [["e1", "Flight", day(7), "06:30", "07:30"]] });
  await page.locator(".week-grid").waitFor();
  assert.equal((await inSight(page)).first, "08:00");
  await page.locator(".cal-nav button").last().click();
  await page.locator(".ev", { hasText: "Flight" }).first().waitFor();
  assert.equal((await inSight(page)).first, "06:00");
});

test("a page too narrow for the week opens on eight once it is wide", async (t) => {
  const { page, shoot } = await open(t, { locale: "en", width: 560, view: "week" });
  await page.locator(".agenda").first().waitFor();
  assert.equal(await page.locator(".week-grid").isVisible(), false);
  await shoot("narrow");
  await page.setViewportSize({ width: 1180, height: 760 });
  await page.locator(".week-grid").waitFor();
  await page.waitForFunction(() => document.querySelector(".week-grid").scrollTop > 0);
  assert.equal((await inSight(page)).first, "08:00");
});

test("an event carried while the page scrolls lands under the pointer", async (t) => {
  const { page, changes } = await open(t, { locale: "en", width: 1180, view: "week", events: [["isocline0123456789abcdefghij", "Focus", day(0), "10:00", "11:00"]] });
  const event = page.locator(".wk-col .ev[data-movable]", { hasText: "Focus" });
  await event.waitFor();
  const box = await event.boundingBox();
  const x = box.x + box.width / 2, y = box.y + 12;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 20, { steps: 4 });
  const before = await page.locator(".week-grid").evaluate((grid) => grid.scrollTop);
  await page.mouse.wheel(0, -4 * HOUR);
  await page.waitForFunction((was) => document.querySelector(".week-grid").scrollTop === was - 4 * 48, before);
  await page.mouse.move(x, y, { steps: 4 });
  assert.match(await page.locator(".ev-carry small").textContent(), /^06:00/, "four hours up, by scrolling alone");
  await page.mouse.up();
  await page.locator(".wk-col .ev", { hasText: "Focus" }).filter({ hasText: "06:00" }).waitFor();
  assert.equal(await page.locator(".week-grid").evaluate((grid) => grid.scrollTop), before - 4 * HOUR, "putting it down does not scroll the page");
  for (let tries = 0; !changes.length && tries < 40; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(new Date(changes[0].body.start.dateTime).getTime(), at(day(0), "06:00").getTime());
});
