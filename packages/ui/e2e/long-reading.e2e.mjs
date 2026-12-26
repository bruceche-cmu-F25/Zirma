/** After building the UI, run `node packages/ui/e2e/long-reading.e2e.mjs` with Chrome installed (SHOTS=<dir> to keep
 * screenshots). Reading something long in a conversation: a turn's many steps fold under one line once it is done;
 * open, that line stays at the top of the turns while the steps scroll by, a command's own line stops under it while
 * what it printed scrolls by, and a block of code keeps its language and copy button at the top. Shut from the middle,
 * a head comes back into view. In a development session and on the Chats page, in Chinese and English, wide and
 * narrow; no head lies over another. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const date = "2026-01-01T10:00:00Z";
const lines = (n, line) => Array.from({ length: n }, (_, index) => line(index + 1)).join("\n");
const code = lines(90, (n) => `const value${n} = compute(${n}); // line ${n}`);
const reply = (zh) => `${zh ? "改好了，登录页不再转圈。改动在下面。" : "Fixed: the sign-in page no longer loops. The change is below."}\n\n\`\`\`ts\n${code}\n\`\`\`\n\n${zh ? "测试都过了。" : "The tests pass."}`;
const run = (zh, extra = {}) => ({
  id: "r1", requestId: "r1", conversationId: "work", goal: zh ? "登录页一直转圈，查一下原因" : "The sign-in page loops, find out why", profile: "dev", state: "succeeded",
  createdAt: date, updatedAt: date, attempt: 1, leaseOwner: null, leaseUntil: null, cancelRequested: false,
  outcome: { status: "completed", reply: reply(zh), receipts: [] }, request: null, context: null, automationId: null, ...extra,
});
let seq = 0;
const step = (id, payload) => ({ seq: ++seq, id: `e${seq}`, at: date, kind: "run.step", subject: null, runId: "r1", actor: null, payload: { step: id, status: "done", ...payload } });
/** Twelve steps: files read, and two commands with a lot printed, the second of which failed. */
const steps = (zh) => [
  ...Array.from({ length: 5 }, (_, index) => step(`read${index}`, { tool: "read", label: zh ? "读文件" : "Read", about: `src/sign-in/part-${index + 1}.ts` })),
  step("test", { tool: "bash", kind: "command", label: "bash", about: "npm test -- --reporter=dot", exit: 0, ms: 4200, output: lines(160, (n) => `ok ${n} - sign-in case ${n}`) }),
  ...Array.from({ length: 4 }, (_, index) => step(`edit${index}`, { tool: "edit", label: zh ? "改文件" : "Edit", about: `src/sign-in/part-${index + 1}.ts` })),
  step("lint", { tool: "bash", kind: "command", label: "bash", about: "npm run lint", status: "failed", exit: 1, ms: 900, output: lines(40, (n) => `src/sign-in/part-1.ts:${n} unused variable`) }),
  step("again", { tool: "bash", kind: "command", label: "bash", about: "npm run lint", exit: 0, ms: 800 }),
];

/** Where things are in the turns: the list's own top and bottom, and each asked-for head's. */
const places = (page, selectors) => page.evaluate((wanted) => {
  const turns = document.querySelector(".turns").getBoundingClientRect();
  const at = (selector) => { const box = document.querySelector(selector)?.getBoundingClientRect(); return box ? { top: box.top - turns.top, bottom: box.bottom - turns.top } : null; };
  return { height: turns.height, ...Object.fromEntries(Object.entries(wanted).map(([name, selector]) => [name, at(selector)])) };
}, selectors);
/** Scrolls the turns so that the middle of what a selector finds is at the middle of the list. */
const toMiddleOf = (page, selector) => page.evaluate((wanted) => {
  const turns = document.querySelector(".turns"), box = document.querySelector(wanted).getBoundingClientRect(), frame = turns.getBoundingClientRect();
  turns.scrollTop += box.top + box.height / 2 - (frame.top + frame.height / 2);
}, selector);

for (const locale of ["en", "zh"]) for (const width of [1280, 420]) {
  const zh = locale === "zh";
  test(`Code (${locale}, ${width}): many steps fold; open, their line, a command's and a code block's stay at the top`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ locale: zh ? "zh-CN" : "en-US", serviceWorkers: "block", viewport: { width, height: 760 } });
    page.setDefaultTimeout(6000);
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `long-reading-code-${locale}-${width}-${name}.png`) }); };
    const project = { id: "app", name: "App", createdAt: date, trustedAt: date, path: "/sample/app" };
    const conversation = { id: "work", title: zh ? "登录页转圈" : "Sign-in loop", projectId: project.id, mode: "edits", model: null, thinking: null,
      base: "abc", archivedAt: null, createdAt: date, updatedAt: date, busy: 0, attention: 0, lastGoal: null };
    await withoutNode(page, { protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [conversation], projects: [project],
      settings: { locale, firstRunAt: date }, devAccess: "allowed", proposals: [], automations: [], runs: [], notices: [] });
    await page.route("**/api/**", (route) => {
      const { pathname } = new URL(route.request().url());
      const json = (value) => route.fulfill({ json: value });
      if (pathname === "/api/models") return json({ models: [] });
      if (pathname === "/api/conversations/work") return json({ conversation, runs: [run(zh)], activity: { r1: steps(zh) }, receipts: {}, nextCursor: null });
      if (pathname.endsWith("/changes")) return json({ files: [], suggested: [], base: "abc", branch: "fix/sign-in" });
      if (pathname.endsWith("/branch")) return json({ branch: "fix/sign-in", main: "main", ahead: 0, upstream: true, remote: true, publish: null });
      if (pathname.endsWith("/pr")) return json({ pr: null });
      if (pathname.endsWith("/processes")) return json({ processes: [] });
      return route.fallback();
    });

    await page.goto("https://zirma.test/#p=core.dev&s=work");
    const fold = page.locator(".steps-fold");
    await fold.waitFor();
    // Done, with twelve steps: one line says how many, and how many did not go through; the reply is what shows.
    assert.equal(await fold.evaluate((el) => el.open), false);
    assert.match(await fold.locator("summary").textContent(), zh ? /12 步[\s\S]*1 步没办成/ : /12 steps[\s\S]*1 failed/);
    assert.equal(await page.locator(".steps li").count(), 0);
    await page.locator(".turns").evaluate((el) => { el.scrollTop = 0; });
    await shot("folded");

    // Opened, and the first command's output too: in the middle of it, both heads are at the top, one under the other.
    await fold.locator("> summary").click();
    assert.equal(await page.locator(".steps li").count(), 12);
    await page.locator(".step-output > summary").first().click();
    const output = page.locator(".step-output[open] pre");
    assert.equal(await output.evaluate((el) => el.scrollHeight - el.clientHeight), 0, "the output is as long as it is: nothing scrolls inside it");
    await toMiddleOf(page, ".step-output[open] pre");
    let at = await places(page, { steps: ".steps-fold > summary", command: ".step-output[open] > summary" });
    assert.ok(Math.abs(at.steps.top) < 1, `the steps' line is at the top (${at.steps.top})`);
    assert.ok(Math.abs(at.command.top - at.steps.bottom) < 1, `the command's line is right under it (${at.command.top} after ${at.steps.bottom})`);
    await shot("in-output");

    // The command shut from there: its line is still in view, under the steps' line.
    await page.locator(".step-output[open] > summary").click();
    at = await places(page, { steps: ".steps-fold > summary", command: ".step-output > summary" });
    assert.ok(at.command.top >= at.steps.bottom - 1 && at.command.bottom <= at.height, `the shut command is in view (${at.command.top})`);

    // The steps shut from the middle of them: their line is in view, not left above.
    await toMiddleOf(page, ".steps li:nth-child(9)");
    await fold.locator("> summary").click();
    assert.equal(await fold.evaluate((el) => el.open), false);
    at = await places(page, { steps: ".steps-fold > summary" });
    assert.ok(at.steps.top >= 0 && at.steps.bottom <= at.height, `the shut steps are in view (${at.steps.top})`);

    // In the middle of the code: its language and copy button are at the top.
    await toMiddleOf(page, ".md-code");
    at = await places(page, { head: ".md-code-head", block: ".md-code-block" });
    assert.ok(at.block.top < -200, "the block began well above");
    assert.ok(Math.abs(at.head.top) < 1, `the code's head is at the top (${at.head.top})`);
    assert.ok(await page.locator(".md-code-head .copy-btn").isVisible());
    await shot("in-code");
  });
}

for (const locale of ["en", "zh"]) for (const width of [1280, 420]) {
  const zh = locale === "zh";
  test(`Chats (${locale}, ${width}): a long block of code keeps its head at the top, its words clear of where the turns fade out`, async (t) => {
    const browser = await chrome(t);
    const page = await browser.newPage({ locale: zh ? "zh-CN" : "en-US", serviceWorkers: "block", viewport: { width, height: 760 } });
    page.setDefaultTimeout(6000);
    const conversation = { id: "work", title: zh ? "登录页转圈" : "Sign-in loop", createdAt: date, updatedAt: date, archivedAt: null, busy: 0, attention: 0, model: null, thinking: null,
      lastGoal: null, projectId: null, mode: null, base: null };
    await withoutNode(page, { protocol: 1, cursor: 0, modules: {}, views: {}, areas: [], receipts: {}, conversations: [conversation], projects: [],
      settings: { locale, firstRunAt: date, pages: { order: [] } }, proposals: [], automations: [], runs: [], notices: [] });
    await page.route("**/api/**", (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/models") return route.fulfill({ json: { models: [] } });
      if (pathname === "/api/conversations/work") return route.fulfill({ json: { conversation, runs: [run(zh, { profile: "chat" })], activity: { r1: steps(zh) }, receipts: {}, nextCursor: null } });
      return route.fallback();
    });
    await page.goto("https://zirma.test/#p=core.chat&c=work");
    // Narrow, the page is the list first: tap in.
    if (width < 600) await page.locator(".chats > .ch-list .ch-row").first().click();
    await page.locator(".md-code").waitFor();
    // An everyday chat does not list its steps: not the list, and not the head they fold under either.
    assert.equal(await page.locator(".steps-fold > summary:visible, .steps:visible").count(), 0, "no steps and no head of steps");
    await toMiddleOf(page, ".md-code");
    const at = await places(page, { head: ".md-code-head", block: ".md-code-block" });
    assert.ok(at.block.top < -200, "the block began well above");
    assert.ok(Math.abs(at.head.top - 6) < 1, `the code's head stops just under the list's edge, its words clear of the fade (${at.head.top})`);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `long-reading-chat-${locale}-${width}.png`) });
  });
}
