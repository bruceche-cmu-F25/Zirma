/** Proposals: changes Zirma has prepared that wait for the user's yes.
 *
 * A run proposes and may then finish; the proposal waits (up to a week) in the user's inbox. The user accepts,
 * declines, or asks for a change: a new run revises it, and this one stays in the inbox, marked as being revised, until
 * that run proposes the new version (which supersedes it). A revising run that ends without proposing leaves it as it
 * was, to decide. The user may also change a step
 * by their own hand before deciding (amendProposal: a proposed event dragged to another hour); what the step then
 * previews is what will run. Saying yes, they may leave some steps out (a list of found things, each ticked or not): those are
 * kept, marked as dropped, and never run (refusedSteps reads them back). Accepting runs exactly the steps that were previewed, once, in one transaction. If anything they touch has changed since the proposal was made
 * (read from the event log), it is stale and runs nothing. Only the user decides: the decision is a device command,
 * never a run's.
 */
import type { DatabaseSync } from "node:sqlite";
import { coreContext, withCoreContext, withDefaultActor } from "./context.ts";
import { latestEventSeq, recordDomainEvent, toEvent, type CoreEvent } from "./events.ts";
import { iso, newId } from "./ids.ts";
import { createNotice } from "./notices.ts";
import type { PROPOSAL_STATES } from "./schema.ts";
import type { World } from "./world.ts";

export type ProposalState = (typeof PROPOSAL_STATES)[number];
export const PROPOSAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** One operation a device could run (`todo.delete` with its input), pinned to the exact records it names. */
export interface ProposalStep {
  op: string;
  input: unknown;
  /** What it does, in the user's words ("删除待办「交周报」"). */
  preview: string;
  /** The whole of it, when there is more to read than a line (an email's text). */
  detail?: string;
  /** The user left it out when they said yes: it did not run. */
  dropped?: true;
}

export interface Proposal {
  id: string;
  state: ProposalState;
  /** The decision, as a short question ("删掉 3 条逾期很久的待办？"). */
  title: string;
  /** What will change and why. */
  summary: string;
  steps: ProposalStep[];
  /** What the steps touch (`todo:<id>`); a change to any of them since `openedSeq` makes the proposal stale. */
  subjects: string[];
  openedSeq: number;
  runId: string | null;
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  decidedAt: string | null;
  /** deliveryQueued records whether approving these steps queued an external change. Older outcomes omit it. */
  outcome: { error?: string; receipts?: string[]; deliveryQueued?: boolean } | null;
  /** Derived, for open proposals: something it touches has changed since. */
  stale?: boolean;
  /** Derived, for open proposals: the user asked for a change and this run is writing the new version. */
  revising?: { runId: string; request: string };
  /** It waits only where its module shows it (a note's page), not among what waits for the user; no notice was made. */
  quiet?: true;
}

class ProposalConflictError extends Error {
  override name = "ProposalConflictError";
}

export class ProposalStateError extends Error {
  override readonly name = "ProposalStateError";
  readonly state: ProposalState | "missing";
  constructor(state: ProposalState | "missing") {
    super(state === "missing" ? "No such proposal" : `This proposal is ${state}, not open`);
    this.state = state;
  }
}

function load(db: DatabaseSync, id: string): Proposal {
  const row = db.prepare("SELECT * FROM core_proposals WHERE id = ?").get(id);
  if (!row) throw new ProposalStateError("missing");
  return {
    id: row.id as string, state: row.state as ProposalState, title: row.title as string, summary: row.summary as string,
    steps: JSON.parse(row.steps as string), subjects: JSON.parse(row.subjects as string), openedSeq: row.opened_seq as number,
    runId: row.run_id as string | null, conversationId: row.conversation_id as string | null,
    createdAt: row.created_at as string, updatedAt: row.updated_at as string, expiresAt: row.expires_at as string,
    decidedAt: row.decided_at as string | null, outcome: row.outcome ? JSON.parse(row.outcome as string) : null,
    ...(row.quiet === 1 ? { quiet: true as const } : {}),
  };
}

const ENDED_RUN = ["completed", "failed", "cancelled", "interrupted"];

/** The run writing a new version of this open proposal, while it is still going. */
function revisingOf(db: DatabaseSync, id: string): Proposal["revising"] {
  const row = db.prepare(`SELECT p.revising_run_id AS runId, p.revising_request AS request, r.state AS runState FROM core_proposals p
    JOIN core_runs r ON r.id = p.revising_run_id WHERE p.id = ? AND p.state = 'open'`).get(id);
  if (!row || ENDED_RUN.includes(row.runState as string)) return undefined;
  return { runId: row.runId as string, request: (row.request as string | null) ?? "" };
}

/** Has anything these subjects name changed since `seq`? */
function changedSince(db: DatabaseSync, subjects: readonly string[], seq: number): boolean {
  if (!subjects.length) return false;
  return !!db.prepare("SELECT 1 FROM core_events WHERE subject IN (SELECT value FROM json_each(?)) AND seq > ? LIMIT 1")
    .get(JSON.stringify(subjects), seq);
}

function setState(db: DatabaseSync, id: string, state: ProposalState, now: number, extra: { decided?: boolean; outcome?: Proposal["outcome"] } = {}): void {
  db.prepare(`UPDATE core_proposals SET state = ?, updated_at = ?, decided_at = COALESCE(?, decided_at), outcome = COALESCE(?, outcome) WHERE id = ?`)
    .run(state, iso(now), extra.decided ? iso(now) : null, extra.outcome ? JSON.stringify(extra.outcome) : null, id);
}

/** Once it is decided, the proposal's notice has said its piece, and so has the result of the run that proposed it
 * (that result was "I proposed this"). */
function closeNotices(db: DatabaseSync, id: string, now: number): void {
  db.prepare(`UPDATE core_notices SET state = 'acknowledged', claimed_by = NULL, claim_until = NULL, updated_at = ?
    WHERE state NOT IN ('acknowledged', 'expired') AND (
      (kind = 'proposal' AND json_extract(payload, '$.proposalId') = ?)
      OR (kind = 'run_result' AND json_extract(payload, '$.runId') = (SELECT run_id FROM core_proposals WHERE id = ?)))`).run(iso(now), id, id);
}

function event(world: World, proposal: Proposal, kind: string, payload: Record<string, unknown>, now: number): CoreEvent {
  return recordDomainEvent(world, { kind, subject: `proposal:${proposal.id}`, payload: { proposalId: proposal.id, title: proposal.title, ...payload }, now });
}

/** Past its week: it runs nothing, and leaves the inbox. */
function expire(world: World, db: DatabaseSync, proposal: Proposal, now: number): void {
  setState(db, proposal.id, "expired", now);
  event(world, proposal, "proposal.expired", {}, now);
  closeNotices(db, proposal.id, now);
}

/** For the home node's clock: open proposals nobody decided in time expire by themselves, so they and their notices
 * do not wait forever. Returns how many did. */
export function expireProposals(world: World, now: number = Date.now()): number {
  return withDefaultActor("system", () => world.tx((db) => {
    const rows = db.prepare("SELECT id FROM core_proposals WHERE state = 'open' AND expires_at <= ? ORDER BY created_at, rowid").all(iso(now));
    for (const row of rows) expire(world, db, load(db, row.id as string), now);
    return rows.length;
  }));
}

/** Takes back open proposals the module that made them no longer stands by (a task of its own that is gone), before
 * the user decided: those whose key starts with `keyPrefix` and whose every step is one of `ops`. They run nothing and
 * leave where they waited, as if their time had run out; not a no from the user. Returns how many. */
export function withdrawProposals(world: World, keyPrefix: string, ops: readonly string[], now: number = Date.now()): number {
  return withDefaultActor("system", () => world.tx((db) => {
    const rows = db.prepare("SELECT id FROM core_proposals WHERE state = 'open' AND key LIKE ? ESCAPE '\\' ORDER BY created_at, rowid")
      .all(`${keyPrefix.replace(/[\\%_]/g, "\\$&")}%`);
    let withdrawn = 0;
    for (const row of rows) {
      const proposal = load(db, row.id as string);
      if (!proposal.steps.every((step) => ops.includes(step.op))) continue;
      expire(world, db, proposal, now);
      withdrawn += 1;
    }
    return withdrawn;
  }));
}

/** Opens a proposal; under a run, it belongs to the run's conversation. A notice tells the user.
 *
 * `replaces`: it is a corrected version of what was proposed earlier in the same conversation ("make it 3 to 4"), so
 * the proposals earlier runs there left open are superseded: the user is never left two versions to choose from.
 * `replaced` lists them. */
/** The longest and shortest a proposal may be given to wait (`ttlMs`): one found by a background task may wait longer
 * than the week a reply's does, since the user may not look at it this week. */
const TTL_MIN_MS = 24 * 60 * 60 * 1000, TTL_MAX_MS = 90 * 24 * 60 * 60 * 1000;

/** Where an earlier proposal of the same change (the same `key`) stands: still waiting, said no to, or carried out.
 * Null when there was none, or it ended otherwise (expired, failed, stale, replaced): then it may be made again. */
export function sameProposal(world: World, key: string, now: number = Date.now()): "open" | "declined" | "executed" | null {
  const row = world.db.prepare(`SELECT state FROM core_proposals WHERE key = ? AND (state IN ('declined', 'executed') OR (state = 'open' AND expires_at > ?))
    ORDER BY created_at DESC, rowid DESC LIMIT 1`).get(key, iso(now));
  return (row?.state as "open" | "declined" | "executed" | undefined) ?? null;
}

/** The steps the user said no to, of the proposals whose key starts with `keyPrefix`: every step of one they declined,
 * and those they left out of one they said yes to. For a module that never offers the same thing again once the user
 * turned it down (notes-links-chats.md §5); what expired, went stale or was replaced was never a no. Newest first. */
export function refusedSteps(world: World, keyPrefix: string): ProposalStep[] {
  const rows = world.db.prepare(`SELECT state, steps FROM core_proposals WHERE key LIKE ? ESCAPE '\\' AND state IN ('declined', 'executed')
    ORDER BY created_at DESC, rowid DESC`).all(`${keyPrefix.replace(/[\\%_]/g, "\\$&")}%`);
  return rows.flatMap((row) => (JSON.parse(row.steps as string) as ProposalStep[]).filter((step) => row.state === "declined" || step.dropped));
}

export function openProposal(world: World, input: {
  title: string; summary: string; steps: ProposalStep[]; subjects?: string[]; conversationId?: string | null; replaces?: boolean; now?: number;
  /** The same change as far as the module that makes it is concerned (sameProposal). */
  key?: string;
  /** How long it waits for the user; a week when not said (PROPOSAL_TTL_MS), at least a day, at most 90. */
  ttlMs?: number;
  /** False: quiet. No notice is made for it (attention.md), and it is not among what waits for the user: it waits only
   * where its module shows it (a note's page). */
  notice?: boolean;
}): Proposal & { replaced?: string[] } {
  const now = input.now ?? Date.now();
  const ttl = input.ttlMs === undefined ? PROPOSAL_TTL_MS : Math.min(TTL_MAX_MS, Math.max(TTL_MIN_MS, input.ttlMs));
  if (input.key !== undefined && (!input.key || input.key.length > 300)) throw new Error("key must be 1–300 characters");
  const title = input.title.trim(), summary = input.summary.trim();
  if (!title || title.length > 200) throw new Error("title must be 1–200 characters");
  if (summary.length > 2000) throw new Error("summary is too long");
  if (!input.steps.length || input.steps.length > 20) throw new Error("a proposal has 1–20 steps");
  const id = newId(), runId = coreContext()?.run?.id ?? null;
  return world.tx((db) => {
    const replaced: string[] = [];
    // What earlier runs here left open, when this corrects it; and always the one this run was asked to revise.
    const replaceEarlier = !!(input.replaces && input.conversationId);
    const earlier = db.prepare(`SELECT id, revising_request FROM core_proposals WHERE state = 'open' AND expires_at > ? AND (
        (? AND conversation_id = ? AND (run_id IS NULL OR run_id IS NOT ?))
        OR (? IS NOT NULL AND revising_run_id = ?)
      ) ORDER BY created_at, rowid`).all(iso(now), replaceEarlier ? 1 : 0, input.conversationId ?? null, runId, runId, runId);
    for (const row of earlier) {
      const old = load(db, row.id as string);
      setState(db, old.id, "superseded", now, { decided: true });
      event(world, old, "proposal.decided", { decision: "revise", request: ((row.revising_request as string | null) ?? "").slice(0, 500), replacedBy: id }, now);
      closeNotices(db, old.id, now);
      replaced.push(old.id);
    }
    const opened = recordDomainEvent(world, {
      kind: "proposal.opened", subject: `proposal:${id}`, now,
      // A quiet one waits where its module shows it, not in the inbox: its receipt says so.
      payload: { proposalId: id, title, steps: input.steps.map((step) => step.preview.slice(0, 200)), ...(input.notice === false ? { quiet: true } : {}) },
    });
    db.prepare(`INSERT INTO core_proposals (id, state, title, summary, steps, subjects, opened_seq, run_id, conversation_id, created_at, updated_at, expires_at, key, quiet)
      VALUES (?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, title, summary, JSON.stringify(input.steps), JSON.stringify([...new Set(input.subjects ?? [])]), opened.seq,
      runId, input.conversationId ?? null, iso(now), iso(now), iso(now + ttl), input.key ?? null, input.notice === false ? 1 : 0,
    );
    if (input.notice !== false) createNotice(db, { eventSeq: opened.seq, kind: "proposal", now, payload: { proposalId: id, title, conversationId: input.conversationId ?? null, runId } });
    return { ...load(db, id), ...(replaced.length ? { replaced } : {}) };
  });
}

export function getProposal(world: World, id: string): Proposal {
  return load(world.db, id);
}

/** A proposal as its conversation shows it: with, once the user asked for a change to it, the run that was asked to
 * write the change and the words they asked with (that run's own message is the whole request to the model). */
export interface ProposalInTalk extends Proposal { revisedBy?: { runId: string; request: string } }

/** Every proposal made in a conversation, whatever became of it, oldest first: where a module draws its proposals
 * in the conversation they were made in (a goal's main thread draws its drafts, settled ones as one line). */
export function proposalsOf(world: World, conversationId: string): ProposalInTalk[] {
  const rows = world.db.prepare("SELECT id, revising_run_id, revising_request FROM core_proposals WHERE conversation_id = ? ORDER BY created_at, rowid").all(conversationId);
  return rows.map((row) => {
    const proposal = load(world.db, row.id as string);
    return row.revising_run_id ? { ...proposal, revisedBy: { runId: row.revising_run_id as string, request: (row.revising_request as string | null) ?? "" } } : proposal;
  });
}

/** Open, unexpired proposals, oldest first, each marked stale if what it touches has changed since. */
export function listOpenProposals(world: World, now: number = Date.now()): Proposal[] {
  const rows = world.db.prepare("SELECT id FROM core_proposals WHERE state = 'open' AND expires_at > ? ORDER BY created_at, rowid").all(iso(now));
  return rows.map((row) => {
    const proposal = load(world.db, row.id as string);
    const revising = revisingOf(world.db, proposal.id);
    return { ...proposal, stale: changedSince(world.db, proposal.subjects, proposal.openedSeq), ...(revising ? { revising } : {}) };
  });
}

/**
 * The user's yes. Runs every step through `apply` (which throws on failure) in one transaction: all of them, or none.
 * `drop`: the steps (by index) the user left out; they stay in the proposal, marked, and do not run. At least one step
 * must be left to run: leaving out all of them is a no (declineProposal). Never a run's to do.
 * An expired or stale proposal changes state and runs nothing; a step that fails rolls the steps back and marks it
 * failed (or stale, when the failure is a conflict with newer data). Returns the proposal as it ends up.
 */
export function acceptProposal(world: World, id: string, apply: (step: ProposalStep) => void, options: { now?: number; drop?: readonly number[]; expectedUpdatedAt?: string } = {}): Proposal {
  const now = options.now ?? Date.now();
  const drop = new Set(options.drop ?? []);
  if (drop.size && coreContext()?.run) throw new Error("Only the user leaves steps out of a proposal");
  return world.tx((db) => {
    const loaded = load(db, id);
    if (loaded.state !== "open") throw new ProposalStateError(loaded.state);
    // Old clients may only approve the original steps. Asking for a revision also updates the timestamp,
    // even when the run finishes without changing anything, so check the amendment record in that case.
    const changed = options.expectedUpdatedAt !== undefined
      ? options.expectedUpdatedAt !== loaded.updatedAt
      : db.prepare("SELECT 1 FROM core_events WHERE subject = ? AND kind = 'proposal.amended' LIMIT 1").get(`proposal:${id}`);
    if (changed) throw new ProposalConflictError("The proposal changed. Review the current steps before accepting.");
    if ([...drop].some((index) => !Number.isInteger(index) || !loaded.steps[index])) throw new Error("No such step in this proposal");
    if (drop.size >= loaded.steps.length) throw new Error("Leave at least one step to run, or decline the proposal");
    // What was left out is written down before anything runs: the steps that ran are the rest, as the receipts say.
    const proposal = drop.size ? { ...loaded, steps: loaded.steps.map((step, index): ProposalStep => (drop.has(index) ? { ...step, dropped: true } : step)) } : loaded;
    if (drop.size) db.prepare("UPDATE core_proposals SET steps = ? WHERE id = ?").run(JSON.stringify(proposal.steps), id);
    if (Date.parse(proposal.expiresAt) <= now) {
      expire(world, db, proposal, now);
      return load(db, id);
    }
    if (changedSince(db, proposal.subjects, proposal.openedSeq)) {
      setState(db, id, "stale", now, { decided: true });
      event(world, proposal, "proposal.stale", {}, now);
      closeNotices(db, id, now);
      return load(db, id);
    }
    const decided = event(world, proposal, "proposal.decided", { decision: "accepted", ...(drop.size ? { dropped: [...drop].sort((a, b) => a - b) } : {}) }, now);
    try {
      const proposalSteps = proposal.steps.filter((step) => !step.dropped);
      withCoreContext({ ...(coreContext() ?? { actor: "user" }), proposalId: id, proposalSteps }, () => world.tx(() => {
        for (const step of proposalSteps) apply(step);
      }));
    } catch (error) {
      const conflict = error instanceof Error && error.name.endsWith("ConflictError");
      const message = error instanceof Error ? error.message : String(error);
      setState(db, id, conflict ? "stale" : "failed", now, { decided: true, outcome: { error: message.slice(0, 500) } });
      event(world, proposal, conflict ? "proposal.stale" : "proposal.failed", { error: message.slice(0, 200) }, now);
      closeNotices(db, id, now);
      return load(db, id);
    }
    // The receipts: what the steps actually wrote.
    const receipts = db.prepare("SELECT * FROM core_events WHERE seq > ? AND seq <= ? AND kind NOT LIKE 'proposal.%' ORDER BY seq")
      .all(decided.seq, latestEventSeq(world)).map(toEvent);
    setState(db, id, "executed", now, { decided: true, outcome: {
      receipts: receipts.map((receipt) => receipt.id),
      deliveryQueued: receipts.some((receipt) => receipt.kind === "outbound.queued"),
    } });
    event(world, proposal, "proposal.executed", { steps: proposal.steps.length - drop.size, receipts: receipts.length }, now);
    closeNotices(db, id, now);
    return load(db, id);
  });
}

/** The steps being carried out now, on the user's yes (inside acceptProposal's `apply`): those they did not leave out,
 * in their order. Null anywhere else. For an operation whose steps of one proposal go in together (a note's lines, one
 * write to its file): the step running reads the others here instead of each writing by itself. */
export function acceptedSteps(world: World): ProposalStep[] | null {
  const id = coreContext()?.proposalId;
  return id ? load(world.db, id).steps.filter((step) => !step.dropped) : null;
}

/** The user's no. */
export function declineProposal(world: World, id: string, now: number = Date.now()): Proposal {
  return world.tx((db) => {
    const proposal = load(db, id);
    if (proposal.state !== "open") throw new ProposalStateError(proposal.state);
    setState(db, id, "declined", now, { decided: true });
    event(world, proposal, "proposal.decided", { decision: "declined" }, now);
    closeNotices(db, id, now);
    return load(db, id);
  });
}

/** The time shown to a device is also its version. Two changes in one tick must still be distinct. */
const nextVersion = (proposal: Proposal, now: number) => iso(Math.max(now, Date.parse(proposal.updatedAt) + 1));

/** The user changes one step by hand while it waits: the same operation, with what they set (a proposed event's time).
 * The caller makes the step whole again (input and preview agree); `summary` says so where Zirma's words no longer
 * hold. Never a run's to do: a run that wants another proposal proposes again. */
export function amendProposal(world: World, id: string, index: number, step: ProposalStep, summary?: string, now: number = Date.now()): Proposal {
  if (coreContext()?.run) throw new Error("Only the user changes a proposal that waits for them");
  return world.tx((db) => {
    const proposal = load(db, id);
    if (proposal.state !== "open") throw new ProposalStateError(proposal.state);
    if (Date.parse(proposal.expiresAt) <= now) { expire(world, db, proposal, now); throw new ProposalStateError("expired"); }
    const was = proposal.steps[index];
    if (!was || was.op !== step.op) throw new Error("No such step in this proposal");
    const steps = proposal.steps.map((each, n) => (n === index ? step : each));
    db.prepare("UPDATE core_proposals SET steps = ?, summary = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(steps), (summary ?? proposal.summary).trim().slice(0, 2000), nextVersion(proposal, now), id);
    event(world, proposal, "proposal.amended", { step: index, was: was.preview.slice(0, 200), preview: step.preview.slice(0, 200) }, now);
    return load(db, id);
  });
}

/** The user wants it changed, and `runId` is the run the caller opened to write the new version. This one stays open,
 * marked as being revised, so it does not vanish from the inbox while the new version is written; that run's proposal
 * supersedes it (openProposal). */
export function markRevising(world: World, id: string, request: string, runId: string, now: number = Date.now()): Proposal {
  return world.tx((db) => {
    const proposal = load(db, id);
    if (proposal.state !== "open") throw new ProposalStateError(proposal.state);
    db.prepare("UPDATE core_proposals SET revising_run_id = ?, revising_request = ?, updated_at = ? WHERE id = ?").run(runId, request.slice(0, 500), nextVersion(proposal, now), id);
    event(world, proposal, "proposal.revising", { request: request.slice(0, 500), runId }, now);
    const revising = revisingOf(db, id);
    return { ...load(db, id), ...(revising ? { revising } : {}) };
  });
}

/** The user wants it changed and nothing will write the new version: this one is superseded now. */
export function supersedeProposal(world: World, id: string, request: string, now: number = Date.now()): Proposal {
  return world.tx((db) => {
    const proposal = load(db, id);
    if (proposal.state !== "open") throw new ProposalStateError(proposal.state);
    setState(db, id, "superseded", now, { decided: true });
    event(world, proposal, "proposal.decided", { decision: "revise", request: request.slice(0, 500) }, now);
    closeNotices(db, id, now);
    return load(db, id);
  });
}
