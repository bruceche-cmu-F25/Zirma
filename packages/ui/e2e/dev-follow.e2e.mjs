/** After building the UI, run `node packages/ui/e2e/dev-follow.e2e.mjs` with Chrome installed (SHOTS=<dir> to keep
 * screenshots). docs/design/reads.md §6 (R4): a development session's panel follows its branch. Committed and pushed
 * outside Zirma (in the user's own terminal), and a pull request opened on GitHub: when the window comes back, the
 * line under the buttons says how many commits are not pushed now, and links the pull request. In Chinese and English.
 * It follows a run that stops as well, stopped by the user included. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

for (const locale of ["en", "zh"]) {
  test(`Code (${locale}): the branch line follows a commit and a pull request made outside Zirma`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ locale: locale === "en" ? "en-US" : "zh-CN", serviceWorkers: "block", viewport: { width: 1280, height: 820 } });
    page.setDefaultTimeout(6000);
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `dev-follow-${locale}-${name}.png`) }); };
    const date = "2026-01-01T10:00:00Z";
    const project = { id: "app", name: "App", createdAt: date, trustedAt: date, path: "/sample/app" };
    const conversation = { id: "work", title: "Fix the sign-in", projectId: project.id, mode: "edits", model: null, thinking: null,
      base: "abc", archivedAt: null, createdAt: date, updatedAt: date, busy: 0, attention: 0, lastGoal: null };
    await withoutNode(page, { protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [conversation], projects: [project],
      settings: { locale, firstRunAt: date }, devAccess: "allowed", proposals: [], automations: [], runs: [], notices: [] });
    // The branch as git and GitHub have it: changed below, as the user's terminal and GitHub would.
    let ahead = 1, pr = null, asked = 0;
    await page.route("**/api/**", (route) => {
      const { pathname } = new URL(route.request().url());
      const json = (value) => route.fulfill({ json: value });
      if (pathname === "/api/models") return json({ models: [] });
      if (pathname === "/api/conversations/work") return json({ conversation, runs: [], activity: {}, receipts: {} });
      if (pathname.endsWith("/changes")) return json({ files: [{ path: "src/sign-in.ts", added: 3, removed: 1, created: false }], suggested: ["src/sign-in.ts"], base: "abc", branch: "fix/sign-in" });
      if (pathname.endsWith("/branch")) return json({ branch: "fix/sign-in", main: "main", ahead, upstream: true, remote: true, publish: { commit: "abc", token: "t" } });
      if (pathname.endsWith("/pr")) { asked++; return json({ pr }); }
      if (pathname.endsWith("/processes")) return json({ processes: [] });
      return route.fallback();
    });

    await page.goto("https://zirma.test/#p=core.dev&s=work");
    const line = page.locator(".dev-ship-state");
    await line.waitFor();
    await page.waitForFunction(() => document.querySelector(".dev-ship-state")?.textContent?.includes("1"));
    assert.equal(await line.locator("a").count(), 0);
    await shot("before");

    // Committed and pushed in the terminal, the pull request opened on GitHub; then the window comes back.
    ahead = 2;
    pr = { url: "https://example.test/pull/7", number: 7, state: "OPEN" };
    const before = asked;
    await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
    await line.getByRole("link", { name: /PR #7/ }).waitFor();
    await page.waitForFunction(() => document.querySelector(".dev-ship-state")?.textContent?.includes("2"));
    assert.equal(asked - before, 1, "GitHub asked once for focus and visible together");
    await shot("after");
  });
}

test("Code: Stop pressed, the panel follows what the stopped run had done: its changes, branch, pull request and processes", async (t) => {
  const browser = await chrome(t);
  const page = await browser.newPage({ locale: "en-US", serviceWorkers: "block", viewport: { width: 1280, height: 820 } });
  page.setDefaultTimeout(6000);
  // The home node's stream, held by the test: it stays open, so nothing is read again but for what it tells.
  await page.addInitScript(() => {
    window.EventSource = class extends EventTarget {
      constructor() { super(); window.homeStream = this; setTimeout(() => this.dispatchEvent(new Event("open"))); }
      close() {}
    };
  });
  const date = "2026-01-01T10:00:00Z";
  const project = { id: "app", name: "App", createdAt: date, trustedAt: date, path: "/sample/app" };
  const conversation = { id: "work", title: "Fix the sign-in", projectId: project.id, mode: "edits", model: null, thinking: null,
    base: "abc", archivedAt: null, createdAt: date, updatedAt: date, busy: 0, attention: 0, lastGoal: null };
  await withoutNode(page, { protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [conversation], projects: [project],
    settings: { locale: "en", firstRunAt: date }, devAccess: "allowed", proposals: [], automations: [], runs: [], notices: [] });
  const asked = { changes: 0, branch: 0, pr: 0, processes: 0 };
  let ahead = 1;
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (value) => route.fulfill({ json: value });
    const last = pathname.split("/").pop();
    if (last in asked) asked[last]++;
    if (pathname === "/api/models") return json({ models: [] });
    if (pathname === "/api/conversations/work") return json({ conversation, runs: [], activity: {}, receipts: {} });
    if (last === "changes") return json({ files: [{ path: "src/sign-in.ts", added: 3, removed: 1, created: false }], suggested: ["src/sign-in.ts"], base: "abc", branch: "fix/sign-in" });
    if (last === "branch") return json({ branch: "fix/sign-in", main: "main", ahead, upstream: true, remote: true, publish: { commit: "abc", token: "t" } });
    if (last === "pr") return json({ pr: null });
    if (last === "processes") return json({ processes: [] });
    return route.fallback();
  });
  await page.goto("https://zirma.test/#p=core.dev&s=work");
  await page.waitForFunction(() => document.querySelector(".dev-ship-state")?.textContent?.includes("1"));
  await page.waitForTimeout(500);
  const before = { ...asked };

  ahead = 3;
  await page.evaluate((at) => {
    const event = { seq: 1, id: "e1", at, kind: "run.cancelled", subject: "run:r1", runId: "r1", actor: null, payload: {} };
    window.homeStream.dispatchEvent(new MessageEvent("core", { data: JSON.stringify(event) }));
  }, date);
  await page.waitForFunction(() => document.querySelector(".dev-ship-state")?.textContent?.includes("3"));
  await page.waitForTimeout(300);
  for (const read of Object.keys(asked)) assert.equal(asked[read] - before[read], 1, `${read} read once more`);
});
