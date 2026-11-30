/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/errors-read.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/errors.md §4.4 (E3): when
 * what a page shows could not be read, the page says so where it would be ("Couldn't load", or "Not connected"),
 * with Retry, instead of staying blank or saying something untrue ("no history yet"). Retry reads it again. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

const SAID = { read: /^(没读到|Couldn’t load)$/, offline: /^(没连上|Not connected)$/, retry: /^(重试|Retry)$/ };
const HISTORY = { en: "History", zh: "历史" };

for (const locale of ["en", "zh"]) {
  test(`What a page could not read (${locale}): said where it would be, with Retry`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-read-test-"));
    const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
    const home = openHome({ dataDir, modules: [notes, createGoalsModule({ notes })], engine: { submit: async () => assert.fail("Unexpected engine call") } });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      server.closeAllConnections();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    let n = 0;
    const op = async (name, input) => {
      const answer = (await (await fetch(`${base}/api/ops/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `seed-${++n}`, input }) })).json()).result;
      assert.ok(answer && !answer.error, `${name}: ${JSON.stringify(answer)}`);
      return answer;
    };
    await op("note.create", { title: "Trip" });
    await op("note.create", { title: "Recipes" });
    await op("goal.create", { sentence: "Learn to sail", name: "Learn to sail" });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(6000);
    const broke = [];
    page.on("pageerror", (error) => broke.push(error.message));
    const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `read-${locale}-${name}.png`) }); };
    /** This query fails (status, or `abort`: the network is gone) until let go. */
    const failing = (query, how) => page.route(`**/api/queries/${query}`, (route) => how === "abort" ? route.abort("failed") : route.fulfill({ status: how, contentType: "application/json", body: "{}" }));
    const letGo = (query) => page.unroute(`**/api/queries/${query}`);
    const said = (scope) => scope.locator(".read-failed span").innerText();
    const row = (name) => page.locator(".nt-node .nt-name", { hasText: new RegExp(`^${name}$`) }).first();

    await page.goto(base + "/#p=note.list");
    await row("Trip").waitFor();

    // A page that could not be read says so where its words would be, not a blank page; Retry opens it.
    await failing("note.page", 500);
    await row("Trip").click();
    const where = page.locator(".nt-doc-wrap .read-failed");
    await where.waitFor();
    assert.match(await said(page.locator(".nt-doc-wrap")), SAID.read);
    assert.match(await where.locator("button").innerText(), SAID.retry);
    await shot("page");
    await letGo("note.page");
    await where.locator("button").click();
    await page.locator("input.nt-title").waitFor();
    assert.equal(await page.locator("input.nt-title").inputValue(), "Trip");
    assert.equal(await where.count(), 0);

    // History that could not be read is not "no history yet".
    await failing("note.history", 500);
    await page.locator(`button[aria-label="${HISTORY[locale]}"]`).first().click();
    const panel = page.locator(".nt-history");
    await panel.locator(".read-failed").waitFor();
    assert.match(await said(panel), SAID.read);
    await shot("history");
    await letGo("note.history");
    await panel.locator(".read-failed button").click();
    await panel.locator(".read-failed").waitFor({ state: "detached" });
    await panel.locator(".nt-history-head button").click();

    // Not reached at all: "Not connected", and Retry all the same (reading again does no harm).
    await failing("note.page", "abort");
    await row("Recipes").click();
    await where.waitFor({ timeout: 8000 });
    assert.match(await said(page.locator(".nt-doc-wrap")), SAID.offline);
    assert.equal(await where.locator("button").count(), 1);
    await letGo("note.page");
    await where.locator("button").click();
    await page.locator("input.nt-title").waitFor();
    assert.equal(await page.locator("input.nt-title").inputValue(), "Recipes");

    // A phone: the same line, in the page, on the screen.
    await page.setViewportSize({ width: 390, height: 780 });
    await failing("note.page", 500);
    await page.goto(base + "/#p=note.list");
    await page.reload();
    // On a phone the tree is folded away: the page is opened from Recent.
    await page.locator(".nt-row", { hasText: "Trip" }).first().click();
    await where.waitFor();
    const box = await where.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, "inside the screen");
    await shot("phone");
    await letGo("note.page");
    await page.setViewportSize({ width: 1180, height: 790 });

    // A goal that could not be read: said in the goal's column; Retry shows the goal.
    await failing("goal.detail", 500);
    await page.goto(base + "/#p=goal.home");
    await page.getByText("Learn to sail").first().click();
    const goal = page.locator(".gl-col .read-failed");
    await goal.waitFor();
    assert.match(await goal.locator("span").innerText(), SAID.read);
    await shot("goal");
    await letGo("goal.detail");
    await goal.locator("button").click();
    await goal.waitFor({ state: "detached" });

    assert.deepEqual(broke, [], "no error in the page");
  });
}
