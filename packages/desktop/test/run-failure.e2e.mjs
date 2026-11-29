/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/run-failure.e2e.mjs
 * (UI_DIST=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). A turn whose model request the
 * provider turned away (429, quota) shows as failed, saying why in a line, not as an empty reply; wide and on a phone. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const at = new Date().toISOString();
const conversation = { id: "c1", title: "Fares", createdAt: at, updatedAt: at, archivedAt: null, model: null, thinking: null, busy: 0, attention: 0, lastGoal: "", projectId: null, mode: null, base: null };
const run = (goal) => ({
  id: "r1", requestId: "r1", conversationId: "c1", goal, profile: "chat", state: "failed", createdAt: at, updatedAt: at, attempt: 1,
  leaseOwner: null, leaseUntil: null, cancelRequested: false, outcome: { error: "rate_limited", receipts: [] }, request: null, context: null, automationId: null,
});

for (const locale of ["en", "zh"]) {
  test(`Chats: a turn the model's provider turned away says so (${locale})`, async (t) => {
    const zh = locale === "zh";
    const words = zh ? "帮我查一下下周去上海最便宜的机票" : "Find the cheapest flight to Shanghai next week";
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const state = {
      protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [conversation], projects: [], proposals: [],
      settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [], views: {}, modules: {},
    };
    const dist = process.env.UI_DIST ? pathToFileURL(`${process.env.UI_DIST.replace(/\/$/, "")}/`) : new URL("../../ui/dist/", import.meta.url);
    const open = async (options) => {
      const page = await browser.newPage(options);
      page.setDefaultTimeout(5000);
      await page.route("**/*", async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/api/state") return route.fulfill({ json: state });
        if (pathname === "/api/remote") return route.fulfill({ json: { local: true } });
        if (pathname === "/api/device/web-lock") return route.fulfill({ json: { enabled: false, locked: false, expiresAt: null } });
        if (pathname === "/api/events") return route.fulfill({ status: 204 });
        if (pathname === "/api/conversations/c1") return route.fulfill({ json: { conversation, runs: [run(words)], receipts: {}, activity: {}, nextCursor: null } });
        if (pathname.startsWith("/api/")) return route.fulfill({ json: {} });
        return route.fulfill({ path: fileURLToPath(new URL(pathname.slice(1) || "index.html", dist)) });
      });
      return page;
    };
    /** Text in the failed turn that sits on other text, and what reaches past the window's right edge. */
    const problems = (page) => page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".turn#run-r1 .said-text, .turn#run-r1 .failure-title, .turn#run-r1 .failure-mark")]
        .map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
      let overlaps = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
      }
      const wide = [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]}`).slice(0, 5);
      return { overlaps, wide };
    });

    for (const [name, options] of [
      ["wide", { viewport: { width: 1280, height: 800 } }],
      ["narrow", { viewport: { width: 760, height: 800 } }],
      ["phone", { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }],
    ]) {
      const page = await open(options);
      await page.goto("https://zirma.test/#p=core.chat&c=c1");
      const failure = page.locator(".turn#run-r1 .run-failure .failure-title");
      // On a phone the page opens on the list: the chat's row opens it.
      await page.locator(".turn#run-r1, .chats .ch-list").first().waitFor();
      if (!(await failure.isVisible())) await page.locator(".chats .ch-list").getByText(conversation.title).tap();
      await failure.waitFor();
      assert.match(await failure.innerText(), zh ? /模型忙不过来/ : /busy or out of quota/);
      assert.equal(await page.locator(".turn#run-r1 .run-failure .failure-act").count(), 0, "nothing to connect: the model is there, just busy");
      assert.deepEqual(await problems(page), { overlaps: 0, wide: [] }, `no text on other text and nothing too wide (${name})`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/run-failure-${name}-${locale}.png` });
      await page.close();
    }
  });
}
