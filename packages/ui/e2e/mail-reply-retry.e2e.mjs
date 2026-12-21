/** Let the real mail op commit, then lose all its responses. No calls to Gmail. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { CORE_MIGRATIONS, listOutbound, openWorld } from "@zirma/core";
import { deliverQueued, invokeOp } from "@zirma/module-kit";
import { mailModule } from "@zirma/module-mail";
import { chrome, withoutNode } from "./browser.mjs";

/** Waits until the tab's draft reads `text`. */
const reads = (tab, text) => tab.waitForFunction((want) => document.querySelector(".mail-draft textarea")?.value === want, text);
const until = async (done, what, ms = 5000) => {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const account = "me@example.com";
const message = {
  id: "m1", threadId: "th1", account, from: "Guest", fromEmail: "guest@example.com", subject: "Review",
  snippet: "Any comments?", receivedAt: new Date().toISOString(), unread: false, important: false, starred: false,
  inInbox: true, category: "primary", link: "https://mail.example.com/",
};

async function inbox(t, locale, width) {
  // Chrome before the world: a test's after hooks run in the order they were added, so Chrome closes first. Once a send
  // is answered the page asks for the state again, and that request, answered from the world, can still be on its way
  // when the test ends.
  const browser = await chrome(t);
  const world = openWorld(":memory:", [...CORE_MIGRATIONS, ...mailModule.migrations]);
  t.after(() => world.close());
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  context.setDefaultTimeout(5000);
  const page = await context.newPage();
  await withoutNode(context, () => ({
    protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [],
    settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [],
    views: { mail: [{ id: "inbox", title: "Mail" }] },
    modules: { mail: { messages: [message], sources: [{ account, canRead: true, canSend: true }], sent: mailModule.snapshot(world).sent } },
  }));
  await context.route("**/api/queries/mail.message", (route) => route.fulfill({
    json: { result: { ...message, to: account, body: message.snippet, attachments: [], bodyIncomplete: false } },
  }));
  const open = async (tab = page) => {
    await tab.goto("https://zirma.test/#p=mail.inbox");
    await tab.locator(".mail-list .mail-row").first().click();
  };
  return { page, world, open };
}

/** A promise and the function that settles it. */
function gate() {
  let open;
  const shut = new Promise((resolve) => { open = resolve; });
  return { shut, open };
}

test("another tab retries the same saved version, and an old response cannot drop a newer edit", async (t) => {
  const { world, page, open } = await inbox(t, "en", 1280);
  const other = await page.context().newPage();
  const ids = [];
  const answer = gate();
  await page.context().route("**/api/ops/mail.send", async (route) => {
    const data = route.request().postDataJSON();
    const result = invokeOp(world, [mailModule], { op: "mail.send", ...data });
    ids.push(data.requestId);
    if (ids.length <= 3) return route.abort("failed");
    await answer.shut;
    await route.fulfill({ json: result });
  });
  await open();
  await page.locator(".mail-reply .inbox-actions button").last().click();
  const body = ".mail-draft textarea";
  const send = ".mail-draft .inbox-actions button";
  await page.locator(body).fill("First version.");
  await open(other);
  assert.equal(await other.locator(body).inputValue(), "First version.");
  await page.locator(send).first().click();
  await page.locator(".mail-draft [role=alert]").waitFor();
  // The other tab sends the same version; while its answer is on the way, the first tab changes the words.
  await other.locator(send).first().click();
  await until(() => ids.length === 4, "the other tab's send");
  await page.locator(body).fill("Second version.");
  await reads(other, "Second version.");
  answer.open();
  await other.locator(`${send}:not([disabled])`).first().waitFor();
  assert.equal(new Set(ids).size, 1);
  assert.equal(listOutbound(world).length, 1);
  await page.goto("about:blank");
  await open();
  assert.equal(await page.locator(body).inputValue(), "Second version.");
  await page.locator(send).first().click();
  await page.locator(".mail-draft").waitFor({ state: "hidden" });
  assert.notEqual(ids.at(-1), ids[0]);
  assert.deepEqual(listOutbound(world).map((one) => one.payload.body), ["First version.", "Second version."]);
});

test("two tabs opening a draft saved before send ids use the same receipt", async (t) => {
  const { world, page, open } = await inbox(t, "en", 1280);
  await open();
  await page.locator(".mail-reply .inbox-actions button").last().click();
  await page.locator(".mail-draft textarea").fill("Older draft.");
  await page.evaluate(() => {
    const key = "zirma.mail.drafts";
    const [draft] = JSON.parse(localStorage.getItem(key));
    delete draft.requestId;
    localStorage.setItem(key, JSON.stringify([draft]));
  });
  await page.goto("about:blank");
  const other = await page.context().newPage();
  // Both sends are on their way before either is answered: once one is, the draft is gone from the other tab too.
  const both = gate();
  let sends = 0;
  await page.context().route("**/api/ops/mail.send", async (route) => {
    const result = invokeOp(world, [mailModule], { op: "mail.send", ...route.request().postDataJSON() });
    if (++sends === 2) both.open();
    await both.shut;
    await route.fulfill({ json: result });
  });
  await Promise.all([open(), open(other)]);
  for (const tab of [page, other]) await tab.locator(".mail-draft .inbox-actions button").first().click();
  for (const tab of [page, other]) await tab.locator(".mail-draft").waitFor({ state: "hidden" });
  assert.equal(sends, 2);
  assert.equal(listOutbound(world).length, 1);
});

for (const [locale, width] of [["en", 1280], ["zh", 390]]) {
  test(`a draft changed in one tab shows in the other, and is sent from there as it now reads (${locale}, ${width}px)`, async (t) => {
    const { world, page, open } = await inbox(t, locale, width);
    const other = await page.context().newPage();
    await page.context().route("**/api/ops/mail.send", (route) => route.fulfill({
      json: invokeOp(world, [mailModule], { op: "mail.send", ...route.request().postDataJSON() }),
    }));
    await open();
    await page.locator(".mail-reply .inbox-actions button").last().click();
    const body = ".mail-draft textarea";
    await page.locator(body).fill("First version.");
    await open(other);
    await page.locator(body).fill("Second version.");
    await reads(other, "Second version.");
    await other.locator(body).press("End");
    await other.locator(body).pressSequentially(" Thanks.");
    await reads(page, "Second version. Thanks.");
    if (process.env.SHOTS) await other.screenshot({ path: `${process.env.SHOTS}/mail-draft-tabs-${locale}-${width}.png` });
    await other.locator(".mail-draft .inbox-actions button").first().click();
    for (const tab of [page, other]) await tab.locator(".mail-draft").waitFor({ state: "hidden" });
    assert.deepEqual(listOutbound(world).map((one) => one.payload.body), ["Second version. Thanks."]);
  });
}

test("a tab that missed another tab's change cannot overwrite it; it shows the kept words instead", async (t) => {
  const { page, open } = await inbox(t, "en", 1280);
  const deaf = await page.context().newPage();
  // As if this tab slept through the other's change: it never hears that the drafts changed.
  await deaf.addInitScript(() => addEventListener("storage", (event) => event.stopImmediatePropagation(), true));
  const kept = (tab) => tab.evaluate(() => JSON.parse(localStorage.getItem("zirma.mail.drafts")).map((draft) => draft.input.body));
  await open();
  await page.locator(".mail-reply .inbox-actions button").last().click();
  const body = ".mail-draft textarea";
  await page.locator(body).fill("First version.");
  await open(deaf);
  await page.locator(body).fill("Second version.");
  assert.equal(await deaf.locator(body).inputValue(), "First version.", "the tab did not hear of the change");
  await deaf.locator(body).press("End");
  await deaf.locator(body).press("!");
  assert.deepEqual(await kept(page), ["Second version."]);
  assert.equal(await deaf.locator(body).inputValue(), "Second version.");
  await deaf.locator(body).press("End");
  await deaf.locator(body).press("!");
  assert.deepEqual(await kept(page), ["Second version.!"]);
});

test("a new letter is kept as it is typed, field by field, and another tab shows it and can go on", async (t) => {
  const { page } = await inbox(t, "en", 1280);
  await page.goto("https://zirma.test/#p=mail.inbox");
  await page.locator(".mail-new").click();
  const fields = (tab) => {
    const editor = tab.locator(".mail-editor");
    return { to: editor.locator("input[type=email]").first(), subject: editor.locator(".mail-editor-subject"), body: editor.locator(".mail-editor-message") };
  };
  const mine = fields(page);
  await mine.to.pressSequentially("ana@example.com");
  await mine.subject.pressSequentially("Lunch");
  await mine.body.pressSequentially("Friday?");
  const other = await page.context().newPage();
  await other.goto("https://zirma.test/#p=mail.inbox");
  await other.locator(".mail-filters button").last().click();
  await other.locator(".mail-draft-row").click();
  const theirs = fields(other);
  assert.deepEqual([await theirs.to.inputValue(), await theirs.subject.inputValue(), await theirs.body.inputValue()], ["ana@example.com", "Lunch", "Friday?"]);
  await theirs.body.press("End");
  await theirs.body.pressSequentially(" At noon.");
  await page.waitForFunction(() => document.querySelector(".mail-editor-message")?.value === "Friday? At noon.");
  assert.equal(await mine.subject.inputValue(), "Lunch");
});

test("when the device keeps nothing (storage full or blocked), a draft still lasts while the page is open", async (t) => {
  const { page, open } = await inbox(t, "en", 1280);
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await open();
  await page.locator(".mail-reply .inbox-actions button").last().click();
  const body = page.locator(".mail-draft textarea");
  await body.pressSequentially("Still here.");
  assert.equal(await body.inputValue(), "Still here.");
});

for (const [locale, width] of [["en", 390], ["zh", 390], ["en", 1280]]) {
  test(`a reply retried after lost responses keeps the send id (${locale}, ${width}px)`, async (t) => {
    const { world, page, open } = await inbox(t, locale, width);
    const ids = [];
    await page.route("**/api/ops/mail.send", async (route) => {
      const data = route.request().postDataJSON();
      const result = invokeOp(world, [mailModule], { op: "mail.send", ...data });
      ids.push(data.requestId);
      if (ids.length <= 3) return route.abort("failed");
      await route.fulfill({ json: result });
    });
    await open();
    await page.locator(".mail-reply .inbox-actions button").last().click();
    await page.locator(".mail-draft textarea").fill("Looks good.");
    const send = page.locator(".mail-draft .inbox-actions button").first();
    await send.click();
    await page.locator(".mail-draft [role=alert]").waitFor();
    assert.equal(ids.length, 3);
    assert.equal(listOutbound(world).length, 1);
    if (width < 500) {
      await page.goto("about:blank");
      await open();
    }
    await send.click();
    await page.locator(".mail-draft").waitFor({ state: "hidden" });
    assert.equal(ids.length, 4);
    assert.equal(new Set(ids).size, 1);
    assert.equal(listOutbound(world).length, 1);
  });

  test(`a refused reply reopens the original envelope and full body for review (${locale}, ${width}px)`, async (t) => {
    const { world, page, open } = await inbox(t, locale, width);
    const input = { account, to: ["team@example.com"], cc: ["peer@example.com"], subject: "Review notes",
      body: "X".repeat(1600) + "\nFinal paragraph.", replyTo: { id: message.id, threadId: message.threadId } };
    invokeOp(world, [mailModule], { op: "mail.send", requestId: "attempt", input });
    await deliverQueued(world, mailModule, { google: { accounts: () => [] } });
    assert.equal(listOutbound(world)[0].state, "failed");
    await open();
    await page.locator(".mail-sent[data-state=failed] button").click();
    assert.equal(await page.locator(".mail-draft textarea").inputValue(), input.body);
    const recipients = await page.locator(".mail-draft-head span").textContent();
    assert.ok(recipients.includes(input.to[0]) && recipients.includes(input.cc[0]));
    assert.equal(listOutbound(world).length, 1);
    await page.locator(".mail-draft .inbox-actions").scrollIntoViewIfNeeded();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mail-retry-${locale}-${width}.png` });
    const next = page.waitForRequest("**/api/ops/mail.send");
    await page.locator(".mail-draft .inbox-actions button").first().click();
    const sent = (await next).postDataJSON();
    assert.deepEqual(sent.input, input);
    assert.notEqual(sent.requestId, "attempt");
  });
}
