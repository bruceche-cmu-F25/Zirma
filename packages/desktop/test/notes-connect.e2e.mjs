/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-connect.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-study.md 5 (规整):
 * pages chosen in the tree (⌘-click, or a page with the pages under it) go to the bar under the page as one scope; every
 * question asked there, and every later one in that conversation, carries it; the conversation is saved as a new page
 * of the user's through a card, written in the background, opened from its line. The model is a stand-in. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { connectStates, createNotesModule, indexLibrary } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";
import { hostModules } from "../../server/src/module-host.ts";

const WORDS = {
  en: { chosen: /^2 pages chosen$/, cancel: "Cancel", go: "Connect", withKids: "Connect (with the pages under it)", hint: /Or press Connect on the left and pick pages/, label: /^Connect: ML · 4 pages$/, labelTwo: /^Connect: ML · 2 pages$/, short: /^Connect · 4 pages$/, shortTwo: /^Connect · 2 pages$/, retry: "Try again", overview: "Give me the overview",
    save: "Save as a page", name: "ML · outline", saveBtn: "Save", saved: /^Saved: ML · outline$/, open: "Open", end: "Leave", nextAsk: /Ask below/, nextSave: /Keep asking below/, chatTitle: "Connect: ML" },
  zh: { chosen: /^已选 2 页$/, cancel: "取消", go: "规整", withKids: "规整（连同下面的页）", hint: /也可以点左边的「规整」，挑几页/, label: /^规整：ML · 4 页$/, labelTwo: /^规整：ML · 2 页$/, short: /^规整 · 4 页$/, shortTwo: /^规整 · 2 页$/, retry: "再试一次", overview: "先讲个大概",
    save: "存成一页", name: "ML · 体系", saveBtn: "存", saved: /^存好了：ML · 体系$/, open: "打开", end: "退出规整", nextAsk: /在下面问一句/, nextSave: /接着在下面问/, chatTitle: "规整：ML" },
};

const apart = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): pages chosen together are talked about in one conversation that keeps them, and saved as a page`, async (t) => {
    const words = WORDS[locale];
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-connect-test-"));
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    /** What each chat turn was asked with, and what the save's run read. */
    const asked = [];
    let saveFailed = false;
    const home = openHome({ dataDir, modules: [notes], engine: { submit: async (request) => {
      const write = request.tools.find((tool) => tool.name === "note_connect_write");
      const call = (name, params) => request.tools.find((tool) => tool.name === name).execute(params, new AbortController().signal);
      if (write) {
        // The first save fails, as a model that went away would: it is tried again from its line.
        if (!saveFailed) { saveFailed = true; throw new Error("the model went away"); }
        const talk = String(await call("note_conversation_read", {}));
        assert.match(talk, /Overview: L1 is about least squares/);
        const text = ["## Outline", "", "- Least squares first [[ML/L1 Linear]]", "  - then the margin [[ML/L2 SVM]]", "", "## Asked", "", "- The overview, lecture by lecture (chat)"].join("\n");
        return { reply: String(await write.execute({ text }, new AbortController().signal)) };
      }
      asked.push(request.context);
      // Within the scope, a page outside it is not to be read.
      const outside = String(await call("note_read", { page: "Cooking" }));
      return { reply: `Overview: L1 is about least squares [[ML/L1 Linear]]. ${/not among the pages/.test(outside) ? "(Cooking is outside.)" : "(Cooking was read!)"}` };
    } } });
    const stopModules = hostModules(home);
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      stopModules();
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    mkdirSync(join(root, "ML"), { recursive: true });
    writeFileSync(join(root, "ML.md"), "Tuesdays and Thursdays.\n");
    writeFileSync(join(root, "ML", "L1 Linear.md"), "- least squares: smallest sum of squared errors\n");
    writeFileSync(join(root, "ML", "L2 SVM.md"), "- the widest margin between the two sides\n");
    writeFileSync(join(root, "ML", "L3 Trees.md"), "- split on information gain\n");
    writeFileSync(join(root, "Cooking.md"), "- pasta: salt the water\n");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-connect-${locale}-${name}.png`) }); };
    const until = async (check, message) => {
      const end = Date.now() + 8000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(`${message} (${JSON.stringify(connectStates(home.world))})`);
    };

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(8000);
    await page.goto(base + "/#p=note.list&item=ML");
    await page.locator(".nt-doc").getByText("Tuesdays and Thursdays.").waitFor();
    const tree = page.locator(".nt-side");
    const node = (name) => tree.locator(".nt-node", { hasText: name });
    if (!(await node("L1 Linear").count())) await node("ML").locator(".nt-tw").click();
    const bar = tree.locator(".nt-connect-bar");
    // ⌘-click (Ctrl elsewhere) on a page chooses it without opening it, and starts choosing.
    await node("L1 Linear").locator(".nt-node-main").click({ modifiers: ["Meta"] });
    assert.equal(await tree.locator(".nt-node[data-chosen]").count(), 1);
    assert.equal(await page.locator(".nt-title").inputValue().catch(() => page.locator(".nt-title").innerText()), "ML", "⌘-click chooses; it does not open");
    await bar.getByRole("button", { name: words.cancel }).click();
    assert.equal(await tree.locator(".nt-node[data-chosen]").count(), 0);
    // The 规整 row on the left: choosing begins with the page that is open; a plain click picks or drops a page, each
    // page with a box to tick. No key to hold, so it works the same everywhere.
    await tree.locator(".nt-node-main", { hasText: new RegExp(`^${words.go}$`) }).click();
    assert.equal(await tree.locator(".nt-node[data-chosen]").count(), 1, "the open page is chosen to start with");
    assert.ok(await tree.locator(".nt-node[data-choosing]").count() >= 4, "every page has a box to tick");
    await node("ML").first().locator(".nt-node-main").click();
    await node("L1 Linear").locator(".nt-node-main").click();
    await node("L2 SVM").locator(".nt-node-main").click();
    assert.match(await bar.locator("span").innerText(), words.chosen);
    assert.equal(await tree.locator(".nt-node[data-chosen]").count(), 2);
    assert.equal(await page.locator(".nt-title").inputValue().catch(() => page.locator(".nt-title").innerText()), "ML", "a click while choosing picks; it does not open");
    await shot(page, "chosen");
    await bar.getByRole("button", { name: words.go }).click();
    const ask = page.locator("main.page > .ask");
    await ask.locator(".ask-about > span").waitFor();
    assert.match(await ask.locator(".ask-about > span").innerText(), words.shortTwo);
    assert.match(await bar.locator("span").innerText(), words.labelTwo, "the full name above the tree");
    // Ended: nothing chosen, nothing in the bar. Then the page's menu: the course and every page under it.
    await bar.getByRole("button", { name: words.end }).click();
    await ask.locator(".ask-about").waitFor({ state: "detached" });
    assert.equal(await tree.locator(".nt-node[data-chosen]").count(), 0);
    await page.locator(".nt-menu-wrap > .nt-ib").click();
    // The menu says ⌘-click chooses pages too.
    assert.match(await page.getByRole("menuitem", { name: words.withKids }).innerText(), words.hint);
    await page.getByRole("menuitem", { name: words.withKids }).click();
    assert.match(await ask.locator(".ask-about > span").innerText(), words.short);
    assert.match(await tree.locator(".nt-connect-bar span").innerText(), words.label, "named after the page they are all under");
    // It says what to do next, and its name shows which pages it is about.
    assert.match(await tree.locator(".nt-connect-next").innerText(), words.nextAsk);
    await tree.locator(".nt-connect-name").click();
    assert.deepEqual(await tree.locator(".nt-connect-pages button").allInnerTexts(), ["ML", "L1 Linear", "L2 SVM", "L3 Trees"]);
    await tree.locator(".nt-connect-name").click();
    // Esc in an empty bar does not end it: only its × or 结束 does.
    await ask.locator(".ask-form [role=combobox]").focus();
    await page.keyboard.press("Escape");
    assert.match(await ask.locator(".ask-about > span").innerText(), words.short, "Esc keeps the scope");

    // A sample question, one tap: a new conversation, about those pages, named after them.
    await ask.locator(".ask-form [role=combobox]").focus();
    await ask.getByRole("button", { name: words.overview }).click();
    await until(() => asked.length === 1, "the first question was asked");
    assert.deepEqual(asked[0].scope.pages.slice().sort(), ["ML", "ML/L1 Linear", "ML/L2 SVM", "ML/L3 Trees"]);
    const conversation = home.world.db.prepare("SELECT conversation_id AS id FROM core_runs ORDER BY created_at LIMIT 1").get().id;
    assert.equal(home.world.db.prepare("SELECT title FROM core_conversations WHERE id = ?").get(conversation).title, words.chatTitle);
    await until(() => home.world.db.prepare("SELECT state FROM core_runs ORDER BY created_at LIMIT 1").get().state === "completed", "the first answer came");
    // The answer is in Zirma's panel, which takes the bar's place.
    await page.getByText(/Overview: L1 is about least squares/).first().waitFor();
    assert.match(await page.getByText(/Overview: L1 is about least squares/).first().innerText(), /Cooking is outside/, "the run could not read a page outside the scope");
    await until(async () => words.nextSave.test(await tree.locator(".nt-connect-next").innerText()), "once asked, it can be saved");
    // The panel says what the conversation is about; a page named in the answer opens, the conversation still beside it.
    assert.match(await page.locator(".conv-scope").innerText(), new RegExp(words.chatTitle));
    await shot(page, "talk");
    await page.locator(".md-wiki", { hasText: "L1 Linear" }).first().click();
    await page.locator(".nt-doc").getByText("least squares: smallest sum").waitFor();
    assert.ok(await page.locator(".conv-scope").isVisible(), "the conversation stays open");
    assert.match(await tree.locator(".nt-connect-bar span").innerText(), words.label, "the scope stays with its conversation, on any page");
    // The next question, typed in the panel, goes on in the same conversation, with the same pages (core keeps them).
    const composer = page.locator(".composer textarea, .composer [role=combobox]").first();
    await composer.fill("And L2?");
    await composer.press("Enter");
    await until(() => asked.length === 2, "the second question was asked");
    assert.deepEqual(asked[1].scope, asked[0].scope);
    assert.equal(home.world.db.prepare("SELECT count(DISTINCT conversation_id) AS n FROM core_runs").get().n, 1, "one conversation");

    // Saved as a page: the card, over the blurred page; written in the background; opened from its line.
    const save = tree.locator(".nt-connect-bar").getByRole("button", { name: words.save });
    await until(() => save.isEnabled(), "save is there once the conversation is");
    await save.click();
    const card = page.locator(".nt-connect-save");
    await card.waitFor();
    assert.equal(await card.locator("#nt-connect-name").inputValue(), words.name);
    await shot(page, "save-card");
    await card.getByRole("button", { name: words.saveBtn, exact: true }).click();
    await card.waitFor({ state: "detached" });
    const line = page.locator(".nt-tidy[data-kind^=connect]");
    await until(async () => /failed/.test(await line.getAttribute("data-kind") ?? ""), "the first save failed");
    await line.getByRole("button", { name: words.retry }).click();
    await until(async () => /done/.test(await line.getAttribute("data-kind") ?? ""), "the page was written");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.saved);
    const file = readFileSync(join(root, "ML", `${words.name}.md`), "utf8");
    assert.match(file, /Least squares first \[\[ML\/L1 Linear\]\]/);
    assert.match(file, new RegExp(`lecture by lecture \\[(chat|对话)\\]\\(#p=core\\.chat&c=${conversation}\\)`));
    await line.getByRole("button", { name: words.open }).click();
    await page.locator(".nt-doc").getByText("Least squares first").waitFor();
    await shot(page, "saved");

    // At 720 wide the bar's words and buttons do not overlap.
    await page.setViewportSize({ width: 720, height: 700 });
    const parts = await tree.locator(".nt-connect-bar > *").evaluateAll((all) => all.map((one) => { const box = one.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height }; }));
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) assert.ok(apart(parts[i], parts[j]), `the connect bar's parts ${i}, ${j}`);
    // On a phone the tree is a drawer: the bar with 存成一页 is on the page as well.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.locator(".nt-connect-here .nt-connect-bar").getByRole("button", { name: words.save }).waitFor();
    await shot(page, "phone");
    await page.setViewportSize({ width: 1180, height: 790 });

    // 结束: the conversation leaves the panel and the scope this page; the next question is a new conversation, about
    // all of the notes.
    await tree.locator(".nt-connect-bar").getByRole("button", { name: words.end }).click();
    await tree.locator(".nt-connect-bar").waitFor({ state: "detached" });
    const fresh = page.locator(".composer textarea, .composer [role=combobox]").first();
    await fresh.fill("What is on my mind?");
    await fresh.press("Enter");
    await until(() => asked.length === 3, "the next question was asked");
    assert.equal(asked[2]?.scope, undefined, "not about those pages");
    assert.equal(home.world.db.prepare("SELECT count(DISTINCT conversation_id) AS n FROM core_runs WHERE profile = 'assistant'").get().n, 2, "a new conversation");

    // A phone: no keys to hold. The drawer's 规整 starts choosing; taps pick pages; the bar is on the page as well.
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: true });
    phone.setDefaultTimeout(8000);
    await phone.goto(base + "/#p=note.list&item=ML");
    await phone.locator(".nt-doc").getByText("Tuesdays and Thursdays.").waitFor();
    await phone.locator(".nt-top .nt-only-narrow, .nt-top-in .nt-only-narrow").first().tap();
    const drawer = phone.locator(".nt-side");
    await drawer.locator(".nt-side-head").getByRole("button", { name: words.go }).tap();
    const phoneNode = (name) => drawer.locator(".nt-node", { hasText: name });
    if (!(await phoneNode("L1 Linear").count())) await phoneNode("ML").first().locator(".nt-tw").tap();
    await phoneNode("L1 Linear").locator(".nt-node-main").tap();
    await phoneNode("L3 Trees").locator(".nt-node-main").tap();
    assert.equal(await drawer.locator(".nt-node[data-chosen]").count(), 3, "the open page and the two tapped");
    await shot(phone, "phone-choosing");
    await drawer.locator(".nt-connect-bar").getByRole("button", { name: words.go }).tap();
    await phone.locator(".ask-about").waitFor();
    await phone.close();

  });
}
