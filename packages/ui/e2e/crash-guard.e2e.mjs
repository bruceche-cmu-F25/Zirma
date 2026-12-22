/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/crash-guard.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). A page that fails to draw says
 * so in the page, with its error and a way to load again, while the sidebar still works and another page opens;
 * a window that fails to draw says so instead of going blank (shell/Crash.tsx). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";


/** A home node that answers with `state`; everything else under /api/ is empty. */
async function serve(page, state) {
  await withoutNode(page, state);
}

const stateFor = (locale, todo, sources = []) => ({
  protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [],
  settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [],
  views: { calendar: [{ id: "week", title: "Calendar" }], todo: [{ id: "list", title: "Todos" }] },
  modules: { calendar: { today: "2026-11-27", from: "2026-11-01", to: "2026-12-31", events: [], pending: [], sources }, todo },
});

/** Text boxes inside `selector` that overlap one another. */
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(`${selector} p, ${selector} pre, ${selector} button`)].map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
  let hits = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
  }
  return hits;
}, selector);

for (const locale of ["en", "zh"]) {
  test(`a page that fails to draw stays inside the page (${locale})`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(5000);
    const zh = locale === "zh";
    // The todo page's snapshot is broken: its list is not a list. The calendar is connected, so it follows the todos
    // typed under it (one-line.md 2.8), and still draws.
    await serve(page, stateFor(locale, { today: "2026-11-27", todos: { broken: true } }, [{ account: "me@example.com", syncedAt: "2026-11-27T08:00:00Z", error: null, reconnect: false, canWrite: true, calendars: [] }]));

    await page.goto("https://zirma.test/#p=todo.list");
    const crash = page.locator(".page-body .crash");
    await crash.waitFor();
    assert.equal(await crash.locator(".empty-title").innerText(), zh ? "这一页出错了" : "This page hit an error");
    assert.ok((await crash.locator(".crash-detail").innerText()).length > 0, "the error's message is shown");
    assert.equal(await crash.getByRole("button", { name: zh ? "重新载入" : "Reload" }).count(), 1);
    assert.equal(await page.locator(".side-nav").count(), 1, "the sidebar is still there");
    assert.equal(await overlaps(page, ".page-body .crash"), 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/crash-page-${locale}.png` });

    // Another page draws: the guard tries again when the page changes.
    await page.locator('.side-nav [data-page="calendar.week"]').click();
    await page.waitForFunction(() => location.hash.includes("p=calendar.week"));
    await crash.waitFor({ state: "detached" });

    // Narrow: the message wraps inside the page.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("https://zirma.test/#p=todo.list");
    await crash.waitFor();
    // A browser tells a page its window changed size only at its next frame (resize and media-query events), so
    // measured before that, the page is still the wide window's at the new width; it is never drawn that way. Measure
    // what is drawn: after two frames, the first of which delivers the change.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(wide, false, "nothing runs off the side");
    assert.equal(await overlaps(page, ".page-body .crash"), 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/crash-page-narrow-${locale}.png` });
  });

  test(`a window that fails to draw says so instead of going blank (${locale})`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: locale === "zh" ? "zh-CN" : "en-US" });
    page.setDefaultTimeout(5000);
    const zh = locale === "zh";
    // The whole state is broken: no list of conversations at all.
    await serve(page, { ...stateFor(locale, { today: "2026-11-27", todos: [] }), conversations: { broken: true } });

    await page.goto("https://zirma.test/#p=todo.list");
    const crash = page.locator("main.boot.crash");
    await crash.waitFor();
    assert.equal(await crash.locator(".crash-title").innerText(), zh ? "Zirma 出错了" : "Zirma hit an error");
    assert.ok((await crash.locator(".crash-detail").innerText()).length > 0);
    assert.equal(await crash.getByRole("button", { name: zh ? "重新载入" : "Reload" }).count(), 1);
    assert.equal(await overlaps(page, "main.boot.crash"), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/crash-window-${locale}.png` });
  });
}
