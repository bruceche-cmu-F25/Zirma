/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/browser-panes.e2e.mjs (ZIRMA_UI_DIR=<dir> to
 * use another build; SHOTS=<dir> to keep screenshots). The page's half of the Mac app's browser panes
 * (docs/design/dev-terminal-browser.md §5): a development session shows the pane named "dev" and hears of no other;
 * while something of the page is dragged, a picture stands in for the pane, so the drag gets through, and the pane
 * comes back after; Settings → Accounts lists the sites signed in to, signs out of one and of all. In Chinese and
 * English, wide and narrow, nothing overlapping.
 * The app is stood in for by a bridge of this test's own; its own half is in packages/desktop/test (panes.test.ts, and
 * browser.e2e.ts in a real Electron). */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

/** The Mac app's bridge as the page sees it (preload.cjs), with panes that only say what they were told: `__app.calls`.
 * `old`: an app from before there were several panes, which knows no ids and takes no pictures. */
function standIn({ old, sites }) {
  const listeners = new Set();
  const panes = new Map();
  const app = window.__app = { calls: [], sites: [...sites], refuse: false, panes, say: (id, more) => {
    const state = { open: false, url: "", title: "", loading: false, canGoBack: false, canGoForward: false, ...panes.get(id), ...more };
    panes.set(id, state);
    for (const listener of listeners) listener(old ? { ...state } : { id, ...state });
  } };
  // A picture of a page: a plain blue one.
  const picture = () => { const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 30; const pen = canvas.getContext("2d"); pen.fillStyle = "#3355cc"; pen.fillRect(0, 0, 40, 30); return canvas.toDataURL("image/jpeg"); };
  const told = (what) => (...given) => { const id = old ? "the one" : given.at(-1); app.calls.push([what, ...given.filter((one) => typeof one === "string")]); return id; };
  window.alfredDesktop = {
    deviceId: "stand-in-mac", onFocusRun: () => () => {}, onFocusComposer: () => () => {}, onAttention: (listener) => { listener(true); return () => {}; },
    browser: {
      show(bounds, id) { app.bounds = bounds; app.say(told("show")(bounds, id), { open: true }); },
      hide(id) { app.say(told("hide")(id), { open: false }); },
      go(url, id) { app.say(told("go")(url, id), { url: new URL(url).href, title: url }); },
      back: told("back"), forward: told("forward"), reload: told("reload"),
      onState(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      ...(old ? {} : {
        close: told("close"),
        picture: async (id) => { told("picture")(id); return picture(); },
        sites: async () => [...app.sites],
        signOut: async (site) => { if (app.refuse) throw new Error("no"); app.sites = site === null ? [] : app.sites.filter((one) => one !== site); },
      }),
    },
  };
}

const date = "2026-01-01T10:00:00Z";
const project = { id: "app", name: "App", createdAt: date, trustedAt: date, path: "/sample/app" };
const conversation = { id: "work", title: "Fix the sign-in", projectId: project.id, mode: "edits", model: null, thinking: null, base: "abc", archivedAt: null, createdAt: date, updatedAt: date, busy: 0, attention: 0, lastGoal: null };
const server = { id: "p1", command: "npm run dev", name: "dev server", by: "user", startedAt: date, exit: null, endedAt: null, url: "http://localhost:5173/" };

/** A page of the interface with the app's bridge. `pane: false`: an ordinary browser. */
async function open(t, { locale = "en", width = 1280, old = false, pane = true, sites = [], last } = {}) {
  const browser = await chrome(t);
  const page = await browser.newPage({ locale: locale === "en" ? "en-US" : "zh-CN", serviceWorkers: "block", viewport: { width, height: 820 } });
  page.setDefaultTimeout(6000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  t.after(() => assert.deepEqual(broke, []));
  await withoutNode(page, { protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [conversation], projects: [project],
    settings: { locale, firstRunAt: date }, devAccess: "allowed", proposals: [], automations: [], runs: [], notices: [] });
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (value) => route.fulfill({ json: value });
    if (pathname === "/api/models") return json({ models: [] });
    if (pathname === "/api/conversations/work") return json({ conversation, runs: [], activity: {}, receipts: {} });
    if (pathname.endsWith("/changes")) return json({ files: [], base: "abc", branch: null });
    if (pathname.endsWith("/processes")) return json({ processes: [server] });
    if (pathname === "/api/connections") return json({ google: { client: { configured: true }, accounts: [] } });
    return route.fallback();
  });
  if (pane) await page.addInitScript(standIn, { old, sites });
  if (last) await page.addInitScript((value) => localStorage.setItem("zirma.browser.last", value), last);
  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `browser-panes-${locale}-${width}-${name}.png`) }); };
  const calls = () => page.evaluate(() => window.__app.calls.splice(0));
  return { page, shot, calls };
}

test("a development session has the pane named for it, and hears of no other", async (t) => {
  // The address kept from before the app was opened anew is not where the server's address leads.
  const { page, calls, shot } = await open(t, { last: "http://localhost:3000/old" });
  await page.goto("https://zirma.test/#p=core.dev&s=work");
  await page.locator(".dev-proc-url").click();
  const address = page.locator(".dev-browser-bar input");
  await page.waitForFunction(() => window.__app.panes.get("dev")?.open);
  const told = await calls();
  assert.deepEqual(told.filter(([what]) => what === "go"), [["go", "http://localhost:5173/", "dev"]], "the address pressed, and not the one kept from before");
  assert.ok(told.every((call) => call.at(-1) === "dev"), JSON.stringify(told));
  assert.equal(await address.inputValue(), "http://localhost:5173/");
  await page.evaluate(() => window.__app.say("bench", { open: true, url: "https://elsewhere.example/" }));
  assert.equal(await address.inputValue(), "http://localhost:5173/");
  await shot("dev");

  // Hidden and shown again it is where it was: it is sent nowhere.
  await page.locator(".dev-browser-toggle").click();
  await page.waitForFunction(() => !window.__app.panes.get("dev").open);
  await page.locator(".dev-browser-toggle").click();
  await page.waitForFunction(() => window.__app.panes.get("dev").open);
  assert.equal((await calls()).some(([what]) => what === "go"), false);
});

test("the app opened anew: the pane is empty, so its last address goes in", async (t) => {
  const { page, calls } = await open(t, { last: "http://localhost:3000/old" });
  await page.goto("https://zirma.test/#p=core.dev&s=work");
  await page.locator(".dev-browser-toggle").click();
  await page.waitForFunction(() => window.__app.panes.get("dev")?.url);
  assert.deepEqual((await calls()).filter(([what]) => what === "go"), [["go", "http://localhost:3000/old", "dev"]]);
});

for (const old of [false, true]) {
  test(`dragging something over the pane${old ? ", in an older app: it steps aside without a picture" : ": a picture stands in for it"}`, async (t) => {
    const { page, calls, shot } = await open(t, { old, last: "http://localhost:3000/" });
    await page.goto("https://zirma.test/#p=core.dev&s=work");
    await page.locator(".dev-browser-toggle").click();
    const place = page.locator(".dev-browser-place");
    await place.waitFor();
    const id = old ? "the one" : "dev";
    await page.waitForFunction((id) => window.__app.panes.get(id)?.open, id);
    // Something of the page to drag, and a place under the pane that takes it.
    await page.evaluate(() => {
      const thing = document.createElement("div");
      thing.id = "thing"; thing.draggable = true; thing.textContent = "A page";
      thing.style.cssText = "position:fixed;left:300px;top:300px;z-index:9;padding:8px;background:#fc6";
      thing.addEventListener("dragstart", (event) => { if (thing.dataset.off) event.preventDefault(); else event.dataTransfer.setData("text/plain", "a page"); });
      document.body.append(thing);
      const under = document.querySelector(".dev-browser-place");
      under.addEventListener("dragover", (event) => event.preventDefault());
      under.addEventListener("drop", (event) => { event.preventDefault(); window.__dropped = event.dataTransfer.getData("text/plain"); });
    });
    await calls();
    const box = await place.boundingBox();
    const drawn = () => place.evaluate((element) => { const { backgroundImage, backgroundPosition, backgroundSize } = element.style; return { picture: backgroundImage.startsWith('url("data:image/jpeg'), backgroundPosition, size: backgroundSize.split(" ").map((side) => Math.round(Number.parseFloat(side))) }; });

    // One the page calls off is no drag: the pane stays.
    await page.evaluate(() => { document.querySelector("#thing").dataset.off = "1"; });
    await page.mouse.move(320, 315);
    await page.mouse.down();
    await page.mouse.move(360, 340, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    assert.deepEqual(await calls(), []);

    await page.evaluate(() => { delete document.querySelector("#thing").dataset.off; });
    await page.mouse.move(320, 315);
    await page.mouse.down();
    await page.mouse.move(360, 340, { steps: 4 });
    await page.waitForFunction((id) => !window.__app.panes.get(id).open, id);
    assert.deepEqual((await calls()).map(([what]) => what), old ? ["hide"] : ["picture", "hide"], "the picture is taken before the pane goes");
    const during = await drawn();
    if (old) assert.equal(during.picture, false);
    else assert.deepEqual(during, { picture: true, backgroundPosition: "0px 0px", size: [Math.round(box.width), Math.round(box.height)] });
    await page.mouse.move(box.x + 100, box.y + 100, { steps: 4 });
    await shot(old ? "drag-old" : "drag");
    await page.mouse.up();
    await page.waitForFunction((id) => window.__app.panes.get(id).open, id);
    assert.equal(await page.evaluate(() => window.__dropped), "a page");
    assert.deepEqual((await calls()).map(([what]) => what), ["show"]);
    assert.deepEqual(await page.evaluate(() => window.__app.bounds), { x: box.x, y: box.y, width: box.width, height: box.height });
    await page.waitForFunction(() => !document.querySelector(".dev-browser-place").style.backgroundImage);
  });
}

const WORDS = {
  en: { title: "Signed-in sites", out: "Sign out", all: "Sign out of all", none: "None yet", cancel: "Cancel" },
  zh: { title: "登录过的网站", out: "退出", all: "全部退出", none: "还没有", cancel: "取消" },
};
const LONG = "a-rather-long-name-for-a-company-account.sign-in.example.com";

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 720, 390]) {
    test(`Settings (${locale}, ${width}): the sites signed in to`, async (t) => {
      const w = WORDS[locale];
      const { page, shot } = await open(t, { locale, width, sites: [LONG, "code.example", "video.example"] });
      await page.goto("https://zirma.test/#p=core.settings");
      await page.locator("#set-tab-accounts").click();
      const part = page.locator("#set-pane-accounts .set-section", { hasText: w.title });
      await part.getByText("code.example").scrollIntoViewIfNeeded();
      const names = () => part.locator(".set-name").allTextContents();
      assert.deepEqual(await names(), [LONG, "code.example", "video.example"]);
      await part.getByRole("button", { name: w.all }).scrollIntoViewIfNeeded();
      await shot("sites");
      const tidy = () => page.evaluate(() => {
        const boxes = [...document.querySelectorAll("#set-pane-accounts :is(h2, p, .set-name, .set-button, .set-flow)")].filter((one) => one.checkVisibility() && !one.querySelector(".set-button"))
          .map((one) => one.getBoundingClientRect()).filter((box) => box.width > 0);
        return { apart: !boxes.some((a, i) => boxes.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)),
          inside: boxes.every((box) => box.left >= 0 && box.right <= innerWidth) };
      });
      assert.deepEqual(await tidy(), { apart: true, inside: true });

      // One that could not be done is said, and the site is still there.
      await page.evaluate(() => { window.__app.refuse = true; });
      const row = part.locator(".set-row", { hasText: "code.example" }).getByRole("button");
      assert.equal(await row.textContent(), w.out);
      await row.click();
      await part.locator(".problem[role=alert]").waitFor();
      assert.equal((await names()).length, 3);
      await page.evaluate(() => { window.__app.refuse = false; });
      await row.click();
      await part.getByText("code.example").waitFor({ state: "detached" });
      assert.deepEqual(await names(), [LONG, "video.example"]);
      assert.equal(await part.locator(".problem").count(), 0);

      // All of them only after a second press.
      await part.getByRole("button", { name: w.all }).click();
      await part.getByRole("button", { name: w.cancel }).scrollIntoViewIfNeeded();
      await shot("all");
      assert.deepEqual(await tidy(), { apart: true, inside: true });
      await part.getByRole("button", { name: w.cancel }).click();
      assert.equal((await names()).length, 2);
      await part.getByRole("button", { name: w.all }).click();
      await part.locator(".set-flow").getByRole("button", { name: w.all }).click();
      await part.getByText(w.none, { exact: true }).waitFor();
      assert.deepEqual(await names(), []);
    });
  }
}

for (const [what, options] of [["an ordinary browser", { pane: false }], ["an older app", { old: true }]]) {
  test(`Settings in ${what}: nothing about sites`, async (t) => {
    const { page } = await open(t, options);
    await page.goto("https://zirma.test/#p=core.settings");
    await page.locator("#set-tab-accounts").click();
    await page.locator("#set-pane-accounts .set-hero").waitFor();
    assert.equal(await page.getByText(WORDS.en.title).count(), 0);
  });
}
