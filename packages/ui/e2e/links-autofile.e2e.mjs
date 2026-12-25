/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/links-autofile.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). links-autofile.md §2, §4: the Auto-file
 * button asks once before it turns on, and turning it on goes through what is already in Not filed (off stops that,
 * §2 【改 2026-12-20】); the line says what the passes not seen yet did, categories put in an area too (§3.1), and
 * can undo it, an opened link Zirma filed can be put back, and Not filed offers to go through the rest, at once
 * (§2 【改 2026-12-24】). In both languages, wide and at a phone's width, with no text on top of other text. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { claimNextRun, finishRun, listAreas, openTicket, submitRun, updateSettings, withCoreContext } from "@zirma/core";
import { autoFileSnapshot, createLinksModule, ensureTopic, FILE_JOB, fileOne, filePassRun, importLinks, placeOne, recordPage, saveClip, turnAutoFile } from "@zirma/module-links";
import { chrome, throwawayWorld } from "./browser.mjs";

/** A filing pass, run as the home node runs one (server `startJob`): its run and the run's ticket, the pass begun with
 * them, the run then held here instead of by the node's executor, `act` filing as its model would, and the job's next
 * turn finishing the pass once the run has ended. */
const filePass = (w, act, { status = "completed", now = Date.now() } = {}) => {
  const job = filePassRun(w, { now });
  assert.ok(job, "a pass is due");
  const run = w.tx(() => {
    const id = submitRun(w, { requestId: job.requestId, goal: job.goal, profile: "link-file", now }).run.id;
    job.started(id, openTicket(w, { ...FILE_JOB, subject: null, run: id, now, completes: true }).id);
    return id;
  });
  assert.equal(claimNextRun(w, "e2e", { now })?.id, run);
  withCoreContext({ actor: "alfred", run: { id: run, owner: "e2e" } }, () => act((params) => fileOne(w, params), (params) => placeOne(w, params)));
  finishRun(w, run, "e2e", { status }, { now });
  filePassRun(w, { now });
};

/** Pairs of visible boxes that overlap, among the elements the selector finds. */
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].map((el) => [el, el.getBoundingClientRect()]).filter(([, box]) => box.width && box.height);
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [ea, a] = boxes[i], [eb, b] = boxes[j];
    if (ea.contains(eb) || eb.contains(ea)) continue;
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push(`${ea.className || ea.tagName} × ${eb.className || eb.tagName}`);
  }
  return hits;
}, selector);
/** Text cut off where it should not be: an element whose text is wider than its box, without an ellipsis to say so. */
const clipped = (page, selector) => page.evaluate((selector) => [...document.querySelectorAll(selector)]
  .filter((el) => el.getBoundingClientRect().width && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow !== "ellipsis")
  .map((el) => `${el.className}: ${el.textContent}`), selector);

test("Links: Auto-file, its line, its marks and Not filed's offer, in zh and en, wide and narrow", async (t) => {
  const browser = await chrome(t);
  const links = createLinksModule({ fetcher: async url => ({ url }), icons: async () => null, covers: async () => null });
  const { serve } = throwawayWorld(t, "links-autofile");
  const { home, base } = await serve({ modules: [links] });
  const w = home.world;
  const [first, second] = listAreas(w);
  const reading = ensureTopic(w, { name: "Reading", area: first.id });
  const save = (path, title, extra = {}) => { const made = saveClip(w, { url: `https://example.com/${path}`, ...extra }); assert.ok(!("error" in made), made.error); recordPage(w, made.clip.id, { title }); return made.clip.id; };
  save("mine", "A book I filed myself", { topicId: reading.id });
  // A folder of bookmarks that came in with no area.
  importLinks(w, { importId: "imp", entries: [{ url: "https://example.com/job", title: "A job board", kind: "clip", path: ["Job hunt", "Boards"] }] });
  // A pass that filed two (one into a category it made) and skipped one, as the home node would run it.
  const ids = [save("a", "Designing data-intensive applications, a long title that has to fit"), save("b", "Weekly tools roundup"), save("c", "Something odd")];
  turnAutoFile(w, true);
  filePass(w, (file, place) => {
    assert.match(file({ id: ids[0], category: "Reading" }), /Filed/);
    assert.match(file({ id: ids[1], category: "Tools", area: second.id }), /new category/);
    assert.match(place({ category: "Job hunt", area: first.id }), /Job hunt is in/);
  });
  turnAutoFile(w, false);
  save("loose1", "Not filed yet, one"); save("loose2", "Not filed yet, two");

  const shots = process.env.SHOTS;
  const words = {
    en: { button: "Auto-file", on: "Turn on", filed: "filed 2, new categories: 1 · categories given an area: 1", filedTo: "filed it under Reading", putBack: "Wrong, put it back", offer: "nobody has filed yet", go: "file them", started: "started filing", notFiled: "Not filed",
      old: /starting with the \d+ already in Not filed/, onOld: /filing the \d+ in Not filed first/ },
    zh: { button: "自动分类", on: "打开", filed: "归了 2 条，新建 1 个分类 · 1 个分类选好了领域", filedTo: "归到了 Reading", putBack: "不对，放回没分类", offer: "条还没人归过", go: "归一下", started: "开始归了", notFiled: "没分类",
      old: /没分类里现有的 \d+ 条也一起归/, onOld: /先归没分类的 \d+ 条/ },
  };

  for (const locale of ["en", "zh"]) {
    for (const [width, height] of [[1180, 790], [390, 780]]) {
      const say = words[locale];
      const shot = async (name) => { if (!shots) return; await page.waitForTimeout(400); await page.screenshot({ path: join(shots, `autofile-${locale}-${width}-${name}.png`) }); };
      updateSettings(w, { locale, firstRunAt: new Date().toISOString() });
      const page = await browser.newPage({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: width < 500, isMobile: width < 500 });
      page.setDefaultTimeout(5000);
      await page.goto(base + "/#p=link.list");
      await page.evaluate(() => { try { localStorage.removeItem("zirma.links.autofileAsked"); } catch { /* fresh */ } });

      const phone = width < 500;
      const button = page.locator(".la-button");
      // Wide: the line says what the last pass did, the button is in the head. Rows carry no mark of
      // who filed them (an opened link says it). A phone shows the links first: no line, no button in the head (⋯ has it).
      const line = page.locator(".la-line");
      await page.locator(".lr-row", { hasText: "Weekly tools roundup" }).waitFor();
      if (!phone) {
        await line.waitFor();
        assert.match(await line.innerText(), new RegExp(say.filed));
        assert.equal(await button.getAttribute("aria-pressed"), "false");
        assert.equal((await button.innerText()).trim(), say.button);
      } else {
        assert.equal(await line.isVisible(), false);
        assert.equal(await button.isVisible(), false);
      }
      assert.deepEqual(await overlaps(page, ".lk-head > *, .la-line > *"), [], `nothing on top of anything in the head and the line (${locale}, ${width})`);
      assert.deepEqual(await clipped(page, ".la-button, .lk-crumbs"), []);
      await shot("line");

      // First press: the card says what it does, with what is already in Not filed, and what it sends; turning it on
      // fills the button, says it is going through those first, and starts on them.
      const press = async () => {
        if (!phone) return button.click();
        await page.locator(".lk-more-wrap .lk-icon-btn").click();
        await page.locator(".lt-menu .la-menu-item").click();
      };
      await press();
      const card = page.locator(".la-card");
      await card.waitFor();
      assert.match(await card.locator("p").first().innerText(), say.old);
      assert.deepEqual(await overlaps(page, ".la-card h3, .la-card p, .la-card .lk-btn"), []);
      await shot("card");
      await card.locator(".lk-btn.solid", { hasText: say.on }).click();
      await card.waitFor({ state: "detached" });
      await page.locator('.la-button[aria-pressed="true"]').waitFor({ state: "attached" });
      const tell = page.locator(".tell", { hasText: say.onOld });
      await tell.waitFor();
      assert.equal(autoFileSnapshot(w).sweeping, true, "turned on: what is in Not filed is gone through");
      assert.deepEqual(await overlaps(page, ".tell, .tell *"), []);
      await shot("told");
      if (phone) {
        await page.locator(".lk-more-wrap .lk-icon-btn").click();
        await shot("menu");
        assert.match(await page.locator(".lt-menu .la-menu-item").innerText(), locale === "zh" ? /已开/ : / on$/);
        await page.keyboard.press("Escape");
      } else await shot("on");
      // Off again for the next round.
      await press();
      await page.locator(".la-card .lk-btn:not(.solid)").click();
      await page.locator('.la-button[aria-pressed="false"]').waitFor({ state: "attached" });
      assert.equal(autoFileSnapshot(w).sweeping, false, "turned off: that stops too");

      // An opened link Zirma filed says where, and can be put back.
      await page.locator(".lr-row", { hasText: "Designing data-intensive" }).locator(".lr-open").click();
      const filed = page.locator(".la-filed");
      await filed.waitFor();
      assert.match(await filed.innerText(), new RegExp(say.filedTo));
      assert.deepEqual(await overlaps(page, ".la-filed > *"), []);
      await shot("opened");
      await page.keyboard.press("Escape");

      // Not filed offers to go through what nobody filed; pressed, it starts at once.
      if (width > 500) await page.locator(".side-host .lt-node, .links .lt-node", { hasText: say.notFiled }).first().click();
      else {
        await page.goto(base + "/#p=link.list");
        await page.evaluate(() => localStorage.setItem("zirma.links.node", JSON.stringify("none")));
        await page.reload();
      }
      const offer = page.locator(".la-offer");
      await offer.waitFor();
      assert.match(await offer.innerText(), new RegExp(say.offer));
      assert.deepEqual(await overlaps(page, ".la-offer > *"), []);
      await offer.locator(".lk-btn", { hasText: say.go }).click();
      await page.locator(".tell", { hasText: say.started }).waitFor();
      await offer.waitFor({ state: "detached" });
      assert.equal(await page.locator(".la-card").count(), 0, "nothing asked");
      assert.equal(autoFileSnapshot(w).sweeping, true);
      await shot("sweep");
      turnAutoFile(w, true); turnAutoFile(w, false); // stopped again, for the next round
      await page.evaluate(() => localStorage.setItem("zirma.links.node", JSON.stringify("all")));
      await page.close();
    }
  }

  // Undo takes the pass back: the line goes, the category it made with it, and the one it put in an area is in none.
  const page = await browser.newPage({ viewport: { width: 1180, height: 790 } });
  await page.goto(base + "/#p=link.list");
  await page.locator(".la-line .lk-see").click();
  await page.locator(".la-line").waitFor({ state: "detached" });
  await page.locator(".tell").waitFor();
  await page.locator(".lt-node", { hasText: "Tools" }).waitFor({ state: "detached" });
  await page.locator(".lt-area", { hasText: /No area|没有领域/ }).waitFor();
  await page.close();
});
