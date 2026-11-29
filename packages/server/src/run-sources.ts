/** Read the sources a completed automation run actually used (the morning brief's, or any other's shown in
 * sections) from its persisted Pi turn.
 * The rule, attempt timestamps, exact prompt, returned reply and tool call IDs all come from that edition.
 * The live mail/calendar mirrors and today's timezone are never consulted.
 * Every firing starts a session file of its own in the conversation's folder (core automations.ts firingContext), so
 * a rule that has fired for a year has a file per firing: only those written to since the run started are read. */
import { createReadStream } from "node:fs";
import { lstat, readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { CONVERSATION_ID, listAreas, type Area, type Run, type World } from "@zirma/core";
import type { ToolRead, ZirmaModule } from "@zirma/module-kit";
import type { RunSources } from "@zirma/protocol";
import { readSources, sourceTools } from "./source-reads.ts";

interface Part { type?: string; text?: string; id?: string; name?: string; arguments?: Record<string, unknown> }
interface Message { role?: string; content?: Part[]; toolName?: string; toolCallId?: string; isError?: boolean }
interface SessionEntry { id: string; parentId?: string; timestamp: string; type?: string; message?: Message }

const parts = (message?: Message): Part[] => Array.isArray(message?.content) ? message.content : [];
const words = (message?: Message): string => parts(message).filter((p) => p?.type === "text" && typeof p.text === "string").map((p) => p.text).join("");

/** The edition's day and timezone, from the header the engine puts before the run's goal (engine-pi composePrompt):
 * a block of lines with no blank line in it, the first "Today is <date> (<weekday>)[, now HH:MM], timezone <zone>.",
 * then the coming days, and perhaps what page the user was on or which language to answer in. */
function promptDate(prompt: string, goal: string): { date: string; timezone: string } | null {
  if (!prompt.endsWith(`\n\n${goal}`)) return null;
  const before = prompt.slice(0, -(goal.length + 2));
  // A fresh session can begin with earlier turns given as context (a rule that goes on from its last result, or a
  // conversation older than its session), then `---`. They may hold a `---` of their own: the header is after the last.
  const cut = before.lastIndexOf("\n\n---\n\n");
  const block = cut < 0 ? before : before.slice(cut + 7);
  if (block.includes("\n\n")) return null;
  const header = /^Today is (\d{4}-\d\d-\d\d) \([A-Za-z]+\)(?:, now \d\d:\d\d)?, timezone ([\w/+.:_-]+)\.$/.exec(block.split("\n")[0]);
  if (!header) return null;
  try { new Intl.DateTimeFormat("en", { timeZone: header[2] }); } catch { return null; }
  return { date: header[1], timezone: header[2] };
}

function fromBranch(entries: Map<string, SessionEntry>, end: SessionEntry, goal: string, areas: readonly Area[], modules: readonly ZirmaModule[]): RunSources | null {
  /** The tools whose results are a source: every module names its own. */
  const tools = sourceTools(modules);
  const branch: Message[] = [], seen = new Set<string>();
  for (let entry: SessionEntry | undefined = end; entry && !seen.has(entry.id); entry = entry.parentId ? entries.get(entry.parentId) : undefined) {
    seen.add(entry.id);
    const message = entry.type === "message" ? entry.message : undefined;
    if (!message) continue;
    if (message.role === "user") {
      const header = promptDate(words(message), goal);
      if (!header) continue; // A user's steer can follow the initial prompt within the same attempt.
      const calls = new Map<string, { name: string; args: Record<string, unknown> }>();
      const reads: ToolRead[] = [];
      for (const item of branch.reverse()) {
        if (item.role === "assistant") {
          for (const p of parts(item)) {
            if (p?.type === "toolCall" && p.id && p.name && tools.has(p.name)) calls.set(p.id, { name: p.name, args: p.arguments ?? {} });
          }
        } else if (item.role === "toolResult" && item.toolCallId && !item.isError) {
          const call = calls.get(item.toolCallId);
          if (call && call.name === item.toolName) reads.push({ ...call, text: words(item) });
        }
      }
      return readSources(header.date, header.timezone, reads, areas, modules);
    }
    branch.push(message);
  }
  return null;
}

/** Streams a single session without loading its whole history. Only the completed attempt's entries are retained. */
async function sessionEvidence(file: string, run: Run, started: string, ended: string, areas: readonly Area[], modules: readonly ZirmaModule[]): Promise<RunSources | null> {
  const entries = new Map<string, SessionEntry>();
  const final: SessionEntry[] = [];
  const saved = run.outcome?.reply;
  if (!saved) return null;
  const input = createReadStream(file, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      let entry: SessionEntry;
      try { entry = JSON.parse(line) as SessionEntry; } catch { continue; }
      if (!entry || typeof entry.timestamp !== "string" || typeof entry.id !== "string") continue;
      if (entry.timestamp < started) continue;
      if (entry.timestamp > ended) break; // Pi appends these envelopes in time order.
      entries.set(entry.id, entry);
      if (entry.type === "message" && entry.message?.role === "assistant") {
        const text = words(entry.message).trim();
        // Versions without core_run_replies saved at most the first 4,000 characters.
        if (text === saved || (saved.length === 4000 && text.startsWith(saved))) final.push(entry);
      }
    }
  } finally { lines.close(); input.destroy(); }
  return final.length === 1 ? fromBranch(entries, final[0], run.goal, areas, modules) : null;
}

export async function runSources(world: Pick<World, "db" | "path">, run: Run, modules: readonly ZirmaModule[]): Promise<RunSources | null> {
  if (run.state !== "completed" || !run.automationId || !CONVERSATION_ID.test(run.conversationId) || world.path === ":memory:") return null;
  const times = world.db.prepare(`SELECT
    (SELECT at FROM core_events WHERE run_id = ? AND kind = 'run.started' ORDER BY seq DESC LIMIT 1) AS started,
    (SELECT at FROM core_events WHERE run_id = ? AND kind = 'run.completed' ORDER BY seq DESC LIMIT 1) AS ended`).get(run.id, run.id);
  if (typeof times?.started !== "string" || typeof times.ended !== "string") return null;

  const dir = join(dirname(world.path), "engine", "sessions", run.conversationId);
  // A second's slack: the file's clock and the event's are the same machine's, but not written at the same instant.
  const since = Date.parse(times.started) - 1000;
  try {
    if (!(await lstat(dir)).isDirectory()) return null;
    let found: RunSources | null = null;
    for (const item of await readdir(dir, { withFileTypes: true })) {
      if (!item.isFile() || !item.name.endsWith(".jsonl")) continue;
      if ((await stat(join(dir, item.name))).mtimeMs < since) continue; // Nothing in it is from this run.
      const evidence = await sessionEvidence(join(dir, item.name), run, times.started, times.ended, listAreas(world as World), modules);
      if (evidence && found) return null;
      if (evidence) found = evidence;
    }
    return found;
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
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
