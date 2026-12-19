/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/conversation-dots.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). The dot beside a conversation
 * takes the colour of where it stands: amber waits on you, Zirma's colour breathing while it runs, red when the newest
 * turn failed, green for a reply not read yet, faint grey when there is nothing; the same on the Code page's sidebar,
 * a folded project, and the Chats page. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const now = Date.now();
const iso = (minutes) => new Date(now - minutes * 60_000).toISOString();
const STATES = {
  waiting: { attention: 1, lastState: "waiting_input" },
  running: { busy: 1, lastState: "running" },
  failed: { lastState: "failed" },
  unread: { unreadReplyId: "r-unread", lastState: "completed" },
  quiet: { lastState: "completed" },
};
const TITLES = {
  en: { waiting: "Asks which branch", running: "Fixing the date picker", failed: "Model was down", unread: "Notes on the release", quiet: "Old question" },
  zh: { waiting: "问要用哪个分支", running: "修日期选择器", failed: "模型挂了", unread: "发布说明", quiet: "一个旧问题" },
};
const LABELS = {
  en: { waiting: "Waiting on you", running: "Working", failed: "Last turn failed", unread: "Unread reply" },
  zh: { waiting: "等你", running: "进行中", failed: "上一轮出错了", unread: "有未读回复" },
};

const row = (locale, key, n, projectId) => ({
  id: `${projectId ?? "chat"}-${key}-${n}`, title: TITLES[locale][key], createdAt: iso(60 + n), updatedAt: iso(n), archivedAt: null, model: null,
  thinking: null, busy: 0, attention: 0, lastGoal: TITLES[locale][key], projectId, mode: projectId ? "ask" : null, base: null, ...STATES[key],
});

/** Code: "Sample" holds one session in each state but quiet (the sidebar lists four); "Folded" holds four quiet ones
 * and, fifth and oldest, one that waits on you, which its folded dot still shows. Chats: one conversation in each state. */
function state(locale, page) {
  const date = iso(600);
  const projects = [{ id: "p1", name: "Sample", path: "/sample/app", createdAt: date, trustedAt: date }, { id: "p2", name: "Folded", path: "/sample/other", createdAt: date, trustedAt: date }];
  const conversations = page === "code"
    ? [...["waiting", "running", "failed", "unread"].map((key, n) => row(locale, key, n, "p1")), ...[0, 1, 2, 3].map((n) => row(locale, "quiet", 10 + n, "p2")), row(locale, "waiting", 20, "p2")]
    : Object.keys(STATES).map((key, n) => row(locale, key, n, null));
  return {
    protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations, projects, proposals: [],
    settings: { locale, firstRunAt: date, pages: { order: [] } }, devAccess: "allowed", automations: [], runs: [], notices: [],
  };
}

/** Each dot's state, its label and the colour it is drawn in. */
const dots = (page, scope) => page.locator(`${scope} .st[data-state]`).evaluateAll((spans) => spans.map((span) => {
  const dot = span.firstElementChild;
  return { state: span.dataset.state, label: span.getAttribute("aria-label"), colour: getComputedStyle(dot).backgroundColor, breathing: getComputedStyle(dot).animationName !== "none" };
}));

for (const locale of ["en", "zh"]) {
  for (const width of [1280, 760]) {
    test(`the dot says where each conversation stands: Code and Chats (${locale}, ${width}px)`, async (t) => {
      const browser = await chrome(t);
      const page = await browser.newPage({ viewport: { width, height: 760 }, locale: locale === "zh" ? "zh-CN" : "en-US", serviceWorkers: "block" });
      page.setDefaultTimeout(6000);
      const order = Object.keys(STATES);

      await withoutNode(page, state(locale, "code"));
      await page.route("**/api/conversations/**", (route) => route.fulfill({ json: { files: [], processes: [] } }));
      await page.goto("https://alfred.test/#p=core.dev");
      const toggle = page.locator(".nav-project-toggle", { hasText: "Sample" });
      // A narrow window starts with the sidebar folded away.
      const unfold = page.getByRole("button", { name: locale === "zh" ? "显示侧栏" : "Show the sidebar", exact: true });
      await toggle.or(unfold).first().waitFor({ state: "attached" });
      if (await unfold.isVisible()) await unfold.click();
      const sessions = page.locator("#nav-project-p1");
      if (await sessions.isHidden()) await toggle.click();
      await sessions.locator(".st").first().waitFor();
      const code = await dots(page, "#nav-project-p1");
      assert.deepEqual(code.map((dot) => dot.state), order.slice(0, 4));
      assert.deepEqual(code.map((dot) => dot.label), order.slice(0, 4).map((key) => LABELS[locale][key]));
      assert.deepEqual(code.map((dot) => dot.breathing), [false, true, false, false]);
      assert.deepEqual((await dots(page, ".nav-project:has(#nav-project-p2) .nav-project-toggle")).map((dot) => dot.state), ["waiting"],
        "a folded project shows the most pressing of all its sessions, not only the four it lists");
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dots-code-${locale}-${width}.png` });

      await page.unrouteAll({ behavior: "ignoreErrors" });
      await withoutNode(page, state(locale, "chat"));
      await page.goto("https://alfred.test/#p=core.chat");
      await page.reload();
      const list = page.locator(".ch-list");
      await list.locator(".st").first().waitFor();
      const chats = await dots(page, ".ch-list");
      assert.deepEqual(chats.map((dot) => dot.state), order);
      assert.equal(new Set(chats.map((dot) => dot.colour)).size, order.length, `five colours: ${JSON.stringify(chats)}`);
      assert.deepEqual(chats.slice(0, 4).map((dot) => dot.colour), code.map((dot) => dot.colour), "the same colours on both pages");
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dots-chats-${locale}-${width}.png` });
    });
  }
}
