/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-connect.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-study.md 5 (规整):
 * pages chosen in the tree (⌘-click, or a page with the pages under it) go to the bar under the page as one scope; every
 * question asked there, and every later one in that conversation, carries it; the conversation is saved as a new page
 * of the user's through a card, written in the background, opened from its line. The model is a stand-in. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { connectStates, createNotesModule, indexLibrary } from "@zirma/module-notes";
import { hostModules } from "../../server/src/module-host.ts";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { chosen: /^2 pages chosen$/, cancel: "Cancel", go: "Connect", withKids: "Look at these pages with Zirma", together: "Look at it with Zirma", togetherThree: "Look at these 3 pages with Zirma", label: /^Connect: ML · 4 pages$/, labelTwo: /^Connect: ML · 2 pages$/, retry: "Try again", overview: "Give me the overview",
    save: "Save as a page", name: "ML · outline", saveBtn: "Save", saved: /^Saved: ML · outline$/, open: "Open", end: "Leave", nextAsk: /Ask below/, nextSave: /Keep asking below/, chatTitle: "Connect: ML" },
  zh: { chosen: /^已选 2 页$/, cancel: "取消", go: "规整", withKids: "和 Zirma 一起看这几页", together: "和 Zirma 一起看", togetherThree: "和 Zirma 一起看这 3 页", label: /^规整：ML · 4 页$/, labelTwo: /^规整：ML · 2 页$/, retry: "再试一次", overview: "先讲个大概",
    save: "存成一页", name: "ML · 体系", saveBtn: "存", saved: /^存好了：ML · 体系$/, open: "打开", end: "退出规整", nextAsk: /在下面问一句/, nextSave: /接着在下面问/, chatTitle: "规整：ML" },
};

/** Waits until what `locator` finds, and everything in it, has stopped moving. */
const settled = (locator) => locator.evaluate((one) => Promise.all(one.getAnimations({ subtree: true }).map((each) => each.finished)));
const apart = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): pages chosen together are talked about in one conversation that keeps them, and saved as a page`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve, onEnd } = throwawayWorld(t, "notes-connect");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    /** What each chat turn was asked with, and what the save's run read. */
    const asked = [];
    let saveFailed = false;
    const { home, base } = await serve({ modules: [notes], engine: { submit: async (request) => {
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
    onEnd(() => stopModules());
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
    // While choosing, a plain click picks or drops a page, each page with a box to tick. (The 规整 row that started it
    // without a key is gone, notes-interaction.md §4.2: the + in the input brings pages anywhere.)
    assert.ok(await tree.locator(".nt-node[data-choosing]").count() >= 4, "every page has a box to tick");
    await node("L2 SVM").locator(".nt-node-main").click();
    assert.match(await bar.locator("span").innerText(), words.chosen);
    assert.equal(await tree.locator(".nt-node[data-chosen]").count(), 2);
    assert.equal(await page.locator(".nt-title").inputValue().catch(() => page.locator(".nt-title").innerText()), "ML", "a click while choosing picks; it does not open");
    await shot(page, "chosen");
    // A right-click on another page offers to look at it with the chosen ones (notes-interaction.md §4.2); Esc leaves
    // it, nothing changed.
    await node("L3 Trees").locator(".nt-node-main").click({ button: "right" });
    const treeMenu = page.locator(".nt-tree-menu");
    assert.equal(await treeMenu.getByRole("menuitem").innerText(), words.togetherThree);
    const menuBox = await treeMenu.boundingBox();
    assert.ok(menuBox.x >= 0 && menuBox.x + menuBox.width <= 1180, "the menu is inside the window");
    await shot(page, "tree-menu");
    await page.keyboard.press("Escape");
    await treeMenu.waitFor({ state: "detached" });
    assert.equal(await tree.locator(".nt-node[data-chosen]").count(), 2, "Esc changes nothing");
    await bar.getByRole("button", { name: words.go }).click();
    const ask = page.locator("main.page > .ask");
    // The pages go into the bar under the page as chips, the pages the next question is about (notes-agent.md §3.5).
    const chips = ask.locator(".pick-chip");
    await chips.first().waitFor();
    assert.equal(await chips.count(), 2);
    assert.match(await bar.locator("span").innerText(), words.labelTwo, "the full name above the tree");
    // Ended: nothing chosen, nothing in the bar. Then the page's menu: the course and every page under it.
    await bar.getByRole("button", { name: words.end }).click();
    await chips.first().waitFor({ state: "detached" });
    assert.equal(await tree.locator(".nt-node[data-chosen]").count(), 0);
    // A finger held on a page opens the same menu (a phone's browser gives no right-click to rely on); the tap that
    // ends the hold opens nothing. A short tap is no hold.
    const titleNow = () => page.locator(".nt-title").inputValue().catch(() => page.locator(".nt-title").innerText());
    const before = await titleNow();
    const held = node("L2 SVM").locator(".nt-node-main");
    const box = await held.boundingBox();
    const finger = { pointerType: "touch", isPrimary: true, clientX: box.x + 24, clientY: box.y + box.height / 2 };
    await held.dispatchEvent("pointerdown", finger);
    await page.waitForTimeout(200);
    await held.dispatchEvent("pointerup", finger);
    await page.waitForTimeout(500);
    assert.equal(await treeMenu.count(), 0, "a short tap opens no menu");
    await held.dispatchEvent("pointerdown", finger);
    await treeMenu.waitFor();
    assert.equal(await treeMenu.getByRole("menuitem").innerText(), words.together);
    await held.dispatchEvent("pointerup", finger);
    await held.dispatchEvent("click");
    assert.equal(await titleNow(), before, "the hold's own tap does not open the page");
    await page.keyboard.press("Escape");
    await treeMenu.waitFor({ state: "detached" });
    // With nothing chosen, a right-click on a page looks at that page alone.
    await node("L2 SVM").locator(".nt-node-main").click({ button: "right" });
    await treeMenu.waitFor();
    await shot(page, "tree-menu-one");
    assert.equal(await treeMenu.getByRole("menuitem").innerText(), words.together);
    await treeMenu.getByRole("menuitem").click();
    await chips.first().waitFor();
    assert.equal(await chips.count(), 1);
    assert.deepEqual(await ask.locator(".pick-chip").allInnerTexts().then((all) => all.map((one) => one.trim())), ["L2 SVM"]);
    await bar.getByRole("button", { name: words.end }).click();
    await chips.first().waitFor({ state: "detached" });
    await page.locator(".nt-menu-wrap > .nt-ib").click();
    await page.getByRole("menuitem", { name: words.withKids }).click();
    await chips.nth(3).waitFor();
    assert.equal(await chips.count(), 4);
    assert.match(await tree.locator(".nt-connect-bar span").innerText(), words.label, "named after the page they are all under");
    // It says what to do next, and its name shows which pages it is about.
    assert.match(await tree.locator(".nt-connect-next").innerText(), words.nextAsk);
    await tree.locator(".nt-connect-name").click();
    assert.deepEqual(await tree.locator(".nt-connect-pages button").allInnerTexts(), ["ML", "L1 Linear", "L2 SVM", "L3 Trees"]);
    await tree.locator(".nt-connect-name").click();
    // Esc in an empty bar does not end it: only its × or 结束 does.
    await ask.locator(".ask-form [role=combobox]").focus();
    await page.keyboard.press("Escape");
    assert.equal(await chips.count(), 4, "Esc keeps the pages");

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
    // Where it goes has a search: words of a page's name (or the pages above it) find it; Tab and Shift+Tab leave it for
    // the next and the previous control; Esc leaves it as it was, the cursor back on the picker.
    const where = card.locator(".nt-import-where");
    const placed = await where.innerText();
    await where.click();
    const search = page.locator(".choice-menu .choice-search");
    await search.waitFor();
    assert.ok(await search.evaluate((input) => document.activeElement === input), "the cursor is in the search");
    assert.equal(await search.getAttribute("role"), "combobox");
    assert.equal(await search.evaluate((input) => input.closest('[role="listbox"]')), null);
    await page.keyboard.press("Tab");
    assert.ok(await card.locator("#nt-connect-ask").evaluate((input) => input === document.activeElement), "Tab advances to the next control");
    assert.equal(await search.count(), 0);
    await where.click();
    await search.waitFor();
    await page.keyboard.type("svm ml");
    assert.deepEqual(await page.locator(".choice-menu .choice-option").allInnerTexts(), ["ML / L2 SVM"]);
    await page.keyboard.press("Escape");
    assert.ok(await where.evaluate((button) => document.activeElement === button), "Escape restores focus to the picker");
    assert.equal(await where.innerText(), placed);
    // Nothing found says so; letters typed on the closed picker start a search.
    await page.keyboard.type("zz");
    await page.locator(".choice-menu .choice-none").waitFor();
    assert.equal(await page.locator(".choice-menu .choice-option").count(), 0);
    await page.keyboard.press("Escape");
    // In a narrow window the search stays inside it, apart from the options.
    await page.setViewportSize({ width: 390, height: 800 });
    await where.click();
    await search.waitFor();
    // Measured once the menu has scaled in (styles.css choice-in). Here it opens above the picker and grows from its
    // bottom edge, so read mid-way, the options rise towards where the search was a moment before.
    await settled(page.locator(".choice-menu"));
    const popup = await page.locator(".choice-menu").boundingBox();
    assert.ok(popup && popup.x >= 0 && popup.x + popup.width <= 390, "the search stays inside the narrow window");
    assert.ok(apart(await search.boundingBox(), await page.locator(".choice-option").first().boundingBox()), "the search and the options do not overlap");
    await shot(page, "phone-save-search");
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1180, height: 790 });
    assert.equal(await where.innerText(), placed);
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

    // A phone: no keys to hold. The page's ··· takes the course and the pages under it; they go into the input.
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: true });
    phone.setDefaultTimeout(8000);
    await phone.goto(base + "/#p=note.list&item=ML");
    await phone.locator(".nt-doc").getByText("Tuesdays and Thursdays.").waitFor();
    await phone.locator(".nt-menu-wrap > .nt-ib").tap();
    await phone.getByRole("menuitem", { name: words.withKids }).tap();
    await phone.locator(".ask .pick-chip, .composer .pick-chip").first().waitFor();
    await shot(phone, "phone-chosen");
    await phone.close();

  });
}
