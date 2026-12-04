/** The pages beside each other on Notes have an order to choose (yours, by name, by date added, last edited first),
 * which the tree and a page's sub-pages follow, and a previous and next page at each page's foot.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync } from "node:fs";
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
  test(`Notes (${locale}): page order and previous/next`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-order-test-"));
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
    let seeded = 0;
    const create = async (title, parent = null) => {
      const made = await fetch(`${base}/api/ops/note.create`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: `seed-${seeded++}`, input: { title, parent } }),
      }).then(response => response.json());
      assert.ok(made.result?.id, JSON.stringify(made));
      return made.result.id;
    };
    const course = await create("Course");
    // Made in this order (B, a, C), named and edited so each order differs: by name a, B, C; last edited first C, a, B.
    for (const title of ["B lecture", "a lecture", "C lecture"]) { await create(title, course); await setTimeout(10); }
    const old = Date.now() / 1000;
    utimesSync(join(root, course, "B lecture.md"), old - 300, old - 300);
    utimesSync(join(root, course, "a lecture.md"), old - 200, old - 200);
    utimesSync(join(root, course, "C lecture.md"), old - 100, old - 100);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, locale });
    page.setDefaultTimeout(5000);
    await page.goto(base + `/#p=note.list`);
    await page.locator(".nt-side .nt-node-main", { hasText: "Course" }).first().click();
    await page.locator(".nt-kids").waitFor();
    const words = locale === "en"
      ? { order: "Order", name: "By name", added: "By date added", modified: "Last edited first", place: "Your order", next: "Next", previous: "Previous" }
      : { order: "排序", name: "按名称", added: "按添加时间", modified: "最近修改的在前", place: "我排的顺序", next: "下一篇", previous: "上一篇" };
    const kids = () => page.locator(".nt-kid span").allTextContents();

    // Order: by name (numbers and case as a person reads them), by date added, then last edited first; the tree follows too.
    await page.getByRole("combobox", { name: words.order }).click();
    await page.getByRole("option", { name: words.name }).click();
    assert.deepEqual(await kids(), ["a lecture", "B lecture", "C lecture"]);
    await page.getByRole("combobox", { name: words.order }).click();
    await page.getByRole("option", { name: words.added }).click();
    assert.deepEqual(await kids(), ["B lecture", "a lecture", "C lecture"], "first added first");
    await page.getByRole("combobox", { name: words.order }).click();
    await page.getByRole("option", { name: words.modified }).click();
    assert.deepEqual(await kids(), ["C lecture", "a lecture", "B lecture"]);
    if (shots) await page.screenshot({ path: join(shots, `notes-order-${locale}.png`) });

    // Previous and next: the pages beside this one, in that order.
    await page.locator(".nt-kid", { hasText: "a lecture" }).click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "a lecture");
    await page.locator(".nt-side [role=group] .nt-node-main").first().waitFor();
    const tree = await page.locator(".nt-side [role=group] .nt-node-main").allTextContents();
    assert.deepEqual(tree.map((one) => one.trim()), ["C lecture", "a lecture", "B lecture"], "the tree shows the same order");
    const pager = page.locator(".nt-pager");
    assert.match(await pager.locator(".nt-pager-prev").innerText(), /C lecture/);
    assert.match(await pager.locator(".nt-pager-next").innerText(), /B lecture/);
    if (shots) await page.screenshot({ path: join(shots, `notes-pager-${locale}.png`) });
    await pager.locator(".nt-pager-next").click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "B lecture");
    assert.equal(await page.locator(".nt-pager-next").count(), 0, "the last page has no next");
    await page.locator(".nt-pager-prev").click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "a lecture");

    // Narrow: the previous and next page stay one small line, side by side, without overlapping.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.locator(".nt-pager").scrollIntoViewIfNeeded();
    const [prev, next] = await Promise.all([".nt-pager-prev", ".nt-pager-next"].map((one) => page.locator(one).boundingBox()));
    assert.ok(prev.height <= 32 && next.height <= 32, "small");
    assert.ok(Math.abs(prev.y - next.y) < 1 && prev.x + prev.width <= next.x, "one line, not overlapping");
    if (shots) await page.screenshot({ path: join(shots, `notes-pager-${locale}-narrow.png`) });
  });
}

