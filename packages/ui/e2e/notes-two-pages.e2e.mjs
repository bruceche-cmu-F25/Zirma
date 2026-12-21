/** Run after npm run build:ui, with Chrome installed: node packages/ui/e2e/notes-two-pages.e2e.mjs
 * One proposal of Zirma's that changes two pages (docs/design/notes-seams.md §3.4, §4): it waits on Today with each
 * page's change shown, and one yes writes both. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { getProposal, listOpenProposals, updateSettings } from "@zirma/core";
import { assistantTools } from "@zirma/module-kit";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { accept: "Accept", plan: "Plan", other: "Launch notes", from: ["Ship on Friday.", "Ship on Thursday."], to: ["Ship on Monday.", "Ship on Tuesday."] },
  zh: { accept: "接受", plan: "计划", other: "上线记录", from: ["周五上线。", "周四上线。"], to: ["周一上线。", "周二上线。"] },
};

for (const [locale, width] of [["zh", 390], ["en", 390], ["zh", 1180], ["en", 1180]]) {
  test(`one yes changes two pages (${locale}, ${width}px)`, async (t) => {
    const w = WORDS[locale];
    const { dataDir, serve } = throwawayWorld(t, "notes-two-pages");
    const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
    const { home, base } = await serve({ modules: [notes] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const pages = [w.plan, w.other].map((title, i) => notes.create(home.world, { parent: null, title, text: `${w.from[i]}\n` }).id);

    // As Zirma proposes it: one proposal, a change to each page.
    const propose = assistantTools(home.world, [notes]).find((tool) => tool.name === "propose");
    const said = await propose.execute({
      title: locale === "zh" ? "把两页的上线日都推后" : "Move both launch days",
      summary: "",
      calls: pages.map((page, i) => ({ tool: "note_edit", params: { page, find: w.from[i], replace: w.to[i] } })),
    }, new AbortController().signal);
    assert.match(said, /\(2 steps\)/);
    const [proposal] = listOpenProposals(home.world);

    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width, height: 820 }, locale: locale === "zh" ? "zh-CN" : "en-US", serviceWorkers: "block" });
    page.setDefaultTimeout(8000);
    const shots = process.env.SHOTS;
    const shoot = async (name) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: join(shots, `notes-two-pages-${locale}-${width}-${name}.png`) }); } };

    await page.goto(`${base}/#p=core.today&item=p:${proposal.id}`);
    const card = page.getByRole("dialog");
    await card.waitFor();
    assert.equal(await card.getAttribute("aria-label"), proposal.title);
    await shoot("card");
    // Each page's change is there to read before the yes.
    const steps = card.locator("li");
    assert.equal(await steps.count(), 2);
    for (const [i, id] of pages.entries()) {
      const step = steps.nth(i);
      assert.match((await step.textContent()).trim(), new RegExp(`^${id}\\s*- ${w.from[i]}\\s*\\+ ${w.to[i]}$`), `step ${i + 1} names its page and its change`);
    }
    const box = await card.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width + 0.5, `the card fits the window: ${JSON.stringify(box)}`);

    await card.getByRole("button", { name: new RegExp(`^${w.accept}`) }).click();
    await card.waitFor({ state: "detached" });
    assert.equal(getProposal(home.world, proposal.id).state, "executed");
    const { library } = notes.library(home.world);
    for (const [i, id] of pages.entries()) assert.equal(library.read(id).text, `${w.to[i]}\n`, `${id} changed`);
    // Each page keeps the change as an entry of its own, to take back by itself.
    for (const id of pages) assert.equal(notes.history(home.world, id).filter((entry) => entry.kind === "edit").length, 1, `${id}'s history`);
    await shoot("done");
  });
}
