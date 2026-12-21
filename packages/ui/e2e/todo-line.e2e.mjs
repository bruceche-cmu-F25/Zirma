/** Run after npm run build:ui, with Chrome installed: node packages/ui/e2e/todo-line.e2e.mjs
 * A todo is typed in the line under the todo page (docs/design/one-line.md 2.2), on a real node with a stand-in model
 * that does what a model would, through the run's own tools. In Chinese on a desktop and English on a phone.
 * - The page has no field of its own to add a todo; the line says what it is for here, the page's job in Zirma's
 *   colour (one-line.md 7.4). A saying tapped over it goes into the field, to be changed or sent; it is not said.
 * - Enter puts the sentence down at once, word for word, on today, saying Zirma is reading; the line is free for the
 *   next sentence while the first is still being read. A computer keeps the cursor in it; on a phone the keyboard
 *   goes down, so the todo is seen landing (7.5).
 * - Once read, the todo has its own name, day and hour, where it belongs; the line at the foot says where the todo
 *   went, and Undo takes it back.
 * - An event whose hour is a guess waits on its todo's row, saying so, and one tap says no. One whose day and hour
 *   the words said, with nothing in the calendar then, goes into the calendar with no slip and no tap; Undo takes
 *   the todo and the event back together. A proposal that is more than one event lists every step on the row, and
 *   the tap is for all that is listed.
 * - Words that were not something to do are taken back, and their answer comes up over the line. A question never
 *   lands. A line nobody could read gets what the rules read of it, unless the todo was changed by hand meanwhile:
 *   then it keeps what the hand gave it. A line typed while an area is picked goes into it.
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

/** A Google that keeps what is written to it: one calendar of the user's own, its events as they were posted. */
function standInGoogle() {
  const events = [];
  return {
    accounts: () => [{ email: "me@example.com", capabilities: ["calRead", "calWrite"] }],
    session: async () => ({
      async get(url) {
        if (url.includes("/calendarList")) return { items: [{ id: "me@example.com", summary: "Me", primary: true, accessRole: "owner" }] };
        return { items: events };
      },
      async send(method, url, body) {
        if (method === "POST") events.push({ ...body, etag: "\"e1\"", status: "confirmed", organizer: { self: true, email: "me@example.com" } });
        if (method === "DELETE") { const at = events.findIndex((event) => url.includes(`/events/${event.id}`)); if (at >= 0) events.splice(at, 1); }
        return { status: 200, body: { id: body?.id ?? "gone", htmlLink: "https://calendar.google.com/e" } };
      },
    }),
  };
}

const WORDS = {
  zh: {
    hint: "加一件待办，或说一句…", job: "加一件待办", saying: "明天交报销单", brunch: "后天早上要去吃早茶，上午时间到1点留出来", brunchTitle: "吃早茶", parcel: "取快递", milk: "买牛奶", bought: "牛奶买了", boughtReply: "「买牛奶」勾掉了。",
    asked: "明天有什么安排？", answer: "明天上午十点有组会。", report: "明天交报告", reportTitle: "交报告", reading: "Zirma 在读", put: /「吃早茶」记在.+09:00/, parcelPut: "「取快递」记在今天",
    undone: "撤销了", said: "你说的：后天早上要去吃早茶，上午时间到1点留出来", area: "杂事", plants: "给花浇水", changed: "刚被别处改了",
    guess: "09:00 是估的", meeting: "明天下午3点和李雷开会", meetingTitle: "和李雷开会", written: /「和李雷开会」记在明天 15:00，也进了日历/, inCalendar: "已在日历",
    two: "明天下午3点评审，明天下午5点面试", review: "评审", interview: "面试", addBoth: "加上这 2 件", late: "后天交周报", lateTitle: "交周报", byHand: "等反馈再发终稿",
  },
  en: {
    hint: "Add a todo, or say something…", job: "Add a todo", saying: "Expense report due tomorrow", brunch: "brunch the day after tomorrow in the morning, keep it free until 1", brunchTitle: "Brunch", parcel: "Pick up the parcel", milk: "Buy milk", bought: "got the milk",
    boughtReply: "Ticked off “Buy milk”.", asked: "What is on tomorrow?", answer: "Group meeting at ten.", report: "hand in the report tomorrow", reportTitle: "hand in the report", reading: "Zirma is reading",
    put: /“Brunch” → .+09:00/, parcelPut: "“Pick up the parcel” → Today", undone: "Undone", said: "You said: brunch the day after tomorrow in the morning, keep it free until 1",
    area: "Errands", plants: "Water the plants", changed: "it was just changed elsewhere",
    guess: "09:00 is a guess", meeting: "meet Li Lei tomorrow at 3pm", meetingTitle: "Meet Li Lei", written: /“Meet Li Lei” → Tomorrow 15:00, and in the calendar/, inCalendar: "In the calendar",
    two: "design review tomorrow at 3pm, interview tomorrow at 5pm", review: "Design review", interview: "Interview", addBoth: "Add all 2", late: "hand in the weekly the day after tomorrow", lateTitle: "hand in the weekly",
    byHand: "Send the final after feedback",
  },
};

for (const [locale, width] of [["zh", 1180], ["en", 390]]) {
  test(`a todo typed in the line lands at once and is made right where it is (${locale}, ${width}px)`, async (t) => {
    const words = WORDS[locale];
    const { serve, onEnd } = throwawayWorld(t, "todo-line");
    /** The stand-in model: what it does with each sentence, once the test lets that sentence go. */
    const gates = new Map(), asked = [], putDown = new Map();
    const hold = (goal) => { let release; gates.set(goal, { gate: new Promise((resolve) => { release = resolve; }), release }); return release; };
    onEnd(() => { for (const { release } of gates.values()) release(); });
    const landed = (request) => (request.context?.selection?.action === "landed" ? request.context.selection.id.slice("todo:".length) : null);
    const tool = (request, name) => request.tools.find((candidate) => candidate.name === name);
    let world;
    const google = standInGoogle();
    /** Proposes events (one proposal, a step each) as a run does, and lets the todo list do with them what it does
     * (the line's todo becomes the first event's). */
    let eventNo = 0;
    const proposeAll = (request, events) => {
      const { run } = getRun(world, request.turn);
      const steps = events.map(([title, date, from, to]) => {
        const input = { account: "me@example.com", calendarId: "me@example.com", calendar: "Me", title, when: { start: at(date, from), end: at(date, to) }, eventId: `event0123456789abcdefghij${pad(++eventNo)}` };
        return { op: "calendar.add", input, preview: title };
      });
      withCoreContext({ actor: "alfred", run: { id: run.id, owner: run.leaseOwner } }, () => {
        const proposal = openProposal(world, { title: events[0][0], summary: "", steps, conversationId: run.conversationId });
        todoModule.proposed(world, { id: proposal.id, steps, replaced: [] });
      });
      return { reply: "ok" };
    };
    const propose = (request, ...event) => proposeAll(request, [event]);
    const model = {
      // An event: proposed, and its todo is the one the words were put down as (the todo module does that).
      [words.brunch]: async (request) => propose(request, words.brunchTitle, day(2), "09:00", "13:00"),
      // Its day and hour are in the words.
      [words.meeting]: async (request) => propose(request, words.meetingTitle, day(1), "15:00", "16:00"),
      // Right as typed: nothing to change.
      [words.parcel]: async () => ({ reply: "ok" }),
      // Not something to do: taken back, and the todo it is about ticked off.
      [words.bought]: async (request) => {
        await tool(request, "todo_take_back").execute({ id: `todo:${landed(request)}` });
        await tool(request, "todo_complete").execute({ title: words.milk });
        return { reply: words.boughtReply };
      },
      [words.asked]: async () => ({ reply: words.answer }),
      [words.report]: async () => { throw new Error("no model signed in"); },
      // Two events in one line: one proposal with a step for each.
      [words.two]: async (request) => proposeAll(request, [[words.review, day(1), "15:00", "16:00"], [words.interview, day(1), "17:00", "18:00"]]),
      [words.late]: async () => { throw new Error("no model signed in"); },
      [words.plants]: async () => ({ reply: "ok" }),
    };
    const { home, base, op } = await serve({ modules: [todoModule, calendarModule], services: () => ({ google }), engine: { submit: async (request) => {
      asked.push({ goal: request.goal, landed: !!landed(request) });
      putDown.set(request.goal, landed(request));
      await gates.get(request.goal)?.gate;
      return model[request.goal](request);
    } } });
    world = home.world;
    updateSettings(world, { locale, firstRunAt: new Date().toISOString() });
    await home.syncModule("calendar");
    await op("todo.add", { title: words.milk });
    const made = await (await fetch(`${base}/api/areas`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "post-1", name: words.area, k: "green" }) })).json();
    const areaId = made.id ?? made.area?.id ?? made.areas?.find((one) => one.name === words.area)?.id;
    assert.ok(areaId, `the area was made: ${JSON.stringify(made)}`);

    const browser = await chrome(t);
    const phone = width < 600;
    const page = await browser.newPage({ viewport: { width, height: 900 }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    page.setDefaultTimeout(8000);
    const seen = [];
    page.on("pageerror", (error) => seen.push(error.message));
    const shoot = (name) => (shots ? page.screenshot({ path: `${shots}/todo-line-${name}-${locale}-${width}.png` }) : undefined);
    /** Text on top of other text in the list, and anything reaching past the window's right edge. */
    const untidy = () => page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".todo-byday li.todo :is(.todo-title, .todo-meta > span, .todo-slip-what, .todo-slip-all li, .todo-slip button, .todo-at, .left)")]
        .map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
      let overlaps = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
      }
      const wide = [...document.querySelectorAll(".todos *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length;
      return { overlaps, wide };
    });

    await page.goto(base + "/#p=todo.list");
    const row = (text) => page.locator(".todo-byday li.todo", { hasText: text });
    const on = (date, text) => page.locator(`#todo-day-${date} li.todo`, { hasText: text });
    await row(words.milk).waitFor();
    assert.equal(await page.locator(".todos .add-bar").count(), 0, "the page has no field of its own to add a todo");
    // On a phone the line comes up in the dock's place when Zirma is tapped.
    if (phone) await page.locator(".dock-zirma").click();
    const field = page.locator(".ask-form [role=combobox]");
    await field.waitFor();
    assert.equal(await field.getAttribute("placeholder"), words.hint);
    assert.equal(await page.locator(".ask-hint b").textContent(), words.job, "the page's job is drawn in Zirma's colour");
    // A saying is put in the field, to be changed or sent with Enter; nothing is said to Zirma.
    await field.focus();
    await page.locator(".ask-chips .suggestion", { hasText: words.saying }).click();
    assert.equal(await field.inputValue(), words.saying, "the saying is in the field");
    assert.ok(await field.evaluate((el) => el === document.activeElement), "the cursor stays in the field");
    assert.equal(await page.locator(".ask-hint").count(), 0, "the hint goes once there are words");
    assert.equal(asked.length, 0, "nothing is said to Zirma by a tap");
    await field.fill("");
    const type = async (text) => { await field.fill(text); await field.press("Enter"); };

    // Down at once, as typed, on today; and the line is free while Zirma reads.
    const brunchRead = hold(words.brunch), parcelRead = hold(words.parcel);
    await type(words.brunch);
    await on(day(0), words.brunch).locator(".working-label", { hasText: words.reading }).waitFor();
    assert.equal(await field.inputValue(), "", "the line is cleared for the next sentence");
    assert.equal(await field.evaluate((el) => el === document.activeElement), !phone, phone ? "on a phone the keyboard goes down" : "a computer keeps the cursor for the next line");
    assert.equal(await page.locator(".ask-take").count(), 0, "nothing is read over the line first");
    assert.equal(await page.locator(".ask-chips").count(), 0, "the suggestions stay away after a line is put down");
    await type(words.parcel);
    await on(day(0), words.parcel).locator(".working-label").waitFor();
    assert.equal(await page.locator(".todo-byday .working-label").count(), 2, "both are being read");
    assert.equal(await page.locator(".ask-card").count(), 0, "no card comes up for a line put down");
    assert.deepEqual(await untidy(), { overlaps: 0, wide: 0 });
    await shoot("reading");

    // Read: the todo is the thing itself, on its day at its hour, and the event waits on its row.
    brunchRead();
    const brunch = on(day(2), words.brunchTitle);
    await brunch.waitFor();
    assert.equal(await row(words.brunch).count(), 0, "the sentence is no longer the title");
    assert.equal(await brunch.locator(".working-label").count(), 0);
    const slip = brunch.locator(".todo-slip");
    assert.match(await slip.locator(".todo-slip-what").textContent(), /09:00–13:00/);
    assert.ok((await slip.locator(".todo-slip-what").textContent()).includes(words.guess), "the slip says the hour is a guess");
    const tell = page.locator(".tell");
    assert.match(await tell.locator("span").first().textContent(), words.put);
    assert.deepEqual(await untidy(), { overlaps: 0, wide: 0 });
    const fits = await slip.evaluate((el) => { const box = el.getBoundingClientRect(), li = el.closest("li").getBoundingClientRect(); return box.left >= li.left - 1 && box.right <= li.right + 1; });
    assert.ok(fits, "the slip stays inside its row");
    await shoot("read");
    // The sentence is kept on the todo's card.
    await brunch.locator(".todo-title").click();
    await page.getByText(words.said).waitFor();
    await page.keyboard.press("Escape");
    // One tap says no: the todo stays, the slip goes.
    await slip.locator(".drop").click();
    await slip.waitFor({ state: "detached" });
    await brunch.waitFor();

    // Right as typed: it stays where it landed, and Undo takes it back.
    parcelRead();
    await tell.locator("span", { hasText: words.parcelPut }).waitFor();
    assert.equal(await on(day(0), words.parcel).locator(".working-label").count(), 0);
    await tell.locator("button").click();
    await row(words.parcel).waitFor({ state: "detached" });
    await tell.locator("span", { hasText: words.undone }).waitFor();

    // Its day and hour were said, and nothing is in the calendar then: written straight in, no slip, no tap. Undo
    // takes the todo and the event back.
    const calendarOps = [];
    page.on("request", (request) => { const op = request.url().match(/\/api\/(?:ops\/(calendar\.[a-z]+)|proposals\/[^/]+\/(accept))/); if (op) calendarOps.push(op[1] ?? op[2]); });
    const meetingRead = hold(words.meeting);
    await type(words.meeting);
    await on(day(0), words.meeting).locator(".working-label").waitFor();
    meetingRead();
    const meeting = on(day(1), words.meetingTitle);
    await meeting.waitFor();
    await tell.locator("span", { hasText: words.written }).waitFor();
    assert.equal(await meeting.locator(".todo-slip").count(), 0, "no slip for an event said plainly");
    await meeting.locator(".todo-meta", { hasText: words.inCalendar }).waitFor();
    assert.deepEqual(await untidy(), { overlaps: 0, wide: 0 });
    await shoot("written");
    await tell.locator("button").click();
    await row(words.meetingTitle).waitFor({ state: "detached" });
    await tell.locator("span", { hasText: words.undone }).waitFor();
    assert.deepEqual(calendarOps, ["accept", "calendar.delete"]);

    // Two events from one line are one proposal: its row lists both, and the one tap is said to be for both. Nothing
    // goes into the calendar that the row did not show.
    await type(words.two);
    const review = on(day(1), words.review);
    await review.locator(".todo-slip").waitFor();
    // The other event's own todo (the first one's row names it too, in its list).
    const interview = page.locator(`#todo-day-${day(1)} li.todo`, { has: page.locator(".todo-title", { hasText: words.interview }) });
    await interview.waitFor();
    const both = review.locator(".todo-slip");
    assert.deepEqual(await both.locator(".todo-slip-all li").allTextContents(), [words.review, words.interview], "every step is on the row");
    assert.equal(await both.locator(".todo-slip-what").count(), 0, "not the one line of a single event");
    assert.equal(await both.locator(".keep").textContent(), words.addBoth);
    assert.equal(await page.locator(".todo-byday .todo-slip").count(), 1, "one proposal, one place to decide it");
    assert.deepEqual(await untidy(), { overlaps: 0, wide: 0 });
    assert.ok(await both.evaluate((el) => { const box = el.getBoundingClientRect(), li = el.closest("li").getBoundingClientRect(); return box.left >= li.left - 1 && box.right <= li.right + 1; }), "the listed slip stays inside its row");
    await shoot("both");
    await both.locator(".keep").click();
    await both.waitFor({ state: "detached" });
    await review.locator(".todo-meta", { hasText: words.inCalendar }).waitFor();
    await interview.locator(".todo-meta", { hasText: words.inCalendar }).waitFor();

    // Nobody to read it, and the todo was changed by hand while that was found out: the hand's words and day stay.
    const lateRead = hold(words.late);
    await type(words.late);
    await on(day(0), words.late).locator(".working-label").waitFor();
    await op("todo.update", { id: putDown.get(words.late), patch: { title: words.byHand, due: day(5) } });
    await on(day(5), words.byHand).waitFor();
    const refused = page.waitForResponse((response) => response.url().endsWith("/ops/todo.update"));
    lateRead();
    assert.ok(!(await refused).ok(), "the rules' reading was for the todo as it was put down, and is refused");
    await page.locator(".todo-byday .working-label").waitFor({ state: "detached" });
    await on(day(5), words.byHand).waitFor();
    assert.equal(await row(words.lateTitle).count(), 0, "the rules' reading did not go over the change made by hand");
    assert.equal(await page.locator(".tell[data-kind=failed]").count(), 0, "and nothing is said of it");

    // Not something to do: taken back, and what it asked is done; the answer comes up over the line.
    await type(words.bought);
    await page.locator(".ask-card .reply-text", { hasText: words.boughtReply }).waitFor();
    assert.equal(await row(words.bought).count(), 0, "the words did not stay as a todo");
    await row(words.milk).waitFor({ state: "detached" });

    // A question never lands.
    const answered = hold(words.asked);
    await type(words.asked);
    await page.locator(".ask-card .ask-asked", { hasText: words.asked }).waitFor();
    assert.equal(await row(words.asked).count(), 0);
    answered();
    await page.locator(".ask-card .reply-text", { hasText: words.answer }).waitFor();

    // Nobody to read it: the rules' reading is used, and nothing is said of the failure.
    await type(words.report);
    await on(day(1), words.reportTitle).waitFor();
    assert.equal(await page.locator(".tell[data-kind=failed]").count(), 0);
    // Typed while an area is picked: the todo goes into it.
    await op("todo.add", { title: words.milk, area: areaId });
    await page.locator("button.chip", { hasText: words.area }).click();
    if (phone && !(await field.isVisible())) await page.locator(".dock-zirma").click();
    await type(words.plants);
    await on(day(0), words.plants).locator(".tag", { hasText: words.area }).waitFor();
    // Changed by hand after the line said where it is: Undo leaves it, and says it was changed.
    await tell.locator("span", { hasText: words.plants }).waitFor();
    await op("todo.update", { id: putDown.get(words.plants), patch: { due: day(3) } });
    await on(day(3), words.plants).waitFor();
    await tell.locator("button").first().click();
    await page.locator(".tell[data-kind=failed]", { hasText: words.changed }).waitFor();
    await on(day(3), words.plants).waitFor();
    await shoot("end");

    assert.deepEqual(asked, [
      { goal: words.brunch, landed: true }, { goal: words.parcel, landed: true }, { goal: words.meeting, landed: true }, { goal: words.two, landed: true }, { goal: words.late, landed: true }, { goal: words.bought, landed: true }, { goal: words.asked, landed: false }, { goal: words.report, landed: true },
      { goal: words.plants, landed: true },
    ]);
    assert.deepEqual(seen, [], "no error on the page");
  });
}
