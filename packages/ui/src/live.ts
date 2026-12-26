/** Replies being written, by run: what the event stream says of them, kept outside React's state.
 *
 * A reply is written a few words at a time, a dozen times a second. Held in the app's state, each of those turned
 * the whole window over again (the sidebar, the page, the bar). Here only what shows the reply follows it
 * (`useLiveText`), and the rest of the app hears just that a run began or stopped writing (`useWriting`).
 *
 * The thought a run's model is in the middle of is kept here too, apart from the reply (docs/design/thinking.md
 * §4.6). Nothing shows it yet.
 */
import { useCallback, useSyncExternalStore } from "react";
import type { LiveUpdate, RunDoing } from "@zirma/protocol";

/** A thought as it is being written: which of the run's thoughts it is (the number its record will have), and its
 * words so far. */
export interface LiveThought { thought: number; text: string }

/** How long a finished reply's last words are kept, for whoever is still showing them. */
const KEEP_MS = 60_000;

export interface LiveReplies {
  /** Takes one update from the stream: the reply so far, or what was written since the last one. */
  apply(update: LiveUpdate): void;
  /** The run's record has arrived: it is no longer being written. Its last words stay for a while (`busy`, below). */
  end(runId: string): void;
  /** The reply as it stands. `busy`: whoever asks still shows the run as working, so the last words of one that
   * has just ended are given too (the stream ends a moment before the finished reply loads). */
  text(runId: string, busy?: boolean): string | undefined;
  /** What the model is doing before anything of it shows (RunDoing); undefined when not told, or once the run ended. */
  doing(runId: string): RunDoing | undefined;
  /** The thought the run's model is writing, or the last one it was: it stays until the next one begins or the run
   * ends, so whoever shows it sets it against the run's recorded thoughts by number. The same object until more
   * of it comes. */
  thinking(runId: string): LiveThought | undefined;
  /** The runs being written right now. The same set until one begins or ends. */
  writing(): ReadonlySet<string>;
  onText(runId: string, listener: () => void): () => void;
  onWriting(listener: () => void): () => void;
}

export function createLiveReplies(keepMs: number = KEEP_MS): LiveReplies {
  const texts = new Map<string, string>();
  const doings = new Map<string, RunDoing>();
  const thoughts = new Map<string, LiveThought>();
  const last = new Map<string, string>();
  const byRun = new Map<string, Set<() => void>>();
  const any = new Set<() => void>();
  let writing: ReadonlySet<string> = new Set();
  const told = (runId: string) => { for (const listener of byRun.get(runId) ?? []) listener(); };
  const count = () => { writing = new Set(texts.keys()); for (const listener of any) listener(); };

  return {
    apply(update) {
      if (update.doing) {
        doings.set(update.runId, update.doing);
        told(update.runId);
        return;
      }
      if (update.thinking) {
        // Apart from the reply, and taken the same way: the whole, or what was written since when it goes on from
        // what is here of that same thought.
        const { thought, text, at, add } = update.thinking;
        const had = thoughts.get(update.runId);
        let next: string;
        if (typeof text === "string") next = text;
        else if (typeof add === "string" && had?.thought === thought && at === had.text.length) next = had.text + add;
        else return;
        if (had?.thought === thought && had.text === next) return;
        thoughts.set(update.runId, { thought, text: next });
        told(update.runId);
        return;
      }
      const had = texts.get(update.runId);
      let next: string;
      if (typeof update.text === "string") next = update.text;
      // What was written since: it goes on from what is here, or it is not for this text (an update from before a
      // reconnection); the stream then says the whole reply again.
      else if (typeof update.add === "string" && had !== undefined && update.at === had.length) next = had + update.add;
      else return;
      if (next === had) return;
      texts.set(update.runId, next);
      last.set(update.runId, next);
      if (had === undefined) count();
      told(update.runId);
    },
    end(runId) {
      const thought = thoughts.delete(runId);
      if ((doings.delete(runId) || thought) && !texts.has(runId)) told(runId);
      if (!texts.delete(runId)) return;
      setTimeout(() => { if (!texts.has(runId)) last.delete(runId); }, keepMs);
      count();
      told(runId);
    },
    text: (runId, busy) => texts.get(runId) ?? (busy ? last.get(runId) : undefined),
    doing: (runId) => doings.get(runId),
    thinking: (runId) => thoughts.get(runId),
    writing: () => writing,
    onText(runId, listener) {
      let listeners = byRun.get(runId);
      if (!listeners) byRun.set(runId, listeners = new Set());
      listeners.add(listener);
      return () => { listeners.delete(listener); if (!listeners.size) byRun.delete(runId); };
    },
    onWriting(listener) { any.add(listener); return () => { any.delete(listener); }; },
  };
}

/** The app's own: one event stream, one set of replies. */
export const liveReplies = createLiveReplies();

const nothing = () => () => {};

/** A run's reply as it is written; undefined when it is not being written. `busy` as in `LiveReplies.text`. */
export function useLiveText(runId: string | undefined, busy = false): string | undefined {
  const subscribe = useCallback((listener: () => void) => (runId ? liveReplies.onText(runId, listener) : nothing()), [runId]);
  return useSyncExternalStore(subscribe, () => (runId ? liveReplies.text(runId, busy) : undefined));
}

/** What a run's model is doing before anything of it shows; undefined when not told. */
export function useLiveDoing(runId: string | undefined): RunDoing | undefined {
  const subscribe = useCallback((listener: () => void) => (runId ? liveReplies.onText(runId, listener) : nothing()), [runId]);
  return useSyncExternalStore(subscribe, () => (runId ? liveReplies.doing(runId) : undefined));
}

/** The runs whose reply is being written right now. */
export function useWriting(): ReadonlySet<string> {
  return useSyncExternalStore(liveReplies.onWriting, liveReplies.writing);
}
