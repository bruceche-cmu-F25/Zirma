/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/reset-on-change.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). State that belongs to one thing is reset
 * when the thing changes, in the same frame (packages/ui/src/changed.ts): the palette's chosen row when the words
 * change, a todo card's title when the todo is renamed elsewhere, the area a new todo goes into when the filter
 * changes (and not when the todo list merely comes in again). The goals and notices pages draw without an error. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createNotesModule } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { createHttpServer, openHome } from "@zirma/server";

const WORDS = {
  en: { todo: "Pump the bike tyres", renamed: "Pump the bike tyres and oil the chain", other: "Return the library book", area: "Errands" },
  zh: { todo: "给自行车打气", renamed: "给自行车打气，顺便上油", other: "还图书馆的书", area: "杂事" },
};

for (const locale of ["en", "zh"]) {
  test(`Reset on change (${locale}): palette row, todo card title, new todo's area; goals and notices draw`, async (t) => {
    const words = WORDS[locale];
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-reset-test-"));
    const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
    const home = openHome({ dataDir, modules: [todoModule, notes, createGoalsModule({ notes })], engine: { submit: async () => assert.fail("Unexpected engine call") } });
    const uiDir = process.env.ZIRMA_UI_DIR ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    const server = createHttpServer(home, { port: 0, uiDir });
    t.after(async () => {
      server.closeAllConnections();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
      home.close();
      rmSync(dataDir, { recursive: true, force: true });
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    let n = 0;
    const post = async (path, body) => (await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: `seed-${++n}`, ...body }) })).json();
    const op = async (name, input) => {
      const answer = (await post(`/api/ops/${name}`, { input })).result;
      assert.ok(answer && !answer.error, `${name}: ${JSON.stringify(answer)}`);
      return answer;
    };
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const area = (await post("/api/areas", { name: words.area, k: "green" }));
    const areaId = area.id ?? area.area?.id ?? area.areas?.find((one) => one.name === words.area)?.id;
    assert.ok(areaId, `the area was made: ${JSON.stringify(area)}`);
    const todo = await op("todo.add", { title: words.todo, area: areaId });
    await op("todo.add", { title: words.other });
    await op("goal.create", { sentence: "Learn to sail", name: "Learn to sail" });
    await op("goal.create", { sentence: "Run a half marathon", name: "Run a half marathon" });
    const shots = process.env.SHOTS;

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(message.text()); });
    const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `reset-${locale}-${name}.png`) }); };

    // The palette: the chosen row goes back to the first one as the words change.
    await page.goto(base + "/#p=todo.list");
    await page.locator("li.todo", { hasText: words.todo }).waitFor();
    await page.keyboard.press("ControlOrMeta+k");
    const field = page.locator(".pal input");
    await field.waitFor();
    await field.fill(locale === "en" ? "o" : "书");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    assert.notEqual(await page.locator(".pal [aria-selected=true]").getAttribute("id"), "pal-0", "arrows move the chosen row");
    await page.keyboard.type(locale === "en" ? "d" : "的");
    assert.equal(await page.locator(".pal [aria-selected=true]").getAttribute("id"), "pal-0", "new words: the first row again");
    await page.keyboard.press("Escape");

    // The todo card: renamed elsewhere while it is open, its title follows.
    await page.locator("li.todo", { hasText: words.todo }).click();
    const title = page.locator(".todo-card-title");
    assert.equal(await title.inputValue(), words.todo);
    await op("todo.update", { id: todo.id ?? todo.todo?.id, patch: { title: words.renamed } });
    await page.waitForFunction((want) => document.querySelector(".todo-card-title")?.value === want, words.renamed);
    await page.waitForTimeout(400);
    await shot("card");
    await page.keyboard.press("Escape");
    await page.locator(".todo-card").waitFor({ state: "detached" });

    // A new todo goes into the area being looked at; the list coming in again does not take it back.
    await page.locator("button.chip", { hasText: words.area }).click();
    await page.getByText(words.area, { exact: true }).last().waitFor();
    const areaShown = async () => page.evaluate((name) => [...document.querySelectorAll("[data-set], .pill")].some((one) => one.textContent?.trim() === name), words.area);
    assert.ok(await areaShown(), "the add bar takes the filter's area");
    await op("todo.add", { title: "x", area: areaId });
    await page.locator("li.todo", { hasText: /^x/ }).first().waitFor();
    assert.ok(await areaShown(), "still the filter's area after the list came in again");
    await page.locator("button.chip").first().click();
    await shot("todos");

    // Narrow: the same page, nothing on top of anything else (looked at in the screenshots).
    await page.setViewportSize({ width: 420, height: 790 });
    await page.waitForTimeout(200);
    await shot("todos-420");

    // Goals and notices draw.
    await page.setViewportSize({ width: 1180, height: 790 });
    await page.goto(base + "/#p=goal.home");
    await page.getByText("Learn to sail").first().waitFor();
    await page.getByText("Learn to sail").first().click();
    await page.waitForTimeout(300);
    await page.getByText("Run a half marathon").first().click().catch(() => {});
    await page.waitForTimeout(300);
    await shot("goals");
    await page.goto(base + "/#p=core.inbox");
    await page.waitForTimeout(500);
    await shot("inbox");

    assert.deepEqual(errors, [], "no errors on any page");
  });
}
