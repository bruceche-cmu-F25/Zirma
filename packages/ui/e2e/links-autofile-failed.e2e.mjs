/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/links-autofile-failed.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). links-autofile.md §2: a pass whose run
 * did not go through leaves its links waiting, and the line on top of the page says when it tries again; closing the
 * line puts it away. In both languages, wide and narrow, with no text on top of other text. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { claimNextRun, finishRun, openTicket, submitRun, updateSettings, withCoreContext } from "@zirma/core";
import { createLinksModule, FILE_JOB, fileOne, filePassRun, QUIET_MS, recordPage, saveClip, setAutoFile } from "@zirma/module-links";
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
  withCoreContext({ actor: "alfred", run: { id: run, owner: "e2e" } }, () => act((params) => fileOne(w, params)));
  finishRun(w, run, "e2e", { status }, { now });
  filePassRun(w, { now });
};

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

test("Links: a pass that did not go through says when it tries again, in zh and en, wide and narrow", async (t) => {
  const browser = await chrome(t);
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const { serve } = throwawayWorld(t, "links-failed");
  const { home, base } = await serve({ modules: [links] });
  const w = home.world;
  setAutoFile(w, true);
  const made = saveClip(w, { url: "https://example.com/waits" });
  assert.ok(!("error" in made));
  recordPage(w, made.clip.id, { title: "A link that waits to be filed" });
  // A minute on, once the link has been alone long enough; its run does not go through.
  filePass(w, () => {}, { status: "failed", now: Date.now() + QUIET_MS + 1000 });

  // Half an hour on is tomorrow when this runs late in the evening.
  const said = { en: /Filing did not go through; trying again (tomorrow )?at \d\d:\d\d/, zh: /归类没成功，(明天 )?\d\d:\d\d 再试/ };
  for (const locale of ["en", "zh"]) {
    for (const width of [1180, 640]) {
      updateSettings(w, { locale, firstRunAt: new Date().toISOString() });
      const page = await browser.newPage({ viewport: { width, height: 780 }, locale: locale === "en" ? "en-US" : "zh-CN" });
      page.setDefaultTimeout(5000);
      await page.goto(base + "/#p=link.list");
      const line = page.locator(".la-line");
      await line.waitFor();
      assert.match(await line.innerText(), said[locale]);
      assert.equal(await line.locator(".lk-see").count(), 0, "nothing to undo");
      assert.deepEqual(await overlaps(page, ".lk-head > *, .la-line > *"), [], `nothing on top of anything (${locale}, ${width})`);
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `autofile-failed-${locale}-${width}.png`) });
      await page.close();
    }
  }
  const page = await browser.newPage({ viewport: { width: 1180, height: 780 } });
  await page.goto(base + "/#p=link.list");
  await page.locator(".la-line .la-close").click();
  await page.locator(".la-line").waitFor({ state: "detached" });
  await page.close();
});
