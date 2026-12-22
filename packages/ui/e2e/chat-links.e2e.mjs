/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/chat-links.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/memory.md §4.2: a
 * conversation Zirma names in a reply is a link that opens it where it lives: an everyday one on the Chats page, a
 * development session on the Code page, also one that is archived; one that is gone says so and leaves the page. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { addProject, startSession, trustProject, updateConversation, updateSettings } from "@zirma/core";
import { chrome, settled, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { trip: "Where should the offsite be this year, by the sea or up in the mountains", old: "Old budget talk", session: "Tidy the export code", gone: "Lost talk", ask: "What did we settle before?" },
  zh: { trip: "今年的年会去哪里办比较好，海边还是山里，要不要带家属", old: "去年的预算", session: "整理导出的代码", gone: "不在了的对话", ask: "之前都定了什么？" },
};

for (const locale of ["en", "zh"]) {
  test(`a conversation named in a reply opens where it lives (${locale})`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "chat-links");
    let reply = "Noted.";
    const { home, base } = await serve({ modules: [], engine: { submit: async () => ({ reply }) } });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    let sent = 0;
    const say = async (goal, conversationId) => {
      const response = await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `say-${++sent}`, goal, ...(conversationId ? { conversationId } : {}) }) });
      const { run } = await response.json();
      await home.idle();
      return run.conversationId;
    };
    const trip = await say(w.trip), old = await say(w.old);
    updateConversation(home.world, old, { archived: true });
    const path = join(dataDir, "shop");
    mkdirSync(path);
    const project = trustProject(home.world, addProject(home.world, { path, name: "Shop" }).id);
    const session = startSession(home.world, { projectId: project.id, title: w.session }).id;
    const link = (title, id) => `[${title}](zirma://chat/${id})`;
    reply = locale === "zh"
      ? `三件事：\n\n- 年会去三亚，在 ${link(w.trip, trip)}（12月3日）里定的。\n- 预算在 ${link(w.old, old)} 里。\n- 导出还剩一个测试，见开发会话 ${link(w.session, session)}。\n\n还有一段 ${link(w.gone, "nope_1")}。`
      : `Three things:\n\n- The offsite is in Sanya, settled in ${link(w.trip, trip)} (Dec 3).\n- The budget is in ${link(w.old, old)}.\n- The export has one test left: see the session ${link(w.session, session)}.\n\nAnd ${link(w.gone, "nope_1")}.`;
    const asked = await say(w.ask);

    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, locale: locale === "zh" ? "zh-CN" : "en-US" });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const back = async () => {
        await page.goto(`${base}/#p=core.chat&c=${asked}`);
        await page.reload();
        // A phone opens the Chats page on its list.
        if (width < 720) await page.locator(".ch-list .ch-row", { hasText: w.ask }).click();
        await page.locator(".reply-text a.text-link").first().waitFor();
      };
      const press = (title) => page.locator(".reply-text a.text-link", { hasText: title }).click();
      await back();
      const reading = page.locator(".reply-text").last();
      assert.equal(await reading.locator("a.text-link").count(), 4);
      assert.doesNotMatch(await reading.innerText(), /zirma:/, "no address is shown");
      assert.ok(await reading.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), "a long title wraps inside the reply");
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `chat-links-${locale}-${width}.png`) });

      await press(w.trip);
      await page.waitForFunction((id) => location.hash.includes("p=core.chat") && location.hash.includes(`c=${id}`), trip);
      await page.locator(".turn .bubble, .turn", { hasText: w.trip }).first().waitFor();

      await back();
      await press(w.old);
      await page.waitForFunction((id) => location.hash.includes(`c=${id}`), old);
      await page.locator(".turn", { hasText: w.old }).first().waitFor();
      await page.locator(".talk-head", { hasText: w.old }).waitFor();

      await back();
      await press(w.session);
      await page.waitForFunction((id) => location.hash.includes("p=core.dev") && location.hash.includes(`s=${id}`), session);
      await page.locator(".dev-session h1", { hasText: w.session }).waitFor();
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `chat-links-session-${locale}-${width}.png`) });

      await back();
      await press(w.gone);
      await page.locator(".tell[data-kind=failed]").waitFor();
      await settled(page.locator(".tell"));
      assert.ok(page.url().includes(`c=${asked}`), "the page stays where it was");
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `chat-links-gone-${locale}-${width}.png`) });
      assert.deepEqual(errors, []);
      await page.close();
    }

    // From Zirma's panel beside another page, the same.
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=core.today&c=${asked}`);
    await page.locator(".workspace").waitFor();
    if (!(await page.locator(".workspace > .zirma").count())) await page.keyboard.press("Meta+Period");
    await page.locator(".zirma .reply-text a.text-link", { hasText: w.session }).click();
    await page.waitForFunction((id) => location.hash.includes("p=core.dev") && location.hash.includes(`s=${id}`), session);
  });
}
