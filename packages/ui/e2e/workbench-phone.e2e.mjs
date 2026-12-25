/** An open theme on a phone (docs/design/desk.md §17.9): its overview in one column, on a touch screen at 390px and at
 * 320px. The user's sentence, the to-dos, what is at hand, and under 链接 what the theme has from elsewhere that is not at
 * hand: a phone has no side to list it. There is no desk, so there are no workbenches: a page opens on the notes' own
 * page, a link in the user's own browser. The theme's card opens by its name. A question in the bar goes to the theme's
 * main thread. Nothing overlaps or leaves the page, in Chinese and English. A real home node on a throwaway world, with a
 * stand-in for the model (goalWorld.mjs). Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { goalWorld } from "./goalWorld.mjs";

const SAID = {
  zh: { links: "链接", put: "放到手边", keep: "从这个主题拿掉", add: "添加链接", why: "我为什么要它" },
  en: { links: "Links", put: "Keep at hand", keep: "Take out of this folder", add: "Add a link", why: "Why I want it" },
};
const NEW = "https://notes.example.net/a-new-one";

for (const [locale, width, colorScheme] of [["zh", 390, "light"], ["en", 320, "dark"]]) {
  test(`A theme on a phone (${locale}, ${width}px, ${colorScheme}): its overview, used by touch`, { concurrency: true }, async (t) => {
    const world = await goalWorld(t, { locale, width, height: 780, colorScheme, phone: true, shots: "phone" });
    const { page, w, goal, becomes } = world, said = SAID[locale];
    const links = page.locator(`section[aria-label="${said.links}"]`), names = () => links.locator(".ov-hand-main > span").allTextContents();
    const hand = async () => (await world.things()).hand.length;
    await world.go();
    await page.locator(".ov-todo").first().waitFor();
    // The theme's name, the sentence, the to-dos; at hand what is at hand, and under 链接 the one that is not. No picture
    // of a workbench, no desk, no side.
    assert.equal(await page.locator(".dk-chip b").textContent(), w.name);
    assert.equal(await page.locator(".ov-head h1").textContent(), w.sentence);
    assert.deepEqual((await world.todos()).slice(0, 5), w.todos.slice(0, 5));
    await becomes(world.hand, [w.derive, w.outside, w.links[0], w.links[1]]);
    assert.deepEqual(await names(), [w.links[1]]);
    assert.equal(await page.locator(".ov-card, .dk, .gl-top").count(), 0);
    await world.tidy("the overview on a phone");
    await world.shot("1-overview");

    // The last of it stands clear of the bar at the foot.
    const dock = page.locator(".dock").first();
    await page.locator(".nt-scroll").evaluate((one) => { one.scrollTop = one.scrollHeight; });
    const [last, foot] = [await page.locator(".ov-hand").last().boundingBox(), await dock.boundingBox()];
    assert.ok(last.y + last.height <= foot.y, `${last.y + last.height} over ${foot.y}`);
    await world.tidy("its foot");

    // A link at hand leaves the lower list, and is there again once taken from the other.
    const more = (name) => world.tile(name).locator("[aria-haspopup=menu]");
    await more(w.links[1]).tap();
    await page.locator("[role=menuitem]").first().waitFor();
    assert.deepEqual(await page.locator("[role=menuitem]").allTextContents(), [said.put, said.keep]);
    await world.tidy("what can be done with a link");
    await world.choose(said.put);
    await becomes(names, []);
    assert.equal(await hand(), 4);
    await more(w.links[1]).tap();
    await page.locator("[role=menuitem]").last().tap();
    await becomes(names, [w.links[1]]);
    // One more: what Links has is offered, an address typed is kept there and is the theme's.
    await page.getByRole("button", { name: said.add }).tap();
    await page.locator(".gl-pick-row", { hasText: w.links[2] }).waitFor();
    await world.tidy("adding a link");
    await world.shot("2-add");
    await page.locator(".gl-pick input").first().fill(NEW);
    await page.locator(".gl-pick input").first().press("Enter");
    await becomes(async () => (await names()).length, 2);
    assert.ok(world.clips().includes(NEW));
    await page.keyboard.press("Escape");
    await page.locator(".gl-pick").waitFor({ state: "detached" });

    // A link opens in the user's own browser; a page on the notes' own page, one step under the overview.
    await world.tile(w.links[1]).locator(".ov-hand-main").tap();
    await becomes(async () => world.opened.length, 1);
    await world.tile(w.derive).locator(".ov-hand-main").tap();
    await page.locator(".notes[data-scope] .nt-title").waitFor();
    assert.equal(await page.locator(".nt-title").inputValue(), w.derive);
    assert.equal(await world.item(), `${goal}/p/${w.derive}`);
    assert.equal(await page.locator(".dk-sheet, .ov").count(), 0);
    await world.tidy("a page on a phone");
    await world.go();
    await page.locator(".ov").waitFor();

    // Asked in the bar: it is asked of the theme, in its main thread.
    await page.locator(".dock-zirma").tap();
    await page.locator(".ask-form [role=combobox]").last().fill(w.ask);
    await page.keyboard.press("Enter");
    await becomes(async () => world.asked.length, 1);
    assert.deepEqual([world.asked[0].goal, world.asked[0].context.view, world.asked[0].context.open.id], [w.ask, "goal.home", world.inFolder(w.cover)]);
    await world.go();
    await page.locator(".ov").waitFor();

    // The theme's own card, by its name.
    await page.locator(".dk-chip").tap();
    await page.locator(".gl-card").getByText(said.why).waitFor();
    await world.tidy("the theme's card");
    assert.deepEqual(world.broke, []);
  });
}
