/* Lists and to-dos pasted into a page keep their kind: other apps' bullets and boxes in plain text, a checklist from
 * a document, and items copied from one page of Zirma's to another. Run with Chrome installed and ZIRMA_UI_DIR
 * pointing at a Vite build. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { chrome } from "./browser.mjs";
import { fileURLToPath } from "node:url";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { createHttpServer, openHome } from "@zirma/server";

const shots = process.env.SHOTS;

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): pasted lists and to-dos keep their kind`, async (t) => {
    const browser = await chrome(t);
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-notes-paste-test-"));
    const root = join(dataDir, "Notes");
    const home = openHome({
      dataDir, modules: [createNotesModule({ defaultRoot: root })],
      engine: { submit: async () => assert.fail("Unexpected engine call") },
    });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const create = (title) => fetch(`${base}/api/ops/note.create`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: `seed-${title}`, input: { title, parent: null } }),
    }).then(response => response.json()).then(made => { assert.ok(made.result?.id, JSON.stringify(made)); return made.result.id; });
    const first = await create("Shopping");
    const second = await create("Copied");
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });

    const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, locale });
    page.setDefaultTimeout(5000);
    const open = async (title) => {
      await page.goto(base + `/#p=note.list`);
      await page.locator(".nt-side .nt-node-main", { hasText: title }).first().click();
      await page.waitForFunction((title) => document.querySelector(".nt-title")?.value === title, title);
    };
    const doc = page.locator(".nt-doc");
    const paste = (data) => doc.evaluate((node, data) => {
      const transfer = new DataTransfer();
      for (const [type, value] of Object.entries(data)) transfer.setData(type, value);
      node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    }, data);
    /** The page's items: kind, depth, done, words. */
    const items = () => doc.evaluate((node) => [...node.querySelectorAll(".nt-item")].map((item) => {
      // The words only: buttons drawn in the line (a to-do's "to todos") are not the page's.
      const words = item.querySelector(".nt-item-text").cloneNode(true);
      for (const drawn of words.querySelectorAll("[contenteditable=false]")) drawn.remove();
      return [
        ["bullet", "ordered", "task"].find((kind) => item.classList.contains(`nt-${kind}`)), Number(item.style.getPropertyValue("--depth") || 0),
        item.classList.contains("nt-task") ? item.classList.contains("nt-checked") : null, words.textContent,
      ];
    }));
    const saved = async (id, want) => {
      const file = join(root, `${id}.md`);
      const deadline = Date.now() + 5000;
      let text = "";
      while (Date.now() < deadline) { text = readFileSync(file, "utf8"); if (want.test(text)) return text; await setTimeout(50); }
      return text;
    };

    await open("Shopping");
    await doc.click();
    // Plain text from a notes app: its bullets, a nested one, boxes, and a line after the list that is not in it.
    await paste({ "text/plain": "• 牛奶\n• 水果\n\t◦ 苹果\n☐ 买菜\n☑ 洗衣\n普通一行" });
    await doc.locator(".nt-item", { hasText: "洗衣" }).waitFor();
    assert.deepEqual(await items(), [
      ["bullet", 0, null, "牛奶"], ["bullet", 0, null, "水果"], ["bullet", 1, null, "苹果"], ["task", 0, false, "买菜"], ["task", 0, true, "洗衣"],
    ]);
    assert.equal(await doc.locator("p", { hasText: "普通一行" }).count(), 1, "the line after the list is its own");
    const text = await saved(first, /普通一行/);
    assert.match(text, /^- 牛奶$/m);
    assert.match(text, /^ {2,}- 苹果$|^\t- 苹果$/m);
    assert.match(text, /^- \[ \] 买菜$/m);
    assert.match(text, /^- \[x\] 洗衣$/m);
    assert.match(text, /^普通一行$/m);
    assert.doesNotMatch(text, /[•◦☐☑]/);

    // A checklist from a document (Google Docs marks it with aria-checked).
    await page.keyboard.press("Enter");
    await paste({
      "text/html": '<ul><li role="checkbox" aria-checked="true"><p>交房租</p></li><li role="checkbox" aria-checked="false"><p>订机票</p></li></ul>',
      "text/plain": "交房租\n订机票",
    });
    await doc.locator(".nt-item", { hasText: "订机票" }).waitFor();
    assert.match(await saved(first, /订机票/), /^- \[x\] 交房租\n- \[ \] 订机票$/m);
    if (shots) await page.screenshot({ path: join(shots, `notes-paste-lists-${locale}.png`) });

    // Copied from this page and pasted into another: the items stay items, ticks and depth kept.
    await doc.click();
    await page.keyboard.press("ControlOrMeta+a");
    const copied = await doc.evaluate((node) => {
      const transfer = new DataTransfer();
      node.dispatchEvent(new ClipboardEvent("copy", { clipboardData: transfer, bubbles: true, cancelable: true }));
      return { html: transfer.getData("text/html"), text: transfer.getData("text/plain") };
    });
    assert.ok(copied.html.includes("data-nt-item"), copied.html.slice(0, 200));
    await open("Copied");
    await doc.click();
    await paste({ "text/html": copied.html, "text/plain": copied.text });
    await doc.locator(".nt-item", { hasText: "订机票" }).waitFor();
    const copiedText = await saved(second, /订机票/);
    assert.match(copiedText, /^- 牛奶$/m);
    assert.match(copiedText, /^\s+- 苹果$/m);
    assert.match(copiedText, /^- \[x\] 洗衣$/m);
    assert.match(copiedText, /^- \[ \] 订机票$/m);
  });
}
