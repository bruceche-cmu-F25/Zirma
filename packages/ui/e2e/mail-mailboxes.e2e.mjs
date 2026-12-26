/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/mail-mailboxes.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). More than one mailbox
 * (docs/design/mail-accounts.md §4.1, §4.6): each row says whose it is, one mailbox can be looked at alone, the source
 * row names the one that cannot be read, Settings names the accounts and marks where new mail goes from, and the
 * calendar's groups go by the same names. With one mailbox none of it is there. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const SCHOOL = "ana@school.example", HOME = "ana@gmail.com";
const at = (minutes) => new Date(Date.UTC(2026, 10, 24, 10, 0) - minutes * 60_000).toISOString();
const message = (id, account, from, subject, minutes, extra = {}) => ({
  id, account, threadId: id, from, fromEmail: `${id}@example.com`, subject, snippet: `About ${subject.toLowerCase()}`,
  receivedAt: at(minutes), unread: false, important: false, starred: false, inInbox: true, category: "primary", link: "https://mail.example.com/", ...extra,
});
const source = (account, name, extra = {}) => ({ account, name, syncedAt: at(1), error: null, reconnect: false, canRead: true, canSend: true, canModify: true, ...extra });
const calendars = (account, name, title) => ({ account, name, syncedAt: at(1), error: null, reconnect: false, canWrite: true, calendars: [{ id: account, name: account, k: "blue", writable: true, varied: true }, { id: `${account}-2`, name: title, k: "green", writable: false, varied: false }] });

/** The home node's state with these mail sources; `mailboxes` is the setting. */
const stateWith = (locale, sources, mailboxes = { names: {}, defaultFrom: null }) => ({
  protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [],
  settings: { locale, pages: { order: [] }, mailboxes }, automations: [], runs: [], notices: [],
  views: { calendar: [{ id: "week", title: "Calendar" }], todo: [{ id: "list", title: "Todos" }], mail: [{ id: "inbox", title: "Mail" }] },
  modules: {
    calendar: { today: "2026-11-24", from: "2026-11-01", to: "2026-12-31", events: [], pending: [], sources: sources.map((one) => calendars(one.account, one.name, "Holidays")) },
    todo: { today: "2026-11-24", todos: [] },
    mail: {
      messages: [
        message("m1", SCHOOL, "Ada Example With A Rather Long Name Indeed", "Code discussion on Thursday", 30, { unread: true }),
        message("m2", HOME, "Health Office", "Your records are complete", 90),
        message("m3", SCHOOL, "Sam Sample", "Lunch next week?", 200, { unread: true }),
      ].filter((one) => sources.some((from) => from.account === one.account)),
      sources, sent: [], defaultFrom: sources.find((one) => one.account === mailboxes.defaultFrom)?.account ?? sources[0]?.account ?? null,
    },
  },
});

/** How many pairs of the page's words lie over each other. */
const overlaps = (page, selector) => page.evaluate((query) => {
  const boxes = [...document.querySelectorAll(query)].map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
  let hits = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
  }
  return hits;
}, selector);
const TOP = ".mail-toolbar .source-bar > :is(span:not(.mail-picks), a, button), .mail-compose, .mail-new, .mail-filters button, .mail-category-pick";
const ROW = ".mail-row .mail-who, .mail-row .mail-box, .mail-row time, .mail-row .mail-subject";

for (const locale of ["en", "zh"]) {
  const words = locale === "zh"
    ? { school: "学校", all: "全部", broken: "学校 读不到：quota", reconnect: "gmail、学校 要重新连接" }
    : { school: "School", all: "All", broken: "Can't read School: quota", reconnect: "gmail, School need reconnecting" };
  const two = [source(HOME, "gmail"), source(SCHOOL, words.school)];
  const named = { names: { [SCHOOL]: words.school }, defaultFrom: SCHOOL };

  test(`Mail: two mailboxes are told apart, and one can be looked at alone (${locale})`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(5000);
    let sources = two;
    await withoutNode(page, () => stateWith(locale, sources, named));
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mail-mailboxes-${name}-${locale}.png` }); };

    await page.goto("https://zirma.test/#p=mail.inbox");
    const rows = page.locator(".mail-list .mail-row");
    await rows.first().waitFor();
    // Every row says which mailbox it is in, by the mailbox's name.
    assert.deepEqual(await page.locator(".mail-row .mail-box").allInnerTexts(), [words.school, "gmail", words.school]);
    assert.equal(await overlaps(page, TOP), 0);
    assert.equal(await overlaps(page, ROW), 0);
    await shot("all");

    // One mailbox alone: its rows only, the counts follow, and the rows stop saying what they all share.
    const pick = page.locator(".mail-mailbox .mail-category-pick");
    assert.match(await pick.textContent(), new RegExp(words.all));
    await pick.click();
    await page.locator('[role="option"]', { hasText: words.school }).click();
    await page.waitForFunction(() => document.querySelectorAll(".mail-list .mail-row").length === 2);
    assert.equal(await page.locator(".mail-row .mail-box").count(), 0);
    assert.equal((await page.locator(".mail-filters button .count").first().textContent()).trim(), "2");
    assert.match(await pick.textContent(), new RegExp(words.school));
    assert.equal(await overlaps(page, TOP), 0);
    await shot("one");

    // A narrow window that still has the sidebar: nothing lies over anything.
    await pick.click();
    await page.locator('[role="option"]', { hasText: words.all }).click();
    await page.setViewportSize({ width: 900, height: 800 });
    await rows.nth(2).waitFor();
    assert.equal(await overlaps(page, TOP), 0);
    assert.equal(await overlaps(page, ROW), 0);
    await shot("narrow");

    // A new letter starts from the default sender, not the first by the alphabet.
    await page.locator(".mail-new").click();
    await page.locator(".mail-sender-pick", { hasText: SCHOOL }).waitFor();
    await page.setViewportSize({ width: 1280, height: 800 });

    // A mailbox that cannot be read is named; two that need connecting again are both named.
    sources = [source(HOME, "gmail"), source(SCHOOL, words.school, { error: "quota" })];
    await page.reload();
    await page.locator(".source-bar[data-problem]", { hasText: words.broken }).waitFor();
    assert.equal(await overlaps(page, TOP), 0);
    await shot("broken");
    sources = two.map((one) => ({ ...one, error: "gone", reconnect: true }));
    await page.reload();
    await page.locator(".source-bar[data-problem]", { hasText: words.reconnect }).waitFor();
    await page.setViewportSize({ width: 900, height: 800 });
    assert.equal(await overlaps(page, TOP), 0);
    await shot("reconnect");

    // One mailbox: the page is as it was, with no tag and nothing to choose.
    sources = [source(HOME, "gmail")];
    await page.reload();
    await rows.first().waitFor();
    assert.equal(await page.locator(".mail-row .mail-box").count(), 0);
    assert.equal(await page.locator(".mail-mailbox").count(), 0);
    assert.equal(await page.locator(".mail-category").count(), 1);
  });

  test(`Mail on a phone: the mailbox is chosen behind "more", and the toolbar stays one row (${locale})`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(5000);
    await withoutNode(page, stateWith(locale, two, named));
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mail-mailboxes-phone-${name}-${locale}.png` }); };

    await page.goto("https://zirma.test/#p=mail.inbox");
    await page.locator(".mail-list .mail-row").first().waitFor();
    const controls = page.locator(".mail-phone-row > *");
    const tops = await controls.evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)));
    assert.ok(Math.max(...tops) - Math.min(...tops) <= 2, `one row: ${tops}`);
    assert.equal(await page.locator(".mail-row .mail-box").count(), 3);
    assert.equal(await overlaps(page, ROW), 0);
    assert.equal(await overlaps(page, ".mail-phone-row > *"), 0);
    await shot("all");

    const more = page.locator(".mail-phone-row > button").last();
    await more.click();
    const boxes = page.locator(".mail-phone-boxes button");
    await boxes.first().waitFor();
    assert.deepEqual((await boxes.allInnerTexts()).map((text) => text.trim()), [words.all, "gmail", words.school]);
    assert.equal(await boxes.first().getAttribute("aria-pressed"), "true");
    await shot("more");
    await boxes.nth(2).click();
    await page.waitForFunction(() => document.querySelectorAll(".mail-list .mail-row").length === 2);
    assert.equal(await page.locator(".mail-phone-actions:popover-open").count(), 0, "choosing closes the card");
    assert.equal(await page.locator(".mail-row .mail-box").count(), 0);
    assert.equal(await more.getAttribute("data-narrowed"), "true");
    assert.match(await more.getAttribute("aria-label"), new RegExp(words.school));
    await shot("one");
  });

  test(`Settings and Calendar: accounts go by their names, and one is where new mail goes from (${locale})`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(5000);
    let mailboxes = named;
    const account = (email, capabilities) => ({ email, capabilities, connectedAt: at(5000) });
    let accounts = [account(HOME, ["calRead", "mailRead", "mailSend"]), account(SCHOOL, ["calRead", "mailRead", "mailSend"])];
    await withoutNode(page, () => stateWith(locale, two, mailboxes));
    const sent = [];
    await page.route("**/api/connections", (route) => route.fulfill({ json: { google: { client: { configured: true, source: "file" }, accounts } } }));
    await page.route("**/api/settings", (route) => {
      const { patch } = route.request().postDataJSON();
      sent.push(patch);
      mailboxes = { ...mailboxes, ...patch.mailboxes };
      return route.fulfill({ json: { locale, mailboxes } });
    });
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mail-mailboxes-${name}-${locale}.png`, fullPage: true }); };

    await page.goto("https://zirma.test/#p=core.settings");
    await page.locator("#set-tab-accounts").click();
    const names = page.locator(".set-account-name");
    await names.nth(1).waitFor();
    // The name given shows; the other field hints at the name worked out from the address.
    assert.equal(await names.nth(1).inputValue(), words.school);
    assert.equal(await names.nth(0).inputValue(), "");
    assert.equal(await names.nth(0).getAttribute("placeholder"), "gmail");
    const marks = page.locator(".set-account-called .chip");
    assert.deepEqual(await marks.evaluateAll((all) => all.map((el) => el.getAttribute("aria-pressed"))), ["false", "true"]);
    assert.equal(await overlaps(page, ".set-account-called > .set-name, .set-account-called > .set-note, .set-account-called .chip, .set-account-called input"), 0);
    await shot("settings");

    // A name is kept when the field is left; the other mailbox is made the default with a press.
    await names.nth(0).fill("Home");
    await names.nth(0).press("Enter");
    await marks.nth(0).click();
    await assert.doesNotReject(async () => { while (sent.length < 2) await page.waitForTimeout(50); });
    assert.deepEqual(sent, [{ mailboxes: { names: { [SCHOOL]: words.school, [HOME]: "Home" } } }, { mailboxes: { defaultFrom: HOME } }]);

    // The home node's next state has both (no node here tells the page of the change, so it is asked again).
    await page.reload();
    await page.locator("#set-tab-accounts").click();
    await names.nth(1).waitFor();
    assert.equal(await names.nth(0).inputValue(), "Home");
    assert.deepEqual(await marks.evaluateAll((all) => all.map((el) => el.getAttribute("aria-pressed"))), ["true", "false"]);

    await page.setViewportSize({ width: 520, height: 900 });
    assert.equal(await overlaps(page, ".set-account-called > .set-name, .set-account-called > .set-note, .set-account-called .chip, .set-account-called input"), 0);
    await shot("settings-narrow");
    await page.setViewportSize({ width: 1280, height: 800 });

    // One account: no name to give, nothing to mark.
    accounts = [accounts[0]];
    await page.reload();
    await page.locator("#set-tab-accounts").click();
    await page.locator(".set-row.sub .switch").first().waitFor();
    assert.equal(await page.locator(".set-account-called").count(), 0);

    // The calendar's groups go by the same names.
    await page.goto("https://zirma.test/#p=calendar.week");
    await page.locator(".cal-pick-btn").click();
    assert.deepEqual(await page.locator(".cal-card-label").allInnerTexts(), ["gmail", words.school]);
    await shot("calendar");
  });
}
