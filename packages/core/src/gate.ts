/** The engine's own tools (reading and changing files, commands, MCP tools and resources): the core decides on every
 * call and keeps its record; an engine only reports what a call is about to touch (docs/design/engine-seam.md §3.1).
 *
 * `decideCall` is the rule, a pure function of the call and the run's situation: run it freely, ask the user, or refuse.
 * `createExternalGate` is what an engine talks to for one run: it resolves the paths, asks when the rule says so
 * (one question at a time), names the step, and once the call is done keeps the receipts. A step that was let through
 * and never heard of again is closed as interrupted when the run ends.
 *
 * This holds only for adapters that report every call that reads or changes something: each one passes the same
 * admission tests before it is used (engine-seam.md §3.5), and a capability it cannot report stays off. Keeping a
 * misbehaving process from touching the machine at all belongs to a sandbox, not here.
 */
import { existsSync, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { toolKey } from "./grants.ts";
import { newId } from "./ids.ts";
import { commandAllowed, normalizeCommand, simpleCommand } from "./shell.ts";
import type { Locale, SessionMode } from "@zirma/protocol";

/** What a tool's server says about it (MCP annotations). Believed only from a server the user connected. */
export interface ToolHints { readOnly?: boolean; destructive?: boolean }

/** One call to a tool the engine brings itself: facts only. A path is the absolute path the engine is about to touch
 * (made from its own working folder); the core resolves symlinks itself. */
export type ExternalCall = (
  | { kind: "look"; how: "read" | "search" | "find" | "list"; path: string; pattern?: string }
  | { kind: "change"; how: "write" | "edit"; path: string; diff?: string }
  | { kind: "command"; command: string }
  | { kind: "tool"; tool: string; server?: string; hints?: ToolHints; input?: unknown }
  | { kind: "resource"; how: "list" | "templates" | "read"; server?: string; uri?: string }
  /** The session hands a lookup to a helper session that starts from nothing and brings back only what it concluded
   * (docs/design/subagents.md). The delegation reads and changes nothing itself: every call its helper makes is
   * reported on its own, with `under`. */
  | { kind: "delegate"; title: string; brief: string }
) & {
  /** The engine's own name for the tool (`read`, `bash`, `mcp__notes__save_note`), kept with the step and a receipt
   * for the log. It never decides anything. */
  name?: string;
  /** The delegation this call was made in: the step of that `delegate` call. Absent for the session's own calls.
   * Kept with the step, so a device can show the call under its delegation. It never decides whether a call that
   * reads or changes something goes on: that is the same whoever makes it. */
  under?: string;
};

/** What a delegation's helper session used: the model it ran on, tokens in and out, cache reads and writes, and the
 * cost in dollars. */
export interface DelegateSpent { model?: string; input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: number }

/** How a call went, as the engine saw it. A command adds its exit code (null when it was killed) and the end of what
 * it printed; a file change, the lines it added and removed; a delegation, what its helper concluded (also what it
 * had said when it failed or was cut off) and what it used. */
export interface ExternalResult {
  ok: boolean; exit?: number | null; output?: string; added?: number; removed?: number;
  conclusion?: string; spent?: DelegateSpent;
}

/** The answer to `before`: go on, or not, with the words the model is told instead (the same for every engine). */
export type ExternalVerdict = { step: string; go: true } | { step: string; go: false; tell: string };

/** How an engine reports calls to its own tools. Every call that reads or changes anything comes here first; an
 * engine that cannot report a capability this way does not offer it to the model. */
export interface ExternalGate {
  /** Before the call. The core decides, asks the user when it must, and records the step. A failure, a cancelled run
   * or a lost lease all answer `go: false`. */
  before(call: ExternalCall): Promise<ExternalVerdict>;
  /** After it: how it went. Only the first report for a step counts; one for a step the core does not know is ignored. */
  after(step: string, result: ExternalResult): void;
}

/** What the model is told when a call does not go on. */
export const GATE_TELL = {
  denied: "The user did not allow this call. Nothing was done; do not try it another way.",
  noChanges: "This session cannot change files.",
  noCommands: "This session cannot run commands.",
  noDelegate: "This session cannot hand work to a helper. Look it up yourself.",
  ended: "This turn has ended. Nothing was done.",
} as const;

/** A tool its server marks read-only and not destructive. One rule for running it and for what Settings counts. */
export function readOnlyByHints(hints: ToolHints | undefined): boolean {
  return hints?.readOnly === true && hints.destructive !== true;
}

/** Where a path really points: symlinks resolved, also for a file that does not exist yet. A write makes the
 * folders it lacks, so the missing part is put after the nearest folder that exists, resolved; and a link to
 * nothing is followed to where a write through it would land. */
export function realPath(path: string): string {
  return resolveReal(path, 0);
}

/** Links followed at most, as the system follows them before it gives up (ELOOP). */
const MAX_LINKS = 40;

function resolveReal(path: string, links: number): string {
  try { return realpathSync(path); } catch { /* not there (yet), a link to nothing, or a loop */ }
  const parent = dirname(path);
  if (parent === path) return path;
  const folder = resolveReal(parent, links);
  const here = join(folder, basename(path));
  let target: string | null = null;
  try { if (lstatSync(here).isSymbolicLink()) target = readlinkSync(here); } catch { /* not there at all */ }
  if (target === null || links >= MAX_LINKS) return here;
  return resolveReal(resolve(folder, target), links + 1);
}

/** `path` is inside `dir`, not `dir` itself. Both resolved. */
export function insideOf(dir: string, path: string): boolean {
  const rel = relative(dir, path);
  return !!rel && !rel.startsWith("..") && !rel.startsWith(sep);
}

/** What `decideCall` needs to know about the run, as it is when the call comes (a session's mode and its allowed
 * commands can change in the middle of a run). Every folder is resolved. */
export interface Situation {
  /** A development session's project folder and what its mode lets the run do there; null outside a session. */
  project: { root: string; mode: SessionMode; commands: readonly string[] } | null;
  /** The user's other trusted projects: free to look in, never to change. */
  others: readonly string[];
  /** Folders anyone's run may read (Zirma's skills), from the composition root. */
  readable: readonly string[];
  /** The files the user sent with this turn: free to read. */
  files: readonly string[];
  /** Nobody is there to answer (an automation's run): what would ask is refused. */
  unattended: boolean;
  /** The user's home folder: where the sensitive places are, and the widest a folder grant may not reach. */
  home: string;
  /** The system's temporary folders: free to read, and to write in a session set to always allow (engine-seam.md §3.1.2). */
  scratch: readonly string[];
  /** Files outside the project this conversation's runs changed, with the user's yes: free to read back. */
  written: readonly string[];
  /** Folders the user let this conversation read (「这次对话都允许」, grants.ts). */
  folders: readonly string[];
  /** The connectors' tools the user always allows, as `server/tool` (grants.ts `toolKey`). */
  tools: readonly string[];
  /** Zirma's own data directories (resolved): always ask, even on Linux, custom `ZIRMA_DATA_DIR`, or legacy names.
   * The executor always gives them (stage.ts zirmaDataDirs). */
  protectedDirs: readonly string[];
}

/** Places whose files always ask, however much else is allowed (engine-seam.md §3.1.2): keys, keychains, cookies,
 * mail, messages, browsers' profiles and Zirma's own data, under the home folder. */
const SENSITIVE_PLACES = [
  ".ssh", ".gnupg", ".aws", ".kube", ".docker", ".config/gcloud",
  "Library/Keychains", "Library/Cookies", "Library/Mail", "Library/Messages", "Library/Safari", "Library/Containers/com.apple.Safari",
  "Library/Application Support/Google/Chrome", "Library/Application Support/Firefox", "Library/Application Support/Arc",
  "Library/Application Support/BraveSoftware", "Library/Application Support/Microsoft Edge",
  "Library/Application Support/Zirma", "Library/Application Support/Zirma Dev",
] as const;
/** Files that hold secrets wherever they are: environment files, private keys, credential files. */
const SENSITIVE_FILE = /^(?:\.env(?:\..+)?|\.netrc|\.npmrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)|.+\.(?:pem|key|p12|pfx))$/i;

/** A place whose files always ask: no temporary folder, receipt or folder grant lets them through. */
export function sensitivePath(path: string, home: string, protectedDirs: readonly string[]): boolean {
  if (SENSITIVE_FILE.test(basename(path))) return true;
  if (protectedDirs.some((dir) => path === dir || insideOf(dir, path))) return true;
  return SENSITIVE_PLACES.some((place) => {
    const dir = join(home, place);
    return path === dir || insideOf(dir, path);
  });
}

/** The folder 「这次对话都允许」 would let a conversation read for this look: a file's own folder, or the folder
 * listed or searched. None when that is the root, the home folder or above it: too wide to allow in one click. */
function folderGrantFor(call: { how: "read" | "search" | "find" | "list"; path: string }, home: string): string | undefined {
  const folder = call.how === "read" ? dirname(call.path) : call.path;
  if (dirname(folder) === folder || folder === home || insideOf(folder, home)) return undefined;
  return folder;
}

/** In a session set to always allow, commands already read anywhere, so looking outside the project asks no more than
 * they do (engine-seam.md §3.1.2). A search or a find goes through everything below its folder: one that would pass
 * through a sensitive place (the home folder, say) still asks. */
function looksFreely(call: { how: "read" | "search" | "find" | "list"; path: string }, home: string, protectedDirs: readonly string[]): boolean {
  if (call.how === "read" || call.how === "list") return true;
  return ![...SENSITIVE_PLACES.map((place) => join(home, place)), ...protectedDirs].some((dir) => insideOf(call.path, dir));
}

export type CallDecision =
  | { verdict: "free" }
  | { verdict: "ask"; allowSession: boolean; grant?: string }
  | { verdict: "refuse"; tell: string };

const FREE: CallDecision = { verdict: "free" };
const refuse = (tell: string): CallDecision => ({ verdict: "refuse", tell });

/** The rule, engine-seam.md §3.1 and §3.1.2 (and dev-mode.md §4.3): the call's paths must already be resolved. A
 * `grant` on an ask is what answering "always" keeps: a command prefix for the session, a folder for the
 * conversation, or a connector's tool for good. */
export function decideCall(call: ExternalCall, situation: Situation): CallDecision {
  const { project } = situation;
  const ask = (allowSession = false, grant?: string): CallDecision =>
    situation.unattended ? refuse(GATE_TELL.denied) : { verdict: "ask", allowSession, ...(grant ? { grant } : {}) };
  switch (call.kind) {
    case "look": {
      const path = call.path;
      if (situation.readable.some((dir) => insideOf(dir, path))) return FREE;
      if (call.how === "read" && situation.files.includes(path)) return FREE;
      if (project && (path === project.root || insideOf(project.root, path))) return FREE;
      if (project && situation.others.some((other) => path === other || insideOf(other, path))) return FREE;
      if (sensitivePath(path, situation.home, situation.protectedDirs)) return ask();
      if (situation.scratch.some((dir) => insideOf(dir, path))) return FREE;
      if (call.how === "read" && situation.written.includes(path)) return FREE;
      if (situation.folders.some((dir) => path === dir || insideOf(dir, path))) return FREE;
      if (project?.mode === "edits" && looksFreely(call, situation.home, situation.protectedDirs)) return FREE;
      return ask(false, folderGrantFor(call, situation.home));
    }
    case "change": {
      if (!project) return refuse(GATE_TELL.noChanges);
      if (project.mode === "plan") return refuse(GATE_TELL.denied);
      const inProject = insideOf(project.root, call.path);
      if (project.mode === "edits") {
        if (inProject) return FREE;
        // The system's temporary folders: a script or a screenshot made along the way.
        if (!sensitivePath(call.path, situation.home, situation.protectedDirs) && situation.scratch.some((dir) => insideOf(dir, call.path))) return FREE;
      }
      return ask(inProject);
    }
    case "command": {
      if (!project) return refuse(GATE_TELL.noCommands);
      if (project.mode === "plan") return refuse(GATE_TELL.denied);
      if (project.mode === "edits" || commandAllowed(project.commands, call.command)) return FREE;
      return ask(true, simpleCommand(call.command) ? normalizeCommand(call.command) : undefined);
    }
    case "tool": {
      // Only a server the user connected is believed when it says a tool only reads, or offered "always".
      if (call.server === undefined) return ask();
      const key = toolKey(call.server, call.tool);
      return readOnlyByHints(call.hints) || situation.tools.includes(key) ? FREE : ask(false, key);
    }
    case "resource":
      // Reading a resource names the server the user connected; listing spans only the servers the adapter connected.
      if (call.how === "read" && call.server === undefined) return ask();
      return FREE;
    case "delegate":
      // Only a development session someone is there for hands work over, and a helper hands none on (one level).
      // Handing over allows nothing by itself: each call the helper makes is decided on its own, by the rows above.
      return project && !situation.unattended && call.under === undefined ? FREE : refuse(GATE_TELL.noDelegate);
    default:
      return ask();
  }
}

/** What the user is asked; the home node gives the words, in the user's language. */
export type GateQuestion = { kind: "command" | "create" | "rewrite" | "edit" | "read" | "look" } | { kind: "call"; tool: string; server?: string };
export type GateWords = (question: GateQuestion, locale: Locale, assistant: string) => string;

/** In English, for a core used without the home node's dictionary (tests, other hosts). */
export const englishGateWords: GateWords = (question, _locale, name) => {
  switch (question.kind) {
    case "command": return `Let ${name} run this command?`;
    case "create": return `Let ${name} create this file?`;
    case "rewrite": return `Let ${name} rewrite this file?`;
    case "edit": return `Let ${name} change this file?`;
    case "read": return `Let ${name} read this file?`;
    case "look": return `Let ${name} look in this place?`;
    case "call": return `Let ${name} use ${question.server ? `${question.server}'s ` : ""}“${question.tool}”?`;
  }
};

/** A permission question, as the executor opens it. */
export interface GateRequest {
  question: string;
  detail?: string;
  /** What the question is about, and so what answering "always" keeps (runs.ts `answerRequest`). */
  detailKind?: "command" | "folder" | "tool";
  /** Offer "allow for the rest of this session". */
  allowSession: boolean;
  /** Offer "always": a plain command (it, and longer ones that start with it, for the session); a folder (this
   * conversation reads it without asking); a connector's tool as `server/tool` (never asks again). */
  grant?: string;
}

/** A step as it is recorded. `kind` lets a device tell a command from other steps whatever the engine calls it.
 * `under` is the delegation's step, on a call made in one. A delegation's own step carries its `brief` when it is
 * first recorded, and when it ends how long it took, what came back (`conclusion`) and what the helper used. */
export interface GateStep {
  id: string; tool: string; kind: ExternalCall["kind"]; label: string; about?: string;
  status: "started" | "done" | "failed" | "declined" | "interrupted";
  exit?: number | null; ms?: number; output?: string;
  under?: string; brief?: string; conclusion?: string; spent?: DelegateSpent;
}

/** The most a delegation's step keeps of its brief and of what came back, in characters as they are stored. An
 * adapter that shortens a conclusion for the model (its start and its end, subagents.md §4.5) aims at the same size. */
export const DELEGATE_LIMITS = { brief: 4000, conclusion: 12_000 } as const;

/** What a run's gate is given by the executor that owns the run. */
export interface GateDeps {
  /** The run's situation now. */
  situation(): Situation;
  /** Opens a permission request and waits for the answer; rejects when the run stops. `recheck` is asked again when
   * the session's mode changes, and settles the open request when it has an answer of its own. */
  ask(request: GateRequest, recheck: () => "allow" | "deny" | undefined): Promise<string>;
  /** False once the run stopped here (cancelled, or this executor lost its lease). */
  live(): boolean;
  step(step: GateStep): void;
  /** A file the user let the run change was changed: in the project by its path there, elsewhere in full. */
  changed(file: { path: string; added: number; removed: number; created: boolean }): void;
  /** A call that may have changed something outside Zirma succeeded. */
  receipt(call: { tool: string; label: string; about?: string }): void;
  words: GateWords;
  locale: Locale;
  assistant: string;
  now?(): number;
  /** Called when deciding or asking throws unexpectedly; the call still fails closed as denied. */
  onError?(error: unknown): void;
}

/** A diff is shown with the question up to this size; past it, its first part and a note. */
const MAX_DIFF = 11_000;
const LOOK_LABELS = { read: "Read file", search: "Search files", find: "Find files", list: "List folder" } as const;
const CHANGE_LABELS = { write: "Write file", edit: "Edit file" } as const;

const short = (input: unknown): string | undefined => {
  const text = JSON.stringify(input ?? {});
  return text === "{}" ? undefined : text.length > 200 ? `${text.slice(0, 199)}…` : text;
};

/** The start of `text` that takes at most `max` characters as an event stores it: JSON, where a line break or a
 * quote takes two. An event's payload has a size it may not pass (events.ts), and a step's end must not be lost to it. */
function stored(text: string, max: number): string {
  const size = (end: number) => JSON.stringify(text.slice(0, end)).length - 2;
  let end = Math.min(text.length, max);
  // A character takes six at most (`\u0000`), so each pass cuts no more than it must.
  for (let over = size(end) - max; over > 0; over = size(end) - max) end -= Math.ceil(over / 6);
  return text.slice(0, end);
}

/** What a helper used, as it is kept: the counts that are real numbers, and the model's name. */
function spentOf(spent: DelegateSpent | undefined): DelegateSpent | undefined {
  if (!spent || typeof spent !== "object") return undefined;
  const kept: DelegateSpent = {};
  if (typeof spent.model === "string" && spent.model) kept.model = spent.model.slice(0, 200);
  for (const key of ["input", "output", "cacheRead", "cacheWrite", "cost"] as const) {
    const value = spent[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) kept[key] = value;
  }
  return Object.keys(kept).length ? kept : undefined;
}

/** The call with its paths resolved: a symlink inside the project to a file outside it counts as outside. */
function resolved(call: ExternalCall): ExternalCall {
  return call.kind === "look" || call.kind === "change" ? { ...call, path: realPath(call.path) } : call;
}

/** How a step names the call, and how the user's question does. */
function shown(call: ExternalCall, root: string | null): { tool: string; label: string; about?: string } {
  const where = (path: string) => (root && (path === root || insideOf(root, path)) ? relative(root, path) || "." : path);
  switch (call.kind) {
    case "look": {
      const place = where(call.path);
      return { tool: call.name ?? call.how, label: LOOK_LABELS[call.how], about: call.how === "search" && call.pattern ? `${call.pattern.slice(0, 80)} · ${place}` : place };
    }
    case "change": return { tool: call.name ?? call.how, label: CHANGE_LABELS[call.how], about: where(call.path) };
    case "command": return { tool: call.name ?? "command", label: "Run command", about: normalizeCommand(call.command).slice(0, 200) };
    case "tool": return { tool: call.name ?? call.tool, label: call.server ? `${call.server} · ${call.tool}` : call.tool, about: short(call.input) };
    case "resource": {
      const what = call.uri ?? (call.how === "templates" ? "resource templates" : "resources");
      return { tool: call.name ?? `resource_${call.how}`, label: call.server ? `${call.server} · ${what}` : what };
    }
    case "delegate": return { tool: call.name ?? "delegate", label: "Look into", about: call.title.trim().slice(0, 200) };
  }
}

/** The gate for one run, and the same decision for a command Zirma's own tools start (`process_start`). */
export function createExternalGate(deps: GateDeps): ExternalGate & {
  /** Asks about a command a Zirma tool runs; that tool records its own step. */
  command(question: string, command: string): Promise<"allow" | "deny">;
  /** At the end of the run: a step let through and never reported on is closed as interrupted. */
  settle(): void;
} {
  const now = deps.now ?? Date.now;
  /** The calls let through and not yet reported on, each with its step as it was recorded. */
  const open = new Map<string, { call: ExternalCall; step: Omit<GateStep, "status">; created: boolean; started: number }>();
  /** Questions wait here for the one before them: a run has one open request at a time. */
  let queue: Promise<unknown> = Promise.resolve();

  const ruling = (call: ExternalCall): "allow" | "deny" | undefined => {
    const decision = decideCall(call, deps.situation());
    return decision.verdict === "free" ? "allow" : decision.verdict === "refuse" ? "deny" : undefined;
  };

  /** Runs the rule, and asks when it says so: after the questions before it, and decided again then. */
  const permit = (call: ExternalCall, request: Omit<GateRequest, "allowSession" | "grant">): Promise<{ go: true } | { go: false; tell: string }> => {
    const first = decideCall(call, deps.situation());
    if (first.verdict === "free") return Promise.resolve({ go: true });
    if (first.verdict === "refuse") return Promise.resolve({ go: false, tell: first.tell });
    const turn = queue.then(async (): Promise<{ go: true } | { go: false; tell: string }> => {
      // The mode may have changed while it waited.
      const again = decideCall(call, deps.situation());
      if (again.verdict === "free") return { go: true };
      if (again.verdict === "refuse") return { go: false, tell: again.tell };
      const answer = await deps.ask({ ...request, allowSession: again.allowSession, ...(again.grant ? { grant: again.grant } : {}) }, () => ruling(call));
      return answer === "allow" || answer === "allow_session" || answer === "always" ? { go: true } : { go: false, tell: GATE_TELL.denied };
    });
    queue = turn.catch(() => undefined);
    return turn;
  };

  const question = (call: ExternalCall, created: boolean, about: string | undefined): Omit<GateRequest, "allowSession" | "grant"> => {
    const say = (kind: GateQuestion) => deps.words(kind, deps.locale, deps.assistant);
    switch (call.kind) {
      case "look": return { question: `${say({ kind: call.how === "read" ? "read" : "look" })}\n${call.path}`, detailKind: "folder" };
      case "change": return {
        question: `${say({ kind: created ? "create" : call.how === "write" ? "rewrite" : "edit" })}\n${call.path}`,
        ...(call.diff ? { detail: call.diff.length > MAX_DIFF ? `${call.diff.slice(0, MAX_DIFF)}\n… (diff truncated)` : call.diff } : {}),
      };
      case "command": return { question: say({ kind: "command" }), detail: call.command, detailKind: "command" };
      case "tool": return { question: `${say({ kind: "call", tool: call.tool, ...(call.server ? { server: call.server } : {}) })}${about ? `\n${about}` : ""}`, detailKind: "tool" };
      case "resource": return { question: say({ kind: "call", tool: call.uri ?? "resources", ...(call.server ? { server: call.server } : {}) }) };
      // The rule runs a delegation or refuses it; were it ever to ask, it asks by the delegation's name.
      case "delegate": return { question: say({ kind: "call", tool: call.title }) };
    }
  };

  return {
    async before(reported) {
      if (!deps.live()) return { step: "", go: false, tell: GATE_TELL.ended };
      const call = resolved(reported);
      const id = newId();
      const names = shown(call, deps.situation().project?.root ?? null);
      const created = call.kind === "change" && !existsSync(call.path);
      let verdict: { go: true } | { go: false; tell: string };
      try {
        verdict = await permit(call, question(call, created, names.about));
      } catch (error) {
        deps.onError?.(error);
        verdict = { go: false, tell: GATE_TELL.denied };
      }
      // Stopped while it waited: nothing is recorded, nothing runs.
      if (!deps.live()) return { step: id, go: false, tell: GATE_TELL.ended };
      // Under its delegation only while this run has that delegation open: any other id is an engine's mistake, and
      // the call is recorded as the session's own.
      const under = call.under !== undefined && open.get(call.under)?.call.kind === "delegate" ? call.under : undefined;
      const step = { id, tool: names.tool, kind: call.kind, label: names.label, ...(names.about ? { about: names.about } : {}), ...(under ? { under } : {}) };
      const brief = call.kind === "delegate" ? stored(call.brief, DELEGATE_LIMITS.brief) : "";
      const first = brief ? { ...step, brief } : step;
      if (!verdict.go) {
        deps.step({ ...first, status: "declined" });
        return { step: id, go: false, tell: verdict.tell };
      }
      deps.step({ ...first, status: "started" });
      open.set(id, { call, step, created, started: now() });
      return { step: id, go: true };
    },

    after(id, result) {
      const entry = open.get(id);
      // A second report, or one for a step this run never let through: an engine's mistake, not the user's record.
      if (!entry) return;
      open.delete(id);
      const { call, step } = entry;
      if (call.kind === "delegate") {
        const conclusion = typeof result.conclusion === "string" ? stored(result.conclusion, DELEGATE_LIMITS.conclusion) : "";
        const spent = spentOf(result.spent);
        deps.step({ ...step, status: result.ok ? "done" : "failed", ms: now() - entry.started, ...(conclusion ? { conclusion } : {}), ...(spent ? { spent } : {}) });
        return;
      }
      if (call.kind === "command") {
        const ok = result.ok && (result.exit === undefined || result.exit === 0);
        deps.step({ ...step, status: ok ? "done" : "failed", exit: result.exit ?? (result.ok ? 0 : null), ms: now() - entry.started, ...(result.output ? { output: result.output } : {}) });
        return;
      }
      deps.step({ ...step, status: result.ok ? "done" : "failed" });
      if (!result.ok) return;
      if (call.kind === "change") deps.changed({ path: step.about ?? call.path, added: result.added ?? 0, removed: result.removed ?? 0, created: entry.created });
      if (call.kind === "tool" && !(call.server !== undefined && readOnlyByHints(call.hints))) deps.receipt({ tool: step.tool, label: step.label, ...(step.about ? { about: step.about } : {}) });
    },

    async command(text, command) {
      const verdict = await permit({ kind: "command", command }, { question: text, detail: command, detailKind: "command" }).catch((error) => {
        deps.onError?.(error);
        return { go: false as const, tell: GATE_TELL.denied };
      });
      return verdict.go ? "allow" : "deny";
    },

    settle() {
      for (const entry of open.values()) deps.step({ ...entry.step, status: "interrupted" });
      open.clear();
    },
  };
}
