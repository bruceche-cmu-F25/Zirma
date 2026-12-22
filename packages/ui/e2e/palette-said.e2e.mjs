/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/palette-said.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). ⌘K also finds a conversation by what was
 * said in it (docs/design/memory.md §4.2): the row shows the line with the words in it, a development session its
 * project; opening one goes to that turn. One named by the words is listed once. No text runs over another. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { addProject, startSession, trustProject, updateConversation, updateSettings } from "@zirma/core";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: {
    word: "Sanya", trip: "Where should the offsite be", said: "By the sea and in the mountains both cost about the same, so in the end we settled on Sanya in mid December, before the prices go up.",
    session: "Compare the sites that sell trips", asked: "Take Sanya as the example in the page", named: "Sanya packing list", filler: "Another thing", more: "Some more words so that the page is long. ",
  },
  zh: {
    word: "三亚", trip: "年会去哪里办比较好", said: "海边和山里都比过了，家属也问了，价格差不多，所以最后定了去三亚，12 月中旬，趁还没涨价。",
    session: "调查几个卖旅行的网站", asked: "页面里拿三亚做例子", named: "三亚要带的东西", filler: "另外一件事", more: "多写几句，让这一页长一些。",
  },
};

/** Texts in the palette's rows that run over the next one, or out of their row. */
const crossed = (page) => page.evaluate(() => [...document.querySelectorAll(".pal li button")].flatMap((row) => {
  const box = row.getBoundingClientRect();
  const parts = [...row.children].map((part) => part.getBoundingClientRect()).filter((part) => part.width);
  return parts.flatMap((part, index) => (part.right > box.right + 0.5 || (parts[index + 1] && part.right > parts[index + 1].left + 0.5) ? [row.textContent] : []));
}));

for (const locale of ["en", "zh"]) {
  test(`⌘K finds a conversation by what was said in it (${locale})`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "palette-said");
    let reply = w.said;
    const { home, base } = await serve({ modules: [], engine: { submit: async () => ({ reply }) } });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    let sent = 0;
    const say = async (goal, conversationId) => {
      const response = await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `say-${++sent}`, goal, ...(conversationId ? { conversationId } : {}) }) });
      const { run } = await response.json();
      await home.idle();
      return run;
    };
    // The words are in the first answer of a long conversation, since archived; in a session; and in a name.
    const trip = await say(w.trip);
    reply = w.more.repeat(12);
    for (let index = 0; index < 6; index++) await say(`${w.filler} ${index}`, trip.conversationId);
    updateConversation(home.world, trip.conversationId, { archived: true });
    const path = join(dataDir, "shop");
    mkdirSync(path);
    const session = startSession(home.world, { projectId: trustProject(home.world, addProject(home.world, { path, name: "Shop" }).id).id, title: w.session }).id;
    const asked = await say(w.asked, session);
    await say(w.named);

    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, locale: locale === "zh" ? "zh-CN" : "en-US" });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const search = async () => {
        await page.goto(`${base}/#p=core.today`);
        await page.reload();
        await page.locator(".workspace").waitFor();
        await page.keyboard.press("ControlOrMeta+k");
        await page.locator(".pal input").fill(w.word);
        await page.locator(".pal [data-kind=conversation] small").nth(1).waitFor();
      };
      await search();
      const rows = page.locator(".pal [data-kind=conversation]");
      assert.deepEqual(await rows.locator(".pal-label").allInnerTexts(), [w.named, w.trip, w.session], "the one named so, then those it was said in, sessions last");
      assert.match(await rows.nth(1).locator("small").innerText(), new RegExp(`^….{0,12}${w.word}`));
      // A phone has no room for the project's name.
      if (width > 720) assert.match(await rows.nth(2).innerText(), /Shop/);
      assert.deepEqual(await crossed(page), []);
      // The words searched for are in sight, not cut away.
      const seen = await rows.nth(1).locator("small").evaluate((element, word) => {
        const text = element.firstChild, at = text.data.indexOf(word), range = document.createRange();
        range.setStart(text, at); range.setEnd(text, at + word.length);
        return range.getBoundingClientRect().right <= element.getBoundingClientRect().right + 0.5;
      }, w.word);
      assert.ok(seen, "the word is in the part of the line that shows");
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `palette-said-${locale}-${width}.png`) });

      await rows.nth(2).click();
      await page.waitForFunction((id) => location.hash.includes("p=core.dev") && location.hash.includes(`s=${id}`), session);
      await page.locator(`#run-${asked.id}`).waitFor();

      if (width > 720) {
        await search();
        await rows.nth(1).click();
        await page.waitForFunction((id) => location.hash.includes("p=core.chat") && location.hash.includes(`c=${id}`), trip.conversationId);
        const turn = page.locator(`#run-${trip.id}`);
        await turn.waitFor();
        await page.waitForFunction((id) => { const box = document.getElementById(id)?.getBoundingClientRect(); return box && box.bottom > 60 && box.top < innerHeight - 160; }, `run-${trip.id}`);
        // It stays there: the conversation does not run back to its end.
        await page.waitForTimeout(700);
        const box = await turn.boundingBox();
        assert.ok(box.y + box.height > 60 && box.y < 640, `the turn is in sight (${JSON.stringify(box)})`);
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `palette-said-turn-${locale}.png`) });
      }
      // One letter searches no conversation; words nobody said find none.
      await search();
      await page.locator(".pal input").fill("z");
      await page.waitForTimeout(300);
      assert.equal(await page.locator(".pal [data-kind=conversation]").count(), 0);
      assert.deepEqual(errors, []);
      await page.close();
    }
  });
}
