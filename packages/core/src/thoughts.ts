/** What is kept of one of the model's thoughts (docs/design/thinking.md §4.5).
 *
 * An engine reports a thought when it ends, whole (EngineRequest.onThought); how much of it is kept, and for how
 * long, is the core's to say. A run records it as a `run.thought` event, in the same order as its steps. Its words
 * are the model's draft, not Zirma's reply: they are kept for the user to read back, never searched, never said
 * and never sent to the model again. Upkeep drops them after `OUTPUT_DAYS` and keeps the line (upkeep.ts).
 */

/** How much of a thought's words is kept: their end, where the conclusion usually is. */
export const THOUGHT_CHARS = 20_000;

/** One thought as an engine reports it. `hidden`: the model thought, but handed over nothing that can be read. */
export interface EngineThought {
  text: string;
  /** How long it took, from its first sign to its end. */
  ms: number;
  hidden?: boolean;
}

/** The payload of a run's `run.thought`: its number within the run, how long it took, and its words when there are
 * any. `cut`: how many characters before the kept ones were not kept; absent when all were. */
export function thoughtRecord(number: number, thought: EngineThought): { thought: number; ms: number; text?: string; cut?: number } {
  const ms = Number.isFinite(thought.ms) ? Math.max(0, Math.round(thought.ms)) : 0;
  const words = thought.hidden || typeof thought.text !== "string" || !thought.text.trim() ? "" : thought.text;
  if (!words) return { thought: number, ms };
  let from = Math.max(0, words.length - THOUGHT_CHARS);
  // Never begin in the middle of a character that takes two units.
  const first = words.charCodeAt(from);
  if (from > 0 && first >= 0xdc00 && first <= 0xdfff) from++;
  return { thought: number, ms, text: words.slice(from), ...(from > 0 ? { cut: from } : {}) };
}
