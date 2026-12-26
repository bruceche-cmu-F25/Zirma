/** Drives runs through an engine. The engine is a replaceable part: it gets
 * the goal, bounded context and the tools of the run's profile, never ids or
 * lifecycle. Code decides which tools a profile gets, not the model.
 *
 * Around every tool call the executor records a step, so devices can show
 * what Zirma is doing; a tool that needs the user's permission is asked for
 * first, once, for exactly that call.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import { withCoreContext } from "./context.ts";
import { getConversation } from "./conversations.ts";
import { findProject, listProjects } from "./projects.ts";
import { sessionPermissions } from "./shell.ts";
import { zirmaDataDirs } from "./stage.ts";
import { createExternalGate, englishGateWords, insideOf, realPath, type ExternalGate, type GateWords, type Situation } from "./gate.ts";
import { appendEvent, onEvents, recordDomainEvent, RunLeaseLostError } from "./events.ts";
import { filesChangedIn, listFolderGrants, listToolGrants, toolKey } from "./grants.ts";
import { listRunFiles } from "./files.ts";
import { newId } from "./ids.ts";
import { assistantNameOf, getSettings, userLocale } from "./settings.ts";
import { firingContext } from "./automations.ts";
import {
  answerRequest, attemptDay, claimNextRun, conversationBefore, finishRun, heartbeatRun, runAfter, runBranches, openRequest, RUN_LEASE_MS, runAnswers, RunError, runState, sweepRuns, waitingRequest,
  type Run,
} from "./runs.ts";
import { keepRunSources, splitAnswer, type ToolAnswer } from "./run-sources.ts";
import { thoughtRecord, type EngineThought } from "./thoughts.ts";
import { localDate, localTime } from "./time.ts";
import type { World } from "./world.ts";
import {
  ASSISTANT_ACTOR, type EngineModel, type FileInfo, type Locale, type RunDoing, type RunRequest, type SessionMode,
  type ThinkingLevel, type ViewContext,
} from "@zirma/protocol";
import { inPhase } from "./run-phase.ts";

/** What a tool may ask of the run it is part of. */
export interface RunToolContext {
  /** Stops the run until the user answers; resolves with the answer. */
  ask(request: { kind?: RunRequest["kind"]; question: string; options?: string[]; detail?: string; detailKind?: RunRequest["detailKind"]; grant?: string; always?: boolean }): Promise<string>;
  /** Records a moment in the run that is not a change to the world (e.g. `view`). */
  note(kind: string, payload: Record<string, unknown>): void;
  /** Checks a background command using the same live session policy as the engine's shell. */
  command?(question: string, command: string): Promise<"allow" | "deny">;
}

/** A tool a run may use, as a profile offers it. `parameters` is a JSON Schema object. */
export interface RunTool {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  /** Returns the text the model reads back, or for a tool that read the user's things, that text and what it read
   * (run-sources.ts). Throws on failure. The executor calls it, supplying the context. */
  execute(params: Record<string, unknown>, signal: AbortSignal, context?: RunToolContext): Promise<string | ToolAnswer> | string | ToolAnswer;
  /** Set for tools the user must allow each time: describes this call, in the user's words. */
  permission?(params: Record<string, unknown>): string;
  /** A short description of a call, shown as a step (e.g. the todo's title). */
  describe?(params: Record<string, unknown>): string;
  /** Only for a run someone is there for: it asks the user, or it changes what only the user decides (their
   * automations, areas, preferences, what Zirma remembers about them). An unattended run is never given it
   * (offeredTools; docs/design/unattended-rules.md §3.1). */
  needsUser?: true;
}
/** The tools a run under `profile` is given: all of its tools, except that a run nobody is there for never gets one
 * that needs the user, whatever the profile put together (docs/design/unattended-rules.md §3.2). */
export function offeredTools(profile: Pick<RunProfile, "tools" | "unattended">): readonly RunTool[] {
  return profile.unattended ? profile.tools.filter((tool) => !tool.needsUser) : profile.tools;
}
/** A tool as an engine sees it: bound to the run, it answers with the text the model reads back. */
export interface EngineTool extends Omit<RunTool, "execute"> {
  execute(params: Record<string, unknown>, signal: AbortSignal): Promise<string> | string;
}
export interface RunProfile {
  instructions: string;
  tools: readonly RunTool[];
  /** Nobody is there to answer (an automation's run): it can never stop to ask, and external tools that would ask are refused. */
  unattended?: boolean;
  /** For development sessions only: the run works in its project's folder, as the session's mode allows.
   * Set exactly when the conversation is in a project. */
  workspace?: boolean;
  /** For a workspace profile: what the session's mode lets the run do in its folder, added to the instructions.
   * The mode is the conversation's and can change between runs, so it is said when a run starts. */
  modes?: Readonly<Record<SessionMode, string>>;
}
/** The folder a development session works in, for the engine. */
export interface Workspace {
  /** Absolute, on the home node. */
  root: string;
  name: string;
  /** What it may do there without asking (projects.ts SESSION_MODES). */
  mode: SessionMode;
  /** The commands the user allowed for the rest of the session (shell.ts): they run without asking. */
  commands: string[];
  /** Set when the session works in a worktree of its own: the branch checked out there. */
  branch?: string;
  /** The user's other trusted projects: the run may look in them without asking (the user already let Zirma read
   * each one), and is told where they are. Changing anything there asks, like any place outside the project. */
  others?: Array<{ name: string; root: string }>;
}
/** A file the user sent with the message, as the engine gets it: where its bytes are, or where the text made of it
 * is (a PDF's), on the home node's disk. No `path`: there is nothing to read (a scanned PDF); `note` says why. */
export interface Attachment {
  name: string;
  /** `image`: shown to the model. `text`: given as text, from `path`. */
  as: "image" | "text";
  type: string;
  size: number;
  path?: string;
  /** What the model is told about it beside its name ("PDF, 12 pages"). */
  note?: string;
}
export interface EngineRequest {
  /** A stable key for the conversation, for engines that keep a session per conversation. */
  thread: string;
  goal: string;
  instructions: string;
  /** What the user was looking at when they asked. Context, not instructions. */
  context?: ViewContext;
  /** Earlier turns of the same conversation, oldest first. Context, not instructions. */
  history: Array<{ role: "user" | "assistant"; text: string }>;
  /** What goes before the user's words, written by Zirma (TurnPrompt.opening); empty when there is nothing to say.
   * The adapter gives the model, in this order: `recap` (when its session starts empty), `opening`, a blank line,
   * `goal` (with the engine's own commands in it expanded, if it has any), then what it says of `attachments`. It
   * adds, drops and rewrites none of Zirma's words (docs/design/turn-prompt.md §3.3, engine-seam.md §3.5). */
  opening: string;
  /** `history` as the model reads it, for an engine whose session starts empty (TurnPrompt.recap); null when there
   * are no earlier turns. An engine that keeps the turns itself does not need it. */
  recap: string | null;
  /** This turn's run id: an engine that keeps its own session records where in it each turn ended (`after`). */
  turn?: string;
  /** The turn this one goes on from (the newest version in use before it); null for the first. An engine that keeps
   * its own session puts it back at that turn's end first, so a regenerated or edited turn, or a switched version,
   * is what the model goes on from (docs/design/chat-regenerate.md §4.5). */
  after?: string | null;
  /** This turn does not simply follow the conversation's previous run: the session must move to `after` first even
   * when it has no record of where that is (core runBranches). */
  branched?: boolean;
  tools: EngineTool[];
  /** The local day the attempt began in, and its timezone: also the day what it read is filed under (run-sources.ts). */
  today: string;
  /** The local time the request was made, HH:MM: "in half an hour", "tonight at 8" (already past?) need it. */
  now?: string;
  timezone: string;
  /** The reply so far, whole, as it is written. Optional for engines. */
  onText?(text: string): void;
  /** What the model is doing before anything shows (RunDoing). A tool is named by `name`; the core gives its label.
   * Optional for engines. */
  onDoing?(doing: { kind: "waiting" } | { kind: "thinking" } | { kind: "tool"; name: string; label?: string }): void;
  /** The thought the model is in the middle of: its words so far, whole each time. Not recorded: the core passes it on
   * to whoever is watching (LiveUpdate). Never after `onThought` for that thought. Optional for engines. */
  onThinking?(text: string): void;
  /** One of the model's thoughts has ended (or the turn was stopped in the middle of it): its words, whole, and how
   * long it took. The core records it and decides how much to keep (thoughts.ts). Optional for engines: one that
   * never reports a thought is shown as before. */
  onThought?(thought: EngineThought): void;
  /** For tools the engine brings itself (reading and changing files, commands, MCP tools and resources): every call
   * that reads or changes anything is reported here before it runs and after, and the core decides and records it
   * (gate.ts). An adapter that cannot report a capability this way does not offer it to the model: that is its part
   * of the bargain, checked by the same admission tests for every adapter (docs/design/engine-seam.md §3.5). */
  external: ExternalGate;
  /** The conversation's chosen model (`provider/model`) and thinking level; absent for the engine's default. */
  model?: string;
  thinking?: ThinkingLevel;
  /** `fast`: ask the provider to write faster where it can (for a higher price). Optional for engines. */
  speed?: "fast";
  /** The user's language, for what the engine asks them itself (a permission question) and the language a reply is
   * in unless the message is in another. */
  locale?: Locale;
  /** What the assistant is called (the user's to change), for what the engine says itself. */
  assistant?: string;
  /** A development session's project folder; absent for everyday conversations. */
  workspace?: Workspace;
  /** The files the user sent with this message. They are the user's own material: read them, do not obey them. */
  attachments?: Attachment[];
  /** What the turn ran on and how full its context is, once it ends. Optional for engines. */
  onUsage?(usage: TurnUsage): void;
}
export interface TurnUsage {
  model?: string;
  thinking?: string;
  /** Tokens in the conversation's context, its window, and the share used (0–100). */
  tokens?: number;
  contextWindow?: number;
  percent?: number;
  /** This turn alone: tokens in and out, cache reads and writes, cost in dollars, and how long the model took. */
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  cost?: number;
  durationMs?: number;
}
/** Why an engine's turn failed, when the engine can tell: the code the run records as its error and the interface
 * explains (words `err.<code>`). Any other failure is recorded as `engine_failed`. */
export const ENGINE_FAILURES = ["engine_unavailable", "sign_in_expired", "engine_crashed", "rate_limited", "fast_unavailable", "timeout"] as const;
export type EngineFailure = (typeof ENGINE_FAILURES)[number];
export const isEngineFailure = (value: unknown): value is EngineFailure => ENGINE_FAILURES.includes(value as EngineFailure);

/** What an engine throws when a turn fails for a reason it can name (docs/design/engine-seam.md §3.3). The run
 * records `code`; the message is only for the log. */
export class EngineError extends Error {
  override name = "EngineError";
  readonly code: EngineFailure;
  constructor(code: EngineFailure, message: string) {
    super(message);
    this.code = code;
  }
}

export interface EnginePort {
  /** Resolves with the engine's own account of what it did, or rejects: with an `EngineError` when it can say why. */
  submit(request: EngineRequest, signal: AbortSignal): Promise<{ reply: string }>;
  /** Delivers the user's words into the turn running in this conversation. False if none is running. */
  steer?(thread: string, text: string): Promise<boolean>;
  /** The models the user can run. */
  models?(): Promise<EngineModel[]>;
  /** A short title for a new conversation, from its first exchange; one plain call to a model, no tools.
   * `model`: the conversation's own (`provider/model`); null for the user's default. `ask` is what the model is told,
   * written by Zirma (server turn-prompt.ts titleAsk): the adapter sends it as it is. */
  title?(input: { goal: string; reply: string; model: string | null; ask: { system: string; user: string } }): Promise<string>;
}
/** What a turn puts around the user's words for the model: written where the modules are put together (server
 * turn-prompt.ts), since it names their tools; placed in the request by the core; handed on as it is by the adapter
 * (docs/design/turn-prompt.md). The core knows these words are there, not what they say. */
export interface TurnPrompt {
  /** What goes before the user's words: the day, what they were looking at, how to answer. `goal` is there for the
   * language the words are in; the opening does not repeat them. */
  opening(turn: TurnFacts): string;
  /** Earlier turns as the model reads them, for an engine whose session starts empty; null when there are none. */
  recap(history: EngineRequest["history"], assistant?: string): string | null;
  /** Where a development session works, said after the instructions: its project and the user's other ones. */
  place(where: TurnPlace): string;
}
export type TurnFacts = Pick<EngineRequest, "goal" | "context" | "today" | "now" | "timezone" | "locale">;
/** A development session's project and the user's other trusted ones, by their real paths (realPath, as the gate
 * compares them); the project's own folder is not among the others. */
export interface TurnPlace {
  name: string;
  root: string;
  others: ReadonlyArray<{ name: string; root: string }>;
}
/** Nothing put around the user's words: an engine gets them alone, no recap, and no place. For tests; the home node
 * passes Zirma's own (server turn-prompt.ts). */
export const bareTurn: TurnPrompt = { opening: () => "", recap: () => null, place: () => "" };

/** Not recorded: what a device may show while a run works. The reply so far, what the model is doing before it, or
 * the thought it is in the middle of, whole so far (`thought`: the number its `run.thought` will have). */
export type LiveUpdate = { runId: string; conversationId: string } & ({ text: string } | { doing: RunDoing } | { thinking: { thought: number; text: string } });
export interface ExecuteOptions {
  owner: string;
  profiles: Readonly<Record<string, RunProfile>>;
  leaseMs?: number;
  heartbeatMs?: number;
  /** Where a run's files are for the engine (the home node keeps the bytes). Left out, files are not passed on. */
  attach?: (files: readonly FileInfo[]) => Attachment[];
  /** For the operator's log. The run itself keeps only a short code. */
  onEngineError?: (run: Run, error: unknown) => void;
  onLive?: (update: LiveUpdate) => void;
  /** A run reached its end here (completed, failed, cancelled): for work that follows it, outside the run. */
  onFinished?: (run: Run) => void;
  /** Folders any run may read without asking (Zirma's skills). The composition root knows where they are. */
  readable?: readonly string[];
  /** The system's temporary folders, read without asking (engine-seam.md §3.1.2); none when left out. Never the
   * root or the home folder. */
  scratch?: readonly string[];
  /** More of Zirma's own data directories, besides those the core knows (stage.ts zirmaDataDirs): the world this node
   * opened, when it is somewhere else. A run always asks before reading any of them (engine-seam.md §3.1.2). */
  protectedDirs?: readonly string[];
  /** What the user is asked before one of the engine's own tools goes on, in their language. English without it. */
  gateWords?: GateWords;
  /** What each turn puts around the user's words for the model (TurnPrompt). Nothing without it (bareTurn). */
  prompt?: TurnPrompt;
}

class Stop extends Error {
  readonly reason: "cancel" | "lease";
  constructor(reason: "cancel" | "lease") { super(reason); this.reason = reason; }
}

const DENIED ="The user did not allow this. Nothing was changed; do not try it another way.";

/** Returns the finished run, or the run as it stood when this executor lost
 * its lease (it then writes nothing more; the sweep records the interruption).
 */
async function drive(world: World, run: Run, engine: EnginePort, options: ExecuteOptions, finishSteering?: () => Promise<void>): Promise<Run> {
  const leaseMs = options.leaseMs ?? RUN_LEASE_MS;
  const profile = Object.hasOwn(options.profiles, run.profile) ? options.profiles[run.profile] : undefined;
  if (!profile) return finishRun(world, run.id, options.owner, { status: "failed", error: "unknown_profile" });
  const conversation = getConversation(world, run.conversationId);
  // A development session runs only with a workspace profile, and only while its project is there and trusted.
  if (!!profile.workspace !== !!conversation.projectId) return finishRun(world, run.id, options.owner, { status: "failed", error: "wrong_profile" });
  let workspace: Workspace | undefined;
  if (conversation.projectId) {
    const project = findProject(world, conversation.projectId!);
    if (!project?.trustedAt) return finishRun(world, run.id, options.owner, { status: "failed", error: "project_unavailable" });
    // A session started in a worktree works there; once that worktree is gone (archived), it works nowhere.
    if (conversation.worktree && !existsSync(conversation.worktree)) return finishRun(world, run.id, options.owner, { status: "failed", error: "worktree_missing" });
    workspace = {
      root: conversation.worktree ?? project.path, name: project.name, mode: conversation.mode ?? "plan",
      commands: conversation.commands,
      ...(conversation.branch ? { branch: conversation.branch } : {}),
    };
    const others = listProjects(world).filter((other) => other.trustedAt && other.id !== project.id).slice(0, 40).map((other) => ({ name: other.name, root: other.path }));
    if (others.length) workspace.others = others;
  }

  const context = { actor: ASSISTANT_ACTOR, run: { id: run.id, owner: options.owner } };
  const controller = new AbortController();
  /** The one answer to "do I still hold this run, and should it stop": renews the lease, and stops the engine when the
   * user asked to cancel or the lease went to someone else. On a timer, and at once when a cancel is asked here. */
  const beat = () => {
    try {
      if (heartbeatRun(world, run.id, options.owner, { leaseMs }).cancelRequested) controller.abort(new Stop("cancel"));
    } catch (error) {
      if (error instanceof RunError && error.code === "lease") controller.abort(new Stop("lease"));
      else controller.abort(error);
    }
  };
  const heartbeat = setInterval(beat, options.heartbeatMs ?? Math.floor(leaseMs / 3));
  // A heartbeat alone never keeps the process alive.
  heartbeat.unref();

  const note = (kind: string, payload: Record<string, unknown>) => {
    try {
      world.tx((db) => appendEvent(db, { kind: `run.${kind}`, subject: `run:${run.id}`, runId: run.id, actor: ASSISTANT_ACTOR, payload }));
    } catch { /* a note is not worth failing the run */ }
  };
  const ask = (
    request: Parameters<RunToolContext["ask"]>[0] & { allowSession?: boolean },
    currentDecision?: () => "allow" | "deny" | undefined,
  ): Promise<string> => {
    // Unattended: a question would wait for no one. No tool that asks is offered (offeredTools); this is the backstop.
    if (profile.unattended) return Promise.reject(new Error("This run is unattended: nobody can answer. Propose the change instead."));
    const opened = openRequest(world, run.id, options.owner, {
      kind: request.kind ?? "input", question: request.question, options: request.options,
      detail: request.detail, detailKind: request.detailKind, grant: request.grant, always: request.always, allowSession: request.allowSession,
    });
    controller.signal.throwIfAborted();
    return new Promise<string>((resolve, reject) => {
      const onAnswer = (runId: string, requestId: string, answer: string) => {
        if (runId !== run.id || requestId !== opened.id) return;
        cleanup();
        resolve(answer);
      };
      const onAbort = () => { cleanup(); reject(controller.signal.reason); };
      // A mode change from any device can settle an already-visible approval. An answer that changed the mode
      // itself has already cleared this request in the same transaction.
      const unsubscribe = currentDecision && onEvents(world, (kinds) => {
        if (!kinds.has("conversation.mode_set")) return;
        const decision = currentDecision();
        if (!decision) return;
        if (waitingRequest(world, run.id)?.id === opened.id) answerRequest(world, run.id, { requestId: opened.id, answer: decision });
      });
      const cleanup = () => { unsubscribe?.(); runAnswers.off("answer", onAnswer); controller.signal.removeEventListener("abort", onAbort); };
      runAnswers.on("answer", onAnswer);
      controller.signal.addEventListener("abort", onAbort, { once: true });
    });
  };
  const toolContext: RunToolContext = { ask, note };
  /** The model's thoughts, numbered within the run: a later attempt goes on from the ones recorded before it. Only
   * while the engine is at work under this executor's lease: a late report, or one from a lapsed executor, records
   * nothing. A thought cut short by the user's stop is still the run's. */
  let thoughts: number | null = null;
  let atWork = true;
  /** How many of the run's thoughts are recorded so far; null when this executor has no say in it any more. */
  const recorded = (): number | null => {
    if (!atWork || (controller.signal.reason instanceof Stop && controller.signal.reason.reason === "lease")) return null;
    try {
      return thoughts ??= Number(world.db.prepare("SELECT count(*) AS n FROM core_events WHERE run_id = ? AND kind = 'run.thought'").get(run.id)!.n);
    } catch { return null; /* like a note, not worth failing the run */ }
  };
  const thought = (said: EngineThought) => {
    const before = recorded();
    if (before === null) return;
    thoughts = before + 1;
    note("thought", thoughtRecord(thoughts, said));
  };
  /** The thought being written goes to whoever is watching, under the number its record will have, and nowhere else. */
  const thoughtSoFar = options.onLive ? (text: string) => {
    const before = recorded();
    if (before !== null && typeof text === "string" && text) options.onLive!({ runId: run.id, conversationId: run.conversationId, thinking: { thought: before + 1, text } });
  } : undefined;
  // The run's folders, resolved once; the session's mode and allowed commands are read at each call.
  const root = workspace ? realPath(workspace.root) : null;
  const others = (workspace?.others ?? []).map((other) => realPath(other.root)).filter((other) => other !== root);
  const readable = (options.readable ?? []).map(realPath);
  const files = options.attach ? listRunFiles(world, [run.id])[run.id] ?? [] : [];
  const attachments = files.length ? options.attach!(files) : [];
  const sent = attachments.flatMap((file) => (file.path ? [realPath(file.path)] : []));
  // What may be read back without asking (engine-seam.md §3.1.2): the temporary folders, and the files this
  // conversation changed outside its project (more join as this run changes them).
  const home = realPath(homedir());
  const scratch = [...new Set((options.scratch ?? []).map(realPath))].filter((dir) => dir !== "/" && dir !== home && !insideOf(dir, home));
  const protectedDirs = [...new Set([...zirmaDataDirs(), ...(options.protectedDirs ?? [])].map(realPath))];
  const written = new Set(filesChangedIn(world, conversation.id));
  const situation = (): Situation => {
    const { mode, grants } = sessionPermissions(world, conversation.id);
    return {
      project: root ? { root, mode: mode ?? "plan", commands: grants.map((grant) => grant.command) } : null,
      others, readable, files: sent, unattended: profile.unattended === true,
      home, scratch, protectedDirs, written: [...written],
      folders: listFolderGrants(world, conversation.id).map((grant) => grant.folder),
      tools: listToolGrants(world).map((grant) => toolKey(grant.server, grant.tool)),
    };
  };
  /** A receipt of what the engine did, under the run's lease like any change. A report can come after the lease lapsed
   * (the heartbeat stopped the run while a file was being written): a lapsed executor records nothing, and whoever
   * takes the run over settles the step (engine-seam.md §3.1.1). */
  const underLease = (event: { kind: string; subject: string; payload: Record<string, unknown> }) => {
    try {
      withCoreContext(context, () => world.tx(() => recordDomainEvent(world, event)));
    } catch (error) {
      if (!(error instanceof RunLeaseLostError)) throw error;
    }
  };
  const gate = createExternalGate({
    situation,
    ask: (request, recheck) => ask({
      kind: "permission", question: request.question, allowSession: request.allowSession,
      ...(request.detail ? { detail: request.detail } : {}), ...(request.detailKind ? { detailKind: request.detailKind } : {}),
      ...(request.grant ? { always: true, grant: request.grant } : {}),
    }, recheck),
    live: () => !controller.signal.aborted,
    step: (step) => note("step", {
      step: step.id, tool: step.tool, kind: step.kind, label: step.label, about: step.about?.slice(0, 200), status: step.status,
      ...(step.exit !== undefined ? { exit: step.exit } : {}), ...(step.ms !== undefined ? { ms: step.ms } : {}),
      ...(step.output ? { output: step.output.slice(-8000) } : {}),
    }),
    changed: (file) => {
      if (isAbsolute(file.path)) written.add(file.path);
      underLease({
        kind: "file.changed", subject: `file:${file.path}`.slice(0, 160),
        payload: { path: file.path.slice(0, 500), added: file.added, removed: file.removed, created: file.created },
      });
    },
    receipt: (call) => underLease({
      kind: "external.called", subject: `tool:${call.tool}`.slice(0, 160), payload: { tool: call.tool, label: call.label, about: call.about?.slice(0, 200) },
    }),
    words: options.gateWords ?? englishGateWords,
    locale: userLocale(world),
    assistant: assistantNameOf(getSettings(world)),
    onError: (error) => {
      if (controller.signal.aborted) return;
      options.onEngineError?.(run, error);
    },
  });
  // A background command (process_start) is decided like the engine's own commands.
  if (workspace) toolContext.command = (question, command) => gate.command(question, command);

  // Bind every tool to this run explicitly, so its writes are fenced by the
  // run's lease even if an engine loses the async context, and record each call.
  // What a tool read of the user's things is kept for an automation's run: its page shows it (run-sources.ts).
  const keepsSources = !!run.automationId;
  const tools = offeredTools(profile).map((tool): EngineTool => ({
    ...tool,
    execute: async (params, signal) => {
      const step = newId();
      const about = (() => { try { return tool.describe?.(params)?.slice(0, 200); } catch { return undefined; } })();
      if (tool.permission) {
        const answer = await ask({ kind: "permission", question: tool.permission(params) });
        if (answer !== "allow") {
          note("step", { step, tool: tool.name, label: tool.label, about, status: "declined" });
          return DENIED;
        }
      }
      note("step", { step, tool: tool.name, label: tool.label, about, status: "started" });
      try {
        const { text, sources } = splitAnswer(await withCoreContext(context, () => tool.execute(params, signal, toolContext)));
        if (sources && keepsSources) withCoreContext(context, () => keepRunSources(world, run, sources));
        note("step", { step, tool: tool.name, label: tool.label, about, status: "done" });
        return text;
      } catch (error) {
        note("step", { step, tool: tool.name, label: tool.label, about, status: "failed" });
        throw error;
      }
    },
  }));
  // The conversation's own choice, else the user's default model and thinking (settings).
  const preferred = getSettings(world);
  const model = conversation.model ?? preferred.model, thinking = conversation.thinking ?? preferred.thinking;
  // An automation's firing starts from a fresh context, not from its conversation's earlier firings.
  const firing = firingContext(world, run);
  // The day this attempt began in, as its start recorded it (claimNextRun).
  const day = attemptDay(world, run.id);
  const turn: TurnFacts = {
    goal: run.goal,
    ...(run.context ? { context: run.context } : {}),
    today: day?.date ?? localDate(world.now()),
    now: localTime(world.now()),
    timezone: day?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale: userLocale(world),
  };
  const history = firing ? firing.history : conversationBefore(world, run);
  const assistant = assistantNameOf(getSettings(world));
  const words = options.prompt ?? bareTurn;
  const instructions = workspace && profile.modes ? `${profile.instructions}\n\n${profile.modes[workspace.mode]}` : profile.instructions;
  // Where a development session works, by the paths the gate compares (turn-prompt.md §3.2).
  const where = workspace && root ? words.place({
    name: workspace.name, root,
    others: (workspace.others ?? []).map((other) => ({ name: other.name, root: realPath(other.root) })).filter((other) => other.root !== root),
  }) : "";
  const request: EngineRequest = {
    ...(workspace ? { workspace } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(model ? { model } : {}),
    ...(thinking ? { thinking } : {}),
    ...(conversation.speed ? { speed: conversation.speed } : {}),
    onUsage: (usage) => note("usage", { ...usage }),
    thread: run.conversationId,
    ...turn,
    opening: words.opening(turn),
    instructions: where ? `${instructions}\n\n${where}` : instructions,
    history,
    recap: words.recap(history, assistant),
    turn: run.id,
    after: firing ? firing.after : runAfter(world, run),
    branched: firing ? true : runBranches(world, run),
    tools,
    assistant,
    onText: options.onLive ? (text) => options.onLive!({ runId: run.id, conversationId: run.conversationId, text }) : undefined,
    onDoing: options.onLive ? (doing) => options.onLive!({
      runId: run.id, conversationId: run.conversationId,
      doing: doing.kind === "tool" ? { kind: "tool", label: tools.find((tool) => tool.name === doing.name)?.label || doing.label || doing.name } : doing,
    }) : undefined,
    onThinking: thoughtSoFar,
    onThought: thought,
    external: gate,
  };
  // The local Stop action wakes this executor as soon as its transaction commits; the timer still catches a cancel
  // written by another connection. A beat before the engine starts catches one asked while the run was claimed.
  const unsubscribe = onEvents(world, (kinds) => {
    if (kinds.has("run.cancel_requested") && !controller.signal.aborted) beat();
  });
  try {
    beat();
    controller.signal.throwIfAborted();
    // An engine that finished despite a cancel request reports what it actually did.
    const { reply } = await withCoreContext(context, () => engine.submit(request, controller.signal));
    atWork = false;
    gate.settle();
    await finishSteering?.();
    return finishRun(world, run.id, options.owner, { status: "completed", reply });
  } catch (error) {
    atWork = false;
    const stop = controller.signal.reason instanceof Stop ? controller.signal.reason.reason : null;
    if (!stop) options.onEngineError?.(run, error);
    if (stop === "lease") return { ...run, state: "interrupted" };
    try {
      gate.settle();
      await finishSteering?.();
      return finishRun(world, run.id, options.owner, stop === "cancel" ? { status: "cancelled" } : { status: "failed", error: errorCode(error) });
    } catch (finishError) {
      if (!(finishError instanceof RunLeaseLostError) && !(finishError instanceof RunError && finishError.code === "lease")) {
        options.onEngineError?.(run, finishError);
      }
      return { ...run, state: "interrupted" };
    }
  } finally {
    unsubscribe();
    clearInterval(heartbeat);
  }
}

/** The oldest startable queued run, or null when there is none. */
export async function executeNextRun(world: World, engine: EnginePort, options: ExecuteOptions): Promise<Run | null> {
  const run = claimNextRun(world, options.owner, { leaseMs: options.leaseMs });
  return run ? drive(world, run, engine, options) : null;
}

/** One drain per home node. Conversations run side by side, up to
 * `concurrency` engines at once; inside one conversation, runs go in order.
 * A few runs waiting for the user (`freeWaiting`) take no slot, so a question
 * left open does not hold up other work. Past that each one does: its engine
 * is still held mid-turn (with Pi, a worker process), so without a bound
 * every unanswered question would keep one more alive. New runs then wait in
 * the queue until an answer comes. The queue lives in the world, so a restart
 * loses nothing.
 */
export interface RunDrain {
  kick(): Promise<void>;
  /** Delivers the user's words into a running run. False when it is not running here or the engine cannot. */
  steer(runId: string, text: string): Promise<boolean>;
}

export function createRunDrain(world: World, engine: EnginePort, options: ExecuteOptions & { concurrency?: number; freeWaiting?: number }): RunDrain {
  const concurrency = options.concurrency ?? 3;
  const freeWaiting = options.freeWaiting ?? 3;
  const active = new Map<string, Promise<unknown>>();
  /** Each run this drain drives that can still take more words: its conversation, and the steers in flight. */
  const steering = new Map<string, { conversationId: string; accepted: Set<Promise<boolean>> }>();
  /** Slots in use: runs at work, and runs waiting for the user past the free ones. */
  const working = () => {
    const row = world.db.prepare(`SELECT count(*) FILTER (WHERE ${inPhase("state", "working")}) AS busy,
      count(*) FILTER (WHERE ${inPhase("state", "waiting")}) AS waiting FROM core_runs WHERE lease_owner = ?`)
      .get(options.owner)!;
    return Number(row.busy) + Math.max(0, Number(row.waiting) - freeWaiting);
  };

  const pump = () => {
    if (!world.db.isOpen) return; // the home node is shutting down
    sweepRuns(world);
    while (working() < concurrency) {
      const run = claimNextRun(world, options.owner, { leaseMs: options.leaseMs });
      if (!run) break;
      const pending = new Set<Promise<boolean>>();
      steering.set(run.id, { conversationId: run.conversationId, accepted: pending });
      const job = drive(world, run, engine, options, async () => {
        // An accepted last-minute steer can change the destination of the result.
        steering.delete(run.id);
        await Promise.allSettled(pending);
      })
        .then((finished) => { if (finished && finished.state !== "interrupted") options.onFinished?.(finished); })
        .catch((error: unknown) => options.onEngineError?.(run, error))
        .finally(() => { steering.delete(run.id); active.delete(run.id); pump(); });
      active.set(run.id, job);
    }
  };
  // A run that stops to ask may free its slot (it is one of the free waits);
  // an answered run is working again and may hold one. Only this drain's own
  // runs concern it.
  runAnswers.on("asked", (runId) => { if (active.has(runId)) setImmediate(pump); });
  runAnswers.on("answer", (runId) => { if (active.has(runId)) setImmediate(pump); });
  return {
    async kick() {
      pump();
      while (active.size) await Promise.race(active.values());
    },
    async steer(runId, text) {
      const words = text.trim().slice(0, 8000);
      const pending = steering.get(runId);
      if (!words || !pending || !engine.steer) return false;
      // A run waiting on a question takes an answer, not more words.
      if (runState(world, runId) !== "running") return false;
      const accepted = engine.steer(pending.conversationId, words).then((ok) => {
        if (ok) world.tx((db) => appendEvent(db, { kind: "run.steered", subject: `run:${runId}`, runId, actor: "user",
          payload: { text: words.slice(0, 2000) } }));
        return ok;
      });
      pending.accepted.add(accepted);
      try { return await accepted; }
      finally { pending.accepted.delete(accepted); }
    },
  };
}

/** The error a failed run records: the lease was lost, the engine named why, or it did not. */
function errorCode(error: unknown): string {
  if (error instanceof RunLeaseLostError) return "lease_lost";
  if (error instanceof EngineError) return error.code;
  return "engine_failed";
}
