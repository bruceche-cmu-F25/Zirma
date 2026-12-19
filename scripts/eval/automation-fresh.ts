/** node scripts/eval/automation-fresh.ts [--firings 5] [--model provider/model] [--thinking low] [--out dir]
 *
 * Every firing of an automation starts from a fresh context (docs/design/automations.md §4, A2), with a real model:
 * one throwaway home node (the eval's seed: a few todos and events, a fake Google that only reads), the morning brief
 * run several times in a row, then a rule set to go on from its last result run twice. For each firing it reads how
 * full the model's context was when it ended (`run.usage`) and whether the brief's sources were recorded (what its
 * tools said they read, core run-sources.ts). Checks:
 *  - the brief's context at the end of a firing does not grow from one firing to the next;
 *  - every brief that went through has its sources, and each firing has a session file of its own;
 *  - the second firing of the go-on rule is given the first one's result, and its sources are traced all the same.
 * Uses the model sign-in in the keychain, as run.ts does. Only the model calls leave this machine.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createAutomation, getRun, listAutomations, runAutomationNow, updateAutomation, updateSettings, withCoreContext, type Run, type World } from "@zirma/core";
import { createPiEngine } from "@zirma/engine-pi";
import { calendarModule } from "@zirma/module-calendar";
import { mailModule } from "@zirma/module-mail";
import { todoModule, addTodo } from "@zirma/module-todo";
import { AUTOMATION_PROFILE, openHome } from "@zirma/server";
import { runSources } from "../../packages/server/src/run-sources.ts";
import { ACCOUNT, BASE_SEED } from "./harness.ts";

const { values } = parseArgs({ options: { firings: { type: "string" }, model: { type: "string" }, thinking: { type: "string" }, out: { type: "string" } } });
const FIRINGS = Number(values.firings ?? 5);
const root = values.out ?? join(tmpdir(), `zirma-eval-fresh-${Date.now()}`);
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });

interface Firing { rule: string; state: string; error?: string; tokens?: number; read?: number; model?: string; sources: boolean; history?: boolean; reply: string; ms: number }

/** The seed's calendar, read only, as the calendar sync asks for it (the same events harness.ts gives a scenario). */
function google() {
  const at = (value: string) => { const [d, t] = value.split(" "); const [y, m, day] = d.split("-").map(Number); const [h, min] = t.split(":").map(Number); return new Date(y, m - 1, day, h, min).toISOString(); };
  const items = (BASE_SEED.events ?? []).map((event, i) => ({
    id: `seed${i}`, status: "confirmed", summary: event.title, etag: "e1",
    ...(event.date ? { start: { date: event.date }, end: { date: event.date } } : { start: { dateTime: at(event.start!) }, end: { dateTime: at(event.end!) } }),
  }));
  return {
    accounts: () => [{ email: ACCOUNT, capabilities: ["calRead"] }],
    session: async () => ({
      async get(url: string) {
        if (url.includes("/calendarList")) return { items: [{ id: ACCOUNT, summary: ACCOUNT, primary: true, accessRole: "owner" }] };
        return { items };
      },
      async send() { throw new Error("The eval never writes to Google"); },
    }),
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function finished(world: World, kick: () => void, id: string): Promise<Run> {
  kick();
  const deadline = Date.now() + 300_000;
  for (;;) {
    await sleep(500);
    const { run } = getRun(world, id);
    if (["completed", "failed", "cancelled", "interrupted"].includes(run.state)) return run;
    if (Date.now() > deadline) return { ...run, state: "timeout" as never };
  }
}

const dataDir = join(root, "node");
mkdirSync(dataDir, { recursive: true });
const engine = createPiEngine({ cwd: join(dataDir, "engine"), config: dataDir, log: () => {} });
const modules = [todoModule, calendarModule, mailModule];
const home = openHome({ dataDir, engine, modules, log: () => {}, services: () => ({ google: google() as never }) });
const world = home.world;
const firings: Firing[] = [];
const problems: string[] = [];
try {
  withCoreContext({ actor: "user" }, () => {
    updateSettings(world, { locale: "zh", preferredName: "Sam", model: values.model ?? null, thinking: values.thinking ?? null });
    for (const todo of BASE_SEED.todos ?? []) addTodo(world, todo);
  });
  await home.syncModule("calendar");
  const brief = listAutomations(world).find((automation) => automation.template === "brief")!;
  const goOn = withCoreContext({ actor: "user" }, () => createAutomation(world, {
    name: "待办变化", goal: "看一下我现在的待办，和上一次比有什么变化，用两三行说。", schedule: { at: "07:30", days: [1, 2, 3, 4, 5, 6, 7] }, enabled: false,
  }));
  withCoreContext({ actor: "user" }, () => updateAutomation(world, goOn.id, { continueLast: true }));
  const fire = async (rule: string, id: string, n: number) => {
    const started = Date.now();
    const queued = withCoreContext({ actor: "user" }, () => runAutomationNow(world, id, `eval-${rule}-${n}`, { profile: AUTOMATION_PROFILE }));
    const run = await finished(world, home.kick, queued.id);
    const usage = getRun(world, run.id).events.filter((event) => event.kind === "run.usage").map((event) => event.payload as Record<string, number | string>).at(-1);
    const sources = run.state === "completed" ? runSources(world, run) : null;
    const firing: Firing = {
      rule, state: run.state, ...(run.outcome?.error ? { error: run.outcome.error } : {}), sources: !!(sources?.calendar || sources?.todos || sources?.mail),
      ...(typeof usage?.tokens === "number" ? { tokens: usage.tokens } : {}),
      ...(typeof usage?.input === "number" ? { read: usage.input + (Number(usage.cacheRead) || 0) } : {}),
      ...(usage?.model ? { model: String(usage.model) } : {}),
      reply: (run.outcome?.reply ?? "").slice(0, 300), ms: Date.now() - started,
    };
    firings.push(firing);
    console.log(`${rule} #${n}: ${firing.state}${firing.error ? ` (${firing.error})` : ""}, context ${firing.tokens ?? "?"} tokens, read ${firing.read ?? "?"}, sources ${firing.sources ? "traced" : "NOT traced"}, ${Math.round(firing.ms / 1000)} s`);
    return run;
  };
  for (let n = 1; n <= FIRINGS; n++) await fire("brief", brief.id, n);
  const first = await fire("go-on", goOn.id, 1);
  // The second is told the first's result: it is in the session's first prompt, before today's header.
  const second = await fire("go-on", goOn.id, 2);

  const briefs = firings.filter((firing) => firing.rule === "brief");
  const done = briefs.filter((firing) => firing.state === "completed");
  if (done.length < briefs.length) problems.push(`${briefs.length - done.length} of ${briefs.length} briefs did not go through`);
  for (const [i, firing] of done.entries()) if (!firing.sources) problems.push(`brief ${i + 1}: sources not traced`);
  const sizes = done.map((firing) => firing.tokens).filter((tokens): tokens is number => typeof tokens === "number");
  // Fresh each time: no firing ends with much more in its context than the first did (a model reads more or less
  // each time, so not exactly the same). Going on from the conversation grew it by about 12,000 tokens a firing.
  if (sizes.length >= 2 && Math.max(...sizes) > sizes[0] * 1.5 + 2000) problems.push(`context grew: ${sizes.join(" → ")}`);
  const briefFolder = listAutomations(world).find((automation) => automation.id === brief.id)!.conversationId!;
  const briefFiles = readdirSync(join(dataDir, "engine", "sessions", briefFolder)).filter((name) => name.endsWith(".jsonl"));
  if (briefFiles.length !== briefs.length) problems.push(`the brief's ${briefs.length} firings left ${briefFiles.length} session files`);
  const goOnFolder = listAutomations(world).find((automation) => automation.id === goOn.id)!.conversationId!;
  const carried = readdirSync(join(dataDir, "engine", "sessions", goOnFolder)).filter((name) => name.endsWith(".jsonl"))
    .some((name) => readFileSync(join(dataDir, "engine", "sessions", goOnFolder, name), "utf8").includes("previous run of this automation"));
  const goOns = firings.filter((firing) => firing.rule === "go-on");
  if (second.state === "completed" && first.state === "completed" && !carried) problems.push("the go-on rule's second firing was not given the first one's result");
  if (goOns.some((firing) => firing.state === "completed" && !firing.sources)) problems.push("a go-on firing's sources were not traced");
} catch (error) {
  problems.push(`harness: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
} finally {
  writeFileSync(join(root, "results.json"), JSON.stringify({ firings, problems }, null, 2));
  await engine.close();
  home.close();
}
console.log(problems.length ? `\nProblems:\n${problems.map((line) => `- ${line}`).join("\n")}` : "\nAll checks held.");
console.log(`Results and sessions: ${root}`);
process.exit(problems.length ? 1 : 0);
