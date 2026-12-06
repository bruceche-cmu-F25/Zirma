/** Words pasted into an empty page, and then a line the user typed under them before pressing the line's tidy: the
 * press sends the page as the paste left it, so the home node keeps the typed line word for word (tidy.ts askTidy);
 * a tidied version that loses it waits for the user's look instead of being written over the page.
 * Run with Chrome installed and ZIRMA_UI_DIR pointing at a Vite build. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createNotesModule } from "@zirma/module-notes";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  en: { pasted: ["Wednesday sync with Lin about the release", "Lin: the docs will be ready by Friday", "Me: I will build the package on Thursday", "Sam: the changelog still needs a pass", "Decision: we ship next Tuesday"], mine: "I think Tuesday is too soon.", tidied: "## Decision\n\nWe ship next Tuesday.\n" },
  zh: { pasted: ["周三和林晓对了一下发布的事", "林晓：文档周五前给", "我：周四把包打好", "小山：更新日志还要再过一遍", "结论：下周二发"], mine: "我觉得周二太赶了。", tidied: "## 结论\n\n下周二发。\n" },
};

for (const locale of ["en", "zh"]) {
  test(`Notes (${locale}): a line typed beside pasted words is kept when they are tidied`, async (t) => {
    const words = WORDS[locale];
    const browser = await chrome(t);
    const { dataDir, serve } = throwawayWorld(t, "notes-tidy-own");
    const root = join(dataDir, "Notes");
    const notes = createNotesModule({ defaultRoot: root });
    const goals = [];
    const { home, base, op } = await serve({ modules: [notes], engine: { submit: async (request) => {
      const tidy = request.tools.find((tool) => tool.name === "note_tidy");
      assert.ok(tidy, "only a tidying is asked of the model here");
      goals.push(request.goal);
      // The stand-in model tidies the pasted words and drops the line the user typed.
      return { reply: await tidy.execute({ text: words.tidied }, new AbortController().signal) };
    } } });
    const id = (await op("note.create", { title: locale === "en" ? "Release" : "发布" })).id;
    updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
    const file = () => readFileSync(join(root, `${id}.md`), "utf8");

    const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, locale: locale === "en" ? "en-US" : "zh-CN" });
    page.setDefaultTimeout(5000);
    await page.goto(`${base}/#p=note.list&item=${encodeURIComponent(id)}`);
    const doc = page.locator(".nt-doc");
    await doc.click();
    await page.evaluate((text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, words.pasted.join("\n"));
    const line = page.locator(".nt-tidy");
    await line.waitFor();
    assert.equal(await line.getAttribute("data-kind"), "offer");

    // A line of the user's own under the pasted words, then the press. The cursor goes to the end of the last pasted
    // line by a click, not a shortcut; and the line must be in the page before the press, else this tests nothing.
    await doc.locator("p", { hasText: words.pasted.at(-1) }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(words.mine);
    await doc.getByText(words.mine).waitFor();
    await line.locator(".nt-pri").click();

    // Told it is a merge into the user's notes; the version that loses their line waits, and the page keeps it.
    // The tidying is a model run through the home node's queue, not a click: on a busy machine (CI) it takes longer.
    await line.and(page.locator('[data-kind="held"]')).waitFor({ timeout: 15_000 }).catch(async (error) => {
      // Say what there was instead, so a failure on another machine can be read from its log.
      const kind = await line.getAttribute("data-kind").catch(() => null);
      const said = (await line.innerText().catch(() => "")).replace(/\s+/g, " ");
      const told = (await page.locator(".tell").allInnerTexts().catch(() => [])).join(" | ");
      throw new Error(`no held version: the tidy line is ${kind ?? "gone"} ("${said}"); said below: "${told}"; the model was asked ${goals.length} time(s); the file ${file().includes(words.mine) ? "has" : "lost"} the typed line`, { cause: error });
    });
    assert.equal(goals.length, 1);
    assert.match(goals[0], /The rest of the page is their own notes/);
    assert.ok(file().includes(words.mine), "the typed line is still in the page");
    assert.ok(words.pasted.every((said) => file().includes(said)), "and so are the pasted words");
  });
}
