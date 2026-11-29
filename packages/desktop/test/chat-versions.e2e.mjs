/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/chat-versions.e2e.mjs
 * (UI_DIST=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). docs/design/chat-regenerate.md R3:
 * the last turn of a chat can be regenerated, its message edited and sent again, and its versions switched; a turn
 * with words added while it worked opens the edit box with them; nothing is offered where the home node says no. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const at = (minutes) => new Date(Date.UTC(2026, 10, 28, 9, minutes)).toISOString();
const conversation = (id, title) => ({
  id, title, createdAt: at(0), updatedAt: at(9), archivedAt: null, model: null, thinking: null, speed: null, busy: 0, attention: 0,
  lastGoal: title, projectId: null, mode: null, base: null,
});
const run = (id, goal, reply, minutes, extra = {}) => ({
  id, requestId: id, conversationId: "c1", goal, profile: "chat", state: "completed", createdAt: at(minutes), updatedAt: at(minutes), attempt: 1,
  leaseOwner: null, leaseUntil: null, cancelRequested: false, outcome: { status: "completed", reply, receipts: [] }, request: null, context: null,
  automationId: null, versionOf: null, setAside: false, ...extra,
});

for (const locale of ["en", "zh"]) for (const [width, height] of [[1280, 800], [390, 780]]) {
  test(`Chats: regenerate, edit, versions (${locale}, ${width}px)`, async (t) => {
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 768 });
    page.setDefaultTimeout(5000);
    const zh = locale === "zh";
    const open = conversation("c1", zh ? "给猫起名" : "Naming a cat");
    const first = run("r1", zh ? "我想养一只猫" : "I want a cat", zh ? "好的，想养什么样的？" : "Great, what kind?", 1);
    const second = run("r2", zh ? "给它起个名字" : "Give it a name", zh ? "叫「年糕」怎么样？" : "How about Mochi?", 2);
    // What the home node answers, changed by each scene below.
    let detail = { conversation: open, runs: [first, second], receipts: {}, activity: {}, nextCursor: null, again: "r2" };
    const posts = [];
    const state = {
      protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [open], projects: [], proposals: [],
      settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [],
      views: { todo: [{ id: "list", title: "Todos" }] }, modules: { todo: { today: "2026-11-28", todos: [] } },
    };
    const dist = process.env.UI_DIST ? pathToFileURL(`${process.env.UI_DIST.replace(/\/$/, "")}/`) : new URL("../../ui/dist/", import.meta.url);
    await page.route("**/*", async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname === "/api/state") return route.fulfill({ json: state });
      if (pathname === "/api/remote") return route.fulfill({ json: { local: true } });
      if (pathname === "/api/device/web-lock") return route.fulfill({ json: { enabled: false, locked: false, expiresAt: null } });
      if (pathname === "/api/events") return route.fulfill({ status: 204 });
      if (pathname === "/api/models") return route.fulfill({ json: { models: [] } });
      if (pathname === "/api/conversations/c1" && request.method() === "GET") return route.fulfill({ json: detail });
      const action = pathname.match(/^\/api\/runs\/([^/]+)\/(again|use)$/);
      if (action && request.method() === "POST") {
        posts.push({ run: action[1], action: action[2], body: request.postDataJSON() });
        return action[2] === "again"
          ? route.fulfill({ status: 202, json: { replayed: false, run: run("r9", "x", "", 9, { state: "queued", outcome: null, versionOf: "r2" }) } })
          : route.fulfill({ json: run(action[1], "x", "", 9) });
      }
      if (pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      return route.fulfill({ path: fileURLToPath(new URL(pathname.slice(1) || "index.html", dist)) });
    });
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/chat-versions-${name}-${locale}-${width}.png` }); };
    const show = async () => {
      await page.goto("about:blank");
      await page.goto("https://zirma.test/#p=core.chat&c=c1");
      // A phone: the page first lays out wide, then sees it is narrow and shows the list; wait for that.
      if (width < 768) await page.locator(".chats[data-narrow]").waitFor();
      const list = page.locator(".chats .ch-list");
      const turns = page.locator(".chats .turns");
      await Promise.race([turns.waitFor(), list.first().waitFor()]);
      if (!(await turns.count())) await list.locator(".st-node", { hasText: open.title }).first().click();
      await turns.waitFor();
      await page.locator(".chats .turn").nth(detail.runs.filter((r) => !r.setAside).length - 1).waitFor();
    };
    const last = () => page.locator(".chats .turn").last();
    const fits = () => page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".chats .turn:last-child .run-meta > *, .chats .turn:last-child .said-editor-actions > *")]
        .map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
      let hits = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
      }
      return { hits, outside: boxes.filter((box) => box.left < -1 || box.right > innerWidth + 1).length, scroll: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    const ok = { hits: 0, outside: 0, scroll: false };
    /** Does `act` and waits until it has sent again or use. */
    const posted = (act) => Promise.all([page.waitForRequest((r) => r.method() === "POST" && /\/api\/runs\/[^/]+\/(again|use)$/.test(new URL(r.url()).pathname)), act()]);

    // Regenerate: only on the last turn.
    await show();
    const regenerate = last().locator(".reply-again");
    await regenerate.waitFor();
    assert.equal(await page.locator(".chats .turn").first().locator(".reply-again").count(), 0, "not on an earlier turn");
    assert.equal(await regenerate.getAttribute("aria-label"), zh ? "重新生成" : "Regenerate");
    assert.deepEqual(await fits(), ok);
    await shot("last");
    await posted(() => regenerate.click());
    assert.deepEqual(posts.at(-1), { run: "r2", action: "again", body: { requestId: posts.at(-1).body.requestId } }, "regenerate sends no new words");

    // Edit: the message becomes a box with its words; sending makes a version with the new ones.
    await show();
    const bubble = last().locator(".said").first();
    if (width < 768) await bubble.click(); else await bubble.hover();
    await last().locator(".said-edit").click();
    const box = last().locator(".said-editor textarea");
    assert.equal(await box.inputValue(), second.goal);
    assert.deepEqual(await fits(), ok);
    await shot("editing");
    await box.fill(zh ? "给它起个名字，要两个字" : "Give it a two-syllable name");
    await posted(() => box.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter"));
    assert.equal(posts.at(-1).body.goal, zh ? "给它起个名字，要两个字" : "Give it a two-syllable name");
    // Esc leaves the box without sending.
    await show();
    if (width < 768) await last().locator(".said").first().click(); else await last().locator(".said").first().hover();
    await last().locator(".said-edit").click();
    const sent = posts.length;
    await last().locator(".said-editor textarea").press("Escape");
    await last().locator(".said-editor").waitFor({ state: "detached" });
    assert.equal(posts.length, sent);

    // Words added while it worked: regenerate opens the box with them, nothing is sent yet.
    detail = { ...detail, activity: { r2: [{ seq: 1, id: "e1", at: at(2), kind: "run.steered", subject: "run:r2", runId: "r2", actor: "user", payload: { text: zh ? "要好听一点" : "Make it sweet" } }] } };
    await show();
    await last().locator(".reply-again").click();
    assert.equal(await last().locator(".said-editor textarea").inputValue(), `${second.goal}\n${zh ? "要好听一点" : "Make it sweet"}`);
    assert.equal(posts.length, sent, "nothing sent until the user sends it");

    // Versions: the last turn shows which one is in use and switches.
    const third = run("r3", second.goal, zh ? "叫「团子」吧。" : "Call it Dumpling.", 3, { versionOf: "r2" });
    detail = { conversation: open, runs: [first, { ...second, setAside: true }, third], receipts: {}, activity: {}, nextCursor: null, again: "r3" };
    await show();
    const versions = last().locator(".versions");
    await versions.waitFor();
    assert.equal((await versions.locator(".version-count").innerText()).trim(), "2/2");
    assert.equal(await versions.getAttribute("aria-label"), zh ? "第 2 版，共 2 版" : "Version 2 of 2");
    assert.equal(await versions.locator(".version-step").last().isDisabled(), true, "no newer version");
    assert.deepEqual(await fits(), ok);
    await shot("versions");
    await posted(() => versions.locator(".version-step").first().click());
    assert.deepEqual({ run: posts.at(-1).run, action: posts.at(-1).action }, { run: "r2", action: "use" });
    assert.equal(await page.locator(".chats .turn").count(), 2, "the set-aside version is not a turn of its own");

    // Nothing offered where the home node says no (it changed things, or something is running).
    detail = { conversation: open, runs: [first, second], receipts: {}, activity: {}, nextCursor: null, again: null };
    await show();
    await last().locator(".reply-copy").first().waitFor();
    assert.equal(await last().locator(".reply-again").count(), 0);
    if (width < 768) await last().locator(".said").first().click(); else await last().locator(".said").first().hover();
    assert.equal(await last().locator(".said-edit").count(), 0);
  });
}
