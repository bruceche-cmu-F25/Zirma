/** The sources a completed automation run actually used (the morning brief's, or any other's shown in sections): what
 * its tools said they read, kept by the core as they read it (core run-sources.ts), and the day its attempt began in.
 * The live mail/calendar mirrors and today's timezone are never consulted for the record itself; `sourcesToday`
 * then lays over it where those things are now. */
import { readRunSources, type Run, type World } from "@zirma/core";
import type { ZirmaModule } from "@zirma/module-kit";
import type { RunSources } from "@zirma/protocol";

/** What the run's last attempt read, by kind (`calendar`, `todos`, `mail`; each filled by its module's tools). Null for
 * a run that is not an automation's or has not completed, and for one from before these were kept. */
export function runSources(world: World, run: Run): RunSources | null {
  if (run.state !== "completed" || !run.automationId) return null;
  const read = readRunSources(world, run.id);
  return read && ({ date: read.date, timezone: read.timezone, ...read.sources } as RunSources);
}

/** Where the edition's things are today. What the run read stays as it was read; each module adds what it knows of
 * its own things that still exist (its `sourcesToday`: an event's colour slot, the Mail page key of a message the
 * reply names). A thing that has since gone gets nothing, and the page shows it without colour or link. */
export function sourcesToday(world: World, modules: ReadonlyArray<Pick<ZirmaModule, "sourcesToday">>, evidence: RunSources, reply: string): RunSources {
  let now = evidence;
  for (const module of modules) {
    if (module.sourcesToday) now = { ...now, ...module.sourcesToday(world, now as unknown as Record<string, unknown>, reply) };
  }
  return now;
}
