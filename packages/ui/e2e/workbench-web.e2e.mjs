/** A web page on a thing's desk (docs/design/workbench.md §16.4 网页, §16.11; dev-terminal-browser.md §5; D4; §16.17).
 * In the Mac app a link pressed among the tiles of the thing's Home's 「链接」 (desk.md v0.5 §3.1) goes on the desk,
 * beside the work, in the app's browser pane, laid over the place the sheet keeps for it, with a bar over it: back, the
 * address, reload and 「在浏览器里打开」; in use, the ask bar at its foot has its eye (§16.17 5). The middle holds one web
 * page, beside the page: another takes its place, never a page's (§16.19). Where it was browsed to is kept on the
 * device; the Home lists the web pages the desk has had first among its links, newest first and named by their title
 * as last seen, and one pressed there comes back where it was browsed to; the folder opens there again. The desk's 「专注」 gives it the whole middle for a while; 「收起」 puts it away. The eye, opened, keeps the site in
 * the goal's file; the first time, a tip over it says so, and the pane gives up that strip. A card over the page
 * sends the pane away. Without the pane a link goes to the user's browser, and a web page kept on the desk is a card.
 * In Chinese and English, wide and narrow; no words overlap.
 * The Mac app's pane is stood in for by a bridge of this test's own (it says what it was told and where it was laid);
 * a real home node on a throwaway world; nothing asks a model, and no site is reached.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createLinksModule, listClips } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: { root: "目标", bench: "工作台", name: "面试", sentence: "三月前把常见题型过一遍", solution: "LRU 题解", cards: ["题库", "数据结构课"], see: /^点一下，让 Zirma 读 problems\.example\.com/, seeing: /^Zirma 能读 problems\.example\.com/, hint: "问这个网页…", tip: "点眼睛，让 Zirma 读这个网站", out: "在浏览器里打开", wide: "只看这一页", narrow: "两页并排", back: "上一页" },
  en: { root: "Goals", bench: "Workbench", name: "Interviews", sentence: "Cover the common patterns before March", solution: "LRU write-up", cards: ["Problem bank", "Data structures course"], see: /^Press to let Zirma read problems\.example\.com/, seeing: /^Zirma can read problems\.example\.com/, hint: "Ask about this web page…", tip: "Press the eye to let Zirma read this site", out: "Open in your browser", wide: "Just this one", narrow: "Side by side", back: "Previous page" },
};
const SITES = ["https://problems.example.com/lru-cache", "https://course.example.edu/lecture-9"];
const BROWSED = "https://problems.example.com/p/146";

/** The Mac app's bridge, as the page sees it (preload.cjs), with a pane that only says what it was told. A page it
 * goes to has the title "Page at <path>", 30ms after it is told (`__paneTakes` for longer). `__browse(url)` is the
 * user following a link inside the pane. */
function standIn() {
  const listeners = new Set();
  let state = { open: false, url: "", title: "", loading: false, canGoBack: false, canGoForward: false };
  // `going`: pages it was sent to and has not yet said it got to.
  const pane = { calls: [], bounds: null, shown: false, going: 0 };
  window.__pane = pane;
  const say = () => { for (const listener of listeners) listener({ ...state }); };
  const titleOf = (url) => `Page at ${new URL(url).pathname}`;
  window.__browse = (url) => {
    state = { ...state, loading: true }; say();
    state = { ...state, url, title: titleOf(url), loading: false, canGoBack: true }; say();
  };
  window.alfredDesktop = {
    deviceId: "stand-in-mac", onFocusRun: () => () => {}, onFocusComposer: () => () => {}, onAttention: (listener) => { listener(true); return () => {}; },
    browser: {
      show(bounds) { pane.calls.push(["show"]); pane.bounds = bounds; pane.shown = true; state = { ...state, open: true }; say(); },
      hide() { pane.calls.push(["hide"]); pane.shown = false; state = { ...state, open: false }; say(); },
      go(url) {
        pane.calls.push(["go", url]);
        state = { ...state, loading: true }; say();
        pane.going++;
        setTimeout(() => { state = { ...state, url: new URL(url).href, title: titleOf(url), loading: false, canGoBack: true }; say(); pane.going--; }, window.__paneTakes ?? 30);
      },
      back() { pane.calls.push(["back"]); }, forward() { pane.calls.push(["forward"]); }, reload() { pane.calls.push(["reload"]); },
      onState(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    },
  };
}

/** Words that overlap other words or lie outside the window, on the desk and the bar under it. */
const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .notes:not(.notes .notes), main.page > .ask, .ev-pop")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement, style = getComputedStyle(el);
      if (!node.textContent.trim() || style.visibility === "hidden" || el.closest("[hidden]") || !el.getClientRects().length) continue;
      let hidden = false;
      let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
      for (let up = el; up && up !== document.body; up = up.parentElement) {
        const shown = getComputedStyle(up);
        if (shown.visibility === "hidden" || shown.opacity === "0") { hidden = true; break; }
        if (shown.overflowX === "visible") continue;
        const edge = up.getBoundingClientRect();
        clip = { left: Math.max(clip.left, edge.left), top: Math.max(clip.top, edge.top), right: Math.min(clip.right, edge.right), bottom: Math.min(clip.bottom, edge.bottom) };
      }
      if (hidden) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        const box = { left: Math.max(rect.left, clip.left), top: Math.max(rect.top, clip.top), right: Math.min(rect.right, clip.right), bottom: Math.min(rect.bottom, clip.bottom) };
        if (box.right - box.left >= 1 && box.bottom - box.top >= 1) seen.push({ el, box, text: node.textContent.trim().slice(0, 24) });
      }
    }
  }
  const layer = (el) => (el.closest(".ev-pop") ? "pop" : el.closest(".nt-menu, .nt-history") ? "over" : "page");
  const overlaps = [], outside = [];
  for (let i = 0; i < seen.length; i++) {
    const a = seen[i];
    if (a.box.right > innerWidth + 1 || a.box.left < -1) outside.push(a.text);
    for (let j = i + 1; j < seen.length; j++) {
      const b = seen[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el) || layer(a.el) !== layer(b.el)) continue;
      if (Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 2 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 3) overlaps.push(`${a.text} | ${b.text}`);
    }
  }
  return { overlaps, outside, sideways: document.documentElement.scrollWidth > innerWidth + 1 };
});
const TIDY = { overlaps: [], outside: [], sideways: false };

/** A throwaway world with one thing: a page to work on, and its workbench page holding two links saved in Links.
 * `pane`: the page has the Mac app's bridge. `kept(folder)`: what this device kept of the desk before the page opened. */
async function open(t, locale, width, { height = 860, colorScheme = "light", pane = true, kept } = {}) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "workbench-web");
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const goals = createGoalsModule({ notes, todos: (world) => listTodos(world, { includeDone: true }), links: (world) => listClips(world) });
  const w = WORDS[locale];
  const { home, base, op } = await serve({ modules: [todoModule, links, notes, goals] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const thing = (await op("goal.create", { name: w.name, sentence: w.sentence, template: "exam" })).id;
  const folder = `${w.root}/${w.name}`;
  await op("note.create", { parent: folder, title: w.solution, body: `${w.sentence}\n` });
  const clips = [];
  for (const [n, url] of SITES.entries()) clips.push((await op("link.save", { url, title: w.cards[n] })).clip);
  const query = async (name, input) => (await (await fetch(`${base}/api/queries/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input }) })).json()).result;
  const coverId = `${folder}/${w.bench}`;
  const words = `\`\`\`zirma\nwidget: todos\nsize: main\n\`\`\`\n\n\`\`\`zirma\nwidget: links\n${clips.map((clip) => `- ${clip.url}\n`).join("")}\`\`\`\n`;
  const detail = await query("note.page", { id: coverId });
  const saved = await fetch(`${base}/api/notes/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ library: detail.library, id: coverId, base: detail.fp, text: words }) });
  assert.equal(saved.status, 200, "the workbench page is written");
  const goalFile = (await query("goal.detail", { id: thing })).pages.goal;

  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  if (pane) await context.addInitScript(standIn);
  if (kept) await context.addInitScript(([key, value]) => { if (!sessionStorage.getItem("kept")) { localStorage.setItem(key, value); sessionStorage.setItem("kept", "1"); } }, [`zirma.desk.${thing}`, JSON.stringify(kept(folder))]);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  const opened = [];
  context.on("page", (tab) => { if (tab !== page) { opened.push(tab.url()); void tab.close().catch(() => undefined); } });
  await page.goto(`${base}/#p=goal.home&item=${thing}/p/${encodeURIComponent(w.solution)}`);
  await page.locator(".dk-sheet").first().waitFor();
  /** The thing's Home, its 「链接」 shown: reached by its place in the folder's side, which is opened first where it is
   * folded away. */
  const peekLinks = async () => {
    if (!(await page.locator(".hm").count())) {
      if ((await page.locator(".dk-chip").count()) && !(await page.locator(".notes[data-drawer]").count())) await page.locator(".dk-chip").first().click();
      await page.locator(".gl-place[data-place=home]").click();
    }
    await page.locator(".hm-block[data-block=links] .hm-tile").first().waitFor();
  };
  /** The tile on the Home that leads to `url`, to press: the desk's own, while it has had that web page, which comes
   * first; else the cover's. */
  const link = async (url) => { await peekLinks(); return page.locator(`.hm-block[data-block=links] .hm-tile[title="${url}"]`).first(); };
  /** The Home's 「链接」, in their order: where each leads, and its name. */
  const homeLinks = () => page.locator(".hm-block[data-block=links] .hm-tile").evaluateAll((all) => all.map((one) => ({ url: one.title, name: one.querySelector(".hm-tile-name").textContent })));
  /** The goal's own file as it is kept. */
  const file = () => readFileSync(join(dataDir, "Notes", `${goalFile}.md`), "utf8");
  const until = async (check, message) => {
    const end = Date.now() + 5000;
    while (!(await check()) && Date.now() < end) await page.waitForTimeout(40);
    assert.ok(await check(), typeof message === "function" ? message() : message);
  };
  return {
    page, base, w, thing, folder, broke, opened, link, peekLinks, homeLinks, file, until,
    pane: () => page.evaluate(() => window.__pane),
    /** What the middle shows, left then right: a page by its title, a web page by the address in its bar. */
    names: () => page.evaluate(() => [...document.querySelectorAll(".dk-sheet")].filter((one) => one.getClientRects().length)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .map((one) => (one.classList.contains("dk-web") ? one.querySelector(".dk-web-at input")?.value : one.querySelector(".nt-title")?.value) ?? null)),
    item: () => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item")),
    /** A picture (SHOTS=<folder>), with a made-up site drawn where the pane is laid: the stand-in draws nothing. */
    shot: async (name) => {
      if (!process.env.SHOTS) return;
      await page.evaluate(() => {
        const { bounds, shown } = window.__pane ?? {};
        if (!shown || !bounds) return;
        const site = document.createElement("div");
        site.id = "made-up-site";
        Object.assign(site.style, { position: "fixed", left: `${bounds.x}px`, top: `${bounds.y}px`, width: `${bounds.width}px`, height: `${bounds.height}px`, background: "#fff", color: "#1f2328", font: "14px/1.5 -apple-system, sans-serif", padding: "28px 32px", boxSizing: "border-box", overflow: "hidden", zIndex: 9999, borderBottomLeftRadius: "13px", borderBottomRightRadius: "13px" });
        site.innerHTML = "<div style='display:flex;gap:10px;align-items:center;margin-bottom:22px'><b style='background:#ffa116;color:#fff;border-radius:6px;padding:2px 8px'>P</b><span style='color:#666'>Problems · Explore · Discuss</span></div><h2 style='margin:0 0 8px;font-size:20px'>146. LRU Cache</h2><p style='color:#2e7d32;margin:0 0 16px'>Medium</p><p>Design a data structure that follows the constraints of a Least Recently Used (LRU) cache.</p><p>Implement the LRUCache class: get(key) returns the value of the key if it exists, otherwise -1; put(key, value) updates the value, or adds the pair, and evicts the least recently used key when the number of keys exceeds the capacity.</p><pre style='background:#f6f8fa;padding:12px;border-radius:8px'>Input: [\"LRUCache\", \"put\", \"put\", \"get\"]\nOutput: [null, null, null, 1]</pre>";
        document.body.append(site);
      });
      await page.screenshot({ path: join(process.env.SHOTS, `web-${locale}-${width}${colorScheme === "dark" ? "-dark" : ""}-${name}.png`) });
      await page.evaluate(() => document.getElementById("made-up-site")?.remove());
    },
  };
}

/** The hint over the ask bar, shown once: where it lies across the pane, the pane stops above it, and has its place
 * whole once it is put away. */
/** How many times what is under `selector` changes in `ms` while nothing is done, Zirma's figure (which moves by
 * itself) aside. */
const changesIn = (page, selector, ms) => page.evaluate(([selector, ms]) => new Promise((done) => {
  let changes = 0;
  const own = (one) => !(one.target.nodeType === 1 ? one.target : one.target.parentElement)?.closest("svg");
  const watch = new MutationObserver((list) => { changes += list.filter(own).length; });
  watch.observe(document.querySelector(selector), { subtree: true, childList: true, attributes: true, characterData: true });
  setTimeout(() => { watch.disconnect(); done(changes); }, ms);
}), [selector, ms]);

async function hintGone(desk) {
  const tip = desk.page.locator(".pick-tip");
  if (!(await tip.isVisible())) return;
  // Read until it has a box: for a moment as the pane is laid, the browser may not have one to give.
  let over = await tip.boundingBox();
  for (const end = Date.now() + 2000; !over && Date.now() < end; over = await tip.boundingBox()) await desk.page.waitForTimeout(30);
  if (!over) return;
  const { bounds, shown } = await desk.pane();
  const across = shown && bounds.x < over.x + over.width && over.x < bounds.x + bounds.width;
  if (across) assert.ok(bounds.y + bounds.height <= over.y, `the pane stops above the hint: ${JSON.stringify({ bounds, over })}`);
  await tip.getByRole("button").click();
  await desk.page.waitForTimeout(100);
}

/** Where the pane was laid matches the place its sheet keeps for it, once it has followed (a frame or two after the
 * place changed). */
async function laidOver(desk) {
  const now = async () => [await desk.page.locator(".dk-web-place").evaluate((el) => { const box = el.getBoundingClientRect(); return { x: box.left, y: box.top, width: box.width, height: box.height }; }), await desk.pane()];
  let [place, { bounds, shown }] = await now();
  for (const end = Date.now() + 2000; shown && ["x", "y", "width", "height"].some((side) => Math.abs(bounds[side] - place[side]) > 2) && Date.now() < end; [place, { bounds, shown }] = await now()) await desk.page.waitForTimeout(50);
  assert.ok(shown, "the pane is shown");
  for (const side of ["x", "y", "width", "height"]) assert.ok(Math.abs(bounds[side] - place[side]) <= 2, `the pane is laid over its place (${side}: ${bounds[side]} against ${place[side]})`);
}

for (const locale of ["zh", "en"]) {
  test(`a link opens beside the work in the pane, is kept where it was browsed to, and Zirma sees its site only when let (${locale})`, async (t) => {
    const desk = await open(t, locale, 1440);
    const { page, w } = desk;
    // A link from the Home's 「链接」: on the desk beside the page being written, and in use, since it is what the
    // user went to the desk for (§16.17 3); the pane goes to it.
    await (await desk.link(SITES[0])).click();
    await page.locator(".gl-preview [data-add]").click();
    await page.locator(".dk-web").waitFor();
    assert.equal(await page.locator(".dk-sheet").count(), 2);
    assert.deepEqual(desk.opened, [], "no tab of the user's browser");
    await desk.until(async () => (await desk.pane()).calls.some(([what, url]) => what === "go" && url === SITES[0]), "the pane goes to the link");
    await desk.until(async () => (await page.locator(".dk-web-at input").inputValue()) === SITES[0], "the bar says where it is");
    await hintGone(desk);
    assert.deepEqual(await desk.names(), [w.solution, SITES[0]], "beside the page being written");
    // In use: the address names it, by where it was taken out, whatever it is browsed to. The ask bar is at its foot,
    // asking about it, with its eye shut: Zirma does not read a site it was not let.
    await desk.until(async () => (await desk.item()) === `${desk.thing}/w/${SITES[0]}`, "the address names the web page in use");
    await page.locator(".dk-web .dk-ask .dk-eye").waitFor();
    assert.equal(await page.locator(".dk-web .dk-ask [role=combobox]").getAttribute("placeholder"), w.hint);
    assert.equal(await page.locator(".dk-eye").getAttribute("aria-pressed"), "false");
    assert.match(await page.locator(".dk-eye").getAttribute("aria-label"), w.see);
    // And it settles: nothing at its foot changes while nothing is done (a callback made anew each time it was drawn
    // once kept the desk drawing itself without end here, until the Mac app's page ran out of memory).
    const changes = await changesIn(page, ".dk-web .dk-ask", 1000);
    assert.ok(changes < 20, `the line at the web page's foot settles: ${changes} changes in a second`);
    // Beside a page the web page is the bigger one (§16.16): a site is laid out for a wide window.
    const [paper, site] = await page.evaluate(() => [".dk-mid > .dk-sheet:not(.dk-web)", ".dk-mid > .dk-web"].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().width)));
    assert.ok(site > paper * 1.3, `the web page has the bigger share: ${paper} | ${site}`);
    // The first time, a tip over the eye says what it does, and the pane gives up the strip it is over.
    assert.equal((await page.locator(".dk-eye-tip").textContent()).trim(), w.tip);
    await desk.until(async () => {
      const [tip, laid] = [await page.locator(".dk-eye-tip").boundingBox(), (await desk.pane()).bounds];
      return tip && laid && laid.y + laid.height <= tip.y + 1;
    }, "the pane stops above the tip");
    assert.deepEqual(await untidy(page), TIDY, "the line with its eye");
    await desk.shot("1-beside");
    // The page being written pressed, it is in use again: the bar goes to its foot, the eye with it, and the pane has
    // its whole place.
    await page.locator(".dk-mid > .dk-sheet:not(.dk-web) .nt-doc").first().click({ position: { x: 40, y: 40 } });
    await desk.until(async () => (await desk.item()) === `${desk.thing}/p/${w.solution}`, "the page being written is in use again");
    assert.equal(await page.locator(".dk-eye").count(), 0, "the eye is in the web page's own line, while it is in use");
    await laidOver(desk);
    // Pressed, the web page is in use again (above its buttons, clear of the seam, which takes the pointer a little
    // either side of its line).
    await page.locator(".dk-web-bar").click({ position: { x: 24, y: 4 } });
    await desk.until(async () => (await desk.item()) === `${desk.thing}/w/${SITES[0]}`, "the address names the web page in use");
    await page.locator(".dk-web .dk-ask .dk-eye").waitFor();
    await desk.shot("1a-line");
    await page.evaluate((url) => window.__browse(url), BROWSED);
    await desk.until(async () => (await page.locator(".dk-web-at input").inputValue()) === BROWSED, "browsed: the bar says where it is now");
    assert.equal(await desk.item(), `${desk.thing}/w/${SITES[0]}`, "browsing does not change the address");

    // On the Home, the web page the desk has had comes first among the links, named by the page's title as last seen.
    await page.evaluate(() => { window.__paneTakes = 400; });
    await desk.peekLinks();
    assert.deepEqual((await desk.homeLinks())[0], { url: SITES[0], name: "Page at /p/146" }, "the Home names it by the page's title");
    assert.deepEqual(await untidy(page), TIDY, "the Home with the desk's web page");
    await desk.shot("1b-home");
    // Another link: it takes the web page's place, not the page's. The pane is slow to get there.
    await (await desk.link(SITES[1])).click();
    assert.equal(await page.locator(".gl-preview [data-half=main]").count(), 0);
    await page.locator(".gl-preview [data-half=beside]").click();
    await desk.until(async () => (await desk.pane()).calls.some(([what, url]) => what === "go" && url === SITES[1]), "the pane goes to the other link");
    assert.equal(await page.locator(".dk-sheet").count(), 2);
    assert.equal(await page.locator(".dk-web").count(), 1);
    assert.deepEqual((await desk.names()).length, 2, "the page and one web page beside it");
    // ‹ in the top bar, pressed before the pane has got to the other, brings the first one back where it was browsed
    // to; the pane's late word of the other is not taken for it.
    await page.getByRole("button", { name: w.back }).click();
    const lastGo = async () => (await desk.pane()).calls.filter(([what]) => what === "go").at(-1)?.[1];
    await desk.until(async () => (await lastGo()) === BROWSED, "the first one is back where it was browsed to");
    await desk.until(async () => (await page.evaluate(() => window.__pane.calls.length)) && (await page.locator(".dk-web-at input").inputValue()) === BROWSED, "and the bar says so");
    await desk.until(async () => !(await desk.pane()).going, "the pane has had its say of every page it was sent to");
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await page.locator(".dk-web-at input").inputValue(), BROWSED, "still there once the pane has had its say");
    await page.evaluate(() => { window.__paneTakes = 30; });

    // The eye opened: the site kept in the goal's file, the tip gone for good; shut again, taken back.
    await page.locator(".dk-eye").click();
    await desk.until(async () => /\nreads: problems\.example\.com\n/.test(desk.file()), () => `the site is kept in the goal's file: ${desk.file()} ${desk.broke}`);
    await desk.until(async () => (await page.locator(".dk-eye").getAttribute("aria-pressed")) === "true", "the eye says Zirma reads it");
    assert.match(await page.locator(".dk-eye").getAttribute("aria-label"), w.seeing);
    assert.equal(await page.locator(".dk-eye-tip").count(), 0);
    await desk.shot("2-seeing");
    await page.locator(".dk-eye").click();
    await desk.until(async () => !/reads:/.test(desk.file()), "taken back, the file says nothing of it");
    await desk.until(async () => (await page.locator(".dk-eye").getAttribute("aria-pressed")) === "false", "the eye is shut again");
    assert.equal(await page.locator(".dk-eye-tip").count(), 0, "the tip does not come back");

    // A card over the page (the thing's own, from its name): the pane steps aside, and comes back when it closes.
    await page.locator(".gl-settings").click();
    await page.locator(".ev-pop").waitFor();
    await desk.until(async () => !(await desk.pane()).shown, "the pane is away while the card is open");
    await page.keyboard.press("Escape");
    await desk.until(async () => (await desk.pane()).shown, "and back when it closes");

    // Loaded again, the desk is as it was left: the web page out, where it was browsed to.
    await page.reload();
    await page.locator(".dk-web").waitFor();
    await desk.until(async () => (await desk.pane()).calls.some(([what, url]) => what === "go" && url === BROWSED), "the pane goes where the page was browsed to");
    await laidOver(desk);
    // 「专注」 in the strip: the web page in use has the whole middle, the page kept out of sight, and the pane follows;
    // pressed again, the two are side by side.
    await hintGone(desk);
    if (await page.locator(".dk-eye-tip").isVisible()) await page.locator(".dk-eye-tip button").click();
    const middle = await page.locator(".dk-mid").boundingBox();
    await page.locator(".dk").getByRole("button", { name: w.wide }).click();
    await page.locator(".dk-sheet[data-hidden]").waitFor({ state: "attached" });
    assert.ok(Math.abs((await page.locator(".dk-web").boundingBox()).width - middle.width) <= 2, "the whole middle");
    await laidOver(desk);
    assert.deepEqual(await untidy(page), TIDY, "the web page with the whole middle");
    await desk.shot("3-wide");
    await page.locator(".dk").getByRole("button", { name: w.narrow }).click();
    await page.locator(".dk-sheet[data-hidden]").waitFor({ state: "detached" });
    await laidOver(desk);
    // 「收起」 in the strip: the web page is put away, and the pane with it; both stay first among the Home's links, the
    // first one by its own title.
    await page.locator(".dk .dk-off").click();
    await desk.until(async () => !(await desk.pane()).shown && !(await page.locator(".dk-web").count()), "put away, the pane goes");
    await desk.peekLinks();
    const kept = (await desk.homeLinks()).slice(0, 2);
    assert.deepEqual(kept.map((one) => one.url), [SITES[0], SITES[1]]);
    assert.equal(kept[0].name, "Page at /p/146", "the first one keeps its own title");
    assert.deepEqual(desk.broke, []);
  });
}

for (const [locale, width, colorScheme] of [["zh", 1000, "light"], ["en", 880, "light"], ["zh", 760, "light"], ["zh", 1440, "dark"], ["en", 1180, "dark"]]) {
  test(`a web page beside a page fits the desk (${locale} ${width} ${colorScheme})`, async (t) => {
    const desk = await open(t, locale, width, { colorScheme });
    const { page } = desk;
    await (await desk.link(SITES[0])).click();
    await page.locator(".gl-preview [data-add]").click();
    await page.locator(".dk-web").waitFor();
    await desk.until(async () => (await page.locator(".dk-web-at input").inputValue()) === SITES[0], "loaded");
    // Pressed on the Home, the web page is to be seen on the desk, and no drawer is open over it.
    assert.equal(await page.locator(".notes[data-drawer]").count(), 0, "no drawer over the web page");
    // Opened again over the web page, the drawer sends the pane away (it would lie over the drawer), and folded it
    // brings it back.
    if (await page.locator(".dk-chip").count() && await page.locator(".dk-web").isVisible()) {
      await desk.until(async () => (await desk.pane()).shown, "the pane is laid");
      await page.locator(".dk-chip").click();
      await desk.until(async () => !(await desk.pane()).shown, "the pane is away while the drawer is open");
      await page.locator(".nt-scrim").click({ position: { x: width - 20, y: 300 } });
      await desk.until(async () => (await desk.pane()).shown, "and back once it is folded");
    }
    await page.waitForTimeout(400);
    assert.deepEqual(await untidy(page), TIDY);
    await hintGone(desk);
    // Opened from the Home, the web page is in use, its eye's tip up the first time: closed, the pane has its
    // whole place.
    if (await page.locator(".dk-eye-tip").isVisible()) await page.locator(".dk-eye-tip button").click();
    const visible = await page.locator(".dk-web").isVisible();
    // Too narrow for two, only the one in use shows: the pane is laid only while its sheet is seen.
    if (visible) await laidOver(desk); else assert.equal((await desk.pane()).shown, false);
    await desk.shot("narrow");
    assert.deepEqual(desk.broke, []);
  });
}

test("without the Mac app's pane a link goes to the user's browser, and a web page kept on the desk is a card", async (t) => {
  const kept = (folder) => { const solution = `${folder}/${WORDS.zh.solution}`; return { row: [solution, SITES[1]], mid: [solution, SITES[1]], use: 0, web: { [SITES[1]]: { url: SITES[1], title: "第 9 讲" } } }; };
  const desk = await open(t, "zh", 1440, { pane: false, kept });
  const { page, w } = desk;
  await page.locator(".dk-web-card").waitFor();
  assert.equal(await page.locator(".dk-web-card b").textContent(), "第 9 讲");
  assert.equal(await page.locator(".dk-web-card a").getAttribute("href"), SITES[1]);
  assert.equal(await page.locator(".dk-web-card a").textContent(), w.out);
  assert.equal(await page.locator(".dk-web-see").count(), 0, "no pane, nothing for Zirma to see");
  assert.deepEqual(await untidy(page), TIDY);
  await desk.shot("card");
  await (await desk.link(SITES[0])).click();
  await desk.until(async () => desk.opened.length === 1, "the link opens a tab of the user's browser");
  assert.equal(await page.locator(".hm").count(), 1, "the Home stays");
  await page.locator(".gl-place[data-place=desk]").click();
  await page.locator(".dk-web-card").waitFor();
  assert.equal(await page.locator(".dk-web").count(), 1, "and nothing more is on the desk");
  assert.deepEqual(desk.broke, []);
});
