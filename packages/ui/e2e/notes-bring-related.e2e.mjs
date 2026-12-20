/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-bring-related.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-links-chats.md §5
 * (K4): 「找相关的」 in the + list asks Zirma, with where the cursor is; what it lays out (note_offer, called here by
 * a stand-in for the model) comes up as the 「Zirma 找来的」 card over the page: links, conversations and pages in
 * groups, each with why, everything ticked. Closed undecided, it waits in the line at the top of the page. What is kept
 * goes in after the cursor's line, in the order found, and can be taken back; what was unticked, or turned down with
 * 「都不要」, is not laid out on that page again. Nothing overlaps, in light and dark, at a phone's width too.
 * The yes is said as it went: a thing the page came to hold while the card was open is not put in twice (all of them:
 * 「页上已经有了」, nothing to take back), and taking a yes back after the page changed there says it could not. A yes or a
 * no that cannot reach the home node brings the card back. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: {
    page: "Indexes", other: "Postgres", line: "B-trees keep keys in order.", tail: "Hash indexes do not.", filter: "related",
    say: "Find links, conversations and notes related to this page", title: "Zirma found", groups: ["Links", "Conversations", "Notes"],
    put: (n) => `Put in · ${n}`, none: "None of these", waiting: "Zirma found 3", look: "Look", done: "Put in 2", undo: "Undo",
    why: ["The same structure", "You asked about range queries", "It uses B-trees"],
    all: "Put in 3", already: "Already on the page", changed: "The page changed there since; can’t undo this", typed: "Typed in another app.", unread: "Put in",
    offline: "Not connected",
  },
  zh: {
    page: "索引", other: "Postgres", line: "B 树让键保持有序。", tail: "哈希索引不行。", filter: "相关",
    say: "找找和这一页有关的链接、对话、笔记", title: "Zirma 找来的", groups: ["链接", "对话", "笔记"],
    put: (n) => `放进来 · ${n}`, none: "都不要", waiting: "Zirma 找来了 3 条", look: "看看", done: "放进来了 2 条", undo: "撤销",
    why: ["讲的是同一个结构", "你问过范围查询", "它用的就是 B 树"],
    all: "放进来了 3 条", already: "页上已经有了", changed: "这一页后来又改过，撤不回了", typed: "在别的 App 里写的。", unread: "放进来了",
    offline: "没连上",
  },
};
const LINK = "https://example.com/btree";

/** Visible boxes among `selector` that share room with another (one inside another is not counted). */
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].flatMap((element) => {
    const box = element.getBoundingClientRect();
    return box.width && box.height && getComputedStyle(element).opacity !== "0" ? [{ element, box, name: `${element.className} "${element.textContent.slice(0, 24)}"` }] : [];
  });
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
    if (a.box.right - 1 > b.box.left && b.box.right - 1 > a.box.left && a.box.bottom - 1 > b.box.top && b.box.bottom - 1 > a.box.top) hits.push(`${a.name} × ${b.name}`);
  }
  return hits;
}, selector);
const inWindow = (box, size) => box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width + 0.5 && box.y + box.height <= size.height + 0.5;

/** 「找相关的」 from the + list, opened on a new line under the page's first line (`w.line`). */
async function askRelated(page, w) {
  const doc = page.locator(".nt-doc");
  // Playwright waits for this line to be stable and receive clicks. An unrelated animation
  // elsewhere on the page can be cancelled when its card disappears, rejecting Animation.finished.
  await doc.getByText(w.line, { exact: true }).click();
  // At the end of the line itself: on a phone it wraps, and End would stop at the end of what shows.
  await doc.evaluate((root, words) => {
    const line = [...root.querySelectorAll("p")].find((one) => one.textContent === words);
    const range = document.createRange();
    range.selectNodeContents(line);
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }, w.line);
  await page.waitForFunction((words) => getSelection().isCollapsed && getSelection().anchorNode?.textContent === words, w.line);
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("/");
  await page.locator(".nt-slash").waitFor();
  await page.keyboard.type(w.filter);
  await page.waitForFunction(() => document.querySelectorAll(".nt-slash [role=option]").length === 1);
  await page.keyboard.press("Enter");
}

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): Zirma brings related links, conversations and pages to a page, for the user to tick`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-bring-related");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    /** What the stand-in for the model was asked with, and what note_offer answered it. */
    const asked = [];
    const offered = [];
    let chat = "";
    const { home, base, op } = await serve({ modules: [notes], engine: { submit: async (request) => {
      if (request.goal !== w.say) return { reply: "Noted." };
      asked.push(request.context);
      const offer = request.tools.find((tool) => tool.name === "note_offer");
      const said = String(await offer.execute({ items: [
        { address: LINK, title: "B-tree visualised", why: w.why[0] },
        { address: `zirma://chat/${chat}`, why: w.why[1] },
        { address: `[[${w.other}]]`, why: w.why[2] },
      ] }, new AbortController().signal));
      offered.push(said);
      return { reply: said.startsWith("Laid out") ? "3" : "0" };
    } } });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    await op("note.create", { title: w.other });
    // An earlier conversation, to be brought as its card.
    const response = await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "earlier", goal: "Which index for range queries?" }) });
    chat = (await response.json()).run.conversationId;
    await home.idle();
    home.world.db.prepare("UPDATE core_conversations SET title = 'Range queries', archived_at = ? WHERE id = ?").run(new Date().toISOString(), chat);

    const until = async (check, message) => {
      const end = Date.now() + 5000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(typeof message === "function" ? await message() : message);
    };
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-bring-related-${locale}-${name}.png`) }); };

    let pass = 0;
    for (const [scheme, size] of [["light", { width: 1180, height: 820 }], ["dark", { width: 390, height: 780 }], ["light", { width: 320, height: 640 }]]) {
      // A page of its own each time: what was turned down on one page is that page's.
      const name = `${w.page} ${++pass}`;
      await op("note.create", { title: name });
      const path = join(root, `${name}.md`);
      const start = `${w.line}\n\n${w.tail}\n`;
      writeFileSync(path, start);
      // The + list opens on a new line, which the page keeps as an empty one: blank lines are not counted.
      const file = () => readFileSync(path, "utf8").replace(/\n{3,}/g, "\n\n");
      const where = `${scheme} ${size.width}px`;
      const broke = [];
      const page = await browser.newPage({ viewport: size, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme: scheme });
      page.setDefaultTimeout(5000);
      page.on("pageerror", (error) => broke.push(error.message));
      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(name)}`);
      const doc = page.locator(".nt-doc");
      await doc.getByText(w.line, { exact: true }).waitFor();

      const findRelated = () => askRelated(page, w);
      await findRelated();
      const card = page.locator(".nt-offer");
      await card.waitFor();
      // Asked with the page open and the cursor's line: what is brought goes after it.
      const context = asked.at(-1);
      assert.equal(context.open?.id, name);
      assert.equal(typeof context.open?.at, "string", `${where}: the cursor's line goes with the question`);
      assert.equal(file(), start, `${where}: nothing is written before the user says yes`);

      // The card: three groups, each thing with why, everything ticked.
      await card.evaluate((one) => Promise.all(one.getAnimations({ subtree: true }).map((each) => each.finished)));
      assert.equal((await card.locator(".ev-card-head b").textContent()).trim(), w.title);
      assert.deepEqual(await card.locator(".nt-offer-group").allInnerTexts(), w.groups);
      assert.deepEqual(await card.locator(".nt-linkpick-title").allInnerTexts(), ["B-tree visualised", "Range queries", w.other]);
      assert.deepEqual(await card.locator(".nt-linkpick-words small").allInnerTexts(), w.why);
      assert.deepEqual(await card.locator("li").evaluateAll((all) => all.map((one) => one.getAttribute("aria-selected"))), ["true", "true", "true"]);
      const putButton = (n) => card.getByRole("button", { name: w.put(n), exact: true });
      await putButton(3).waitFor();
      assert.ok(inWindow(await card.boundingBox(), size), `${where}: the card is in the window (${JSON.stringify(await card.boundingBox())})`);
      assert.deepEqual(await overlaps(page, ".nt-offer .nt-offer-group, .nt-offer .nt-linkpick-title, .nt-offer small, .nt-offer .ev-foot > button"), [], `${where}: the card's words do not overlap`);
      await shot(page, `${scheme}-${size.width}-card`);

      // Closed undecided: it waits at the top of the page, and comes back from there.
      await card.locator(".ev-card-head .icon-btn").click();
      await card.waitFor({ state: "detached" });
      const waiting = page.locator(".nt-tidy", { hasText: w.waiting });
      await waiting.waitFor();
      assert.deepEqual(await overlaps(page, ".nt-tidy-said, .nt-tidy .nt-btn"), [], `${where}: the waiting line's words do not overlap`);
      await shot(page, `${scheme}-${size.width}-waiting`);
      await waiting.getByRole("button", { name: w.look, exact: true }).click();
      await card.waitFor();

      // The conversation unticked: the other two go in after the cursor's line, in the order found.
      await card.locator("li", { hasText: "Range queries" }).locator("button").click();
      assert.equal(await card.locator("li", { hasText: "Range queries" }).getAttribute("aria-selected"), "false");
      await shot(page, `${scheme}-${size.width}-unticked`);
      await putButton(2).click();
      await card.waitFor({ state: "detached" });
      const brought = `${w.line}\n\n${LINK}\n\n[[${w.other}]]\n\n${w.tail}\n`;
      await until(() => file() === brought, () => `${where}: the file reads ${JSON.stringify(file())}`);
      const said = page.locator(".tell");
      await said.getByText(w.done).waitFor();
      assert.equal(await page.locator(".nt-tidy", { hasText: w.waiting }).count(), 0, `${where}: decided, nothing waits`);
      await shot(page, `${scheme}-${size.width}-done`);
      // Taken back, last first.
      await said.getByRole("button", { name: w.undo }).click();
      await until(() => file() === start, () => `${where}: taken back, the file reads ${JSON.stringify(file())}`);

      if (size.width === 1180) {
        // Asked again: the conversation unticked here is not laid out again; turned down as a whole, nothing is.
        await findRelated();
        await card.waitFor();
        assert.deepEqual(await card.locator(".nt-linkpick-title").allInnerTexts(), ["B-tree visualised", w.other]);
        assert.match(offered.at(-1), /the user turned it down for this page before/);
        await card.getByRole("button", { name: w.none, exact: true }).click();
        await card.waitFor({ state: "detached" });
        await home.idle();
        await findRelated();
        await until(() => offered.length && /^Nothing to lay out/.test(offered.at(-1)), () => `the last offer said ${offered.at(-1)}`);
        await home.idle();
        assert.equal(await card.count(), 0, "nothing to lay out, no card");
        assert.equal(file(), start, `and nothing written (the page shows ${JSON.stringify(await doc.innerText())})`);
      }
      assert.deepEqual(broke, [], `${where}: no errors`);
      await page.close();
    }
  });
}

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): the yes to what Zirma found is said as it went, and so is taking it back`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-bring-said");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    let chat = "";
    const { home, base, op } = await serve({ modules: [notes], engine: { submit: async (request) => {
      if (request.goal !== w.say) return { reply: "Noted." };
      const offer = request.tools.find((tool) => tool.name === "note_offer");
      const said = String(await offer.execute({ items: [
        { address: LINK, title: "B-tree visualised", why: w.why[0] },
        { address: `zirma://chat/${chat}`, why: w.why[1] },
        { address: `[[${w.other}]]`, why: w.why[2] },
      ] }, new AbortController().signal));
      return { reply: said.startsWith("Laid out") ? "3" : "0" };
    } } });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    await op("note.create", { title: w.other });
    const response = await fetch(`${base}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: "earlier", goal: "Which index for range queries?" }) });
    chat = (await response.json()).run.conversationId;
    await home.idle();
    // A title that ends in a backslash: its line is still one the card reads, so the card shows all three.
    home.world.db.prepare("UPDATE core_conversations SET title = 'C:\\', archived_at = ? WHERE id = ?").run(new Date().toISOString(), chat);
    const chatLine = `[C:\\\\](zirma://chat/${chat})`;

    const until = async (check, message) => {
      const end = Date.now() + 5000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(typeof message === "function" ? await message() : message);
    };
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-bring-said-${locale}-${name}.png`) }); };
    const history = (name) => home.world.db.prepare("SELECT COUNT(*) AS n FROM note_history WHERE page = ? AND actor = 'alfred'").get(name).n;

    let pass = 0;
    for (const size of [{ width: 1180, height: 820 }, { width: 320, height: 640 }]) {
      const where = `${size.width}px`;
      const broke = [];
      const page = await browser.newPage({ viewport: size, locale: locale === "en" ? "en-US" : "zh-CN" });
      page.setDefaultTimeout(5000);
      page.on("pageerror", (error) => broke.push(error.message));
      const said = page.locator(".tell");
      const card = page.locator(".nt-offer");
      /** A page of its own, open, with the card of what Zirma found up over it. */
      const offered = async () => {
        const name = `${w.page} ${++pass}`;
        await op("note.create", { title: name });
        const path = join(root, `${name}.md`);
        const start = `${w.line}\n\n${w.tail}\n`;
        writeFileSync(path, start);
        await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(name)}`);
        const doc = page.locator(".nt-doc");
        await doc.getByText(w.line, { exact: true }).waitFor();
        await askRelated(page, w);
        await card.waitFor();
        await card.evaluate((one) => Promise.all(one.getAnimations({ subtree: true }).map((each) => each.finished)));
        // Every step of the offer is a thing on the card: the yes is to what is seen.
        assert.deepEqual(await card.locator(".nt-linkpick-title").allInnerTexts(), ["B-tree visualised", "C:\\", w.other], `${where}: the card shows all three`);
        return { name, path, file: () => readFileSync(path, "utf8").replace(/\n{3,}/g, "\n\n") };
      };
      const lineFits = async (what) => {
        await said.evaluate((one) => Promise.all(one.getAnimations({ subtree: true }).map((each) => each.finished)));
        assert.deepEqual(await overlaps(page, ".tell > span, .tell > button"), [], `${where}: ${what}: the line's words do not overlap`);
        assert.ok(inWindow(await said.boundingBox(), size), `${where}: ${what}: the line is in the window (${JSON.stringify(await said.boundingBox())})`);
      };

      // All three kept: one change to the page. Then another app changes a line it wrote, and taking it back says so.
      const one = await offered();
      await card.getByRole("button", { name: w.put(3), exact: true }).click();
      await card.waitFor({ state: "detached" });
      const brought = `${w.line}\n\n${LINK}\n\n${chatLine}\n\n[[${w.other}]]\n\n${w.tail}\n`;
      await until(() => one.file() === brought, () => `${where}: the file reads ${JSON.stringify(one.file())}`);
      await said.getByText(w.all, { exact: true }).waitFor();
      assert.equal(history(one.name), 1, `${where}: three lines, one entry in the page's history`);
      // Held under the pointer so it stays while the other app writes.
      await said.hover();
      const theirs = brought.replace(LINK, `${LINK} ${w.typed}`);
      writeFileSync(one.path, theirs);
      await said.getByRole("button", { name: w.undo }).click();
      await said.getByText(w.changed, { exact: true }).waitFor();
      await lineFits("could not be taken back");
      await shot(page, `${size.width}-not-undone`);
      assert.equal(one.file(), theirs, `${where}: the other app's words are kept`);

      // Everything found is put on the page from elsewhere while the card is open: the yes writes nothing, and says so.
      const two = await offered();
      const have = `${w.line}\n\n${LINK}\n\n${chatLine}\n\n[[${w.other}]]\n\n${w.tail}\n`;
      writeFileSync(two.path, have);
      await card.getByRole("button", { name: w.put(3), exact: true }).click();
      await card.waitFor({ state: "detached" });
      await said.getByText(w.already, { exact: true }).waitFor();
      assert.equal(await said.getByRole("button", { name: w.undo }).count(), 0, `${where}: nothing was written, nothing to take back`);
      await lineFits("already on the page");
      await shot(page, `${size.width}-already`);
      assert.equal(two.file(), have, `${where}: the file is as the other app left it`);
      assert.equal(history(two.name), 0);

      // What the yes wrote cannot be read back just now: no number is said, and it can still be taken back (read then).
      const three = await offered();
      const before = three.file();
      await page.route("**/api/queries/note.applied", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
      await card.getByRole("button", { name: w.put(3), exact: true }).click();
      await card.waitFor({ state: "detached" });
      await said.getByText(w.unread, { exact: true }).waitFor();
      await lineFits("put in, not read back");
      await shot(page, `${size.width}-unread`);
      assert.equal(history(three.name), 1);
      await page.unroute("**/api/queries/note.applied");
      await said.getByRole("button", { name: w.undo }).click();
      await until(() => three.file() === before, () => `${where}: taken back, the file reads ${JSON.stringify(three.file())}`);

      // The home node cannot be reached when the yes or the no is pressed: the offer is still open, so the card comes
      // back, and the yes goes in once it can be reached.
      const four = await offered();
      const untouched = four.file();
      for (const [press, path] of [[w.put(3), "accept"], [w.none, "decline"]]) {
        await page.route(`**/api/proposals/*/${path}`, (route) => route.abort("failed"));
        await card.getByRole("button", { name: press, exact: true }).click();
        await card.waitFor({ state: "detached" });
        await said.getByText(w.offline, { exact: true }).waitFor();
        await card.waitFor();
        await page.unroute(`**/api/proposals/*/${path}`);
        await lineFits(`${path}: home node unreachable`);
        await shot(page, `${size.width}-${path}-unreachable`);
        assert.equal(four.file(), untouched, `${where}: ${path}: nothing written`);
      }
      await card.getByRole("button", { name: w.put(3), exact: true }).click();
      await card.waitFor({ state: "detached" });
      await said.getByText(w.all, { exact: true }).waitFor();
      assert.equal(history(four.name), 1);

      assert.deepEqual(broke, [], `${where}: no errors`);
      await page.close();
    }
  });
}
