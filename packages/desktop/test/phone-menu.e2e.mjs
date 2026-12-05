/** The sidebar's sheet on a phone (the dock's three lines): rows a finger can hit (44px or more), no words cut off or
 * lying over each other, inside the screen, in Chinese and English at 320 and 390 px. The line at the foot of the
 * window (Tell) is not drawn over it. Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { calendarModule } from "@zirma/module-calendar";
import { createLinksModule } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";
const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
for (const locale of ["zh", "en"]) for (const width of [320, 390]) test(`Phone menu (${locale}, ${width}px): rows a finger can hit, nothing cut off or overlapping`, async (t) => {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "phone-menu");
  const { home, base } = await serve({ modules: [todoModule, calendarModule, createNotesModule({ defaultRoot: join(dataDir, "Notes") }), createLinksModule()] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, locale });
  await page.goto(base + "/#p=note.list");
  await page.locator(".dock").waitFor();
  await page.locator(".dock-tabs button").first().tap();
  await page.waitForTimeout(600);
  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `phone-menu-${locale}-${width}${name}.png`) }); };
  await shot("");
  await page.locator(".sidebar .nav").evaluate((nav) => nav.scrollTo(0, nav.scrollHeight));
  await page.waitForTimeout(200);
  await shot("-end");
  assert.equal(await page.locator(".tell-anchor").evaluate((one) => getComputedStyle(one).visibility), "hidden", "no line over the sheet");
  const boxes = await page.locator(".sidebar .nav-item, .sidebar .nav-label, .sidebar .nav-foot > *, .sidebar .nav-top > *").evaluateAll((all) => all.map((one) => { const b = one.getBoundingClientRect(); return { t: one.textContent, x: b.x, y: b.y, width: b.width, height: b.height }; }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(apart(boxes[i], boxes[j]), `${boxes[i].t} / ${boxes[j].t}`);
  const rows = await page.locator(".sidebar .nav-item").evaluateAll((all) => all.map((one) => [one.getBoundingClientRect().height, one.scrollWidth <= one.clientWidth]));
  assert.ok(rows.every(([height, fits]) => height >= 44 && fits), `every row 44px or more, its words whole: ${JSON.stringify(rows)}`);
  assert.ok(await page.evaluate(() => document.querySelector(".sidebar").getBoundingClientRect().right <= innerWidth), "the sheet is inside the screen");
});
