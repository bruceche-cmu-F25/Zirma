/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/crash-guards.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). A part of the window that
 * fails to draw takes only itself down (shell/Crash.tsx): a conversation in Zirma's panel that cannot be drawn says so
 * in the panel, while the page and the sidebar keep working and the panel still closes. A state without the list of
 * module pages still draws the sidebar. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const at = new Date().toISOString();
const run = {
  id: "r1", requestId: "r1", conversationId: "c1", goal: "hello", profile: "chat", state: "completed", createdAt: at, updatedAt: at, attempt: 1,
  leaseOwner: null, leaseUntil: null, cancelRequested: false, outcome: null, request: null, context: null, automationId: null,
};
const conversation = { id: "c1", title: "Broken", createdAt: at, updatedAt: at, archivedAt: null, model: null, thinking: null, busy: 0, attention: 0, lastGoal: "", projectId: null, mode: null, base: null };

for (const locale of ["zh", "en"]) {
  for (const width of [1280, 760]) {
    test(`a conversation that cannot be drawn takes down only the panel (${locale}, ${width}px)`, async (t) => {
      const zh = locale === "zh";
      const browser = await chrome(t);
      const page = await browser.newPage({ viewport: { width, height: 760 } });
      page.setDefaultTimeout(5000);
      const logged = [];
      page.on("console", (message) => { if (message.type() === "error") logged.push(message.text()); });
      // No `views`: the sidebar used to read it as it came.
      const state = {
        protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [conversation], projects: [], proposals: [],
        settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [], modules: {},
      };
      await withoutNode(page, state);
      await page.route("**/api/conversations/c1*", (route) =>
        // A detail the panel cannot draw: a turn, but no receipts at all.
        route.fulfill({ json: { conversation, runs: [run], receipts: null, activity: {}, nextCursor: null } }));

      await page.goto("https://zirma.test/#p=core.today&c=c1");
      await page.locator(".page-body").waitFor();
      await page.keyboard.press("Meta+Period");
      const crash = page.locator('.workspace > .zirma .crash[data-part="panel"]');
      await crash.waitFor();
      assert.equal((await crash.locator(".empty-title").innerText()).trim(), zh ? "这段对话出错了" : "This conversation hit an error");
      assert.equal(await page.locator('.crash:not([data-part="panel"])').count(), 0, "the window and the page still draw");
      assert.ok(await page.locator(".page-body").isVisible(), "the page is there");
      // Wide, the sidebar shows beside the page; narrow, it is folded away.
      if (width >= 1000) assert.ok(await page.locator('.side-nav [data-page="core.chat"]').isVisible(), "the sidebar is there, though the state had no list of module pages");
      assert.ok(logged.some((line) => line.startsWith("[zirma] the panel failed to draw: TypeError")), "one [zirma] line with the stack");

      // Once the panel has slid in, nothing in it overlaps or sticks out: the title, the hint, the error and the
      // button stand one under another, inside the panel.
      await page.waitForFunction(() => document.getAnimations()
        .every((animation) => animation.playState !== "running" || animation.effect?.getComputedTiming().endTime === Infinity));
      const { boxes, panel } = await crash.evaluate((node) => {
        const box = (element) => { const { left, right, top, bottom } = element.getBoundingClientRect(); return { left, right, top, bottom }; };
        return { boxes: [...node.children].map(box), panel: box(node.closest(".zirma")) };
      });
      for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i].top >= boxes[i - 1].bottom - 0.5, `part ${i} starts below part ${i - 1}`);
      for (const [i, box] of boxes.entries()) assert.ok(box.left >= panel.left - 0.5 && box.right <= panel.right + 0.5, `part ${i} stays inside the panel`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/crash-panel-${locale}-${width}.png` });

      // The panel's own header still works: it closes.
      await page.locator(".workspace > .zirma > .talk-head .icon-btn").last().click();
      await page.locator(".workspace > .zirma").waitFor({ state: "detached" });
    });
  }
}
