/** Why a turn did not go through, in the names the home node knows (core executor.ts `errorCode`).
 *
 * Pi does not throw when the model's request fails: after its own retries, `session.prompt` resolves and the turn's
 * last message is an assistant message with `stopReason: "error"` and the provider's words in `errorMessage`
 * (Pi's print mode reads it the same way). Without looking there, a 429 or a timeout ended as a completed run with
 * an empty reply. Kept apart from worker.ts, which starts listening to its parent as soon as it is loaded, so this
 * can be tested on its own.
 */

/** What Pi says when no model can be used: none signed in, or no key for the one chosen. */
export const NO_MODEL = /no api key (?:found|for)|no models? (?:are |is )?available|no model selected|model not available/i;

/** What a provider says when this account may not have the faster writing a conversation asked for (its speed
 * `fast`): Anthropic answers 429 "Usage credits are required for fast mode." Waiting does not help; standard speed
 * does, so it is told apart from a rate limit. */
export const FAST_UNAVAILABLE = /\bfast mode\b/i;

/** What a provider says when it will not take more requests for now: too many, busy, or the quota is spent. */
export const RATE_LIMITED = /\b429\b|\b529\b|rate[ _-]?limit|too many requests|overloaded|quota|resource[ _-]?exhausted|usage limit/i;

/** The error a turn ended with, when its last message is the model's failed answer; null when it went through. */
export function turnFailure(messages: readonly unknown[]): Error | null {
  const last = messages.at(-1) as { role?: unknown; stopReason?: unknown; errorMessage?: unknown } | undefined;
  if (last?.role !== "assistant" || last.stopReason !== "error") return null;
  const said = typeof last.errorMessage === "string" && last.errorMessage.trim() ? last.errorMessage.trim() : "The model did not answer";
  return new Error(said);
}

/** The name a failed turn's error travels under to the home node, which turns it into a short code; none for any
 * other failure (engine_failed). */
export function failureName(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error.name === "AbortError" || error.name === "TimeoutError") return error.name;
  // Nothing to think with yet (no key, no sign-in): the user is told to connect a model, not that it broke.
  if (NO_MODEL.test(error.message)) return "EngineUnavailableError";
  if (FAST_UNAVAILABLE.test(error.message)) return "FastUnavailableError";
  if (RATE_LIMITED.test(error.message)) return "RateLimitedError";
  return undefined;
}
