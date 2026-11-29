/** What modules do on their own, run by the home node (docs/design/module-host.md §2–§3). A module says what
 * (module-kit: `start`, `jobs.<name>.due`); when, and everything around a run, is decided here, once, for every
 * module:
 * - `start`: called once the node is up, and stopped when it closes.
 * - jobs: every half minute each job is asked whether a run of it is due; one that is, is started under the job's
 *   own profile (`<module>-<job>`), in a conversation of its own that is archived from the start.
 * - bridges: the pieces that join modules, started like a module's own work, and only when the modules they name
 *   are all here.
 *
 * Nothing in this file knows a module by name.
 */
import { getRun, isRunUnfinished, onEvents, submitRun, updateConversation } from "@zirma/core";
import type { BridgeHost, JobClock, ModuleBridge } from "@zirma/module-kit";
import type { Home } from "./home.ts";

/** How long after the home node starts jobs are first asked, and how often after that. */
const JOBS_FIRST_MS = 5_000;
const JOBS_EVERY_MS = 30_000;

const said = (error: unknown) => (error instanceof Error ? error.message : String(error));

function clockAt(world: Home["world"], now: number): JobClock {
  return {
    now,
    runState(runId) {
      if (isRunUnfinished(world, runId)) return "unfinished";
      try { return getRun(world, runId).run.state === "completed" ? "completed" : "failed"; } catch { return "gone"; }
    },
  };
}

/** Asks every job whether it is due and starts the ones that are. Returns what it started. Safe to call as often as
 * you like: a job with a run under way answers that nothing is due. One job failing does not keep the others from
 * being asked. */
export function tickModuleJobs(home: Pick<Home, "world" | "modules" | "kick" | "log">, now = Date.now()): Array<{ job: string; runId: string }> {
  const { world } = home;
  const clock = clockAt(world, now);
  const started: Array<{ job: string; runId: string }> = [];
  for (const module of home.modules) {
    for (const [name, job] of Object.entries(module.jobs ?? {})) {
      if (!job.due) continue;
      const profile = `${module.id}-${name}`;
      try {
        const due = job.due(world, clock);
        if (!due) continue;
        try {
          const { run } = submitRun(world, { requestId: due.requestId, goal: due.goal, profile, now });
          updateConversation(world, run.conversationId, { title: due.title, archived: true, now });
          due.started(run.id);
          started.push({ job: profile, runId: run.id });
        } catch (error) {
          due.failed?.(error);
          throw error;
        }
      } catch (error) {
        home.log(`${profile}: ${said(error)}`);
      }
    }
  }
  if (started.length) home.kick();
  return started;
}

/** Starts the modules' own work, the bridges and the jobs' clock. Returns what stops them all. */
export function hostModules(home: Home, bridges: readonly ModuleBridge[] = []): () => void {
  const { world, log } = home;
  const host: BridgeHost = { world, log, onEvents: (listener) => onEvents(world, listener) };
  const stops: Array<() => void> = [];
  const starting = (what: string, start: () => () => void) => {
    try { stops.push(start()); } catch (error) { log(`${what}: could not start: ${said(error)}`); }
  };

  for (const module of home.modules) {
    if (module.start) starting(`module ${module.id}`, () => module.start!({ ...host, sync: () => home.syncModule(module.id), changed: () => home.changed(module.id) }));
  }
  const here = new Set(home.modules.map((module) => module.id));
  for (const bridge of bridges) {
    const name = `bridge ${bridge.between.join("+")}`;
    const missing = bridge.between.filter((id) => !here.has(id));
    if (missing.length) log(`${name}: left out, no ${missing.join(", ")} module on this node`);
    else starting(name, () => bridge.start(host));
  }

  const tick = () => {
    if (!world.db.isOpen) return;
    for (const { job, runId } of tickModuleJobs(home)) log(`${job}: started (run ${runId})`);
  };
  const first = setTimeout(tick, JOBS_FIRST_MS);
  const every = setInterval(tick, JOBS_EVERY_MS);
  first.unref();
  every.unref();

  return () => {
    clearTimeout(first);
    clearInterval(every);
    for (const stop of stops.reverse()) { try { stop(); } catch (error) { log(`module host: ${said(error)}`); } }
  };
}
