/** What a goal's automations came back with (docs/design/desk.md §17.3). Each automation keeps its own conversation, where
 * every one of its runs is; the main thread shows a line for each result, which opens it there, and Zirma is told the
 * latest of each when it is talked to in the main thread. */
import { automationName, listAutomationRuns, listAutomations, partsOf, userLocale, type World } from "@zirma/module-kit";
import type { GoalResult } from "./types.ts";

/** The runs of each automation that are looked at. */
const RUNS = 20;
/** The most of a result Zirma is told in the main thread. */
const TOLD_MAX = 1500;
const LINE_MAX = 200;

/** The first line of a reply that says something, without the marks of Markdown. */
function lineOf(reply: string): string {
  for (const raw of reply.split("\n")) {
    const line = raw.replace(/^[\s>#*+\-|]+|^\s*\d+[.)]\s+/g, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]+/g, "").trim();
    if (/[\p{L}\p{N}]/u.test(line)) return line.slice(0, LINE_MAX);
  }
  return "";
}

/** The automations on a goal, switched off ones too: what they found stays. */
function automationsOn(world: World, goal: string) {
  const on = new Set(partsOf(world, `goal:${goal}`).map((one) => one.part));
  return listAutomations(world).filter((one) => on.has(`automation:${one.id}`));
}

/** The results of a goal's automations, oldest first: each run that went through, and the last of one that did not and is
 * not tried again. */
export function resultsOf(world: World, goal: string): GoalResult[] {
  const locale = userLocale(world);
  return automationsOn(world, goal).flatMap((automation) => {
    const last = automation.lastRun;
    return listAutomationRuns(world, automation.id, null, RUNS).runs.toReversed().flatMap((run): GoalResult[] => {
      const failed = run.state === "failed" && run.id === last?.id && !last.retryAt;
      if (run.state !== "completed" && !failed) return [];
      return [{ id: run.id, title: automationName(automation, locale), conversation: run.conversationId, at: run.updatedAt, failed, line: failed ? "" : lineOf(run.outcome?.reply ?? "") }];
    });
  }).sort((a, b) => a.at.localeCompare(b.at));
}

/** The same as Zirma is told in the main thread: each automation with what it last came back with; "" with none. */
export function formatResults(world: World, goal: string): string {
  const locale = userLocale(world);
  return automationsOn(world, goal).map((automation) => {
    const run = listAutomationRuns(world, automation.id, null, RUNS).runs.find((one) => one.state === "completed" && one.outcome?.reply);
    const reply = run?.outcome?.reply?.trim() ?? "";
    return [
      `- ${automationName(automation, locale)} (automation:${automation.id})${automation.enabled ? "" : ", switched off"}: ${run ? `last came back ${run.updatedAt.slice(0, 10)}, with:` : "nothing yet"}`,
      ...(reply ? [`<result>\n${reply.replace(/<\/?result>/gi, "").slice(0, TOLD_MAX)}${reply.length > TOLD_MAX ? "\n…" : ""}\n</result>`] : []),
    ].join("\n");
  }).join("\n");
}
