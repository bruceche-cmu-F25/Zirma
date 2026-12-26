/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/memory-line.e2e.mjs
 * (ZIRMA_UI_DIR=<folder> tests a build made elsewhere; SHOTS=<folder> keeps screenshots; SCHEME=dark for the dark scheme). The lines about facts among a
 * reply's receipts (docs/design/memory.md 4.3): a fact the user said is "Noted … Undo", and Undo leaves the line with
 * Restore; one that took another's place says what it was; a fact read in a mail asks "Yes / No" on the line; a forgotten fact can be put back. The page's own
 * records of the same write are not listed. The same lines in the ask bar's card. In Chinese and English, wide and
 * at a phone's width, with no text over other text. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { chrome, withoutNode } from "./browser.mjs";

const now = Date.now();
const iso = (minutes) => new Date(now - minutes * 60_000).toISOString();
const ABOUT = { zh: "zirma_notes/关于你", en: "zirma_notes/About you" };
let seq = 0;
const event = (runId, kind, payload) => ({ seq: ++seq, id: `e${seq}`, at: iso(1), kind, subject: null, runId, actor: "alfred", payload });
const run = (id, goal, reply, state = "completed") => ({
  id, requestId: id, conversationId: "c1", goal, profile: "assistant", state, createdAt: iso(5), updatedAt: iso(4), attempt: 1,
  leaseOwner: null, leaseUntil: null, cancelRequested: false, outcome: state === "completed" ? { status: "completed", reply, receipts: [] } : null, request: null, context: null, automationId: null,
});

/** Text boxes that sit on top of each other inside `root`: the words of two different elements sharing pixels. */
const overlaps = (page, root) => page.evaluate((selector) => {
  const boxes = [];
  const walker = document.createTreeWalker(document.querySelector(selector), NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) if (rect.width > 1 && rect.height > 1) boxes.push({ rect, owner: node.parentElement, text: node.textContent.trim().slice(0, 20) });
  }
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.owner === b.owner) continue;
    const w = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left), h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
    if (w > 1.5 && h > 3) hits.push(`${a.text} × ${b.text}`);
  }
  const wide = [...document.querySelectorAll(`${selector} *`)].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === "visible").map((el) => el.className || el.tagName);
  return { hits, wide, pageWide: document.documentElement.scrollWidth > innerWidth + 1 };
}, root);

for (const locale of ["zh", "en"]) for (const width of [1280, 375]) {
  test(`facts among a reply's receipts (${locale}, ${width}px)`, async (t) => {
    const browser = await chrome(t);
    // SCHEME=dark looks at the dark scheme (the app follows the system's).
    const page = await browser.newPage({ viewport: { width, height: 800 }, colorScheme: process.env.SCHEME === "dark" ? "dark" : "light" });
    page.setDefaultTimeout(5000);
    const zh = locale === "zh";
    const about = ABOUT[locale];
    const say = (a, b) => (zh ? a : b);
    const conversation = { id: "c1", title: say("大阪那一周", "The Osaka week"), createdAt: iso(60), updatedAt: iso(1), archivedAt: null, model: null, thinking: null, busy: 0, attention: 0, lastGoal: "", projectId: null, mode: null, base: null };
    const runs = [
      run("r1", say("我 12 月 3 日飞大阪，住在心斋桥附近，另外我吃素。帮我加个待办：订酒店", "I fly to Osaka on December 3 and stay near Shinsaibashi; also, I'm vegetarian. Add a todo: book the hotel"), say("加好了。", "Added.")),
      run("r2", say("机票确认那封邮件说了什么？", "What does the flight confirmation mail say?"), say("CA927，12 月 3 日 09:15 北京飞大阪，已出票。", "CA927, Beijing to Osaka, December 3 at 09:15. The ticket is issued.")),
      run("r4", say("例会改时间了，以后都是每周二下午四点。对了，那封邮件里说的地点也记一下", "The lab meeting moved: it is Tuesdays at 4pm from now on. And note the room from that mail"), say("好。", "Done.")),
      run("r3", say("忘掉我吃素这件事", "Forget that I'm vegetarian"), say("好。", "Done.")),
    ];
    const fact = { osaka: say("12 月 3 日飞大阪", "Flying to Osaka on December 3"), stay: say("在大阪住心斋桥附近", "Stays near Shinsaibashi when in Osaka"), veg: say("吃素", "Vegetarian"), pass: say("护照 2027 年 1 月到期，出发前要确认有效期够不够入境的要求", "Passport expires in January 2027; check before leaving that it is valid long enough to enter"),
      four: say("研究组例会固定在每周二下午四点", "The weekly lab meeting is on Tuesdays at 4pm"), three: say("研究组例会固定在每周二下午三点", "The weekly lab meeting is on Tuesdays at 3pm"),
      room: say("研究组例会在三楼会议室", "The weekly lab meeting is in the third-floor room"), oldRoom: say("研究组例会在一楼会议室", "The weekly lab meeting is in the ground-floor room") };
    const receipts = {
      r1: [
        event("r1", "todo.added", { title: say("订酒店", "Book the hotel") }),
        event("r1", "note.edited", { page: about }), event("r1", "note.remembered", { page: about, entry: "h1", created: false, fact: fact.osaka }),
        event("r1", "note.edited", { page: about }), event("r1", "note.remembered", { page: about, entry: "h2", created: false, fact: fact.stay }),
        event("r1", "note.edited", { page: about }), event("r1", "note.remembered", { page: about, entry: "h3", created: false, fact: fact.veg }),
      ],
      r2: [event("r2", "note.suggested", { page: about, kind: "remember", id: "s1", fact: fact.pass, from: say("来自一封邮件：机票确认", "from a mail: flight confirmation") })],
      r4: [
        event("r4", "note.edited", { page: about }), event("r4", "note.remembered", { page: about, entry: "h6", created: false, fact: fact.four, was: fact.three }),
        event("r4", "note.suggested", { page: about, kind: "remember", id: "s2", fact: fact.room, was: fact.oldRoom, from: say("来自一封邮件：换会议室", "from a mail: room change") }),
      ],
      r3: [event("r3", "note.edited", { page: about }), event("r3", "note.forgotten", { page: about, entry: "h4", fact: fact.veg })],
    };
    // What the home node would hold: the changes to the page about the user, and the one suggestion.
    const entries = { h1: { undone: false, can: true }, h2: { undone: false, can: true }, h3: { undone: false, can: true }, h4: { undone: false, can: true }, h6: { undone: false, can: true } };
    const suggestions = { s1: { state: "open", entry: null, undone: false, can: false }, s2: { state: "open", entry: null, undone: false, can: false } };
    const asked = [];
    let ask = null; // the ask bar's turn: null, then running, then over with a receipt
    const state = () => ({
      protocol: 1, cursor: 0, areas: [], receipts: ask === "over" ? { r9: [event("r9", "note.edited", { page: about }), event("r9", "note.remembered", { page: about, entry: "h1", created: false, fact: fact.osaka })] } : {},
      conversations: [conversation], projects: [], proposals: [], settings: { locale, pages: { order: [] } }, automations: [], notices: [],
      runs: ask ? [{ ...run("r9", say("我 12 月 3 日飞大阪", "I fly to Osaka on December 3"), say("记下了。", "Noted."), ask === "over" ? "completed" : "running") }] : [],
      views: { todo: [{ id: "list", title: "Todos" }] }, modules: { todo: { today: "2026-11-28", todos: [] } },
    });
    await withoutNode(page, () => state());
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      // A stream that ends at once and is opened again soon: each opening has the app read the state again.
      if (pathname === "/api/events") return ask ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "retry: 300\n\n" }) : route.fulfill({ status: 204 });
      if (pathname === "/api/conversations/c1") return route.fulfill({ json: { conversation, runs, receipts, activity: {}, nextCursor: null } });
      if (pathname === "/api/queries/note.memory") {
        const { input } = request.postDataJSON();
        asked.push(input);
        return route.fulfill({ json: { result: {
          entries: Object.fromEntries((input.entries ?? []).filter((id) => entries[id]).map((id) => [id, entries[id]])),
          suggestions: Object.fromEntries((input.suggestions ?? []).filter((id) => suggestions[id]).map((id) => [id, suggestions[id]])),
        } } });
      }
      if (pathname === "/api/ops/note.undo") {
        const { input } = request.postDataJSON();
        entries[input.entry].undone = !input.redo;
        return route.fulfill({ json: { result: { ok: true }, replayed: false } });
      }
      if (pathname === "/api/ops/note.suggestion") {
        const { input } = request.postDataJSON();
        if (input.accept) { entries.h5 = { undone: false, can: true }; suggestions[input.id] = { state: "accepted", entry: "h5", undone: false, can: true }; } else suggestions[input.id] = { state: "declined", entry: null, undone: false, can: false };
        return route.fulfill({ json: { result: { ok: true, id: about, entry: input.accept ? "h5" : null }, replayed: false } });
      }
      return route.fallback();
    });
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/memory-${name}-${locale}-${width}.png` }); };
    const clean = async (root, when) => {
      const found = await overlaps(page, root);
      assert.deepEqual(found, { hits: [], wide: [], pageWide: false }, `${when}: text over text, or wider than its box`);
    };

    await page.goto("https://zirma.test/#p=core.chat&c=c1");
    // At a phone's width the Chats page opens on its list.
    if (width < 500) await page.getByText(conversation.title, { exact: true }).first().click();
    const line = (text) => page.locator(".turns .receipts li", { hasText: text });
    const press = (text, name) => line(text).getByRole("button", { name, exact: true }).click();
    const words = { undo: say("撤回", "Undo"), restore: say("恢复", "Restore"), yes: say("好", "Yes"), no: say("不用", "No"), back: say("放回", "Put back"), forget: say("忘掉", "Forget") };

    // One write is one line: the todo, then the three facts, each with its own Undo.
    await line(fact.osaka).getByRole("button", { name: words.undo }).waitFor();
    assert.equal(await page.locator("#run-r1 .receipts li").count(), 4, "the page's own records of the writes are not listed");
    assert.equal(await page.locator("#run-r1 .receipts li.kept[data-s='kept']").count(), 3);
    assert.match(await line(fact.osaka).innerText(), new RegExp(`^${say("记下了：", "Noted: ")}`));
    // The fact leads to the page about the user.
    const href = await line(fact.osaka).locator("a.fact").getAttribute("href");
    assert.equal(new URLSearchParams(href.slice(1)).get("p"), "note.list");
    assert.equal(new URLSearchParams(href.slice(1)).get("item"), about);
    // A fact read in a mail asks on the line, saying where it was read; a forgotten one can be put back.
    assert.equal(await line(fact.pass).getAttribute("data-s"), "asked");
    assert.ok((await line(fact.pass).innerText()).includes(say("来自一封邮件：机票确认", "from a mail: flight confirmation")));
    assert.equal(await page.locator("#run-r3 .receipts li").count(), 1);
    assert.equal(await page.locator("#run-r3 .receipts li").getAttribute("data-s"), "forgotten");
    // A fact that took another's place says what it was; one read in a mail that would, asks with both.
    assert.ok((await line(fact.four).innerText()).startsWith(say(`改成了：${fact.four}（原来：${fact.three}）`, `Changed to: ${fact.four} (was: ${fact.three})`)));
    assert.ok((await line(fact.room).innerText()).startsWith(say(`改成：${fact.room}（原来：${fact.oldRoom}）`, `Change to: ${fact.room} (was: ${fact.oldRoom})`)));
    await clean(".turns", "as written");
    await shot("written");

    // Undo leaves the line, struck through, with Restore; Restore brings it back.
    await press(fact.stay, words.undo);
    await line(fact.stay).getByRole("button", { name: words.restore }).waitFor();
    assert.equal(await line(fact.stay).getAttribute("data-s"), "undone");
    assert.match(await line(fact.stay).innerText(), new RegExp(`^${say("已撤回：", "Taken back: ")}`));
    assert.equal(await line(fact.osaka).getAttribute("data-s"), "kept", "the other facts stay");
    // A change taken back is the old fact again: the line says only what was taken back.
    await press(fact.four, words.undo);
    await line(fact.four).getByRole("button", { name: words.restore }).waitFor();
    assert.ok(!(await line(fact.four).innerText()).includes(fact.three));
    // No on the mail's fact: said so, nothing more to press. Put back the forgotten one.
    await press(fact.pass, words.no);
    await page.locator("#run-r2 .receipts li.kept[data-s='declined']").waitFor();
    assert.equal(await line(fact.pass).getByRole("button").count(), 0);
    await page.locator("#run-r3 .receipts").getByRole("button", { name: words.back }).click();
    await page.locator("#run-r3 .receipts li.kept[data-s='back']").waitFor();
    await clean(".turns", "after undo, no and put back");
    await shot("answered");
    await press(fact.stay, words.restore);
    await line(fact.stay).getByRole("button", { name: words.undo }).waitFor();
    assert.equal(entries.h2.undone, false);
    // A yes on another device (the same suggestion, on the notes' page): a later reading shows it here as noted.
    suggestions.s1 = { state: "accepted", entry: "h5", undone: false, can: true };
    entries.h5 = { undone: false, can: true };
    await page.locator("#run-r3 .receipts").getByRole("button", { name: words.forget }).click();
    await page.locator("#run-r2 .receipts li.kept[data-s='kept']").getByRole("button", { name: words.undo }).waitFor();
    assert.ok(asked.every((input) => (input.entries?.length ?? 0) + (input.suggestions?.length ?? 0) > 0), "one reading asks for every line on screen");

    // The ask bar's card (not on a phone, which has no bar): the turn ends while another page is open, and the card
    // shows the same line, with its Undo.
    if (width < 500) return;
    ask = "running";
    await page.goto("https://zirma.test/#p=todo.list&c=c1");
    await page.reload();
    // A turn already under way when the page opened shows no card; the card comes up when it ends.
    await page.locator('.side-nav [data-page="core.chat"]').waitFor();
    await page.waitForTimeout(600);
    ask = "over";
    const card = page.locator(".ask-card");
    await card.locator("li.kept").getByRole("button", { name: words.undo }).waitFor();
    assert.equal(await card.locator(".ask-did li").count(), 1);
    assert.match(await card.locator("li.kept").innerText(), new RegExp(`^${say("记下了：", "Noted: ")}`));
    await clean(".ask-card", "in the ask bar's card");
    await shot("card");
    await card.locator("li.kept").getByRole("button", { name: words.undo }).click();
    await card.locator("li.kept[data-s='undone']").getByRole("button", { name: words.restore }).waitFor();
  });
}
