/** What waits on the user, and the results Zirma told, read from the core's state for Today, which shows them and
 * opens each in its card (docs/design/status-and-speech.md §6; the Inbox page they were listed on is gone). It
 * stores nothing of its own: an item leaves when its proposal is decided, its run moves on, or its notice is
 * acknowledged.
 *   decide  a proposal; a run waiting on an answer or a permission; a run that was interrupted; a change outside that
 *           may not have gone through
 *   result  an automation's result, told by its setting (not yet seen)
 */
import type { Notice, Proposal, Run, StateResponse } from "@zirma/protocol";
import { t, type Key } from "@zirma/words/dict";
import { plainText } from "@zirma/words/markdown";
import { automationTitle, editionTitle } from "./automationText.ts";
import { outboundWhat } from "@zirma/words/notice";
import { errorText } from "../conversation/receipts.ts";

/** What one decision did, said back briefly. */
export function outcomeText({ state, outcome }: Proposal): string {
  if (state === "executed") {
    if (outcome?.deliveryQueued === undefined) return t("inbox.approved");
    return t(outcome.deliveryQueued ? "inbox.out.queued" : "inbox.done");
  }
  if (state === "stale") return t("inbox.out.stale");
  if (state === "expired") return t("inbox.out.expired");
  if (state === "failed") return t("inbox.out.failed", { error: outcome?.error ?? t("inbox.out.error") });
  return "";
}

export type InboxKind = "decide" | "result" | "remind";
export const KINDS: Array<[InboxKind, Key, string]> = [["decide", "inbox.k.decide", "warm"], ["result", "inbox.k.result", "zirma"], ["remind", "inbox.k.remind", "teal"]];
export const kindName = (kind: InboxKind) => t(KINDS.find(([id]) => id === kind)![1]);
export const kindColour = (kind: InboxKind) => KINDS.find(([id]) => id === kind)![2];

export interface InboxItem {
  id: string;
  kind: InboxKind;
  title: string;
  summary: string;
  at: string;
  conversationId: string | null;
  runId: string | null;
  proposal?: Proposal;
  run?: Run;
  notice?: Notice;
  edition?: Edition;
}

/** A run whose result is told: which run, in which conversation, when, and the name it goes by. */
type ResultRef = { runId: string; conversationId: string; at: string; name: string | null };
export interface Edition {
  /** Drawn in sections: its automation says so, or the notice did when it was made. */
  sections: boolean;
  name: string;
  runId: string;
  conversationId: string;
  at: string;
  title: string;
  preview: string;
  run?: Run;
}

/** A persisted result is addressable even when it has fallen outside the state's recent runs. */
function editionFor(result: ResultRef, state: StateResponse, notice?: Notice): Edition | undefined {
  const run = state.runs.find((candidate) => candidate.id === result.runId);
  const id = notice?.payload.automationId ?? run?.automationId;
  const automation = state.automations?.find((candidate) => id
    ? candidate.id === id
    : candidate.lastRunId === result.runId || (result.name && candidate.conversationId === result.conversationId));
  if (!automation && !id && notice?.payload.delivery !== "inbox" && !result.name) return undefined;
  const savedName = result.name ?? (typeof notice?.payload.goal === "string" ? notice.payload.goal : null);
  const name = automation ? automationTitle(automation) : savedName || t("inbox.k.result");
  const at = run?.createdAt ?? result.at;
  const snippet = run?.outcome?.reply ?? (typeof notice?.payload.reply === "string" ? notice.payload.reply : undefined)
    ?? (automation?.lastRun?.id === result.runId ? automation.lastRun.reply : null);
  const sections = (automation ? automation.layout : notice?.payload.layout) === "sections";
  return { sections, runId: result.runId, conversationId: result.conversationId, name, title: editionTitle(name, at),
    at, preview: snippet ? plainText(snippet).slice(0, 280) : "", run };
}

export function inboxItems(state: StateResponse): InboxItem[] {
  const items: InboxItem[] = [];
  for (const proposal of state.proposals ?? []) {
    // A quiet one waits where its module shows it (a note's page), not here.
    if (proposal.quiet) continue;
    // Being revised: it stays where it was, saying so, until the new version takes its place.
    const summary = proposal.revising ? t("inbox.revisingShort") : proposal.summary;
    items.push({ id: `p:${proposal.id}`, kind: "decide", title: proposal.title, summary, at: proposal.createdAt,
      conversationId: proposal.conversationId, runId: proposal.runId, proposal });
  }
  for (const run of state.runs) {
    if (!run.request) continue;
    items.push({ id: `r:${run.id}`, kind: "decide", title: run.request.question,
      summary: t(run.request.kind === "permission" ? "inbox.r.permission" : "inbox.r.input", { goal: run.goal }), at: run.request.createdAt,
      conversationId: run.conversationId, runId: run.id, run });
  }
  for (const notice of state.notices) {
    const goal = String(notice.payload.goal ?? "");
    const conversationId = (notice.payload.conversationId as string | undefined) ?? null, runId = (notice.payload.runId as string | undefined) ?? null;
    if (notice.kind === "run_interrupted") {
      items.push({ id: `n:${notice.id}`, kind: "decide", title: t("inbox.interrupted.title", { goal }), summary: t("inbox.interrupted.summary"),
        at: notice.createdAt, conversationId, runId, notice });
    } else if (notice.kind === "run_result") {
      // A run that left a proposal is said by the proposal itself.
      if (runId && (state.proposals ?? []).some((proposal) => proposal.runId === runId && !proposal.quiet)) continue;
      const status = notice.payload.status;
      // The notice carries the start of the reply, cut short: shown as plain text, since Markdown cut in the middle draws wrong.
      const reply = typeof notice.payload.reply === "string" ? plainText(notice.payload.reply) : "";
      // A failure says why when the run knows (no model yet, the model's side, a timeout), and for an automation that keeps
      // failing, how many firings in a row.
      const streak = Number(notice.payload.streak) || 0;
      const why = status === "failed" ? errorText(typeof notice.payload.error === "string" ? notice.payload.error : undefined) : "";
      const failed = [streak ? t("inbox.failedStreak", { n: streak }) : why ? "" : t("inbox.failed"), why].filter(Boolean).join(" ");
      const summary = status === "failed" ? failed : status === "cancelled" ? t("inbox.cancelled") : reply || t("inbox.done");
      const edition = runId && conversationId ? editionFor({ runId, conversationId, at: notice.createdAt,
        name: notice.payload.automationId || notice.payload.delivery === "inbox" ? goal : null }, state, notice) : undefined;
      const item: InboxItem = { id: `n:${notice.id}`, kind: "result", title: edition?.title ?? goal, summary: edition?.preview || summary,
        at: edition?.at ?? notice.createdAt, conversationId, runId, notice, edition };
      items.push(item);
    } else if (notice.kind === "outbound") {
      // A change outside Zirma (an event, an email) after the user's yes: how it went. Unknown needs them to check.
      const status = notice.payload.state, module = notice.payload.module;
      const summary = status === "unknown"
        ? t(module === "mail" ? "inbox.mail.unknown" : module === "calendar" ? "inbox.calendar.unknown" : "inbox.sent.unknown")
        // Several a proposal made, told together: where they came from.
        : status === "done" && typeof notice.payload.count === "number" && notice.payload.count > 1
          ? (typeof notice.payload.title === "string" ? t("inbox.sent.from", { title: notice.payload.title }) : t("inbox.sent.done"))
        : status === "done" ? t(module === "mail" ? "inbox.mail.sent" : "inbox.sent.done")
        : t("inbox.sent.failed", { error: String(notice.payload.error ?? "") });
      items.push({ id: `n:${notice.id}`, kind: needsReview(notice) ? "decide" : "result", title: outboundWhat(notice.payload, t),
        summary, at: notice.createdAt, conversationId: null, runId: null, notice });
    }
  }
  // What needs a decision first; within each, newest first.
  return items.sort((a, b) => Number(b.kind === "decide") - Number(a.kind === "decide") || b.at.localeCompare(a.at));
}

/** Proposals and questions have their own rows; these two kinds exist only as notices. */
function needsReview(notice: Notice): boolean {
  if (notice.kind !== "outbound" && notice.kind !== "run_interrupted") return false;
  return notice.class ? notice.class === "needs_you" : notice.kind === "run_interrupted" || notice.payload.state !== "done";
}

export const waitingCount = (state: StateResponse) =>
  (state.proposals ?? []).filter((proposal) => !proposal.quiet).length + state.runs.filter((run) => run.request).length + state.notices.filter(needsReview).length;
