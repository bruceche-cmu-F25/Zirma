/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/run-doing.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). Before a reply's words or a
 * step show, its working line says what the model is doing: waiting for its answer to begin, thinking, or writing a
 * call to a tool (by the tool's name, which its step then keeps). The line fits a phone's width, in both languages. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { chrome, throwawayWorld } from "./browser.mjs";

/** A gate the stubbed engine waits at, opened by the test. */
const gate = () => { let open; const shut = new Promise((resolve) => { open = resolve; }); return { shut, open }; };

const WORDS = {
  en: { waiting: "Waiting for the model", thinking: "Thinking", ask: "Remember that I finished my thesis" },
  zh: { waiting: "等模型回话", thinking: "在想", ask: "记一下我的论文写完了" },
};

for (const locale of ["zh", "en"]) {
  for (const width of [390, 1180]) {
    test(`Chats (${locale}, ${width}px): the working line says what the model is doing before anything shows`, async (t) => {
      const words = WORDS[locale];
      const browser = await chrome(t);
      const { serve } = throwawayWorld(t, "run-doing");
      const gates = [gate(), gate(), gate()];
      let tool = null;
      const engine = {
        async submit(request) {
          tool = request.tools.find((candidate) => candidate.label && candidate.label !== candidate.name && candidate.label !== "Ask") ?? null;
          request.onDoing?.({ kind: "waiting" });
          await gates[0].shut;
          request.onDoing?.({ kind: "thinking" });
          await gates[1].shut;
          request.onDoing?.({ kind: "tool", name: tool.name });
          await gates[2].shut;
          return { reply: "Done." };
        },
      };
      const { home, base } = await serve({ modules: [], engine });
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      const page = await browser.newPage({ viewport: { width, height: 760 }, locale: locale === "en" ? "en-US" : "zh-CN" });
      page.setDefaultTimeout(8000);
      const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/run-doing-${locale}-${width}-${name}.png` }); };

      await page.goto(`${base}/#p=core.chat`);
      const box = page.locator(".chats .composer textarea");
      await page.locator(".chats .composer textarea, .chats .ch-list .st-node").first().waitFor();
      if (!(await box.isVisible())) await page.locator(".chats .ch-list .st-node").first().click();
      await box.fill(words.ask);
      await box.press("Enter");

      const label = page.locator(".chats .turn .working-label");
      /** The line says `text`, fits its column and leaves the elapsed time beside it. */
      const says = async (text, name) => {
        await page.waitForFunction((want) => document.querySelector(".chats .turn .working-label")?.textContent === want, text);
        const fit = await page.evaluate(() => {
          const line = document.querySelector(".chats .turn .working");
          const box = line.getBoundingClientRect(), column = line.closest(".reply-col").getBoundingClientRect();
          const time = line.querySelector(".elapsed")?.getBoundingClientRect();
          const said = line.querySelector(".working-label").getBoundingClientRect();
          return { inside: box.right <= column.right + 1 && box.left >= column.left - 1, clear: !time || time.left >= said.right - 1 || time.top >= said.bottom - 1 };
        });
        assert.deepEqual(fit, { inside: true, clear: true }, `"${text}" fits beside its time`);
        await shot(name);
      };
      await says(words.waiting, "waiting");
      gates[0].open();
      await says(words.thinking, "thinking");
      gates[1].open();
      assert.ok(tool, "the chat has a tool of the core's own");
      await says(tool.label, "tool");
      gates[2].open();
      await label.waitFor({ state: "detached" });
    });
  }
}
