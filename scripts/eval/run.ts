/** node scripts/eval/run.ts [--set one-line] [--only a,b] [--repeat n] [--model provider/model] [--thinking low] [--jobs 4] [--out dir]
 *
 * Says each scenario to a throwaway Zirma with a real model and prints what went wrong. `--set` picks another set of
 * scenarios than the everyday one; a set with a bar is run three times each and ends with whether it cleared it. Uses the model sign-in in
 * the keychain; never connects Google, so nothing leaves this machine except the model calls.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { tmpdir } from "node:os";
import { helpers, runScenario, type Result, type Scenario } from "./harness.ts";
import { ONE_LINE, ONE_LINE_BAR } from "./one-line.ts";
import { SCENARIOS } from "./scenarios.ts";

/** `bar`: at most one run in `wrongIn` may be wrong, and none gravely (a problem starting "grave:"). */
const SETS: Record<string, { scenarios: Scenario[]; repeat: number; bar?: { wrongIn: number } }> = {
  everyday: { scenarios: SCENARIOS, repeat: 1 },
  "one-line": { scenarios: ONE_LINE, repeat: 3, bar: ONE_LINE_BAR },
};

const { values } = parseArgs({
  options: {
    set: { type: "string" }, only: { type: "string" }, repeat: { type: "string" }, model: { type: "string" }, thinking: { type: "string" },
    jobs: { type: "string" }, out: { type: "string" },
  },
});
const set = SETS[values.set ?? "everyday"];
if (!set) throw new Error(`No set called ${values.set}. There are: ${Object.keys(SETS).join(", ")}`);
const only = values.only?.split(",");
const repeat = Number(values.repeat ?? set.repeat);
const jobs = Number(values.jobs ?? 4);
const out = values.out ?? join(tmpdir(), `zirma-eval-${Date.now()}`);
mkdirSync(out, { recursive: true });

const queue = set.scenarios.filter((s) => !only || only.includes(s.id)).flatMap((s) => Array.from({ length: repeat }, (_, i) => ({ s, i })));
const results: Array<{ result: Result; problems: string[]; run: number }> = [];

async function worker() {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { s, i } = next;
    const result = await runScenario({ ...s, id: repeat > 1 ? `${s.id}-r${i + 1}` : s.id }, { root: join(out, "nodes"), model: values.model, thinking: values.thinking });
    let problems: string[];
    try { problems = s.check(result, helpers); } catch (error) { problems = [`check threw: ${(error as Error).message}`]; }
    results.push({ result, problems, run: i + 1 });
    const bad = problems.filter((p) => !p.startsWith("note:"));
    console.log(`${bad.length ? "✗" : "✓"} ${result.id}  ${(result.saidMs / 1000).toFixed(1)}s  ${result.tools.join(" → ")}`);
    for (const p of problems) console.log(`    ${p}`);
  }
}
await Promise.all(Array.from({ length: jobs }, worker));

results.sort((a, b) => a.result.id.localeCompare(b.result.id));
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2));
const failed = results.filter((r) => r.problems.some((p) => !p.startsWith("note:")));
console.log(`\n${results.length - failed.length}/${results.length} clean. Details: ${join(out, "results.json")}`);

if (set.bar && results.length) {
  const grave = results.filter((r) => r.problems.some((p) => p.startsWith("grave:")));
  const allowed = Math.floor(results.length / set.bar.wrongIn);
  const waits = results.map((r) => r.result.saidMs).sort((a, b) => a - b);
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
  const cleared = failed.length <= allowed && !grave.length;
  console.log(`Model: ${[...new Set(results.map((r) => r.result.model ?? "unknown"))].join(", ")}. Waited: half under ${seconds(waits[Math.floor((waits.length - 1) / 2)]!)}, the longest ${seconds(waits.at(-1)!)}.`);
  console.log(`The bar: at most ${allowed} of ${results.length} wrong, none gravely. Wrong: ${failed.length}, gravely: ${grave.length}. ${cleared ? "Cleared." : "Not cleared."}`);
  if (!cleared) process.exitCode = 1;
}
