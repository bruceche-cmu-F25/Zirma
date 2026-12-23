/** After building the UI, run `node packages/ui/e2e/dev-process-stop.e2e.mjs` with Chrome installed (SHOTS=<dir> to keep
 * screenshots). errors.md §4.6: a dev server that could not be stopped is said in the processes' own line, not let go
 * without a word; the next try that works takes the line away. In Chinese and English, wide and at a phone's width. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

for (const locale of ["en", "zh"]) {
  for (const width of [1280, 390]) {
    test(`Code (${locale}, ${width}): a process that could not be stopped is said`, async (t) => {
      const browser = await chrome(t);
      const phone = width < 600;
      const page = await browser.newPage({ locale: locale === "en" ? "en-US" : "zh-CN", serviceWorkers: "block", viewport: { width, height: 820 }, isMobile: phone, hasTouch: phone });
      page.setDefaultTimeout(6000);
      const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `dev-process-stop-${locale}-${width}-${name}.png`) }); };
      const date = "2026-01-01T10:00:00Z";
      const project = { id: "app", name: "App", createdAt: date, trustedAt: date, path: "/sample/app" };
      const conversation = { id: "work", title: "Fix the sign-in", projectId: project.id, mode: "edits", model: null, thinking: null,
        base: "abc", archivedAt: null, createdAt: date, updatedAt: date, busy: 0, attention: 0, lastGoal: null };
      await withoutNode(page, { protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [conversation], projects: [project],
        settings: { locale, firstRunAt: date }, devAccess: "allowed", proposals: [], automations: [], runs: [], notices: [] });
      const server = { id: "p1", command: "npm run dev", name: "dev server", by: "user", startedAt: date, exit: null, endedAt: null, url: "http://localhost:5173/" };
      let stops = 0;
      await page.route("**/api/**", (route) => {
        const { pathname } = new URL(route.request().url());
        const json = (value, status = 200) => route.fulfill({ status, json: value });
        if (pathname === "/api/models") return json({ models: [] });
        if (pathname === "/api/conversations/work") return json({ conversation, runs: [], activity: {}, receipts: {} });
        if (pathname.endsWith("/changes")) return json({ files: [], base: "abc", branch: null });
        if (pathname.endsWith("/processes")) return json({ processes: [server] });
        // The first stop breaks on the home node; the second gets through.
        if (pathname.endsWith("/processes/p1/stop")) return ++stops === 1 ? json({ error: "Request failed" }, 500) : json({});
        return route.fallback();
      });

      await page.goto("https://zirma.test/#p=core.dev&s=work");
      if (phone) await page.locator(".dev-panel-toggle").click();
      const stop = page.getByRole("button", { name: locale === "en" ? "Stop dev server" : "停止 dev server" });
      await stop.click();
      const problem = page.locator(".dev-procs ~ .problem[role=alert], .dev-proc-add ~ .problem[role=alert]");
      await problem.waitFor();
      assert.ok((await problem.textContent()).trim().length > 0);
      await problem.scrollIntoViewIfNeeded();
      await shot("said");
      await stop.click();
      await problem.waitFor({ state: "detached" });
      assert.equal(stops, 2);
    });
  }
}
