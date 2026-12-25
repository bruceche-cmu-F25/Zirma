/** A theme's main thread (docs/design/desk.md §4, §4.1, §10.1, §17.3). A theme made blank, its big picture and its plan
 * pages not there, with only its plan written by hand: its own address opens its overview, and nothing is asked of a
 * model until the user asks. A question on the overview is said in the main thread, a page of its own, and Zirma is told
 * so (with the plan as it stands, the big picture as none); asked again from the overview, or in it, it goes on with the
 * same one. A draft of the big picture comes under the turn that wrote it; 「改一下」 puts it in the bar and the turn that
 * writes it again shows only what was said; 「定下」 writes the page, the draft becomes one line, and the line at the foot
 * takes it back. 「重新开始」, under its name, begins a new one, which is the main thread from then on; the one before is in
 * the same list. In Chinese and English, wide and narrow; nothing overlaps. A real home node on a throwaway world; a
 * stand-in answers for the model, writing drafts with the real tool. Run with Chrome installed and ZIRMA_UI_DIR pointing
 * at a Vite build. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createNotesModule, savePage } from "@zirma/module-notes";
import { todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";

const WORDS = {
  zh: {
    root: "目标", name: "读懂 Transformer", sentence: "三月前能把注意力讲清楚", picture: "世界观", plan: "计划", planText: "## 打底\n- 线代过一遍",
    ask1: "这件事现在到哪了？", reply1: "计划里有一段打底。", askPicture: "帮我写一页世界观", drafted: "写好了世界观的草稿。",
    draft1: "想弄明白大模型为什么能工作，不只是会用它。\n\n做到能把注意力讲给别人听，算好。\n\n不追新论文，先把原论文和它背后的基础弄扎实。\n\n每周留两个晚上，一次读一节。",
    change: "加一句：能自己写一个小的", draft2: "想弄明白大模型为什么能工作，不只是会用它。\n\n做到两件事算好：能把注意力讲给别人听；能自己写一个小的。",
    changeSay: "世界观哪里要改？说一句…", revisePrefix: "修改你之前的提议", agreed: "世界观定下了", undo: "撤销",
    over: "总览", main: "主线", newTalk: "重新开始", askNew: "换个话题：先读哪篇？", replyNew: "先读原论文。", askAgain: "那之后呢？", replyAgain: "再写一个小的。",
  },
  en: {
    root: "Goals", name: "Transformers", sentence: "Explain attention by March", picture: "Big picture", plan: "Plan", planText: "## Basics\n- Linear algebra once over",
    ask1: "Where does this stand?", reply1: "The plan has a part on basics.", askPicture: "Write me a big picture page", drafted: "Drafted the big picture.",
    draft1: "I want to see why large models work, not only use them.\n\nGood: I can explain attention to someone.\n\nNo chasing new papers. The original paper and the basics under it first.\n\nTwo evenings a week, one part at a time.",
    change: "Add: I can write a small one", draft2: "I want to see why large models work, not only use them.\n\nGood: I can explain attention, and write a small one.",
    changeSay: "What should change in the big picture? Say it…", revisePrefix: "Change your earlier proposal", agreed: "Big picture agreed", undo: "Undo",
    over: "Overview", main: "Main thread", newTalk: "Start over", askNew: "Another thing: which paper first?", replyNew: "The original paper.", askAgain: "And after that?", replyAgain: "Write a small one.",
  },
};

/** Words that overlap other words or lie outside the window, on the overview, its conversation and the bar. */
const untidy = (page) => page.evaluate(() => {
  const seen = [];
  for (const root of document.querySelectorAll(".goals, .notes:not(.notes .notes), .sidebar .nt-side, main.page > .ask")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!node.textContent.trim() || getComputedStyle(el).visibility === "hidden" || el.closest("[hidden]") || !el.getClientRects().length) continue;
      // The one-time hint over the bar's + floats over the page by design.
      if (el.closest(".pick-tip")) continue;
      let hidden = false;
      let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
      for (let up = el; up && up !== document.body; up = up.parentElement) {
        const shown = getComputedStyle(up);
        if (shown.visibility === "hidden" || shown.opacity === "0") { hidden = true; break; }
        if (shown.overflowX === "visible" && shown.overflowY === "visible") continue;
        const edge = up.getBoundingClientRect();
        clip = { left: Math.max(clip.left, edge.left), top: Math.max(clip.top, edge.top), right: Math.min(clip.right, edge.right), bottom: Math.min(clip.bottom, edge.bottom) };
      }
      if (hidden) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        const box = { left: Math.max(rect.left, clip.left), top: Math.max(rect.top, clip.top), right: Math.min(rect.right, clip.right), bottom: Math.min(rect.bottom, clip.bottom) };
        if (box.right - box.left >= 1 && box.bottom - box.top >= 1) seen.push({ el, box, text: node.textContent.trim().slice(0, 24) });
      }
    }
  }
  const overlaps = [], outside = [];
  for (let i = 0; i < seen.length; i++) {
    const a = seen[i];
    if (a.box.right > innerWidth + 1 || a.box.left < -1) outside.push(a.text);
    for (let j = i + 1; j < seen.length; j++) {
      const b = seen[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 2 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 3) overlaps.push(`${a.text} | ${b.text}`);
    }
  }
  return { overlaps, outside, sideways: document.documentElement.scrollWidth > innerWidth + 1 };
});
const TIDY = { overlaps: [], outside: [], sideways: false };

/** A throwaway world with one blank thing whose plan is written by hand, and a stand-in for the model that answers a
 * question, drafts the big picture when asked for one, and writes it again when asked to change it. It keeps what each
 * turn was told and which conversation it was in. */
async function open(t, locale, width, height = 820) {
  const browser = await chrome(t);
  const { dataDir, serve } = throwawayWorld(t, "goal-thread");
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const goals = createGoalsModule({ notes });
  const w = WORDS[locale];
  const asked = [];
  const { home, base, op } = await serve({ modules: [todoModule, notes, goals], engine: { submit: async (request, signal) => {
    asked.push({ goal: request.goal, context: request.context, thread: request.thread, instructions: request.instructions });
    const draft = (params) => request.tools.find((tool) => tool.name === "goal_draft").execute(params, signal);
    if (request.goal.startsWith(w.revisePrefix)) { await draft({ page: "picture", text: w.draft2 }); return { reply: w.drafted }; }
    if (request.goal === w.askPicture) { await draft({ page: "picture", text: w.draft1 }); return { reply: w.drafted }; }
    if (request.goal === w.askNew) return { reply: w.replyNew };
    if (request.goal === w.askAgain) return { reply: w.replyAgain };
    return { reply: w.reply1 };
  } } });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  const thing = (await op("goal.create", { name: w.name, sentence: w.sentence })).id;
  const folder = `${w.root}/${w.name}`;
  // Only the plan written, by hand.
  const { page: plan } = await op("goal.page", { id: thing, which: "route" });
  const { library, id: libraryId } = notes.library(home.world);
  const read = library.read(plan);
  assert.ok(savePage(home.world, library, libraryId, { library: libraryId, id: plan, base: read.fp, text: `${read.text.trimEnd()}\n${w.planText}\n` }).ok);

  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN" });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const broke = [];
  page.on("pageerror", (error) => broke.push(error.message));
  return {
    page, base, w, broke, thing, folder, asked,
    /** The bar under the overview, while that is what shows. */
    field: page.locator("main.page > .ask .ask-form [role=combobox]"),
    /** The main thread, open in the middle, and the bar at its foot. */
    talk: page.locator(".dk-sheet.dk-talk"),
    talkField: page.locator(".dk-sheet.dk-talk > .dk-ask .ask-form [role=combobox]"),
    item: () => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item")),
    /** A page of the folder as its file says, without its properties; empty while there is none. */
    file: (name) => { const path = join(dataDir, "Notes", `${folder}/${name}.md`); return existsSync(path) ? readFileSync(path, "utf8").replace(/^---\n[\s\S]*?\n---\n/, "") : ""; },
    async got(count) {
      const until = Date.now() + 6000;
      while (asked.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(asked.length, count, "the turn reached the engine");
      return asked[count - 1];
    },
    shot: async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `goal-thread-${locale}-${width}-${name}.png`) }); },
  };
}

/** Waits until `check` holds, or fails with `message` after a few seconds. */
async function until(check, message) {
  for (const end = Date.now() + 5000; Date.now() < end;) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(message);
}

for (const locale of ["zh", "en"]) {
  for (const width of [1180, 760]) {
    test(`The main thread (${locale}, ${width}px): asked on the overview, gone on with from there; a draft changed, agreed and taken back under its turn; 「重新开始」 begins a new one`, async (t) => {
      const desk = await open(t, locale, width);
      const { page, base, w, broke, thing, folder, field, talk, talkField, got } = desk;
      const tidy = async (message) => assert.deepEqual(await untidy(page), TIDY, message);
      /** A row at the top of the side, its overview or its main thread, pressed: out of the drawer where it is one. */
      const press = async (name) => {
        const chip = page.locator(".dk-chip");
        if (await chip.count()) await chip.first().click();
        await page.locator(".gl-nav button", { hasText: name }).click();
        await until(async () => !(await page.locator(".notes[data-drawer]").count()), "the drawer folded away");
        await page.waitForTimeout(300);
      };

      // Its own address opens its overview, though neither page of the main thread has words yet: no interview, nothing
      // asked of a model.
      await page.goto(`${base}/#p=goal.home&item=${thing}`);
      await page.locator(".ov").waitFor();
      assert.equal(await desk.item(), thing);
      await field.waitFor();
      assert.equal(desk.asked.length, 0);
      await tidy("the overview");
      await desk.shot("1-overview");

      // A question on the overview: about the thing (its cover is what is open), the main thread, with the plan as it stands
      // and no big picture, and no interview asked for.
      await field.fill(w.ask1);
      await field.press("Enter");
      const first = await got(1);
      assert.ok(first.context.open.id.startsWith(`${folder}/`), JSON.stringify(first.context.open));
      assert.match(first.instructions, /main thread of one of the user's long-term things/);
      assert.match(first.instructions, /The method, as it stands:\n## /);
      assert.match(first.instructions, /The big picture: none\./);
      assert.match(first.instructions, /Do not interview them/);
      await talk.locator(".conversation").getByText(w.reply1).waitFor();

      // Asked again on the overview: it goes on with the same conversation, which fills the middle with both turns.
      assert.equal(await desk.item(), `${thing}/t/main`);
      await press(w.over);
      await field.fill(w.askPicture);
      await field.press("Enter");
      const second = await got(2);
      assert.equal(second.thread, first.thread, "the same conversation");
      assert.match(second.instructions, /main thread/);
      await talk.locator(".conversation").getByText(w.ask1).waitFor();

      // The draft of the big picture, under the turn that wrote it; the page not written.
      const draft = talk.locator(".th-draft");
      await draft.waitFor();
      assert.equal(await draft.locator(".th-draft-head b").textContent(), w.picture);
      assert.equal(desk.file(w.picture).trim(), "");
      // A long draft shows its start until opened.
      await draft.locator(".th-more").click();
      assert.equal(await draft.getAttribute("data-open"), "true");
      await tidy("a draft, open");
      await desk.shot("2-draft");

      // 「改一下」: the draft goes in the bar, which asks what should change; the turn that writes it again shows only
      // what was said, and the new draft takes the old one's place.
      await draft.locator(".nt-btn", { hasText: locale === "zh" ? "改一下" : "Change it" }).click();
      await until(async () => (await talkField.getAttribute("placeholder")) === w.changeSay, "the bar asks what should change");
      await tidy("a draft in the bar");
      await talkField.fill(w.change);
      await talkField.press("Enter");
      const third = await got(3);
      assert.ok(third.goal.startsWith(w.revisePrefix));
      assert.equal(third.thread, first.thread);
      await talk.locator(".said", { hasText: w.change }).waitFor();
      await until(async () => !(await talk.locator(".said").allTextContents()).some((one) => one.includes(w.revisePrefix)), "the turn shows only what was said");
      await until(async () => (await talk.locator(".th-draft").count()) === 1 && (await talk.locator(".th-draft .th-draft-body").textContent()).includes(w.draft2.split("\n\n")[1].slice(0, 12)), "the new draft took the old one's place");

      // 「定下」: the page is written; the draft is one line; the line at the foot takes it back.
      await talk.locator(".th-draft .nt-pri").click();
      await talk.locator(".th-receipt").waitFor();
      assert.ok((await talk.locator(".th-receipt span").textContent()).startsWith(w.agreed));
      await talk.locator(".th-draft").waitFor({ state: "detached" });
      await until(() => desk.file(w.picture).trim() === w.draft2, "the big picture is written");
      await tidy("agreed");
      await desk.shot("3-agreed");
      const told = page.locator(".tell", { hasText: w.agreed });
      await told.waitFor();
      await told.getByRole("button", { name: w.undo }).click();
      await until(() => !desk.file(w.picture).includes(w.draft2.split("\n\n")[1].slice(0, 12)), "taken back");
      // The plan the user wrote is as it was.
      assert.ok(desk.file(w.plan).includes(w.planText), desk.file(w.plan));

      // 「重新开始」, under its name: nothing is said in it yet, and the next question begins a new one, the main thread
      // from then on. The one before is in the same list, by its first question.
      await talk.locator(".talk-head-pick").click();
      await page.locator(".talks-menu").getByRole("menuitem", { name: w.newTalk }).click();
      await talk.locator(".dk-talk-blank").waitFor();
      assert.equal(await talk.locator(".talk-head-title").textContent(), w.main);
      await tidy("nothing said in it yet");
      await desk.shot("4-anew");
      await talkField.fill(w.askNew);
      await talkField.press("Enter");
      const fourth = await got(4);
      assert.notEqual(fourth.thread, first.thread, "a new conversation");
      assert.match(fourth.instructions, /main thread/);
      await talk.locator(".conversation").getByText(w.replyNew).waitFor();
      await press(w.over);
      await field.fill(w.askAgain);
      await field.press("Enter");
      const fifth = await got(5);
      assert.equal(fifth.thread, fourth.thread, "it goes on with the new one");
      await talk.locator(".conversation").getByText(w.replyAgain).waitFor();
      await tidy("the new main thread");
      await talk.locator(".talk-head-pick").click();
      await page.locator(".talks-menu").getByText(w.ask1).click();
      await talk.locator(".conversation").getByText(w.reply1).waitFor();
      assert.equal(await desk.item(), `${thing}/t/${first.thread}`, "the one before, by its own address");
      assert.deepEqual(broke, []);
    });
  }
}
