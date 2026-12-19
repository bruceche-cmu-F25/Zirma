/** Run after npm run build:ui, with Chrome installed: node packages/desktop/test/todo-done.e2e.mjs
 * Ticking a todo off, on a real node, in English on a desktop and Chinese on a phone. The check ticked here answers
 * (a ring leaves it, rays fly out), a line is drawn through the title, and the row leaves the list; one already done
 * when its list is opened does none of that. Today's ring says one more was done, and is whole and marked once all
 * of today is. With reduced motion nothing flies or is drawn, and the todo is still done. No text overlaps and
 * nothing is wider than the window. Screenshots go to SHOTS when set. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const shots = process.env.SHOTS?.replace(/\/$/, "");
const pad = (n) => String(n).padStart(2, "0");
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const WORDS = {
  en: { long: "Call the bank about the returned transfer, then send the new payee details to the landlord and the accountant", short: "Post the signed contract", later: "Sort the old files" },
  zh: { long: "给银行打电话，问清楚转账为什么被退回，再把新的收款信息发给房东和会计各一份", short: "寄出签好的合同", later: "整理旧文件" },
};

/** The page on a node with two todos for today and one for tomorrow. `hold()` keeps the node's answer to a tick
 * until `release()`: the row then stays as it was ticked, so what it shows can be read without racing its leaving. */
async function todoPage(t, locale, viewport) {
  const { serve } = throwawayWorld(t, "todo-done");
  const { base, home, op } = await serve({ modules: [todoModule] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const words = WORDS[locale];
  await op("todo.add", { title: words.long, due: day(0) });
  await op("todo.add", { title: words.short, due: day(0) });
  await op("todo.add", { title: words.later, due: day(1) });
  const browser = await chrome(t);
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let release = () => {};
  const hold = async () => {
    const held = new Promise((resolve) => { release = resolve; });
    await page.route("**/api/ops/todo.complete", async (route) => { await held; await route.fallback(); }, { times: 1 });
  };
  await page.goto(base + "/#p=todo.list");
  const row = (title) => page.locator(".todo-byday li.todo", { hasText: title });
  await row(words.later).waitFor();
  return { page, words, row, errors, hold, release: () => release() };
}

/** The keyframes a check's ring (::before) and rays are given. */
const answer = (check) => check.evaluate((el) => [getComputedStyle(el, "::before").animationName, getComputedStyle(el.querySelector(".rays")).animationName]);

for (const [locale, width] of [["en", 1180], ["zh", 390]]) {
  test(`a todo ticked off answers, is struck through and leaves; today's ring fills (${locale}, ${width}px)`, async (t) => {
    const { page, words, row, errors, hold, release } = await todoPage(t, locale, { width, height: 900 });
    const shoot = (name) => shots ? page.screenshot({ path: `${shots}/todo-done-${name}-${locale}-${width}.png` }) : undefined;
    const progress = page.locator(".todo-progress").first();
    await progress.waitFor();
    assert.equal(await progress.getAttribute("data-full"), null);
    assert.equal(await page.locator(".todo-progress-ring i").count(), 0, "nothing was done just now: today's ring is still");
    assert.deepEqual(await answer(row(words.long).locator(".check")), ["none", "none"], "an open check does nothing");

    // The strike, read as the row starts to leave: where the line through the title ends up.
    await page.evaluate(() => {
      new MutationObserver((_, observer) => {
        const strike = document.querySelector("[data-leaving] .todo-strike");
        if (!strike) return;
        observer.disconnect();
        requestAnimationFrame(() => {
          for (const one of strike.getAnimations()) one.finish();
          window.struck = getComputedStyle(strike).backgroundSize;
        });
      }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-leaving"] });
    });
    await hold();
    const check = row(words.long).locator(".check");
    await check.click();
    await row(words.long).locator('.check[data-pop][aria-checked="true"]').waitFor();
    assert.deepEqual(await answer(check), ["check-halo", "check-rays"], "ticked here, a ring leaves the check and rays fly out");
    await page.waitForFunction(() => window.struck);
    assert.equal(await page.evaluate(() => window.struck), "100% 1.5px", "a line is drawn through the whole title");
    release();
    await row(words.long).waitFor({ state: "detached" });
    await page.locator(".todo-progress-ring i").first().waitFor({ state: "attached" });
    assert.equal(await progress.getAttribute("data-full"), null, "one of today's two is still open");

    // Done already when its list is opened: drawn, with nothing to celebrate.
    await page.locator(".todo-done .disclosure").click();
    const done = page.locator('.todo-done .check[aria-checked="true"]');
    await done.waitFor();
    assert.equal(await done.getAttribute("data-pop"), null);
    assert.deepEqual(await answer(done), ["none", "none"]);
    await shoot("one");

    // The last of today's: the ring is whole and its mark draws.
    await row(words.short).locator(".check").click();
    await row(words.short).waitFor({ state: "detached" });
    await page.locator(".todo-progress[data-full]").first().waitFor();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".todo-progress[data-full] path")).strokeDashoffset === "0px");
    await shoot("all");

    const overlaps = await page.evaluate(() => {
      const boxes = [...document.querySelectorAll(".todo-title, .todo-meta > span, .todo-at, .todo-end, .todo-when, .todo-progress > span:last-child, .todo-day-head h3, .todo-day-head .date, .disclosure")]
        .map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
      let hits = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
      }
      return hits;
    });
    assert.equal(overlaps, 0, "no text on top of other text");
    const tooWide = await page.evaluate(() => [...document.querySelectorAll(".todos *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).split(" ")[0]}`).slice(0, 5));
    assert.deepEqual(tooWide, [], "nothing wider than the window");
    assert.deepEqual(errors, []);
  });
}

test("with reduced motion nothing flies or is drawn, and the todo is done all the same", async (t) => {
  const { page, words, row, errors, hold, release } = await todoPage(t, "en", { width: 1180, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await hold();
  const check = row(words.short).locator(".check");
  await check.click();
  await row(words.short).locator('.check[data-pop][aria-checked="true"]').waitFor();
  assert.deepEqual(await answer(check), ["none", "none"]);
  release();
  await row(words.short).waitFor({ state: "detached" });
  await page.locator(".todo-done .disclosure").click();
  await page.locator(".todo-done li.todo", { hasText: words.short }).waitFor();
  assert.deepEqual(errors, []);
});
