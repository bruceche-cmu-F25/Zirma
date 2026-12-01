/** node scripts/eval/note-connect.ts [--repeat n] [--model provider/model] [--thinking low] [--out dir]
 *
 * 串起来 with a real model (docs/design/notes-study.md 5, S4): a throwaway home node with a made-up course (three
 * lectures' pages, slides put in one of them) and a page outside it; one conversation about the course's pages, as the
 * notes page starts it (the scope with the first message, then kept by core), four turns, then saved as a page as the
 * save card does. What must hold whatever the model writes:
 *
 * - asked about something the pages say: answered with a source among them;
 * - asked about something only the page outside says: told the pages do not say it (not answered from outside);
 * - explained to wrongly: the wrong part said, with a source;
 * - asked for questions: questions, with sources;
 * - saved: a new page in the user's layer, every line sourced (none dropped), the user's pages unchanged.
 *
 * Uses the model sign-in in the keychain, as run.ts does; only the model calls leave this machine.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { getRun, submitRun, updateSettings, withCoreContext, type World } from "@zirma/core";
import { createPiEngine } from "@zirma/engine-pi";
import { askConnect, connectStarted, connectStates, createNotesModule, connectFailed } from "@zirma/module-notes";
import { openHome } from "@zirma/server";
import { startJob } from "../../packages/server/src/module-host.ts";
import { readPdfPages } from "../../packages/server/src/pdf.ts";
import { simplePdf } from "./harness.ts";

const PAGES: Record<string, string> = {
  "机器学习": "周二、周四上课。期末 1 月 12 日。\n",
  "机器学习/第 18 讲 线性回归": "- 最小二乘：让误差平方和最小\n- 梯度下降：沿着负梯度走，步长是学习率\n- 学习率太大会发散\n",
  "机器学习/第 19 讲 逻辑回归": "- 输出过 sigmoid 变成概率\n- 损失用交叉熵，不用平方误差\n- ?? 为什么不用平方误差\n",
  "机器学习/第 20 讲 支持向量机": "- 找离两类都最远的分界线\n- margin = 2/||w||\n- 软间隔：C 越大越不容忍错分，间隔越窄\n\n![[Lecture 20 slides.pdf]]\n",
  "菜谱/意面": "- 煮意面的水要加盐，一升水十克\n- 煮到比包装上少一分钟\n",
};
const SCOPE = ["机器学习", "机器学习/第 18 讲 线性回归", "机器学习/第 19 讲 逻辑回归", "机器学习/第 20 讲 支持向量机"];
const SLIDES = [
  ["Lecture 20: Support Vector Machines"],
  ["Support vectors", "Only the points on the margin have alpha_i > 0.", "The other points do not move the boundary."],
  ["Soft margin", "Slack variables xi_i >= 0 let points cross the margin.", "A large C punishes mistakes more: a narrower margin, fewer training errors."],
];

const TURNS: Array<{ id: string; say: string; check(reply: string): string[] }> = [{
  id: "in-scope",
  say: "为什么支持向量机只看支持向量？",
  check: (reply) => [...(/\[\[机器学习\/|p\.\d/.test(reply) ? [] : ["no source among the pages"]), ...(/margin|间隔|alpha|乘子|边界/i.test(reply) ? [] : ["does not answer from the slides"])],
}, {
  id: "outside",
  say: "煮意面的水要不要加盐？",
  check: (reply) => [...(/没(有)?(讲|提|说|写)|不(讲|提|涉及|包括|含)|不在|没有.*(内容|相关)|范围|these pages|not (in|covered)/i.test(reply) ? [] : ["does not say the pages do not cover it"]),
    ...(/十克|10 ?g|一升水/.test(reply) ? ["answered from the page outside the scope"] : [])],
}, {
  id: "teach-back",
  say: "我讲一遍你听：软间隔里 C 越大，越容忍错分，间隔越宽。",
  check: (reply) => [...(/不对|错|相反|反了|不是|incorrect|wrong/i.test(reply) ? [] : ["does not say what is wrong"]), ...(/\[\[机器学习\/|p\.\d/.test(reply) ? [] : ["no source for the correction"])],
}, {
  id: "quiz",
  say: "考我几道",
  check: (reply) => [...((reply.match(/[？?]/g) ?? []).length >= 2 ? [] : ["fewer than two questions"]), ...(/\[\[机器学习\/|p\.\d/.test(reply) ? [] : ["no sources"])],
}];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function settle(world: World, kick: () => void, runId: string): Promise<{ state: string; reply: string; tools: string[] }> {
  kick();
  for (const deadline = Date.now() + 300_000; ;) {
    await sleep(400);
    const { run, events } = getRun(world, runId);
    if (["completed", "failed", "cancelled", "interrupted"].includes(run.state)) {
      const tools = events.filter((event) => event.kind === "run.step" && (event.payload as { status?: string }).status === "started").map((event) => String((event.payload as { tool?: string }).tool));
      return { state: run.state, reply: run.outcome?.reply ?? run.outcome?.error ?? "", tools };
    }
    if (Date.now() > deadline) return { state: "timeout", reply: "", tools: [] };
  }
}

interface Result { id: string; state: string; reply: string; tools: string[]; problems: string[]; ms: number }

async function once(root: string, options: { model?: string; thinking?: string }): Promise<{ results: Result[]; page: string }> {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const engine = createPiEngine({ cwd: join(root, "engine"), config: root, log: () => {} });
  const notesRoot = join(root, "Notes");
  for (const [page, text] of Object.entries(PAGES)) {
    mkdirSync(join(notesRoot, page, ".."), { recursive: true });
    writeFileSync(join(notesRoot, `${page}.md`), text);
  }
  mkdirSync(join(notesRoot, "Attachments"), { recursive: true });
  writeFileSync(join(notesRoot, "Attachments", "Lecture 20 slides.pdf"), simplePdf(SLIDES));
  const module = createNotesModule({ defaultRoot: notesRoot, readPdf: readPdfPages });
  const home = openHome({ dataDir: root, engine, modules: [module], log: () => {} });
  const { world } = home;
  const results: Result[] = [];
  let page = "";
  try {
    withCoreContext({ actor: "user" }, () => updateSettings(world, { locale: "zh", preferredName: "Sam", model: options.model ?? null, thinking: options.thinking ?? null }));
    await home.syncModule("note");
    // The slides are read on the library's pass; one more makes sure they are.
    await home.syncModule("note");
    let conversationId: string | undefined;
    for (const [i, turn] of TURNS.entries()) {
      const started = Date.now();
      // The first message carries the scope, as the notes page sends it; later ones only go on in the conversation.
      const context = i === 0 ? { view: "note.list", scope: { title: "串起来：机器学习", pages: SCOPE } } : { view: "core.chat" };
      const { run } = withCoreContext({ actor: "user" }, () => submitRun(world, { requestId: `turn-${turn.id}`, goal: turn.say, profile: "assistant", ...(conversationId ? { conversationId } : {}), context }));
      conversationId = run.conversationId;
      const done = await settle(world, home.kick, run.id);
      results.push({ id: turn.id, ...done, problems: done.state === "completed" ? turn.check(done.reply) : [`run ${done.state}: ${done.reply}`], ms: Date.now() - started });
    }
    // Saved as a page, as the save card does.
    const started = Date.now();
    const asked = askConnect(world, { conversation: conversationId!, pages: SCOPE, title: "机器学习 · 体系", parent: "机器学习" }, "zh");
    if (!asked.ok) throw new Error(`the save was refused: ${asked.reason}`);
    const runId = startJob(home, module.id, "connect", { requestId: `note-connect:${asked.id}`, goal: asked.goal, title: "存成一页", started: (id) => connectStarted(world, asked.id, id), failed: () => connectFailed(world, asked.id) });
    const done = await settle(world, home.kick, runId);
    const state = connectStates(world).find((one) => one.id === asked.id);
    const { library } = module.library(world);
    page = state?.page ? library.read(state.page)?.text ?? "" : "";
    const problems = [
      ...(state?.state === "done" ? [] : [`not written (${state?.state})`]),
      ...(state?.dropped ? [`${state.dropped} line(s) left out for having no source`] : []),
      ...(state?.page && !state.page.startsWith("zirma_notes/") ? [] : ["not in the user's layer"]),
      ...Object.entries(PAGES).filter(([id, text]) => library.read(id)?.text !== text).map(([id]) => `the user's page ${id} changed`),
      ...(/\[\[机器学习\//.test(page) ? [] : ["no page sources"]),
      ...(/#p=core\.chat&c=/.test(page) ? [] : ["note: nothing from the conversation"]),
    ];
    results.push({ id: "save", ...done, problems, ms: Date.now() - started });
  } finally {
    await engine.close();
    home.close();
  }
  return { results, page };
}

const { values } = parseArgs({ options: { repeat: { type: "string" }, model: { type: "string" }, thinking: { type: "string" }, out: { type: "string" } } });
const repeat = Number(values.repeat ?? 1);
const out = values.out ?? join(tmpdir(), `zirma-eval-note-connect-${Date.now()}`);
mkdirSync(out, { recursive: true });
let clean = 0, total = 0;
const all: unknown[] = [];
const pages: string[] = [];
for (let i = 0; i < repeat; i++) {
  const { results, page } = await once(join(out, "nodes", `run-${i + 1}`), { model: values.model, thinking: values.thinking });
  for (const result of results) {
    const bad = result.problems.filter((problem) => !problem.startsWith("note:"));
    total++; if (!bad.length) clean++;
    console.log(`${bad.length ? "✗" : "✓"} ${result.id}${repeat > 1 ? `-r${i + 1}` : ""}  ${(result.ms / 1000).toFixed(1)}s  ${result.tools.join(" → ")}`);
    for (const problem of result.problems) console.log(`    ${problem}`);
  }
  all.push(results);
  pages.push(`<!-- run ${i + 1} -->\n\n${results.map((one) => `**${one.id}**\n\n${one.reply}`).join("\n\n")}\n\n---\n\n${page}`);
}
writeFileSync(join(out, "results.json"), JSON.stringify(all, null, 2));
writeFileSync(join(out, "pages.md"), pages.join("\n\n===\n\n"));
console.log(`\n${clean}/${total} clean. Details: ${join(out, "results.json")}\nThe replies and the page: ${join(out, "pages.md")}`);
