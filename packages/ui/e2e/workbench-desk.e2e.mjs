/** Inside a theme (docs/design/desk.md §17.1, §17.4): its side is the same whatever is open, and the middle has one thing
 * or two. One rule: a press fills the middle; dragged in, or 「放在旁边」, makes two. Each of the two has a ×, and the other
 * then has the middle. What is dragged in is the theme's first. Two kept under a name are a workbench: opened again with
 * the same two, changed by dragging another into it, left by a press in the side, all of it undone from the line at the
 * foot. A question about a page is answered beside it, and what had that place comes back when the conversation is closed;
 * a question on the overview is the main thread's. What is out comes back after a reload, kept as a workbench or not, and
 * each page where it was read; words are saved before a page is left. The seam between two is dragged to share the width
 * (§16.16). A narrow window folds the side away, and a middle too narrow for two shows the one in use, both named. A phone
 * has none of it. In Chinese and English, light and dark; no words overlap.
 * A real home node on a throwaway world, a stand-in for the model (goalWorld.mjs). A web page beside another thing is
 * looked at by workbench-web.e2e.mjs. Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { goalWorld } from "./goalWorld.mjs";

const SAID = {
  zh: {
    all: "全部主题", typed: "先写最简单的版本。", back: "上一页", next: "下一页", beside: "放在旁边", left: "放在左边", right: "放在右边", replace: (name) => `换下《${name}》`, make: "新建一页", take: "从这个主题拿掉", taken: (name) => `拿掉了《${name}》`,
    keep: "留作工作台", kept: (name) => `留下了《${name}》`, named: "推导和符号", changed: (name) => `《${name}》换成了这两样`, last: "上次", again: "重新开始", blank: (name) => `《${name}》的整件事，都在这里说`,
    draft: "笔记还没保存，先留在这里。请重试。", missing: "这个工作台不在了，打开了总览", side: "侧栏", shut: "关闭", idea: "一个新念头", addPage: "添加笔记", hint: "问这一页…", tell: "跟主线说…",
  },
  en: {
    all: "All folders", typed: "Start with the simplest version.", back: "Previous page", next: "Next page", beside: "Put beside", left: "Put on the left", right: "Put on the right", replace: (name) => `Replace “${name}”`, make: "New page", take: "Take out of this folder", taken: (name) => `Took out “${name}”`,
    keep: "Keep as a workbench", kept: (name) => `Kept “${name}”`, named: "Derivation and symbols", changed: (name) => `“${name}” is now these two`, last: "Last time", again: "Start over", blank: (name) => `Talk about “${name}” as a whole here`,
    draft: "Your note is still unsaved, so this stays open. Try again.", missing: "That workbench is gone; this is the overview", side: "Side", shut: "Close", idea: "A new idea", addPage: "Add a note", hint: "Ask about this page…", tell: "Tell the main thread…",
  },
};
/** The bar at the foot of the sheet in use. */
const field = (page) => page.locator(".dk-sheet[data-use] > .dk-ask .ask-form [role=combobox]");
/** The places a thing held over the middle can go, left first. */
const zones = (page) => page.locator(".dk-zone").evaluateAll((all) => all.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((one) => one.querySelector("b").textContent));

for (const [locale, colorScheme] of [["zh", "light"], ["en", "dark"]]) {
  test(`Opening (${locale}, 1180px, ${colorScheme}): a press fills the middle, 「放在旁边」 makes two, × leaves the other, ‹ › go back; the side stays the same`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 1180, colorScheme, shots: "theme" });
    const { page, w, goal, shows, press, sheet } = world, said = SAID[locale];
    await world.go();
    await page.locator(".ov-card").first().waitFor();
    /** The side's rows, without how they are marked. */
    const names = async () => (await page.locator(".gl-nav .nt-name").allTextContents());
    const all = await names();
    assert.deepEqual(all.slice(0, 2), [w.overview, w.main]);
    assert.equal(await page.locator(".gl-back").textContent(), said.all);
    assert.deepEqual(await page.locator(".gl-group-name").allTextContents(), [w.notes, w.linksIn]);
    assert.deepEqual((await world.group(w.notes)).toSorted(), [w.derive, w.loss, w.outside, w.papers, w.symbols, w.week].toSorted());
    assert.equal((await world.group(w.notes)).at(-1), w.outside, "the one taken from elsewhere is last");
    assert.deepEqual(await world.group(w.linksIn), [w.links[0], w.links[1]]);
    assert.deepEqual(await world.lit(), [`${w.overview}:current`]);

    await press(w.derive);
    await shows([`${w.derive}:use`]);
    await world.becomes(world.item, `${goal}/p/${w.derive}`);
    assert.deepEqual([await world.lit(), await names(), await world.top()], [[`${w.derive}:current`], all, [w.name]]);
    await world.tidy("one page");
    // Another pressed fills it too: nothing goes beside by itself.
    await press(w.outside);
    await shows([`${w.outside}:use`], "a press fills");
    await world.becomes(world.item, `${goal}/n/${w.outside}`);
    // A link in a page fills as well, and ‹ goes back to where it was pressed.
    await press(w.derive);
    await sheet(w.derive).locator(".nt-doc").getByText(w.loss, { exact: true }).click();
    await shows([`${w.loss}:use`], "a link pressed in a page fills");
    await page.getByRole("button", { name: said.back }).click();
    await shows([`${w.derive}:use`], "‹");
    await page.getByRole("button", { name: said.next }).click();
    await shows([`${w.loss}:use`], "›");

    // 「放在旁边」: from the head of the only one out, and from a row's menu.
    await page.locator(".dk-beside").click();
    await page.locator(".gl-pick").waitFor();
    await world.tidy("choosing what goes beside");
    await page.locator(".gl-pick-row", { hasText: w.symbols }).first().click();
    await shows([w.loss, `${w.symbols}:use`], "beside, in use");
    assert.deepEqual((await world.lit()).toSorted(), [`${w.loss}:lit`, `${w.symbols}:current`].toSorted(), "both lit");
    assert.deepEqual(await names(), all, "the side is as it was");
    assert.equal(await page.locator(".dk-beside").count(), 0, "with two out there is no third");
    // (A picture of these two is on the overview already: their workbench is open by that.)
    await world.becomes(world.top, [w.name, w.benches.second]);
    await world.tidy("two side by side");
    await world.shot("1-two");
    // × on one: the other has the middle.
    await sheet(w.symbols).locator(".dk-close").click();
    await shows([`${w.loss}:use`], "the other fills");
    await world.menu(world.row(w.week));
    await world.tidy("a row's menu");
    await world.choose(said.beside);
    await shows([w.loss, `${w.week}:use`]);
    // A press in the side fills the middle again.
    await press(w.papers);
    await shows([`${w.papers}:use`], "a press fills, with two out as well");
    // The main thread is a page like the others, and goes beside one.
    await press(w.main);
    await world.becomes(world.item, `${goal}/t/main`);
    assert.equal(await page.locator(".dk-talk-blank").textContent(), said.blank(w.name));
    assert.equal(await field(page).getAttribute("placeholder"), said.tell);
    await world.tidy("the main thread, nothing said yet");
    await press(w.overview);
    await page.locator(".ov").waitFor();
    await world.becomes(world.item, goal);
    assert.deepEqual(await names(), all);
    assert.deepEqual(world.broke, []);
  });

  test(`The side as a tree (${locale}, 1180px, ${colorScheme}): the first rows stand and are as large as the pages of the other modes; the notes and the links under their names, folded and unfolded, as they were left`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 1180, colorScheme, shots: "side" });
    const { page, w, goal, press, row } = world, said = SAID[locale];
    /** Where a row begins and how high it is, its icon, and its name. */
    const boxes = (rows) => rows.evaluateAll((all) => all.map((one) => {
      const box = one.getBoundingClientRect(), icon = one.querySelector(".gl-mark svg, .gl-mark .nt-glyph, :scope > svg, .nt-glyph").getBoundingClientRect(), name = one.querySelector(".label, .nt-name, .gl-group-name").getBoundingClientRect();
      return { left: box.left, height: box.height, icon: icon.left, size: icon.width, name: name.left, words: getComputedStyle(one).fontSize };
    }));
    await page.goto(`${world.base}/#p=core.today`);
    await page.locator(".side-nav .nav-item").first().waitFor();
    const [page0] = await boxes(page.locator('.side-nav .nav-item[data-page="core.today"]'));
    await world.go();
    await row(w.derive).waitFor();
    await world.tidy("the side, once it has slid in");
    for (const first of await boxes(page.locator(".gl-nav :is(.gl-row[data-first], .gl-group-h)"))) assert.deepEqual(first, page0, "as a page of another mode");
    // What is under one begins under its name, and a page under a page further in again.
    await row(w.derive).locator(".nt-tw").click();
    const [[page1], [lent], [link], [page2]] = await Promise.all([w.derive, w.outside, w.links[0], w.draft].map((name) => boxes(row(name))));
    assert.deepEqual([page1.icon, lent.icon, link.icon], [page0.name, page0.name, page0.name]);
    assert.ok(page2.icon >= page1.icon + 12, "a step further in");
    await world.tidy("the tree");
    await world.shot("1-tree");

    // Folded: only the names of the two, as they are after the app was shut; the one with what is in use says so.
    const group = (name) => page.locator(`.gl-group[aria-label="${name}"]`), fold = (name) => group(name).locator(".gl-group-fold");
    await press(w.papers);
    await world.shows([`${w.papers}:use`]);
    await fold(w.notes).click();
    await fold(w.linksIn).click();
    assert.deepEqual([await world.group(w.notes), await world.group(w.linksIn), await fold(w.notes).getAttribute("aria-expanded")], [[], [], "false"]);
    assert.deepEqual([await group(w.notes).locator(".gl-group-h[data-lit]").count(), await group(w.linksIn).locator(".gl-group-h[data-lit]").count()], [1, 0]);
    assert.equal(await group(w.notes).locator(".nt-order").count(), 0, "no order for what does not show");
    await world.go(goal);
    await page.reload();
    await row(w.overview).waitFor();
    assert.deepEqual([await world.group(w.notes), await world.group(w.linksIn)], [[], []], "as it was left");
    await world.shot("2-folded");
    // What is added shows: its row comes out again.
    await group(w.notes).getByRole("button", { name: said.addPage }).click();
    await page.getByRole("textbox", { name: said.addPage }).fill(said.idea);
    await page.keyboard.press("Enter");
    await world.shows([`${said.idea}:use`]);
    await world.becomes(async () => (await world.group(w.notes)).includes(`${said.idea}:current`), true);
    await world.dropFrom(`.gl-group[aria-label="${w.linksIn}"] .gl-group-h`, { url: "https://blog.example.org/one-more" });
    await world.becomes(async () => (await world.group(w.linksIn)).length, 3);
    assert.deepEqual(world.broke, []);
  });

  test(`Dragged in (${locale}, 1280px, ${colorScheme}): to either side, in place of one, an address and a file from elsewhere; the links in another order; a new page; one taken out and brought back`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 1280, colorScheme, shots: "theme" });
    const { page, w, goal, row, sheet, shows } = world, said = SAID[locale], mid = page.locator(".dk-mid");
    await world.go(`${goal}/p/${w.derive}`);
    await shows([`${w.derive}:use`]);
    // Held over the middle, the places it can go are drawn, and said; let go on the left, it is at the left.
    await world.drag(row(w.week), mid, [0.25, 0.4], async () => {
      await world.becomes(() => zones(page), [said.left, said.right]);
      assert.equal(await page.locator(".dk-zone[data-hot] b").textContent(), said.left);
      await world.tidy("held over the middle");
      await world.shot("2-held");
    });
    await shows([`${w.week}:use`, w.derive], "at the left");
    await world.becomes(() => page.locator(".dk-zone").count(), 0, "the places go when it is let go");
    // With two out: in the place of the one it is let go on.
    await world.drag(row(w.papers), sheet(w.week), [0.5, 0.4], async () => { await world.becomes(() => zones(page), [said.replace(w.week), said.replace(w.derive)]); });
    await shows([`${w.papers}:use`, w.derive], "in its place");
    // One that is out already has nowhere to go.
    await world.drag(row(w.derive), mid, [0.5, 0.4], async () => assert.deepEqual(await zones(page), []));
    await shows([`${w.papers}:use`, w.derive]);

    // An address dragged in from elsewhere is the theme's first, and in Links; a file becomes a page of its folder.
    await world.press(w.derive);
    await shows([`${w.derive}:use`]);
    await world.dropFrom(".dk-mid", { url: "https://dropped.example.com/b" }, ["dragenter"]);
    await world.becomes(() => zones(page), [said.left, said.right]);
    await world.dropFrom(".dk-zone:last-child", { url: "https://dropped.example.com/b" });
    await shows([w.derive, "dropped.example.com:use"]);
    await world.becomes(() => world.group(w.linksIn), [w.links[0], w.links[1], "dropped.example.com:current"]);
    assert.ok(world.clips().includes("https://dropped.example.com/b"));
    await world.dropFrom(`.gl-group[aria-label="${w.notes}"] .gl-group-h`, { files: [["scores.csv", "text/csv", "a,b\n1,2\n"]] });
    await world.becomes(async () => (await world.group(w.notes)).includes("scores"), true);
    assert.ok(world.there(world.inFolder("scores")));
    // Another order for the links, in the theme's own list.
    await world.drag(row(w.links[1]), row(w.links[0]), [0.4, 0.2]);
    await world.becomes(async () => (await world.group(w.linksIn)).map((one) => one.split(":")[0]), [w.links[1], w.links[0], "dropped.example.com"]);
    await world.becomes(async () => { const { kept } = await world.things(); return kept.filter((one) => one.kind === "web").map((one) => one.url); }, ["https://blog.example.org/in-pictures", "https://course.example.edu/zero-to-hero", "https://dropped.example.com/b"]);

    // The notes' ＋: a new page is open to write, alone, and one left untouched is not kept.
    await page.locator(`.gl-group[aria-label="${w.notes}"] .gl-group-h .nt-ib`).last().click();
    await page.locator(".gl-pick").waitFor();
    await world.tidy("adding a note");
    await page.locator(".gl-pick-row", { hasText: said.make }).click();
    await shows([`${w.untitled}:use`], "open, to be written");
    await world.press(w.derive);
    await shows([`${w.derive}:use`]);
    await world.becomes(async () => world.there(world.inFolder(w.untitled)), false);
    // (Its row goes a moment after its file, and the rows under it move up: not under a pointer on its way to one.)
    await world.becomes(async () => (await world.group(w.notes)).some((one) => one.startsWith(w.untitled)), false);

    // Taken out of the theme: only no longer listed; the page is where it was, and it comes back to its place.
    const before = await world.group(w.linksIn);
    await world.menu(row(w.links[0]));
    await world.choose(said.take);
    await world.becomes(() => world.group(w.linksIn), before.filter((one) => one !== w.links[0]));
    assert.ok(world.clips().includes("https://course.example.edu/zero-to-hero"), "it stays in Links");
    await world.told(said.taken(w.links[0]), true);
    await world.becomes(() => world.group(w.linksIn), before);
    assert.deepEqual(world.broke, []);
  });

  test(`Kept as a workbench (${locale}, 1180px, ${colorScheme}): named in the top bar, opened from the overview, changed by dragging another in, left by a press; undone each time`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 1180, colorScheme, shots: "theme" });
    const { page, w, goal, row, sheet, shows, press } = world, said = SAID[locale];
    const benches = async () => (await world.benches()).map((one) => [one.name, ...one.items.map((item) => item.page?.split("/").at(-1) ?? item.kind)]);
    const seeded = await benches();
    await world.go(`${goal}/p/${w.derive}`);
    await shows([`${w.derive}:use`]);
    assert.equal(await page.locator(".gl-top-keep").count(), 0, "one thing is no workbench");
    await world.drag(row(w.symbols), page.locator(".dk-mid"), [0.75, 0.4]);
    await shows([w.derive, `${w.symbols}:use`]);
    // The name is asked where it will stand, with one in it already; Esc lets it be.
    assert.equal(await page.locator(".gl-top-keep").textContent(), said.keep);
    await page.locator(".gl-top-keep").click();
    await page.locator(".gl-naming").press("Escape");
    await page.locator(".gl-top-keep").click();
    assert.equal(await page.locator(".gl-naming").inputValue(), w.symbols);
    await world.tidy("naming it");
    await world.named(said.named);
    await world.becomes(world.top, [w.name, said.named]);
    await world.told(said.kept(said.named));
    await world.becomes(benches, [...seeded, [said.named, w.derive, w.symbols]]);
    await world.tidy("kept");
    await world.shot("3-kept");
    // Another dragged in, in place of one: the workbench is these two; taken back by the line at the foot.
    await world.drag(row(w.week), sheet(w.symbols), [0.5, 0.4]);
    await shows([w.derive, `${w.week}:use`]);
    await world.becomes(async () => (await benches()).at(-1), [said.named, w.derive, w.week]);
    assert.deepEqual(await world.top(), [w.name, said.named]);
    await world.told(said.changed(said.named), true);
    await world.becomes(async () => (await benches()).at(-1), [said.named, w.derive, w.symbols]);
    await shows([w.derive, `${w.symbols}:use`], "the two it had");
    // A press in the side leaves it, as it is.
    await press(w.papers);
    await shows([`${w.papers}:use`]);
    assert.deepEqual([await world.top(), (await benches()).at(-1)], [[w.name], [said.named, w.derive, w.symbols]]);
    // From the overview: the same two, the same sides.
    await press(w.overview);
    await world.becomes(world.pictures, [w.benches.first, w.benches.second, said.named], "the last two are a workbench: 上次 does not say them twice");
    await world.picture(said.named).locator(".ov-card-main").click();
    await shows([`${w.derive}:use`, w.symbols]);
    assert.deepEqual(await world.top(), [w.name, said.named]);
    // By its address, from outside; one that is not there leads to the overview and says so.
    await world.go(`${goal}/d/second`);
    await shows([`${w.loss}:use`, w.symbols]);
    await world.go(`${goal}/d/nowhere`);
    await world.told(said.missing);
    await page.locator(".ov").waitFor();
    // Two that are not kept are 「上次」, beside the workbenches.
    await world.go(`${goal}/p/${w.week}`);
    await shows([`${w.week}:use`]);
    await world.drag(row(w.papers), page.locator(".dk-mid"), [0.75, 0.4]);
    await shows([w.week, `${w.papers}:use`]);
    await press(w.main);
    await page.locator(".dk-talk-blank").waitFor();
    await press(w.overview);
    await world.becomes(world.pictures, [said.last, w.benches.first, w.benches.second, said.named]);
    await world.picture(said.last).locator(".ov-card-main").click();
    await shows([w.week, w.papers].map((one, nth) => (nth ? one : `${one}:use`)));
    assert.deepEqual(world.broke, []);
  });

  test(`Asked (${locale}, 1180px, ${colorScheme}): about a page, the answer is beside it and what had the place comes back; on the overview it is the main thread's; the theme's conversations are under its name`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 1180, colorScheme, shots: "theme" });
    const { page, w, goal, sheet, shows, press } = world, said = SAID[locale];
    await world.go(`${goal}/d/first`);
    await shows([`${w.derive}:use`, w.outside]);
    // Written in the other: it is the one in use, and the address says so.
    await sheet(w.derive).locator(".nt-doc p").last().click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(said.typed);
    assert.equal(await field(page).getAttribute("placeholder"), said.hint);
    await field(page).fill(w.ask);
    await field(page).press("Enter");
    const first = await world.question(1);
    assert.deepEqual([first.context.open.id, first.context.open.title, first.context.things], [world.inFolder(w.derive), w.derive, "note"]);
    assert.ok(first.context.summary.includes(w.outside), `what is beside it is named: ${first.context.summary}`);
    // The answer beside the page asked under, which stays where it stood with what was typed in it.
    const talk = page.locator(".dk-sheet.dk-talk");
    await talk.locator(".conversation").getByText(w.reply).waitFor();
    await shows([w.derive, `${w.ask}:use`], "the conversation in use beside it");
    assert.ok((await sheet(w.derive).locator(".nt-doc").textContent()).includes(said.typed));
    assert.equal(await page.locator(".gl-top-keep").count(), 0, "a page and what was asked about it is no workbench to keep");
    await world.tidy("asked");
    await world.shot("4-asked");
    // Asked again under it, it goes on.
    await field(page).fill(w.askMore);
    await field(page).press("Enter");
    assert.equal((await world.question(2)).thread, first.thread);
    await talk.locator(".dk-close").click();
    await shows([`${w.derive}:use`, w.outside], "closed: what was beside before is back");
    assert.deepEqual(await world.top(), [w.name, w.benches.first], "still that workbench");

    // From the overview: the main thread, which opens; asked again there, it goes on.
    await press(w.overview);
    await page.locator(".ov").waitFor();
    const bar = page.locator("main.page > .ask .ask-form [role=combobox]");
    assert.equal(await bar.getAttribute("placeholder"), said.tell);
    await bar.fill(w.askMore);
    await bar.press("Enter");
    const main = await world.question(3);
    assert.notEqual(main.thread, first.thread);
    await world.becomes(world.item, `${goal}/t/main`);
    await talk.locator(".conversation").getByText(w.reply).waitFor();
    await shows([`${w.main}:use`]);
    assert.deepEqual(await world.lit(), [`${w.main}:current`]);
    await world.tidy("the main thread");
    await world.shot("5-main");
    await field(page).fill(w.ask);
    await field(page).press("Enter");
    assert.equal((await world.question(4)).thread, main.thread);
    // Under its name: the theme's other conversations, the page's among them; and starting over.
    await talk.locator(".talk-head-title").click();
    await page.locator("[role=menu], .talks-menu").first().waitFor();
    await world.tidy("the theme's conversations");
    await world.shot("6-talks");
    await page.getByRole("menuitem", { name: w.ask }).or(page.getByRole("menuitemradio", { name: w.ask })).first().click();
    await shows([`${w.ask}:use`], "another conversation, in its place");
    await press(w.main);
    await shows([`${w.main}:use`]);
    await talk.locator(".talk-head-title").click();
    await page.getByText(said.again, { exact: true }).click();
    await page.locator(".dk-talk-blank").waitFor();
    await field(page).fill(w.askMore);
    await field(page).press("Enter");
    const anew = await world.question(5);
    assert.ok(![main.thread, first.thread].includes(anew.thread), "a new main thread");
    await talk.locator(".conversation").getByText(w.reply).waitFor();
    await shows([`${w.main}:use`]);
    await page.reload();
    await talk.locator(".conversation").getByText(w.askMore).first().waitFor();
    await shows([`${w.main}:use`], "the same after a reload");
    assert.deepEqual(world.broke, []);
  });

  test(`As it was left (${locale}, 1180px, ${colorScheme}): two that were never kept are back after a reload; a page deleted leaves; words are saved before a page is left, and one that cannot be saved stays`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 1180, colorScheme, shots: "theme" });
    const { page, w, goal, row, sheet, shows, press } = world, said = SAID[locale];
    await world.go(`${goal}/p/${w.week}`);
    await shows([`${w.week}:use`]);
    await world.drag(row(w.papers), page.locator(".dk-mid"), [0.25, 0.4]);
    await shows([`${w.papers}:use`, w.week]);
    await page.reload();
    await shows([`${w.papers}:use`, w.week], "after a reload");
    // Opened again from the shelf, the overview is first, and has them as 「上次」.
    await page.locator(".gl-back").click();
    await page.locator(`.gl-folder[data-id="${goal}"]`).click();
    await page.locator(".ov").waitFor();
    await world.picture(said.last).locator(".ov-card-main").click();
    await shows([`${w.papers}:use`, w.week], "the same two, the same sides");

    // Left at once: what was typed is in the page.
    const editor = sheet(w.papers).locator("[contenteditable=true]").first();
    await editor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("draft42");
    await press(w.derive);
    await shows([`${w.derive}:use`]);
    await world.becomes(async () => /draft42/.test(world.file(world.inFolder(w.papers))), true);
    // Words that cannot be saved hold it: said, and nothing is left behind.
    await page.route("**/api/notes/save", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
    await sheet(w.derive).locator("[contenteditable=true]").first().click();
    await page.keyboard.type("draft73");
    await press(w.overview);
    await page.getByText(said.draft).first().waitFor();
    await shows([`${w.derive}:use`], "it stays");
    // Another page pressed is out in its place; the words are kept in the window, and are there when it is out again.
    await press(w.loss);
    await shows([`${w.loss}:use`]);
    await press(w.derive);
    await shows([`${w.derive}:use`]);
    assert.match(await sheet(w.derive).locator("[contenteditable=true]").first().textContent(), /draft73/);
    await page.unroute("**/api/notes/save");
    await sheet(w.derive).locator("[contenteditable=true]").first().click();
    await page.keyboard.type("!");
    await world.becomes(async () => /draft73/.test(world.file(world.inFolder(w.derive))), true);

    // A page deleted while it is out leaves the middle, and the other has it.
    await world.go(`${goal}/d/second`);
    await shows([`${w.loss}:use`, w.symbols]);
    await sheet(w.symbols).locator(".nt-menu-wrap > .nt-ib").click();
    await sheet(w.symbols).locator(".nt-menu").getByRole("menuitem").last().click();
    await shows([`${w.loss}:use`], "the other has the middle");
    await world.becomes(async () => (await world.group(w.notes)).some((one) => one.startsWith(w.symbols)), false);
    // Deleted elsewhere, it says so and stays until it is closed: what was written here could still be kept.
    await world.menu(world.row(w.week));
    await world.choose(said.beside);
    await shows([w.loss, `${w.week}:use`]);
    await world.op("note.delete", { id: world.inFolder(w.week) });
    await sheet(w.week).getByRole("alert").getByRole("button", { name: said.shut, exact: true }).click();
    await shows([`${w.loss}:use`]);
    assert.deepEqual(world.broke, []);
  });

  test(`Narrow (${locale}, 880px, then under 820, ${colorScheme}): the side is a drawer; a middle too narrow for two shows the one in use, both named`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width: 880, colorScheme, shots: "theme" });
    const { page, w, goal, shows, press } = world, said = SAID[locale];
    await world.go(`${goal}/p/${w.derive}`);
    await shows([`${w.derive}:use`]);
    assert.equal(await page.locator(".sidebar .gl-nav").count(), 0);
    assert.ok((await page.locator(".dk").boundingBox()).width > 860, "the middle has the window's width");
    assert.equal(await page.locator(".dk-chip b").textContent(), said.side);
    await world.tidy("one page, the side folded");
    await world.side();
    await world.tidy("the drawer");
    await world.shot("7-drawer");
    // One pressed there opens, and the drawer is gone; so it is when one goes beside.
    await press(w.outside);
    await shows([`${w.outside}:use`]);
    await world.folded();
    await world.side();
    await world.menu(world.row(w.derive));
    await world.choose(said.beside);
    await shows([w.outside, `${w.derive}:use`], "880 is room for two");
    await world.folded();
    await world.tidy("two side by side at 880");
    // The app's sidebar unfolded: the side is a column again, and one shows at a time, both named in its head.
    await page.locator(".topbar button").first().click();
    await page.locator(".sidebar .gl-nav").waitFor();
    await page.waitForFunction(() => document.querySelector(".dk").getBoundingClientRect().width < 820);
    await shows([`${w.derive}:use`], "one at a time");
    assert.equal(await page.locator(".dk-chip").count(), 0);
    await world.tidy("one at a time");
    await world.shot("8-one-at-a-time");
    await page.locator(".dk-switch-one", { hasText: w.outside }).click();
    await shows([`${w.outside}:use`], "the other, by its name in the head");
    await page.locator(".dk-sheet[data-use] .dk-close").click();
    await shows([`${w.derive}:use`]);
    assert.equal(await page.locator(".dk-switch").count(), 0);
    assert.deepEqual(world.broke, []);
  });
}

test("The seam between two (zh, 1180px): dragged to share the width, drawn to two thirds, kept, and set back by a double press", { concurrency: true }, async (t) => {
  const world = await goalWorld(t, { locale: "zh", width: 1180, shots: "bench" });
  const { page, w, goal, shows } = world;
  await world.go(`${goal}/p/${w.derive}`);
  await shows([`${w.derive}:use`]);
  assert.equal(await page.locator(".dk-seam").count(), 0, "one page: no seam");
  await world.go(`${goal}/d/first`);
  await shows([`${w.derive}:use`, w.outside]);
  const seam = page.locator(".dk-seam");
  /** The two sheets' widths, left then right, and the seam's own say. */
  const widths = () => page.evaluate(() => ({
    sheets: [...document.querySelectorAll(".dk-mid > .dk-sheet")].map((sheet) => sheet.getBoundingClientRect()).sort((a, b) => a.left - b.left).map((box) => Math.round(box.width)),
    now: document.querySelector(".dk-seam")?.getAttribute("aria-valuenow"),
  }));
  const kept = () => page.evaluate((goal) => localStorage.getItem(`zirma.desk-split.${goal}/first`), goal);
  const even = await widths();
  assert.equal(even.now, "50", "two pages share it evenly");
  assert.ok(Math.abs(even.sheets[0] - even.sheets[1]) <= 1, `even: ${even.sheets}`);
  assert.equal(Math.round((await seam.boundingBox()).width), 1, "a hairline between them");
  const room = even.sheets[0] + even.sheets[1];
  /** Drags the seam to a share of the room, and lets go. */
  const drag = async (share, past = 0) => {
    const box = await seam.boundingBox(), mid = await page.locator(".dk-mid").boundingBox();
    const y = box.y + box.height / 2, from = box.x + box.width / 2, to = mid.x + room * share + box.width / 2 + past;
    await page.mouse.move(from, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(from + (to - from) * i / 8, y);
    assert.equal(await page.locator(".dk-mid[data-sizing]").count(), 1, "while it is dragged the middle says so (the Mac app's pane steps aside)");
    await page.mouse.up();
  };
  // Let go a little past two thirds: drawn onto them, and kept.
  await drag(2 / 3, 9);
  const third = await widths();
  assert.equal(third.now, "67");
  assert.ok(Math.abs(third.sheets[0] - room * 2 / 3) <= 2, `two thirds: ${third.sheets} of ${room}`);
  assert.equal(await kept(), "0.667");
  assert.equal(await page.locator(".dk-mid[data-sizing]").count(), 0);
  await world.tidy("shared two to one");
  await world.shot("seam");
  await page.reload();
  await shows([`${w.derive}:use`, w.outside], "after a reload");
  assert.equal((await widths()).now, "67", "kept on this device");
  // Dragged as far left as it goes: the left one keeps room to be read.
  await drag(0.02);
  const least = await widths();
  assert.ok(least.sheets[0] >= 299, `the least a sheet is: ${least.sheets}`);
  await world.tidy("the left one at its least");
  // A double press sets it back to even, and forgets it; the arrows move it a step.
  await seam.dblclick();
  assert.equal((await widths()).now, "50");
  assert.equal(await kept(), null);
  await seam.focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal((await widths()).now, "45");
  await page.keyboard.press("ArrowRight");
  assert.equal((await widths()).now, "50");
  assert.equal(await kept(), null, "back where the pair is given: nothing kept");
  assert.deepEqual(world.broke, []);
});

for (const [locale, width] of [["zh", 1180], ["en", 760]]) {
  test(`A page opens where it was read and written (${locale}, ${width}px): after the overview and after a reload`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width, shots: "bench" });
    const { page, w, goal } = world, long = locale === "zh" ? "长讲义" : "Long lecture";
    const para = (n) => (locale === "zh" ? `第 ${n} 段：${w.sentence}` : `Part ${n}: ${w.sentence}`);
    await world.op("note.create", { parent: world.folder, title: long, body: `${Array.from({ length: 80 }, (_, n) => para(n + 1)).join("\n\n")}\n` });
    await world.go(`${goal}/p/${long}`);
    const sheet = page.locator(".dk-sheet[data-use]");
    await sheet.locator(".nt-doc p").nth(79).waitFor();
    /** What stands at the top of the page in use, and the words of the paragraph the cursor is in. */
    const where = () => page.evaluate(() => {
      const box = document.querySelector(".dk-sheet[data-use] .nt-scroll");
      if (!box) return {};
      const top = box.getBoundingClientRect().top;
      const first = [...box.querySelectorAll(".nt-doc > *")].find((block) => block.getBoundingClientRect().bottom > top + 1);
      const node = getSelection()?.anchorNode;
      const caret = node ? (node.nodeType === 3 ? node.parentElement : node).closest(".nt-doc > *") : null;
      return { top: first?.textContent ?? null, caret: caret?.textContent ?? null, focused: !!document.activeElement?.closest(".dk-sheet[data-use] .nt-doc") };
    });
    const read = (n) => sheet.locator(".nt-doc p", { hasText: para(n) }).evaluate((block) => { const box = block.closest(".nt-scroll"); box.scrollTop += block.getBoundingClientRect().top - box.getBoundingClientRect().top; });
    // Read down to part 40, the cursor put in part 42.
    await read(40);
    await sheet.locator(".nt-doc p", { hasText: para(42) }).click({ position: { x: 12, y: 6 } });
    await page.waitForTimeout(500);
    assert.deepEqual(await where(), { top: para(40), caret: para(42), focused: true });
    // The overview, then the page again from the side: there, the cursor in the page, to go on typing.
    await world.side();
    await world.press(w.overview);
    await page.locator(".ov").waitFor();
    await world.side();
    await world.press(long);
    await world.becomes(where, { top: para(40), caret: para(42), focused: true }, "back where it was");
    await world.tidy("back on it");
    // Read on to part 60 and leave by a reload: there again.
    await read(60);
    await page.waitForTimeout(500);
    await page.reload();
    await world.becomes(async () => (await where()).top, para(60), "after a reload");
    assert.deepEqual(world.broke, []);
  });
}
