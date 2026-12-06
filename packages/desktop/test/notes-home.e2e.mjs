/** The notes' home page, Recent (docs/design/notes-interaction.md §4.1): pages grouped by today, this week and
 * earlier, each with a small mark for what is put in it (a PDF, a video, a recording, a picture). Files dropped
 * anywhere on it become pages, one each, with the file in it (a Markdown file is the page itself), and no model is
 * asked: one dropped is opened, several are counted on the bottom line. A file that is neither a picture, a PDF nor something to play is one row in its
 * page: its kind, its name, its size.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule, indexLibrary } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { today: "Today", week: "This week", earlier: "Earlier", kinds: "PDF, Video, Picture", recording: "Recording", drop: "Drop: one new page per file", two: "2 pages brought in" },
  zh: { today: "今天", week: "这周", earlier: "更早", kinds: "PDF, 视频, 图片", recording: "录音", drop: "放下：每个文件新建一页", two: "放进来了 2 页" },
};
const DAY = 86_400_000;

for (const locale of ["en", "zh"]) {
  for (const width of [1180, 320]) {
    test(`Notes (${locale}, ${width}px): Recent by today, this week and earlier, with marks; files dropped become pages`, async (t) => {
      const browser = await chrome(t);
      const { dataDir, serve } = throwawayWorld(t, "notes-home");
      const root = join(dataDir, "Notes");
      const notes = createNotesModule({ defaultRoot: root });
      const { home, base } = await serve({ modules: [notes] });
      const w = WORDS[locale];
      mkdirSync(root, { recursive: true });
      const put = (name, text, ago) => {
        writeFileSync(join(root, `${name}.md`), text);
        const at = new Date(Date.now() - ago);
        utimesSync(join(root, `${name}.md`), at, at);
      };
      put("Lecture", "Slides:\n\n![[L01.pdf]]\n\n![](https://www.youtube.com/watch?v=cQP8WApzIQQ)\n\n![[board.png]]\n", 0);
      put("Talk", "![[talk.m4a]]\n", 3 * DAY);
      put("Plain", "Only words, and a [[link.pdf]] to a file.\n", 40 * DAY);
      indexLibrary(home.world, notes.library(home.world).library);
      updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

      const context = await browser.newContext({ viewport: { width, height: 900 }, locale: locale === "en" ? "en-US" : "zh-CN" });
      await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      await page.goto(`${base}/#p=note.list`);
      const recent = page.locator(".nt-recent");
      await recent.waitFor();

      // Today, this week, earlier: each page under its own.
      const groups = await recent.locator(".nt-day").evaluateAll((all) => all.map((day) => [day.getAttribute("aria-label"), [...day.querySelectorAll(".nt-row-name")].map((name) => name.textContent)]));
      assert.deepEqual(groups, [[w.today, ["Lecture"]], [w.week, ["Talk"]], [w.earlier, ["Plain"]]]);

      // The marks: what is put in each page, by kind; none where there are only words (a link to a file is not one).
      const row = (name) => recent.locator(".nt-row", { has: page.locator(".nt-row-name", { hasText: name }) });
      assert.equal(await row("Lecture").locator(".nt-row-kinds").getAttribute("aria-label"), w.kinds);
      assert.equal(await row("Lecture").locator(".nt-row-kinds svg").count(), 3);
      assert.equal(await row("Talk").locator(".nt-row-kinds").getAttribute("aria-label"), w.recording);
      assert.equal(await row("Plain").locator(".nt-row-kinds").count(), 0);
      // Nothing on a row overlaps: the marks sit between the words and the time.
      const apart = await row("Lecture").evaluate((line) => {
        const boxes = [...line.children].filter((one) => getComputedStyle(one).display !== "none").map((one) => one.getBoundingClientRect());
        return boxes.every((box, i) => i === 0 || boxes[i - 1].right <= box.left + 0.5) && boxes.at(-1).right <= line.getBoundingClientRect().right;
      });
      assert.ok(apart, "the row's parts are side by side");
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-home-${locale}-${width}.png`) });

      /** Files dragged over Recent and dropped, as the Finder hands them over. Answers what was said while they were over it. */
      const drop = async (files, at = ".nt-home") => {
        await page.evaluate(({ files, at }) => {
          const data = new DataTransfer();
          for (const file of files) data.items.add(new File([file.text ?? new Uint8Array(file.size).fill(65)], file.name, { type: file.type }));
          window.testDrag = { data, target: document.querySelector(at) };
          window.testDrag.target.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: data }));
          window.testDrag.target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: data }));
        }, { files, at });
        const shown = await page.locator(".nt-home-drop").textContent();
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-home-${locale}-${width}-over.png`) });
        await page.evaluate(() => window.testDrag.target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: window.testDrag.data })));
        return shown;
      };

      // Several: a page each, counted on the bottom line; Recent stays.
      const said = await drop([{ name: "Budget 2027.xlsx", size: 5000, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }, { name: "Reading list.md", text: "# To read\n\n- MapReduce\n", type: "text/markdown" }], ".nt-row");
      assert.equal(said, w.drop, "while files are over it, it says what a drop does");
      await page.locator(".tell", { hasText: w.two }).waitFor();
      assert.equal(await page.locator(".nt-home-drop").count(), 0);
      const pageText = (name) => readFileSync(join(root, `${name}.md`), "utf8");
      assert.match(pageText("Budget 2027"), /\n!\[\[Budget 2027\.xlsx\]\]\n$/);
      // A Markdown file is a page already: its words are the new page's.
      assert.equal(pageText("Reading list"), "# To read\n\n- MapReduce\n");
      assert.ok(!existsSync(join(root, "Attachments", "Reading list.md")));
      assert.ok(existsSync(join(root, "Attachments", "Budget 2027.xlsx")));
      await row("Budget 2027").waitFor();

      // One: its page opens, the file in it as a row with its kind, name and size.
      await drop([{ name: "Survey.xlsx", size: 3 * 1024 * 1024, type: "" }]);
      await page.waitForFunction(() => decodeURIComponent(location.hash).includes("item=Survey"));
      const file = page.locator(".nt-doc .nt-fileblock");
      await file.waitFor();
      assert.equal(await file.locator(".nt-card-title").textContent(), "Survey.xlsx");
      assert.equal(await file.locator(".nt-file-kind").textContent(), "XLSX");
      await page.waitForFunction(() => document.querySelector(".nt-fileblock .nt-card-sub")?.textContent === "XLSX · 3.0 MB");
      assert.equal(await file.locator("a.nt-pdf-card").getAttribute("target"), "_blank");
      const fits = await file.evaluate((node) => node.getBoundingClientRect().right <= node.closest(".nt-doc").getBoundingClientRect().right + 0.5);
      assert.ok(fits, "the row fits the page");
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `notes-home-${locale}-${width}-file.png`) });
    });
  }
}
