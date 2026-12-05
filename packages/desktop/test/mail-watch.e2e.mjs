/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/mail-watch.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). "Remind me when they write"
 * stands with the other buttons on an open mail, drawn as they are, whether or not the sender is watched. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const message = {
  id: "m1", account: "me@example.com", threadId: "m1", from: "Leo Example", fromEmail: "leo@example.com", subject: "Contract, second version",
  snippet: "Clause 4", receivedAt: new Date(Date.UTC(2026, 11, 4, 9)).toISOString(), unread: false, important: false, starred: false,
  inInbox: true, category: "primary", link: "https://mail.example.com/",
};

for (const locale of ["en", "zh"]) {
  for (const width of [1280, 390]) {
    for (const watching of [false, true]) {
      test(`Mail watch button looks like its neighbours (${locale}, ${width}px, ${watching ? "watching" : "not watching"})`, async (t) => {
        const browser = await chrome(t);
        const page = await browser.newPage({ viewport: { width, height: 820 } });
        page.setDefaultTimeout(5000);
        await withoutNode(page, {
          protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [],
          settings: { locale, pages: { order: [] }, reminders: { mail: { senders: watching ? ["leo@example.com"] : [] } } },
          automations: [], runs: [], notices: [], views: { mail: [{ id: "inbox", title: "Mail" }] },
          modules: { mail: { messages: [message], sent: [], sources: [{ account: "me@example.com", syncedAt: message.receivedAt, error: null, reconnect: false, canRead: true, canSend: true, canModify: true }] } },
        });
        await page.route("**/api/queries/mail.message", (route) => route.fulfill({ json: { result: { ...message, to: "me@example.com", body: "Clause 4 needs another pass.", attachments: [], bodyIncomplete: false } } }));
        await page.goto("https://zirma.test/#p=mail.inbox");
        await page.locator(".mail-list .mail-row").first().click();
        const watch = page.locator(".mail-read .mail-watch");
        await watch.waitFor();

        assert.equal(await watch.getAttribute("aria-pressed"), String(watching));
        assert.equal((await watch.innerText()).trim(), {
          en: watching ? "You'll be reminded" : "Remind me when they write", zh: watching ? "来信会提醒" : "来信提醒我",
        }[locale]);
        assert.equal(await watch.locator("svg").count(), 1, "a bell, as the others have their icons");
        const looks = (locator) => locator.evaluate((el) => {
          const style = getComputedStyle(el), box = el.getBoundingClientRect();
          return { height: Math.round(box.height), radius: style.borderRadius, shadow: style.boxShadow, padding: style.paddingLeft };
        });
        assert.deepEqual(await looks(watch), await looks(page.locator(".mail-read .mail-message-action").first()), "drawn as the star and archive buttons are");
        const overlaps = await page.evaluate(() => {
          const boxes = [...document.querySelectorAll(".mail-read .mail-message-actions > *")].map((el) => el.getBoundingClientRect());
          let hits = 0;
          for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i], b = boxes[j];
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
          }
          return hits + (document.documentElement.scrollWidth > window.innerWidth ? 100 : 0);
        });
        assert.equal(overlaps, 0);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mail-watch-${watching ? "on" : "off"}-${locale}-${width}.png` });
      });
    }
  }
}
