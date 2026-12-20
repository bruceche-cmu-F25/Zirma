/** The real conversation lifecycle, with a gated engine so neither network nor model speed sets the timing. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { chrome, throwawayWorld } from "./browser.mjs";

for (const [locale, width, colorScheme] of [["zh", 1200, "light"], ["en", 390, "dark"]]) {
  test(`Chat paper: corners, a steady grid through streaming, then corners (${locale})`, async (t) => {
    const browser = await chrome(t);
    const { serve, onEnd } = throwawayWorld(t, "chat-paper");
    const stream = Promise.withResolvers(), finish = Promise.withResolvers();
    onEnd(() => { stream.resolve(); finish.resolve(); });
    const zh = locale === "zh";
    const text = zh ? "路灯还亮着" : "The streetlights are still on";
    let followUp = false;
    const engine = {
      async submit(request, signal) {
        if (followUp) {
          signal.throwIfAborted();
          await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
          signal.throwIfAborted();
        }
        request.onDoing({ kind: "thinking" });
        await stream.promise;
        request.onText(text);
        await finish.promise;
        return { reply: text + (zh ? "，面包已经出炉了。" : ", and the first loaves are out of the oven.") };
      },
    };
    const { home, base } = await serve({ modules: [], engine });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const page = await browser.newPage({ viewport: { width, height: 780 }, colorScheme, reducedMotion: "no-preference" });
    page.setDefaultTimeout(8000);
    const shot = async (name) => {
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/chat-paper-${locale}-${name}.png` });
    };
    await page.goto(`${base}/#p=core.chat`);
    const box = page.locator(".chats .composer textarea");
    await page.locator(".chats .composer textarea, .chats .ch-list .st-node").first().waitFor();
    if (!(await box.isVisible())) await page.locator(".chats .ch-list .st-node").first().click();
    const paper = page.locator(".chats .talk-pattern");
    const still = async (busy) => {
      await paper.locator("svg").waitFor();
      assert.equal(await paper.getAttribute("data-grid"), busy ? "true" : null);
      assert.equal(await paper.locator("canvas").evaluate((c) => c.width * c.height), 0);
      assert.ok(await paper.locator("svg").evaluate((svg) => svg.clientWidth === svg.parentElement.clientWidth));
    };
    await still(false);
    await shot("idle");
    await box.fill(zh ? "给凌晨的面包店写一句开场白。" : "Write an opening line for a bakery at dawn.");
    await box.press("Enter");
    await page.locator(".chats .turn .reply[data-state=running]").waitFor();
    await paper.locator("canvas").waitFor();
    await shot("opening");
    await still(true);
    await shot("thinking");
    stream.resolve();
    await page.locator(".chats .reply-text.live").waitFor();
    await still(true);
    await shot("stream");
    finish.resolve();
    await page.locator(".chats .reply[data-state=completed]").waitFor();
    await paper.locator("canvas").waitFor();
    await still(false);
    await shot("done");

    // A second turn ends by cancellation. Leaving the window or turning off motion during
    // the transition must release the buffer, even if the run itself is still active.
    followUp = true;
    await box.fill(zh ? "再短一点。" : "Make it shorter.");
    await box.press("Enter");
    await page.locator(".chats .reply[data-state=running]").waitFor();
    await paper.locator("canvas").waitFor();
    if (zh) {
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
      });
    } else {
      await page.emulateMedia({ reducedMotion: "reduce" });
    }
    await paper.locator("svg").waitFor({ timeout: 1100 });
    await still(true);
    await page.locator(".chats .composer-stop").click();
    await page.locator(".chats .reply[data-state=cancelled]").waitFor();
    await still(false);
  });
}
