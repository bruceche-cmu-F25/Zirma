/** What a turn's record says, read without drawing: whether its run is still going, what it spent (tokens, cache,
 * cost) and in what words, where its reply stands (the dot beside it and its one working line), and its steps (one a
 * tool call, a command with how it ended). Turn.tsx and SessionBar.tsx draw them. */
import type { CoreEvent, HandOff, Run, RunDoing } from "@zirma/protocol";
import { t } from "../i18n/index.ts";


export const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
/** 950, 1.2k, 34k, 1.3M */
export const compact = (n: number) => n < 1000 ? String(Math.round(n)) : n < 10_000 ? `${(n / 1000).toFixed(1)}k` : n < 1_000_000 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(1)}M`;
export const dollars = (n: number) => n <= 0 ? null : n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`;
export const took = (ms: number) => ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;

export interface Spent { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number }
export const spent = (events: CoreEvent[]): Spent => events.reduce((sum, event) => ({
  input: sum.input + num(event.payload.input), output: sum.output + num(event.payload.output),
  cacheRead: sum.cacheRead + num(event.payload.cacheRead), cacheWrite: sum.cacheWrite + num(event.payload.cacheWrite),
  cost: sum.cost + num(event.payload.cost),
}), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
/** The lines of a usage tooltip: tokens in and out, cache, cost. */
export const spentLines = (total: Spent) => [
  `${t("stats.in")} ${total.input.toLocaleString()}`, `${t("stats.out")} ${total.output.toLocaleString()}`,
  ...(total.cacheRead > 0 ? [`${t("stats.cacheRead")} ${total.cacheRead.toLocaleString()}`] : []),
  ...(total.cacheWrite > 0 ? [`${t("stats.cacheWrite")} ${total.cacheWrite.toLocaleString()}`] : []),
  ...(total.cost > 0 ? [`${t("stats.cost")} $${total.cost.toFixed(4)}`] : []),
];

/** Where a reply stands, shown by the dot beside it, and the one line on what it is doing while it works. */
export type Phase = "idle" | "busy" | "waiting" | "failed";
/** The working line while a run's model is at work and no step runs: the tool whose call it is writing (then its
 * step takes over, under the same name; a question to the user is not one); with words already showing, nothing more; else waiting for the model's
 * answer to begin, or thinking (also when the engine does not say). */
export function doingLabel(doing: RunDoing | undefined, live: string | undefined): string | null {
  // Asking the user is not shown as a step (steps(), below), and its question shows by itself.
  if (doing?.kind === "tool" && doing.label !== "Ask") return doing.label;
  if (live) return null;
  return t(doing?.kind === "waiting" ? "run.waiting" : "run.thinking");
}

export function phase(run: Run, live: string | undefined, runSteps: Array<{ label: string; about: string; status: string; command: boolean }>, held: boolean, doing?: RunDoing): { dot: Phase; label: string | null } {
  if (run.request) return { dot: "waiting", label: null };
  switch (run.state) {
    // Held: the turn before it waits on the user, so this one starts when they answer, not by itself.
    case "queued": return held ? { dot: "waiting", label: t("run.held") } : { dot: "busy", label: t("run.queued") };
    case "cancelling": return { dot: "busy", label: t("run.cancelling") };
    case "running": {
      const step = runSteps.findLast((candidate) => candidate.status === "started");
      if (step) return { dot: "busy", label: step.command ? step.about : step.label };
      return { dot: "busy", label: doingLabel(doing, live) };
    }
    case "failed": case "interrupted": return { dot: "failed", label: null };
    default: return { dot: "idle", label: null };
  }
}

export interface Step {
  id: string; label: string; about: string; status: string;
  /** A command: its exit code once it ended (null: it was stopped), how long it ran, and the end of what it printed. */
  command: boolean; exit?: number | null; ms?: number; output?: string;
}

/** The work an event handed to a development session, and the event's id; null for any other. */
export function handOffOf(event: CoreEvent): (HandOff & { id: string }) | null {
  const { project, name, brief } = event.payload;
  if (event.kind !== "run.handoff" || typeof brief !== "string" || !brief) return null;
  return { id: event.id, project: typeof project === "string" ? project : null, name: typeof name === "string" ? name : null, brief };
}

/** What a run handed over: one a project, the last it wrote (a second brief for the same project puts the first right). */
export function handOffs(activity: CoreEvent[]): Array<HandOff & { id: string }> {
  const last = new Map<string | null, HandOff & { id: string }>();
  for (const event of activity) {
    const hand = handOffOf(event);
    if (hand) last.set(hand.project, hand);
  }
  return [...last.values()];
}

/** The pages a run put a link to (`show_view`), each once, in the order it did. */
export function shownViews(activity: CoreEvent[]): Array<{ key: string; module: string; view: string }> {
  const seen = new Map<string, { key: string; module: string; view: string }>();
  for (const event of activity) {
    if (event.kind !== "run.view") continue;
    const module = String(event.payload.module ?? ""), view = String(event.payload.view ?? "");
    if (module && view) seen.set(`${module}.${view}`, { key: `${module}.${view}`, module, view });
  }
  return [...seen.values()];
}

/** Steps of a run, one line per tool call, at its latest status. */
export function steps(activity: CoreEvent[]): Step[] {
  const byStep = new Map<string, Step>();
  for (const event of activity) {
    if (event.kind !== "run.step") continue;
    const id = String(event.payload.step);
    const exit = event.payload.exit;
    byStep.set(id, {
      id, label: String(event.payload.label ?? event.payload.tool), about: String(event.payload.about ?? ""), status: String(event.payload.status),
      // A command by its kind, whatever the engine calls its shell; steps from before kinds were kept say `bash`.
      command: event.payload.kind === "command" || event.payload.tool === "bash",
      ...(typeof exit === "number" || exit === null ? { exit } : {}),
      ...(typeof event.payload.ms === "number" ? { ms: event.payload.ms } : {}),
      ...(typeof event.payload.output === "string" ? { output: event.payload.output } : {}),
    });
  }
  return [...byStep.values()].filter((step) => step.label !== "Ask");
}
