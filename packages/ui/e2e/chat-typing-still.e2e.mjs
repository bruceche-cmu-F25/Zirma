/** Typing in Zirma's panel moves nothing above the input: the page's sayings over it go once there are words, and
 * their row stays, so the empty conversation's words, or the turns while the page's door is open, are where they were.
 * In Chinese and English, on a wide window, a narrow one and a phone's sheet. Run after npm run build:ui with Chrome
 * installed: node packages/ui/e2e/chat-typing-still.e2e.mjs. Screenshots go to SHOTS when set. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { todoModule } from "@zirma/module-todo";
import { chrome, settled, throwawayWorld } from "./browser.mjs";

const shots = process.env.SHOTS;
const WORDS = {
  zh: { typed: "买牛奶", door: "新建待办" },
  en: { typed: "Buy milk", door: "New todo" },
};
const SIZES = {
  wide: { viewport: { width: 1280, height: 860 } },
  narrow: { viewport: { width: 800, height: 700 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};

for (const locale of ["zh", "en"]) {
  test(`typing in the panel moves nothing above the input (${locale})`, async (t) => {
    const words = WORDS[locale];
    const { serve } = throwawayWorld(t, "typing-still");
    const { home, base } = await serve({ modules: [todoModule], engine: {
      models: async () => [{ id: "stand-in", provider: "test", name: "Stand-in", reasoning: false }],
      submit: async () => ({ reply: "ok\n\n".repeat(40) }),
    } });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const browser = await chrome(t);

    for (const [size, options] of Object.entries(SIZES)) {
      const page = await browser.newPage(options);
      page.setDefaultTimeout(8000);
      const shoot = (name) => (shots ? page.screenshot({ path: join(shots, `typing-${name}-${size}-${locale}.png`) }) : undefined);
      await page.goto(base + "/#p=todo.list");
      await page.locator(".todos").waitFor();
      await page.keyboard.press("ControlOrMeta+.");
      const panel = page.locator(".zirma");
      const field = panel.locator(".composer textarea");
      await field.waitFor();
      await page.waitForFunction(() => !document.querySelector(".workspace")?.dataset.moving);
      await settled(panel);
      const top = (selector) => panel.locator(selector).last().evaluate((el) => el.getBoundingClientRect().top);

      // A new conversation: its words are in the middle of the space over the input.
      const chips = panel.locator(".suggestion");
      await chips.first().waitFor();
      const before = { title: await top(".empty-title"), input: await top(".composer") };
      await shoot("empty");
      await field.pressSequentially(words.typed);
      await chips.first().waitFor({ state: "hidden" });
      assert.deepEqual({ title: await top(".empty-title"), input: await top(".composer") }, before, `${size}: nothing moves while typing`);
      await shoot("typed");
      await field.fill("");
      await chips.first().waitFor();
      assert.deepEqual({ title: await top(".empty-title"), input: await top(".composer") }, before, `${size}: nor when the words are taken out`);

      // A conversation with turns, the page's door open: the same sayings are over the input (a phone has no door).
      if (size !== "phone") {
        await field.fill(words.typed);
        await field.press("Enter");
        await panel.locator(".reply-text").waitFor();
        await page.locator(".todo-bar > .door").click();
        await chips.first().waitFor();
        await page.waitForFunction(() => !document.querySelector(".door-flight"));
        await settled(panel);
        await panel.locator(".turns").evaluate((el) => { el.scrollTop = el.scrollHeight; });
        const reply = await top(".reply-text");
        await field.pressSequentially(words.typed);
        await chips.first().waitFor({ state: "hidden" });
        assert.equal(await top(".reply-text"), reply, `${size}: the turns stay while typing with the door open`);
        await shoot("door-typed");
      }
      await page.close();
    }
  });
}
