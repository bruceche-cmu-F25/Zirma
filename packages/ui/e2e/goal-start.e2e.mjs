/** How a theme begins (docs/design/desk.md §17.3). A new one asks only its name and opens on its main thread, where a line
 * the page wrote asks what it is for and the bar has the cursor; something dragged there is taken in and nothing opens.
 * What the user says goes to the top of the overview as they wrote it, and can be taken back from under the turn; under
 * it also what Zirma found in their notes and links, each taken with its ＋; a to-do told outright, and a list to choose
 * from, whose rest goes on the list and comes off it again; and a line for what an automation came back with, with a dot
 * in the side while it is not seen. With no model that answers, the same words go up by hand and what has them in it is
 * listed. In Chinese and English, wide and narrow; nothing overlaps. A real home node on a throwaway world; a stand-in
 * answers for the model with the real tools. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { createAutomation, updateSettings } from "@zirma/core";
import { createGoalsModule } from "@zirma/module-goals";
import { createLinksModule, listClips } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { addTodo, deleteTodo, listTodos, todoModule } from "@zirma/module-todo";
import { chrome, throwawayWorld } from "./browser.mjs";
import { untidy } from "./goalWorld.mjs";

const WORDS = {
  zh: {
    name: "学机器学习", first: "「学机器学习」是为了什么？一句话就行。", drop: "手里已经有的，直接拖进来。", keep: "收进「学机器学习」", say: "能自己推一遍，再从零写出来！", kept: "能自己推一遍，再从零写出来！", reply: "找到两样。",
    derive: "反向传播的推导", other: "买菜", link: "机器学习入门课", worded: "写到总览最上面了", undo: "撤回", takeBack: "撤销", putWord: "把这句写到总览最上面", letter: "按字面找的",
    tell: "记一下：看第一讲", told: "记下了：看第一讲", lecture: "看第一讲", ask: "接下来先做哪几件？", list: ["配好环境", "复习线性代数", "买一本书"], set: "放进接下来 2 件",
    auto: "每周的新讲解", came: "这周有两篇", failed: "这次没做成", close: "关掉", main: "主线", over: "总览", fresh: "有新的回复",
  },
  en: {
    name: "Machine learning", first: "What is “Machine learning” for? One sentence is enough.", drop: "Drag in what you already have.", keep: "Take into “Machine learning”", say: "Derive it by hand, then write it from scratch!", kept: "Derive it by hand, then write it from scratch!", reply: "Two things.",
    derive: "Deriving backpropagation", other: "Groceries", link: "A first course in machine learning", worded: "At the top of the overview now", undo: "Undo", takeBack: "Undo", putWord: "Put this at the top of the overview", letter: "Found by the words alone",
    tell: "Note: read lecture one", told: "Noted: Read lecture one", lecture: "Read lecture one", ask: "What should I do first?", list: ["Set up the tools", "Go over linear algebra", "Buy a book"], set: "2 added to next up",
    auto: "New explanations every week", came: "Two new ones this week", failed: "Didn’t work this time", close: "Close", main: "Main thread", over: "Overview", fresh: "New reply",
  },
};
const COURSE = "https://course.example.edu/ml";
const TIDY = { overlaps: [], outside: [], sideways: false };

async function until(check, message) {
  for (const end = Date.now() + 5000; Date.now() < end;) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(message);
}

/** The world: two notes and a link of the user's, and a stand-in that does what is said, or fails at everything. */
async function open(t, { locale, width, height = 820, answers = true, colorScheme = "light" }) {
  const w = WORDS[locale], browser = await chrome(t), { dataDir, serve } = throwawayWorld(t, "goal-start");
  const notes = createNotesModule({ defaultRoot: join(dataDir, "Notes") });
  const goals = createGoalsModule({
    notes, todos: (world) => listTodos(world, { includeDone: true }), links: (world) => listClips(world),
    todoList: { add: (world, todo) => addTodo(world, todo).todo, remove: (world, id) => { deleteTodo(world, { id }); } },
  });
  const { home, base, op } = await serve({ modules: [todoModule, notes, goals, createLinksModule({ dir: join(dataDir, "links"), fetchCard: async () => null })], engine: { submit: async (request, signal) => {
    if (!answers) throw new Error("no model");
    const use = (name, params) => request.tools.find((tool) => tool.name === name).execute(params, signal);
    if (request.goal === w.say) {
      await use("goal_purpose", { words: w.kept.replace(/[，,！!]/g, " ") });
      await use("goal_look", { words: [w.derive, w.link] });
      await use("goal_offer", { items: [`page:${w.derive}`, COURSE] });
      return { reply: w.reply };
    }
    if (request.goal === w.tell) {
      const made = await use("todo_add", { title: w.lecture });
      const id = listTodos(home.world).find((todo) => todo.title === w.lecture)?.id;
      assert.ok(id, String(made));
      await use("goal_attach", { goal: w.name, part: `todo:${id}` });
      return { reply: w.reply };
    }
    if (request.goal === w.ask) { await use("goal_next", { todos: w.list.map((title) => ({ title })) }); return { reply: w.reply }; }
    return { reply: `## ${w.came}\n\n- x` };
  } } });
  updateSettings(home.world, { locale, firstRunAt: new Date().toISOString() });
  await op("note.create", { parent: null, title: w.derive });
  await op("note.create", { parent: null, title: w.other });
  await op("link.save", { url: COURSE, title: w.link });
  const context = await browser.newContext({ viewport: { width, height }, locale: locale === "en" ? "en-US" : "zh-CN", colorScheme });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const page = await context.newPage(), broke = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", (error) => broke.push(error.message));
  const talk = page.locator(".dk-sheet.dk-talk"), field = talk.locator(".dk-ask .ask-form [role=combobox]");
  let nth = 0;
  return {
    home, base, op, page, w, broke, talk, field,
    item: () => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("item")),
    /** The theme as the home node has it. */
    goal: async () => (await (await fetch(`${base}/api/state`)).json()).modules.goal.goals[0],
    kept: async (id) => (await (await fetch(`${base}/api/queries/goal.things`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: { id } }) })).json()).result.kept,
    todos: () => listTodos(home.world).map((todo) => todo.title).toSorted(),
    async say(words) { await field.fill(words); await field.press("Enter"); await talk.locator(".said", { hasText: words }).waitFor(); },
    /** An automation run now. */
    async run(id, requestId) {
      const ran = await fetch(`${base}/api/automations/${id}/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId }) });
      assert.ok(ran.ok, `${ran.status} ${await ran.text()}`);
    },
    /** A row at the top of the side, out of its drawer where it is one. */
    async press(name) {
      const chip = page.locator(".dk-chip");
      if (await chip.count()) await chip.first().click();
      await page.locator(".gl-nav button", { hasText: name }).first().click();
      await until(async () => !(await page.locator(".notes[data-drawer]").count()), "the drawer folded away");
      await page.waitForTimeout(300);
    },
    async tidy(name) {
      assert.deepEqual(await untidy(page), TIDY, name);
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `goal-start-${locale}-${width}${colorScheme === "dark" ? "-dark" : ""}${answers ? "" : "-none"}-${++nth}.png`) });
    },
    /** The card for a new theme, its name written and sent; on its main thread then, with the page's line and the cursor in
     * the bar. */
    async begin() {
      await page.goto(`${base}/#p=goal.home&item=new`);
      await page.locator(".gl-card input").fill(w.name);
      await page.locator(".gl-card input").press("Enter");
      await talk.locator(".dk-talk-blank").getByText(w.first).waitFor();
      assert.ok((await talk.locator(".dk-talk-blank").textContent()).includes(w.drop));
      assert.match(await this.item(), /\/t\/main$/);
      await until(() => field.evaluate((element) => element === document.activeElement), "the cursor is in the bar");
      return (await this.goal()).id;
    },
  };
}

for (const { locale, width, colorScheme } of [{ locale: "zh", width: 1180 }, { locale: "en", width: 1180, colorScheme: "dark" }, { locale: "zh", width: 760 }, { locale: "en", width: 900 }]) {
  test(`A theme begins (${locale}, ${width}px): asked what it is for, the words kept, what they have found, to-dos and results under their turns`, async (t) => {
    const theme = await open(t, { locale, width, colorScheme }), { page, w, talk, op, home } = theme;
    const id = await theme.begin();
    await theme.tidy("the line");

    // Something let go there is the theme's, and the thread stays where it is.
    const come = await page.evaluateHandle((url) => { const data = new DataTransfer(); data.setData("text/uri-list", url); data.setData("text/plain", url); return data; }, COURSE);
    await talk.dispatchEvent("dragenter", { dataTransfer: come });
    const zone = page.locator(".dk-zone");
    await zone.waitFor();
    assert.deepEqual(await zone.allTextContents(), [w.keep]);
    await theme.tidy("something held over it");
    await zone.dispatchEvent("drop", { dataTransfer: come });
    await until(async () => (await theme.kept(id)).length === 1, "it was taken in");
    assert.match(await theme.item(), /\/t\/main$/);

    // What it is for: at the top of the overview, as written; found: one is the theme's already, so only the other shows.
    await theme.say(w.say);
    await talk.getByText(w.worded).waitFor();
    assert.equal((await theme.goal()).sentence, w.kept);
    const found = talk.locator(".th-found li");
    assert.deepEqual(await found.locator(".th-found-name > span:nth-of-type(2)").allTextContents(), [w.derive]);
    assert.equal(await talk.locator(".receipts li").count(), 0, "said under the turn, not listed as well");
    await theme.tidy("kept and found");
    await found.first().locator(".th-found-take").click();
    await until(async () => (await theme.kept(id)).length === 2, "taken with its ＋");
    assert.equal(await found.first().locator(".th-found-take").getAttribute("aria-pressed"), "true");
    await found.first().locator(".th-found-take").click();
    await until(async () => (await theme.kept(id)).length === 1, "and put back");

    // Taken back: the line goes, and the overview asks again.
    await talk.locator(".th-receipt", { hasText: w.worded }).getByRole("button", { name: w.undo }).click();
    await until(async () => (await theme.goal()).sentence === "", "taken back");
    await talk.getByText(w.worded).waitFor({ state: "detached" });

    // A to-do told outright is on the list; taken back, it is off it and its line is gone.
    await theme.say(w.tell);
    const told = talk.locator(".th-receipt", { hasText: w.told });
    await told.waitFor();
    assert.deepEqual(theme.todos(), [w.lecture]);
    await theme.tidy("told outright");
    await told.getByRole("button", { name: w.undo }).click();
    await told.waitFor({ state: "detached" });
    assert.deepEqual(theme.todos(), []);

    // A list to choose from: nothing on it is the user's until they say yes, without what they unticked.
    await theme.say(w.ask);
    const list = talk.locator(".th-next");
    await list.waitFor();
    assert.deepEqual(await list.locator("[role=checkbox] > span").allTextContents(), w.list);
    assert.deepEqual(theme.todos(), []);
    await list.getByRole("checkbox", { name: w.list[2] }).click();
    assert.equal(await list.getByRole("checkbox", { name: w.list[2] }).getAttribute("aria-checked"), "false");
    await theme.tidy("a list to choose from");
    await list.locator(".nt-pri").click();
    await talk.locator(".th-receipt", { hasText: w.set }).waitFor();
    assert.equal(await list.count(), 0);
    assert.deepEqual(theme.todos(), w.list.slice(0, 2).toSorted());
    await theme.tidy("agreed");
    await page.locator(".tell").getByRole("button", { name: w.takeBack }).click();
    await until(() => theme.todos().length === 0, "taken back together");

    // An automation of the theme's comes back while the overview shows: a dot in the side, and a line in the thread.
    const rule = createAutomation(home.world, { name: w.auto, goal: "x", schedule: { at: "09:00", days: [1] } });
    await op("goal.attach", { id, part: `automation:${rule.id}` });
    await theme.press(w.over);
    await theme.run(rule.id, "run-now");
    const dot = page.locator(`.gl-nav [aria-label="${w.fresh}"]`);
    await dot.waitFor({ state: "attached" });
    await page.waitForTimeout(400);
    await theme.tidy("a dot in the side");
    await theme.press(w.main);
    const result = talk.locator(".th-result");
    await result.waitFor();
    assert.equal(await result.locator("b").textContent(), w.auto);
    assert.equal(await result.locator("span").textContent(), w.came);
    assert.equal(await dot.count(), 0, "seen");
    await theme.tidy("a result");
    // Run again with the thread in view: the line is the newer one's, and nothing pops up to say the same.
    const was = await result.getAttribute("data-notice-item"), cards = page.locator(".says");
    if (await cards.count()) await cards.getByRole("button", { name: w.close }).click();
    await cards.waitFor({ state: "detached" });
    await theme.run(rule.id, "run-again");
    await until(async () => (await result.count()) === 1 && (await result.getAttribute("data-notice-item")) !== was, "the line is the newer one's");
    await page.waitForTimeout(500);
    assert.equal(await cards.count(), 0, "in view: no card about it");
    await result.click();
    await until(async () => /\/t\/(?!main$)/.test(await theme.item()), "the result opens in its own conversation");
    await talk.getByText(w.came).first().waitFor();
    assert.deepEqual(theme.broke, []);
  });
}

for (const { locale, width } of [{ locale: "zh", width: 1180 }, { locale: "en", width: 760 }]) {
  test(`With no model (${locale}, ${width}px) a theme begins too: the words go up by hand, and what has them in it is listed`, async (t) => {
    const theme = await open(t, { locale, width, answers: false }), { w, talk } = theme;
    const id = await theme.begin();
    // An automation came to nothing before anything was said: its line is there, and stays once something is.
    const rule = createAutomation(theme.home.world, { name: w.auto, goal: "x", schedule: { at: "09:00", days: [1] } });
    await theme.op("goal.attach", { id, part: `automation:${rule.id}` });
    await theme.run(rule.id, "run-now");
    const result = talk.locator(".th-result");
    await talk.locator(".dk-talk-blank .th-result").waitFor();
    assert.deepEqual([await result.locator("b").textContent(), await result.locator("span").textContent()], [w.auto, w.failed]);
    await theme.tidy("a result in the empty thread");
    await theme.say(w.say);
    await talk.getByText(w.letter).waitFor();
    assert.equal(await result.count(), 1, "still there");
    const found = talk.locator(".th-found li");
    assert.ok((await found.locator(".th-found-name > span:nth-of-type(2)").allTextContents()).includes(w.link));
    assert.ok(!(await talk.locator(".th-found").textContent()).includes(w.other));
    await theme.tidy("by the letter");
    await talk.getByRole("button", { name: w.putWord }).click();
    await talk.getByText(w.worded).waitFor();
    assert.equal((await theme.goal()).sentence, w.say);
    await found.filter({ hasText: w.link }).locator(".th-found-take").click();
    await until(async () => (await theme.kept(id)).length === 1, "taken with its ＋");
    assert.ok((await found.count()) >= 1, "the list stays as it is");
    await theme.tidy("taken");
    await talk.locator(".th-receipt", { hasText: w.worded }).getByRole("button", { name: w.undo }).click();
    await talk.getByRole("button", { name: w.putWord }).waitFor();
    assert.equal((await theme.goal()).sentence, "");
    assert.deepEqual(theme.broke, []);
  });
}
