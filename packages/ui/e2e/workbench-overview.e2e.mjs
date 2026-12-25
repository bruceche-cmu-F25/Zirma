/** A theme's overview (docs/design/desk.md §17.1, §17.2): what opening its folder shows first where there is a desk (760px
 * and up). Its icon and the user's sentence, both changed in place; then only what the side does not say: 接着做, a picture
 * for each workbench in the order it is dragged to, renamed and let go from its ···, the archived ones folded; 接下来, the
 * theme's own to-dos, the todo list's own, at most five until unfolded, none waited on, a day past as quiet as any; 手边,
 * the notes and links the user put there, from the ＋, dragged from the side, or from a row's menu. An empty theme draws
 * no more than the names. What cannot be read says so and is tried again.
 * A folder's address opens it even while the page's list of things does not have it yet: one deleted from its card and
 * brought back by the line at the foot. The cover's own components are a phone's alone: workbench-cover.e2e.mjs.
 * In Chinese and English, light and dark, wide, on a tablet and at 760px; no words overlap.
 * A real home node on a throwaway world (goalWorld.mjs). Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite
 * build. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { goalWorld } from "./goalWorld.mjs";

const SAID = {
  zh: {
    on: "接着做", next: "接下来", hand: "手边", archived: "归档过的 1", more: "还有 2 件", add: "添一件", what: "这件事是为了什么？", sentence: "先把推导写明白", rename: "改名", drop: "不留了", dropped: (name) => `不留《${name}》了`, back: "放回来",
    put: "放到手边", take: "从手边拿掉", taken: (name) => `从手边拿掉了《${name}》`, renamed: "再推一遍", todo: "问一下作业的格式", trashed: (name) => `已删除「${name}」`, side: "侧栏",
  },
  en: {
    on: "Pick up", next: "Next", hand: "At hand", archived: "Archived 1", more: "2 more", add: "Add one", what: "What is this for?", sentence: "Get the derivation straight first", rename: "Rename", drop: "Don’t keep", dropped: (name) => `“${name}” is no longer kept`, back: "Bring back",
    put: "Keep at hand", take: "Take off At hand", taken: (name) => `Took “${name}” off At hand`, renamed: "Derive it once more", todo: "Ask about the format", trashed: (name) => `Deleted “${name}”`, side: "Side",
  },
};

for (const [locale, colorScheme] of [["zh", "light"], ["en", "dark"]]) {
  test(`The overview (${locale}, 1440px, ${colorScheme}): the sentence, the pictures, the to-dos and what is at hand; each changed where it is, and taken back`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 1440, colorScheme, shots: "overview" });
    const { page, w, goal, row } = world, said = SAID[locale], { first, second, third } = w.benches;
    const todos = async () => (await (await fetch(`${world.base}/api/state`)).json()).modules.todo.todos;
    // From the folders: its overview, the goal's id alone.
    await page.goto(`${world.base}/#p=goal.home`);
    await page.locator(`.gl-folder[data-id="${goal}"]`).click();
    await page.locator(".ov-card").first().waitFor();
    await world.becomes(world.item, goal);
    assert.equal(await page.locator(".ov-head h1").textContent(), w.sentence);
    assert.deepEqual(await world.top(), [w.name], "the name is said once, in the top bar");
    assert.deepEqual(await page.locator(".ov-h").allTextContents(), [said.on, said.next, said.hand]);
    assert.deepEqual([await world.pictures(), await world.hand()], [[first, second], [w.derive, w.outside, w.links[0]]]);
    assert.deepEqual(await page.locator(".ov-card").first().locator(".ov-thumb > i > span:last-child").allTextContents(), [w.derive, w.outside]);
    // In a small window the two are in the middle and level, however many lines a name takes.
    assert.deepEqual(await page.locator(".ov-thumb").evaluateAll((all) => all.map((one) => {
      const box = one.getBoundingClientRect(), icons = [...one.children].map((half) => half.firstElementChild.getBoundingClientRect().top), feet = [...one.children].map((half) => half.lastElementChild.getBoundingClientRect().bottom);
      return [Math.abs((Math.min(...icons) - box.top) - (box.bottom - Math.max(...feet))) <= 1, Math.max(...icons) - Math.min(...icons) < .5];
    })), [[true, true], [true, true]]);
    assert.deepEqual(await row(w.main).locator("svg").evaluateAll((all) => all.map((one) => one.dataset.icon)), ["zirma"], "the main thread goes by Zirma's own small mark");
    assert.equal(await page.locator(".bw, .nt-doc, .dk-sheet, .ov .read-failed").count(), 0, "no component of the cover, no page of the notes");
    await world.tidy("the overview");
    await world.shot("1-overview");

    // The sentence, written in place: Esc leaves it, Enter keeps it.
    await page.locator("button.ov-for").click();
    await page.locator("textarea.ov-for").fill("x");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".ov-head h1").textContent(), w.sentence);
    await page.locator("button.ov-for").click();
    await page.locator("textarea.ov-for").fill(said.sentence);
    await page.keyboard.press("Enter");
    await world.becomes(() => page.locator(".ov-head h1").textContent(), said.sentence);
    await world.becomes(async () => world.file(world.inFolder(locale === "zh" ? "目标" : "Goal")).includes(said.sentence), true, "in the theme's own page");
    // Its icon, which the top bar has too: chosen twice, for the notes tell of a page changed only once in a while.
    await page.locator(".ov-face").click();
    await page.locator(".gl-icons").waitFor();
    await world.tidy("choosing an icon");
    await page.locator('.gl-icons [aria-label="flask"]').click();
    await world.becomes(() => page.locator(".ov-face .nt-glyph").count(), 1);
    await world.becomes(() => page.locator(".gl-top .topbar-title .nt-glyph").count(), 1);
    // Drawn as told, with nothing else changed that would have it read again.
    const drawn = () => page.locator(".ov-face .nt-glyph").evaluate((one) => one.outerHTML), flask = await drawn();
    await page.waitForTimeout(400);
    await page.locator(".ov-face").click();
    await page.locator('.gl-icons [aria-label="book"]').click();
    await world.becomes(async () => await drawn() !== flask, true, "a second icon, right after the first");
    await page.locator(".ov-face").click();
    await page.locator('.gl-icons [aria-label="flask"]').click();
    await world.becomes(async () => await drawn() === flask, true, "and the first one again");

    // The to-dos: five, then the rest; none that waits on someone. Ticked here, it is ticked in the list, and back.
    assert.deepEqual(await world.todos(), w.todos.slice(0, 5));
    const late = await world.todo(w.todos[0]).locator("small").evaluate((one) => getComputedStyle(one).color), soon = await world.todo(w.todos[1]).locator("small").evaluate((one) => getComputedStyle(one).color);
    assert.equal(late, soon, "a day past is as quiet as one to come");
    await page.locator(".ov-more-line", { hasText: said.more }).click();
    await world.becomes(world.todos, w.todos);
    await world.todo(w.todos[2]).click();
    await world.becomes(world.todos, w.todos.filter((_, n) => n !== 2));
    assert.equal((await todos()).find((one) => one.title === w.todos[2]).done, true);
    await world.told(w.todos[2], true);
    await world.becomes(async () => (await world.todos()).length, 7, "taken back");
    assert.equal((await todos()).find((one) => one.title === w.todos[2]).done, false);
    await page.locator(".ov-todo-add input").fill(said.todo);
    await page.keyboard.press("Enter");
    await world.becomes(async () => (await world.todos()).includes(said.todo), true);
    await world.becomes(async () => (await todos()).some((one) => one.title === said.todo), true, "one of the todo list's");
    assert.equal(await page.locator(".ov-todo-add input").inputValue(), "");
    await world.tidy("all the to-dos");

    // The pictures: another order; renamed in place; let go, and taken back to its place; the archived ones.
    await world.drag(world.picture(second), world.picture(first), [0.1, 0.4]);
    await world.becomes(world.pictures, [second, first]);
    await world.becomes(async () => (await world.benches()).map((one) => one.name), [second, first, third]);
    await world.menu(world.picture(first));
    await world.tidy("a picture's menu");
    await world.choose(said.rename);
    await world.named(said.renamed);
    await world.becomes(world.pictures, [second, said.renamed]);
    await world.menu(world.picture(second));
    await world.choose(said.drop);
    await world.becomes(world.pictures, [said.renamed]);
    assert.ok(world.there(world.inFolder(w.loss)), "only the name goes; what was on it stays");
    await world.told(said.dropped(second), true);
    await world.becomes(world.pictures, [second, said.renamed]);
    await page.locator(".ov-more-line", { hasText: said.archived }).click();
    await world.becomes(world.pictures, [second, said.renamed, third]);
    await world.menu(world.picture(third));
    await world.choose(said.back);
    await world.becomes(async () => (await world.benches()).find((one) => one.name === third).archived, false);
    await world.becomes(() => page.locator(".ov-more-line", { hasText: said.archived }).count(), 0);

    // At hand: from the ＋, a row's menu, and dragged from the side; another order; taken off and taken back.
    await page.locator(".ov-h .nt-ib").click();
    await page.locator(".gl-pick").waitFor();
    await world.tidy("choosing what is at hand");
    await page.locator(".gl-pick-row", { hasText: w.papers }).first().click();
    await page.keyboard.press("Escape");
    await world.becomes(world.hand, [w.derive, w.outside, w.links[0], w.papers]);
    await world.menu(row(w.week));
    await world.choose(said.put);
    await world.becomes(async () => (await world.hand()).at(-1), w.week);
    await world.drag(row(w.links[1]), page.locator(".ov"), [0.5, 0.5], async () => {
      assert.equal(await page.locator(".dk-zone b").textContent(), said.put);
      assert.equal(await page.locator(".dk-zone").evaluate((one) => one.closest("[data-k]").className), "page", "where it can go is not in the folder's colour");
      await world.shot("2-held");
    });
    await world.becomes(async () => (await world.hand()).at(-1), w.links[1]);
    await world.drag(world.tile(w.outside), world.tile(w.derive), [0.1, 0.3]);
    await world.becomes(async () => (await world.hand()).slice(0, 2), [w.outside, w.derive]);
    const before = await world.hand();
    await world.menu(world.tile(w.derive));
    await world.choose(said.take);
    await world.becomes(world.hand, before.filter((one) => one !== w.derive));
    await world.told(said.taken(w.derive), true);
    await world.becomes(world.hand, before);
    await world.becomes(async () => (await world.things()).hand.length, 6);
    // A tile pressed opens it, alone. (A link, here, in the user's own browser.)
    await world.tile(w.links[0]).locator(".ov-hand-main").click();
    await world.becomes(async () => world.opened.length, 1);
    await world.tile(w.derive).locator(".ov-hand-main").click();
    await world.shows([`${w.derive}:use`]);
    assert.deepEqual(world.broke, []);
  });
}

test("A theme just made (en): two names and a line to write on, a link pasted at the side, a first to-do", { concurrency: true }, async (t) => {
  const world = await goalWorld(t, { locale: "en", width: 1440, shots: "overview" });
  const { page, w } = world, said = SAID.en;
  const other = (await world.op("goal.create", { name: "Running" })).id;
  await world.go(other);
  await page.locator(".ov-for[data-none]", { hasText: said.what }).waitFor();
  await page.locator(".ov-todo-add").waitFor();
  assert.deepEqual(await page.locator(".ov-h").allTextContents(), [said.next, said.hand], "nothing is drawn for what it does not have");
  assert.deepEqual([await world.group(w.notes), await world.group(w.linksIn), await page.locator(".ov-more-line, .ov-hand, .ov-card").count()], [[], [], 0]);
  await world.tidy("an overview just made");
  await world.shot("3-new");
  await page.locator(`.gl-group[aria-label="${w.linksIn}"] .gl-group-h .nt-ib`).click();
  await page.locator(".gl-pick input").first().fill("https://plans.example.org/weekly");
  await page.keyboard.press("Enter");
  await world.becomes(() => world.group(w.linksIn), ["plans.example.org"]);
  await page.locator(".ov-todo-add input").fill("Run twice this week");
  await page.keyboard.press("Enter");
  await world.becomes(world.todos, ["Run twice this week"]);
  assert.deepEqual(world.broke, []);
});

test("Lists that cannot be read (zh): said where they would stand, the rest of the overview as it is, and tried again", { concurrency: true }, async (t) => {
  const world = await goalWorld(t, { locale: "zh", width: 1280, shots: "overview" });
  const { page, w } = world;
  for (const query of ["goal.things", "goal.hands"]) await page.route(`**/api/queries/${query}`, (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await world.go();
  await world.becomes(() => page.locator(".ov .read-failed").count(), 2);
  assert.deepEqual(await world.pictures(), [w.benches.first, w.benches.second]);
  await world.tidy("two lists not read");
  for (const query of ["goal.things", "goal.hands"]) await page.unroute(`**/api/queries/${query}`);
  await page.locator(".ov .read-failed button").first().click();
  await page.locator(".ov .read-failed button").last().click().catch(() => undefined);
  await world.becomes(world.hand, [w.derive, w.outside, w.links[0]]);
  await world.becomes(world.todos, w.todos.slice(0, 5));
  await world.becomes(() => page.locator(".ov .read-failed").count(), 0);
  assert.deepEqual(world.broke, []);
});

test("Deleted and brought back (en): a folder deleted from its card leaves the folders; brought back by the line at the foot, its overview opens again at once, before the list of folders has it again", { concurrency: true }, async (t) => {
  const world = await goalWorld(t, { locale: "en", width: 1440, shots: "overview" });
  const { page, w, goal } = world;
  await world.go();
  await page.locator(".ov-head h1", { hasText: w.sentence }).waitFor();
  await page.locator(".gl-settings").click();
  await page.locator(".gl-card .gl-remove").click();
  await page.locator(".gl-card .gl-bad").click();
  await page.locator(".tell", { hasText: SAID.en.trashed(w.name) }).waitFor();
  // The folders, once their list here no longer has it: bringing it back is then a step ahead of the list.
  await page.locator(".gl-shelf").waitFor();
  await page.waitForFunction((id) => !document.querySelector(`.gl-folder[data-id="${id}"]`), goal);
  await page.locator(".tell button").click();
  await page.locator(".ov-head h1", { hasText: w.sentence }).waitFor();
  assert.equal(new URL(page.url()).hash, `#p=goal.home&item=${goal}`);
  await world.becomes(world.hand, [w.derive, w.outside, w.links[0]], "with all that was on it");
  assert.deepEqual(world.broke, []);
});

for (const [locale, colorScheme] of [["zh", "dark"], ["en", "light"]]) {
  test(`The overview (${locale}, 760px, ${colorScheme}): the side is a drawer, and nothing overlaps with it open, with all of it unfolded, and beside the app's sidebar`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 760, colorScheme, shots: "overview" });
    const { page, w } = world;
    await world.go();
    await page.locator(".ov-card").first().waitFor();
    assert.equal(await page.locator(".dk-chip b").textContent(), SAID[locale].side);
    for (const line of [SAID[locale].archived, SAID[locale].more]) await page.locator(".ov-more-line", { hasText: line }).click();
    await world.tidy("everything shown, narrow");
    await page.locator(".ov-scroll").evaluate((one) => one.scrollTo(0, one.scrollHeight));
    await world.tidy("and its end");
    await world.shot("4-narrow");
    await world.side();
    await world.tidy("the drawer");
    // One opened from the drawer folds it away.
    await world.press(w.loss);
    await page.locator(".dk-sheet").waitFor();
    await world.folded();
    await world.side();
    await world.press(w.overview);
    await page.locator(".ov").waitFor();
    await world.folded();
    // Narrower still: the app's sidebar unfolded beside it.
    await page.locator(".topbar .icon-btn[aria-pressed]").first().click();
    await page.locator(".sidebar").first().waitFor();
    await world.tidy("with the app's sidebar");
    assert.ok((await page.locator(".ov").boundingBox()).width < 560);
    await world.shot("5-with-sidebar");
    assert.deepEqual(world.broke, []);
  });

  test(`The overview on a tablet (${locale}, 1024px, touch): with no pointer to rest on a thing, what can be done with it is there to press`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 1024, touch: true, shots: "overview" });
    const { page, w } = world;
    await world.go();
    await page.locator(".ov-card").first().waitFor();
    assert.ok(await page.evaluate(() => matchMedia("(hover: none)").matches), "a screen with no hover");
    const shown = (one) => one.evaluate((el) => { let seen = el.getClientRects().length > 0; for (let up = el; up; up = up.parentElement) if (getComputedStyle(up).opacity === "0" || getComputedStyle(up).pointerEvents === "none") seen = false; return seen; });
    assert.ok(await shown(world.picture(w.benches.first).locator(".ov-card-more")), "a picture's ···");
    assert.ok(await shown(world.tile(w.outside).locator(".ov-hand-more")), "a tile's ···");
    await world.side();
    assert.ok(await shown(world.row(w.links[0]).locator(".nt-add")), "a row's ···");
    await world.tidy("nothing overlaps with them out");
    await world.shot("tablet");
    await world.row(w.links[0]).locator(".nt-add").tap();
    await page.locator(".gl-float.gl-menu").waitFor();
    assert.deepEqual(world.broke, []);
  });
}
