/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/notes-study.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). docs/design/notes-study.md 3 (S2):
 * a PDF put in a page of the user's own notes is read at once and offered to tidy the page with; a press merges it in,
 * the user's lines word for word, the file's lines drawn apart with their page, which opens in a card; "only mine"
 * folds them away; it can be taken back; a merge that changed a line of theirs waits for their look. The PDF is real
 * (made here) and read by the app's own reader; the model is a stand-in that hands in a fixed page. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary, tidyStates } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";
import { readPdfPages } from "../../server/src/pdf.ts";

const FILE = "Lecture 20 slides.pdf";
const MINE = ["找一条线把两类分开，要离两边最远", "margin = 2/||w||  ??为什么是这个", "RBF 核的 γ 越大越平滑", "作业 6 下周三交"];
const SLIDES = [["Lecture 20: Support Vector Machines"], ["The margin", "Distance to the hyperplane is |w.x+b| / ||w||."], ["Kernels", "A larger gamma bends the boundary."]];
/** What the stand-in hands in: the user's four lines word for word, the file's lines with their pages. */
const merged = (path, change = (text) => text) => change([
  `![[${FILE}]]`, "", "## Margin", "",
  `- ${MINE[0]}`, `- ${MINE[1]}`, `  - Distance to the hyperplane is |w.x+b| / ||w|| [[${path}#page=2|p.2]]`,
  "", "## Kernels", "",
  `- ${MINE[2]}`, `  - 对不上：A larger gamma bends the boundary [[${path}#page=3|p.3]]`, `- ${MINE[3]}`, "",
].join("\n"));

const WORDS = {
  en: {
    offer: /^Added “Lecture 20 slides\.pdf” · 3 pages$/, button: "Tidy this page with it", sends: /sends the page and the file's text/, running: /reading the file/, explain: "Explain it", explainNew: "Explain it on a page of its own", explainRules: "How to explain", explaining: /explaining “Lecture 20 slides( \d)?\.pdf”/,
    done: /tidied this page with “Lecture 20 slides\.pdf” · all 4 of your lines are here$/, altered: /changed 1 of your lines/, slide: /Lecture 20 slides\.pdf · page 2/, counts: /4 lines yours · 2 from files/,
  },
  zh: {
    offer: /^加了《Lecture 20 slides\.pdf》· 3 页$/, button: "用它重新整理这一页", sends: /发给你选的模型/, running: /在读材料/, explain: "讲解它", explainNew: "讲解它（另起一页）", explainRules: "讲解的写法", explaining: /在讲解《Lecture 20 slides( \d)?\.pdf》/,
    done: /用《Lecture 20 slides\.pdf》整理了这一页 · 你的 4 行都在$/, altered: /改了你的 1 行/, slide: /Lecture 20 slides\.pdf · 第 2 页/, counts: /你的 4 行 · 材料的 2 行/,
  },
};

/** A real PDF, one page per entry, each line of a page under the one before (Helvetica, ASCII). */
function pdfOf(pages) {
  const objects = [];
  const add = (object) => { objects.push(object); return objects.length; };
  const catalog = add(""), tree = add(""), font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids = pages.map((lines) => {
    const stream = `BT /F1 12 Tf 15 TL 30 560 Td ${lines.map((line) => `(${line.replace(/[\\()]/g, "\\$&")}) Tj T*`).join(" ")} ET`;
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

/** No two of these boxes share any room. */
const apart = (a, b) => !a || !b || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

/** ⌘V of a file into the page's words, at the end of them. */
const pasteFile = async (page, name, bytes) => {
  await page.locator(".nt-doc").click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.evaluate(({ name, data }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: "application/pdf" }));
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, { name, data: bytes.toString("base64") });
};

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): slides put in a lecture's page are merged in on a press, the user's lines kept word for word`, async (t) => {
    const words = WORDS[locale];
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-study-test-"));
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root, readPdf: readPdfPages });
    /** The stand-in model: it reads the file it was given, then hands in the merged page; a tidying waits until the
     * test lets it go on. The second time it changes a line of the user's. */
    const tidyings = [];
    let release = () => {};
    const home = openHome({ dataDir, modules: [notes], engine: { submit: async (request) => {
      const tidy = request.tools.find((tool) => tool.name === "note_tidy");
      if (!tidy) return { reply: "" };
      tidyings.push(request);
      const path = /with the file (.+?) \(a PDF/.exec(request.goal)?.[1];
      const read = await request.tools.find((tool) => tool.name === "note_material_read").execute({ pages: "2-3" }, new AbortController().signal);
      assert.match(read, /\[p\.2\]\nThe margin/);
      await new Promise((resolve) => { release = resolve; });
      const text = merged(path, tidyings.length === 2 ? (all) => all.replace(MINE[2], "RBF 核的 γ 越大越弯") : undefined);
      return { reply: await tidy.execute({ text }, new AbortController().signal) };
    } } });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      release();
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    let n = 0;
    const op = async (name, input) => (await (await fetch(`${base}/api/ops/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `seed-${++n}`, input }) })).json()).result;
    await op("note.create", { title: "ML" });
    await op("note.create", { parent: "ML", title: "L20" });
    // The lecture's page, as the student wrote it in class.
    writeFileSync(join(root, "ML", "L20.md"), MINE.map((line) => `- ${line}`).join("\n") + "\n");
    indexLibrary(home.world, notes.library(home.world).library);
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const file = () => readFileSync(join(root, "ML", "L20.md"), "utf8");
    const shots = process.env.SHOTS;
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `notes-study-${locale}-${name}.png`) }); };
    const until = async (check, message) => {
      const end = Date.now() + 6000;
      while (Date.now() < end) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 40)); }
      assert.fail(`${message} (${JSON.stringify(tidyStates(home.world))})`);
    };

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(6000);
    await page.goto(base + "/#p=note.list&item=ML%2FL20");
    const doc = page.locator(".nt-doc");
    await doc.getByText(MINE[0], { exact: true }).waitFor();
    const line = page.locator(".nt-tidy");

    // The slides pasted into the page: kept in the attachments, read at once; the line offers to tidy with them.
    // Nothing goes to the model before the press.
    await pasteFile(page, FILE, pdfOf(SLIDES));
    await line.waitFor();
    assert.equal(await line.getAttribute("data-kind"), "offer");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.offer);
    assert.equal(await line.locator(".nt-pri").innerText(), words.button);
    // A page with the user's words: the file can be merged in, or explained on a page of its own instead.
    assert.ok(await line.getByRole("button", { name: words.explainNew }).isVisible());
    assert.match(await line.locator(".nt-tidy-under").innerText(), words.sends);
    await until(() => file().includes(`![[${FILE}]]`), "the file is in the page");
    assert.equal(tidyings.length, 0);
    await shot(page, "offer");

    // The press: the run is told the file and reads it; the line says it is reading.
    await line.locator(".nt-pri").click();
    await until(() => tidyings.length === 1, "a tidying started");
    assert.match(tidyings[0].goal, /Every line of the user's stays word for word/);
    await until(async () => (await line.getAttribute("data-kind")) === "running", "the line says it is working");
    assert.match(await line.innerText(), words.running);
    release();
    await until(async () => (await line.getAttribute("data-kind").catch(() => null)) === "done", "done");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.done);
    for (const mine of MINE) assert.ok(file().includes(`- ${mine}\n`), `"${mine}" is still in the file as it was`);

    // The file's lines are drawn apart, one of them as disagreeing; each has its page.
    await until(async () => (await page.locator(".nt-from").count()) === 2, "two lines from the file");
    assert.equal(await page.locator(".nt-from-warn").count(), 1);
    assert.deepEqual(await page.locator(".nt-pn").allInnerTexts(), ["p.2", "p.3"]);
    assert.match(await page.locator(".nt-study").innerText(), words.counts);
    await shot(page, "done");

    // A page's p.2 opens that page's words in a card over the blurred page.
    await page.locator(".nt-pn").first().click();
    const card = page.locator(".nt-slide");
    await card.waitFor();
    assert.match(await card.locator(".nt-slide-head b").innerText(), words.slide);
    assert.match(await card.locator(".nt-slide-text").innerText(), /Distance to the hyperplane/);
    assert.match(await card.locator(".nt-slide-foot a").getAttribute("href"), /#page=2$/);
    await page.waitForTimeout(400);
    await shot(page, "slide");
    await page.keyboard.press("Escape");
    await card.waitFor({ state: "detached" });

    // Only mine: the file's lines fold away, the user's stay.
    await page.locator(".nt-switch").click();
    await until(async () => (await page.locator(".nt-from").evaluateAll((all) => all.filter((one) => one.offsetParent).length)) === 0, "the file's lines are folded away");
    await doc.getByText(MINE[3], { exact: true }).waitFor();
    await shot(page, "only-mine");
    await page.locator(".nt-switch").click();

    // At a narrow width the bar, the line and the page's lines keep their own room.
    await page.setViewportSize({ width: 720, height: 700 });
    const [bar, top] = [await page.locator(".nt-study").boundingBox(), await line.boundingBox()];
    assert.ok(apart(bar, top), "the bar and the line at 720");
    const said = await line.locator(".nt-tidy-said").boundingBox(), acts = await line.locator(".nt-tidy-acts").boundingBox();
    assert.ok(apart(said, acts), "the line's words and its buttons at 720");
    await shot(page, "w720");
    await page.setViewportSize({ width: 1180, height: 790 });

    // Taken back: the page is as it was, with the file in it, and the line offers it again.
    await line.locator(".nt-tidy-acts .nt-btn").nth(1).click();
    await until(() => !file().includes("p.2"), "the merge was taken back");
    for (const mine of MINE) assert.ok(file().includes(`- ${mine}`));

    // The file's own button tidies with it again. This time the stand-in changes a line of the user's: nothing is
    // written, and the line says so and waits.
    await page.locator(".nt-file-tidy").click();
    await until(() => tidyings.length === 2, "the second tidying started");
    release();
    await until(async () => (await line.getAttribute("data-kind").catch(() => null)) === "held", "held");
    assert.match(await line.locator(".nt-tidy-said").innerText(), words.altered);
    assert.ok(file().includes(MINE[2]), "the user's line is as it was");
    await shot(page, "held");

    // A phone: the line, the bar and the card each fit, words apart from buttons.
    await line.locator(".nt-pri").click();
    await until(() => file().includes("p.2"), "put in on the user's yes");
    const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", hasTouch: true });
    phone.setDefaultTimeout(6000);
    await phone.goto(base + "/#p=note.list&item=ML%2FL20");
    await phone.locator(".nt-study").waitFor();
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "nothing is wider than the phone");
    await phone.locator(".nt-pn").first().tap();
    const phoneCard = phone.locator(".nt-slide");
    await phoneCard.waitFor();
    const box = await phoneCard.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, "the card fits the phone");
    assert.ok(apart(await phoneCard.locator(".nt-slide-head b").boundingBox(), await phoneCard.locator(".nt-slide-head button").boundingBox()), "the card's name and its close button");
    await phone.waitForTimeout(400);
    await shot(phone, "phone-slide");

    // A page with nothing of the user's but the file: it is explained, not merged. The line says so, its link opens the
    // way of explaining (not the tidying rules), and while it runs it says it is explaining.
    await op("note.create", { parent: "ML", title: "L21" });
    await page.goto(base + "/#p=note.list&item=ML%2FL21");
    await page.locator(".nt-title").waitFor();
    await pasteFile(page, FILE, pdfOf(SLIDES));
    await until(async () => (await line.getAttribute("data-kind").catch(() => null)) === "offer", "offered");
    assert.equal(await line.locator(".nt-pri").innerText(), words.explain);
    await line.locator(".nt-tidy-under button").click();
    const sheet = page.locator(".nt-sheet");
    assert.equal(await sheet.locator(".nt-history-head b").innerText(), words.explainRules);
    await sheet.locator(".nt-history-head button").click();
    await line.locator(".nt-pri").click();
    await until(async () => (await line.getAttribute("data-kind")) === "running", "explaining");
    assert.match(await line.innerText(), words.explaining);
    await shot(page, "explaining");
    release();
  });
}
