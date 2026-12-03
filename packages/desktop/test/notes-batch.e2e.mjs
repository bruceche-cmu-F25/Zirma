/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-batch.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-study.md 4 (S3):
 * several files put on a course's page are listed first (each one's page name, which can be changed; a file matched to
 * a lecture's page the user has; what cannot be read), and only "start" sends anything to the model. Then one page
 * per file, one at a time, the line on the course's page saying how far; files left out go to the trash; the whole
 * batch can be taken back. The PDFs are real (made here) and read by the app's own reader; the model is a stand-in. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { batchStates, createNotesModule, indexLibrary, listPages } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";
import { hostModules } from "../../server/src/module-host.ts";
import { readPdfPages } from "../../server/src/pdf.ts";

const WORDS = {
  en: { title: /^Explain, into “ML”$/, matched: /Matches a page you have/, merge: "Tidy that page with it", into: /Tidy “L3 Linear regression” with it/, unsupported: /export it as a PDF/, scan: /A scan/, sends: /Sends the text of 3 files/, start: "Start (3)", running: /explaining 1 of 3 · “Intro”/, done: /^2 pages explained · 1 tidied$/, made: /explained “L01-Intro\.pdf” on this page/, top: "Top level", web: "Web page", rows: /40 rows · 3 columns/, each: "Each file", states: ["Working", "Waiting", "Waiting"], explainedFrom: /from “L01-Intro\.pdf”/, again: "Explain again, today's way" },
  zh: { title: /^讲解，放进《ML》下面$/, matched: /对上了你已有的一页/, merge: "用它整理那一页", into: /用它整理《L3 Linear regression》/, unsupported: /先导出成 PDF/, scan: /扫描件/, sends: /会把 3 份的字/, start: "开始（3 份）", running: /在讲第 1 \/ 3 份 · 《Intro》/, done: /^讲解了 2 页 · 整理了 1 页$/, made: /讲解了《L01-Intro\.pdf》/, top: "最上层", web: "网页", rows: /40 行 · 3 列/, each: "每一份", states: ["在讲", "排着", "排着"], explainedFrom: /讲解自《L01-Intro\.pdf》/, again: "按现在的写法重讲" },
};

/** A real PDF, one page per entry, each line under the one before (Helvetica, ASCII). An entry with no lines: a blank
 * page, as a scan is to a reader of words. */
function pdfOf(pages) {
  const objects = [];
  const add = (object) => { objects.push(object); return objects.length; };
  const catalog = add(""), tree = add(""), font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids = pages.map((lines) => {
    const stream = lines.length ? `BT /F1 12 Tf 15 TL 30 560 Td ${lines.map((line) => `(${line}) Tj T*`).join(" ")} ET` : "";
    const contents = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    return add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 800 600] /Contents ${contents} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`);
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => { const at = body.length; body += `${index + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}
const deck = (topic) => pdfOf([[`${topic}`, "Machine Learning, Fall 2026"], [`${topic}: the first key idea, with a formula`], [`${topic}: the second idea and an example`]]);
const FILES = [
  ["L04-Logistic.pdf", deck("Logistic regression")],
  ["L01-Intro.pdf", deck("Introduction")],
  ["Midterm review.pptx", Buffer.from("not a pdf at all")],
  ["L03-Linear.pdf", deck("Linear regression")],
  ["L07-Scan.pdf", pdfOf([[], []])],
];

const apart = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

/** ⌘V of several files on the page. */
const pasteFiles = (page, files) => page.evaluate((list) => {
  const transfer = new DataTransfer();
  for (const [name, data] of list) transfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: name.endsWith(".pdf") ? "application/pdf" : "application/octet-stream" }));
  document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
}, files.map(([name, bytes]) => [name, bytes.toString("base64")]));

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): several lectures' files put on a course become one page each, after a list, and can all be taken back`, async (t) => {
    const words = WORDS[locale];
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-batch-test-"));
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root, readPdf: readPdfPages, readWeb: async (url) => ({ url, title: "What is RAG", text: "RAG retrieves a few passages first, then answers from them. If it retrieves the wrong ones, the answer is wrong too." }) });
    /** The stand-in: each run waits for the test; it writes the page from the file it was given, keeping the user's lines. */
    const runs = [];
    const gates = [];
    const home = openHome({ dataDir, modules: [notes], engine: { submit: async (request) => {
      const tidy = request.tools.find((tool) => tool.name === "note_tidy");
      if (!tidy) return { reply: "" };
      runs.push(request.goal);
      const reexplaining = runs.length === 4;
      await new Promise((resolve) => gates.push(resolve));
      const path = /the file (.+?)(?: \(a | on the page)/.exec(request.goal)[1];
      const page = /\[\[(.+?)\]\]/.exec(request.goal)[1];
      const explaining = request.goal.startsWith("Explain");
      const mine = explaining ? [] : String(await request.tools.find((tool) => tool.name === "note_read").execute({ page }, new AbortController().signal)).split("\n").filter((line) => line.startsWith("- "));
      const explanation = explaining ? ["> [!explain] Explained", reexplaining ? "> Like an open-book exam with an index." : "> Like an open-book exam.", ""] : [];
      const text = [`![[${path.split("/").pop()}]]`, "", "## Covered", "", ...mine, `- The first key idea [[${path}${/\.pdf$/.test(path) ? "#page=2|p.2" : ""}]]`, "", ...explanation].join("\n");
      return { reply: String(await tidy.execute({ text }, new AbortController().signal)) };
    } } });
    const stopModules = hostModules(home);
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      for (const go of gates) go();
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      stopModules();
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    // A course with one lecture's page already written.
    mkdirSync(join(root, "ML"), { recursive: true });
    writeFileSync(join(root, "ML.md"), "Tuesdays and Thursdays.\n");
    writeFileSync(join(root, "ML", "L3 Linear regression.md"), "- least squares: smallest sum of squared errors\n");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-batch-${locale}-${name}.png`) }); };
    const until = async (check, message) => {
      const end = Date.now() + 8000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(`${message} (${JSON.stringify(batchStates(home.world))})`);
    };
    const attachments = () => (existsSync(join(root, "Attachments")) ? readdirSync(join(root, "Attachments")).sort() : []);

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(8000);
    await page.goto(base + "/#p=note.list&item=ML");
    await page.locator(".nt-doc").getByText("Tuesdays and Thursdays.").click();

    // Five files at once: the list, in lecture order, nothing sent yet.
    await pasteFiles(page, FILES);
    const card = page.locator(".nt-batch");
    await card.waitFor();
    assert.match(await card.locator(".nt-slide-head b").innerText(), words.title);
    await until(async () => (await card.locator(".nt-batch-row").count()) === 5 && !(await card.locator(".nt-slide-note").innerText()).match(/\d+ \/ \d+|of \d/), "all five are in");
    const names = await card.locator(".nt-batch-what small").allInnerTexts();
    assert.deepEqual(names, ["L01-Intro.pdf", "L03-Linear.pdf", "L04-Logistic.pdf", "L07-Scan.pdf", "Midterm review.pptx"]);
    const rows = card.locator(".nt-batch-row");
    // The file whose number matches the page the user has is offered to it, not sent there: a new page is the default.
    assert.match(await rows.nth(1).innerText(), words.matched);
    assert.equal(await rows.nth(1).locator(".nt-batch-name").inputValue(), "L03 Linear", "named after the file");
    await rows.nth(1).getByRole("button", { name: words.merge }).click();
    assert.match(await rows.nth(1).innerText(), words.into);
    assert.match(await rows.nth(3).locator(".nt-batch-why").innerText(), words.scan);
    assert.equal(await rows.nth(3).locator("input[type=checkbox]").isChecked(), false);
    assert.match(await rows.nth(4).locator(".nt-batch-why").innerText(), words.unsupported);
    assert.equal(await rows.nth(4).locator("input[type=checkbox]").isDisabled(), true);
    assert.match(await card.locator(".nt-batch-foot > span").innerText(), words.sends);
    assert.equal(await card.locator(".nt-batch-foot .nt-pri").innerText(), words.start);
    assert.equal(runs.length, 0, "nothing goes to the model before start");
    assert.equal(attachments().length, 5, "the files are in the notes' attachments");
    // The name of a page can be changed in the list.
    const firstName = rows.nth(0).locator(".nt-batch-name");
    assert.equal(await firstName.inputValue(), "L01 Intro");
    await firstName.fill("Intro");
    await shot(page, "list");
    // At a narrow width, a row's parts keep their own room.
    await page.setViewportSize({ width: 720, height: 700 });
    for (let index = 0; index < 5; index++) {
      const parts = await rows.nth(index).locator(":scope > *").evaluateAll((all) => all.map((one) => { const box = one.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height }; }));
      for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) assert.ok(apart(parts[i], parts[j]), `row ${index}: parts ${i}, ${j} at 720`);
    }
    await shot(page, "list-w720");
    await page.setViewportSize({ width: 1180, height: 790 });

    // Start: the card goes, the line says which file is being read; one at a time.
    await card.locator(".nt-batch-foot .nt-pri").click();
    await card.waitFor({ state: "detached" });
    const line = page.locator(".nt-tidy[data-kind^=batch]");
    await line.waitFor();
    await until(() => runs.length === 1, "the first file started");
    assert.match(await line.innerText(), words.running);
    // The queue, file by file: what each is called and where it stands.
    await line.getByRole("button", { name: words.each }).click();
    const queued = line.locator(".nt-queue-items li");
    await until(async () => (await queued.count()) === 3, "three files in the queue");
    assert.deepEqual(await queued.locator(".nt-queue-state").allInnerTexts(), words.states);
    await shot(page, "running");
    await until(() => !attachments().includes("L07-Scan.pdf") && !attachments().includes("Midterm review.pptx"), "the files left out went to the trash");
    for (let n = 1; n <= 3; n++) {
      await until(() => runs.length === n && gates.length === n, `file ${n} is being read`);
      assert.equal(runs.length, n, "never two at a time");
      gates[n - 1]();
    }
    await until(async () => (await line.getAttribute("data-kind")) === "batch-done", "the batch is done");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.done);
    assert.match(runs[0], /^Explain the file .* on the page \[\[ML\//);
    assert.match(runs[1], /^Tidy the page \[\[ML\/L3 Linear regression\]\] of the user's notes with the file/);
    // The pages, in the list's order under the course, the user's lecture among them.
    const under = listPages(home.world).filter((one) => one.parent === "ML").sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)).map((one) => one.title);
    assert.deepEqual(under, ["Intro", "L3 Linear regression", "L04 Logistic"]);
    assert.match(readFileSync(join(root, "ML", "L3 Linear regression.md"), "utf8"), /- least squares: smallest sum of squared errors\n/);
    await shot(page, "done");

    // A page it made says where it came from.
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent("ML/Intro")}`);
    const made = page.locator(".nt-tidy");
    await until(async () => words.made.test(await made.innerText().catch(() => "")), "the made page says where it came from");
    await shot(page, "made");
    // Nothing of the user's on it: no "only mine" switch or line counts, but where it came from, and explaining it
    // again the way the user explains things now.
    const explained = page.locator(".nt-explained");
    assert.match(await explained.innerText(), words.explainedFrom);
    assert.equal(await page.locator(".nt-study .nt-switch").count(), 0);
    await explained.getByRole("button", { name: words.again }).click();
    await until(() => runs.length === 4 && gates.length === 4, "explained again");
    assert.match(runs[3], /^Explain the file Attachments\/L01-Intro\.pdf/);
    gates[3]();
    await until(async () => words.made.test(await made.innerText().catch(() => "")), "explained again, and says so");
    await page.goto(base + "/#p=note.list&item=ML");
    await line.waitFor();

    // A phone: the line fits, words apart from buttons.
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: true });
    phone.setDefaultTimeout(8000);
    await phone.goto(base + "/#p=note.list&item=ML");
    const phoneLine = phone.locator(".nt-tidy[data-kind^=batch]");
    await phoneLine.waitFor();
    assert.ok(apart(await phoneLine.locator(".nt-tidy-said").boundingBox(), await phoneLine.locator(".nt-tidy-acts").boundingBox()), "the line's words and buttons on a phone");
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "nothing is wider than the phone");
    await shot(phone, "phone-done");
    // Undo the unchanged generation and the merge. The separately re-explained page is kept.
    await line.locator(".nt-btn", { hasText: locale === "zh" ? "撤回这一批" : "Undo the batch" }).click();
    const conflict = locale === "zh" ? /有 1 项无法撤回/ : /Undo incomplete\. Kept 1\./;
    await until(async () => conflict.test(await line.locator(".nt-tidy-said").innerText()), "partial undo is explained");
    assert.deepEqual(readdirSync(join(root, "ML")).sort(), ["Intro.md", "L3 Linear regression.md"]);
    assert.match(readFileSync(join(root, "ML", "Intro.md"), "utf8"), /with an index/);
    assert.equal(readFileSync(join(root, "ML", "L3 Linear regression.md"), "utf8"), "- least squares: smallest sum of squared errors\n");
    assert.deepEqual(attachments(), ["L01-Intro.pdf", "L03-Linear.pdf", "L04-Logistic.pdf"]);
    await phoneLine.locator(".nt-tidy-said").filter({ hasText: conflict }).waitFor();
    assert.ok(apart(await phoneLine.locator(".nt-tidy-said").boundingBox(), await phoneLine.locator(".nt-tidy-acts").boundingBox()), "the undo result and buttons fit on a phone");
    await shot(phone, "phone-undo");
    await phone.close();

    // "Import": a CSV and a web page, to the top level. The page is kept as a text file; the CSV is read here.
    await page.goto(base + "/#p=note.list");
    await page.locator(".nt-recent-head, .nt-recent").first().waitFor();
    await page.locator("button", { hasText: locale === "zh" ? "导入" : "Import" }).first().click();
    const imp = page.locator(".nt-import");
    await imp.waitFor();
    await imp.locator("input[type=file]").setInputFiles({ name: "grades.csv", mimeType: "text/csv", buffer: Buffer.from(["id,class,maths", ...Array.from({ length: 40 }, (_, i) => `${i + 1},${(i % 3) + 1},${50 + i}`)].join("\n")) });
    await imp.locator("textarea").fill("https://example.com/what-is-rag");
    assert.equal(await imp.locator(".nt-import-where").innerText(), words.top);
    // Where they go has a search: words of a page's name (or the pages above it) find it, Enter takes it.
    const where = imp.locator(".nt-import-where");
    await where.click();
    const search = page.locator(".choice-menu .choice-search");
    await search.waitFor();
    assert.ok(await search.evaluate((input) => document.activeElement === input), "the cursor is in the search");
    assert.equal(await search.getAttribute("role"), "combobox");
    assert.equal(await search.evaluate((input) => input.closest('[role="listbox"]')), null);
    await page.keyboard.press("Tab");
    assert.ok(await imp.locator(".nt-batch-foot button").first().evaluate((button) => button === document.activeElement), "Tab advances to the next control");
    assert.equal(await search.count(), 0);
    await where.click();
    await search.waitFor();
    await page.keyboard.press("Shift+Tab");
    assert.ok(await imp.locator("textarea").evaluate((input) => input === document.activeElement), "Shift+Tab goes to the previous control");
    await where.click();
    await search.waitFor();
    await page.keyboard.type("linear ml");
    assert.deepEqual(await page.locator(".choice-menu .choice-option").allInnerTexts(), ["ML / L3 Linear regression"]);
    await shot(page, "import-search");
    await page.keyboard.press("Enter");
    assert.equal(await where.innerText(), "ML / L3 Linear regression");
    assert.ok(await where.evaluate((button) => document.activeElement === button), "the cursor is back on the picker");
    // Nothing found says so; letters typed on the closed picker start a search; back to the top level.
    await page.keyboard.type("zz");
    await page.locator(".choice-menu .choice-none").waitFor();
    assert.equal(await page.locator(".choice-menu .choice-option").count(), 0);
    await page.keyboard.press("Escape");
    assert.ok(await where.evaluate((button) => document.activeElement === button), "Escape restores focus to the picker");
    await page.setViewportSize({ width: 390, height: 800 });
    await where.click();
    await search.waitFor();
    const popup = await page.locator(".choice-menu").boundingBox();
    assert.ok(popup && popup.x >= 0 && popup.x + popup.width <= 390, "the search stays inside the narrow window");
    const firstOption = await page.locator(".choice-option").first().boundingBox();
    assert.ok(apart(await search.boundingBox(), firstOption), "the search and the options do not overlap");
    await shot(page, "phone-import-search");
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1180, height: 790 });
    await where.click();
    await page.keyboard.type(words.top.slice(0, 3));
    await page.keyboard.press("Enter");
    assert.equal(await where.innerText(), words.top);
    await shot(page, "import");
    await imp.locator(".nt-pri").click();
    await card.waitFor();
    await until(async () => (await card.locator(".nt-batch-row").count()) === 2 && !(await card.locator(".nt-slide-note").innerText()).match(/\d+ \/ \d+|of \d/), "both are in");
    assert.match(await card.locator(".nt-batch-row").nth(0).innerText(), words.rows);
    assert.match(await card.locator(".nt-batch-row").nth(1).innerText(), new RegExp(words.web));
    assert.equal(await card.locator(".nt-batch-row").nth(1).locator(".nt-batch-name").inputValue(), "What is RAG");
    assert.ok(attachments().includes("What is RAG.txt"), "the page is kept as a text file");
    await card.locator(".nt-batch-foot .nt-pri").click();
    // Three runs for the lectures, one explaining Intro again: these are the fifth and sixth.
    await until(() => runs.length === 5 && gates.length === 5, "the first of the two started");
    gates[4](); await until(() => gates.length === 6, "the second started"); gates[5]();
    await until(() => listPages(home.world).some((one) => one.title === "What is RAG" && one.parent === null), "the web page's page is at the top");
    assert.match(runs[4], /a table of 40 rows and 3 columns/);
    await shot(page, "imported");
  });
}
