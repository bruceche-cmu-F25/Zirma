/** Run after npm run build:ui, with Chrome installed: node packages/ui/e2e/proposal-refused.e2e.mjs
 * docs/design/refusals.md R5: a yes that a module refused one of its steps of is said on the bottom line with why,
 * in the user's language ("Could not apply this proposal: it’s gone."), not only that it could not; nothing of it is
 * done. Wide and on a phone, the line stays in the window. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { getProposal, openProposal, updateSettings } from "@zirma/core";
import { listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { review: "Review changes", accept: /^Accept all/, said: "Could not apply this proposal: it’s gone." },
  zh: { review: "查看变更", accept: /^接受，做这/, said: "未能执行这条提议：它已经不在了。" },
};

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 390]) {
    test(`Today (${locale}, ${width}px): a yes refused on the way says why`, async (t) => {
      const w = WORDS[locale];
      const world = throwawayWorld(t, "proposal-refused");
      const { home, base } = await world.serve({ modules: [todoModule] });
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
      // Its first step would add a todo; its second finishes one that is not there.
      const proposal = openProposal(home.world, {
        title: "Tidy the list?", summary: "Two changes.",
        steps: [
          { op: "todo.add", input: { title: "Buy milk" }, preview: "Add the todo “Buy milk”" },
          { op: "todo.complete", input: { id: "todo-that-is-not-there" }, preview: "Finish “Call Sam”" },
        ],
      });

      const browser = await chrome(t);
      const page = await browser.newPage({ viewport: { width, height: 820 }, locale: locale === "zh" ? "zh-CN" : "en-US", serviceWorkers: "block" });
      page.setDefaultTimeout(8000);
      await page.goto(`${base}/#p=core.today`);
      await page.getByRole("button", { name: w.review, exact: true }).click();
      const card = page.getByRole("dialog");
      await card.waitFor();
      await card.getByRole("button", { name: w.accept }).click();

      const told = page.locator(".tell");
      await told.getByText(w.said, { exact: true }).waitFor();
      const box = await told.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `the line is in the window: ${JSON.stringify(box)}`);
      assert.equal(getProposal(home.world, proposal.id).state, "failed");
      assert.deepEqual(listTodos(home.world).map((todo) => todo.title), [], "the step before it is taken back too");
      const shots = process.env.ZIRMA_E2E_SHOTS;
      if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `proposal-refused-${locale}-${width}.png`) }); }
    });
  }
}
