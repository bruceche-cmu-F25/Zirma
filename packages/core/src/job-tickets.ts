/** A module's background jobs keep one kind of book (docs/design/job-runs.md): a ticket for each run of a job, for
 * one thing (`subject`: a page, a save, a file of a batch; none for a job that is about everything, like a weekly
 * pass). Kept here, not in each module, so what every job needs is written once:
 * - a ticket is opened with its run, in the transaction that queues it (server `startJob`), and a newer run of the
 *   same job for the same thing closes the one before;
 * - its run's end ends it, wherever a run ends (runs.ts `setState`), with why, unless the run did its thing first
 *   (`doneTicket`); a run the user takes up again after an interruption gets its ticket back while it is the newest;
 * - the run's tools ask for it before they write (`ticketOf`): no open ticket, no write;
 * - a scheduled job's next try after one that did not come off is worked out once (`retryAt`);
 * - tickets long settled go with the world's upkeep (`pruneTickets`).
 * A module keeps only what is its own (a page's version, the pages to save, a batch's files), by the ticket's id. */
import type { DatabaseSync } from "node:sqlite";
import type { RUN_PHASE, RunState } from "@zirma/protocol";
import { actingRun } from "./context.ts";
import { appendEvent } from "./events.ts";
import { iso, newId } from "./ids.ts";
import type { World } from "./world.ts";

export const TICKET_STATES = ["open", "done", "ended", "closed"] as const;
export type TicketState = (typeof TICKET_STATES)[number];
/** Why a ticket ended: its run failed, was cancelled, was interrupted, is no longer there, or completed without
 * doing the thing. */
export const TICKET_ENDINGS = ["failed", "cancelled", "interrupted", "gone", "no_result"] as const;
export type TicketEnding = (typeof TICKET_ENDINGS)[number];

export interface JobTicket {
  id: string;
  module: string;
  job: string;
  subject: string | null;
  run: string;
  state: TicketState;
  /** Why it ended; kept when an ended ticket is closed after. */
  ended: TicketEnding | null;
  at: string;
  /** When it stopped being open; null while it is. */
  settledAt: string | null;
}

/** The run states a run stops in, and what each means for its ticket. A new state a run can stop in does not
 * compile until it is given an ending. */
type Stopped = { [S in RunState as (typeof RUN_PHASE)[S] extends "ended" | "interrupted" ? S : never]: TicketEnding };
const ENDING: Stopped = { completed: "no_result", failed: "failed", cancelled: "cancelled", interrupted: "interrupted" };

/** After a scheduled job's run did not come off, how long until the next try; after SLOW_AFTER in a row, RETRY_SLOW_MS,
 * so what stays broken costs a few tries a day, not one every half hour. */
export const RETRY_MS = 30 * 60_000;
export const RETRY_SLOW_MS = 6 * 3_600_000;
export const SLOW_AFTER = 3;
/** How long a settled ticket is kept; two are kept however old (`pruneTickets`). */
export const TICKET_DAYS = 30;

function toTicket(row: Record<string, unknown>): JobTicket {
  return {
    id: row.id as string, module: row.module as string, job: row.job as string, subject: (row.subject as string | null) ?? null,
    run: row.run_id as string, state: row.state as TicketState, ended: (row.ended as TicketEnding | null) ?? null,
    at: row.at as string, settledAt: (row.settled_at as string | null) ?? null,
  };
}

const told = (db: DatabaseSync, ticket: JobTicket, now: number) => appendEvent(db, {
  // Not the run's work (it has no run of its own): the module hears that one of its tickets ended.
  kind: "job.ended", subject: `job:${ticket.id}`, runId: null, now,
  payload: { module: ticket.module, job: ticket.job, subject: ticket.subject, run: ticket.run, ended: ticket.ended },
});

/** How a module's table refers to the ticket a row is kept for, in its migration: the row goes when the ticket does
 * (`pruneTickets`). With it a module names no core table (module-host.md §9). */
export const TICKET_KEY = "REFERENCES core_job_tickets(id) ON DELETE CASCADE";

/** A job a module kept before tickets, carried over by the module's migration (job-runs.md §7), in its transaction: a
 * ticket for it, settled as the module had it; or, one the module had as still going, as its run stands now: still
 * going, open; stopped while no one was told (a restart), ended as the run did, or done if it completed and the job is
 * done once its run completes (`completes`, as `openTicket`); never started, or no longer there, gone. Nobody is told
 * (`job.ended`): the module's own rows are being written in the same step. Returns its id. */
export function carryTicket(db: DatabaseSync, job: {
  module: string; job: string; subject: string | null; run: string | null; was: "open" | "done" | "failed" | "closed"; at: string; completes?: boolean;
}): string {
  const now = job.run ? (db.prepare("SELECT state FROM core_runs WHERE id = ?").get(job.run)?.state as RunState | undefined) : undefined;
  const stopped = now ? (ENDING as Partial<Record<RunState, TicketEnding>>)[now] : undefined;
  const [state, ended]: [TicketState, TicketEnding | null] = job.was === "done" || job.was === "closed" ? [job.was, null]
    : job.was === "failed" ? ["ended", "failed"]
    : now && !stopped ? ["open", null]
    : now === "completed" && job.completes ? ["done", null]
    : ["ended", stopped ?? "gone"];
  const id = newId();
  // A job whose run never started names none: no run has the id ''.
  db.prepare("INSERT INTO core_job_tickets (id, module, job, subject, run_id, state, ended, at, settled_at, completes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, job.module, job.job, job.subject, job.run ?? "", state, ended, job.at, state === "open" ? null : job.at, job.completes ? 1 : 0);
  return id;
}

/** The ticket for a run of a job, opened in the transaction that queues the run. An open ticket of the same job for
 * the same thing is closed: the newer run takes its place. A start asked again (the same run) gets the ticket it has. */
export function openTicket(world: World, input: {
  module: string; job: string; subject: string | null; run: string; now?: number;
  /** The run has done the job once it completes, whether or not a tool marked it done (module-kit
   * `ModuleJob.doneWhenCompleted`). */
  completes?: boolean;
}): JobTicket {
  const now = input.now ?? world.now();
  return world.tx((db) => {
    const had = db.prepare("SELECT * FROM core_job_tickets WHERE run_id = ? AND module = ? AND job = ?").get(input.run, input.module, input.job);
    if (had) return toTicket(had);
    db.prepare("UPDATE core_job_tickets SET state = 'closed', settled_at = ? WHERE module = ? AND job = ? AND subject IS ? AND state = 'open'")
      .run(iso(now), input.module, input.job, input.subject);
    const row = db.prepare(`INSERT INTO core_job_tickets (id, module, job, subject, run_id, state, at, completes) VALUES (?, ?, ?, ?, ?, 'open', ?, ?) RETURNING *`)
      .get(newId(), input.module, input.job, input.subject, input.run, iso(now), input.completes ? 1 : 0);
    return toTicket(row!);
  });
}

/** The permit: the open ticket of this job held by the run that is acting now (`run`, for a caller outside a tool).
 * Null: that run may not write for this job (none is acting, it has no such ticket, or its ticket is settled). */
export function ticketOf(world: World, of: { module: string; job: string }, run: string | null = actingRun()): JobTicket | null {
  if (!run) return null;
  const row = world.db.prepare("SELECT * FROM core_job_tickets WHERE run_id = ? AND module = ? AND job = ? AND state = 'open'").get(run, of.module, of.job);
  return row ? toTicket(row) : null;
}

export function getTicket(world: World, id: string): JobTicket | null {
  const row = world.db.prepare("SELECT * FROM core_job_tickets WHERE id = ?").get(id);
  return row ? toTicket(row) : null;
}

/** The newest ticket of a job for one thing (null `subject`: the job's own), whatever its state or in `state`: the
 * last time the job came off for it is the newest `done` one. */
export function latestTicket(world: World, of: { module: string; job: string; subject?: string | null; state?: TicketState }): JobTicket | null {
  const row = world.db.prepare(`SELECT * FROM core_job_tickets WHERE module = ? AND job = ? AND subject IS ? AND (? IS NULL OR state = ?)
    ORDER BY at DESC, rowid DESC LIMIT 1`).get(of.module, of.job, of.subject ?? null, of.state ?? null, of.state ?? null);
  return row ? toTicket(row) : null;
}

/** The run did its thing: written in the same transaction as what it wrote. False when the ticket was not open. */
export function doneTicket(world: World, id: string, options: { now?: number } = {}): boolean {
  const now = options.now ?? world.now();
  return world.tx((db) => db.prepare("UPDATE core_job_tickets SET state = 'done', settled_at = ? WHERE id = ? AND state = 'open'").run(iso(now), id).changes > 0);
}

/** The module lets a ticket go (the user took back what it did, the thing is gone): open or settled, it is closed, and
 * an open one's run may no longer write. False when it was closed already or is not there. */
export function closeTicket(world: World, id: string, options: { now?: number } = {}): boolean {
  const now = options.now ?? world.now();
  return world.tx((db) => db.prepare("UPDATE core_job_tickets SET state = 'closed', settled_at = COALESCE(settled_at, ?) WHERE id = ? AND state != 'closed'")
    .run(iso(now), id).changes > 0);
}

/** A run stopped (runs.ts `setState`, in its transaction): its open tickets end, with why, and each module hears it
 * (`job.ended`). A run going on (queued, working, waiting) leaves them open. */
export function endRunTickets(db: DatabaseSync, runId: string, state: RunState, now: number): void {
  const ending = (ENDING as Partial<Record<RunState, TicketEnding>>)[state];
  if (!ending) return;
  // A run of a job that is done once it completes (`completes`): done, and nobody is told it ended.
  if (state === "completed") db.prepare("UPDATE core_job_tickets SET state = 'done', settled_at = ? WHERE run_id = ? AND state = 'open' AND completes = 1").run(iso(now), runId);
  const rows = db.prepare("UPDATE core_job_tickets SET state = 'ended', ended = ?, settled_at = ? WHERE run_id = ? AND state = 'open' RETURNING *")
    .all(ending, iso(now), runId);
  for (const row of rows) told(db, toTicket(row), now);
}

/** The user took up an interrupted run again (runs.ts `resumeRun`): its tickets that ended with the interruption open
 * again, so it can finish what it was doing, unless a newer run of the job for the same thing has taken their place. */
export function reopenRunTickets(db: DatabaseSync, runId: string): void {
  db.prepare(`UPDATE core_job_tickets AS t SET state = 'open', ended = NULL, settled_at = NULL
    WHERE run_id = ? AND state = 'ended' AND ended = 'interrupted'
    AND NOT EXISTS (SELECT 1 FROM core_job_tickets AS newer WHERE newer.module = t.module AND newer.job = t.job
      AND newer.subject IS t.subject AND newer.rowid > t.rowid)`).run(runId);
}

/** When a scheduled job may try again for one thing, after its newest settled ticket ended without doing it; null
 * when that one was done (or there is none): nothing to wait for. Tickets the module closed are not counted. */
export function retryAt(world: World, of: { module: string; job: string; subject?: string | null }): number | null {
  const rows = world.db.prepare(`SELECT state, settled_at FROM core_job_tickets WHERE module = ? AND job = ? AND subject IS ? AND state IN ('done', 'ended')
    ORDER BY settled_at DESC, rowid DESC LIMIT ?`).all(of.module, of.job, of.subject ?? null, SLOW_AFTER);
  if (rows[0]?.state !== "ended") return null;
  const inRow = rows.findIndex((row) => row.state !== "ended");
  const failures = inRow === -1 ? rows.length : inRow;
  return Date.parse(rows[0].settled_at as string) + (failures >= SLOW_AFTER ? RETRY_SLOW_MS : RETRY_MS);
}

/** Part of the world's upkeep (upkeep.ts): an open ticket whose run is no longer there ends as `gone`; tickets settled
 * before `before` are deleted, except
 * - the newest of each job, so a module can tell the job has ever run (the notes: was a page ever tidied);
 * - the newest done one of each job and thing: when it last came off (a weekly job), or a result still waiting on
 *   the module's page for the user's yes.
 * A ticket that ended or was closed long ago is let go even if it is the newest for its thing: nothing reads it (a
 * retry is worked out from the last few hours), and a job made once for each thing (a save) would otherwise never go.
 * A module's rows of a deleted ticket go with it (they reference it `ON DELETE CASCADE`). Returns how many went. */
export function pruneTickets(db: DatabaseSync, before: string, now: number): number {
  const gone = db.prepare(`UPDATE core_job_tickets SET state = 'ended', ended = 'gone', settled_at = ?
    WHERE state = 'open' AND NOT EXISTS (SELECT 1 FROM core_runs WHERE core_runs.id = core_job_tickets.run_id) RETURNING *`).all(iso(now));
  for (const row of gone) told(db, toTicket(row), now);
  return Number(db.prepare(`DELETE FROM core_job_tickets AS t WHERE state != 'open' AND settled_at < ?
    AND EXISTS (SELECT 1 FROM core_job_tickets AS newer WHERE newer.module = t.module AND newer.job = t.job AND newer.rowid > t.rowid)
    AND NOT (state = 'done' AND NOT EXISTS (SELECT 1 FROM core_job_tickets AS newer WHERE newer.module = t.module AND newer.job = t.job
      AND newer.subject IS t.subject AND newer.state = 'done' AND newer.rowid > t.rowid))`).run(before).changes);
}
