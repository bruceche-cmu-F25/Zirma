/** Why a turn did not go through, as one of the core's codes (`EngineFailure`, docs/design/engine-seam.md §3.3).
 *
 * Pi does not throw when the model's request fails: after its own retries, `session.prompt` resolves and the turn's
 * last message is an assistant message with `stopReason: "error"` and the provider's words in `errorMessage`
 * (Pi's print mode reads it the same way). Without looking there, a 429 or a timeout ended as a completed run with
 * an empty reply. Kept apart from worker.ts, which starts listening to its parent as soon as it is loaded, so this
 * can be tested on its own.
 */
import type { EngineFailure } from "@zirma/core";

/** What Pi says when no model can be used: none signed in, or no key for the one chosen. */
export const NO_MODEL = /no api key (?:found|for)|no models? (?:are |is )?available|no model selected|model not available/i;

/** What Pi says when the provider will not renew a subscription's sign-in (it ended, or was revoked): only signing in
 * again helps. Pi puts "OAuth refresh failed for <provider>" before each provider's own words. A refresh that failed for
 * another reason (offline, a 5xx) says none of these, and the next turn may well go through. The status is matched with
 * what stands before it, because some of these errors carry a stack, with line numbers. */
export const SIGN_IN_EXPIRED = /^OAuth refresh failed for\b.*(?:invalid_grant|unauthorized|no longer valid|session expired|(?:status[ =]|HTTP |\(|: )40[01]\b)/is;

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

/** The code a failed turn's error travels under to the home node, which records it on the run; none for any other
 * failure (engine_failed). */
export function failureCode(error: unknown): EngineFailure | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error.name === "AbortError" || error.name === "TimeoutError") return "timeout";
  // Nothing to think with yet (no key, no sign-in): the user is told to connect a model, not that it broke.
  if (NO_MODEL.test(error.message)) return "engine_unavailable";
  if (SIGN_IN_EXPIRED.test(error.message)) return "sign_in_expired";
  if (FAST_UNAVAILABLE.test(error.message)) return "fast_unavailable";
  if (RATE_LIMITED.test(error.message)) return "rate_limited";
  return undefined;
}
