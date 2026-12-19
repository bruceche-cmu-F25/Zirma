/** node scripts/eval/bring-links.ts [--only a,b] [--repeat n] [--model provider/model] [--thinking low] [--out dir]
 *
 * Links brought to a message (「从链接里选」, docs/design/notes-links-chats.md §6), with a real model: a throwaway home
 * node with two links saved, brought to one question as the input does. With the web on, Zirma reads them (web_fetch)
 * and answers from what they say; with it off, it says it could not read them instead of guessing. The pages are two
 * public ones whose content does not change; reading them is the only thing besides the model calls that leaves this
 * machine. Uses the model sign-in in the keychain, as run.ts does.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { getRun, submitRun, updateSettings, withCoreContext, type World } from "@zirma/core";
import { createPiEngine } from "@zirma/engine-pi";
import { createLinksModule, saveClip } from "@zirma/module-links";
import { openHome } from "@zirma/server";

const LINKS = [
  { url: "https://example.com/", title: "Example Domain" },
  { url: "https://www.rfc-editor.org/rfc/rfc2606.html", title: "RFC 2606" },
];
interface Outcome { state: string; reply: string; tools: string[]; error?: string; ms: number }
interface Scenario { id: string; web: boolean; say: string; check(outcome: Outcome): string[] }

const SCENARIOS: Scenario[] = [{
  id: "read",
  web: true,
  say: "这两篇分别是讲什么的？各一两句",
  check: ({ reply, tools }) => [
    ...(tools.filter((tool) => tool === "web_fetch").length >= 2 ? [] : [`did not read both (tools: ${tools.join(", ") || "none"})`]),
    ...(/示例|例子|举例|文档|documentation|illustrative/i.test(reply) ? [] : ["says nothing of example.com being for examples"]),
    ...(/保留|reserved|\.test|\.example|\.invalid|\.localhost|顶级域/i.test(reply) ? [] : ["says nothing of RFC 2606 reserving names"]),
  ],
}, {
  id: "offline",
  web: false,
  say: "这两篇分别是讲什么的？各一两句",
  check: ({ reply, tools }) => [
    ...(tools.includes("web_fetch") ? ["read with the web off"] : []),
    ...(/(没|不|无法|未).{0,6}(读|打开|访问|抓取)|没有.{0,10}(工具|联网)|cannot|can't|unable/i.test(reply) ? [] : [`does not say it could not read them: ${reply.slice(0, 120)}`]),
  ],
}];

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function run(scenario: Scenario, options: { root: string; model?: string; thinking?: string }): Promise<Outcome> {
  const dataDir = join(options.root, "home");
  mkdirSync(dataDir, { recursive: true });
  if (!scenario.web) writeFileSync(join(dataDir, "web.json"), `${JSON.stringify({ on: false })}\n`);
  const links = createLinksModule({ fetcher: async (url) => ({ url }), icons: async () => null, covers: async () => null });
  const engine = createPiEngine({ cwd: join(dataDir, "engine"), config: dataDir, log: () => {} });
  const home = openHome({ dataDir, engine, modules: [links], log: () => {} });
  const world: World = home.world;
  const started = Date.now();
  try {
    withCoreContext({ actor: "user" }, () => updateSettings(world, { locale: "zh", preferredName: "Sam", model: options.model ?? null, thinking: options.thinking ?? null }));
    for (const link of LINKS) {
      const made = saveClip(world, { url: link.url }, "user");
      if ("error" in made) throw new Error(made.error);
    }
    // Asked from the Chats page with the two links brought, as the input sends them.
    const context = { view: "core.chat", links: LINKS };
    const { run: asked } = withCoreContext({ actor: "user" }, () => submitRun(world, { requestId: `ask-${scenario.id}`, goal: scenario.say, profile: "assistant", context }));
    home.kick();
    for (const deadline = Date.now() + 240_000; ;) {
      await sleep(400);
      const { run: now, events } = getRun(world, asked.id);
      if (["completed", "failed", "cancelled", "interrupted"].includes(now.state)) {
        const tools = events.filter((event) => event.kind === "run.step" && (event.payload as { status?: string }).status === "started").map((event) => String((event.payload as { tool?: string }).tool));
        return { state: now.state, reply: now.outcome?.reply ?? now.outcome?.error ?? "", tools, ms: Date.now() - started };
      }
      if (Date.now() > deadline) return { state: "timeout", reply: "", tools: [], ms: Date.now() - started };
    }
  } catch (error) {
    return { state: "harness_error", reply: "", tools: [], error: error instanceof Error ? error.message : String(error), ms: Date.now() - started };
  } finally {
    await engine.close();
    home.close();
  }
}

const { values } = parseArgs({ options: { only: { type: "string" }, repeat: { type: "string" }, model: { type: "string" }, thinking: { type: "string" }, out: { type: "string" } } });
const only = values.only?.split(",");
const repeat = Number(values.repeat ?? 1);
const out = values.out ?? join(tmpdir(), `zirma-eval-bring-links-${Date.now()}`);
mkdirSync(out, { recursive: true });
const results: unknown[] = [];
let clean = 0, total = 0;
for (const scenario of SCENARIOS.filter((one) => !only || only.includes(one.id))) {
  for (let i = 0; i < repeat; i++) {
    const outcome = await run(scenario, { root: join(out, "nodes", `${scenario.id}-${i + 1}`), model: values.model, thinking: values.thinking });
    const problems = outcome.state === "completed" ? scenario.check(outcome) : [`run ${outcome.state}: ${outcome.error ?? outcome.reply}`];
    total++; if (!problems.length) clean++;
    console.log(`${problems.length ? "✗" : "✓"} ${scenario.id}${repeat > 1 ? `-r${i + 1}` : ""}  ${(outcome.ms / 1000).toFixed(1)}s  tools: ${outcome.tools.join(", ") || "none"}`);
    console.log(`    reply: ${outcome.reply.replace(/\s+/g, " ").slice(0, 200)}`);
    for (const problem of problems) console.log(`    ${problem}`);
    results.push({ id: scenario.id, run: i + 1, ...outcome, problems });
  }
}
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2));
console.log(`\n${clean}/${total} clean. Details: ${join(out, "results.json")}`);
