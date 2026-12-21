/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-failed-action.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/errors.md §4.1: something you
 * do on a notes page that fails on the way (the home node broke, or was not reached) is said on the line above the
 * bar, and what you changed goes back. The action here is renaming a page. A save that fails on the way is said on the
 * page by its kind, with Retry. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const SAID = {
  failed: /^(没做成|Didn’t work)$/,
  offline: /^(没连上|Not connected)$/,
  saveBroke: /^(没存上：出了点问题。改动都在这里。|Not saved: Something went wrong\. Your changes are still here\.)$/,
  saveOffline: /^(连不上主节点，还没存上。改动都在这里。|Can’t reach the home node, so this isn’t saved yet\. Your changes are still here\.)$/,
};

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): a rename that fails on the way is said, and the title goes back`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-failed");
    const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
    const { home, base } = await serve({ modules: [notes] });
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

      // A save that breaks on the way is said as broken, not as "can't reach"; Retry saves once it can.
      const banner = page.locator(".nt-banner[role=alert]");
      const typed = `Kept ${locale} ${width}`;
      await page.route("**/api/notes/save", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
      await page.locator(".nt-doc").click();
      await page.keyboard.press("Meta+ArrowDown");
      await page.keyboard.type(typed);
      await banner.locator("span").filter({ hasText: SAID.saveBroke }).waitFor();
      if (shots) await page.screenshot({ path: join(shots, `notes-save-failed-${locale}-${width}.png`) });
      await page.unroute("**/api/notes/save");
      // Not reached at all: said as that.
      await page.route("**/api/notes/save", (route) => route.abort());
      await banner.getByRole("button").click();
      await banner.locator("span").filter({ hasText: SAID.saveOffline }).waitFor({ timeout: 15000 });
      const box = await banner.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `the banner fits the page (${width}px)`);
      await page.unroute("**/api/notes/save");
      await banner.getByRole("button").click();
      await banner.waitFor({ state: "detached" });
      assert.ok(readFileSync(join(dataDir, "Notes", "Apple.md"), "utf8").includes(typed), "Retry saved the words");
      assert.deepEqual(broke, []);
      await page.close();
    }
  });
}

test("Notes keeps the current editor when a save fails during navigation, then lets Retry save before leaving", async (t) => {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "notes-leave");
  const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })] });
  await op("note.create", { title: "Apple", body: "Original\n" });
  await op("note.create", { title: "Berry", parent: "Apple", body: "Child\n" });
  updateSettings(home.world, { locale: "en", firstRunAt: new Date().toISOString() });
  const page = await browser.newPage({ viewport: { width: 390, height: 790 } });
  page.setDefaultTimeout(7000);
  await page.goto(base + "/#p=note.list&item=Apple");
  const doc = page.locator(".nt-doc"), child = page.locator(".nt-kid", { hasText: "Berry" });
  const banner = page.locator(".nt-banner[role=alert]");
  await page.route("**/api/notes/save", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await doc.click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type(" my draft");
  await banner.waitFor();
  const retried = page.waitForResponse("**/api/notes/save");
  await child.click();
  await retried;
  await page.waitForFunction(() => !document.querySelector(".nt-title") || document.querySelector(".nt-banner[role=alert]"));
  assert.equal(await page.locator(".nt-title").inputValue(), "Apple");
  assert.match(await doc.textContent(), /my draft/);
  await page.unroute("**/api/notes/save");
  await banner.getByRole("button").click();
  await banner.waitFor({ state: "detached" });
  await child.click();
  await doc.getByText("Child").waitFor();
  assert.match(readFileSync(join(dataDir, "Notes", "Apple.md"), "utf8"), /my draft/);
});

test("Notes recovers unsaved words after history navigation and saves them on the original page", async (t) => {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "notes-history");
  const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })] });
  for (const title of ["Apple", "Berry"]) await op("note.create", { title, body: title + " original\n" });
  updateSettings(home.world, { locale: "zh", firstRunAt: new Date().toISOString() });
  const page = await browser.newPage({ viewport: { width: 1180, height: 790 } });
  page.setDefaultTimeout(7000);
  await page.goto(base + "/#p=note.list&item=Berry");
  const doc = page.locator(".nt-doc");
  await doc.getByText("Berry original").waitFor();
  // Following a deep link adds a browser history entry even for two notes in the same view.
  await page.evaluate(() => { location.hash = "p=note.list&item=Apple"; });
  await doc.getByText("Apple original").waitFor();
  await page.route("**/api/notes/save", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await doc.click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type(" edit");
  await page.locator(".nt-banner[role=alert]").waitFor();
  await page.goBack();
  await doc.getByText("Berry original").waitFor();
  await page.unroute("**/api/notes/save");
  const retry = page.waitForResponse("**/api/notes/save");
  await page.locator(".nt-side .nt-node-main", { hasText: "Apple" }).first().click();
  await doc.getByText("Apple original edit").waitFor();
  assert.equal((await retry).status(), 200);
  assert.match(readFileSync(join(dataDir, "Notes", "Apple.md"), "utf8"), /Apple original edit/);
  assert.doesNotMatch(readFileSync(join(dataDir, "Notes", "Berry.md"), "utf8"), /edit/);
});
