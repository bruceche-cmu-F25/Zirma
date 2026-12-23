/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/settings-models-follow.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/reads.md §6 (R3): Settings →
 * Models shows the default model the state has, so one chosen on another device shows here while it is open; and the
 * models list, read once for the whole window, is read again when the window comes back, so a model signed in
 * elsewhere is offered. In Chinese and English, wide and at a phone's width, nothing overlapping. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { chrome, throwawayWorld } from "./browser.mjs";

const FLASH = { id: "flash", provider: "deepseek", name: "DeepSeek Flash", reasoning: true, engineDefault: true };
const GPT = { id: "gpt-5.4", provider: "openai", name: "GPT-5.4", reasoning: true };
const SOL = { id: "sol", provider: "openai", name: "Sol", reasoning: true };

for (const locale of ["en", "zh"]) {
  test(`Settings (${locale}): the default model follows another device, and the models list the window coming back`, async (t) => {
    const browser = await chrome(t);
    const { serve } = throwawayWorld(t, "settings-models-follow");
    const { home, base } = await serve({ modules: [] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString(), model: "deepseek/flash" });

    for (const width of [1180, 390]) {
      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 820 }, isMobile: phone, hasTouch: phone, locale: locale === "en" ? "en-US" : "zh-CN" });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `settings-models-follow-${locale}-${width}-${name}.png`) }); };
      // The models the engine offers, and its sign-ins: what this world has none of, played here.
      let models = [FLASH, GPT];
      let asked = 0;
      await page.route("**/api/models", (route) => { asked++; return route.fulfill({ json: { models } }); });
      await page.route("**/api/connections/models", (route) => route.fulfill({ json: { providers: [], piKeys: [], piSubscriptions: [] } }));
      await page.route("**/api/connections/models/usage*", (route) => route.fulfill({ json: { usage: [] } }));

      await page.goto(`${base}/#p=core.settings`);
      await page.locator("#set-tab-models").click();
      const chooser = page.locator("#set-pane-models .model-select").first();
      await chooser.waitFor();
      await page.waitForFunction(() => document.querySelector("#set-pane-models .model-select")?.textContent?.includes("DeepSeek Flash"));

      // Another device chooses GPT-5.4: shown here, Settings still open.
      const response = await fetch(`${base}/api/settings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `other-${width}`, patch: { model: "openai/gpt-5.4" } }) });
      assert.equal(response.status, 200, await response.text());
      await page.waitForFunction(() => document.querySelector("#set-pane-models .model-select")?.textContent?.includes("GPT-5.4"));
      await shot("followed");

      // Signed in elsewhere: a model more. Once the window comes back, it is offered, read once for the whole window.
      models = [FLASH, GPT, SOL];
      const before = asked;
      await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
      await chooser.click();
      await page.getByRole("option", { name: /^Sol/ }).waitFor();
      assert.equal(asked - before, 1, "read once for focus and visible together");
      await shot("offered");
      await page.keyboard.press("Escape");

      const overlap = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll("#set-pane-models .set-row > *")].map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
        let hits = 0;
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
        }
        return hits;
      });
      assert.equal(overlap, 0);
      // Back for the next width: the first device's choice again.
      updateSettings(home.world, { model: "deepseek/flash" });
      await context.close();
    }
  });
}
