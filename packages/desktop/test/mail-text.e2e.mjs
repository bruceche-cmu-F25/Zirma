/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/mail-text.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots). An open mail reads as text:
 * links by their words, and the earlier mail it quotes folded under one button, at a desk and on a phone. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlText } from "@zirma/module-mail";
import { chrome, withoutNode } from "./browser.mjs";

const at = (minutes) => new Date(Date.UTC(2026, 11, 4, 10, 0) - minutes * 60_000).toISOString();
const message = (id, from, subject, minutes) => ({
  id, account: "me@example.com", threadId: id, from, fromEmail: `${id}@example.com`, subject, snippet: `About ${subject.toLowerCase()}`,
  receivedAt: at(minutes), unread: false, important: false, starred: false, inInbox: true, category: "primary", link: "https://mail.example.com/",
});
const messages = [message("news", "Weekly Example", "This week’s picks", 30), message("reply", "Leo Example", "Re: Contract, second version", 90),
  message("forward", "Leo Example", "Fwd: Fee", 120)];
const bodies = {
  news: htmlText(`<div style="display:none">Preview line &zwnj;&nbsp;&#847;</div>
    <table><tr><td><a href="https://click.example.com/ls/click?upn=abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz">View in browser</a></td></tr>
    <tr><td><h1>This week&#8217;s picks &mdash; three things</h1></td></tr><tr><td>Price</td><td>$12</td><td>Qty</td><td>3</td></tr></table>
    <ul><li>A lamp that follows the sun</li><li>Notebooks with dot grids</li></ul>
    <p>Read <a href="https://click.example.com/ls/click?upn=zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz">the full story</a> today.</p>
    <p>Sign in at <a href="https://shop.example.login.example/x">shop.example</a></p>`),
  // A Gmail answer as its HTML version, which is the one read.
  reply: htmlText(`<div dir="ltr">Thanks for the update. Clause 4 needs another pass before we sign this week.<br><br>Best,<br>Leo<br>
    <span class="gmail_signature_prefix">-- </span><br><div class="gmail_signature">Leo Example | Studio Example</div></div><br>
    <div class="gmail_quote"><div class="gmail_attr">On Tue, Dec 2, 2026 at 10:14 AM Me &lt;<a href="mailto:me@example.com">me@example.com</a>&gt; wrote:<br></div>
    <blockquote class="gmail_quote"><div dir="ltr">Here is the second version.<div>Let me know.</div></div></blockquote></div>`),
  forward: "FYI, see below.\n\n---------- Forwarded message ---------\nFrom: Sam Example <sam@example.com>\nDate: Tue, Dec 2, 2026\nSubject: Fee\n\nThe fee is 400.",
};

for (const locale of ["en", "zh"]) {
  for (const width of [1280, 390]) {
    test(`Mail text: links by their words, earlier mail folded (${locale}, ${width}px)`, async (t) => {
      const browser = await chrome(t);
      const page = await browser.newPage({ viewport: { width, height: 820 } });
      page.setDefaultTimeout(5000);
      await withoutNode(page, {
        protocol: 1, cursor: 0, areas: [], receipts: {}, conversations: [], projects: [], proposals: [],
        settings: { locale, pages: { order: [] } }, automations: [], runs: [], notices: [],
        views: { mail: [{ id: "inbox", title: "Mail" }] },
        modules: {
          mail: {
            messages, sent: [],
            sources: [{ account: "me@example.com", syncedAt: at(1), error: null, reconnect: false, canRead: true, canSend: true, canModify: true }],
          },
        },
      });
      await page.route("**/api/queries/mail.message", (route) => {
        const { input } = route.request().postDataJSON();
        const one = messages.find((each) => each.id === input.id);
        return route.fulfill({ json: { result: { ...one, to: "me@example.com", body: bodies[input.id], attachments: [], bodyIncomplete: false } } });
      });
      const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mail-text-${name}-${locale}-${width}.png` }); };
      const open = async (index) => {
        // From a fresh load: on a phone the open mail would stay open over the list.
        await page.goto("about:blank");
        await page.goto("https://zirma.test/#p=mail.inbox");
        await page.locator(".mail-list .mail-row").nth(index).click();
        await page.locator(".mail-read .mail-body").first().waitFor();
      };
      const overlaps = () => page.evaluate(() => {
        const boxes = [...document.querySelectorAll(".mail-read h2, .mail-read .mail-from, .mail-read .mail-body, .mail-read .mail-trimmed, .mail-read .mail-message-actions, .mail-read .mail-reply")]
          .map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
        let hits = 0;
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits++;
        }
        return hits + (document.documentElement.scrollWidth > window.innerWidth ? 100 : 0);
      });

      await open(0);
      const body = page.locator(".mail-read .mail-body");
      const text = await body.innerText();
      assert.match(text, /^View in browser\n\nThis week’s picks — three things\n\nPrice · \$12 · Qty · 3/);
      assert.doesNotMatch(text, /https?:|Preview line|&#|\[/, "no addresses, hidden lines or character references in the words");
      assert.deepEqual(await body.locator("a").allInnerTexts(), ["View in browser", "the full story", "shop.example"]);
      assert.match(await body.locator("a").nth(1).getAttribute("href"), /^https:\/\/click\.example\.com\//);
      assert.match(await body.locator("a").nth(1).getAttribute("title"), /^https:\/\/click\.example\.com\/ls\/click\?upn=z+$/, "where it goes, on hover");
      assert.deepEqual(await body.locator(".link-site").allInnerTexts(), [" (shop.example.login.example)"], "a link naming another site says the real one");
      assert.equal(await page.locator(".mail-trimmed").count(), 0, "nothing to fold in a newsletter");
      assert.equal(await overlaps(), 0);
      await shot("news");

      await open(1);
      const button = page.locator(".mail-read .mail-trimmed");
      assert.equal((await body.first().innerText()).trim(), "Thanks for the update. Clause 4 needs another pass before we sign this week.\n\nBest,\nLeo");
      assert.equal(await button.innerText(), locale === "zh" ? "显示之前的邮件" : "Show earlier mail");
      assert.equal(await button.getAttribute("aria-expanded"), "false");
      assert.equal(await overlaps(), 0);
      await shot("reply");
      await button.click();
      assert.equal(await button.getAttribute("aria-expanded"), "true");
      assert.equal(await button.innerText(), locale === "zh" ? "收起" : "Hide");
      assert.match(await page.locator(".mail-read .mail-body-rest").innerText(), /^--\nLeo Example[\s\S]*> Let me know\.$/);
      assert.equal(await overlaps(), 0);
      await shot("reply-open");

      await open(2);
      assert.equal(await page.locator(".mail-read .mail-trimmed").count(), 0, "a forward is not folded");
      assert.match(await body.first().innerText(), /Forwarded message[\s\S]*The fee is 400\.$/);
    });
  }
}
