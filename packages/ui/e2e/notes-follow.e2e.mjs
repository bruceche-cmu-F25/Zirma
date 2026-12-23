/** Run after npm run build:ui with Chrome installed: node packages/ui/e2e/notes-follow.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/reads.md §6 (R2): the open
 * page follows the notes while it stays open. Another device puts 「[[A]]」 in page B: A, open here, lists B under
 * 「提到这页的」 without being opened again. Its history, open beside it, gains the change another device saved to A,
 * and A's words come in, nothing being unsaved here. 「最近删除」, open, lists a page deleted elsewhere meanwhile, and
 * one put back from it keeps its row, to open it (R4). Words saved elsewhere right after the user's own save come in too,
 * and a page whose file goes while pages are under it keeps its words and says so. In Chinese and English, wide and at a phone's width, nothing
 * overlapping. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { a: "Kafka", b: "Logs", old: "Queues", mentions: "Mentioned in", history: "History", more: "More", added: "Read the paper first." },
  zh: { a: "卡夫卡", b: "日志", old: "队列", mentions: "提到这页的", history: "历史", more: "更多", added: "先读那篇论文。" },
};

/** Visible boxes among `selector` that share room with another (one inside another is not counted). */
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].flatMap((element) => {
    const box = element.getBoundingClientRect();
    return box.width && box.height ? [{ element, box, name: `${element.className} "${element.textContent.slice(0, 24)}"` }] : [];
  });
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
    if (a.box.right - 1 > b.box.left && b.box.right - 1 > a.box.left && a.box.bottom - 1 > b.box.top && b.box.bottom - 1 > a.box.top) hits.push(`${a.name} × ${b.name}`);
  }
  return hits;
}, selector);

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): the open page lists a page that comes to mention it, and its history and words follow another device's save`, async (t) => {
    const w = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-follow");
    const root = join(dataDir, "Notes");
    mkdirSync(root, { recursive: true });
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base } = await serve({ modules: [notes] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    writeFileSync(join(root, `${w.a}.md`), "A log that keeps order.\n");
    writeFileSync(join(root, `${w.b}.md`), "Append only.\n");
    writeFileSync(join(root, `${w.old}.md`), `See [[${w.a}]].\n`);
    await notes.sync.run(home.world, {}, new AbortController().signal);

    /** Another device: reads a page and saves it with new words, as the interface does. */
    const post = async (path, body) => {
      const response = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const text = await response.text();
      assert.equal(response.status, 200, `${path}: ${text}`);
      return JSON.parse(text);
    };
    const saveElsewhere = async (id, text) => {
      const { result: found } = await post("/api/queries/note.page", { input: { id } });
      await post("/api/notes/save", { library: found.library, id, base: found.fp, text });
    };

    const shots = process.env.SHOTS;
    for (const [round, width] of [[0, 1180], [1, 390]]) {
      const phone = width < 600;
      const context = await browser.newContext({ viewport: { width, height: 820 }, isMobile: phone, hasTouch: phone, locale: locale === "en" ? "en-US" : "zh-CN" });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `notes-follow-${locale}-${width}-${name}.png`), fullPage: true }); };

      await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(w.a)}`);
      const doc = page.locator(".nt-doc");
      await doc.waitFor();
      const mentions = page.locator(".nt-sec").filter({ has: page.locator("h3", { hasText: w.mentions }) }).locator(".nt-link-row");
      const listed = async () => (await mentions.allTextContents()).sort();
      await mentions.first().waitFor();
      assert.deepEqual(await listed(), round === 0 ? [w.old] : [w.b, w.old].sort());

      // B comes to mention A, on another device: A, still open here, lists it.
      if (round === 0) await saveElsewhere(w.b, `Append only. Like [[${w.a}]].\n`);
      else await saveElsewhere(w.b, `Append only. Like [[${w.a}]], and again.\n`);
      await page.waitForFunction(({ want }) => {
        const head = [...document.querySelectorAll(".nt-sec h3")].find((one) => one.textContent === want);
        return head && head.parentElement.querySelectorAll(".nt-link-row").length === 2;
      }, { want: w.mentions });
      assert.deepEqual(await listed(), [w.b, w.old].sort());
      await shot("mentioned");

      // The history open beside it, another device writes in A: the change is listed, and the words come in.
      await page.getByRole("button", { name: w.more, exact: true }).first().click();
      await page.getByRole("menuitem", { name: w.history }).click();
      // Read first (the changes so far, or that there are none), so what comes after is the other device's.
      await page.locator(".nt-history .nt-entry, .nt-history .nt-hint").first().waitFor();
      const added = `${w.added}${round ? " ×2" : ""}`;
      await saveElsewhere(w.a, `A log that keeps order.\n\n${added}\n`);
      // The same person's changes close together are one entry: the line it adds is what shows the change came in.
      await page.locator(".nt-history .nt-ln-add").getByText(added, { exact: true }).first().waitFor();
      await doc.getByText(added).waitFor();
      await shot("history");
      assert.deepEqual(await overlaps(page, ".nt-history .nt-entry, .nt-sec .nt-link-row, .nt-sec h3"), []);
      await context.close();
    }
  });
}

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): an answer asked before the user's last save never puts the words from before it back`, async (t) => {
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-follow-save");
    const root = join(dataDir, "Notes");
    mkdirSync(root, { recursive: true });
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base } = await serve({ modules: [notes] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    writeFileSync(join(root, "Kafka.md"), "One.\n");
    await notes.sync.run(home.world, {}, new AbortController().signal);
    const post = async (path, body) => {
      const response = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const text = await response.text();
      assert.equal(response.status, 200, `${path}: ${text}`);
      return JSON.parse(text);
    };
    const pageNow = async (id) => (await post("/api/queries/note.page", { input: { id } })).result;

    const page = await browser.newPage({ viewport: { width: 1000, height: 760 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(6000);
    await page.goto(`${base}/#p=note.list&item=Kafka`);
    const doc = page.locator(".nt-doc");
    await doc.getByText("One.").waitFor();

    const savedWith = async (words) => {
      for (let tries = 0; !(await pageNow("Kafka")).text.includes(words); tries++) {
        assert.ok(tries < 60, `「${words}」 was saved`);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };

    // The next read of the page is answered at once by the home node, and held on its way back.
    let release;
    const held = new Promise((resolve) => {
      let armed = true;
      void page.route("**/api/queries/note.page", async (route) => {
        if (!armed) return route.fallback();
        armed = false;
        const response = await route.fetch();
        resolve();
        await new Promise((go) => { release = go; });
        await route.fulfill({ response });
      });
    });
    // The user writes, and it is saved: the page is read again, and that answer, with 「One. Two.」, is held.
    await doc.getByText("One.").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Two.");
    await savedWith("Two.");
    await held;
    // The user writes on, and that is saved too, before the held answer comes back.
    await page.keyboard.type(" Three.");
    await savedWith("Three.");
    // Not even for a moment: words typed then would go onto the page as it was before.
    await page.evaluate(() => {
      const doc = document.querySelector(".nt-doc");
      window.lostWords = false;
      new MutationObserver(() => { if (!doc.textContent.includes("Three.")) window.lostWords = true; })
        .observe(doc, { subtree: true, childList: true, characterData: true });
    });
    release();
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => window.lostWords), false, "the words saved since never went");
    assert.match(await doc.textContent(), /One\. Two\. Three\./);
    assert.match((await pageNow("Kafka")).text, /One\. Two\. Three\./);
  });
}

/** A page open here with a page under it, on a real node; `post` asks the node as another device would. */
async function openedPage(t, name, locale, width) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, name);
  const root = join(dataDir, "Notes");
  mkdirSync(join(root, "Kafka"), { recursive: true });
  const notes = createNotesModule({ defaultRoot: root });
  const { home, base } = await serve({ modules: [notes] });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  writeFileSync(join(root, "Kafka.md"), "One.\n");
  writeFileSync(join(root, "Kafka", "Logs.md"), "Append only.\n");
  const sync = () => notes.sync.run(home.world, {}, new AbortController().signal);
  await sync();
  const post = async (path, body) => {
    const response = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const text = await response.text();
    assert.equal(response.status, 200, `${path}: ${text}`);
    return JSON.parse(text);
  };
  const page = await browser.newPage({ viewport: { width, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
  page.setDefaultTimeout(6000);
  await page.goto(`${base}/#p=note.list&item=Kafka`);
  const doc = page.locator(".nt-doc");
  await doc.getByText("One.").waitFor();
  return { root, sync, post, page, doc };
}

test("Notes: words another device saved right after the user's own save come into the open page", async (t) => {
  const { post, page, doc } = await openedPage(t, "notes-follow-after", "en", 1000);
  // The user's save lands; before this window hears so, another device adds a line. Nothing changes after that.
  let added = false;
  await page.route("**/api/notes/save", async (route) => {
    const response = await route.fetch();
    if (!added) {
      added = true;
      const { result: found } = await post("/api/queries/note.page", { input: { id: "Kafka" } });
      await post("/api/notes/save", { library: found.library, id: "Kafka", base: found.fp, text: `${found.text}\nFrom the phone.\n` });
    }
    await route.fulfill({ response });
  });
  await doc.getByText("One.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Two.");
  await doc.getByText("From the phone.").waitFor();
  // The cursor is still where the user was writing: what is typed next goes on from there.
  await page.keyboard.type(" Three.");
  assert.match(await doc.textContent(), /One\. Two\. Three\.\s*From the phone\./);
  // And ⌘Z takes back the user's own words, not the other device's.
  await page.keyboard.press("ControlOrMeta+z");
  assert.match(await doc.textContent(), /From the phone\./);
  assert.doesNotMatch(await doc.textContent(), /Three/);
});

test("Notes: the page not read again after a save keeps the words just saved", async (t) => {
  const { root, page, doc } = await openedPage(t, "notes-follow-unread", "en", 1000);
  let refused = 0;
  await page.route("**/api/queries/note.page", (route) => { refused++; return route.fulfill({ status: 500, json: {} }); });
  await doc.getByText("One.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Two.");
  for (let tries = 0; !readFileSync(join(root, "Kafka.md"), "utf8").includes("Two.") || !refused; tries++) {
    assert.ok(tries < 60, "saved, then read again");
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(600);
  assert.match(await doc.textContent(), /One\. Two\./);
});

for (const [locale, width] of [["en", 1180], ["zh", 390]]) {
  test(`Notes (${locale}, ${width}px): an open page with pages under it, its file deleted elsewhere, keeps its words and says so`, async (t) => {
    const gone = locale === "en" ? "This page was deleted or renamed elsewhere." : "这一页在别处被删了或改了名。";
    const { root, sync, page, doc } = await openedPage(t, "notes-follow-gone", locale, width);
    unlinkSync(join(root, "Kafka.md"));
    await sync();
    const banner = page.locator(".nt-banner[role=alert]");
    await banner.filter({ hasText: gone }).waitFor();
    assert.match(await doc.textContent(), /One\./, "the words are still here");
    assert.deepEqual(await overlaps(page, ".nt-banner, .nt-title, .nt-doc"), []);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-follow-gone-${locale}-${width}.png`) });
    // The file is back, as it was (another app put it there again): nothing to say.
    writeFileSync(join(root, "Kafka.md"), "One.\n");
    await sync();
    await banner.waitFor({ state: "detached" });
    assert.match(await doc.textContent(), /One\./);
  });
}

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): 「最近删除」, open, lists what is deleted elsewhere, and a page put back keeps its row`, async (t) => {
    const words = locale === "en" ? { row: "Recently deleted", back: "Put back", open: "Open" } : { row: "最近删除", back: "放回", open: "打开" };
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-follow-trash");
    const root = join(dataDir, "Notes");
    mkdirSync(root, { recursive: true });
    const notes = createNotesModule({ defaultRoot: root });
    const { home, base, op } = await serve({ modules: [notes] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    for (const name of ["Kafka", "Logs", "Queues"]) writeFileSync(join(root, `${name}.md`), `${name}.\n`);
    await notes.sync.run(home.world, {}, new AbortController().signal);
    await op("note.delete", { id: "Logs" });

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(6000);
    await page.goto(`${base}/#p=note.list&item=Kafka`);
    await page.locator(".nt-doc").getByText("Kafka.").waitFor();
    await page.locator(".nt-deleted-row").click();
    const card = page.locator(".nt-deleted");
    const names = () => card.locator(".nt-deleted-name").allTextContents();
    await card.locator(".nt-deleted-name", { hasText: "Logs" }).waitFor();

    // Deleted elsewhere while the card is open: it comes in, the last deleted first.
    await op("note.delete", { id: "Queues" });
    await card.locator(".nt-deleted-name", { hasText: "Queues" }).waitFor();
    assert.deepEqual(await names(), ["Queues", "Logs"]);

    // Put back from here: no longer in the trash, its row stays where it was, to open it.
    const logs = card.locator("li", { hasText: "Logs" });
    await logs.getByRole("button", { name: words.back }).click();
    await logs.getByRole("button", { name: words.open }).waitFor();
    await page.waitForTimeout(600);
    assert.deepEqual(await names(), ["Queues", "Logs"], "read again, the row put back is still there");
    await logs.getByRole("button", { name: words.open }).click();
    await page.locator(".nt-doc").getByText("Logs.").waitFor();
  });
}
