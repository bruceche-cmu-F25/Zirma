/** Run after npm run build:ui, with Chrome installed: node --test packages/ui/e2e/allow-less.e2e.mjs
 * Zirma asks less and stays out of the way (docs/design/engine-seam.md §3.1.2):
 * - a run that points at a page (show_view) leaves a link under its reply and the page the user is on stays; the
 *   link opens it;
 * - reading a folder offers 「这次对话都允许」, a connector's tool 「以后都允许」, and the next call does not ask;
 * - Settings → Connectors lists the always-allowed tool under its connector, to take back.
 * In both languages, the settings at a phone's width, with no text on top of other text.
 * (ZIRMA_UI_DIR=<dir> for another build; SHOTS=<dir> to keep screenshots.) */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fileStore, listFolderGrants, listToolGrants, updateSettings } from "@zirma/core";
import { McpConnectors } from "@zirma/engine-pi";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { createHttpServer, openHome } from "@zirma/server";
import { chrome } from "./browser.mjs";

const shots = process.env.SHOTS?.replace(/\/$/, "");
const overlaps = (page, selector) => page.evaluate((selector) => {
  const boxes = [...document.querySelectorAll(selector)].map((el) => [el, el.getBoundingClientRect()]).filter(([, box]) => box.width && box.height);
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [ea, a] = boxes[i], [eb, b] = boxes[j];
    if (ea.contains(eb) || eb.contains(ea)) continue;
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push(`${ea.className || ea.tagName} × ${eb.className || eb.tagName}`);
  }
  return hits;
}, selector);

/** A folder nobody has, outside the temporary ones and the home folder: reading it asks. */
const PLAN = "/Volumes/zirma-e2e-nowhere/plans/plan.md";

for (const locale of ["zh", "en"]) {
  test(`asking less, and no page switch (${locale})`, { timeout: 60_000 }, async (t) => {
    const zh = locale === "zh";
    const browser = await chrome(t);
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-allow-less-test-"));
    mkdirSync(join(dataDir, "Notes"));
    let turn = 0;
    const engine = {
      async submit(request, signal) {
        turn += 1;
        if (turn === 1) {
          await request.tools.find((tool) => tool.name === "show_view").execute({ view: "todo.list" }, signal);
          return { reply: zh ? "今天有两件待办。" : "Two todos today." };
        }
        const first = await request.external.before({ kind: "look", how: "read", path: PLAN, name: "read" });
        const second = await request.external.before({ kind: "look", how: "read", path: PLAN.replace("plan.md", "notes.md"), name: "read" });
        const save = await request.external.before({ kind: "tool", tool: "save_note", server: "notes", input: { title: "Plan" }, name: "mcp__notes__save_note" });
        const again = await request.external.before({ kind: "tool", tool: "save_note", server: "notes", input: { title: "Plan 2" }, name: "mcp__notes__save_note" });
        for (const step of [first, second, save, again]) if (step.go) request.external.after(step.step, { ok: true });
        return { reply: [first, second, save, again].map((step) => (step.go ? "go" : "no")).join(" ") };
      },
    };
    const home = openHome({ dataDir, modules: [todoModule, createNotesModule({ defaultRoot: join(dataDir, "Notes") })], engine });
    const mcp = new McpConnectors({ dataDir, secrets: fileStore(join(dataDir, "secrets.json")), probe: async () => ({ state: "connected", tools: 4, readOnly: 1 }) });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir, mcp });
    t.after(async () => {
      server.closeAllConnections();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
      mcp.close();
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    await fetch(`${base}/api/connections/mcp`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "notes", url: "https://notes.example.com/mcp" }) });

    const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, locale: zh ? "zh-CN" : "en-US" });
    page.setDefaultTimeout(8000);
    await page.goto(`${base}/#p=note.list`);
    await page.locator("main.page > .ask .ask-form [role=combobox]").waitFor();
    await page.keyboard.press("Meta+.");
    const panel = page.locator(".zirma");
    const composer = panel.locator(".composer textarea");
    await composer.waitFor();
    await page.waitForFunction(() => !document.querySelector(".workspace")?.dataset.moving);

    // 1. The run points at the todo page: a link under the reply, and the notes page stays.
    await composer.fill(zh ? "今天有什么待办" : "What is on today");
    await composer.press("Enter");
    const link = panel.locator(".turn-pages button.link");
    await link.waitFor();
    await panel.locator(".reply-text", { hasText: zh ? "两件待办" : "Two todos" }).waitFor();
    await page.waitForTimeout(400);
    assert.match(page.url(), /#p=note\.list/, "the page the user is on stays");
    assert.equal(await link.innerText(), zh ? "打开待办" : "Open Todos");
    if (shots) await page.screenshot({ path: `${shots}/allow-link-${locale}.png` });

    // 2. Reading a folder: 「这次对话都允许」; the second file there does not ask.
    await composer.fill(zh ? "读一下我的计划，存一页笔记" : "Read my plan and save a note");
    await composer.press("Enter");
    const card = panel.locator(".request[data-kind=permission]");
    await card.waitFor();
    const folderButton = card.locator(".request-options button", { hasText: zh ? "这次对话都允许" : "Allow in this chat" });
    await folderButton.waitFor();
    assert.equal(await folderButton.getAttribute("title"), zh ? "允许这一次；这次对话里再读 /Volumes/zirma-e2e-nowhere/plans 里的文件不再问" : "Allow this, and read files in /Volumes/zirma-e2e-nowhere/plans without asking for the rest of this chat");
    assert.deepEqual(await overlaps(page, ".zirma .request-options > *"), []);
    if (shots) await page.screenshot({ path: `${shots}/allow-folder-${locale}.png` });
    await folderButton.click();

    // 3. The connector's tool: 「以后都允许」; the second call does not ask.
    const toolButton = panel.locator(".request[data-kind=permission] .request-options button", { hasText: zh ? "以后都允许" : "Always allow" });
    await toolButton.waitFor();
    assert.deepEqual(await overlaps(page, ".zirma .request-options > *"), []);
    if (shots) await page.screenshot({ path: `${shots}/allow-tool-${locale}.png` });
    await toolButton.click();
    await panel.locator(".reply-text", { hasText: "go go go go" }).waitFor();
    assert.equal(turn, 2);
    const conversation = home.world.db.prepare("SELECT conversation_id AS id FROM core_runs ORDER BY created_at DESC LIMIT 1").get().id;
    assert.deepEqual(listFolderGrants(home.world, conversation).map((grant) => grant.folder), ["/Volumes/zirma-e2e-nowhere/plans"]);
    assert.deepEqual(listToolGrants(home.world).map((grant) => `${grant.server}/${grant.tool}`), ["notes/save_note"]);

    // The link opens the page when clicked.
    await link.click();
    await page.waitForFunction(() => location.hash.includes("todo.list"));

    // 4. Settings → Connectors, at a phone's width: the tool is listed under its connector, to take back.
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: zh ? "zh-CN" : "en-US" });
    phone.setDefaultTimeout(8000);
    await phone.goto(`${base}/#p=core.settings`);
    await phone.locator("#set-tab-connectors").click();
    const allowed = phone.locator("#set-pane-connectors .mcp-allowed");
    await allowed.waitFor();
    assert.equal(await allowed.locator(".mcp-allowed-label").innerText(), zh ? "以后都允许" : "Always allowed");
    assert.equal(await allowed.locator(".chip span").innerText(), "save_note");
    assert.match(await phone.locator("#set-pane-connectors .mcp-row .set-note").innerText(), zh ? /2 个要先问/ : /2 ask first/, "four tools, one read-only, one allowed");
    assert.deepEqual(await overlaps(phone, "#set-pane-connectors .set-rows-item > *, #set-pane-connectors .mcp-allowed > *, #set-pane-connectors .mcp-row > *"), []);
    const box = await allowed.boundingBox();
    assert.ok(box && box.x + box.width <= 390, "fits a phone's width");
    if (shots) await phone.screenshot({ path: `${shots}/allow-settings-${locale}.png` });
    await allowed.locator(".web-site-remove").click();
    await allowed.waitFor({ state: "detached" });
    assert.deepEqual(listToolGrants(home.world), [], "taken back");
  });
}
