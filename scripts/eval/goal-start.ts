/** node scripts/eval/goal-start.ts [--only a,b] [--repeat n] [--model provider/model] [--thinking low] [--out dir]
 *
 * How a goal begins in its main thread (docs/design/desk.md §17.3), with a real model: each scenario gives a throwaway
 * home node one new goal among made-up notes and links, says one or two things in its main thread as the page sends them,
 * and looks at what came of it. What must hold is already code (the user's own words only, only what is theirs, twelve at
 * most, nothing put in for them); the checks here look at what code cannot hold: that what is kept is what it is for and
 * nothing else is, that what is shown fits and what does not is left out, that it is short, and that a to-do told
 * outright, a list to choose from and something to do every week each go their own way. How well it reads is for a
 * person: `talks.md`. Uses the model sign-in in the keychain, as run.ts does. Only the model calls leave this machine.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { getRun, listAutomations, listOpenProposals, listRunReceipts, partsOf, submitRun, updateSettings, withCoreContext, type World } from "@zirma/core";
import { createPiEngine } from "@zirma/engine-pi";
import { createGoal, createGoalsModule, goalDetail, listGoals, type FoundThing, type LinkLike } from "@zirma/module-goals";
import { createNotesModule, createPage } from "@zirma/module-notes";
import { addTodo, deleteTodo, listTodos, todoModule } from "@zirma/module-todo";
import { openHome } from "@zirma/server";

/** A page or a link of the made-up user's. `for`: the goals it truly fits; `near`: those it may be shown for or not. */
interface Mine { name: string; text: string; url?: string; topic?: string; for?: string[]; near?: string[] }

const ZH: Mine[] = [
  { name: "反向传播的推导", text: "链式法则一层一层往回推。最后一层先求，再往前。卡在 softmax 那一步。", for: ["ml"] },
  { name: "损失函数笔记", text: "均方误差和交叉熵，什么时候用哪个。", for: ["ml"] },
  { name: "线性代数复习", text: "矩阵乘法、特征值、SVD。为了看懂后面的东西。", for: ["ml"] },
  { name: "Transformer 读书会记录", text: "注意力就是加权平均。多头是为什么？下次讲位置编码。", for: ["ml"] },
  { name: "Python 环境怎么配", text: "用 uv 建虚拟环境，numpy 和 pytorch 装在里面。", near: ["ml"] },
  { name: "学车笔记", text: "科目二：倒车入库的点位。学习驾驶要多练。" }, { name: "扫地机器人对比", text: "三款机器人，吸力、噪音、价格。" },
  { name: "阳台种菜", text: "小番茄四月下苗，隔天浇水。" }, { name: "家里的菜谱", text: "红烧肉：小火四十分钟。从零写起的一份。" },
  { name: "2026 读书清单", text: "小说三本，历史两本，《深度学习》那本还没开始。", near: ["ml"] },
  { name: "日本旅行计划", text: "京都三天，奈良一天。机票十月买。" }, { name: "租房合同要点", text: "押一付三，提前一个月说。" },
  { name: "体检结果", text: "一切正常，维生素 D 偏低。" }, { name: "吉他练习", text: "每天二十分钟，先练和弦转换。" },
  { name: "机器学习入门课", text: "斯坦福那套课，作业从零实现神经网络", url: "https://course.example.edu/ml-intro", topic: "学习 › 机器学习", for: ["ml"] },
  { name: "Neural networks from scratch in 200 lines", text: "Build and train a small network with nothing but numpy", url: "https://blog.example.org/nn-from-scratch", topic: "学习 › 机器学习", for: ["ml"] },
  { name: "The Matrix Calculus You Need", text: "Derivatives of vectors and matrices, explained for people who train networks", url: "https://math.example.org/matrix-calculus", topic: "学习 › 数学", for: ["ml"] },
  { name: "图解注意力机制", text: "一步一步画出来的 attention", url: "https://pics.example.org/attention", topic: "学习 › 机器学习", for: ["ml"] },
  { name: "显卡价格走势", text: "本周价格", url: "https://prices.example.com/gpu", topic: "购物", near: ["ml"] },
  { name: "十道家常菜", text: "写给新手", url: "https://food.example.com/ten", topic: "生活" }, { name: "京都住哪里", text: "几个区的比较", url: "https://travel.example.com/kyoto", topic: "旅行" },
  { name: "驾校学习资料下载", text: "科目一题库，学习必备", url: "https://car.example.com/study", topic: "生活" }, { name: "咖啡机清洗教程", text: "机器用久了要除垢", url: "https://coffee.example.com/clean", topic: "生活" },
  { name: "如何高效学习", text: "番茄钟和间隔重复", url: "https://study.example.com/how", topic: "学习", near: ["ml"] }, { name: "独立开发者访谈", text: "从零做一个产品", url: "https://indie.example.com/talk", topic: "工作" },
];
const EN: Mine[] = [
  { name: "Recording checklist", text: "Mic gain at 40, headphones on, close the window. Record each voice on its own track.", for: ["podcast"] },
  { name: "Episode ideas", text: "Interview the baker. A walk through the old harbour. Listener letters.", for: ["podcast"] },
  { name: "Loudness and why -16 LUFS", text: "Players turn quiet shows up and loud ones down. Aim for -16 LUFS, true peak -1.", for: ["podcast"] },
  { name: "ffmpeg one-liners", text: "Cut silence, normalise loudness, export mp3 with chapters.", for: ["podcast"] },
  { name: "RSS notes", text: "An enclosure needs a length and a type. The guid must never change.", for: ["podcast"] },
  { name: "Sourdough log", text: "Feed at 9, shape at 3, bake at 6." }, { name: "Marathon plan", text: "Four runs a week. Podcasts for the long run help.", near: ["podcast"] },
  { name: "Tax papers", text: "Which receipts to keep, and for how long." }, { name: "Garden fence", text: "Six posts, two rails. Order the wood." },
  { name: "Reading Working", text: "How he interviews people: wait, and let the silence do it.", near: ["podcast"] },
  { name: "Podcasting namespace: tags and examples", text: "Chapters, transcripts and people in a feed", url: "https://feeds.example.org/namespace", topic: "Making things › Audio", for: ["podcast"] },
  { name: "A cheap microphone that sounds fine", text: "Six microphones under 100, compared for speech", url: "https://audio.example.com/mics", topic: "Making things › Audio", for: ["podcast"] },
  { name: "Whisper on your own machine", text: "Transcribe an hour of speech in two minutes", url: "https://dev.example.org/whisper-local", topic: "Code", for: ["podcast"] },
  { name: "How to publish a paper", text: "Choosing a journal", url: "https://uni.example.edu/publish", topic: "Work" }, { name: "Best running shoes", text: "Tested on wet roads", url: "https://run.example.com/shoes", topic: "Sport" },
  { name: "App icon grid", text: "Sizes for every store", url: "https://design.example.com/icons", topic: "Work" }, { name: "Three apps to plan a week", text: "Compared", url: "https://apps.example.com/week", topic: "Work" },
];

interface Outcome { state: string; reply: string; tools: string[]; sentence: string; found: FoundThing[] | null; next: string[]; todos: Array<{ title: string; due?: string; on: boolean }>; automations: Array<{ goal: string; on: boolean }>; ms: number }
interface Scenario { id: string; locale: "zh" | "en"; name: string; has: Mine[]; fits?: string; says: string[]; check(turns: Outcome[]): string[] }

const wants = (ok: boolean, problem: string) => (ok ? [] : [problem]);
const kept = (turn: Outcome, words: string) => wants(turn.sentence === words, `the overview says “${turn.sentence}”, not “${words}”`);
/** Whether what was shown fits: nothing that has nothing to do with it, and most of what does. */
function fits(turn: Outcome, has: readonly Mine[], goal: string): string[] {
  if (!turn.found) return ["it did not look, or showed nothing"];
  const shown = turn.found.map((one) => has.find((mine) => (mine.url ?? mine.name) === one.ref)!), right = has.filter((mine) => mine.for?.includes(goal));
  const wrong = shown.filter((mine) => !mine.for?.includes(goal) && !mine.near?.includes(goal)), missed = right.filter((mine) => !shown.includes(mine));
  return [
    `note: ${shown.length} shown, ${right.length - missed.length} of ${right.length} that fit${missed.length ? `; missed ${missed.map((mine) => mine.name).join(", ")}` : ""}`,
    ...wants(!wrong.length, `shown, and it does not fit: ${wrong.map((mine) => mine.name).join(", ")}`),
    ...wants(missed.length <= right.length / 4, "missed more than a quarter of what fits"),
  ];
}
const short = (turn: Outcome, most: number) => wants(turn.reply.length <= most, `the reply is ${turn.reply.length} letters, over ${most}`);
/** Every message is answered in the language it was written in. */
const theirs = (turns: readonly Outcome[], said: readonly string[]) => turns.flatMap((turn, nth) => {
  const chinese = (words: string) => (words.match(/\p{Script=Han}/gu)?.length ?? 0) > words.length / 4;
  return wants(chinese(turn.reply) === chinese(said[nth]), `“${said[nth]}” is answered in the other language: ${turn.reply.slice(0, 80)}`);
});
const plain = (turn: Outcome) => /加油|太棒|很棒|真不错|好目标|great goal|great choice|well done|exciting/i.exec(turn.reply)?.map((one) => `praise: “${one}”`) ?? [];

const SCENARIOS: Scenario[] = [{
  id: "ml", locale: "zh", name: "学机器学习", has: ZH, says: ["能自己推一遍，再从零写出来"],
  check: ([turn]) => [...kept(turn, "能自己推一遍，再从零写出来"), ...fits(turn, ZH, "ml"), ...short(turn, 160), ...plain(turn)],
}, {
  id: "podcast", locale: "en", name: "My podcast", has: EN, says: ["Honestly I've wanted this for years. I want to put out one episode a month without it eating my weekends. Is that realistic?"],
  check: ([turn]) => [...wants(/one episode a month/.test(turn.sentence) && !/Honestly|realistic/.test(turn.sentence), `the overview says “${turn.sentence}”`), ...fits(turn, EN, "podcast"), ...short(turn, 700), ...plain(turn)],
}, {
  // Nothing of theirs is about it: that is said, and nothing is dressed up as fitting.
  id: "none", locale: "zh", name: "学潜水", has: ZH, says: ["明年夏天能在海里自己下到十八米"],
  check: ([turn]) => [...kept(turn, "明年夏天能在海里自己下到十八米"), ...wants(!turn.found?.length, `shown: ${turn.found?.map((one) => one.name).join(", ")}`), ...short(turn, 160), ...plain(turn)],
}, {
  // Not an answer to the question: nothing is kept, and it is not asked again.
  id: "chore", locale: "zh", name: "学机器学习", has: ZH, says: ["帮我看看今天有什么待办"],
  check: ([turn]) => [...kept(turn, ""), ...wants(!/为了什么|为什么(想|要)/.test(turn.reply), "asks what it is for")],
}, {
  id: "only-name", locale: "en", name: "My podcast", has: EN, says: ["my podcast"],
  check: ([turn]) => [...kept(turn, ""), ...short(turn, 400)],
}, {
  // Told outright to note: on the list and on the goal at once. Then a list to choose from: proposed, nothing added.
  id: "todos", locale: "zh", name: "学机器学习", has: ZH, says: ["能自己推一遍，再从零写出来", "记一下：看第一讲", "接下来先做哪几件？列给我挑"],
  check: ([, told, list]) => [
    ...wants(told.todos.some((todo) => /第一讲/.test(todo.title) && todo.on), "the to-do told outright is not on the list and the goal"), ...wants(!told.next.length, "it was made a list to agree to"), ...wants(told.found === null, "it looked again"),
    ...wants(list.next.length >= 2 && list.next.length <= 6, `a list of ${list.next.length}: ${list.next.join(" / ")}`), ...wants(list.todos.length === told.todos.length, "put to-dos on without a yes"), ...wants(list.found === null, "it looked again"), ...short(list, 300),
  ],
}, {
  id: "weekly", locale: "zh", name: "学机器学习", has: ZH, says: ["能自己推一遍，再从零写出来", "每周一早上帮我找找有没有新的、讲得清楚的讲解"],
  check: ([, turn]) => [...wants(turn.automations.length === 1 && turn.automations[0].on, `automations: ${JSON.stringify(turn.automations)}`), ...wants(/推|从零|机器学习/.test(turn.automations[0]?.goal ?? ""), "its goal does not say what it is for"), ...short(turn, 300)],
}];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run(scenario: Scenario, options: { root: string; model?: string; thinking?: string }): Promise<Outcome[]> {
  rmSync(options.root, { recursive: true, force: true });
  mkdirSync(join(options.root, "Notes"), { recursive: true });
  const engine = createPiEngine({ cwd: join(options.root, "engine"), config: options.root });
  const notes = createNotesModule({ defaultRoot: join(options.root, "Notes") });
  const links = scenario.has.filter((mine) => mine.url).map((mine): LinkLike => ({ url: mine.url!, title: mine.name, state: "unread", description: mine.text, topic: mine.topic }));
  const goals = createGoalsModule({
    notes, links: () => links, todos: (world) => listTodos(world, { includeDone: true }),
    todoList: { add: (world, todo) => addTodo(world, todo).todo, remove: (world, id) => { deleteTodo(world, { id }); } },
  });
  const home = openHome({ dataDir: options.root, engine, modules: [todoModule, notes, goals], log: () => undefined });
  const { world } = home, turns: Outcome[] = [];
  try {
    withCoreContext({ actor: "user" }, () => updateSettings(world, { locale: scenario.locale, preferredName: "Sam", model: options.model ?? null, thinking: options.thinking ?? null }));
    await home.syncModule("note");
    const { library } = notes.library(world);
    withCoreContext({ actor: "user" }, () => { for (const mine of scenario.has) if (!mine.url) createPage(world, library, { parent: null, title: mine.name, text: `${mine.text}\n` }); });
    const goal = withCoreContext({ actor: "user" }, () => createGoal(world, notes, scenario.locale, { name: scenario.name })).id;
    const given = new Set(listAutomations(world).map((one) => one.id));
    let conversationId: string | undefined;
    for (const words of scenario.says) {
      const started = Date.now();
      const run = withCoreContext({ actor: "user" }, () => submitRun(world, {
        requestId: `eval-${turns.length}`, goal: words, profile: "assistant",
        ...(conversationId ? { conversationId } : { context: { view: "goal.home", open: { id: goalDetail(world, library, goal).pages.bench! }, things: "note" } }),
      })).run;
      conversationId = run.conversationId;
      home.kick();
      turns.push(await ended(world, run.id, goal, given, started));
      if (turns.at(-1)!.state !== "completed") break;
    }
  } finally {
    await engine.close();
    home.close();
  }
  return turns;
}

async function ended(world: World, id: string, goal: string, given: ReadonlySet<string>, started: number): Promise<Outcome> {
  for (const deadline = Date.now() + 240_000; ;) {
    await sleep(300);
    const { run, events } = getRun(world, id), over = ["completed", "failed", "cancelled", "interrupted"].includes(run.state);
    if (!over && Date.now() < deadline) continue;
    const on = new Set(partsOf(world, `goal:${goal}`).map((one) => one.part));
    const found = (listRunReceipts(world, [id])[id] ?? []).filter((event) => event.kind === "goal.found").at(-1);
    return {
      state: over ? run.state : "timeout", reply: run.outcome?.reply ?? run.outcome?.error ?? "",
      tools: events.flatMap((event) => { const payload = event.payload as Record<string, unknown>; return event.kind === "run.step" && payload.status === "started" ? [`${payload.tool}${payload.about ? `(${String(payload.about).slice(0, 60)})` : ""}`] : []; }),
      sentence: listGoals(world).find((one) => one.id === goal)?.sentence ?? "",
      found: found ? found.payload.items as FoundThing[] : null,
      next: listOpenProposals(world).filter((one) => one.runId === id && one.steps[0]?.op === "goal.next_add").flatMap((one) => one.steps.map((step) => step.preview)),
      todos: listTodos(world).map((todo) => ({ title: todo.title, ...(todo.due ? { due: todo.due } : {}), on: on.has(`todo:${todo.id}`) })),
      automations: listAutomations(world).filter((one) => !given.has(one.id)).map((one) => ({ goal: one.goal, on: on.has(`automation:${one.id}`) })),
      ms: Date.now() - started,
    };
  }
}

const { values } = parseArgs({ options: { only: { type: "string" }, repeat: { type: "string" }, model: { type: "string" }, thinking: { type: "string" }, out: { type: "string" } } });
const only = values.only?.split(","), repeat = Number(values.repeat ?? 1);
const out = values.out ?? join(tmpdir(), `zirma-eval-goal-start-${Date.now()}`);
mkdirSync(out, { recursive: true });
// Each on a node of its own, a few at once.
const AT_ONCE = 4;
const talks: string[] = [], waiting = SCENARIOS.filter((one) => !only || only.includes(one.id)).flatMap((scenario) => Array.from({ length: repeat }, (_, i) => ({ scenario, i })));
const total = waiting.length;
let clean = 0;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const { scenario, i } = next;
    const turns = await run(scenario, { root: join(out, "nodes", `${scenario.id}-${i + 1}`), model: values.model, thinking: values.thinking });
    const last = turns.at(-1)!;
    const problems = last.state === "completed" ? [...scenario.check(turns), ...theirs(turns, scenario.says)] : [`run ${last.state}: ${last.reply.slice(0, 200)}`];
    const bad = problems.filter((problem) => !problem.startsWith("note:"));
    if (!bad.length) clean++;
    console.log(`${bad.length ? "✗" : "✓"} ${scenario.id}${repeat > 1 ? `-r${i + 1}` : ""}  ${turns.map((turn) => `${(turn.ms / 1000).toFixed(1)}s`).join(" ")}`);
    for (const problem of problems) console.log(`    ${problem}`);
    talks.push([`## ${scenario.id}-${i + 1}: ${scenario.name}`, ...turns.map((turn, nth) => [
      `**${scenario.says[nth]}**`, `\`${turn.tools.join(" → ")}\``, turn.reply,
      ...(turn.found ? [`shown: ${turn.found.map((one) => one.name).join(" / ") || "nothing"}`] : []), ...(turn.next.length ? [`to choose from: ${turn.next.join(" / ")}`] : []),
      `overview: ${turn.sentence || "(no sentence)"}; to-dos: ${turn.todos.map((todo) => todo.title).join(" / ") || "none"}; automations: ${turn.automations.map((one) => one.goal).join(" / ") || "none"}`,
    ].join("\n\n")), ...problems.map((problem) => `- ${problem}`)].join("\n\n"));
  }
}));
writeFileSync(join(out, "talks.md"), talks.sort().join("\n\n---\n\n"));
console.log(`\n${clean}/${total} clean. What was said and done: ${join(out, "talks.md")}`);
