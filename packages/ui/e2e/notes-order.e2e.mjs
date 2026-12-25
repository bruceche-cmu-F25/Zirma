/** The pages beside each other on Notes have an order to choose (yours, by name, by date added, last edited first),
 * which the tree and a page's sub-pages follow, and the previous and next page at its foot. Each level has its own:
 * the pages at the top on the tree's heading, the pages under a page beside them. A page deleted and taken back is in
 * the place it was dragged to.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { chrome } from "./browser.mjs";
import { fileURLToPath } from "node:url";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

const shots = process.env.SHOTS;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): page order and previous/next`, async (t) => {
    const browser = await chrome(t);
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-order-test-"));
    const root = join(dataDir, "Notes");
    const home = openHome({
      dataDir, modules: [createNotesModule({ defaultRoot: root })],
      engine: { submit: async () => assert.fail("Unexpected engine call") },
    });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../dist", import.meta.url));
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
    const op = (name, input) => fetch(`${base}/api/ops/${name}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: `seed-${seeded++}`, input }),
    }).then(response => response.json());
    const create = async (title, parent = null) => {
      const made = await op("note.create", { title, parent });
      assert.ok(made.result?.id, JSON.stringify(made));
      return made.result.id;
    };
    const course = await create("Course");
    // At the top, made after Course: by name Archive, Course, Reading; by date added Course, Reading, Archive.
    for (const title of ["Reading", "Archive"]) { await setTimeout(10); await create(title); }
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
      ? { order: "Order", kids: "Sub-page order", name: "By name", added: "By date added", modified: "Last edited first", place: "Your order", next: "Next", previous: "Previous", more: "More", remove: "Delete", undo: "Undo" }
      : { order: "排序", kids: "子页面排序", name: "按名称", added: "按添加时间", modified: "最近修改的在前", place: "我排的顺序", next: "下一篇", previous: "上一篇", more: "更多", remove: "删除", undo: "撤销" };
    const kids = (on = page) => on.locator(".nt-kid span").allTextContents();
    // Each device's orders, as the notes keep them (notes-seams.md §3.5): the level, then the order.
    const devices = () => home.world.db.prepare("SELECT DISTINCT device FROM note_orders ORDER BY device").all().map((row) => row.device);
    const rowsOf = (device) => home.world.db.prepare("SELECT level, sort FROM note_orders WHERE device = ? ORDER BY level").all(device).map((row) => [row.level, row.sort]);
    const until = async (check) => { for (const end = Date.now() + 3000; !check() && Date.now() < end;) await setTimeout(50); };
    const kept = (on) => on.evaluate(() => [localStorage.getItem("zirma.notes.orders"), localStorage.getItem("zirma.notes.order")]);

    // Order: by name (numbers and case as a person reads them), by date added, then last edited first; the tree follows too.
    await page.getByRole("combobox", { name: words.kids }).click();
    await page.getByRole("option", { name: words.name }).click();
    assert.deepEqual(await kids(), ["a lecture", "B lecture", "C lecture"]);
    await page.getByRole("combobox", { name: words.kids }).click();
    await page.getByRole("option", { name: words.added }).click();
    assert.deepEqual(await kids(), ["B lecture", "a lecture", "C lecture"], "first added first");
    await page.getByRole("combobox", { name: words.kids }).click();
    await page.getByRole("option", { name: words.modified }).click();
    assert.deepEqual(await kids(), ["C lecture", "a lecture", "B lecture"]);
    if (shots) await page.screenshot({ path: join(shots, `notes-order-${locale}.png`) });

    // The pages at the top have their own order, chosen on the tree's heading at its right end; the pages under
    // Course keep theirs.
    // The user's pages at the top: the tree's rows from its heading to the next (Zirma's, with 「关于你」).
    const top = (on = page) => on.locator(".nt-side .nt-side-scroll").evaluate((tree) => {
      const rows = [...tree.children];
      const from = rows.findIndex((row) => row.matches(".nt-label")) + 1;
      const to = rows.findIndex((row, i) => i >= from && row.matches(".nt-label"));
      return rows.slice(from, to === -1 ? undefined : to).filter((row) => row.matches("[role=treeitem]")).map((row) => row.querySelector(".nt-name").textContent);
    });
    assert.deepEqual(await top(), ["Archive", "Course", "Reading"], "never placed: by name");
    const heading = page.locator(".nt-side .nt-label").first();
    const chooser = heading.getByRole("combobox", { name: words.order });
    await chooser.click();
    await page.getByRole("option", { name: words.added }).click();
    assert.deepEqual(await top(), ["Course", "Reading", "Archive"]);
    assert.deepEqual(await kids(), ["C lecture", "a lecture", "B lecture"], "the pages under Course keep their own");
    assert.equal((await chooser.textContent()).trim(), words.added);
    const apart = async () => {
      const [name, choice, side] = await Promise.all([heading.locator("span").first().boundingBox(), chooser.boundingBox(), heading.boundingBox()]);
      assert.ok(name.x + name.width <= choice.x, "the heading's name, then the order, apart");
      assert.ok(choice.x + choice.width <= side.x + side.width + 0.5, "inside the side");
    };
    await apart();
    // Kept in the notes for this device, not in the browser: a reload keeps both.
    await until(() => devices().length === 1 && rowsOf(devices()[0]).length === 2);
    const mine = devices()[0];
    assert.deepEqual(rowsOf(mine), [["", "added"], [course, "modified"]]);
    assert.deepEqual(await kept(page), [null, null], "nothing in the browser");
    await page.reload();
    await page.locator(".nt-kids").waitFor();
    assert.deepEqual(await top(), ["Course", "Reading", "Archive"]);
    assert.deepEqual(await kids(), ["C lecture", "a lecture", "B lecture"]);
    if (shots) await page.screenshot({ path: join(shots, `notes-order-top-${locale}.png`) });

    // Previous and next: the pages beside this one, in that order, at the page's foot after its words
    // (notes-interaction.md §4.3); the top keeps only the path, the conversations and ···.
    await page.locator(".nt-kid", { hasText: "a lecture" }).click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "a lecture");
    await page.locator(".nt-side [role=group] .nt-node-main").first().waitFor();
    const tree = await page.locator(".nt-side [role=group] .nt-node-main").allTextContents();
    assert.deepEqual(tree.map((one) => one.trim()), ["C lecture", "a lecture", "B lecture"], "the tree shows the same order");
    const prev = page.locator(".nt-steps .nt-prev"), next = page.locator(".nt-steps .nt-next");
    assert.equal(await page.locator(".nt-top .nt-prev, .nt-top .nt-next").count(), 0, "not up top");
    assert.equal(await prev.innerText(), "C lecture");
    assert.equal(await next.innerText(), "B lecture");
    // Measured once the page has settled (after a reload or a new width it may still be laying out).
    const sitsAtFoot = async () => {
      let boxes;
      for (const until = Date.now() + 2000; ;) {
        const [left, right, words] = boxes = await Promise.all([prev.boundingBox(), next.boundingBox(), page.locator(".nt-doc").boundingBox()]);
        if ((left.y >= words.y + words.height && Math.abs(left.y - right.y) < 2) || Date.now() > until) break;
        await setTimeout(50);
      }
      const [left, right, words] = boxes;
      assert.ok(left.x + left.width <= right.x, "previous, then next");
      assert.ok(left.y >= words.y + words.height && Math.abs(left.y - right.y) < 2, "on one line under the words");
    };
    await sitsAtFoot();
    if (shots) await page.screenshot({ path: join(shots, `notes-steps-${locale}.png`), fullPage: true });
    await next.click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "B lecture");
    assert.equal(await next.count(), 0, "the last page has no next");
    await prev.click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "a lecture");
    await prev.click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "C lecture");
    assert.equal(await prev.count(), 0, "the first page has no previous");

    // Narrow: still one line at the foot, overlapping nothing.
    await next.click();
    await page.waitForFunction(() => document.querySelector(".nt-title")?.value === "a lecture");
    await page.setViewportSize({ width: 390, height: 800 });
    await next.waitFor();
    await sitsAtFoot();
    if (shots) await page.screenshot({ path: join(shots, `notes-steps-${locale}-narrow.png`) });

    // A phone's width: the tree is a drawer, and its heading holds its name and the longest order apart.
    await page.setViewportSize({ width: 320, height: 700 });
    await page.locator(".nt-only-narrow").first().click();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".nt-side")).transform === "none");
    await chooser.click();
    await page.getByRole("option", { name: words.modified }).click();
    assert.equal((await chooser.textContent()).trim(), words.modified);
    await apart();
    if (shots) await page.screenshot({ path: join(shots, `notes-order-top-${locale}-narrow.png`) });

    // Another browser that kept its orders itself, before the notes kept them: they are moved into the notes once,
    // for that browser alone, then forgotten there.
    const other = await browser.newPage({ viewport: { width: 1280, height: 860 }, locale });
    other.setDefaultTimeout(5000);
    await other.goto(base + `/#p=note.list`);
    await other.evaluate((course) => {
      localStorage.setItem("zirma.notes.orders", JSON.stringify({ all: "place", levels: { "": "added", [course]: "name" } }));
      localStorage.setItem("zirma.notes.order", "modified");
    }, course);
    await other.reload();
    await other.locator(".nt-side .nt-node-main", { hasText: "Course" }).first().click();
    await other.locator(".nt-kids").waitFor();
    assert.deepEqual(await top(other), ["Course", "Reading", "Archive"], "what it kept is shown at once");
    assert.deepEqual(await kids(other), ["a lecture", "B lecture", "C lecture"]);
    await until(() => devices().length === 2);
    const theirs = devices().find((device) => device !== mine);
    await until(() => rowsOf(theirs).length === 2);
    assert.deepEqual(rowsOf(theirs), [["", "added"], [course, "name"]]);
    assert.deepEqual(rowsOf(mine), [["", "modified"], [course, "modified"]], "this window's orders are its own");
    await other.waitForFunction(() => localStorage.getItem("zirma.notes.orders") === null && localStorage.getItem("zirma.notes.order") === null);
    // Only once: an order chosen after the move stays through a reload.
    await other.getByRole("combobox", { name: words.kids }).click();
    await other.getByRole("option", { name: words.added }).click();
    await until(() => rowsOf(theirs).some(([level, order]) => level === course && order === "added"));
    await other.reload();
    await other.locator(".nt-kids").waitFor();
    assert.deepEqual(await kids(other), ["B lecture", "a lecture", "C lecture"]);
    assert.deepEqual(rowsOf(theirs), [["", "added"], [course, "added"]]);

    // Dragged into an order of their own in another window: this one, open and at rest, follows without a reload.
    await other.getByRole("combobox", { name: words.kids }).click();
    await other.getByRole("option", { name: words.place }).click();
    await until(() => rowsOf(theirs).length === 1);
    assert.deepEqual(await kids(other), ["a lecture", "B lecture", "C lecture"], "not dragged yet: by name");
    await setTimeout(1000); // past the read a window makes once its stream opens, which would hide a change it was not told of
    const ordered = await op("note.order", { parent: course, ids: ["C lecture", "B lecture", "a lecture"].map((title) => `${course}/${title}`) });
    assert.equal(ordered.result?.ok, true, JSON.stringify(ordered));
    await other.waitForFunction(() => document.querySelector(".nt-kid span")?.textContent === "C lecture");
    assert.deepEqual(await kids(other), ["C lecture", "B lecture", "a lecture"]);
    // A page deleted, and taken back from the bottom line: it is in the place it was dragged to again.
    await other.locator(".nt-kid", { hasText: "B lecture" }).click();
    await other.waitForFunction(() => document.querySelector(".nt-title")?.value === "B lecture");
    await other.getByRole("button", { name: words.more, exact: true }).first().click();
    await other.getByRole("menuitem", { name: words.remove }).click();
    await other.locator(".tell button", { hasText: words.undo }).click();
    await other.waitForFunction(() => document.querySelector(".nt-title")?.value === "B lecture");
    const under = other.locator(".nt-side [role=group] .nt-node-main");
    await other.waitForFunction(() => document.querySelectorAll(".nt-side [role=group] .nt-node-main").length === 3);
    assert.deepEqual((await under.allTextContents()).map((one) => one.trim()), ["C lecture", "B lecture", "a lecture"], "back in its place");
    if (shots) await other.screenshot({ path: join(shots, `notes-order-back-${locale}.png`) });
  });
}

