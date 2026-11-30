/** Run after npm run build:ui, with Chrome installed: node packages/desktop/test/errors-inline.e2e.mjs
 * A failure said in a place's own line (docs/design/errors.md §4.1, E5) is said like the bottom line says it: by its
 * code from the dictionary, never in the home node's English, which is only the tooltip. Settings → Connectors reads
 * a refusal with a code the dictionary does not know; Settings → Skills reads one that says the home node is busy.
 * Screenshots go to SHOTS when set. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const root = process.env.ZIRMA_UI_DIR ?? process.env.UI_DIST;
const dist = root ? pathToFileURL(`${root.replace(/\/$/, "")}/`) : new URL("../../ui/dist/", import.meta.url);
const shots = process.env.SHOTS?.replace(/\/$/, "");
const date = "2026-01-01T10:00:00Z";
const NODE_WORDS = "Could not start the server: spawn sample-mcp ENOENT";

const words = {
  zh: { failed: "没做成", busy: "没做成：正忙，等会儿再试" },
  en: { failed: "Didn’t work", busy: "Didn’t work: busy, try again shortly" },
};

for (const locale of ["zh", "en"]) {
  test(`a settings tab's own line says a refusal by its code, the home node's words only as the tooltip (${locale})`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage({ locale: locale === "zh" ? "zh-CN" : "en-US", serviceWorkers: "block", viewport: { width: 400, height: 860 } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const state = { protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [], projects: [],
      settings: { locale, firstRunAt: date }, devAccess: "allowed", proposals: [], automations: [], runs: [], notices: [] };
    await page.route("**/*", async (route) => {
      const { pathname } = new URL(route.request().url());
      if (!pathname.startsWith("/api/")) return route.fulfill({ path: fileURLToPath(new URL(pathname.slice(1) || "index.html", dist)) });
      const json = (body, status = 200) => route.fulfill({ status, json: body });
      switch (pathname) {
        case "/api/state": return json(state);
        case "/api/events": return route.fulfill({ status: 204 });
        case "/api/device/web-lock": return json({ enabled: false, locked: false, expiresAt: null });
        case "/api/remote": return json({ local: true });
        case "/api/connections/mcp": return json({ error: NODE_WORDS, code: "mcp_spawn" }, 400);
        case "/api/skills": return json({ error: "Another skills job is running", code: "busy" }, 409);
        default: return json({});
      }
    });

    await page.goto("https://zirma.test/#p=core.settings");
    await page.locator("#set-tab-connectors").click();
    const connectors = page.locator("#set-pane-connectors .problem").first();
    await connectors.waitFor();
    assert.equal((await connectors.textContent()).trim(), words[locale].failed);
    assert.equal(await connectors.locator("span").getAttribute("title"), NODE_WORDS, "the home node's words stay as the tooltip");
    if (shots) await page.screenshot({ path: `${shots}/inline-connectors-${locale}.png`, fullPage: true });

    await page.locator("#set-tab-skills").click();
    const skills = page.locator("#set-pane-skills .problem").first();
    await skills.waitFor();
    assert.equal((await skills.textContent()).trim(), words[locale].busy);
    if (shots) await page.screenshot({ path: `${shots}/inline-skills-${locale}.png`, fullPage: true });

    const shown = await page.locator("main").innerText();
    assert.ok(!shown.includes("ENOENT") && !shown.includes("skills job"), "no home node English on the page");
    // No text overlaps another in the pane at this width.
    const overlaps = await page.locator("#set-pane-skills").evaluate((pane) => {
      const boxes = [...pane.querySelectorAll("b, span, p, h3, h4, button, a")].filter((el) => el.children.length === 0 && el.textContent.trim())
        .map((el) => ({ text: el.textContent.trim(), r: el.getBoundingClientRect() })).filter(({ r }) => r.width && r.height);
      const out = [];
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].r, b = boxes[j].r;
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`${boxes[i].text} / ${boxes[j].text}`);
      }
      return out;
    });
    assert.deepEqual(overlaps, []);
    assert.deepEqual(errors, []);
  });
}
