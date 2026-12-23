/** Messages between the home node and an engine worker process.
 *
 * The model runs in the worker; Zirma's tools run in the home node, because
 * they write the world under the run's lease. So a tool call travels to the
 * home node and its result comes back. One worker handles one run at a time.
 */
import type { Attachment, EngineFailure, ExternalCall, ExternalResult, Workspace } from "@zirma/core";

/** A tool as the worker sees it: its description only. */
export interface ToolSpec {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface RunJob {
  /** Opaque to the worker: a key for the conversation's session. */
  thread: string;
  instructions: string;
  /** What Zirma puts before the user's words (EngineRequest.opening): handed on as it is. */
  opening: string;
  /** The user's words as typed, kept apart so the worker can expand a selected skill in them alone. */
  goal: string;
  /** Earlier turns as Zirma wrote them (EngineRequest.recap), for a session that starts empty (a conversation older
   * than its session). */
  recap: string | null;
  /** The turn this one goes on from, and whether it does not simply follow the session's last run (a regenerated or
   * edited turn, or after switching versions): the worker moves the session there first (turns.ts). Absent from an
   * older home node: the session goes on where it is. */
  after?: string | null;
  branched?: boolean;
  /** This turn's run id in the core, under which the worker records where the turn ended. */
  turn?: string;
  tools: ToolSpec[];
  /** `provider/model` and thinking level for this conversation; absent for Pi's defaults. */
  model?: string;
  thinking?: string;
  /** `fast`: the provider is asked to write faster, where it offers that (protocol fastSpeed). */
  speed?: "fast";
  /** A development session's project folder: the session works there, with the file tools its access allows. */
  workspace?: Workspace;
  /** The files the user sent with this turn: images are shown to the model, text is put into the turn (a long one is
   * left on disk for the model to read). */
  attachments?: Attachment[];
}

export type ModelInfo = import("@zirma/core").EngineModel;
export interface UsageInfo {
  model?: string; thinking?: string; tokens?: number; contextWindow?: number; percent?: number;
  /** This turn alone: tokens in and out, cache reads and writes, cost in dollars, and how long it took. */
  input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: number; durationMs?: number;
}

/** What the model is doing (core RunDoing); a tool by its name, the core finds its label. */
export type Doing = { kind: "waiting" } | { kind: "thinking" } | { kind: "tool"; name: string; label?: string };

export type ToParent =
  | { type: "tool"; run: string; call: string; name: string; params: Record<string, unknown> }
  /** One of the engine's own tools is about to be called: the facts, for the core to decide on (core gate.ts). */
  | { type: "before"; run: string; call: string; external: ExternalCall }
  /** How a call the core let through went. */
  | { type: "after"; run: string; step: string; result: ExternalResult }
  | { type: "text"; run: string; text: string }
  /** What the model is doing before its words or a step show (doing.ts). */
  | { type: "doing"; run: string; doing: Doing }
  | { type: "usage"; run: string; usage: UsageInfo }
  | { type: "steered"; run: string; ok: boolean }
  | { type: "models_result"; id: string; models: ModelInfo[]; error?: string }
  | { type: "title_result"; id: string; title?: string; error?: string }
  | { type: "done"; run: string; reply: string }
  /** `code`: why, when the worker can tell (turn-failure.ts); without one the run records `engine_failed`. */
  | { type: "error"; run: string; message: string; code?: EngineFailure };

export type ToWorker =
  | { type: "run"; run: string; job: RunJob }
  | { type: "tool_result"; run: string; call: string; ok: true; text: string }
  | { type: "tool_result"; run: string; call: string; ok: false; error: string }
  /** The core's answer to `before`: go on, or block the call and tell the model `tell`. */
  | { type: "before_result"; run: string; call: string; step: string; go: boolean; tell?: string }
  | { type: "abort"; run: string }
  /** The user's words, into the turn now running. */
  | { type: "steer"; run: string; text: string }
  /** Close this conversation's warm session: another worker takes it over. */
  | { type: "release"; thread: string }
  | { type: "models"; id: string }
  | { type: "title"; id: string; goal: string; reply: string; model: string | null }
  /** Close every session (and its MCP servers), then exit. */
  | { type: "shutdown" };

/** The turn as the model gets it, in the order the core's EngineRequest asks of every adapter (turn-prompt.md §3.3):
 * the recap when the session starts empty, Zirma's opening, a blank line, the user's words (a selected skill in them
 * already expanded), then what the worker says of the files. Zirma's words go in as they are. */
export function modelTurn(job: Pick<RunJob, "opening" | "recap">, words: string, files: string, fresh: boolean): string {
  const recap = fresh && job.recap ? `${job.recap}\n\n---\n\n` : "";
  const opening = job.opening ? `${job.opening}\n\n` : "";
  return recap + opening + words + files;
}

/** What a model is asked to name a new conversation: the first message and the start of the reply, and the rule to
 * write the title in the language the user wrote in. */
export function titlePrompt(goal: string, reply: string): { system: string; user: string } {
  return {
    system: "You name conversations for a chat list. Reply with the title only: at most 6 words in English, or at most 14 characters in Chinese, "
      + "in the language of the user's message. No quotes, no full stop, no emoji. Name the topic, not the request (\"Lisbon trip with kids\", not \"Help me plan\").",
    user: `User: ${goal.slice(0, 1500)}\n\nAssistant: ${reply.slice(0, 1500)}`,
  };
}
