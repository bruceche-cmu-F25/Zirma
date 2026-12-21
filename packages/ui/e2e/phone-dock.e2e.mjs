/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/phone-dock.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere, leaving the running app's own dist alone). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode, settled } from "./browser.mjs";

async function serveBuild(page) {
  const state = {
    protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [],
    projects: [], proposals: [], settings: { locale: "en" }, automations: [], runs: [], notices: [],
  };
  await withoutNode(page, state);
  return state;
}

test("a paired phone can open Models and refresh its subscription usage", async (t) => {
  const browser = await chrome(t);
  const page = await browser.newPage({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  await serveBuild(page);
  let identifyPhone = Promise.resolve();
  await page.route("**/api/remote", async (route) => {
    await identifyPhone;
    await route.fulfill({ json: { local: false, device: { id: "phone-1", name: "Phone", kind: "phone" } } });
  });
  const managementRequests = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/connections/") && pathname !== "/api/connections/models/usage") managementRequests.push(pathname);
  });
  let result = "ready";
  await page.route("**/api/connections/models/usage*", (route) => {
    if (result === "error") return route.fulfill({ status: 503, json: { error: "Unavailable" } });
    const fresh = new URL(route.request().url()).searchParams.get("fresh") === "1";
    const now = Date.now();
    return route.fulfill({ json: { usage: result === "empty" ? [] : [{
      provider: "openai-codex", plan: "pro", status: "ready", checkedAt: now,
      windows: [{ id: "primary", minutes: 300, used: fresh ? 45 : 42, resetsAt: now + 3 * 60 * 60_000 }],
    }] } });
  });

  await page.goto("https://alfred.test/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const models = page.getByRole("tab", { name: "Models" });
  await models.click();
  const pane = page.getByRole("tabpanel", { name: "Models" });
  await pane.getByText("ChatGPT (Codex)", { exact: true }).waitFor();
  await pane.getByText("42%", { exact: true }).waitFor();
  const meter = pane.getByRole("meter", { name: "5 hours" });
  assert.equal(await meter.getAttribute("aria-valuenow"), "42");
  await pane.getByText("resets in 3 hours").waitFor();
  assert.ok(await pane.evaluate((el) => el.scrollWidth <= el.clientWidth), "usage fits the phone");
  await pane.getByRole("button", { name: "Refresh" }).click();
  await pane.getByText("45%", { exact: true }).waitFor();
  assert.equal(await meter.getAttribute("aria-valuenow"), "45");

  // Reloaded before /api/remote has answered, Settings opens on General, not the tab last looked at.
  // Only usage may be requested, even during this handoff.
  const gate = Promise.withResolvers();
  identifyPhone = gate.promise;
  result = "empty";
  const identifying = page.waitForRequest("**/api/remote");
  await page.reload();
  await identifying;
  gate.resolve();
  await page.getByRole("tabpanel", { name: "General" }).waitFor();
  assert.equal(await models.getAttribute("aria-selected"), "false");
  await models.click();
  await pane.getByText(/No subscription usage to show/).waitFor();
  assert.equal(await models.getAttribute("aria-selected"), "true");
  assert.equal(await pane.getByRole("meter").count(), 0);
  assert.equal(await pane.getByText("Use an API key", { exact: true }).count(), 0);
  result = "error";
  await pane.getByRole("button", { name: "Refresh" }).click();
  await pane.getByRole("alert").filter({ hasText: "Couldn't check usage" }).waitFor();
  result = "ready";
  await pane.getByRole("button", { name: "Refresh" }).click();
  await pane.getByText("45%", { exact: true }).waitFor();
  assert.deepEqual(managementRequests, []);
});

test("the phone's fourth Dock shortcut can be changed or removed in General settings", async (t) => {
  const browser = await chrome(t);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const state = await serveBuild(page);
  state.views = {
    calendar: [{ id: "week", title: "Calendar" }], todo: [{ id: "list", title: "Todos" }], link: [{ id: "list", title: "Links" }],
    note: [{ id: "list", title: "Notes" }],
  };
  state.modules = {
    calendar: { today: "2026-11-21", from: "2026-11-01", to: "2026-12-31", events: [], pending: [], sources: [] },
    todo: { today: "2026-11-21", todos: [] }, link: { places: [], clips: [], topics: [] },
  };
  const dock = page.locator(".dock");
  const tabs = dock.locator(".dock-tabs");
  const pinnedPages = () => tabs.locator("[data-page]").evaluateAll((buttons) => buttons.map((button) => button.dataset.page));
  // The first three daily pages; with the Inbox page gone (status-and-speech.md §6) Todos is one of them.
  const primary = ["core.today", "calendar.week", "todo.list"];
  const pinned = (shortcut) => [...primary, ...(shortcut ? [shortcut] : []), "core.chat"];
  // With a page just opened the three lines first bring the pages back, then are the menu.
  const showPages = async () => {
    const lines = dock.getByRole("button", { name: "Show the pages", exact: true });
    if (await lines.count()) await lines.click();
  };
  const openSettings = async () => {
    await showPages();
    await dock.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
  };
  const setting = page.getByRole("combobox", { name: /^Dock shortcut: / });
  const shown = () => setting.locator(".choice-value").textContent();
  const pick = async (name) => { await setting.click(); await page.getByRole("option", { name, exact: true }).click(); };
  await page.goto("https://alfred.test/");
  await dock.getByRole("button", { name: "Todos" }).waitFor();
  // The default shortcut is Notes, beside the three daily pages.
  assert.deepEqual(await pinnedPages(), pinned("note.list"));
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await settled(dock);
    assert.ok(await dock.evaluate((nav) => {
      const pill = nav.querySelector(".dock-tabs").getBoundingClientRect();
      const zirma = nav.querySelector(".dock-zirma").getBoundingClientRect();
      return pill.left >= 0 && pill.right <= zirma.left && zirma.right <= window.innerWidth &&
        [...nav.querySelectorAll(".dock-tabs button")].every((button) => button.getBoundingClientRect().right <= pill.right && button.getBoundingClientRect().width >= 36);
    }), `all six dock buttons fit at ${width}px, none narrower than 36px`);
  }
  await dock.getByRole("button", { name: "Todos" }).click();
  await page.getByRole("heading", { name: "Todos", exact: true, level: 1 }).waitFor();
  await openSettings();
  assert.equal(await shown(), "Notes");
  await setting.click();
  await page.getByRole("option", { name: "Links", exact: true }).waitFor();
  for (const label of ["Today", "Calendar", "Todos", "Chats"]) assert.equal(await page.getByRole("option", { name: label, exact: true }).count(), 0);
  await setting.press("Escape");
  await pick("Links");
  const links = dock.getByRole("button", { name: "Links", exact: true });
  await showPages();
  await links.click();
  await page.getByRole("heading", { name: "Links", exact: true, level: 1 }).waitFor();
  assert.equal(await links.getAttribute("aria-current"), "page");
  await page.reload();
  await links.waitFor();
  assert.deepEqual(await pinnedPages(), pinned("link.list"));
  await openSettings();
  assert.equal(await shown(), "Links");
  await pick("None");
  await page.reload();
  await setting.waitFor();
  assert.equal(await shown(), "None");
  assert.deepEqual(await pinnedPages(), pinned());
  assert.equal(await tabs.locator(":scope > *").count(), 2 + primary.length, "only the menu, primary pages and Chats occupy the pill");

  // On a home without Calendar, the daily pages are Today and Todos; the shortcut still comes after them.
  await pick("Notes");
  delete state.views.calendar;
  delete state.modules.calendar;
  await page.reload();
  await setting.waitFor();
  assert.deepEqual(await pinnedPages(), ["core.today", "todo.list", "note.list", "core.chat"]);
});

for (const locale of ["en", "zh"]) for (const width of [320, 390]) {
  test(`opening a page swaps the dock's two widths (${locale}, ${width}px): three lines at the left, Zirma's line at the right`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "no-preference" });
    const state = await serveBuild(page);
    state.settings = { ...state.settings, locale };
    state.views = { todo: [{ id: "list", title: "Todos" }], note: [{ id: "list", title: "Notes" }] };
    state.modules = { todo: { today: "2026-11-21", todos: [] } };
    await page.goto("https://alfred.test/");
    const dock = page.locator(".dock"), lines = dock.locator(".dock-tabs > button").first(), field = dock.locator(".ask-form [role=combobox]");
    const todos = dock.locator('[data-page="todo.list"]'), chats = dock.locator('[data-page="core.chat"]');
    const boxes = async () => {
      await settled(dock);
      return dock.evaluate((nav) => {
        const [pill, line, zirma] = [".dock-tabs", ".dock-line", ".dock-zirma"].map((one) => nav.querySelector(one).getBoundingClientRect());
        return { pill: pill.width, line: line.width, gap: line.left - pill.right, left: pill.left, right: innerWidth - line.right, zirmaAt: zirma.left - line.left };
      });
    };
    await todos.waitFor();
    const before = await boxes();
    assert.equal(before.line, 58);
    assert.equal(await field.count(), 0);

    // Every frame of the swap: the bubbles keep their gap, and each goes one way only.
    const frames = await todos.evaluate(async (button) => {
      const seen = [], nav = button.closest(".dock");
      button.click();
      for (const from = performance.now(); performance.now() - from < 600;) {
        await new Promise(requestAnimationFrame);
        const pill = nav.querySelector(".dock-tabs").getBoundingClientRect(), line = nav.querySelector(".dock-line").getBoundingClientRect();
        seen.push([pill.width, line.width, line.left - pill.right]);
      }
      return seen;
    });
    assert.ok(frames.every(([, , gap]) => gap >= 7), "the bubbles never meet");
    assert.ok(frames.every(([pill, line], n) => !n || (pill <= frames[n - 1][0] + 0.5 && line >= frames[n - 1][1] - 0.5)), "one draws in as the other opens");

    const after = await boxes();
    assert.equal(after.pill, 52);
    assert.ok(after.line > before.pill - 10 && after.zirmaAt === 0 && after.left === before.left && after.right === before.right, JSON.stringify([before, after]));
    // No keyboard over the page just opened, and room to type.
    assert.equal(await field.evaluate((one) => one === document.activeElement), false);
    assert.ok((await field.boundingBox()).width >= 80);

    // The three lines bring the pages back, and are the menu again; what was being written is kept.
    await field.fill("half a line");
    await lines.tap();
    assert.deepEqual(await boxes(), before);
    assert.equal(await field.count(), 0);
    await dock.locator('[data-page="core.today"]').tap();
    assert.equal(await field.inputValue(), "half a line");

    // Chats has an input of its own: the tabs stay.
    await lines.tap();
    await chats.tap();
    await page.locator('main.page[data-page="core.chat"]').waitFor();
    assert.equal(await field.count(), 0);
    assert.deepEqual(await boxes(), before);
    await lines.tap();
    await page.locator('.workspace[data-sheet="nav"]').waitFor();
  });
}

test("the wireframe animates around the centre of the phone's Zirma button", async (t) => {
  const browser = await chrome(t);
  const page = await browser.newPage({
    viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
    reducedMotion: "no-preference",
  });
  await serveBuild(page);
  await page.goto("https://alfred.test/");
  const figure = page.locator(".dock-zirma svg");
  await figure.locator("line").first().waitFor({ state: "attached" });
  const { drift, sizes } = await figure.evaluate(async (svg) => {
    const button = svg.closest("button");
    const widths = new Set();
    let drift = 0;
    for (let i = 0; i < 200; i++) {
      if (i === 100) svg.dataset.speaking = "hop";
      if (i === 150) { svg.dataset.speaking = "speak"; svg.dataset.nod = "1"; }
      await new Promise(requestAnimationFrame);
      const drawing = svg.firstElementChild.getBoundingClientRect();
      if (!drawing.width) continue;
      const target = button.getBoundingClientRect();
      widths.add(drawing.width);
      drift = Math.max(drift, Math.abs(target.left + target.width / 2 - drawing.left - drawing.width / 2),
        Math.abs(target.top + target.height / 2 - drawing.top - drawing.height / 2));
    }
    return { drift, sizes: widths.size };
  });
  assert.ok(sizes > 10, "the wireframe actually animated");
  assert.ok(drift < 0.05, `wireframe centre moved ${drift} CSS pixels`);
});

/** The middle of a line the wireframe in `button` has drawn, in the page: a press there lands on the drawing. Nothing
 * while it has drawn none (a wire is many short lines; one not drawn has no size). */
const onWireframe = (button) => button.evaluate((button) => {
  const svg = button.querySelector("svg");
  for (const line of svg.querySelectorAll("line")) {
    const box = line.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    if (box.width + box.height > 1 && svg.contains(document.elementFromPoint(x, y))) return { x, y };
  }
  return null;
});

test("a mouse click on a line of Zirma's wireframe still counts when the wireframe is redrawn under the press", async (t) => {
  const browser = await chrome(t);
  // Chrome sends no click when what was pressed on has left the page before the release, and the wireframe puts its
  // lines in a new order as it turns (entity/tesseract.js): a press on a line lost its click whenever a frame came
  // before the release. In the phone's dock (a narrow window with a mouse) and in the desktop's ask bar.
  for (const place of [
    { options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, button: ".dock-zirma", opens: ".ask-form" },
    { options: { viewport: { width: 1280, height: 760 } }, button: ".ask-figure", opens: ".workspace > .zirma" },
  ]) {
    const page = await browser.newPage({ ...place.options, reducedMotion: "no-preference" });
    await serveBuild(page);
    await page.clock.install();
    await page.goto("https://alfred.test/");
    await page.locator(".workspace").waitFor();
    // The desktop's ask bar, and the figure in it, is there while Zirma's panel is closed.
    if (!place.options.isMobile && await page.locator(place.opens).count()) {
      await page.keyboard.press("Meta+.");
      await page.locator(place.opens).waitFor({ state: "detached" });
    }
    const button = page.locator(place.button);
    await button.locator("line").first().waitFor({ state: "attached" });
    // The page's clock is held from here and moved by the test, so the press lasts the frames of the wireframe that
    // the test gives it, however slow the machine: held for 350 ms it would be talking, not a tap (shell/Dock.tsx).
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 100);
    let point = await onWireframe(button);
    for (let i = 0; i < 60 && !point; i++) { await page.clock.runFor(50); point = await onWireframe(button); }
    assert.ok(point, `the wireframe has drawn a line to press on (${place.button})`);
    const redrawn = await button.evaluateHandle((button) => {
      const seen = { times: 0 };
      new MutationObserver((records) => { seen.times += records.length; }).observe(button.querySelector("svg"), { subtree: true, childList: true, attributes: true });
      return seen;
    });
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.clock.runFor(100);
    assert.ok((await redrawn.jsonValue()).times > 0, `the wireframe was redrawn while the button was held (${place.button})`);
    await page.mouse.up();
    await page.locator(place.opens).waitFor({ timeout: 5000 });
    await page.close();
  }
});

/** Advance the existing animation clock and take a sample twice a second. */
async function sampleMotion(page, selectors, seconds) {
  const seen = selectors.map(() => new Set());
  for (let i = 0; i < seconds * 2; i++) {
    await page.clock.fastForward(500);
    const poses = await page.evaluate((selectors) => selectors.map((selector) => {
      const { state, move } = document.querySelector(selector).dataset;
      return [state, move].filter(Boolean);
    }), selectors);
    poses.forEach((pose, index) => pose.forEach((name) => seen[index].add(name)));
  }
  return seen;
}

test("the Coding and dock figures vary at rest and yield to a real status or reduced motion", async (t) => {
  const browser = await chrome(t);
  const page = await browser.newPage({ viewport: { width: 402, height: 874 }, isMobile: true });
  const snapshot = await serveBuild(page);
  await page.clock.install();
  // Let the fixture announce a changed snapshot through the same EventSource as the home node.
  await page.addInitScript(() => {
    window.EventSource = class extends EventTarget {
      constructor() { super(); window.fixtureEvents = this; }
      close() {}
    };
  });
  // A figure starts its resting moves on a beat of its own, drawn at random (entity/tesseract.js): from some beats a
  // sample this long ends before every move has come round. Here they all start on the first.
  await page.addInitScript(() => { Math.random = () => 0.05; });
  await page.goto("https://alfred.test/#p=core.dev");
  const header = ".dev-new-head svg", dock = ".dock-zirma svg";
  await page.locator(header + "[data-state]").waitFor();
  const [headerPoses, dockPoses] = await sampleMotion(page, [header, dock], 48);
  for (const poses of [headerPoses, dockPoses]) {
    assert.ok(poses.has("ponder") && poses.has("flow"), "both double rotation and flow are shown");
  }
  assert.ok(headerPoses.has("unfold"), "the Coding figure has room to unfold");
  assert.ok(!dockPoses.has("unfold"), "the small dock figure keeps its compact gestures");
  // Poking the header during a roll brings the touch gesture forward.
  const mark = page.locator(header);
  for (let i = 0; i < 50 && !["ponder", "flow"].includes(await mark.getAttribute("data-state")); i++) {
    await page.clock.fastForward(500);
  }
  assert.ok(["ponder", "flow"].includes(await mark.getAttribute("data-state")));
  await mark.dispatchEvent("pointerdown");
  await page.clock.fastForward(600);
  assert.equal(await mark.getAttribute("data-move"), "poke");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const [greeting, resting] = await sampleMotion(page, [header, dock], 12);
  assert.deepEqual([...greeting], ["hello"]);
  assert.deepEqual([...resting], ["rest"]);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  // A real status wins over the resting moves: the dock's figure works while a run runs, and shows a notice.
  async function checkStatus(expected) {
    await page.evaluate(() => window.fixtureEvents.dispatchEvent(new Event("open")));
    await page.clock.fastForward(400);
    await page.locator(dock + `[data-state="${expected}"]`).waitFor();
    const [poses] = await sampleMotion(page, [dock], 12);
    assert.deepEqual([...poses], [expected]);
  }
  snapshot.runs = [{ state: "running" }];
  await checkStatus("work");
  snapshot.notices = [{ kind: "run_interrupted", class: "needs_you" }];
  await checkStatus("notice");
});

test("a line with a day and an hour is said to Zirma like any other: the bar reads nothing and writes nothing itself", async (t) => {
  const browser = await chrome(t);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const state = await serveBuild(page);
  state.modules.calendar = { events: [], sources: [{ account: "fixture", canWrite: true, calendars: [{ id: "one", writable: true }] }] };
  const asked = Promise.withResolvers();
  await page.route("**/api/runs", (route) => {
    asked.resolve(route.request().postDataJSON());
    return route.fulfill({ json: { run: { conversationId: "new-conversation" } } });
  });
  const writes = [];
  page.on("request", (request) => { if (request.url().includes("/api/ops/")) writes.push(request.url()); });
  await page.goto("https://alfred.test/");
  await page.locator(".dock-zirma").click();
  const field = page.locator(".ask-form [role=combobox]");
  await field.fill("Groceries tomorrow, meeting tomorrow at 3pm");
  // Nothing is read over the bar while the words are typed (docs/design/one-line.md 2.4: the rules only check).
  assert.equal(await page.locator(".ask-take").count(), 0);
  await field.press("Enter");
  assert.equal((await asked.promise).goal, "Groceries tomorrow, meeting tomorrow at 3pm");
  assert.deepEqual(writes, []);
});

test("a file stays with a dated question in the phone ask bar", async (t) => {
  const browser = await chrome(t);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await serveBuild(page);
  const uploading = Promise.withResolvers();
  await page.route("**/api/files?*", async (route) => {
    await uploading.promise;
    await route.fulfill({ json: { id: "file-1", name: "notes.txt", kind: "text", size: 5 } });
  });
  const asked = Promise.withResolvers();
  await page.route("**/api/runs", (route) => {
    asked.resolve(route.request().postDataJSON());
    return route.fulfill({ json: { run: { conversationId: "new-conversation" } } });
  });
  const quickWrites = [];
  page.on("request", (request) => { if (request.url().includes("/api/ops/")) quickWrites.push(request.url()); });
  await page.goto("https://alfred.test/");
  await page.locator(".dock-zirma").click();
  const form = page.locator(".ask-form");
  const field = form.getByRole("combobox");
  await field.fill("Review tomorrow");
  await form.locator('input[type="file"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") });
  await page.locator(".attach-chip[data-state=uploading]").waitFor();
  await field.press("Enter");
  assert.equal(await field.getAttribute("aria-expanded"), "false");
  assert.deepEqual(quickWrites, []);
  uploading.resolve();
  await page.locator(".attach-chip[data-state=ready]").waitFor();
  await field.press("Enter");
  const request = await asked.promise;
  assert.equal(request.goal, "Review tomorrow");
  assert.deepEqual(request.attachments, ["file-1"]);
  assert.deepEqual(quickWrites, []);
  await page.locator(".attach-chip").waitFor({ state: "detached" });
});
