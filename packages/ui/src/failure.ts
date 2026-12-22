/** When a request fails (docs/design/errors.md): what kind of failure it met (§3), what is said about it (§4.3), and
 * the one way to let a failure go unsaid (§4.5). Where it is said is the bottom line's (shell/Tell.tsx). */
import { REFUSAL_PREFIXES, type RefusalCode } from "@zirma/protocol";
import { ProposalNotExecuted } from "./proposalResult.ts";
import { ApiError } from "./api.ts";
import { t, type Key } from "./i18n/index.ts";

/** `offline`: the home node was not reached; the client tried three times and threw with status 0. `refused`: it
 * answered no (4xx), usually with a code. `broken`: anything else (5xx, an answer that made no sense, our own bug). */
export type FailureKind = "offline" | "refused" | "broken";

export function failureKind(error: unknown): FailureKind {
  if (error instanceof ProposalNotExecuted) return "refused";
  if (!(error instanceof ApiError)) return "broken";
  if (error.status === 0) return "offline";
  return error.status >= 400 && error.status < 500 ? "refused" : "broken";
}

/** An op that answered no instead of throwing (`{ error, code }`), as the refusal it is, so it is said like any other:
 * by its code, never in the home node's words. */
export const refusal = (answer: { error?: string; code?: string }): ApiError => new ApiError(400, answer.error ?? "", answer.code);

/** An op's result when it worked; the refusal it answered with instead (`{ error, code }`) is thrown, as above. */
export function opResult(response: { result: unknown }): unknown {
  const answer = response.result as { error?: unknown; code?: unknown } | null;
  if (answer && typeof answer.error === "string") throw refusal({ error: answer.error, code: typeof answer.code === "string" ? answer.code : undefined });
  return response.result;
}

/** A failure already put in our own words (a calendar's "that event is gone", how a proposal turned out): it is said
 * as it is. Anything else thrown is said by its kind and code, below. */
export class Explained extends Error {}

/** Why a module said no (protocol `REFUSAL_CODES`), in words: every reason has them. */
const WHY: Record<RefusalCode, Key> = {
  missing: "fail.code.missing", exists: "fail.code.exists", invalid: "fail.code.invalid", changed: "fail.code.changed",
  conflict: "fail.code.conflict", state: "fail.code.state", busy: "fail.code.busy", no_permission: "fail.code.no_permission",
  reconnect: "fail.code.reconnect",
};
/** The core's own codes that have words of their own. */
const CORE_WHY: Partial<Record<string, Key>> = { session_closed: "fail.code.session_closed", archive_busy: "fail.code.busy" };
const isRefusalCode = (code: string): code is RefusalCode => Object.hasOwn(WHY, code);
/** A refusal's code, as the home node spells it (`missing`, `session_closed`, `google_reconnect`), to the words for
 * why. A service's prefix (protocol `REFUSAL_PREFIXES`) is looked past, so `google_reconnect` is "reconnect" and
 * `voice_busy` is "busy"; nothing else is cut, so `not_found` is never read as `found`. */
function whyOf(code: string | undefined): Key | undefined {
  if (code === undefined) return undefined;
  if (isRefusalCode(code)) return WHY[code];
  if (CORE_WHY[code]) return CORE_WHY[code];
  const prefix = REFUSAL_PREFIXES.find((one) => code.startsWith(one));
  const rest = prefix ? code.slice(prefix.length) : undefined;
  return rest !== undefined && isRefusalCode(rest) ? WHY[rest] : undefined;
}

/** The reason the home node refused something (protocol `RefusalCode`), for a page that says it in its own words
 * (the notes' "this changed since"). Anything else that was thrown (not reached, broken) is thrown on, for the
 * bottom line to say. */
export function refusedCode(error: unknown): string {
  if (failureKind(error) === "refused" && error instanceof ApiError) return error.code ?? "";
  throw error;
}

/** Refusals that may go the other way a moment later, so trying again makes sense. */
const PASSING = new Set(["busy", "conflict"]);

/** What a failure is said as, and whether trying again could help. The home node's own words are never the line
 * (they are English, and may name a path): they are `detail`, for a tooltip. */
export function failureText(error: unknown): { kind: FailureKind; text: string; detail?: string; retryable: boolean } {
  if (error instanceof Explained || error instanceof ProposalNotExecuted) return { kind: "refused", text: error.message, retryable: false };
  const kind = failureKind(error);
  const detail = error instanceof Error && error.message ? error.message : undefined;
  if (kind === "offline") return { kind, text: t("fail.offline"), retryable: false };
  const why = error instanceof ApiError ? whyOf(error.code) : undefined;
  const code = error instanceof ApiError ? error.code : undefined;
  return {
    kind, detail,
    text: kind === "refused" && why ? t("fail.because", { why: t(why) }) : t("fail.failed"),
    retryable: kind === "broken" || (code !== undefined && PASSING.has(code)),
  };
}

/** Only the why, for a sentence that already says what did not work ("Couldn't archive “Lunch”. {why}"): not
 * connected, the refusal's reason, or that something went wrong. */
export function failureWhy(error: unknown): string {
  if (error instanceof Explained || error instanceof ProposalNotExecuted) return error.message;
  if (failureKind(error) === "offline") return t("fail.offline");
  const why = error instanceof ApiError ? whyOf(error.code) : undefined;
  return why ? t(why) : t("fail.unknown");
}

/** Why a failure may go unsaid. Each names a kind of request whose failure you have nothing to do about:
 * - `warm-up`: done ahead so the real thing is quicker; if it fails, the real thing is only slower, and says its own.
 * - `receipt`: tells the home node something was seen or opened; if it did not hear, the notice simply stays.
 * - `housekeeping`: keeps a record up to date that is written again next time (this device's push subscription,
 *   the first visit being over, the language picked for you on a first visit).
 * - `best-effort`: helps if it works and leaves what you asked for done if not (a terminal's size, sound waking up,
 *   letting go of push before this device is forgotten, an event's notes read in for editing).
 * - `refresh`: reads again what the page already shows (after something you did there, or a change elsewhere); if it
 *   fails, the page keeps what it had and reads again on the next change (errors.md §4.4). */
export type QuietReason = "warm-up" | "receipt" | "housekeeping" | "best-effort" | "refresh";

/** Lets `work` fail without a word, for a reason that says why that is right. What it hands back settles either way
 * and never fails, so what must follow regardless can follow it. In development the failure is still written to the
 * console, so a quiet failure can be found. */
export function quietly(work: Promise<unknown>, why: QuietReason): Promise<void> {
  return work.then(() => undefined, (error: unknown) => {
    if (import.meta.env?.DEV) console.debug(`quietly (${why}):`, error);
  });
}
