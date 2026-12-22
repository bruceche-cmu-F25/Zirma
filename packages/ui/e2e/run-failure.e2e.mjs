/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/run-failure.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). A turn whose model request the
 * provider turned away (429, quota) shows as failed, saying why in a line, not as an empty reply; one whose sign-in
 * ended says to sign in again, with a button that opens Settings → Models; wide and on a phone.
 * A phone opens on the list and never draws the conversation beside it first (that flash raced the tap here). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const at = new Date().toISOString();
const conversation = { id: "c1", title: "Fares", createdAt: at, updatedAt: at, archivedAt: null, model: null, thinking: null, busy: 0, attention: 0, lastGoal: "", projectId: null, mode: null, base: null };
const run = (goal, error) => ({
  id: "r1", requestId: "r1", conversationId: "c1", goal, profile: "chat", state: "failed", createdAt: at, updatedAt: at, attempt: 1,
  leaseOwner: null, leaseUntil: null, cancelRequested: false, outcome: { error, receipts: [] }, request: null, context: null, automationId: null,
});

const FAILURES = [
  { error: "rate_limited", what: "turned away", says: { zh: /模型忙不过来/, en: /busy or out of quota/ } },
  { error: "sign_in_expired", what: "no longer signed in to", says: { zh: /模型登录失效，请重新登录/, en: /sign-in expired; sign in again/ }, act: { zh: "去登录", en: "Sign in" } },
];

for (const { error, what, says, act } of FAILURES) for (const locale of ["en", "zh"]) {
  test(`Chats: a turn the model's provider ${what} says so (${locale})`, async (t) => {
    const zh = locale === "zh";
    const words = zh ? "帮我查一下下周去上海最便宜的机票" : "Find the cheapest flight to Shanghai next week";
    const browser = await chrome(t);
    const state = {
      protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [conversation], projects: [], proposals: [],
      settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [], views: {}, modules: {},
    };
    const open = async (options) => {
      const page = await browser.newPage(options);
      page.setDefaultTimeout(5000);
      // Every way the page was drawn on the way: the open conversation, the list, or both.
      await page.addInitScript(() => {
        const seen = window.__chatsDrawn = [];
        new MutationObserver(() => {
          const drawn = [document.querySelector(".chats .ch-open") && "open", document.querySelector(".chats .ch-list") && "list"].filter(Boolean).join("+");
          if (drawn && seen.at(-1) !== drawn) seen.push(drawn);
        }).observe(document, { subtree: true, childList: true });
      });
      await withoutNode(page, state);
      await page.route("**/api/**", async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/api/conversations/c1") return route.fulfill({ json: { conversation, runs: [run(words, error)], receipts: {}, activity: {}, nextCursor: null } });
        return route.fallback();
      });
      return page;
    };
    /** Text in the failed turn that sits on other text, and what reaches past the window's right edge. */
    const problems = (page) => page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".turn#run-r1 .said-text, .turn#run-r1 .failure-title, .turn#run-r1 .failure-mark, .turn#run-r1 .failure-act")]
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
      // On a phone the page opens on the list: the chat's row opens it. Wider, the chat is open beside the list, which
      // can be drawn a moment before the turn: wait for the turn itself.
      if (options.hasTouch) {
        await page.locator(".chats .ch-list").getByText(conversation.title).tap();
        assert.equal((await page.evaluate(() => window.__chatsDrawn))[0], "list", "a phone draws the list first, never the conversation beside it");
      }
      await failure.waitFor();
      assert.match(await failure.innerText(), says[locale]);
      const button = page.locator(".turn#run-r1 .run-failure .failure-act");
      assert.deepEqual(await button.allInnerTexts(), act ? [act[locale]] : [], act ? "one button, to sign in" : "nothing to connect: the model is there, just busy");
      assert.deepEqual(await problems(page), { overlaps: 0, wide: [] }, `no text on other text and nothing too wide (${name})`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/run-failure-${error}-${name}-${locale}.png` });
      if (act) {
        await button.click();
        await page.waitForFunction(() => new URLSearchParams(location.hash.slice(1)).get("p") === "core.settings");
      }
      await page.close();
    }
  });
}
