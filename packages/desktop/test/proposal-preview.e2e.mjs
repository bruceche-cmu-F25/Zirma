/** Run after npm run build:ui. A calendar decision includes the actual mail, even for an older truncated preview. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const today = "2026-11-24";
const account = "me@example.com";
const when = { start: new Date(2026, 10, 24, 14).toISOString(), end: new Date(2026, 10, 24, 15).toISOString() };

for (const [locale, width] of [["en", 390], ["zh", 390], ["en", 1280]]) {
  test(`calendar shows the whole proposal and accepts the version shown (${locale}, ${width}px)`, async (t) => {
    const page = await (await chrome(t)).newPage({ viewport: { width, height: 820 } });
    page.setDefaultTimeout(6000);
    const body = "Notes for our meeting.\n" + "Agenda item.\n".repeat(700) + "Final paragraph.";
    const mail = { account, to: ["guest@example.com"], cc: ["copy@example.com"], subject: "Meeting notes", body };
    const proposal = {
      id: "p1", state: "open", title: "Schedule and send?", summary: "", subjects: [], openedSeq: 0, runId: null, conversationId: null,
      createdAt: "2026-11-22T12:00:00.000Z", updatedAt: "2026-11-23T12:00:00.000Z", expiresAt: "2026-11-29T12:00:00.000Z", decidedAt: null, outcome: null,
      steps: [
        { op: "calendar.add", preview: locale === "zh" ? "每周二 14:00–15:00 重复" : "Every Tuesday 14:00–15:00",
          input: { account, calendarId: "c", calendar: "Work", title: "Planning", when, repeat: { every: "week" } } },
        { op: "mail.send", preview: locale === "zh" ? "发送邮件" : "Email", input: mail, detail: body.slice(0, 8000) },
      ],
    };
    await withoutNode(page, {
      protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [proposal],
      settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [],
      views: { calendar: [{ id: "week", title: "Calendar" }], todo: [{ id: "list", title: "Todos" }] },
      modules: {
        calendar: { today, from: "2026-11-01", to: "2026-12-31", events: [], pending: [], sources: [
          { account, syncedAt: when.start, error: null, reconnect: false, canWrite: true,
            calendars: [{ id: "c", name: "Work", k: "gray", writable: true, varied: false }] },
        ] },
        todo: { today, todos: [] },
      },
    });
    let accepted;
    let state = "expired";
    await page.route("**/api/proposals/p1/accept", (route) => {
      accepted = route.request().postDataJSON();
      return route.fulfill({ json: { proposal: { ...proposal, state } } });
    });
    // The same old preview can still be waiting in Today after an upgrade.
    await page.goto("https://zirma.test/#p=core.today&item=p:p1");
    const reading = page.getByRole("dialog").locator(".step-detail");
    assert.ok((await reading.innerText()).endsWith("Final paragraph."));
    await page.goto("https://zirma.test/#p=calendar.week");
    await page.locator("[data-proposed]").first().click();
    const card = page.locator(".ev-view");
    const visible = await card.innerText();
    for (const part of [proposal.steps[0].preview, account, ...mail.to, ...mail.cc, mail.subject, "Final paragraph."]) {
      assert.ok(visible.includes(part), part);
    }
    assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.SHOTS) await page.screenshot({ animations: "disabled", path: `${process.env.SHOTS}/proposal-${locale}-${width}.png` });
    assert.ok(await card.locator(".step-detail").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    }), "the final paragraph is reachable");
    await card.locator(".ev-foot button").last().click();
    await page.locator(".tell[role=alert]").waitFor();
    assert.match(await page.locator(".tell[role=alert]").textContent(), locale === "zh" ? /过期/ : /expired/);
    assert.equal(accepted.expectedUpdatedAt, proposal.updatedAt);
    state = "executed";
    await card.locator(".ev-foot button").last().click();
    await card.waitFor({ state: "hidden" });
    assert.equal(accepted.expectedUpdatedAt, proposal.updatedAt);
  });
}
