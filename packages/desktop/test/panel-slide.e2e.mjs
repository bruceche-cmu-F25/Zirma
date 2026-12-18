/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/panel-slide.e2e.mjs
 * (UI_DIST=<folder> tests a build made elsewhere). Zirma's panel comes out from the side and goes back the same way
 * (docs/design/style.md §9): on a desktop its column grows while what is in it keeps its full width, so it slides in
 * from the window's edge, and while it goes back nothing in it can be used; a page without the panel simply has none,
 * nothing moves; on a phone the sheet slides in from the right; with reduced motion it is there or not. A first frame
 * that is slow to come (a busy machine) starts the movement late, and so does a start that Chrome puts off after the
 * movement has begun; either way it still runs to its end (workspace/usePanelMotion.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome } from "./browser.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";

async function serveBuild(page) {
  const state = {
    protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [],
    projects: [], proposals: [], settings: { locale: "en" }, automations: [], runs: [], notices: [],
  };
  const dist = process.env.UI_DIST ? pathToFileURL(`${process.env.UI_DIST.replace(/\/$/, "")}/`) : new URL("../../ui/dist/", import.meta.url);
  await page.route("**/*", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/state") return route.fulfill({ json: state });
    if (pathname === "/api/device/web-lock") return route.fulfill({ json: { enabled: false, locked: false, expiresAt: null } });
    if (pathname === "/api/models") return route.fulfill({ json: { models: [] } });
    if (pathname === "/api/events") return route.fulfill({ status: 204 });
    if (pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    return route.fulfill({ path: fileURLToPath(new URL(pathname.slice(1) || "index.html", dist)) });
  });
}

async function open(browser, options) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await serveBuild(page);
  await page.goto("https://alfred.test/#p=core.today");
  await page.locator(".workspace").waitFor();
  return { page, errors };
}

/** Every frame: where the panel is, how wide what is in it is, and whether it can be used. By the time this answers it
 * has taken its first reading and is watching, so wait for it before the action: the first reading is then from before
 * it, however slow the page is to take the request. What it answers with gives the frames once they are all in. It
 * records for at least `ms`; with `settle`, on until the panel has changed and then stayed still for a few frames (at
 * most 5 s), so a slow machine, where the click lands late or the frames come slowly, still sees the whole movement.
 *
 * Two ways a slow machine starts the movement late. With `hold`, the first frame of the movement is held up for that
 * many ms, so the movement starts that much later than the press. With `late`, the start of the column's transition
 * is put off by that many ms once it has begun, which Chrome does by itself on a slow machine: the transition falls
 * back to before its start and sends a `transitionend` that is not its end (seen on CI: one at 129 ms with the panel
 * still at the side, the real one at 682 ms).
 *
 * Each frame also says when it came (`at`, ms from the start) and what happened to the workspace since the frame
 * before (`notes`): a press, `data-moving` or `data-zirma` put on or taken off, a movement of its columns begun, ended
 * or dropped, an answer from the home node read. `told` writes them out for a failure's message. */
async function frames(page, ms, settle = false, { hold = 0, late = 0 } = {}) {
  await page.evaluate(({ ms, settle, hold, late }) => { window.panelFrames = new Promise((resolve) => {
  const rows = [], start = performance.now();
  const key = (row) => `${row.closed}|${row.moving}|${row.left}|${row.x}`;
  let changed = false, quiet = 0, held = !hold, putOff = !late, notes = [];
  const at = (time = performance.now()) => Math.round(time - start);
  const watched = document.querySelector(".workspace");
  const stop = new AbortController();
  for (const type of ["keydown", "click"]) window.addEventListener(type, (event) => notes.push([at(), `${type} ${event.key ?? ""}`.trimEnd()]), { capture: true, signal: stop.signal });
  for (const type of ["transitionrun", "transitionend", "transitioncancel"])
    watched.addEventListener(type, (event) => { if (event.target === watched) notes.push([at(), `${type} ${event.propertyName}`]); }, { signal: stop.signal });
  const marks = new MutationObserver((records) => {
    for (const record of records) notes.push([at(), `${record.attributeName} ${record.oldValue ?? "none"} → ${watched.getAttribute(record.attributeName) ?? "none"}`]);
  });
  marks.observe(watched, { attributes: true, attributeOldValue: true, attributeFilter: ["data-moving", "data-zirma"] });
  const reads = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) if (entry.name.includes("/api/")) notes.push([at(entry.responseEnd), `read ${new URL(entry.name).pathname}`]);
  });
  reads.observe({ type: "resource" });
  const tick = () => {
    const workspace = document.querySelector(".workspace"), panel = workspace.querySelector(":scope > .zirma");
    const box = panel?.getBoundingClientRect(), head = panel?.querySelector(".talk-head")?.getBoundingClientRect();
    if (workspace !== watched) notes.push([at(), "another workspace is in the page"]);
    rows.push({
      closed: workspace.dataset.zirma === "closed", moving: workspace.dataset.moving ?? null, inert: panel?.inert ?? null,
      left: box ? box.left : null, headLeft: head ? head.left : null, headWidth: head ? head.width : null,
      x: panel ? new DOMMatrix(getComputedStyle(panel).transform).m41 : null, at: at(),
      notes: notes.sort((a, b) => a[0] - b[0]).map(([time, note]) => `${time} ms: ${note}`),
    });
    notes = [];
    const row = rows.at(-1);
    if (!held && row.moving) { held = true; const until = performance.now() + hold; while (performance.now() < until); }
    const column = putOff ? null : watched.getAnimations().find((animation) => animation.transitionProperty === "--alf-col");
    if (column) { putOff = true; column.startTime = document.timeline.currentTime + late; notes.push([at(), `the column's start put off by ${late} ms`]); }
    if (rows.length > 1 && key(row) !== key(rows[0])) changed = true;
    quiet = changed && !row.moving && rows.length > 1 && key(row) === key(rows.at(-2)) ? quiet + 1 : 0;
    const elapsed = performance.now() - start;
    const done = elapsed >= ms && (!settle || quiet >= 5);
    if (!done && elapsed < 5000) { requestAnimationFrame(tick); return; }
    stop.abort(); marks.disconnect(); reads.disconnect();
    resolve(rows);
  };
  tick();
  }); }, { ms, settle, hold, late });
  return () => page.evaluate(() => window.panelFrames);
}

/** The frames written out, one a line, with what happened to the workspace before each: for the message of a failure
 * that the machine at hand does not show (CI), so that it says what took the panel's width or its place away. */
const told = (rows) => rows.map((row) => {
  const number = (value) => (value === null ? "none" : Math.round(value));
  return `${row.notes.map((note) => `\n      ${note}`).join("")}\n    ${row.at} ms: ${row.moving ? `moving ${row.moving}` : "not moving"}, edge at ${number(row.left)}, head ${number(row.headWidth)} wide`;
}).join("");

const steady = (values, direction) => values.every((value, i) => i === 0 || (direction < 0 ? value <= values[i - 1] + 0.5 : value >= values[i - 1] - 0.5));
const still = (page) => page.waitForFunction(() => !document.querySelector(".workspace").dataset.moving, null, { timeout: 1000 });
const gone = (page) => page.locator(".workspace > .zirma").waitFor({ state: "detached", timeout: 1000 });
const closeButton = (page) => page.locator(".workspace > .zirma .talk-head-tools button").last();

test("Zirma's panel slides out from the side and back, and a page without it moves nothing", async (t) => {
  const browser = await chrome(t);
  const { page, errors } = await open(browser, { viewport: { width: 1280, height: 760 }, reducedMotion: "no-preference" });
  if (await page.locator(".workspace > .zirma").count()) { await closeButton(page).click(); await gone(page); }

  const opening = await frames(page, 600, true);
  await page.keyboard.press("Meta+.");
  const opened = await opening(), shown = opened.filter((row) => row.left !== null);
  await still(page);
  const end = shown.at(-1);
  assert.ok(shown.some((row) => row.moving === "in"), "the workspace says the panel is coming in");
  assert.ok(shown.length >= 3 && shown[0].left > end.left + 40, `the panel comes in from the side (${shown[0]?.left} → ${end.left})`);
  assert.ok(steady(shown.map((row) => row.left), -1), "its edge moves one way only");
  assert.ok(shown.every((row) => Math.abs(row.headWidth - end.headWidth) <= 1), `what is in it keeps its width (${[...new Set(shown.map((row) => Math.round(row.headWidth)))]})${told(opened)}`);
  assert.ok(shown.every((row) => Math.abs(row.headLeft - row.left) <= 1.5), "what is in it travels with its edge");

  const closing = await frames(page, 600, true);
  await closeButton(page).click();
  const leaving = (await closing()).filter((row) => row.closed && row.left !== null);
  await gone(page);
  assert.ok(leaving.length >= 3, `the panel is seen going back (${leaving.length} frames)`);
  assert.ok(leaving.every((row) => row.inert && row.moving === "out"), "nothing in it can be used while it goes");
  assert.ok(steady(leaving.map((row) => row.left), 1), "it goes back one way only");

  // Open, then the Chats page, which has no panel, and back: the panel is there or not, it never slides.
  await page.keyboard.press("Meta+.");
  await still(page);
  const toChats = await frames(page, 300, true);
  await page.goto("https://alfred.test/#p=core.chat");
  assert.ok((await toChats()).every((row) => !row.moving), "nothing moves on the way to the Chats page");
  assert.equal(await page.locator(".workspace > .zirma").count(), 0, "the Chats page has no panel");
  const back = await frames(page, 300, true);
  await page.goto("https://alfred.test/#p=core.today");
  const backRows = await back();
  assert.ok(backRows.every((row) => !row.moving), "nothing moves on the way back");
  assert.ok(backRows.at(-1).left !== null, "the panel is there again");
  assert.deepEqual(errors, []);
});

const slowStarts = [["a slow first frame", { hold: 150 }], ["a start put off after the movement has begun", { late: 150 }]];
for (const [what, slow] of slowStarts) test(`${what} still lets Zirma's panel come all the way out and go all the way back`, async (t) => {
  const browser = await chrome(t);
  const { page, errors } = await open(browser, { viewport: { width: 1280, height: 760 }, reducedMotion: "no-preference" });
  if (await page.locator(".workspace > .zirma").count()) { await closeButton(page).click(); await gone(page); }

  const opening = await frames(page, 600, true, slow);
  await page.keyboard.press("Meta+.");
  const opened = await opening(), shown = opened.filter((row) => row.left !== null);
  await still(page);
  const end = shown.at(-1);
  assert.ok(shown.some((row) => row.moving === "in") && shown[0].left > end.left + 40, `the panel comes in from the side (${shown[0]?.left} → ${end.left})`);
  assert.ok(shown.every((row) => row.moving || Math.abs(row.left - end.left) <= 0.5), `it is still coming in until it is out (${shown.filter((row) => !row.moving).map((row) => row.left)})${told(opened)}`);
  assert.ok(shown.every((row) => Math.abs(row.headWidth - end.headWidth) <= 1), `what is in it keeps its width to the end (${[...new Set(shown.map((row) => Math.round(row.headWidth)))]})${told(opened)}`);

  const closing = await frames(page, 600, true, slow);
  await closeButton(page).click();
  const closed = await closing(), leaving = closed.filter((row) => row.closed && row.left !== null);
  await gone(page);
  // Two frames are certain, the first of the movement and the one it ends in: a late start on a slow machine can
  // leave no time for a frame between them.
  assert.ok(leaving.length >= 2 && leaving.every((row) => row.inert && row.moving === "out"), `it is seen going back and can't be used (${leaving.length} frames)${told(closed)}`);
  assert.ok(leaving.at(-1).left >= 1280 - 2, `it is taken away only once it is back at the side (${leaving.at(-1).left})`);
  assert.deepEqual(errors, []);
});

test("on a phone Zirma's sheet slides in from the right and back", async (t) => {
  const browser = await chrome(t);
  const { page, errors } = await open(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "no-preference" });
  await page.locator(".dock-zirma").click();
  await page.locator(".ask-form").waitFor();
  const opening = await frames(page, 700, true);
  await page.locator(".dock-zirma").click();
  const shown = (await opening()).filter((row) => row.x !== null);
  await still(page);
  assert.ok(shown.length >= 3 && shown[0].x > 100, `the sheet starts at the side (x ${shown[0]?.x})`);
  assert.ok(Math.abs(shown.at(-1).x) <= 0.5, "and ends in place");
  assert.ok(steady(shown.map((row) => row.x), -1), "it moves one way only");

  const closing = await frames(page, 600, true);
  await closeButton(page).click();
  const leaving = (await closing()).filter((row) => row.closed && row.x !== null);
  await gone(page);
  assert.ok(leaving.length >= 3 && leaving.every((row) => row.inert), `the sheet is seen going back and can't be used (${leaving.length} frames)`);
  assert.ok(steady(leaving.map((row) => row.x), 1), "it goes back one way only");
  assert.deepEqual(errors, []);
});

test("with reduced motion Zirma's panel and sheet are simply there or not", async (t) => {
  const browser = await chrome(t);
  for (const options of [{ viewport: { width: 1280, height: 760 } }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
    const { page, errors } = await open(browser, { ...options, reducedMotion: "reduce" });
    const phone = options.isMobile;
    if (!phone && await page.locator(".workspace > .zirma").count()) { await closeButton(page).click(); await gone(page); }
    if (phone) { await page.locator(".dock-zirma").click(); await page.locator(".ask-form").waitFor(); }
    const opening = await frames(page, 300, true);
    if (phone) await page.locator(".dock-zirma").click(); else await page.keyboard.press("Meta+.");
    const shown = (await opening()).filter((row) => row.left !== null);
    assert.ok(shown.length > 0, "it opens");
    assert.ok(shown.every((row) => !row.moving && row.left === shown[0].left && Math.abs(row.x) <= 0.5), `it is in place at once (${phone ? "phone" : "desktop"})`);
    const closing = await frames(page, 300, true);
    await closeButton(page).click();
    assert.equal((await closing()).filter((row) => row.closed && row.left !== null).length, 0, "it is gone at once");
    assert.deepEqual(errors, []);
    await page.close();
  }
});
