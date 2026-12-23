/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/settings-devices-follow.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/reads.md §6 (R4): Settings →
 * Devices, open on the Mac, follows the devices: one that pairs with the code shown comes into the list and the code
 * goes away; one removed elsewhere leaves it. In Chinese and English, wide and at a phone's width, nothing overlapping. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { listDevices, pairDevice, revokeDevice, updateSettings } from "@zirma/core";
import { chrome, throwawayWorld } from "./browser.mjs";

for (const locale of ["en", "zh"]) {
  test(`Settings (${locale}): the devices follow a pairing and a removal made elsewhere`, async (t) => {
    const browser = await chrome(t);
    const { serve } = throwawayWorld(t, "settings-devices-follow");
    const { home, base } = await serve({ modules: [] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    for (const width of [1180, 390]) {
      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 820 }, isMobile: phone, hasTouch: phone, locale: locale === "en" ? "en-US" : "zh-CN" });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `settings-devices-follow-${locale}-${width}-${name}.png`) }); };
      // This node has no Tailscale: remote access is played as on and serving, with the devices the world has.
      await page.route("**/api/remote", (route) => route.request().method() !== "GET" ? route.fallback() : route.fulfill({ json: {
        local: true, enabled: true, webLockEnabled: false, serving: true, url: "https://mac.example.ts.net", port: 443,
        tailscale: { installed: true, running: true, dnsName: "mac.example.ts.net", owner: null },
        devices: listDevices(home.world),
      } }));
      await page.route("**/api/remote/pairing", (route) => route.fulfill({ json: { code: "424242", url: "https://mac.example.ts.net/pair", expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() } }));

      await page.goto(`${base}/#p=core.settings`);
      await page.locator("#set-tab-devices").click();
      const pane = page.locator("#set-pane-devices");
      await pane.locator(".dev-none").waitFor();
      await pane.getByRole("button", { name: locale === "en" ? "Add a device" : "添加设备", exact: true }).click();
      await pane.locator(".dev-code", { hasText: "424242" }).waitFor();
      await shot("code");

      // The phone pairs with the code: its event has the list read again, and the spent code goes away.
      const name = `Phone ${width}`;
      const paired = pairDevice(home.world, { token: `token-${locale}-${width}`.padEnd(40, "x"), name, kind: "phone" });
      await pane.locator(".set-name", { hasText: name }).waitFor();
      await pane.locator(".dev-code").waitFor({ state: "detached" });
      await shot("paired");
      const overlapping = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll("#set-pane-devices .set-name, #set-pane-devices .set-note")].map((one) => one.getBoundingClientRect()).filter((box) => box.width > 0);
        return boxes.some((a, i) => boxes.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
      });
      assert.equal(overlapping, false, "names and notes overlap");

      // Removed elsewhere (in another window, on the phone itself): it leaves the list here.
      revokeDevice(home.world, paired.id);
      await pane.locator(".set-name", { hasText: name }).waitFor({ state: "detached" });
      await pane.locator(".dev-none").waitFor();
      await context.close();
    }
  });
}
