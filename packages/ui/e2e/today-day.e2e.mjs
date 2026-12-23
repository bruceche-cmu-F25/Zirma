/** Run after npm run build:ui, with Chrome installed: node packages/ui/e2e/today-day.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). Today on a day as it really is
 * (docs/design/today-and-inbox.md 3.1e): a task asks a paragraph with a file's path in it, the morning brief has a
 * long lead, a todo's name is long, letters are all read, some things have just finished. What leads is
 * what it asks, the rest of its question under it, and it is answered there: by one of its choices, or in the user's own
 * words in the line under the page; a permission is seen whole in its card first. The todos are on the first screen;
 * what finished is said by name. In the evening
 * the strip of hours is tomorrow's, and the day that is over stands last. In Chinese and English, from a wide window
 * to a phone; no words overlap. No home node: the page is handed a state. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const TODAY = "2026-12-22", TOMORROW = "2026-12-23";
const at = (hour, minute = 0, day = 22) => new Date(2026, 11, day, hour, minute).toISOString();
const WORDS = {
  zh: {
    goal: "看看这个", who: "「看看这个」在等你回答。", why: "截图里能看到父页叫「Reading list」，但没有磁盘路径。", options: ["可以，就这样新增", "先不用"], own: "自己说", said: "放到另一页", command: "要运行这条命令吗？", answer: "去回答", ask: "可以只检查 ~/Documents/pages/Reading list/，确认匹配后新增《2026-12-22 | 几种笔记方法的比较和取舍》吗？",
    brief: "早报", lead: "Sam，建议先看物业的停水通知，因为明天上午九点开始停水，最好今晚存一点水，洗衣服也挪到后天。", todo: "把上个季度的发票按月份整理好", offer: "放进 11:30", late: "交水电费",
    past: "钢琴练习", all: "看讲座录像", review: "设计评审", run: "跑步", dentist: "看牙", done: ["几种笔记方法的比较", "整理上周的会议记录", "比较三家宽带", "订周末的火车票", "把旅行照片分好类", "查这周的天气", "列一份搬家清单", "改完简历的英文版"], more: "还有 5 件办完的",
    none: "后面没有安排了", next: "下一件是 14:00 的设计评审。", tomorrow: "明天", first: "明天第一件是 10:00 的钢琴练习。",
  },
  en: {
    goal: "Have a look at this", who: "“Have a look at this” is waiting for your answer.", why: "The screenshot shows the parent page is called “Reading list” but not where it is on disk.", options: ["Yes, add it there", "Not now"], own: "In my own words", said: "Put it on another page", command: "Run this command?", answer: "Answer", ask: "May I look only in ~/Documents/pages/Reading list/ and, if it matches, add “2026-12-22 | Ways to take notes”?",
    brief: "Morning brief", lead: "Sam, start with the notice from the building: the water is off from nine tomorrow, so fill a jug tonight and move the laundry to Thursday.", todo: "Sort the invoices of last quarter by month", offer: "Put at 11:30", late: "Pay the bills",
    past: "Piano practice", all: "Watch the lectures", review: "Design review", run: "Run", dentist: "Dentist", done: ["Ways to take notes", "Last week's meeting notes", "Broadband compared", "Weekend train tickets", "Trip photos sorted", "This week's weather", "A list for the move", "The English CV, revised"], more: "5 more finished",
    none: "Nothing later today", next: "Next is Design review at 14:00.", tomorrow: "Tomorrow", first: "Tomorrow starts with Piano practice at 10:00.",
  },
};

/** `asks`: a task is waiting on an answer ("permission": on a yes to a command), and nothing else has an hour today;
 * else two events are still to come. */
function stateFor(locale, asks) {
  const w = WORDS[locale];
  const source = { account: "me@example.com", syncedAt: at(8), error: null, reconnect: false };
  const event = (id, title, start, end, more = {}) => ({ id, account: "me@example.com", calendarId: "primary", calendar: "Me", title, allDay: false, startDate: TODAY, endDate: TODAY, start, end, attendees: 0, k: "blue", editable: true, invited: false, ...more });
  const next = { startDate: TOMORROW, endDate: TOMORROW };
  const talk = (id, title, updatedAt, more = {}) => ({ id, title, createdAt: at(7), updatedAt, archivedAt: null, model: null, thinking: null, busy: 0, attention: 0, lastGoal: null, projectId: null, mode: null, base: null, unreadReplyId: "x", ...more });
  const letter = (n) => ({ id: `m${n}`, account: "me@example.com", threadId: `m${n}`, from: "News", fromEmail: `news${n}@example.org`, subject: "Weekly", snippet: "", receivedAt: at(9), unread: false, important: false, starred: false, category: "primary", inInbox: true, link: "https://mail.example/x" });
  return {
    protocol: 1, cursor: 0, receipts: {}, projects: [], proposals: [], notices: [], areas: [],
    settings: { locale, preferredName: "Sam", model: null, thinking: null, firstRunAt: at(7) },
    views: { todo: [{ id: "list", title: "Todos" }], calendar: [{ id: "week", title: "Calendar" }], mail: [{ id: "inbox", title: "Mail" }] },
    runs: asks ? [{ id: "q", requestId: "q", conversationId: "c-q", goal: w.goal, profile: "everyday", state: "waiting_for_input", createdAt: at(11), updatedAt: at(11), attempt: 1, cancelRequested: false, outcome: null, context: null, automationId: null,
      request: asks === "permission" ? { id: "rq", kind: "permission", question: w.command, options: ["allow", "deny"], detail: "npm test", detailKind: "command", createdAt: at(11) }
        : { id: "rq", kind: "input", question: `${w.why}${locale === "zh" ? "" : " "}${w.ask}`, options: w.options, createdAt: at(11) } }] : [],
    conversations: [...w.done.map((title, n) => talk(`d${n}`, title, at(10, 50 - n * 10))), ...(asks ? [talk("c-q", w.goal, at(11), { unreadReplyId: null, attention: 1 })] : [])],
    automations: [{ id: "b", name: w.brief, goal: "", template: null, schedule: { kind: "daily", at: "08:00" }, enabled: true, layout: "sections", keep: "latest", notify: "always", k: "orange", conversationId: "c-b", lastSlot: null, lastRunId: "rb",
      createdAt: at(6), updatedAt: at(6), instruction: "", nextAt: null, lastRun: { id: "rb", state: "completed", at: at(8, 5), reply: `${w.lead}\n\n## Mail\n- [Risk] Water off (mail:v1)` } }],
    modules: {
      calendar: { today: TODAY, from: TODAY, to: TOMORROW, pending: [], sources: [{ ...source, canWrite: true, calendars: [{ id: "primary", name: "Me", writable: true, varied: true }] }], events: [
        event("p", w.past, at(10), at(11), { k: "pink" }), event("all", w.all, undefined, undefined, { allDay: true }),
        ...(asks ? [] : [event("e1", w.review, at(14), at(15), { meeting: "https://meet.example.com/x" }), event("e2", w.run, at(17, 30), at(18, 30), { k: "teal" })]),
        event("t1", w.past, at(10, 0, 23), at(12, 0, 23), next), event("t2", w.dentist, at(15, 0, 23), at(16, 0, 23), next),
      ] },
      todo: { today: TODAY, todos: [{ id: "t1", title: w.todo, done: false, createdAt: at(7), revision: "1", due: TODAY }, { id: "t2", title: w.late, done: false, createdAt: at(7), revision: "1", due: "2026-12-20" }] },
      mail: { sent: [], sources: [{ ...source, canRead: true, canSend: false }], messages: Array.from({ length: 17 }, (_, n) => letter(n)) },
    },
  };
}

/** Words that run into other words, are cut short, or lie outside the page. */
const untidy = (page) => page.evaluate(() => {
  const edge = document.querySelector(".today").getBoundingClientRect();
  const boxes = [...document.querySelectorAll(".today-when, .today-text, .today-go, .today-name > span, .today-name small, .today-fold, .today-count, .today-brief span, .today-hi, .today-next, .today-reason, .today-from, .today-btn, .today .door, .today-strip-said, .today-strip-hours i")]
    .filter((el) => el.getClientRects().length && el.textContent.trim()).map((el) => ({ el, r: el.getBoundingClientRect() }));
  const bad = [];
  for (const { el, r } of boxes) if (r.left < edge.left - 0.5 || r.right > edge.right + 0.5) bad.push(`outside the page: ${el.textContent.slice(0, 20)}`);
  for (const { el } of boxes) if (el.matches(".today-when, .today-name small, .today-strip-said") && el.scrollWidth > el.clientWidth + 1) bad.push(`cut short: ${el.textContent}`);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) bad.push(`${a.el.textContent.slice(0, 16)} × ${b.el.textContent.slice(0, 16)}`);
  }
  return bad;
});

for (const locale of ["zh", "en"]) {
  test(`Today (${locale}) on a real sort of day: what is asked leads and is answered there, the todos in view; in the evening, tomorrow`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const open = async (name, { width, height, asks, hour = 11, minute = 17, dark = false }) => {
      const phone = width < 600;
      const page = await browser.newPage({ viewport: { width, height }, colorScheme: dark ? "dark" : "light", locale: locale === "zh" ? "zh-CN" : "en-US", serviceWorkers: "block", ...(phone ? { isMobile: true, hasTouch: true } : {}) });
      page.setDefaultTimeout(8000);
      await page.clock.setFixedTime(new Date(2026, 11, 22, hour, minute));
      await withoutNode(page, stateFor(locale, asks));
      await page.route("**/api/models", (route) => route.fulfill({ json: { models: [{ id: "m", provider: "p", name: "M" }], providers: [] } }));
      await page.goto("https://zirma.test/#p=core.today");
      await page.locator(".today-group[data-g=todos]").waitFor();
      await page.waitForTimeout(400);
      await page.keyboard.press("Escape");
      await page.locator(".welcome").waitFor({ state: "detached" });
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `today-day-${locale}-${name}.png`) });
      assert.deepEqual(await untidy(page), [], name);
      return page;
    };
    const box = (page, selector) => page.locator(selector).first().boundingBox();
    const text = (page, selector) => page.locator(selector).first().textContent();

    // A page just wide enough for two columns, in a window of a laptop's height.
    const page = await open("asks", { width: 1048, height: 757, asks: true });
    assert.equal(await text(page, ".today-next"), w.ask, "what is to be decided leads");
    assert.equal(await text(page, ".today-reason"), w.why);
    assert.equal(await text(page, ".today-from"), w.who);
    assert.deepEqual(await page.locator(".today-head .today-way .today-btn").allTextContents(), [...w.options, w.own]);
    const [head, top, strip, said, bar, door, todo] = [await box(page, ".today-head"), await box(page, ".today-lede-top"), await box(page, ".today-strip"), await box(page, ".today-strip-said"), await box(page, ".today-strip-bar"), await box(page, ".today .door"),
      await page.locator(".today-group[data-g=todos] .today-row").first().boundingBox()];
    assert.ok(Math.abs(door.x + door.width - (top.x + top.width)) < 1, `the door is at the sheet's far end: ${JSON.stringify({ door, top })}`);
    const groups = await box(page, ".today-main");
    assert.ok(strip.y >= head.y + head.height && strip.y + strip.height <= groups.y && Math.abs(strip.x - top.x) < 1 && Math.abs(strip.width - top.width) < 1, `the strip is on the page, between the sheet and the groups, as wide as their words: ${JSON.stringify({ strip, head, groups, top })}`);
    assert.ok(bar.x > said.x + said.width && Math.abs(bar.y + bar.height / 2 - said.y - said.height / 2) < 2, `its words and its hours are one line: ${JSON.stringify({ said, bar })}`);
    const line = await page.locator(".ask-form, .composer").first().boundingBox();
    assert.ok(todo.y + todo.height < line.y, `the first todo is on the first screen: ${JSON.stringify({ todo, line, head })}`);
    const fill = (selector) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(await page.locator(".today-head .today-btn[data-solid]").count(), 0, "no answer is pressed on the user");
    assert.equal(await fill(".today .door"), "rgba(0, 0, 0, 0)", "nor does the door outshine them");
    assert.equal(await text(page, ".today-strip-said"), w.none);
    assert.equal(await text(page, ".today-group[data-g=advice] .today-text"), w.lead.replace(/^Sam[，,] ?(.)/, (_, letter) => letter.toUpperCase()), "the greeting has said the name");
    assert.equal(await text(page, ".today-act"), w.offer);
    // What finished, by name: three, and the rest where they are asked for. Letters all read take no place.
    const done = page.locator(".today-group[data-g=zirma] .today-text b");
    assert.deepEqual(await done.allTextContents(), [...w.done.slice(0, 3), w.more]);
    await page.getByText(w.more, { exact: true }).click();
    assert.deepEqual(await done.allTextContents(), w.done);
    assert.equal(await page.locator(".today-group[data-g=mail]").count(), 0);
    // A day gone by is not in the colour of now.
    assert.equal(await page.locator(".today-group[data-g=todos] .today-row").nth(1).locator(".today-when").evaluate((el) => getComputedStyle(el).color), await page.locator(".today-hi").evaluate((el) => getComputedStyle(el).color));
    await page.close();

    // One of its choices answers it, as does what is typed in the line under the page.
    for (const [how, width] of [["choice", 1048], ["words", 1048], ["choice", 390], ["words", 390]]) {
      const asked = await open(`answer-${how}-${width}`, { width, height: 844, asks: true });
      const sent = asked.waitForRequest((request) => /\/api\/runs\/q\/respond$/.test(new URL(request.url()).pathname));
      if (how === "choice") await asked.getByRole("button", { name: w.options[0], exact: true }).click();
      else {
        await asked.getByRole("button", { name: w.own, exact: true }).click();
        const field = asked.locator(".ask-form textarea, .ask-form input[type=text]").first();
        await field.waitFor();
        await asked.waitForFunction(() => document.activeElement?.closest(".ask-form"));
        await asked.keyboard.type(w.said);
        // The bar grows out of its bubble on a phone: seen once it is still.
        await asked.waitForFunction(() => document.getAnimations().every((one) => one.playState !== "running" || one.effect?.getTiming().iterations === Infinity));
        if (process.env.SHOTS) await asked.screenshot({ path: join(process.env.SHOTS, `today-day-${locale}-typing-${width}.png`) });
        await asked.locator(".ask-form button[type=submit]").first().click();
      }
      const body = (await sent).postDataJSON();
      assert.deepEqual([body.requestId, body.answer], ["rq", how === "choice" ? w.options[0] : w.said], `${how}, ${width}px`);
      await asked.close();
    }
    // Pressed, a choice stays while the rest step back; refused, it says so on the sheet, under the buttons, and can be
    // pressed again.
    const refused = await open("refused", { width: 1048, height: 757, asks: true });
    let answer;
    await refused.route("**/api/runs/q/respond", (route) => new Promise((done) => { answer = () => done(route.fulfill({ status: 500, json: { error: "no" } })); }));
    const [first, second] = w.options.map((name) => refused.getByRole("button", { name, exact: true }));
    await first.click();
    await refused.locator(".today-btn[data-chosen]").waitFor();
    assert.deepEqual([await first.getAttribute("data-chosen"), await second.isDisabled()], ["true", true]);
    answer();
    const problem = refused.locator(".today-head .today-problem");
    await problem.waitFor();
    assert.ok((await problem.boundingBox()).y >= (await first.boundingBox()).y + (await first.boundingBox()).height, "under the buttons");
    assert.equal(await refused.locator(".today-said").count(), 0, "and nowhere else");
    assert.ok(await second.isEnabled());
    await refused.close();
    // A permission is not given from the headline: the command is seen in the card first.
    const allow = await open("permission", { width: 1048, height: 757, asks: "permission" });
    assert.equal(await text(allow, ".today-next"), w.command);
    assert.equal(await text(allow, ".today-reason"), "npm test", "which command it is, under a question that only says \"this\"");
    await allow.locator(".today-head .today-way").getByRole("button", { name: w.answer, exact: true }).click();
    await allow.getByRole("dialog").getByText("npm test").waitFor();
    await allow.close();

    // Nothing waits: the next thing leads, the strip is the hours alone, and its way in is on its row alone.
    const free = await open("next", { width: 1440, height: 900, asks: false, dark: true });
    assert.equal(await text(free, ".today-next"), w.next, "hours off is not counted down");
    assert.equal(await free.locator(".today-strip-said").count(), 0, "what is still to come has its row right under the strip");
    const [hours, sheetWords] = [await box(free, ".today-strip-bar"), await box(free, ".today-lede-top")];
    assert.ok(Math.abs(hours.x - sheetWords.x) < 1 && Math.abs(hours.width - sheetWords.width) < 1, `the hours alone run from edge to edge: ${JSON.stringify({ hours, sheetWords })}`);
    assert.equal(await free.locator(".today-head .today-btn").count(), 0);
    await free.close();

    // Minutes before a meeting its way in is on the sheet, so its row does not have it again.
    const soon = await open("soon", { width: 1048, height: 757, asks: false, hour: 13, minute: 52 });
    assert.equal(await soon.locator('.today a[href="https://meet.example.com/x"]').count(), 1);
    assert.equal(await soon.locator('.today-head a[href="https://meet.example.com/x"]').count(), 1);
    await soon.close();

    // Evening: the strip is tomorrow's, and what is over today stands under the rest.
    const evening = await open("evening", { width: 1048, height: 757, asks: false, hour: 21 });
    assert.equal(await text(evening, ".today-next"), w.first);
    assert.equal(await text(evening, ".today-strip-said"), w.tomorrow);
    assert.equal(await evening.locator(".today-strip-block").count(), 2);
    assert.equal(await evening.locator(".today-strip-now").count(), 0);
    assert.ok((await box(evening, ".today-group[data-g=day]")).y > (await box(evening, ".today-group[data-g=tomorrow]")).y, "what is over comes last");
    await evening.close();

    // Narrower: one column, the strip still under the sheet; a phone has the sentence alone.
    for (const [width, height] of [[760, 800], [390, 844], [320, 700]]) {
      const narrow = await open(String(width), { width, height, asks: true, dark: width === 390 });
      const bar = narrow.locator(".today-strip");
      assert.equal(await bar.isVisible(), width === 760, `${width}px`);
      if (width === 760) {
        const [sheet, strip, first] = [await box(narrow, ".today-head"), await bar.boundingBox(), await box(narrow, ".today-group")];
        assert.ok(strip.y >= sheet.y + sheet.height && strip.y + strip.height <= first.y, `between the sheet and the first group: ${JSON.stringify({ sheet, strip, first })}`);
      }
      await narrow.locator(".today").evaluate((el) => { el.scrollTop = el.scrollHeight; });
      assert.deepEqual(await untidy(narrow), [], `${width}px, at the foot`);
      await narrow.close();
      const late = await open(`${width}-evening`, { width, height, asks: false, hour: 21 });
      assert.ok((await box(late, ".today-group[data-g=day]")).y > (await box(late, ".today-group[data-g=tomorrow]")).y, `${width}px: what is over comes last`);
      await late.close();
    }
  });
}
