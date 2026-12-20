/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/menus-close.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). style.md §8: a small menu a
 * button opens closes on a press anywhere outside it, on Escape, or on its own button pressed again; and Escape then
 * closes only the menu, not what it sits on (shell/useMenu.ts). Checked on the gear, a chat's ···, a links category's
 * ··· and a link card's ···, in English and Chinese, wide and on a phone. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createLinksModule, ensureTopic, saveClip } from "@zirma/module-links";
import { chrome, throwawayWorld, withoutNode } from "./browser.mjs";

const shots = process.env.SHOTS;
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `menus-close-${name}.png`) }); };

/** Opens the menu with `button`, then closes it each way: a press on `away` (outside it), Escape, the button again.
 * `hover`: what to point at first, for a ··· that shows only on its row while pointed at. */
async function closesEveryWay(page, button, menu, what, { away = page.locator(".topbar-title"), hover } = {}) {
  const open = async () => { if (hover) await hover.hover(); await button.click(); await menu.waitFor(); };
  await open();
  await away.click();
  await menu.waitFor({ state: "detached" }).catch(() => assert.fail(`${what}: a press outside closes it`));
  await open();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" }).catch(() => assert.fail(`${what}: Escape closes it`));
  await open();
  await button.click();
  await menu.waitFor({ state: "detached" }).catch(() => assert.fail(`${what}: pressing its button again closes it`));
}

const iso = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const conversation = (id, title, days) => ({
  id, title, createdAt: iso(days + 1), updatedAt: iso(days), archivedAt: null, model: null, thinking: null, busy: 0, attention: 0,
  lastGoal: title, projectId: null, mode: null, base: null,
});

for (const locale of ["en", "zh"]) {
  const zh = locale === "zh";

  test(`Menus (${locale}): the gear and a chat's ··· close outside, on Escape and on their button`, async (t) => {
    const browser = await chrome(t);
    const conversations = [conversation("c1", zh ? "搬家清单" : "Moving checklist", 0), conversation("c2", zh ? "跑步计划" : "Running plan", 1)];
    const state = {
      protocol: 1, cursor: 0, areas: [], receipts: {}, conversations, projects: [], proposals: [],
      settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [],
      views: { todo: [{ id: "list", title: "Todos" }] }, modules: { todo: { today: "2026-11-27", todos: [] } },
    };
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      page.setDefaultTimeout(5000);
      await withoutNode(page, state);
      await page.goto("https://zirma.test/#p=core.chat");
      await page.locator(".ch-row").first().waitFor();
      // A phone has no gear in its top bar (the dock's menu has settings).
      if (width > 600) await closesEveryWay(page, page.locator(".top-menu > button"), page.locator(".top-menu-card"), "the gear's menu");

      // A chat's ···: a press on another row's ··· moves the menu there; one menu at a time. (The lower row first: an
      // open menu hangs over the rows below it.)
      const row = (title) => page.locator(".ch-row", { hasText: title });
      const more = (title) => row(title).locator(".ch-more");
      // Outside: the page's title, or on a phone (no title in its bar) the empty list under the rows.
      const away = width > 600 ? page.locator(".topbar-title") : { click: () => page.mouse.click(width / 2, 560) };
      await closesEveryWay(page, more(conversations[0].title), row(conversations[0].title).locator(".ch-menu"), "a chat's ···", { hover: row(conversations[0].title), away });
      await row(conversations[1].title).hover();
      await more(conversations[1].title).click();
      await row(conversations[1].title).locator(".ch-menu").waitFor();
      await row(conversations[0].title).hover();
      await more(conversations[0].title).click();
      await row(conversations[0].title).locator(".ch-menu").waitFor();
      assert.equal(await page.locator(".ch-menu").count(), 1, "the menu moved to the other row");
      await shot(page, `chat-${locale}-${width}`);
      await page.close();
    }
  });

  test(`Menus (${locale}): a links category's ··· and a link card's ··· close outside, on Escape and on their button`, async (t) => {
    const browser = await chrome(t);
    const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
    const { serve } = throwawayWorld(t, `menus-close-${locale}`);
    const { home, base } = await serve({ modules: [links] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const study = ensureTopic(home.world, { name: zh ? "学习" : "Study" });
    assert.ok(!("error" in study), study.error);
    saveClip(home.world, { url: "https://example.com/roadmap", title: zh ? "系统设计路线图" : "System design roadmap", topicId: study.id });

    for (const width of [1180, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 790 }, locale: zh ? "zh-CN" : "en-US" });
      page.setDefaultTimeout(5000);
      await page.goto(base + "/#p=link.list");
      if (width > 600) {
        // The category's ··· sits in a wrap with its menu (display: contents): the row lays out as before.
        const side = page.locator(".side-host .lt-in-app");
        const node = side.locator(".lt-node", { hasText: zh ? "学习" : "Study" });
        await closesEveryWay(page, node.locator(".lt-more"), node.locator(".lt-menu"), "a category's ···", { hover: node });
        await node.hover();
        const [name, more] = await Promise.all([".lt-name", ".lt-more"].map((one) => node.locator(one).boundingBox()));
        const row = await node.boundingBox();
        assert.ok(name && more, "the name and the ··· are drawn");
        assert.ok(name.x + name.width <= more.x + 1, "the name, then the ···");
        assert.ok(more.x + more.width <= row.x + row.width + 1 && more.y >= row.y - 1 && more.y + more.height <= row.y + row.height + 1, "the ··· inside its row");
        await shot(page, `links-tree-${locale}`);
      }

      // A link's card (a pop-up over the page): a press elsewhere on the card closes its ··· menu and leaves the card;
      // Escape with the menu open closes the menu, and the card only on the next one.
      await page.locator(".lr-open").first().click();
      const card = page.locator(".lk-popcard");
      await card.waitFor();
      const button = card.locator(".lk-more-wrap > button");
      const menu = card.locator(".lt-menu");
      await closesEveryWay(page, button, menu, "a link card's ···", { away: { click: () => card.locator("div.lk-more").click({ position: { x: 2, y: 2 } }) } });
      assert.equal(await card.count(), 1, "the card stays while its menu closes");
      await button.click();
      await menu.waitFor();
      await shot(page, `links-card-${locale}-${width}`);
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
      assert.equal(await card.count(), 1, "Escape closed the menu, not the card under it");
      await page.keyboard.press("Escape");
      await card.waitFor({ state: "detached" });
      await page.close();
    }
  });
}
