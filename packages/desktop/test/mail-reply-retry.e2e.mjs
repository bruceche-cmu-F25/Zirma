/** Let the real mail op commit, then lose all its responses. No calls to Gmail. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { CORE_MIGRATIONS, listOutbound, openWorld } from "@zirma/core";
import { deliverQueued, invokeOp } from "@zirma/module-kit";
import { mailModule } from "@zirma/module-mail";
import { chrome, withoutNode } from "./browser.mjs";

const account = "me@example.com";
const message = {
  id: "m1", threadId: "th1", account, from: "Guest", fromEmail: "guest@example.com", subject: "Review",
  snippet: "Any comments?", receivedAt: new Date().toISOString(), unread: false, important: false, starred: false,
  inInbox: true, category: "primary", link: "https://mail.example.com/",
};

async function inbox(t, locale, width) {
  const world = openWorld(":memory:", [...CORE_MIGRATIONS, ...mailModule.migrations]);
  t.after(() => world.close());
  const page = await (await chrome(t)).newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(5000);
  await withoutNode(page, () => ({
    protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [],
    settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [],
    views: { mail: [{ id: "inbox", title: "Mail" }] },
    modules: { mail: { messages: [message], sources: [{ account, canRead: true, canSend: true }], sent: mailModule.snapshot(world).sent } },
  }));
  await page.route("**/api/queries/mail.message", (route) => route.fulfill({
    json: { result: { ...message, to: account, body: message.snippet, attachments: [], bodyIncomplete: false } },
  }));
  const open = async () => {
    await page.goto("https://zirma.test/#p=mail.inbox");
    await page.locator(".mail-list .mail-row").first().click();
  };
  return { page, world, open };
}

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
