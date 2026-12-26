/** The model's thoughts, one by one, from the events of its answer as it streams (docs/design/thinking.md §4.6).
 *
 * A thought is one stretch of thinking in one answer: from `thinking_start` to `thinking_end`. It is reported once,
 * when it ends, whole: how much of it is kept is the core's to say (core thoughts.ts). While it is written its words
 * so far are said too (`writing`), for whoever is watching; nothing keeps those. A block the provider marked
 * `redacted` has no words that can be read (the library fills in a placeholder): it is reported `hidden`, without
 * text. An answer that ends with a thought still open (the turn was stopped, or the provider failed) reports what
 * there is of it.
 */
import type { Thought } from "./protocol.ts";

type Block = { type?: string; thinking?: string; redacted?: boolean };

/** One event of the agent's stream, as much of it as is read here. */
export interface ThoughtEvent {
  type: string;
  message?: { role?: string; content?: unknown };
  assistantMessageEvent?: { type: string; contentIndex?: number; delta?: string; content?: string; partial?: { content?: ReadonlyArray<Block> } };
}

export interface ThoughtReader {
  read(event: ThoughtEvent): void;
  /** The turn is over: a thought still open is reported as far as it got. */
  end(): void;
}

const blockAt = (content: unknown, index: number): Block | undefined => {
  const block = Array.isArray(content) ? (content as unknown[])[index] : undefined;
  return block && typeof block === "object" ? block as Block : undefined;
};

/** Reads a turn's stream and tells each thought as it ends. `now` is the clock its length is measured by. `writing`
 * hears the open thought's words so far, each time more of them come; never after `tell` for that thought. */
export function thoughtReader(tell: (thought: Thought) => void, now: () => number = Date.now, writing: (text: string) => void = () => {}): ThoughtReader {
  let open: { index: number; started: number; text: string } | null = null;
  /** `block` is the thought as the answer holds it now; `whole` its words as the stream's own end gave them. */
  const close = (block: Block | undefined, whole?: string) => {
    if (!open) return;
    const { started, text } = open;
    open = null;
    const ms = Math.max(0, now() - started);
    if (block?.redacted) tell({ text: "", ms, hidden: true });
    else tell({ text: whole ?? (block?.type === "thinking" && typeof block.thinking === "string" ? block.thinking : text), ms });
  };
  return {
    read(event) {
      if (event.message?.role !== "assistant") return;
      // The answer ended, however it did: nothing more comes for a thought still open.
      if (event.type === "message_end") { if (open) close(blockAt(event.message.content, open.index)); return; }
      const update = event.type === "message_update" ? event.assistantMessageEvent : undefined;
      if (!update) return;
      const index = update.contentIndex ?? -1;
      if (update.type === "thinking_start") {
        // A stream that never closed the one before: it ends where the next begins.
        if (open) close(blockAt(update.partial?.content, open.index));
        open = { index, started: now(), text: "" };
      } else if (update.type === "thinking_delta") {
        if (open?.index !== index || !update.delta) return;
        open.text += update.delta;
        // The answer's own copy of the thought when it has one: the same words `thinking_end` will give.
        const block = blockAt(update.partial?.content, index);
        writing(block?.type === "thinking" && typeof block.thinking === "string" && !block.redacted ? block.thinking : open.text);
      } else if (update.type === "thinking_end") {
        if (open?.index === index) close(blockAt(update.partial?.content, index), typeof update.content === "string" ? update.content : undefined);
      }
    },
    end: () => close(undefined),
  };
}
