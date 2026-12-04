/** Writing in a note on a computer: the block handle can be reached, Tab stays in the page, and Markdown and tables
 * pasted come in as Markdown and tables. Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

const shots = process.env.SHOTS;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): handle, Tab, pasted Markdown and tables`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-editing-test-"));
    const root = join(dataDir, "Notes");
    const home = openHome({
      dataDir, modules: [createNotesModule({ defaultRoot: root })],
      engine: { submit: async () => assert.fail("Unexpected engine call") },
    });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const made = await fetch(`${base}/api/ops/note.create`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: "seed", input: { title: "Lecture", parent: null } }),
    }).then(response => response.json());
    assert.ok(made.result?.id, JSON.stringify(made));
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, locale });
    page.setDefaultTimeout(5000);
    await page.goto(base + `/#p=note.list`);
    await page.locator(".nt-side .nt-node-main", { hasText: "Lecture" }).first().click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "Lecture");

    // The block handle: still there when the pointer crosses the gap to it.
    const doc = page.locator(".nt-doc");
    await doc.click();
    await page.keyboard.type("First line");
    const line = await doc.locator("p").first().boundingBox();
    await page.mouse.move(line.x + 40, line.y + line.height / 2);
    const handle = page.locator(".nt-handle");
    await handle.waitFor();
    const grip = await handle.boundingBox();
    for (let x = line.x + 40; x > grip.x + grip.width / 2; x -= 4) await page.mouse.move(x, line.y + line.height / 2);
    assert.ok(await handle.isVisible(), "the handle stays while the pointer crosses to it");

    // Tab: a tab between words, nothing at the start of a line, and the keys stay in the page.
    await doc.locator("p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.press("Tab");
    await page.keyboard.type("after");
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("nt-doc")), true, "Tab keeps the keys in the page");
    assert.equal(await doc.locator("p").first().textContent(), "First line\tafter");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("nt-doc")), true);

    // Pasted Markdown, as plain text (copied from a chat): read as Markdown, not as stars.
    const paste = (data) => doc.evaluate((node, data) => {
      const transfer = new DataTransfer();
      for (const [type, value] of Object.entries(data)) transfer.setData(type, value);
      node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    }, data);
    await paste({ "text/plain": "## Docker\n\nA **container** runs an `image`.\n\n- one\n- two\n" });
    await doc.locator("[data-level=\"2\"]", { hasText: "Docker" }).waitFor();
    assert.equal(await doc.locator("strong", { hasText: "container" }).count(), 1);
    assert.equal(await doc.locator("code", { hasText: "image" }).count(), 1);

    // A table from a web page, its cells holding paragraphs: one table, not one per cell.
    await page.keyboard.press("Enter");
    await paste({
      "text/html": "<table><thead><tr><th><p>Instruction</p></th><th><p>Does</p></th></tr></thead><tbody><tr><td><p><code>FROM</code></p></td><td><p>Picks the base image</p></td></tr><tr><td><p><code>RUN</code></p></td><td><p>Runs at build time</p><p>once</p></td></tr></tbody></table>",
      "text/plain": "Instruction\tDoes\nFROM\tPicks the base image\nRUN\tRuns at build time once",
    });
    await doc.locator(".nt-table").first().waitFor();
    assert.equal(await doc.locator(".nt-table").count(), 1, "one table");
    assert.equal(await doc.locator(".nt-table tr").count(), 3);
    assert.equal(await doc.locator(".nt-table tr").nth(2).locator("td").nth(1).textContent(), "Runs at build time once");
    if (shots) await page.screenshot({ path: join(shots, `notes-pasted-${locale}.png`) });

    const file = join(root, `${made.result.id}.md`);
    const deadline = Date.now() + 5000;
    while (!readFileSync(file, "utf8").includes("| `RUN` |") && Date.now() < deadline) await setTimeout(50);
    const saved = readFileSync(file, "utf8");
    assert.match(saved, /## Docker/);
    assert.match(saved, /A \*\*container\*\* runs an `image`\./, "no stars escaped");
    assert.doesNotMatch(saved, /\\\*/);
    assert.match(saved, /\| Instruction \| Does \|/);
    assert.match(saved, /First line\tafter/);
  });
}
