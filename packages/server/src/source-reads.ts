/** A run's sources, read from what its tools said (run-sources.ts finds those). Each module reads its own tools'
 * results (its `sourcesRead`): the formats are its own, and so is knowing which of its tools read the user's things.
 * Read the stored tool results, never the model's interpretation or today's mirrors. */
import type { Area } from "@zirma/core";
import type { ToolRead, ZirmaModule } from "@zirma/module-kit";
import type { RunSources } from "@zirma/protocol";

/** The tools whose results count as reading the user's things, of every module here. */
export const sourceTools = (modules: readonly Pick<ZirmaModule, "sourcesRead">[]): Set<string> =>
  new Set(modules.flatMap((module) => module.sourcesRead?.tools ?? []));

/** What a run read on `date`, each module's entries from its own tools' results (in the order they came). */
export function readSources(date: string, timezone: string, reads: readonly ToolRead[], areas: readonly Area[], modules: readonly Pick<ZirmaModule, "sourcesRead">[]): RunSources {
  let record: RunSources = { date, timezone };
  for (const { sourcesRead } of modules) {
    if (!sourcesRead) continue;
    const own = reads.filter((read) => sourcesRead.tools.includes(read.name));
    record = { ...record, ...sourcesRead.read(own, { date, areas }) };
  }
  return record;
}
