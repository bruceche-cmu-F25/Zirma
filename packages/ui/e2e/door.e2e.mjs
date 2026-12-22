/** Run after npm run build:ui, with Chrome installed: node packages/ui/e2e/door.e2e.mjs
 * Each daily page's door (docs/design/one-line.md 7.3): the Zirma-coloured pill at the end of the page's own row (on
 * Today, on Zirma's card beside the greeting), in Chinese and English, on a wide window and a narrow one.
 * - Pressed, a copy of it flies down and it becomes the line's label; the line lifts and rings once; the cursor is in
 *   the line, which says what to tell it, and the page's three sayings are over it. The pill keeps a ring while its
 *   label is there. With reduced motion nothing flies: the label is simply there.
 * - Pressed again, the label's ×, or Esc in the empty line takes it back.
 * - The words go the page's way, and the label with them: on the todo page they land as a todo, on Today they are
 *   said to Zirma.
 * - The calendar's New is the door, named New event; on a page narrower than 640 it is its + alone, and its label
 *   still has the words. With Zirma's panel open the label goes into the panel's input, on a row of its own, and the
 *   words said there land on the todo page as they would from the line.
 * - Today has no door while no model is connected. A phone has no door; the calendar's + still opens the card.
 * Screenshots go to SHOTS when set. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { calendarModule } from "@zirma/module-calendar";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const shots = process.env.SHOTS?.replace(/\/$/, "");

/** A Google with one calendar of the user's own and nothing in it. */
const google = {
  accounts: () => [{ email: "me@example.com", capabilities: ["calRead", "calWrite"] }],
  session: async () => ({
    async get(url) { return url.includes("/calendarList") ? { items: [{ id: "me@example.com", summary: "Me", primary: true, accessRole: "owner" }] } : { items: [] }; },
    async send() { return { status: 200, body: {} }; },
  }),
};

const WORDS = {
  zh: {
    today: "记一件事", todayHint: "说吧，待办还是日程我来分", todo: "新建待办", todoHint: "说这件事，哪天几点都可以带上", cal: "新建日程", calHint: "说什么时候、做什么",
    lineHint: "加一件待办，或说一句…", milk: "买牛奶", asked: "今天先做哪件？", saying: "明天交报销单", close: "收回",
  },
  en: {
    today: "Note it", todayHint: "Say it; todo or event, I'll sort it", todo: "New todo", todoHint: "Say it; a day or an hour can come with it", cal: "New event", calHint: "Say when, and what",
    lineHint: "Add a todo, or say something…", milk: "Buy milk", asked: "What should I do first today?", saying: "Expense report due tomorrow", close: "Put it back",
  },
};

/** A node with todos and a connected calendar, and a model that says "ok" to whatever it is told. */
async function node(t, locale, { model = true } = {}) {
  const { serve } = throwawayWorld(t, "door");
  const said = [];
  const { home, base } = await serve({ modules: [todoModule, calendarModule], services: () => ({ google }), engine: {
    models: async () => (model ? [{ id: "stand-in", provider: "test", name: "Stand-in", reasoning: false }] : []),
    submit: async (request) => { said.push(request.goal); return { reply: "ok" }; },
  } });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  await home.syncModule("calendar");
  return { base, said };
}

/** Text on top of other text in the page's own row and the line, and anything past the window's right edge. */
const untidy = (page, row) => page.evaluate((row) => {
  // Each thing once: a button and not what is inside it, the line's own parts and not what is inside them.
  const boxes = [...document.querySelectorAll(`${row} :is(button, b):not(button *), .ask-form > *`)]
    .map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
  let overlaps = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
  }
  // The sayings over the line scroll sideways, fading at the right: what is past the edge there is scrolled to.
  const wide = [...document.querySelectorAll(`${row} *, .ask *:not(.ask-chips *)`)].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length;
  return { overlaps, wide };
}, row);

for (const locale of ["zh", "en"]) {
  test(`each daily page's door sends you to the line, and its words go the page's way (${locale})`, async (t) => {
    const words = WORDS[locale];
    const { base, said } = await node(t, locale);
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 1180, height: 860 } });
    page.setDefaultTimeout(8000);
    const seen = [];
    page.on("pageerror", (error) => seen.push(error.message));
    const shoot = (name) => (shots ? page.screenshot({ path: `${shots}/door-${name}-${locale}.png` }) : undefined);
    const field = page.locator(".ask-form textarea");
    const label = page.locator(".ask-form .ask-door");
    const focused = () => field.evaluate((el) => el === document.activeElement);

    // The todo page: the door is the last thing in the page's own row.
    await page.goto(base + "/#p=todo.list");
    const door = page.locator(".todo-bar > .new-pill.door");
    await door.waitFor();
    assert.equal(await door.textContent(), words.todo);
    assert.ok(await door.evaluate((el) => el === el.parentElement.lastElementChild), "the door is at the end of the page's row");
    assert.equal(await door.getAttribute("aria-pressed"), "false");
    assert.deepEqual(await untidy(page, ".todo-bar"), { overlaps: 0, wide: 0 });

    // Pressed: a copy flies down, the line lifts, and the label is there with the cursor after it.
    await door.click();
    await label.waitFor();
    assert.ok(await page.locator(".door-flight").count() <= 1, "one copy flies at most");
    assert.equal(await page.locator(".ask-form[data-arriving]").count(), 1, "the line lifts and rings");
    assert.equal(await label.locator("span").textContent(), words.todo);
    assert.equal(await door.getAttribute("aria-pressed"), "true", "the door keeps a ring while its label is there");
    await page.waitForFunction(() => !document.querySelector(".door-flight") && !document.querySelector(".ask-door[data-landing]"));
    assert.ok(await focused(), "the cursor is in the line");
    assert.equal(await field.getAttribute("placeholder"), words.todoHint);
    assert.equal(await page.locator(".ask-hint").count(), 0, "the page's job is not drawn under the label's words");
    await page.locator(".ask-chips .suggestion", { hasText: words.saying }).waitFor();
    assert.deepEqual(await untidy(page, ".todo-bar"), { overlaps: 0, wide: 0 });
    await shoot("todo-open");

    // Taken back: Esc in the empty line, pressing the door again, the label's ×.
    await field.press("Escape");
    assert.equal(await label.count(), 0, "Esc takes it back");
    assert.equal(await door.getAttribute("aria-pressed"), "false");
    await door.click();
    await label.waitFor();
    await door.click();
    assert.equal(await label.count(), 0, "the door pressed again takes it back");
    await door.click();
    await label.locator("button").click();
    assert.equal(await label.count(), 0, "the × takes it back");
    assert.equal(await field.getAttribute("placeholder"), words.lineHint, "the line says what it says on this page again");

    // The words land as a todo, as typed in the line, and the label goes with them.
    await door.click();
    await label.waitFor();
    await field.fill(words.milk);
    await field.press("Enter");
    await page.locator(".todo-byday li.todo", { hasText: words.milk }).waitFor();
    assert.equal(await label.count(), 0, "the label goes with the words");
    assert.equal(await door.getAttribute("aria-pressed"), "false");

    // With Zirma's panel open the label goes into the panel's input, on a row of its own, and the panel stays.
    await page.locator(".topbar-main .icon-btn[aria-pressed]").click();
    const composer = page.locator(".zirma .composer");
    await composer.waitFor();
    await door.click();
    const inPanel = composer.locator(".composer-door .ask-door");
    await inPanel.waitFor();
    assert.equal(await inPanel.locator("span").textContent(), words.todo);
    const rows = await composer.evaluate((form) => {
      const door = form.querySelector(".composer-door").getBoundingClientRect(), input = form.querySelector("textarea").getBoundingClientRect();
      return door.bottom <= input.top + 1;
    });
    assert.ok(rows, "the label has a row of its own over the words");
    assert.equal(await composer.locator("textarea").getAttribute("placeholder"), words.todoHint);
    await page.waitForFunction(() => !document.querySelector(".door-flight"));
    assert.ok(await composer.locator("textarea").evaluate((el) => el === document.activeElement), "the cursor is in the panel's input");
    await shoot("todo-panel");
    await composer.locator("textarea").fill(words.saying);
    await composer.locator("textarea").press("Enter");
    await page.locator(".todo-byday li.todo", { hasText: words.saying }).waitFor();
    assert.equal(await inPanel.count(), 0, "the label goes with the words");
    assert.equal(await composer.count(), 1, "the panel stays open");
    await page.locator(".topbar-main .icon-btn[aria-pressed]").click();
    await composer.waitFor({ state: "detached" });

    // The calendar: its New is the door.
    await page.goto(base + "/#p=calendar.week");
    const calDoor = page.locator(".cal-tools > .new-pill.door");
    await calDoor.waitFor();
    assert.equal(await calDoor.textContent(), words.cal);
    assert.equal(await page.locator(".cal-tools .new-pill").count(), 1, "one Zirma-coloured button on the page, not two News");
    await calDoor.click();
    await label.waitFor();
    assert.equal(await label.locator("span").textContent(), words.cal);
    assert.equal(await field.getAttribute("placeholder"), words.calHint);
    assert.equal(await page.locator(".ev-edit").count(), 0, "no card to fill in by hand");
    assert.deepEqual(await untidy(page, ".cal-bar"), { overlaps: 0, wide: 0 });
    await field.press("Escape");
    // A narrow page on a computer (a phone, 700 and under, has no door): the door is its + alone, and its label still
    // has the words.
    await page.setViewportSize({ width: 800, height: 860 });
    await page.waitForFunction(() => !document.querySelector(".cal-tools > .door span")?.getClientRects().length);
    assert.equal(await calDoor.getAttribute("aria-label"), words.cal, "the + is still named");
    await calDoor.click();
    await label.waitFor();
    assert.equal(await label.locator("span").textContent(), words.cal);
    await page.waitForFunction(() => !document.querySelector(".door-flight"));
    assert.deepEqual(await untidy(page, ".cal-bar"), { overlaps: 0, wide: 0 });
    await shoot("cal-narrow");
    await field.press("Escape");
    await page.setViewportSize({ width: 1180, height: 860 });

    // Today: the door beside the greeting; what is said there goes to Zirma.
    await page.goto(base + "/");
    const todayDoor = page.locator(".today-lede-top > .new-pill.door");
    await todayDoor.waitFor();
    assert.equal(await todayDoor.textContent(), words.today);
    await todayDoor.click();
    await label.waitFor();
    assert.equal(await field.getAttribute("placeholder"), words.todayHint);
    await page.waitForFunction(() => !document.querySelector(".door-flight"));
    await shoot("today-open");
    await field.fill(words.asked);
    await field.press("Enter");
    await page.waitForFunction(() => !document.querySelector(".ask-form .ask-door"));
    assert.ok(said.includes(words.asked), "the words were said to Zirma");
    assert.deepEqual(seen, []);
  });
}

test("with reduced motion the label is simply there; without a model Today has no door; a phone has none", async (t) => {
  const { base } = await node(t, "zh", { model: false });
  const browser = await chrome(t);
  const still = await browser.newPage({ viewport: { width: 1180, height: 860 }, reducedMotion: "reduce" });
  still.setDefaultTimeout(8000);
  await still.goto(base + "/#p=todo.list");
  await still.locator(".todo-bar > .door").click();
  await still.locator(".ask-form .ask-door").waitFor();
  assert.equal(await still.locator(".door-flight").count(), 0, "nothing flies");
  assert.equal(await still.locator(".ask-form[data-arriving]").count(), 0, "nothing lifts");
  // No model: Today's own button, to connect one, is the step to take.
  await still.goto(base + "/");
  await still.locator(".today-lede").waitFor();
  await still.locator(".today-btn[data-solid]").waitFor();
  assert.equal(await still.locator(".today-lede .door").count(), 0);

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  phone.setDefaultTimeout(8000);
  await phone.goto(base + "/#p=todo.list");
  await phone.locator(".todos").waitFor();
  assert.equal(await phone.locator(".door").count(), 0, "no door on the todo page");
  await phone.goto(base + "/#p=calendar.week");
  await phone.locator(".cal-add").waitFor();
  assert.equal(await phone.locator(".door").count(), 0, "the calendar's + is not a door");
  await phone.locator(".cal-add").click();
  await phone.locator(".ev-edit").waitFor();
});
