/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/mail-places.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). Mail is in the 事务 group with
 * Calendar and Todos, so like them it keeps the app sidebar's page list, and its places are buttons above the list
 * (workspace-architecture.md §6, a page's own sidebar). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const at = (minutes) => new Date(Date.UTC(2026, 10, 24, 10, 0) - minutes * 60_000).toISOString();
const message = (id, from, subject, minutes, extra = {}) => ({
  id, account: "me@example.com", threadId: id, from, fromEmail: `${id}@example.com`, subject, snippet: `About ${subject.toLowerCase()}`,
  receivedAt: at(minutes), unread: false, important: false, starred: false, inInbox: true, category: "primary", link: "https://mail.example.com/", ...extra,
});

for (const locale of ["en", "zh"]) {
  test(`Mail: the places are in the page and the sidebar keeps the pages (${locale})`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(5000);
    const state = {
      protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [],
      settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [],
      views: { calendar: [{ id: "week", title: "Calendar" }], todo: [{ id: "list", title: "Todos" }], mail: [{ id: "inbox", title: "Mail" }] },
      modules: {
        calendar: { today: "2026-11-24", from: "2026-11-01", to: "2026-12-31", events: [], pending: [], sources: [] },
        todo: { today: "2026-11-24", todos: [] },
        mail: {
          messages: [
            message("m1", "Ada Example", "Code discussion on Thursday", 30, { unread: true }),
            message("m2", "Health Office", "Your records are complete", 90, { important: true }),
            message("m3", "Sam Sample", "Lunch next week?", 200, { unread: true, starred: true }),
          ],
          sources: [{ account: "me@example.com", syncedAt: at(1), error: null, reconnect: false, canRead: true, canSend: true, canModify: true }],
          sent: [],
        },
      },
    };
    await withoutNode(page, state);
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mail-places-${name}-${locale}.png` }); };

    await page.goto("https://zirma.test/#p=mail.inbox");
    const places = page.locator(".mail .mail-filters button");
    await places.first().waitFor();
    // The five places, a new letter and the category are all in the page; the sidebar is not taken over.
    assert.equal(await places.count(), 5);
    assert.equal(await page.locator(".mail .mail-new").count(), 1);
    assert.equal(await page.locator(".mail-category").count(), 1);
    assert.equal(await page.locator(".side-host nav.st-list").count(), 0, "the sidebar has no mail places");
    assert.equal(await page.locator(".side-back").count(), 0, "no ‹ back row: the page list stays");
    assert.equal(await places.locator('xpath=self::*[@aria-pressed="true"]').count(), 1);
    assert.equal(await page.locator(".mail-list .mail-row").count(), 3);
    await shot("inbox");

    // A place filters the list; its count is what it shows.
    await places.nth(1).click();
    await page.waitForFunction(() => document.querySelectorAll(".mail-list .mail-row").length === 2);
    assert.equal(await places.nth(1).getAttribute("aria-pressed"), "true");
    assert.equal((await places.nth(1).locator(".count").innerText()).trim(), "2");

    // No text overlaps in the page's top rows, wide or narrow.
    const overlaps = () => page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".mail-toolbar .source-bar > :is(span:not(.mail-category), button), .mail-compose, .mail-new, .mail-filters button, .mail-category-pick")]
        .map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
      let hits = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
      }
      return hits;
    });
    assert.equal(await overlaps(), 0);

    if (process.env.SHOTS) {
      await page.emulateMedia({ colorScheme: "dark" });
      await shot("dark");
      await page.emulateMedia({ colorScheme: "light" });
    }

    // A narrow window that still has the sidebar.
    await page.setViewportSize({ width: 900, height: 800 });
    await places.first().waitFor();
    assert.equal(await overlaps(), 0);
    await shot("narrow");
  });
}
