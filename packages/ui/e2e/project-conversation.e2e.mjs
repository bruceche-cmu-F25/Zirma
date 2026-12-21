/** After building the UI, run `node packages/ui/e2e/project-conversation.e2e.mjs` with Chrome installed. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

async function workspace(page, locale = "en") {
  const date = "2026-01-01T10:00:00Z";
  const projects = ["First", "Empty"].map((name) => ({ id: name.toLowerCase(), name, createdAt: date, trustedAt: date, path: `/sample/${name}` }));
  const original = { id: "old", title: "Previous work", projectId: projects[0].id, mode: "ask", model: null, thinking: null,
    base: null, archivedAt: null, createdAt: date, updatedAt: date, busy: 0, attention: 0, lastGoal: null };
  const state = { protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [original], projects,
    settings: { locale, firstRunAt: date }, devAccess: "allowed", proposals: [], automations: [], runs: [], notices: [] };
  const created = [], runs = [];
  await withoutNode(page, state);
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const json = (value) => route.fulfill({ json: value });
    if (pathname === "/api/models") return json({ models: [] });
    if (pathname === "/api/conversations") {
      const body = request.postDataJSON();
      created.push(body);
      const conversation = { ...original, id: "new", title: body.title, projectId: body.projectId };
      state.conversations.push(conversation);
      return json(conversation);
    }
    if (pathname === "/api/runs") {
      runs.push(request.postDataJSON());
      return json({ run: { id: "run-1", conversationId: runs.at(-1).conversationId } });
    }
    const conversation = state.conversations.find((row) => pathname === `/api/conversations/${row.id}`);
    if (conversation) return json({ conversation, runs: [], activity: {}, receipts: {} });
    if (pathname.endsWith("/changes")) return json({ files: [], base: null, branch: null });
    if (pathname.endsWith("/processes")) return json({ processes: [] });
    return route.fallback();
  });
  return { created, runs };
}

for (const phone of [false, true]) {
  test(`project + on ${phone ? "phone" : "desktop"} selects the project and waits for the first message`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ locale: "en-US", serviceWorkers: "block", ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {}) });
    page.setDefaultTimeout(6000);
    const { created, runs } = await workspace(page);
    await page.goto(phone ? "https://alfred.test/#p=core.today" : "https://alfred.test/#p=core.dev&s=old");
    if (!phone) await page.locator(".dev-session").getByRole("heading", { name: "Previous work" }).waitFor();

    const field = page.locator(".dev-new .composer textarea");
    async function selectProject(name, expectedDraft = "") {
      if (phone) await page.getByRole("button", { name: "Menu", exact: true }).tap();
      const action = page.getByRole("button", { name: `New conversation in ${name}`, exact: true });
      if (phone) await action.tap();
      else { await action.focus(); await action.press("Enter"); }
      await page.getByRole("button", { name: `Switch project, currently ${name}` }).waitFor();
      await page.waitForFunction(() => document.activeElement === document.querySelector(".dev-new .composer textarea"));
      if (phone) await page.locator(".sidebar[data-visible]").waitFor({ state: "hidden" });
      assert.equal(await field.inputValue(), expectedDraft);
    }
    await selectProject("Empty");
    await field.fill("Draft for Empty");
    await selectProject("First");
    await field.fill("Draft for First");
    await selectProject("Empty", "Draft for Empty");
    await selectProject("Empty", "Draft for Empty");
    assert.deepEqual([created, runs], [[], []]);
    await field.fill("Review the selected project");
    await page.locator(".dev-new .send").click();
    await page.locator(".dev-session").getByRole("heading", { name: "Review the selected project" }).waitFor();
    assert.deepEqual(created.map(({projectId}) => projectId), ["empty"]);
    assert.deepEqual(runs.map(({conversationId, goal}) => [conversationId, goal]), [["new", "Review the selected project"]]);
  });
}

for (const locale of ["en", "zh"]) {
  test("publish reads the branch when it opens, sends the displayed commit's confirmation, and shows the new commit after a change (" + locale + ")", async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(6000);
    await workspace(page, locale);
    let current = "a";
    const sent = [];
    let reads = 0;
    await page.route("**/old/changes", (route) => route.fulfill({ json: { files: [], base: null, branch: "topic-" + current } }));
    await page.route("**/old/branch", (route) => { reads += 1; return route.fulfill({ json: {
      branch: "topic-" + current, main: "main", ahead: 1, upstream: false, remote: true,
      publish: { token: current.repeat(64), commit: current.repeat(40) },
    } }); });
    await page.route("**/old/publish", (route) => {
      const { token } = route.request().postDataJSON();
      sent.push(token);
      if (token === "b".repeat(64)) { current = "c"; return route.fulfill({ status: 409, json: { code: "git_changed", error: "Changed" } }); }
      return route.fulfill({ json: { branch: "topic-" + current, url: null, created: false } });
    });
    await page.goto("https://zirma.test/#p=core.dev&s=old");
    await page.locator(".dev-panel-toggle").click();
    const publish = page.locator(".dev-ship-btn").last();
    await page.waitForFunction(() => !document.querySelectorAll(".dev-ship-btn")[1]?.disabled);
    // Zirma committed after the panel read the branch: the card shows that commit, not the panel's.
    current = "b";
    const before = reads;
    await publish.click();
    const card = page.locator(".ship-card");
    const send = card.locator("button[type=submit]");
    await card.waitFor();
    assert.ok(reads > before, "read again when the card opened");
    assert.match(await card.textContent(), /topic-b/);
    assert.match(await card.textContent(), /bbbbbbbb/);

    // It changed again under the open card: nothing went out, and the card now shows the newer commit to be checked.
    await send.click();
    await card.getByRole("alert").waitFor();
    await page.waitForFunction(() => /cccccccc/.test(document.querySelector(".ship-card")?.textContent ?? ""));
    assert.deepEqual(sent, ["b".repeat(64)]);
    assert.match(await card.textContent(), /topic-c/);
    assert.ok(await send.isEnabled());
    assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/publish-" + locale + ".png", animations: "disabled" });
    await send.click();
    await card.waitFor({ state: "detached" });
    assert.deepEqual(sent, ["b".repeat(64), "c".repeat(64)], "the second send carries the commit it showed");
  });
}
