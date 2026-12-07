/** What the model is doing while nothing of a turn shows yet (core RunDoing), from the events of its answer as it
 * streams. Without this a device can only say "thinking" from the moment a message is sent until the first words or
 * the first step: a slow start, a long think and a long call being written all looked the same (a whole note written
 * into one call's arguments showed as minutes of "thinking"). */
import type { Doing } from "./protocol.ts";

/** One event of the agent's stream, as much of it as is read here. */
export interface StreamEvent {
  type: string;
  message?: { role?: string };
  assistantMessageEvent?: { type: string; contentIndex?: number; partial?: { content?: ReadonlyArray<{ type?: string; name?: string }> } };
}

/** What the model is doing after this event, or null when the event does not change it. A model call starts as
 * waiting (its first token is not back: the request is still being read); thinking and a tool call say so as they
 * begin. Text needs nothing: its words show. */
export function doingOf(event: StreamEvent, label: (name: string) => string | undefined = () => undefined): Doing | null {
  if (event.type === "turn_start") return { kind: "waiting" };
  if (event.type !== "message_update" || event.message?.role !== "assistant") return null;
  const update = event.assistantMessageEvent;
  if (update?.type === "thinking_start") return { kind: "thinking" };
  if (update?.type !== "toolcall_start") return null;
  const name = update.partial?.content?.[update.contentIndex ?? -1]?.name;
  if (!name) return null;
  const known = label(name);
  return known ? { kind: "tool", name, label: known } : { kind: "tool", name };
}

/** Sends only a change: a stream says "thinking" once per block, but a run may think in many blocks in a row. */
export function doingSender(send: (doing: Doing) => void): (doing: Doing | null) => void {
  let last = "";
  return (doing) => {
    if (!doing) return;
    const key = JSON.stringify(doing);
    if (key === last) return;
    last = key;
    send(doing);
  };
}
