/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/mail-unread.e2e.mjs
 * (UI_DIST=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). Opening a letter in Unread marks it
 * read, and its row stays in the list until the view changes or the page is left. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const at = (minutes) => new Date(Date.UTC(2026, 10, 24, 10, 0) - minutes * 60_000).toISOString();
const message = (id, from, subject, minutes, extra = {}) => ({
  id, account: "me@example.com", threadId: id, from, fromEmail: `${id}@example.com`, subject, snippet: `About ${subject.toLowerCase()}`,
  receivedAt: at(minutes), unread: true, important: false, starred: false, inInbox: true, category: "primary", link: "https://mail.example.com/", ...extra,
});

for (const [locale, width] of [["en", 1280], ["zh", 760]]) {
  test(`Mail: a letter opened in Unread keeps its row until the view is left (${locale}, ${width}px)`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(5000);
    const messages = [
      message("m1", "Ada Example", "Code discussion on Thursday", 30),
      message("m2", "Sam Sample", "Lunch next week?", 90),
      message("m3", "Health Office", "Your records are complete", 200, { unread: false }),
    ];
    const state = () => ({
      protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [],
      settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [],
      views: { calendar: [{ id: "week", title: "Calendar" }], todo: [{ id: "list", title: "Todos" }], mail: [{ id: "inbox", title: "Mail" }] },
      modules: {
        calendar: { today: "2026-11-24", from: "2026-11-01", to: "2026-12-31", events: [], pending: [], sources: [] },
        todo: { today: "2026-11-24", todos: [] },
        mail: {
          messages: messages.map((one) => ({ ...one })),
          sources: [{ account: "me@example.com", syncedAt: at(1), error: null, reconnect: false, canRead: true, canSend: true, canModify: true }],
          sent: [],
        },
      },
    });
    const marked = [];
    const dist = process.env.UI_DIST ? pathToFileURL(`${process.env.UI_DIST.replace(/\/$/, "")}/`) : new URL("../../ui/dist/", import.meta.url);
    await page.route("**/*", async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname === "/api/state") return route.fulfill({ json: state() });
      if (pathname === "/api/remote") return route.fulfill({ json: { local: true } });
      if (pathname === "/api/device/web-lock") return route.fulfill({ json: { enabled: false, locked: false, expiresAt: null } });
      // A stream that ends at once and is opened again soon: each opening has the app read the state again.
      if (pathname === "/api/events") return route.fulfill({ status: 200, contentType: "text/event-stream", body: "retry: 300\n\n" });
      if (pathname === "/api/queries/mail.message") {
        const { input } = request.postDataJSON();
        const one = messages.find((each) => each.id === input.id);
        return route.fulfill({ json: { result: { ...one, to: "me@example.com", body: `Hello, ${one.subject}.`, attachments: [], bodyIncomplete: false } } });
      }
      if (pathname === "/api/ops/mail.mark_read") {
        const { input } = request.postDataJSON();
        marked.push(input.id);
        messages.find((each) => each.id === input.id).unread = false;
        return route.fulfill({ json: { result: {} } });
      }
      if (pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      return route.fulfill({ path: fileURLToPath(new URL(pathname.slice(1) || "index.html", dist)) });
    });
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mail-unread-${name}-${locale}.png` }); };
    const rows = page.locator(".mail-list .mail-row");
    const unreadView = async () => {
      const side = page.locator(".side-host nav.st-list .st-node");
      if (await side.count()) await side.nth(2).click();
      else await page.locator(".mail .mail-filters button").nth(1).click();
    };

    await page.goto("https://zirma.test/#p=mail.inbox");
    await rows.first().waitFor();
    await unreadView();
    await page.waitForFunction(() => document.querySelectorAll(".mail-list .mail-row").length === 2);

    // A narrow page shows the letter in place of the list: back to the list.
    const back = async () => { if (await page.locator(".mail-back").isVisible()) await page.locator(".mail-back").click(); };
    const unreadCount = () => page.locator('.side-host .st-node[aria-current="true"] .st-count, .mail-filters button[aria-pressed="true"] .count').innerText();

    // Open the first: it is marked read, the count drops, and the row stays where it was.
    await rows.first().click();
    await page.waitForFunction(() => document.querySelector(".mail-list .mail-row")?.dataset.unread === undefined);
    assert.deepEqual(marked, ["m1"]);
    await shot("reading");
    await back();
    await rows.first().waitFor();
    assert.equal(await rows.count(), 2, "the opened letter keeps its row");
    assert.equal((await unreadCount()).trim(), "1", "the count is the letters still unread");
    await shot("opened");

    // Opening the next keeps both.
    await rows.nth(1).click();
    await page.waitForFunction(() => !document.querySelector(".mail-list .mail-row[data-unread]"));
    await back();
    await rows.first().waitFor();
    assert.equal(await rows.count(), 2);

    // Leaving the view and coming back: they are gone.
    const inbox = page.locator(".side-host nav.st-list .st-node");
    if (await inbox.count()) await inbox.nth(1).click();
    else await page.locator(".mail .mail-filters button").nth(0).click();
    await page.waitForFunction(() => document.querySelectorAll(".mail-list .mail-row").length === 3);
    await unreadView();
    await page.waitForFunction(() => document.querySelectorAll(".mail-list .mail-row").length === 0);
    await shot("left");
  });
}
