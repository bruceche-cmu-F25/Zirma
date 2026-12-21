/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/corner-tools.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). style.md §7: Settings at the
 * sidebar's foot under every sidebar, and in the top bar's ··· while the sidebar is folded; the ··· searches, keeps a
 * note and a link from any page without leaving it; the button beside it opens and closes Zirma's panel, and is dimmed,
 * not gone, on a page with no panel. In zh and en, light and dark, wide and narrow, with nothing overlapping. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { calendarModule } from "@zirma/module-calendar";
import { createLinksModule } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { chrome, settled, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: { note: "记一页笔记", link: "收一个链接", settings: "设置", search: "搜索", title: "搬家清单", lost: "重新连接中" },
  en: { note: "New note", link: "Save a link", settings: "Settings", search: "Search", title: "Moving list", lost: "Reconnecting" },
};

/** Things side by side in one row lie apart, and inside the window. */
async function tidy(page, what) {
  const wrong = await page.evaluate(() => {
    const out = [];
    for (const row of document.querySelectorAll(".topbar-lead, .topbar-main, .top-menu-go, .top-menu-row, .side-foot .nav-item, .quick-keep .ev-foot")) {
      const boxes = [...row.children].map((one) => one.getBoundingClientRect()).filter((box) => box.width);
      boxes.forEach((box, n) => { if (box.right > innerWidth + 1 || (n && box.left < boxes[n - 1].right - 1)) out.push(row.className + ": " + row.textContent); });
    }
    return out;
  });
  assert.deepEqual(wrong, [], what);
}

for (const locale of ["zh", "en"]) for (const width of [1280, 760]) test(`Corner (${locale}, ${width}px): Settings at the foot, the ··· and Zirma's button`, async (t) => {
  const say = WORDS[locale];
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "corner-tools");
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const { home, base } = await serve({ modules: [todoModule, calendarModule, createNotesModule({ defaultRoot: join(dataDir, "Notes") }), links] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const page = await browser.newPage({ viewport: { width, height: 800 }, locale, colorScheme: locale === "en" ? "dark" : "light" });
  page.setDefaultTimeout(5000);
  const shot = async (name) => { await settled(page); if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `corner-${locale}-${width}-${name}.png`) }); };
  const more = page.locator(".top-menu > button"), card = page.locator(".top-menu-card"), foot = page.locator(".side-foot .nav-item");
  const pick = async (label) => { await more.click(); await card.getByRole("menuitem", { name: label }).click(); await card.waitFor({ state: "detached" }); };
  const here = () => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("p"));

  await page.goto(base + "/#p=todo.list");
  await more.waitFor();
  // A narrow window starts with the sidebar folded away.
  if (!await foot.count()) await page.locator(".topbar-lead > .icon-btn").click();
  await foot.waitFor();
  const [bottom, line] = await foot.evaluate((one) => [innerHeight - one.getBoundingClientRect().bottom, getComputedStyle(one.parentElement).borderTopWidth]);
  assert.ok(bottom >= 0 && bottom <= 12, "at the very foot");
  assert.equal(line, "0px", "with no line over it");
  assert.equal(await page.locator(".sidebar .connection").count(), 0, "connected: nothing said");
  await more.click();
  await card.waitFor();
  assert.equal(await card.getByRole("menuitem", { name: say.settings }).count(), 0, "the sidebar has Settings, so the ··· does not");
  await tidy(page, "the menu open");
  await shot("menu");
  await page.keyboard.press("Escape");

  // A note, kept without leaving the page. Put away unsaved, its words are still there.
  await pick(say.note);
  const words = page.locator(".quick-keep textarea");
  await words.fill(`${say.title}\n- 1`);
  await page.keyboard.press("Escape");
  await page.locator(".quick-keep").waitFor({ state: "detached" });
  await pick(say.note);
  assert.equal(await words.inputValue(), `${say.title}\n- 1`);
  await tidy(page, "the note's card");
  await shot("note");
  await words.press("ControlOrMeta+Enter");
  await page.locator(".tell", { hasText: say.title }).waitFor();
  assert.equal(await page.locator(".quick-keep").count(), 0);
  assert.equal(await here(), "todo.list");
  const kept = home.world.db.prepare("SELECT id FROM note_pages").all().map((row) => row.id);
  assert.ok(kept.includes(say.title), JSON.stringify(kept));

  // A link, the same way. Words that are no address cannot be kept.
  await pick(say.link);
  const field = page.locator(".quick-keep input"), save = page.locator(".quick-keep button[type=submit]");
  await field.fill("not an address");
  assert.ok(await save.isDisabled());
  await field.fill("https://example.com/moving");
  await shot("link");
  await save.click();
  await page.locator(".quick-keep").waitFor({ state: "detached" });
  assert.equal(home.world.db.prepare("SELECT count(*) AS n FROM link_items WHERE url = 'https://example.com/moving'").get().n, 1);
  assert.equal(await here(), "todo.list");

  await pick(say.search);
  await page.locator(".palette").waitFor();
  await page.keyboard.press("Escape");

  // Zirma's panel, opened and closed by its button. (A narrow window folds the sidebar to make room.)
  const panel = page.locator(".topbar-main > button.icon-btn");
  await panel.click();
  await page.locator(".zirma").waitFor();
  assert.equal(await panel.getAttribute("aria-pressed"), "true");
  await tidy(page, "the panel open");
  await shot("panel");
  await panel.click();
  await page.locator(".zirma").waitFor({ state: "detached" });

  // Notes' own side column has Settings under it too; it opens at once.
  await page.goto(base + "/#p=note.list");
  await page.locator(".side-views[data-swap]").waitFor();
  await tidy(page, "Notes");
  await shot("notes");
  const at = (await more.boundingBox()).x;
  await foot.click();
  await page.locator(".settings").waitFor();
  assert.equal(await foot.getAttribute("aria-current"), "page");
  await shot("settings");

  // Chats has no panel: its button is dimmed where it was.
  await page.goto(base + "/#p=core.chat");
  await page.waitForFunction(() => document.querySelector(".topbar-main > button.icon-btn")?.disabled);
  assert.equal((await more.boundingBox()).x, at, "the ··· did not move");

  // Folded away, the sidebar takes its row with it: Settings is in the ···.
  await page.goto(base + "/#p=todo.list");
  await page.locator(".topbar-lead > .icon-btn").click();
  await foot.waitFor({ state: "detached" });
  await more.click();
  await tidy(page, "the menu, sidebar folded");
  await shot("folded");
  await card.getByRole("menuitem", { name: say.settings }).click();
  await page.locator(".settings").waitFor();
  assert.equal(await here(), "core.settings");
});

for (const locale of ["zh", "en"]) test(`Corner (${locale}): the home node out of reach is said on Settings' row`, async (t) => {
  const browser = await chrome(t);
  const { serve } = throwawayWorld(t, "corner-lost");
  const { home, base } = await serve({ modules: [todoModule] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale });
  // The stream of events breaks once it has been live.
  await context.addInitScript(() => {
    const Real = window.EventSource;
    window.EventSource = class extends Real { constructor(...args) { super(...args); window.cutStream = () => this.dispatchEvent(new Event("error")); } };
  });
  const page = await context.newPage();
  await page.goto(base + "/#p=todo.list");
  await page.locator(".side-foot").waitFor();
  await page.waitForFunction(() => !!window.cutStream);
  await page.evaluate(() => window.cutStream());
  await page.locator(".side-foot .connection", { hasText: WORDS[locale].lost }).waitFor({ timeout: 5000 });
  await tidy(page, "the row while the node is out of reach");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `corner-${locale}-lost.png`) });
});
