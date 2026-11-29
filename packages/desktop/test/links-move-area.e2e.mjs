/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/links-move-area.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). links.md §4.10.1: a category at the
 * top sits in an area. Imported ones start in none, and an area with no category has no row to drag onto, so the
 * category's own menu moves it. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { listAreas, updateSettings } from "@zirma/core";
import { createLinksModule, ensureTopic, listTopics, saveClip, updateTopic } from "@zirma/module-links";
import { createHttpServer, openHome } from "@zirma/server";

test("Links: a top category's menu moves it to an area", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const links = createLinksModule({ fetcher: async url => ({ url }), icons: async () => null, covers: async () => null });
  const dataDir = mkdtempSync(join(tmpdir(), "zirma-links-area-test-"));
  const home = openHome({ dataDir, modules: [links], engine: { submit: async () => assert.fail("Unexpected engine call") } });
  const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
  const server = createHttpServer(home, { port: 0, uiDir });
  t.after(async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    home.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const topic = (input) => { const made = ensureTopic(home.world, input); assert.ok(!("error" in made), made.error); return made; };
  // As an import leaves them: at the top, in no area.
  const study = topic({ name: "Study" });
  const roadmaps = topic({ name: "Roadmaps", parentId: study.id });
  saveClip(home.world, { url: "https://example.com/a", title: "System design roadmap", topicId: roadmaps.id });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const shots = process.env.SHOTS;
  const areaOf = (id) => listTopics(home.world).find((one) => one.id === id)?.area;
  const overlapsIn = (page, selector) => page.evaluate((query) => {
    const boxes = [...document.querySelectorAll(query)].map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
    let hits = 0;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
    }
    return hits;
  }, selector);

  for (const locale of ["en", "zh"]) {
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    updateTopic(home.world, study.id, { area: "" });
    const areas = listAreas(home.world, locale);
    const noArea = locale === "en" ? "No area" : "没有领域";
    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(base + "/#p=link.list");
    const side = page.locator(".side-host .lt-in-app");
    await side.waitFor();
    assert.deepEqual(await side.locator(".lt-area .lt-name").allTextContents(), [noArea], "only the areas that hold a category are listed");

    // A category under another takes its parent's area: its menu does not offer one.
    await side.locator(".lt-node", { hasText: "Study" }).locator(".lt-twist").click();
    const child = side.locator(".lt-node", { hasText: "Roadmaps" });
    await child.hover();
    await child.locator(".lt-more").click();
    const items = await child.locator(".lt-menu [role=menuitem]").count();
    await page.keyboard.press("Escape");

    const top = side.locator(".lt-node", { hasText: "Study" });
    await top.hover();
    await top.locator(".lt-more").click();
    assert.equal(await top.locator(".lt-menu [role=menuitem]").count(), items + 2, "a top category also has a sub-category row and the area row");
    if (shots) await page.screenshot({ path: join(shots, `links-area-${locale}-menu.png`) });
    await top.locator(".lt-menu [role=menuitem]", { hasText: locale === "en" ? "Move to area" : "移到领域" }).click();

    // Every area with its colour, then none; where it is now is marked.
    const pick = page.locator(".lt-pick");
    await pick.waitFor();
    assert.deepEqual(await pick.locator(".lt-option").allTextContents(), [...areas.map((area) => area.name), noArea]);
    assert.equal(await pick.locator('.lt-option[aria-selected="true"]').textContent(), noArea);
    assert.equal(await overlapsIn(page, ".lt-pick h3, .lt-pick .lt-option, .lt-pick .lk-btn"), 0);
    if (shots) await page.screenshot({ path: join(shots, `links-area-${locale}-pick.png`), animations: "disabled" });

    // Picking one moves the category, and what is under it, there: the area gets its row in the tree.
    await pick.locator(".lt-option", { hasText: areas[2].name }).click();
    await pick.waitFor({ state: "detached" });
    await side.locator(".lt-area", { hasText: areas[2].name }).waitFor();
    assert.deepEqual(await side.locator(".lt-area .lt-name").allTextContents(), [areas[2].name]);
    assert.equal(areaOf(study.id), areas[2].id);
    assert.equal(areaOf(roadmaps.id), areas[2].id);
    if (shots) await page.screenshot({ path: join(shots, `links-area-${locale}-moved.png`) });

    // Where it is now is the marked one; picking it again changes nothing, and none takes it back out.
    await top.hover();
    await top.locator(".lt-more").click();
    await top.locator(".lt-menu [role=menuitem]", { hasText: locale === "en" ? "Move to area" : "移到领域" }).click();
    assert.equal(await pick.locator('.lt-option[aria-selected="true"]').textContent(), areas[2].name);
    if (shots) {
      await page.emulateMedia({ colorScheme: "dark" });
      await page.screenshot({ path: join(shots, `links-area-${locale}-dark.png`), animations: "disabled" });
      await page.emulateMedia({ colorScheme: "light" });
    }
    await pick.locator(".lt-option", { hasText: noArea }).click();
    await side.locator(".lt-area", { hasText: noArea }).waitFor();
    assert.equal(areaOf(study.id), undefined);

    // A narrow window: the card stays inside it and nothing in it overlaps. 740 is the narrowest that still has the
    // sidebar, and so the tree: a phone has neither.
    await page.setViewportSize({ width: 880, height: 700 });
    await top.hover();
    await top.locator(".lt-more").click();
    await top.locator(".lt-menu [role=menuitem]", { hasText: locale === "en" ? "Move to area" : "移到领域" }).click();
    await pick.waitFor();
    for (const width of [880, 740]) {
      await page.setViewportSize({ width, height: 640 });
      await pick.waitFor();
      assert.equal(await overlapsIn(page, ".lt-pick h3, .lt-pick .lt-option, .lt-pick .lk-btn"), 0);
      const box = await pick.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, `the card stays inside a ${width}px window`);
      if (shots) await page.screenshot({ path: join(shots, `links-area-${locale}-${width}.png`), animations: "disabled" });
    }
    await page.close();
  }
});
