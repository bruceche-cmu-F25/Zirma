/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-failed-action.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/errors.md §4.1: something you
 * do on a notes page that fails on the way (the home node broke, or was not reached) is said on the line above the
 * bar, and what you changed goes back. The action here is renaming a page. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

const SAID = {
  failed: /^(没做成|Didn’t work)$/,
  offline: /^(没连上|Not connected)$/,
};

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): a rename that fails on the way is said, and the title goes back`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-failed-test-"));
    const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
    const home = openHome({ dataDir, modules: [notes], engine: { submit: async () => assert.fail("Unexpected engine call") } });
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
    const seeded = await fetch(`${base}/api/ops/note.create`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "seed-1", input: { title: "Apple" } }) });
    assert.equal((await seeded.json()).result?.id, "Apple");
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;

    for (const width of [1180, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
      page.setDefaultTimeout(8000);
      const broke = [];
      page.on("pageerror", (error) => broke.push(error.message));
      await page.goto(`${base}/#p=note.list&item=Apple`);
      const title = page.locator(".nt-title");
      await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "Apple");
      const line = page.locator(".tell span");
      const rename = async (to) => { await title.fill(to); await title.blur(); };

      // The home node broke: "Didn't work", and the title is Apple again.
      await page.route("**/api/ops/note.move", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
      await rename("Apricot");
      await line.filter({ hasText: SAID.failed }).waitFor();
      await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "Apple");
      if (shots) await page.screenshot({ path: join(shots, `notes-failed-${locale}-${width}.png`) });

      // Not reached at all: "Not connected", and the title is Apple again.
      await page.unroute("**/api/ops/note.move");
      await page.route("**/api/ops/note.move", (route) => route.abort());
      await rename("Avocado");
      await line.filter({ hasText: SAID.offline }).waitFor({ timeout: 15000 });
      // The line and the bar under the page (the dock on a phone) do not share any room.
      const said = await page.locator(".tell").boundingBox();
      const bar = await page.locator(width < 768 ? ".dock" : ".ask-form, .ask").first().boundingBox();
      assert.ok(said && bar && said.y + said.height <= bar.y + 1, `the line sits above the bar (${width}px)`);
      await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "Apple");
      assert.deepEqual(broke, []);
      await page.close();
    }
  });
}
