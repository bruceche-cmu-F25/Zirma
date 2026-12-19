/** node scripts/eval/note-offer.ts [--only a,b] [--repeat n] [--model provider/model] [--thinking low] [--out dir]
 *
 * Zirma brings things to a page (docs/design/notes-links-chats.md §5), with a real model: a throwaway home node with
 * made-up pages, saved links (their pages made up here, nothing is fetched) and earlier conversations, some about the
 * page and some not. Each scenario asks once from the page, with the cursor on its first line, as the notes page does,
 * and checks what came of it: a broad ask lays things out for the user to tick (note_offer, nothing written), the right
 * ones and not the others; a thing named goes straight in after the cursor (note_put); nothing that fits, nothing laid
 * out. Nothing is accepted. Uses the model sign-in in the keychain, as run.ts does; only the model calls leave this
 * machine.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { claimNextRun, finishRun, getRun, listOpenProposals, submitRun, updateSettings, withCoreContext, type World } from "@zirma/core";
import { createPiEngine } from "@zirma/engine-pi";
import { createLinksModule, recordPage, saveClip } from "@zirma/module-links";
import { createNotesModule } from "@zirma/module-notes";
import { blockPrint, readBlocks } from "@zirma/module-notes/markdown";
import { openHome } from "@zirma/server";

const FIRST = "B 树让键保持有序，所以范围查询快。";
const PAGES: Record<string, string> = {
  "数据库索引": `${FIRST}\n\n哈希索引只适合等值查询。\n`,
  "Postgres": "Postgres 默认的索引是 B 树，也有 GIN 和 BRIN。\n",
  "周末菜谱": "周六做红烧肉，周日做麻婆豆腐。\n",
  "天文": "今晚能看到木星和土星。\n",
};
const LINKS = [
  { path: "btree", title: "B-Tree Visualization", description: "See how a B-tree splits and merges nodes as keys go in." },
  { path: "hash-index", title: "Hash indexes explained", description: "When a hash index beats a B-tree, and when it cannot be used." },
  { path: "mapo-tofu", title: "麻婆豆腐的家常做法", description: "十分钟就能做好的下饭菜" },
  { path: "running", title: "Trail running for beginners" },
];
const CHATS: Array<{ daysAgo: number; turns: Array<[string, string]> }> = [
  { daysAgo: 6, turns: [["范围查询该用什么索引？", "范围查询用 B 树索引：键有序，找到起点后顺着叶子往后读就行。哈希索引做不了范围查询。"]] },
  { daysAgo: 3, turns: [["下个月去京都玩几天合适？", "四五天比较从容，岚山、伏见稻荷、清水寺各留半天。"]] },
];

type Kind = "link" | "chat" | "note";
interface Offered { kind: Kind; line: string; title: string; why: string }
interface Outcome { state: string; reply: string; tools: string[]; offered: Offered[] | null; page: string; before: string }
interface Scenario { id: string; page: string; say: string; check(outcome: Outcome, chats: string[]): string[] }

const kindOf = (line: string): Kind => (/^\[[^\]]*\]\(zirma:\/\/chat\//.test(line) ? "chat" : line.startsWith("[[") ? "note" : "link");
const has = (offered: Offered[] | null, test: (one: Offered) => boolean) => !!offered?.some(test);

const SCENARIOS: Scenario[] = [{
  id: "wide",
  page: "数据库索引",
  say: "找找和这一页有关的链接、对话、笔记",
  check: ({ offered, page, before, reply, tools }, chats) => [
    ...(offered ? [] : [`nothing laid out (tools: ${tools.join(", ")})`]),
    ...(page === before ? [] : ["the page was written before the user said yes"]),
    ...(has(offered, (one) => one.line.endsWith("/btree")) ? [] : ["the B-tree link is not among them"]),
    ...(has(offered, (one) => one.line.includes(`zirma://chat/${chats[0]}`)) ? [] : ["the conversation about range queries is not among them"]),
    ...(has(offered, (one) => one.line === "[[Postgres]]") ? [] : ["note: the Postgres page is not among them"]),
    ...(has(offered, (one) => /mapo-tofu|running|周末菜谱|天文/.test(one.line) || one.line.includes(`zirma://chat/${chats[1]}`)) ? [`brought something unrelated: ${offered!.map((one) => one.line).join(" | ")}`] : []),
    ...(offered?.some((one) => !one.why.trim()) ? ["a thing without a reason"] : []),
    ...(offered?.some((one) => one.why.length > 40) ? [`note: a long reason: ${offered.map((one) => one.why).join(" | ")}`] : []),
    ...(reply.length > 120 ? [`note: a long reply (${reply.length} chars)`] : []),
  ],
}, {
  id: "wide-links",
  page: "数据库索引",
  say: "把讲索引的链接都拿过来",
  check: ({ offered, page, before, tools }) => [
    ...(offered ? [] : [`nothing laid out (tools: ${tools.join(", ")})`]),
    ...(page === before ? [] : ["the page was written before the user said yes"]),
    ...(has(offered, (one) => one.line.endsWith("/btree")) && has(offered, (one) => one.line.endsWith("/hash-index")) ? [] : ["not both index links"]),
    ...(has(offered, (one) => one.kind !== "link") ? [`brought more than links: ${offered!.map((one) => one.line).join(" | ")}`] : []),
    ...(has(offered, (one) => /mapo-tofu|running/.test(one.line)) ? ["brought an unrelated link"] : []),
  ],
}, {
  id: "named",
  page: "数据库索引",
  say: "把那条讲 B 树可视化的链接放进来",
  check: ({ offered, page, tools }) => [
    ...(offered ? ["laid out for ticking what was named"] : []),
    ...(tools.includes("note_put") ? [] : [`not put in with note_put (tools: ${tools.join(", ")})`]),
    ...(page.startsWith(`${FIRST}\n\nhttps://example.com/btree\n`) ? [] : [`not alone on the line after the cursor's: ${JSON.stringify(page)}`]),
  ],
}, {
  id: "nothing",
  page: "天文",
  say: "找找和这一页有关的链接、对话、笔记",
  check: ({ offered, page, before, reply }) => [
    ...(offered ? [`laid out something for a page nothing fits: ${offered.map((one) => one.line).join(" | ")}`] : []),
    ...(page === before ? [] : ["the page was written"]),
    ...(/没找到|没有找到|没有.*相关|找不到/.test(reply) ? [] : [`note: the reply does not say nothing was found: ${reply.slice(0, 120)}`]),
  ],
}];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run(scenario: Scenario, options: { root: string; model?: string; thinking?: string }): Promise<Outcome & { ms: number; chats: string[]; error?: string }> {
  const dataDir = join(options.root, scenario.id);
  rmSync(dataDir, { recursive: true, force: true });
  const notesRoot = join(dataDir, "Notes");
  mkdirSync(notesRoot, { recursive: true });
  for (const [page, text] of Object.entries(PAGES)) writeFileSync(join(notesRoot, `${page}.md`), text);
  const pages = new Map(LINKS.map((page) => [`https://example.com/${page.path}`, page]));
  const links = createLinksModule({ fetcher: async (url) => ({ url, title: pages.get(url)?.title, description: pages.get(url)?.description }), icons: async () => null, covers: async () => null });
  const notes = createNotesModule({ defaultRoot: notesRoot });
  const engine = createPiEngine({ cwd: join(dataDir, "engine"), config: dataDir, log: () => {} });
  const home = openHome({ dataDir, engine, modules: [notes, links], log: () => {} });
  const world: World = home.world;
  const started = Date.now();
  const chats: string[] = [];
  const before = PAGES[scenario.page];
  try {
    withCoreContext({ actor: "user" }, () => updateSettings(world, { locale: "zh", preferredName: "Sam", model: options.model ?? null, thinking: options.thinking ?? null }));
    await home.syncModule("note");
    for (const link of LINKS) {
      const made = saveClip(world, { url: `https://example.com/${link.path}` }, "user");
      if ("error" in made) throw new Error(made.error);
      recordPage(world, made.clip.id, { title: link.title, description: link.description });
    }
    // Earlier conversations, written straight in as finished turns: no model is called for them.
    let count = 0;
    for (const chat of CHATS) {
      let conversationId: string | undefined;
      let now = Date.now() - chat.daysAgo * 86_400_000;
      for (const [said, reply] of chat.turns) {
        const { run: seeded } = withCoreContext({ actor: "user" }, () => submitRun(world, { requestId: `seed-${++count}`, goal: said, profile: "assistant", conversationId, now }));
        conversationId = seeded.conversationId;
        claimNextRun(world, "seed", { now });
        finishRun(world, seeded.id, "seed", { status: "completed", reply }, { now });
        now += 60_000;
      }
      chats.push(conversationId!);
    }
    // Asked from the page with the cursor on its first line, as the notes page asks.
    const at = blockPrint(readBlocks(before.split("\n")[0])[0]) ?? undefined;
    const context = { view: "note.list", open: { id: scenario.page, title: scenario.page, ...(at ? { at } : {}) } };
    const { run: asked } = withCoreContext({ actor: "user" }, () => submitRun(world, { requestId: `ask-${scenario.id}`, goal: scenario.say, profile: "assistant", context }));
    home.kick();
    let state = "", reply = "", tools: string[] = [];
    for (const deadline = Date.now() + 240_000; ;) {
      await sleep(400);
      const { run: now, events } = getRun(world, asked.id);
      if (["completed", "failed", "cancelled", "interrupted"].includes(now.state)) {
        state = now.state;
        reply = now.outcome?.reply ?? now.outcome?.error ?? "";
        tools = events.filter((event) => event.kind === "run.step" && (event.payload as { status?: string }).status === "started").map((event) => String((event.payload as { tool?: string }).tool));
        break;
      }
      if (Date.now() > deadline) { state = "timeout"; break; }
    }
    const offer = listOpenProposals(world).find((one) => one.quiet && one.steps.every((step) => step.op === "note.bring"));
    const offered = offer ? offer.steps.map((step) => { const line = String((step.input as { text: string }).text); return { kind: kindOf(line), line, title: step.preview, why: step.detail ?? "" }; }) : null;
    const page = notes.library(world).library.read(scenario.page)?.text ?? "";
    return { state, reply, tools, offered, page, before, chats, ms: Date.now() - started };
  } catch (error) {
    return { state: "harness_error", reply: "", tools: [], offered: null, page: "", before, chats, error: error instanceof Error ? error.message : String(error), ms: Date.now() - started };
  } finally {
    await engine.close();
    home.close();
  }
}

const { values } = parseArgs({ options: { only: { type: "string" }, repeat: { type: "string" }, model: { type: "string" }, thinking: { type: "string" }, out: { type: "string" } } });
const only = values.only?.split(",");
const repeat = Number(values.repeat ?? 1);
const out = values.out ?? join(tmpdir(), `zirma-eval-note-offer-${Date.now()}`);
mkdirSync(out, { recursive: true });
const results: unknown[] = [];
let clean = 0, total = 0;
for (const scenario of SCENARIOS.filter((one) => !only || only.includes(one.id))) {
  for (let i = 0; i < repeat; i++) {
    const outcome = await run(scenario, { root: join(out, "nodes", `${scenario.id}-${i + 1}`), model: values.model, thinking: values.thinking });
    const problems = outcome.state === "completed" ? scenario.check(outcome, outcome.chats) : [`run ${outcome.state}: ${outcome.error ?? outcome.reply}`];
    const bad = problems.filter((problem) => !problem.startsWith("note:"));
    total++; if (!bad.length) clean++;
    console.log(`${bad.length ? "✗" : "✓"} ${scenario.id}${repeat > 1 ? `-r${i + 1}` : ""}  ${(outcome.ms / 1000).toFixed(1)}s  ${outcome.offered ? outcome.offered.map((one) => `${one.kind}:${one.title}（${one.why}）`).join("  ") : "no card"}`);
    console.log(`    reply: ${outcome.reply.replace(/\s+/g, " ").slice(0, 160)}`);
    for (const problem of problems) console.log(`    ${problem}`);
    results.push({ id: scenario.id, run: i + 1, ...outcome, problems });
  }
}
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2));
console.log(`\n${clean}/${total} clean. Details: ${join(out, "results.json")}`);
