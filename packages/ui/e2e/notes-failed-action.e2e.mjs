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
      const file = () => readFileSync(join(dataDir, "Notes", "Apple.md"), "utf8");
      assert.ok(file().includes(typed), "Retry saved the words");
      // A no that is not about the page (its disk is full): said as broken too, never as words that would not read
      // back, and the page goes on saving: what is typed next is tried again, without Retry.
      await page.route("**/api/notes/save", (route) => route.fulfill({ status: 400, json: { error: "ENOSPC: no space left on device, write" } }));
      await page.locator(".nt-doc").click();
      await page.keyboard.press("Meta+ArrowDown");
      await page.keyboard.type(" full");
      await banner.locator("span").filter({ hasText: SAID.saveBroke }).waitFor();
      // It may go on saying no (a file that may not be written), so the words can go to a new page too.
      const parts = await banner.locator("span, button").evaluateAll((all) => all.map((one) => { const box = one.getBoundingClientRect(); return { text: one.textContent, left: box.left, right: box.right, top: box.top, bottom: box.bottom }; }));
      assert.match(parts.slice(1).map((one) => one.text).join("|"), /^(Retry\|Save as a new page|重试\|另存一页)$/);
      assert.ok(parts.every((one, i) => one.right <= width && parts.slice(i + 1).every((two) => one.right <= two.left || two.right <= one.left || one.bottom <= two.top || two.bottom <= one.top)), `nothing on the banner overlaps (${width}px)`);
      if (shots) await page.screenshot({ path: join(shots, `notes-save-refused-${locale}-${width}.png`) });
      await page.unroute("**/api/notes/save");
      await page.keyboard.type(" again");
      await banner.waitFor({ state: "detached" });
      assert.ok(file().includes(`${typed} full again`), "the next change saved both");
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

test("Notes saves words typed as this browser locked, on a page left by then, once it is unlocked", async (t) => {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "notes-locked");
  const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })] });
  for (const title of ["Apple", "Berry"]) await op("note.create", { title, body: title + " original\n" });
  updateSettings(home.world, { locale: "en", firstRunAt: new Date().toISOString() });
  const page = await browser.newPage({ viewport: { width: 1180, height: 790 } });
  page.setDefaultTimeout(7000);
  // The home node's web password: once locked, every save is refused until this browser is unlocked.
  let locked = false, refused = 0;
  const lock = () => ({ json: { enabled: locked, locked, expiresAt: null } });
  await page.route("**/api/device/web-lock", (route) => route.fulfill(lock()));
  await page.route("**/api/device/unlock", (route) => { locked = false; return route.fulfill(lock()); });
  await page.route("**/api/notes/save", (route) => {
    if (!locked) return route.fallback();
    refused++;
    return route.fulfill({ status: 423, json: { error: "Unlock this browser to use Zirma.", code: "web_locked" } });
  });
  await page.goto(base + "/#p=note.list&item=Berry");
  const doc = page.locator(".nt-doc");
  await doc.getByText("Berry original").waitFor();
  await page.evaluate(() => { location.hash = "p=note.list&item=Apple"; });
  await doc.getByText("Apple original").waitFor();
  await doc.click();
  await page.keyboard.press("Meta+ArrowDown");
  locked = true;
  await page.keyboard.type(" edit");
  await page.goBack();
  const password = page.locator(".web-password-form input");
  await password.waitFor();
  // Still locked when the words are tried again from here (a few seconds on): refused, and not given up on.
  for (let tries = 0; refused < 2; tries++) {
    assert.ok(tries < 80, "tried again while locked");
    await page.waitForTimeout(100);
  }
  await password.fill("test");
  await password.press("Enter");
  await doc.getByText("Berry original").waitFor();
  // Saved from here: Apple is not opened again.
  await page.locator(".tell").filter({ hasText: "Saved: Apple" }).waitFor({ timeout: 20000 });
  assert.match(readFileSync(join(dataDir, "Notes", "Apple.md"), "utf8"), /Apple original edit/);
  assert.equal(await page.locator(".nt-title").inputValue(), "Berry");
});

for (const [locale, width] of [["en", 390], ["zh", 390]]) {
  test(`Notes (${locale}, ${width}px): words not saved when Notes closes are said, and saved later: ${locale === "en" ? "from wherever the user is, a reload asking first" : "by the page, opened from the line"}`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-held");
    const { home, base, op } = await serve({ modules: [createNotesModule({ defaultRoot: join(dataDir, "Notes") })] });
    await op("note.create", { title: "Apple", body: "Apple original\n" });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const page = await browser.newPage({ viewport: { width, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(8000);
    const broke = [];
    page.on("pageerror", (error) => broke.push(error.message));
    const asked = [];
    page.on("dialog", (dialog) => { asked.push(dialog.type()); void dialog.dismiss(); });
    await page.goto(base + "/#p=note.list&item=Apple");
    const doc = page.locator(".nt-doc");
    await doc.getByText("Apple original").waitFor();
    await page.route("**/api/notes/save", (route) => route.abort());
    await doc.click();
    await page.keyboard.press("Meta+ArrowDown");
    await page.keyboard.type(" kept");
    await page.locator(".nt-banner[role=alert]").waitFor({ timeout: 15000 });

    // Another module: the page closes with its words not saved, and the bottom line says so, with the page to open.
    await page.evaluate(() => { location.hash = "p=core.today"; });
    const line = page.locator(".tell");
    await line.filter({ hasText: locale === "en" ? "Not saved, will retry: Apple" : "还没存上，稍后自动存：Apple" }).waitFor({ timeout: 15000 });
    const said = await line.boundingBox();
    assert.ok(said && said.x >= 0 && said.x + said.width <= width + 1, "the line fits the window");
    assert.ok(await line.evaluate((el) => [...el.children].every((child, i, all) => !all.slice(i + 1).some((other) => {
      const a = child.getBoundingClientRect(), b = other.getBoundingClientRect();
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    }))), "nothing on the line overlaps");
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-held-${locale}-${width}.png`) });

    if (locale === "en") {
      // A reload asks first while the words are only in this window.
      await page.evaluate(() => { location.reload(); });
      await new Promise((resolve) => setTimeout(resolve, 500));
      assert.deepEqual(asked, ["beforeunload"]);
      // Connected again: saved from here, without opening the page, and said.
      await page.unroute("**/api/notes/save");
      await line.filter({ hasText: "Saved: Apple" }).waitFor({ timeout: 15000 });
      assert.match(readFileSync(join(dataDir, "Notes", "Apple.md"), "utf8"), /Apple original kept/);
      await page.reload();
      assert.deepEqual(asked, ["beforeunload"], "nothing held: the reload did not ask");
    } else {
      // Look opens the page with the words in it, and it saves them itself once it can.
      await line.getByRole("button").click();
      await doc.getByText("Apple original kept").waitFor();
      await page.unroute("**/api/notes/save");
      const banner = page.locator(".nt-banner[role=alert]");
      if (await banner.count()) await banner.getByRole("button").click();
      await page.waitForFunction(() => !document.querySelector(".nt-banner[role=alert]"));
      await expectFile(() => readFileSync(join(dataDir, "Notes", "Apple.md"), "utf8"), /Apple original kept/);
    }
    assert.deepEqual(broke, []);
  });
}

async function expectFile(read, pattern) {
  for (let i = 0; i < 50 && !pattern.test(read()); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.match(read(), pattern);
}
