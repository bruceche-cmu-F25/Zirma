/** What a run read of the user's things (docs/design/engine-seam.md §3.2).
 *
 * A tool that reads the user's things gives Zirma, beside the words for the model, a few small records by kind
 * (`calendar`, `mail`, `todos`, …; the module says which kinds and what is in them). For an automation's run the
 * executor keeps them, call by call, under the run's lease; the page that shows the result reads them back (the
 * morning brief's timeline, its todo groups, the mail it opened). The words the tool gave the model are never kept
 * here: a mail's body is not stored a second time, and nothing depends on how a tool words its answer or on the
 * engine's own files. */
import { assertRunStillOwned } from "./events.ts";
import { attemptDay } from "./runs.ts";
import type { World } from "./world.ts";

/** One thing a tool read: the id of the thing, and the few fields a page needs to draw it. */
export interface SourceEntry { readonly id: string; readonly [field: string]: unknown }
/** What one call read, by kind. A kind given with no entries was read and had nothing in it (the inbox listed, no
 * message opened); a kind not given was not read by this call. */
export type ToolSources = Readonly<Record<string, readonly SourceEntry[]>>;
/** A tool's answer when it read the user's things: `text` for the model, as any tool's answer; `sources` for Zirma. */
export interface ToolAnswer { text: string; sources?: ToolSources }

/** How much one call may give: kinds, entries of one kind (the first are kept), and the size of one entry as JSON. */
export const SOURCE_LIMITS = { kinds: 8, entries: 200, entryChars: 2000 } as const;
const KIND = /^[a-z][a-z0-9_]{0,31}$/;

/** The words for the model and the sources of a tool's answer. A source that breaks the shape is a fault in the
 * module's own code, and throws; a kind with more entries than the limit keeps the first. */
export function splitAnswer(answer: string | ToolAnswer): { text: string; sources: ToolSources | null } {
  if (typeof answer === "string") return { text: answer, sources: null };
  if (!answer || typeof answer.text !== "string") throw new TypeError("A tool answers with text, or with { text, sources }");
  if (answer.sources === undefined) return { text: answer.text, sources: null };
  const kinds = Object.entries(answer.sources ?? {});
  if (!answer.sources || typeof answer.sources !== "object" || kinds.length > SOURCE_LIMITS.kinds) throw new TypeError("A tool's sources are a few kinds of records");
  const sources: Record<string, readonly SourceEntry[]> = {};
  for (const [kind, entries] of kinds) {
    if (!KIND.test(kind) || !Array.isArray(entries)) throw new TypeError(`A tool's sources: "${kind}" is not a kind of records`);
    sources[kind] = entries.slice(0, SOURCE_LIMITS.entries).map((entry: unknown) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) || typeof (entry as SourceEntry).id !== "string") throw new TypeError(`A tool's sources: each ${kind} record has the id of its thing`);
      if (JSON.stringify(entry).length > SOURCE_LIMITS.entryChars) throw new TypeError(`A tool's sources: a ${kind} record is longer than ${SOURCE_LIMITS.entryChars} characters`);
      return entry as SourceEntry;
    });
  }
  return { text: answer.text, sources };
}

/** Keeps what one call of the attempt read. Call inside the run's core context: a run that lost its lease writes
 * nothing, like any other change it would make (RunLeaseLostError). */
export function keepRunSources(world: World, run: { id: string; attempt: number }, sources: ToolSources): void {
  world.tx((db) => {
    assertRunStillOwned(db, world.now());
    const insert = db.prepare("INSERT INTO core_run_sources (run_id, attempt, kind, entries) VALUES (?, ?, ?, ?)");
    for (const [kind, entries] of Object.entries(sources)) insert.run(run.id, run.attempt, kind, JSON.stringify(entries));
  });
}

/** What a run's last attempt read: the day and timezone it began in, and by kind what its calls gave, in the order
 * they came, one entry per thing (a later read of the same thing replaces the earlier one). Null for an attempt
 * started by a version that did not record its day: what it read was not kept (engine-seam.md §10 #1). */
export function readRunSources(world: World, runId: string): { date: string; timezone: string; sources: Record<string, SourceEntry[]> } | null {
  const day = attemptDay(world, runId);
  if (!day) return null;
  const read = new Map<string, Map<string, SourceEntry>>();
  for (const row of world.db.prepare("SELECT kind, entries FROM core_run_sources WHERE run_id = ? AND attempt = ? ORDER BY seq").all(runId, day.attempt)) {
    const kind = row.kind as string;
    const entries = read.get(kind) ?? new Map<string, SourceEntry>();
    read.set(kind, entries);
    for (const entry of JSON.parse(row.entries as string) as SourceEntry[]) entries.set(entry.id, entry);
  }
  return { date: day.date, timezone: day.timezone, sources: Object.fromEntries([...read].map(([kind, entries]) => [kind, [...entries.values()]])) };
}
