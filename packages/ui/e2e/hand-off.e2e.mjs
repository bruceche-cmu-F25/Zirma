/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/hand-off.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/dev-mode.md §4.6: code asked
 * for in an everyday conversation comes back as a card under the reply, also in the card over the ask bar; opening it
 * shows the new-session screen with the project chosen and the brief in the input. Nothing is made or sent until the
 * user sends it, and what they changed in it is still there when it is opened again. No text runs over another. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { addProject, listConversations, trustProject, updateSettings } from "@zirma/core";
import { chrome, settled, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: {
    ask: "The export on my shop breaks when a name has a comma, fix it", reply: "This is work for a coding session; the brief is on the card below.",
    brief: "Fix the export when a name has a comma\n\nExporting orders to CSV puts a name like “Tea, green” in two columns. Wanted: one column, whatever the name holds.\n\nLeave the column order as it is: the accountant's sheet reads it.\n\nDone when a name with a comma, a quote and a line break each export and open right, with a test for each.",
    any: "Make me a small site to keep accounts", title: "Open a coding session in Shop?", untold: "Open a coding session?", open: "Open it", more: " Start with the test.",
  },
  zh: {
    ask: "我那个小店的导出，名字里有逗号就坏了，修一下", reply: "这要在开发会话里做，说明在下面的卡片上。",
    brief: "修导出：名字里有逗号时会错列\n\n把订单导出成 CSV 时，「茶，绿茶」这样的名字会占两列。要的是：不管名字里有什么，都只占一列。\n\n列的顺序不要动，会计的表按这个顺序读。\n\n做完的样子：名字里有逗号、引号、换行，三种都能导出并正确打开，各有一个测试。",
    any: "给我做一个记账的小网站", title: "在 Shop 里开一个开发会话？", untold: "开一个开发会话？", open: "打开", more: "先写测试。",
  },
};

/** Visible words that share room, among the card's and the new-session screen's. */
const crossed = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].map((element) => ({ element, box: element.getBoundingClientRect() })).filter(({ box }) => box.width && box.height);
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
    if (a.box.right - 1 > b.box.left && b.box.right - 1 > a.box.left && a.box.bottom - 1 > b.box.top && b.box.bottom - 1 > a.box.top) hits.push(`${a.element.className} × ${b.element.className}`);
  }
  return hits;
}, selector);

for (const locale of ["en", "zh"]) {
  test(`code asked for in the everyday is handed to a development session, not sent (${locale})`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "hand-off");
    const sent = [];
    const { home, base } = await serve({ modules: [], engine: { submit: async (request) => {
      const tool = request.tools.find((one) => one.name === "session_handoff");
      if (!tool) { sent.push(request.goal); return { reply: "ok" }; }
      await tool.execute(request.goal === w.any ? { brief: w.any } : { project: "Shop", brief: w.brief }, new AbortController().signal);
      return { reply: w.reply };
    } } });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const folder = (name) => { const path = join(dataDir, name); mkdirSync(path); return trustProject(home.world, addProject(home.world, { path, name }).id); };
    folder("Shop"); folder("Blog");
    const sessions = () => listConversations(home.world).filter((one) => one.projectId);
    const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `hand-off-${name}-${locale}.png`) }); };

    for (const width of [1280, 390]) {
      const before = sessions().length;
      const page = await browser.newPage({ viewport: { width, height: 800 }, locale: locale === "zh" ? "zh-CN" : "en-US" });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));

      // Asked in a conversation: the card is under the reply.
      const { run } = await (await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `ask-${width}`, goal: w.ask }) })).json();
      await home.idle();
      const conversation = async () => {
        await page.goto(`${base}/#p=core.chat&c=${run.conversationId}`);
        await page.reload();
        if (width < 720) await page.locator(".ch-list .ch-row").first().click();
        await page.locator(".turn .hand-off").waitFor();
      };
      await conversation();
      const card = page.locator(".turn .hand-off");
      assert.equal((await card.locator(".hand-title").innerText()).trim(), w.title);
      assert.deepEqual(await crossed(page, ".turn .reply-text, .hand-title b, .hand-brief, .hand-foot > *, .run-meta"), []);
      await shot(page, `card-${width}`);

      // Opened: the project is chosen and the brief is in the input, whole. Nothing was made or sent.
      await card.getByRole("button", { name: w.open }).click();
      const input = page.locator(".dev-composer textarea");
      await input.waitFor();
      assert.equal(await input.inputValue(), w.brief);
      assert.equal((await page.locator(".project-trigger span").innerText()).trim(), "Shop");
      assert.deepEqual(await crossed(page, ".dev-new-head h2, .dev-composer, .dev-target, .dev-box"), []);
      await page.waitForTimeout(200);
      await shot(page, `input-${width}`);
      assert.equal(sessions().length, before);

      // Changed, left, and opened again: the change is still there. Then it is sent, once, as the user left it.
      // What is typed goes after the brief, which is read from its top.
      assert.equal(await input.evaluate((element) => element.scrollTop), 0);
      if (width > 720) assert.ok(await input.evaluate((element) => element.scrollHeight <= element.clientHeight), "all of the brief is in sight");
      await page.keyboard.type(w.more);
      const changed = w.brief + w.more;
      assert.equal(await input.inputValue(), changed);
      await conversation();
      await card.getByRole("button", { name: w.open }).click();
      await input.waitFor();
      assert.equal(await input.inputValue(), changed);
      await page.locator(".dev-composer .send").click();
      await page.waitForFunction(() => /[#&]s=/.test(location.hash));
      await home.idle();
      assert.deepEqual(sent.splice(0), [changed]);
      assert.equal(sessions().length, before + 1);
      assert.equal(sessions()[0].title, w.brief.split("\n")[0], "named by the brief's first line");

      // Asked from the bar under a page, with no project named: the card over the bar has it too, and the user picks.
      await page.goto(`${base}/#p=core.today`);
      await page.reload();
      if (width < 720) await page.locator(".dock-zirma").click();
      const bar = page.locator(".ask textarea");
      await bar.fill(w.any);
      await page.locator(".ask .send").click();
      const over = page.locator(".ask-card .hand-off");
      await over.waitFor();
      await settled(page.locator(".ask-card"));
      assert.equal((await over.locator(".hand-title").innerText()).trim(), w.untold);
      assert.deepEqual(await crossed(page, ".ask-card .hand-title b, .ask-card .hand-brief, .ask-card .hand-foot > *, .ask-card .ask-more"), []);
      await shot(page, `bar-${width}`);
      await over.getByRole("button", { name: w.open }).click();
      await input.waitFor();
      assert.equal(await input.inputValue(), w.any);
      assert.ok(await page.locator(".dev-composer .send").isDisabled(), "no project is guessed");
      await page.locator(".project-trigger").click();
      await shot(page, `pick-${width}`);
      await page.getByRole("dialog").getByText("Blog").first().click();
      assert.equal(await input.inputValue(), w.any, "the brief stays whichever project is picked");
      assert.ok(await page.locator(".dev-composer .send").isEnabled());
      assert.deepEqual(errors, []);
      await page.close();
    }
  });
}
