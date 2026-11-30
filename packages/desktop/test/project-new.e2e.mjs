/** A new project from dev mode's project picker: a name and the folder it goes in, nothing overlapping in either
 * language at any width. After building the UI, run `node packages/desktop/test/project-new.e2e.mjs` with Chrome
 * installed (`UI_DIST=<folder>` for a build elsewhere, `SHOTS=<folder>` to keep screenshots). */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const dist = process.env.UI_DIST ? pathToFileURL(`${process.env.UI_DIST.replace(/\/$/, "")}/`) : new URL("../../ui/dist/", import.meta.url);
const date = "2026-01-01T10:00:00Z";

async function workspace(page, locale) {
  const projects = [{ id: "site", name: "site", createdAt: date, trustedAt: date, path: "/Users/sample/code/site", defaultMode: "edits" }];
  const state = { protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [], projects,
    settings: { locale, firstRunAt: date }, devAccess: "allowed", proposals: [], automations: [], runs: [], notices: [] };
  const created = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (!pathname.startsWith("/api/")) return route.fulfill({ path: fileURLToPath(new URL(pathname.slice(1) || "index.html", dist)) });
    const json = (value, status = 200) => route.fulfill({ status, json: value });
    if (pathname === "/api/state") return json(state);
    if (pathname === "/api/events") return route.fulfill({ status: 204 });
    if (pathname === "/api/device/web-lock") return json({ enabled: false, locked: false, expiresAt: null });
    if (pathname === "/api/models") return json({ models: [] });
    if (pathname === "/api/projects/new" && request.method() === "GET") return json({ parent: "/Users/sample/code" });
    if (pathname === "/api/projects/new") {
      const body = request.postDataJSON();
      created.push(body);
      if (body.name === "site") return json({ error: "That folder is already there and not empty", code: "exists" }, 409);
      const project = { id: "shop", name: body.name, path: `${body.parent}/${body.name}`, createdAt: date, trustedAt: null, defaultMode: "edits" };
      state.projects.unshift(project);
      return json(project);
    }
    return json({});
  });
  return created;
}

/** Text boxes in the dialog that cross each other or its edge. */
const collisions = (dialog) => dialog.evaluate((root) => {
  const edge = root.getBoundingClientRect();
  const boxes = [...root.querySelectorAll("h3, label, input, button, p")].filter((node) => node.getClientRects().length)
    .map((node) => ({ node, box: node.getBoundingClientRect() }));
  const out = boxes.filter(({ box }) => box.left < edge.left - 1 || box.right > edge.right + 1).map(({ node }) => `outside: ${node.textContent || node.id}`);
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
    if (a.node.contains(b.node) || b.node.contains(a.node)) continue;
    const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
    const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
    if (x > 1 && y > 1) out.push(`${a.node.textContent || a.node.id} × ${b.node.textContent || b.node.id}`);
  }
  return out;
});

const WORDS = {
  en: { pick: "Choose project", fresh: "New project", name: "Project name", parent: "Inside folder", create: "Create", taken: "That folder exists and isn’t empty", hint: "Makes /Users/sample/code/shop with git init" },
  zh: { pick: "选择项目", fresh: "新建项目", name: "项目名称", parent: "放在哪个文件夹里", create: "创建", taken: "这个文件夹已存在，且不是空的", hint: "会新建 /Users/sample/code/shop，并初始化 git" },
};

for (const locale of ["en", "zh"]) for (const width of [1113, 360]) {
  test(`a new project from the picker, in ${locale} at ${width}px`, async (t) => {
    const words = WORDS[locale];
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height: 760 }, locale: locale === "zh" ? "zh-CN" : "en-US", serviceWorkers: "block" });
    page.setDefaultTimeout(5000);
    const created = await workspace(page, locale);
    const shot = (name) => process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `project-new-${locale}-${width}-${name}.png`) });
    await page.goto("https://zirma.test/#p=core.dev");
    await page.locator(".project-trigger").click();
    const dialog = page.getByRole("dialog", { name: words.pick });
    await dialog.getByRole("button", { name: words.fresh }).waitFor();
    assert.deepEqual(await collisions(page.locator(".project-picker")), [], "the list, with both ways to add a project");
    await shot("list");
    await dialog.getByRole("button", { name: words.fresh }).click();
    assert.deepEqual(await collisions(page.locator(".project-picker")), []);

    const name = page.getByRole("textbox", { name: words.name });
    const parent = page.getByRole("textbox", { name: words.parent });
    await assert.doesNotReject(name.evaluate((field) => { if (document.activeElement !== field) throw new Error("name not focused"); }));
    await page.waitForFunction(() => document.querySelector("#project-parent")?.value === "/Users/sample/code");
    assert.equal(await page.getByRole("radio", { name: words.fresh }).getAttribute("aria-checked"), "true");

    await name.fill("site");
    await page.getByRole("button", { name: words.create, exact: true }).click();
    await page.getByRole("alert").filter({ hasText: words.taken }).waitFor();
    assert.deepEqual(await collisions(page.locator(".project-picker")), []);
    await shot("taken");

    await name.fill("shop");
    await page.getByText(words.hint).waitFor();
    assert.deepEqual(await collisions(page.locator(".project-picker")), []);
    await shot("ready");
    await parent.fill("/Users/sample/code/");
    await page.getByRole("button", { name: words.create, exact: true }).click();
    await page.locator(".project-picker").waitFor({ state: "detached" });
    assert.deepEqual(created, [{ requestId: created[0].requestId, parent: "/Users/sample/code", name: "site" },
      { requestId: created[1].requestId, parent: "/Users/sample/code/", name: "shop" }]);
    assert.notEqual(created[0].requestId, created[1].requestId, "each try is its own command");
  });
}
