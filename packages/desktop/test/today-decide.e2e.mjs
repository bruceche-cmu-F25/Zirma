/** Run after npm run build:ui, with Chrome installed: node packages/desktop/test/today-decide.e2e.mjs
 * Today, where what waits on the user is decided (docs/design/status-and-speech.md §6): a row opens its card over the
 * page, the rest of what waits comes up on the page too, and a link to one thing opens it there. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { getProposal, openProposal, updateSettings } from "@zirma/core";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { no: "No thanks", accept: "Accept", review: "Review changes", more: /more waiting on you/, close: "Close" },
  zh: { no: "不用了", accept: "接受", review: "查看变更", more: /件等你/, close: "关闭" },
};

for (const [locale, width] of [["en", 1180], ["zh", 390]]) {
  test(`Today (${locale}, ${width}px): what waits opens over the page, is decided there, and a link opens it`, async (t) => {
    const w = WORDS[locale];
    const world = throwawayWorld(t, "today-decide");
    const { home, base } = await world.serve({ modules: [todoModule] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const names = ["Buy milk", "Call Sam", "Book the train", "Pay the rent", "Water the plants"];
    const proposals = names.map((name, n) => openProposal(home.world, {
      title: `Add “${name}”?`, summary: `One todo: ${name}.`, now: Date.now() - (names.length - n) * 60_000,
      steps: [{ op: "todo.add", input: { title: name }, preview: `Add the todo “${name}”` }],
    }));

    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width, height: 820 }, locale: locale === "zh" ? "zh-CN" : "en-US", serviceWorkers: "block" });
    page.setDefaultTimeout(8000);
    const shots = process.env.ZIRMA_E2E_SHOTS;
    // After the card's entrance (styles.css ev-pop-in, ev-edit-in), so the picture is what stays on screen.
    const shoot = async (name) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: join(shots, `today-${locale}-${width}-${name}.png`) }); } };
    const card = page.getByRole("dialog");
    const inView = async () => {
      const box = await card.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 0.5, `the card fits the window: ${JSON.stringify(box)}`);
    };

    await page.goto(`${base}/#p=core.today`);
    // Some of what waits is on the line; the rest says how many, and comes up on the page.
    await page.getByText(w.more).click();
    for (const proposal of proposals) await page.getByText(proposal.title, { exact: true }).first().waitFor();
    await shoot("all-waiting");

    // A row opens its card over the page; "No thanks" there declines it, and it leaves.
    const row = proposals[3];
    await page.locator(".today-row").filter({ hasText: row.title }).getByRole("button").first().click();
    await card.waitFor();
    assert.equal(await card.getAttribute("aria-label"), row.title);
    await inView();
    await shoot("card");
    await card.getByRole("button", { name: w.no, exact: true }).click();
    await card.waitFor({ state: "detached" });
    await page.getByText(row.title, { exact: true }).waitFor({ state: "detached" });
    assert.equal(getProposal(home.world, row.id).state, "declined");

    // The newest thing waiting is at the top, with its own way in: accepting it there does it.
    const top = proposals.at(-1);
    await page.getByRole("button", { name: w.review, exact: true }).click();
    await card.waitFor();
    assert.equal(await card.getAttribute("aria-label"), top.title);
    await card.getByRole("button", { name: w.accept, exact: true }).click();
    await card.waitFor({ state: "detached" });
    assert.equal(getProposal(home.world, top.id).state, "executed");

    // A link to one thing (a notification, the figure, a proposal in a conversation) opens it on Today.
    const linked = proposals[2];
    await page.goto(`${base}/#p=core.today&item=p:${linked.id}`);
    await card.waitFor();
    assert.equal(await card.getAttribute("aria-label"), linked.title);
    await inView();
    // Escape, or the close button, puts it away and leaves the page as it was.
    await page.keyboard.press("Escape");
    await card.waitFor({ state: "detached" });
    assert.ok(!new URL(page.url()).hash.includes("item="), `the link's item is let go: ${page.url()}`);
    await page.getByText(linked.title, { exact: true }).first().waitFor();
  });
}
