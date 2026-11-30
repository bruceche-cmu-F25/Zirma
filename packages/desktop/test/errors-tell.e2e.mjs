/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/errors-tell.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/errors.md §4.1–4.3 (E2): a
 * request you made that did not work is said in one line just above the bar under the page (above the dock on a
 * phone), by its code and never in the home node's own words, with Retry only where trying again could help; not
 * reaching the home node is "Not connected", with nothing to press. The request here is saving the language. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { todoModule } from "@zirma/module-todo";
import { createHttpServer, openHome } from "@zirma/server";

/** The interface switches language as you press, so the line can be in either. */
const SAID = {
  busy: /^(没做成：正忙，等会儿再试|Didn’t work: busy, try again shortly)$/,
  failed: /^(没做成|Didn’t work)$/,
  offline: /^(没连上|Not connected)$/,
  retry: /^(重试|Retry)$/,
};
/** No two of these boxes share any room. */
const apart = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

for (const locale of ["en", "zh"]) {
  test(`A request that did not work (${locale}): said above the bar, by its code, with Retry where it helps`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-tell-test-"));
    const home = openHome({ dataDir, modules: [todoModule], engine: { submit: async () => assert.fail("Unexpected engine call") } });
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
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(6000);
    // The interface itself never breaks on the way (switching the language from a phone's sidebar once blanked it).
    const broke = [];
    page.on("pageerror", (error) => broke.push(error.message));
    const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `tell-${locale}-${name}.png`) }); };
    /** The home node answers saving the language with this, until `let go`. */
    const answer = async (status, body) => {
      await page.unroute("**/api/settings");
      await page.route("**/api/settings", (route) => route.request().method() === "POST"
        ? route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })
        : route.continue());
    };
    const letGo = () => page.unroute("**/api/settings");
    /** Switches the language: from the gear's menu at the top, or (a phone) from the foot of the sidebar. */
    const switchLanguage = async (phone = false) => {
      if (phone) {
        await page.locator(".dock-tabs > button").first().click();
        await page.locator(".sidebar .lang").click();
        // Close the sidebar by the strip of page beside it, if it is still open.
        const scrim = page.locator(".scrim");
        if (await scrim.count()) { const size = await scrim.boundingBox(); if (size) await page.mouse.click(size.x + size.width - 8, size.y + size.height / 2); }
        return;
      }
      if (!(await page.locator("button[role=radio][lang]").first().isVisible())) await page.locator("button[aria-haspopup=menu]").click();
      await page.locator("button[role=radio][lang][aria-checked=false]").click();
      await page.keyboard.press("Escape");
    };
    const line = page.locator(".tell");
    const lineText = () => line.locator("span").innerText();
    /** Waits until the line says this (an earlier line may still be up: the newest takes its place). */
    const saying = async (said, timeout = 6000) => {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        if (await line.count() && said.test(await lineText().catch(() => ""))) return;
        await page.waitForTimeout(50);
      }
      assert.match(await line.count() ? await lineText() : "(no line)", said);
    };
    const box = (locator) => locator.boundingBox();

    await page.goto(base + "/#p=todo.list");
    await page.locator(".ask-form, .ask").first().waitFor();

    // Refused with a code it knows, one that may pass: why, and Retry; Retry is the same request again.
    await answer(409, { error: "Busy saving settings", code: "busy" });
    await switchLanguage();
    await saying(SAID.busy);
    assert.match(await line.locator("button").innerText(), SAID.retry);
    assert.equal(await line.getAttribute("role"), "alert");
    const [said, bar, column] = await Promise.all([box(line), box(page.locator(".ask-form, .ask").first()), box(page.locator("main.page"))]);
    assert.ok(said.y + said.height <= bar.y + 1, "the line is above the bar under the page");
    assert.ok(said.x >= column.x && said.x + said.width <= column.x + column.width, "and inside the page's column");
    await shot("busy");
    await letGo();
    const before = await page.evaluate(() => document.documentElement.lang);
    await line.locator("button").click();
    await line.waitFor({ state: "detached" });
    await page.waitForFunction(async (want) => {
      const state = await (await fetch("/api/state?modules=0")).json();
      return (state.settings?.locale ?? "").startsWith(want.slice(0, 2));
    }, before);

    // Something broke: "didn't work", and Retry.
    await answer(500, {});
    await switchLanguage();
    await saying(SAID.failed);
    assert.equal(await line.locator("button").count(), 1);
    await letGo();
    await line.locator("button").click();
    await line.waitFor({ state: "detached" });

    // Refused for a reason it has no words for: "didn't work", nothing to press, the home node's English only on hover.
    await answer(400, { error: "The folder needs a full path", code: "bad_name" });
    await switchLanguage();
    await saying(SAID.failed);
    assert.equal(await line.locator("button").count(), 0, "trying again would only be refused again");
    assert.equal(await line.locator("span").getAttribute("title"), "The folder needs a full path");
    assert.doesNotMatch(await lineText(), /folder|path/);

    // A narrow window: the line stays in the page's column, clear of the bar.
    await page.setViewportSize({ width: 760, height: 700 });
    await answer(409, { error: "Busy", code: "busy" });
    await switchLanguage();
    await saying(SAID.busy);
    const [narrow, narrowBar, narrowColumn] = await Promise.all([box(line), box(page.locator(".ask-form, .ask").first()), box(page.locator("main.page"))]);
    assert.ok(narrow.x >= narrowColumn.x - 1 && narrow.x + narrow.width <= narrowColumn.x + narrowColumn.width + 1, "inside the column at 760");
    assert.ok(apart(narrow, narrowBar), "clear of the bar at 760");
    await shot("narrow");
    await letGo();

    // A phone: no bar under the page, the dock floats at its foot; the line clears the dock.
    await page.setViewportSize({ width: 390, height: 780 });
    await page.reload();
    await page.locator(".dock-tabs").waitFor();
    await answer(409, { error: "Busy", code: "busy" });
    await switchLanguage(true);
    await saying(SAID.busy);
    const [onPhone, dock] = await Promise.all([box(line), box(page.locator(".dock"))]);
    assert.ok(onPhone.y + onPhone.height <= dock.y + 1, "above the dock");
    assert.ok(onPhone.x >= 0 && onPhone.x + onPhone.width <= 390, "inside the screen");
    await shot("phone");
    await letGo();

    // Not reaching the home node at all: "not connected", nothing to press.
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await page.setViewportSize({ width: 1180, height: 790 });
    await switchLanguage();
    await saying(SAID.offline, 8000);
    assert.equal(await line.locator("button").count(), 0);
    assert.equal(await line.getAttribute("role"), "status");
    await shot("offline");
    assert.deepEqual(broke, [], "no error in the page");
  });
}
