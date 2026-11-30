/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/automation-carry.e2e.mjs
 * (UI_DIST=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). An automation's form has, under
 * 「更多」, whether each firing starts fresh or goes on from the last result (docs/design/automations.md §4); it is
 * off unless chosen, opens the section when a rule has it on, and saves as `continueLast`. Checked in both
 * languages, wide, at a narrow window and on a phone, for text on top of other text. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const now = Date.now();
const iso = (minutes) => new Date(now + minutes * 60_000).toISOString();

for (const locale of ["en", "zh"]) {
  test(`Automations: each run starts fresh or goes on from the last result (${locale})`, async (t) => {
    const zh = locale === "zh";
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const automation = (id, name, goal, extra = {}) => ({
      id, name, template: null, layout: "text", keep: "all", notify: "always", k: "green", goal, instruction: goal, continueLast: false,
      schedule: { at: "07:30", days: [1, 2, 3, 4, 5, 6, 7] }, enabled: true, conversationId: `c-${id}`, lastSlot: iso(-600), lastRunId: null,
      createdAt: iso(-9000), updatedAt: iso(-9000), nextAt: iso(700), lastRun: null, ...extra,
    });
    const state = {
      protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [], settings: { locale, pages: { order: [] } }, runs: [], notices: [],
      automations: [
        automation("a1", zh ? "早报" : "Morning brief", zh ? "写今天的早报。" : "Write today's morning brief."),
        automation("a2", zh ? "和上周比，待办有什么变化" : "How my todos changed since last week", zh ? "看看待办和上一次比有什么变化。" : "Say how my todos changed since last time.", { continueLast: true }),
      ],
      views: { calendar: [{ id: "week", title: "Calendar" }], todo: [{ id: "list", title: "Todos" }] },
      modules: { calendar: { today: "2026-11-29", from: "2026-11-01", to: "2026-12-31", events: [], pending: [], sources: [] }, todo: { today: "2026-11-29", todos: [] } },
    };
    const saved = [];
    const dist = process.env.UI_DIST ? pathToFileURL(`${process.env.UI_DIST.replace(/\/$/, "")}/`) : new URL("../../ui/dist/", import.meta.url);
    const open = async (options) => {
      const page = await browser.newPage(options);
      page.setDefaultTimeout(5000);
      await page.route("**/*", async (route) => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        if (pathname === "/api/state") return route.fulfill({ json: state });
        if (pathname === "/api/remote") return route.fulfill({ json: { local: true } });
        if (pathname === "/api/device/web-lock") return route.fulfill({ json: { enabled: false, locked: false, expiresAt: null } });
        if (pathname === "/api/events") return route.fulfill({ status: 204 });
        if (/^\/api\/automations\/\w+\/runs$/.test(pathname)) return route.fulfill({ json: { runs: [], nextCursor: null } });
        const one = /^\/api\/automations\/(\w+)$/.exec(pathname);
        if (one && request.method() === "POST") {
          const { patch } = request.postDataJSON();
          saved.push(patch);
          return route.fulfill({ json: { ...state.automations.find((rule) => rule.id === one[1]), ...patch } });
        }
        if (pathname.startsWith("/api/")) return route.fulfill({ json: {} });
        return route.fulfill({ path: fileURLToPath(new URL(pathname.slice(1) || "index.html", dist)) });
      });
      await page.goto("https://zirma.test/#p=core.automations");
      return page;
    };
    const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/automation-carry-${name}-${locale}.png`, fullPage: true }); };
    /** Text boxes on top of each other, and anything reaching past the window's right edge. */
    const untidy = (page) => page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".auto-form .field > span, .auto-form .day-pick, .auto-more > summary, .auto-form-actions button")]
        .map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
      let overlaps = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
      }
      const wide = [...document.querySelectorAll(".automations *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length;
      return { overlaps, wide };
    });
    const carry = (page) => page.getByRole("radiogroup", { name: zh ? "每一期" : "Each run" });
    const fresh = zh ? "从头开始" : "Starts fresh", last = zh ? "接着上一期的结果" : "Goes on from the last result";
    const edit = async (page, row) => {
      await page.locator(".au-row").nth(row).click();
      await page.locator(".auto-head").waitFor();
      await page.getByRole("button", { name: zh ? "改" : "Edit", exact: true }).click();
      await page.locator(".auto-form").waitFor();
    };

    for (const viewport of [{ width: 1280, height: 900 }, { width: 900, height: 900 }]) {
      const page = await open({ viewport });
      await page.locator(".au-row").first().waitFor();
      // A rule that starts fresh: the section stays shut, and it says so once opened.
      await edit(page, 0);
      assert.equal(await page.locator(".auto-more[open]").count(), 0);
      await page.locator(".auto-more > summary").click();
      assert.equal(await carry(page).getByRole("radio", { name: fresh }).getAttribute("aria-checked"), "true");
      assert.deepEqual(await untidy(page), { overlaps: 0, wide: 0 });
      await shot(page, `fresh-${viewport.width}`);
      await carry(page).getByRole("radio", { name: last }).click();
      await page.getByRole("button", { name: zh ? "保存" : "Save" }).click();
      await page.locator(".auto-head").waitFor();
      assert.equal(saved.at(-1).continueLast, true, "saved as the rule's option");
      // A rule that goes on: the section opens by itself, showing it.
      await edit(page, 1);
      assert.equal(await page.locator(".auto-more[open]").count(), 1);
      assert.equal(await carry(page).getByRole("radio", { name: last }).getAttribute("aria-checked"), "true");
      assert.deepEqual(await untidy(page), { overlaps: 0, wide: 0 });
      await shot(page, `last-${viewport.width}`);
      await page.close();
    }

    // A phone: the form at its narrowest.
    const page = await open({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    await page.locator(".automations > .au-list .au-row").first().waitFor();
    await page.locator(".au-row").nth(1).tap();
    await page.locator(".auto-head").waitFor();
    await page.getByRole("button", { name: zh ? "改" : "Edit", exact: true }).tap();
    await page.locator(".auto-more[open]").waitFor();
    assert.equal(await carry(page).getByRole("radio", { name: last }).getAttribute("aria-checked"), "true");
    assert.deepEqual(await untidy(page), { overlaps: 0, wide: 0 });
    await shot(page, "phone");
    await page.close();
  });
}
