/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/settings-voice-name.e2e.mjs
 * (UI_DIST=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). There is one assistant, Zirma
 * unless the user names it (docs/design/rename-zirma.md §7): General has no Ana / Kata choice any more, and Settings →
 * Voice opens with its name and its voice. Checked in both languages, wide, at a narrow window and on a phone, for
 * text on top of other text. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const VOICES = [
  { id: "system:Tingting", name: "Tingting", engine: "system", lang: "zh" },
  { id: "system:Eddy (Chinese (China mainland))", name: "Eddy (Chinese (China mainland))", engine: "system", lang: "zh" },
  { id: "system:Samantha", name: "Samantha", engine: "system", lang: "en" },
];

for (const locale of ["en", "zh"]) {
  test(`Settings → Voice: the assistant's name, then its voice; no characters in General (${locale})`, async (t) => {
    const zh = locale === "zh";
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const settings = { locale, firstRunAt: "2026-11-01T00:00:00.000Z", pages: { order: [] }, assistantName: null,
      voice: { speakFigure: true, muted: false, voice: null, rate: 1, words: [] } };
    const state = { protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [], settings, runs: [], notices: [], automations: [], views: {}, modules: {} };
    const voice = {
      available: true, reason: null, loaded: false,
      speak: { available: true, reason: null, voices: VOICES, model: "absent", modelBytes: 2e9, current: zh ? "system:Tingting" : "system:Samantha",
        providers: [{ id: "elevenlabs", name: "ElevenLabs", keyUrl: "https://elevenlabs.io/app/settings/api-keys", key: null, error: null }] },
    };
    const saved = [];
    const dist = process.env.UI_DIST ? pathToFileURL(`${process.env.UI_DIST.replace(/\/$/, "")}/`) : new URL("../../ui/dist/", import.meta.url);
    const open = async (options) => {
      const page = await browser.newPage(options);
      page.setDefaultTimeout(5000);
      await page.route("**/*", async (route) => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        if (pathname === "/api/state") return route.fulfill({ json: state });
        if (pathname === "/api/remote") return route.fulfill({ json: { local: true } });
        if (pathname === "/api/device/web-lock") return route.fulfill({ json: { enabled: false, locked: false, expiresAt: null } });
        if (pathname === "/api/events") return route.fulfill({ status: 204 });
        if (pathname === "/api/voice") return route.fulfill({ json: voice });
        if (pathname === "/api/settings" && request.method() === "POST") {
          const { patch } = request.postDataJSON();
          saved.push(patch);
          return route.fulfill({ json: { ...settings, ...patch } });
        }
        if (pathname.startsWith("/api/")) return route.fulfill({ json: {} });
        return route.fulfill({ path: fileURLToPath(new URL(pathname.slice(1) || "index.html", dist)) });
      });
      await page.goto("https://zirma.test/#p=core.settings");
      return page;
    };
    const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/voice-name-${name}-${locale}.png`, fullPage: true }); };
    /** Text boxes in the pane on top of each other, and anything reaching past the window's right edge. */
    const untidy = (page, pane) => page.evaluate((selector) => {
      const items = [...document.querySelectorAll(`${selector} :is(.set-name, .set-note, .set-end > *, .chip)`)]
        .map((el) => ({ el, box: el.getBoundingClientRect() })).filter(({ box }) => box.width && box.height);
      let overlaps = 0;
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const { el: x, box: a } = items[i], { el: y, box: b } = items[j];
        if (x.contains(y) || y.contains(x)) continue;
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
      }
      const wide = [...document.querySelectorAll(`${selector} *`)].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length;
      return { overlaps, wide };
    }, pane);

    for (const viewport of [{ width: 1280, height: 900 }, { width: 700, height: 900 }]) {
      const page = await open({ viewport });
      const general = page.locator("#set-pane-general");
      await general.locator(".set-language").waitFor();
      assert.equal(await general.getByText(/Ana|Kata/).count(), 0, "no characters to pick");
      assert.equal(await general.locator("#assistant-name").count(), 0, "the name is under Voice now");

      await page.locator("#set-tab-voice").click();
      const pane = page.locator("#set-pane-voice");
      const name = pane.locator("#assistant-name");
      await name.waitFor();
      assert.equal(await name.getAttribute("placeholder"), "Zirma");
      assert.equal(await pane.locator(".set-row").first().locator(".set-name").textContent(), zh ? "名字" : "Name", "the name comes first");
      assert.equal(await pane.locator(".set-row").nth(1).locator(".set-name").textContent(), zh ? "声音" : "Voice", "then the voice");
      await shot(page, `${viewport.width}`);
      assert.deepEqual(await untidy(page, "#set-pane-voice"), { overlaps: 0, wide: 0 });

      await name.fill("Alfred");
      await Promise.all([page.waitForResponse((response) => response.url().endsWith("/api/settings")), pane.locator(".voice-name button[type=submit]").click()]);
      assert.deepEqual(saved.at(-1), { assistantName: "Alfred" });
      await page.close();
    }

    // A phone: the field goes under its label.
    const page = await open({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    await page.locator("#set-tab-voice").tap();
    const pane = page.locator("#set-pane-voice");
    await pane.locator("#assistant-name").waitFor();
    await shot(page, "phone");
    assert.deepEqual(await untidy(page, "#set-pane-voice"), { overlaps: 0, wide: 0 });
    await page.close();
  });
}
