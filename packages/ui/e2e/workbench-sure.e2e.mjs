/** Nothing done in a theme is lost or done elsewhere than where it was meant (docs/design/desk.md §17.4), when the home
 * node is slow, a request fails, or the user is quicker than an answer: a page's name still being saved, a file still
 * being read in, a sentence and a to-do that cannot be kept, a folder still being put in its place, a drag given up with
 * Esc, a question not sent yet, a fold made in another window. And where the cursor is once a menu, or a name's field, is
 * gone. A real home node on a throwaway world (goalWorld.mjs). Run with Chrome installed and ZIRMA_UI_DIR pointing at a
 * Vite build. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { goalWorld } from "./goalWorld.mjs";

/** The home node answers `path` only once the test says so; `asked`: how many times it was asked. */
async function slow(page, path) {
  let go;
  const may = new Promise((done) => { go = done; }), state = { asked: 0 };
  await page.route(path, async (route) => { if (route.request().method() !== "POST") return route.continue(); state.asked += 1; await may; await route.continue().catch(() => undefined); });
  return { state, async answer() { go(); await page.unroute(path); } };
}
/** The one with the cursor: its name for those who hear the page. */
const cursor = (page) => page.evaluate(() => { const one = document.activeElement; return one === document.body ? null : one.getAttribute("aria-label") ?? one.textContent.trim(); });

test("Quicker than the home node (en, 1280px): a page renamed and another opened at once; a file let go and another page opened; each is where it was meant, and no word is lost", { concurrency: true }, async (t) => {
  const world = await goalWorld(t, { locale: "en", width: 1280 }), { page, w } = world;
  await world.go();
  await world.press(w.papers);
  await world.shows([`${w.papers}:use`]);
  // The name is on its way while another page is opened, and written on.
  const naming = await slow(page, "**/api/ops/note.move");
  await page.locator(".nt-title").fill("Papers read");
  await world.press(w.loss);
  await world.shows([`${w.loss}:use`]);
  await page.locator(".dk-sheet .ProseMirror").click();
  await page.keyboard.type("written while the name was on its way ");
  await naming.answer();
  await page.keyboard.type("and after");
  await world.becomes(() => world.there(world.inFolder("Papers read")), true, "the page has its new name");
  await world.becomes(() => world.file(world.inFolder(w.loss)).includes("written while the name was on its way and after"), true, "every word is in the page opened since");
  assert.deepEqual(await world.middle(), [`${w.loss}:use`], "and it is still the one open");

  // A file is read in while another page is opened: it does not take that one's place, nor count as a step for ‹.
  const reading = await slow(page, /\/api\/notes\/drop/);
  await world.dropFrom(".dk-sheet", { files: [["Handed out.md", "text/markdown", "Words of the hand-out"]] }, ["dragenter", "dragover"]);
  await page.locator(".dk-zone").first().waitFor();
  await world.dropFrom(".dk-zone", { files: [["Handed out.md", "text/markdown", "Words of the hand-out"]] });
  await world.press(w.symbols);
  await world.shows([`${w.symbols}:use`]);
  assert.ok(reading.state.asked > 0, "the file is on its way");
  await reading.answer();
  await world.becomes(async () => (await world.group("Notes")).some((one) => one.startsWith("Handed out")), true, "it is one of the folder's notes");
  await page.waitForTimeout(300);
  assert.deepEqual(await world.middle(), [`${w.symbols}:use`]);
  assert.deepEqual(world.broke, []);
});

test("What cannot be kept (en, 1180px): the sentence is there to be tried again; a to-do is made once, whatever failed after it", { concurrency: true }, async (t) => {
  const world = await goalWorld(t, { locale: "en", width: 1180 }), { page } = world;
  await world.go();
  await page.locator(".ov-card").first().waitFor();
  await page.route("**/api/ops/goal.update", (route) => route.fulfill({ status: 500, json: { error: "broken" } }));
  await page.locator("button.ov-for").click();
  await page.locator("textarea.ov-for").fill("A sentence I thought about for a while");
  await page.keyboard.press("Enter");
  await page.locator(".tell").first().waitFor();
  assert.equal(await page.locator("textarea.ov-for").inputValue(), "A sentence I thought about for a while", "what was written stays in its place");
  await page.unroute("**/api/ops/goal.update");
  await page.locator("textarea.ov-for").press("Enter");
  await world.becomes(() => page.locator(".ov-head h1").textContent(), "A sentence I thought about for a while");

  const named = async () => (await (await fetch(`${world.base}/api/state`)).json()).modules.todo.todos.filter((one) => one.title === "Hand it in").length;
  await page.route("**/api/ops/goal.attach", (route) => route.fulfill({ status: 500, json: { error: "broken" } }));
  const field = page.locator(".ov-todo-add input");
  await field.fill("Hand it in");
  await field.press("Enter");
  await world.becomes(named, 1);
  await world.becomes(() => field.inputValue(), "Hand it in", "it is not on the theme yet: the words stay");
  await page.unroute("**/api/ops/goal.attach");
  await field.press("Enter");
  await world.becomes(async () => { const { mine } = (await (await fetch(`${world.base}/api/queries/goal.hands`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: { id: world.goal } }) })).json()).result; return mine.filter((one) => one.title === "Hand it in").length; }, 1);
  assert.equal(await named(), 1, "one to-do, not two");
  // The same words once more are another to-do.
  await world.becomes(() => field.inputValue(), "");
  await field.fill("Hand it in");
  await field.press("Enter");
  await world.becomes(named, 2);
  assert.deepEqual(world.broke, []);
});

test("The shelf (en, 1280px): a folder let go and another opened before it has settled is kept in its place; a drag given up with Esc does nothing, and the next press opens", { concurrency: true }, async (t) => {
  const world = await goalWorld(t, { locale: "en", width: 1280 }), { page, op, w } = world;
  for (const name of ["Alpha", "Beta"]) await op("goal.create", { name });
  const order = async () => (await (await fetch(`${world.base}/api/state`)).json()).modules.goal.goals.map((one) => one.name);
  const drawn = () => page.locator(".gl-folder .gl-folder-name").allTextContents();
  const folder = (name) => page.locator(".gl-folder").filter({ has: page.locator(".gl-folder-name", { hasText: new RegExp(`^${name}$`) }) }).locator(".gl-f-open");
  await page.goto(`${world.base}/#p=goal.home`);
  await folder("Beta").waitFor();
  assert.deepEqual(await drawn(), await order());
  const [first] = await order();
  const hold = async (from, to) => {
    const start = await folder(from).boundingBox(), end = await folder(to).boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2 + 12, start.y + start.height / 2 + 4, { steps: 3 });
    await page.mouse.move(end.x + 8, end.y + end.height / 2, { steps: 10 });
  };
  await hold("Beta", first);
  // Pressed at once, while what was let go still glides to its place.
  await page.mouse.up();
  await page.waitForTimeout(40);
  await folder("Alpha").evaluate((one) => one.click());
  await page.locator(".ov-head h1, .ov-head .ov-for").first().waitFor();
  await world.becomes(async () => (await order())[0], "Beta", "put in its place though the shelf was left at once");

  await page.locator(".gl-back").click();
  await folder("Alpha").waitFor();
  await world.becomes(async () => (await drawn())[0], "Beta");
  const before = await order();
  await hold(w.name, "Beta");
  await page.keyboard.press("Escape");
  // Let go long after, over the very folder it was taken from: that is still the end of the drag, not a press.
  const home = await folder(w.name).boundingBox();
  await page.waitForTimeout(300);
  await page.mouse.move(home.x + home.width / 2, home.y + home.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.deepEqual([await order(), await page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item"))], [before, null], "given up: nothing moved, nothing opened");
  await folder(w.name).click();
  await world.becomes(world.item, world.goal, "and the next press is a press");
  assert.deepEqual(world.broke, []);
});

test("What is kept in the window (zh, 1280px): words in the ask bar stay from one page to another and on the overview; a fold made in another window is not undone", { concurrency: true }, async (t) => {
  const world = await goalWorld(t, { locale: "zh", width: 1280 }), { page, w, context } = world;
  await world.go();
  await world.press(w.papers);
  // The page is open and has the bar at its foot: the one under the overview is another field, gone in a moment.
  await page.locator(".ask-host textarea").waitFor();
  const bar = page.locator(".ask textarea").first();
  await bar.fill("问到一半");
  await world.becomes(() => bar.inputValue(), "问到一半", "written");
  for (const next of [w.loss, w.overview, w.papers]) {
    await world.press(next);
    await world.becomes(() => bar.inputValue(), "问到一半", next);
  }

  // Another window folds one group, this one then the other: both are folded, and so after a reload.
  context.removeAllListeners("page");
  const other = await context.newPage();
  await other.goto(`${world.base}/#p=goal.home&item=${world.goal}`);
  const fold = (tab, label) => tab.locator(`.gl-group[aria-label="${label}"] .gl-group-fold`);
  await fold(other, w.notes).click();
  await fold(page, w.linksIn).click();
  await page.reload();
  await fold(page, w.notes).waitFor();
  const folded = () => Promise.all([w.notes, w.linksIn].map((label) => fold(page, label).getAttribute("aria-expanded")));
  await world.becomes(folded, ["false", "false"]);
  assert.deepEqual(world.broke, []);
});

test("By the keyboard (en, 1280px): once a row's menu, a name's field or the search is gone, the cursor is back where it was", { concurrency: true }, async (t) => {
  const world = await goalWorld(t, { locale: "en", width: 1280 }), { page, w, row } = world;
  await world.go();
  await row(w.papers).waitFor();
  const more = row(w.papers).locator(".nt-add[aria-haspopup=menu]");
  await row(w.papers).hover();
  await more.focus();
  await page.keyboard.press("Enter");
  await page.locator("[role=menuitem]").first().waitFor();
  // Elsewhere with the pointer: what opened the menu is not drawn any more, so the row itself has the cursor.
  await page.mouse.move(900, 400);
  await page.keyboard.press("Escape");
  await world.becomes(async () => [w.papers, await more.getAttribute("aria-label")].includes(await cursor(page)), true, "after the menu");
  await row(w.papers).hover();
  await more.click();
  await page.locator("[role=menuitem]", { hasText: "Rename" }).click();
  await page.locator(".nt-node-rename").waitFor();
  await page.mouse.move(900, 400);
  await page.keyboard.press("Escape");
  await world.becomes(() => cursor(page), w.papers, "after the name");
  await page.locator("button.ov-for").click();
  await page.keyboard.press("Escape");
  await world.becomes(async () => (await cursor(page)) !== null, true, "after the sentence");

  await row(w.loss).locator(".nt-node-main").focus();
  await page.keyboard.press("Meta+k");
  const search = page.locator(".gl-find input");
  await search.waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await search.waitFor({ state: "detached" });
  await world.becomes(() => cursor(page), w.loss, "after the search");
  assert.deepEqual(world.broke, []);
});
