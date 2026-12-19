/** Run after npm run build:ui with Chrome installed: node packages/desktop/test/popups-clear.e2e.mjs
 * (ZIRMA_UI_DIR=<dir> to use another build; SHOTS=<dir> to keep screenshots). What comes up over the page on its own
 * keeps out of where the user is working (packages/ui/src/shell/inUse.ts, docs/design/style.md §8): the bottom line
 * is said at the foot of the page, and at its top when the pointer, or a finger just now, is at the foot; a press on
 * its words takes it away; Zirma's card lies back from its figure when the pointer is where it would come out. In
 * Chinese and English, on a wide window, a narrow one and a phone; the line stays in the window. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { openProposal, updateSettings } from "@zirma/core";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const shots = process.env.SHOTS;
/** A box with the point in it. */
const holds = (box, x, y) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

for (const [locale, width, height, phone] of [["zh", 1280, 800, false], ["en", 900, 700, false], ["zh", 390, 780, true], ["en", 390, 780, true]]) {
  test(`The bottom line (${locale}, ${width}px): at the foot, and at the top when the user is working at the foot`, async (t) => {
    const browser = await chrome(t);
    const { serve } = throwawayWorld(t, "popups-clear");
    const { home, base, op } = await serve({ modules: [todoModule] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    for (let n = 1; n <= 22; n++) await op("todo.add", { title: `Todo ${n}` });

    const page = await browser.newPage({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", serviceWorkers: "block", ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    page.setDefaultTimeout(6000);
    const broke = [];
    page.on("pageerror", (error) => broke.push(error.message));
    await page.goto(`${base}/#p=todo.list`);
    await page.locator(".tell-anchor").waitFor({ state: "attached" });
    await page.getByText("Todo 1", { exact: true }).waitFor();
    // Saving the language fails, so switching it says a line. Pressed without the pointer, which stays where the test put it.
    await page.route("**/api/settings", (route) => route.request().method() === "POST"
      ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "busy", code: "busy" }) }) : route.continue());
    const line = page.locator(".tell");
    const say = async () => {
      if (phone) {
        await page.locator(".dock-tabs > button").first().dispatchEvent("click");
        await page.locator(".sidebar .lang").dispatchEvent("click");
        await page.locator(".scrim").dispatchEvent("click");
        await page.locator(".scrim").waitFor({ state: "detached" });
      } else {
        if (!(await page.locator("button[role=radio][lang]").first().isVisible())) await page.locator("button[aria-haspopup=menu]").dispatchEvent("click");
        await page.locator("button[role=radio][lang][aria-checked=false]").dispatchEvent("click");
        await page.keyboard.press("Escape");
      }
      await line.waitFor();
      await page.waitForTimeout(250); // its entrance (tell.css tell-in)
      return line.boundingBox();
    };
    /** The pointer goes there: a mouse moved, or a finger pressed just now. */
    const point = (x, y) => phone
      ? page.evaluate(([px, py]) => document.dispatchEvent(new PointerEvent("pointerdown", { clientX: px, clientY: py, pointerType: "touch", bubbles: true })), [x, y])
      : page.mouse.move(x, y);
    const gone = () => line.waitFor({ state: "detached", timeout: 10_000 });
    const body = await page.locator("main.page > .page-body").boundingBox();
    const middle = body.y + body.height / 2;
    const inWindow = (box) => assert.ok(box.x >= 0 && box.x + box.width <= width + 0.5 && box.y >= 0 && box.y + box.height <= height, `the line is in the window: ${JSON.stringify(box)}`);

    // The pointer up the page: the line is at the foot.
    await point(body.x + 40, body.y + 120);
    const foot = await say();
    assert.ok(foot.y > middle, `at the foot: ${JSON.stringify(foot)}`);
    inWindow(foot);
    if (shots) await page.screenshot({ path: join(shots, `popups-${locale}-${width}-foot.png`) });
    if (!phone) {
      // A press on its words takes it away at once.
      await line.locator("span").click();
      assert.equal(await line.count(), 0, "pressed away");
    } else await gone();

    // The pointer where the line would lie: it is said at the top of the page, and never comes up under the pointer.
    const at = [foot.x + foot.width / 2, foot.y + foot.height / 2];
    await point(...at);
    const top = await say();
    assert.ok(top.y < middle && top.y >= body.y, `at the top of the page: ${JSON.stringify(top)}`);
    assert.ok(!holds(top, ...at));
    inWindow(top);
    if (shots) await page.screenshot({ path: join(shots, `popups-${locale}-${width}-top.png`) });
    await gone();

    // On the row just above where it would lie: that row is next, so the line still keeps away.
    await point(foot.x + foot.width / 2, foot.y - 40);
    assert.ok((await say()).y < middle, "the row above is within reach");
    await gone();

    // At the foot but far to the side, there is nothing of the line's to press by mistake: it stays at the foot.
    if (!phone) {
      await point(body.x + 12, foot.y + foot.height / 2);
      assert.ok((await say()).y > middle, "far to the side: at the foot");
    }
    assert.deepEqual(broke, []);
  });
}

for (const locale of ["zh", "en"]) {
  test(`Zirma's card (${locale}): it lies back from its figure when the pointer is where it would come out`, async (t) => {
    const browser = await chrome(t);
    const { serve } = throwawayWorld(t, "popups-says");
    const { home, base } = await serve({ modules: [todoModule] });
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    /** Something of Zirma's to say: a change that waits on the user. Each is said once, to the window open then. */
    const wait = (name) => openProposal(home.world, { title: `Add “${name}”?`, summary: `One todo: ${name}.`, now: Date.now(), steps: [{ op: "todo.add", input: { title: name }, preview: `Add the todo “${name}”` }] });
    wait("Buy milk");
    const card = (page) => page.locator(".says .speech");
    const figure = (page) => page.locator("main.page > .ask [data-zirma-anchor]");

    // The pointer away: the card starts at its figure and lies to the right of it.
    const calm = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", serviceWorkers: "block" });
    calm.setDefaultTimeout(8000);
    await calm.goto(`${base}/#p=todo.list`);
    await card(calm).waitFor();
    await calm.waitForTimeout(500);
    const usual = await card(calm).boundingBox(), from = await figure(calm).boundingBox();
    const centre = from.x + from.width / 2;
    assert.ok(usual.x + usual.width / 2 > centre, `the card lies forward of its figure: ${JSON.stringify(usual)}`);
    if (shots) await calm.screenshot({ path: join(shots, `popups-says-${locale}-usual.png`) });
    await calm.close();

    // The pointer where the card would come out: it lies back, ending at its figure, clear of the pointer.
    const busy = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: locale === "en" ? "en-US" : "zh-CN", serviceWorkers: "block" });
    busy.setDefaultTimeout(8000);
    const at = [usual.x + usual.width - 40, usual.y + usual.height / 2];
    wait("Call Sam");
    await busy.goto(`${base}/#p=todo.list`, { waitUntil: "commit" });
    await figure(busy).waitFor();
    await busy.mouse.move(...at);
    await card(busy).waitFor();
    await busy.waitForTimeout(500);
    const back = await card(busy).boundingBox();
    assert.ok(!holds(back, ...at), `clear of the pointer: ${JSON.stringify(back)}`);
    assert.ok(back.x + back.width / 2 < centre && back.x + back.width > centre, `back from its figure, still by it: ${JSON.stringify(back)}`);
    assert.ok(back.x >= 0, "in the window");
    if (shots) await busy.screenshot({ path: join(shots, `popups-says-${locale}-back.png`) });
  });
}
