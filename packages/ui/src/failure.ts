/** When a request fails (docs/design/errors.md): what kind of failure it met (§3), and the one way to let a failure
 * go unsaid (§4.5). How a failure is told to you is the bottom line's (E2); this file only names them. */
import { ApiError } from "./api.ts";

/** `offline`: the home node was not reached; the client tried three times and threw with status 0. `refused`: it
 * answered no (4xx), usually with a code. `broken`: anything else (5xx, an answer that made no sense, our own bug). */
export type FailureKind = "offline" | "refused" | "broken";

export function failureKind(error: unknown): FailureKind {
  if (!(error instanceof ApiError)) return "broken";
  if (error.status === 0) return "offline";
  return error.status >= 400 && error.status < 500 ? "refused" : "broken";
}

/** Why a failure may go unsaid. Each names a kind of request whose failure you have nothing to do about:
 * - `warm-up`: done ahead so the real thing is quicker; if it fails, the real thing is only slower, and says its own.
 * - `receipt`: tells the home node something was seen or opened; if it did not hear, the notice simply stays.
 * - `housekeeping`: keeps a record up to date that is written again next time (this device's push subscription,
 *   the first visit being over, the language picked for you on a first visit).
 * - `best-effort`: helps if it works and leaves what you asked for done if not (a terminal's size, sound waking up,
 *   letting go of push before this device is forgotten). */
export type QuietReason = "warm-up" | "receipt" | "housekeeping" | "best-effort";

/** Lets `work` fail without a word, for a reason that says why that is right. What it hands back settles either way
 * and never fails, so what must follow regardless can follow it. In development the failure is still written to the
 * console, so a quiet failure can be found. */
export function quietly(work: Promise<unknown>, why: QuietReason): Promise<void> {
  return work.then(() => undefined, (error: unknown) => {
    if (import.meta.env?.DEV) console.debug(`quietly (${why}):`, error);
  });
}
