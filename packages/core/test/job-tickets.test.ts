/** A module's background jobs keep one kind of book (docs/design/job-runs.md J1): a ticket opened with its run, ended
 * however the run stops unless the run did its thing first, asked for as the permit to write, worked out once for
 * when to try again, and let go with the world's upkeep. Runs on a world of its own, no module. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ASSISTANT_ACTOR } from "@zirma/protocol";
import {
  carryTicket, claimNextRun, closeTicket, CORE_MIGRATIONS, doneTicket, finishRun, getTicket, interruptOrphanedRuns, latestTicket, listEvents, openTicket, openWorld,
  requestCancel, resumeRun, retryAt, RETRY_MS, RETRY_SLOW_MS, submitRun, tidyWorld, ticketOf, withCoreContext, type World,
} from "../src/index.ts";

const DAY = 86_400_000;
const START = Date.parse("2026-12-22T09:00:00Z");

function setup() {
  let now = START;
  const w: World = openWorld(":memory:", [...CORE_MIGRATIONS], { clock: () => now });
  let n = 0;
  /** A run of the notes' tidy job for one page, queued with its ticket, as the home node starts one. */
  const start = (subject: string | null = "Kafka", job = "tidy") => w.tx(() => {
    const { run } = submitRun(w, { requestId: `r${++n}`, goal: "Tidy the page", profile: `notes-${job}` });
    return { run: run.id, ticket: openTicket(w, { module: "notes", job, subject, run: run.id }) };
  });
  /** The run, claimed and finished as an executor would. */
  const finish = (run: string, status: "completed" | "failed" | "cancelled") => {
    assert.equal(claimNextRun(w, "exec")?.id, run);
    finishRun(w, run, "exec", { status });
  };
  const ended = () => listEvents(w).events.filter((event) => event.kind === "job.ended").map((event) => event.payload);
  return { w, start, finish, ended, later: (ms: number) => { now += ms; }, now: () => now };
}

test("a ticket ends however its run stops, with why, and the module hears it once", () => {
  const { w, start, finish, ended } = setup();
  const quiet = start("A");
  finish(quiet.run, "completed");
  assert.deepEqual([getTicket(w, quiet.ticket.id)?.state, getTicket(w, quiet.ticket.id)?.ended], ["ended", "no_result"], "completed without doing it");

  const broke = start("B");
  finish(broke.run, "failed");
  assert.equal(getTicket(w, broke.ticket.id)?.ended, "failed");

  // Cancelled while in line: at once. While running: only when the run has stopped.
  const queued = start("C");
  requestCancel(w, queued.run);
  assert.equal(getTicket(w, queued.ticket.id)?.ended, "cancelled");
  const working = start("D");
  assert.equal(claimNextRun(w, "exec")?.id, working.run);
  requestCancel(w, working.run);
  assert.equal(getTicket(w, working.ticket.id)?.state, "open", "still stopping: it may still write");
  finishRun(w, working.run, "exec", { status: "cancelled" });
  assert.equal(getTicket(w, working.ticket.id)?.ended, "cancelled");

  // The home node stopped under it.
  const cut = start("E");
  assert.equal(claimNextRun(w, "died")?.id, cut.run);
  interruptOrphanedRuns(w, "alive");
  assert.equal(getTicket(w, cut.ticket.id)?.ended, "interrupted");

  assert.deepEqual(ended().map((payload) => [payload.subject, payload.ended]),
    [["A", "no_result"], ["B", "failed"], ["C", "cancelled"], ["D", "cancelled"], ["E", "interrupted"]]);
  const event = listEvents(w).events.find((one) => one.kind === "job.ended")!;
  assert.equal(event.runId, null, "not counted as the run's own work");
  assert.deepEqual(event.payload, { module: "notes", job: "tidy", subject: "A", run: quiet.run, ended: "no_result" });
});

test("a run that did its thing keeps its ticket done; a done or settled ticket stays as it is", () => {
  const { w, start, finish, ended } = setup();
  const { run, ticket } = start();
  assert.equal(doneTicket(w, ticket.id), true);
  finish(run, "completed");
  assert.equal(getTicket(w, ticket.id)?.state, "done");
  assert.equal(doneTicket(w, ticket.id), false, "only an open ticket can be done");
  assert.deepEqual(ended(), []);
});

test("the permit is the acting run's open ticket of that job, and nothing else", () => {
  const { w, start, finish } = setup();
  const { run, ticket } = start();
  const other = start("Postgres", "connect");
  const acting = (id: string | null, ask: () => unknown) => withCoreContext({ actor: ASSISTANT_ACTOR, ...(id ? { run: { id, owner: "exec" } } : {}) }, ask);
  assert.equal((acting(run, () => ticketOf(w, { module: "notes", job: "tidy" })) as { id: string } | null)?.id, ticket.id);
  assert.equal(acting(run, () => ticketOf(w, { module: "notes", job: "connect" })), null, "another job's");
  assert.equal(acting(other.run, () => ticketOf(w, { module: "notes", job: "tidy" })), null, "another run");
  assert.equal(acting(null, () => ticketOf(w, { module: "notes", job: "tidy" })), null, "no run acting");
  assert.equal(ticketOf(w, { module: "notes", job: "tidy" }, run)?.id, ticket.id, "named outside a tool");
  closeTicket(w, ticket.id);
  assert.equal(ticketOf(w, { module: "notes", job: "tidy" }, run), null, "let go: it may no longer write");
  // One that did not come off, put away after: closed, and still saying why it ended.
  finish(run, "completed");
  finish(other.run, "failed");
  assert.equal(closeTicket(w, other.ticket.id), true);
  assert.deepEqual([getTicket(w, other.ticket.id)?.state, getTicket(w, other.ticket.id)?.ended], ["closed", "failed"]);
});

test("a newer run of a job for the same thing takes the place of the one before; a start asked again keeps its ticket", () => {
  const { w, start } = setup();
  const first = start("Kafka");
  const elsewhere = start("Postgres");
  const second = start("Kafka");
  assert.equal(getTicket(w, first.ticket.id)?.state, "closed");
  assert.equal(getTicket(w, elsewhere.ticket.id)?.state, "open", "another page's is not touched");
  assert.equal(latestTicket(w, { module: "notes", job: "tidy", subject: "Kafka" })?.id, second.ticket.id);
  assert.equal(openTicket(w, { module: "notes", job: "tidy", subject: "Kafka", run: second.run }).id, second.ticket.id);
  assert.equal(getTicket(w, second.ticket.id)?.state, "open");
});

test("a run taken up again after an interruption gets its ticket back, unless a newer one has taken its place", () => {
  const { w, start } = setup();
  const cut = start("Kafka");
  assert.equal(claimNextRun(w, "died")?.id, cut.run);
  interruptOrphanedRuns(w, "alive");
  resumeRun(w, cut.run);
  assert.equal(getTicket(w, cut.ticket.id)?.state, "open");

  const again = start("Postgres");
  assert.equal(claimNextRun(w, "died")?.id, cut.run);
  assert.equal(claimNextRun(w, "died")?.id, again.run);
  interruptOrphanedRuns(w, "alive");
  const newer = start("Postgres");
  resumeRun(w, again.run);
  assert.deepEqual([getTicket(w, again.ticket.id)?.state, getTicket(w, again.ticket.id)?.ended], ["ended", "interrupted"], "the newer run took its place: it may not write");
  assert.equal(getTicket(w, newer.ticket.id)?.state, "open");
});

test("a scheduled job tries again 30 minutes after one that did not come off, 6 hours after three in a row", () => {
  const { w, start, finish, later, now } = setup();
  const of = { module: "notes", job: "compile" };
  assert.equal(retryAt(w, of), null, "never run: nothing to wait for");
  const fail = () => { const { run } = start(null, "compile"); finish(run, "failed"); return now(); };
  const first = fail();
  assert.equal(retryAt(w, of), first + RETRY_MS);
  later(RETRY_MS);
  fail();
  later(RETRY_MS);
  const third = fail();
  assert.equal(retryAt(w, of), third + RETRY_SLOW_MS);
  later(RETRY_SLOW_MS);
  const { run, ticket } = start(null, "compile");
  doneTicket(w, ticket.id);
  finish(run, "completed");
  assert.equal(retryAt(w, of), null, "the last one came off");
  assert.equal(retryAt(w, { ...of, subject: "Kafka" }), null, "a thing of its own has its own count");
});

test("upkeep lets go of tickets long settled, keeps the newest of each job and the newest done of each thing, and ends those whose run is gone", () => {
  const { w, start, finish, later, now } = setup();
  /** A ticket whose run did the thing. */
  const done = (subject: string, job?: string) => {
    const one = start(subject, job);
    doneTicket(w, one.ticket.id);
    finish(one.run, "completed");
    return one;
  };
  const wrote = done("Kafka");
  const failedSince = start("Kafka");
  finish(failedSince.run, "failed");
  const older = done("Postgres");
  const newer = done("Postgres");
  const cancelled = start("MySQL");
  finish(cancelled.run, "cancelled");
  const putAway = done("Redis");
  closeTicket(w, putAway.ticket.id);
  const onlyOfItsJob = start("Kafka", "explain");
  finish(onlyOfItsJob.run, "failed");
  const open = start("SQLite");
  later(40 * DAY);
  // A run's record gone from under its ticket (nothing deletes one today; a world put back from a copy might).
  w.db.exec("PRAGMA foreign_keys = OFF");
  w.db.prepare("DELETE FROM core_runs WHERE id = ?").run(open.run);
  w.db.exec("PRAGMA foreign_keys = ON");

  assert.equal(tidyWorld(w, { now: now() }).tickets, 4);
  assert.equal(getTicket(w, wrote.ticket.id)?.state, "done", "the last time its page came off, though it failed since");
  assert.equal(getTicket(w, failedSince.ticket.id), null, "ended long ago: nothing reads it");
  assert.equal(getTicket(w, older.ticket.id), null, "a newer one of its page came off");
  assert.equal(getTicket(w, newer.ticket.id)?.state, "done");
  assert.equal(getTicket(w, cancelled.ticket.id), null, "a run the user stopped, though the newest for its page");
  assert.equal(getTicket(w, putAway.ticket.id), null, "let go by the module");
  assert.equal(getTicket(w, onlyOfItsJob.ticket.id)?.ended, "failed", "the newest of its job: the job has run");
  assert.deepEqual([getTicket(w, open.ticket.id)?.state, getTicket(w, open.ticket.id)?.ended], ["ended", "gone"]);
});

test("a job kept before tickets is carried onto one as the module had it, or, still going there, as its run stands now", () => {
  const { w, finish } = setup();
  const queued = submitRun(w, { requestId: "going", goal: "Save", profile: "notes-connect" }).run.id;
  const stopped = submitRun(w, { requestId: "stopped", goal: "Save", profile: "notes-connect" }).run.id;
  finish(queued, "completed");
  const going = submitRun(w, { requestId: "still", goal: "Save", profile: "notes-connect" }).run.id;
  const carried = (was: "open" | "done" | "failed" | "closed", run: string | null, completes?: boolean) => {
    const ticket = getTicket(w, w.tx((db) => carryTicket(db, { module: "notes", job: "connect", subject: `${was}:${run}:${completes}`, run, was, at: "2026-12-01T00:00:00.000Z", completes })))!;
    return [ticket.state, ticket.ended, ticket.settledAt === null];
  };
  assert.deepEqual(carried("open", going), ["open", null, true], "its run still going");
  assert.deepEqual(carried("open", queued), ["ended", "no_result", false], "its run stopped while no one was told");
  assert.deepEqual(carried("open", queued, true), ["done", null, false], "a job done once its run completes: it did");
  assert.deepEqual(carried("open", stopped, true), ["open", null, true]);
  finish(stopped, "completed");
  assert.equal(latestTicket(w, { module: "notes", job: "connect", subject: `open:${stopped}:true` })?.state, "done", "carried open, it is done when its run completes");
  assert.deepEqual(carried("open", "no-such-run"), ["ended", "gone", false]);
  assert.deepEqual(carried("open", null), ["ended", "gone", false], "never started");
  assert.deepEqual(carried("done", queued), ["done", null, false]);
  assert.deepEqual(carried("failed", null), ["ended", "failed", false]);
  assert.deepEqual(carried("closed", stopped), ["closed", null, false]);
  assert.equal(listEvents(w).events.filter((event) => event.kind === "job.ended").length, 0, "nobody is told: the module writes its rows in the same step");
});

test("a job done once its run completes: a completed run's ticket is done and nobody is told it ended; a failed one still ends", () => {
  const { w, finish, ended } = setup();
  const pass = (n: string) => {
    const { run } = submitRun(w, { requestId: `pass-${n}`, goal: "Weekly pass", profile: "notes-compile" });
    return { run: run.id, ticket: openTicket(w, { module: "notes", job: "compile", subject: null, run: run.id, completes: true }) };
  };
  const quiet = pass("1");
  finish(quiet.run, "completed");
  assert.deepEqual([getTicket(w, quiet.ticket.id)?.state, getTicket(w, quiet.ticket.id)?.ended], ["done", null], "it may rightly change nothing");
  const broke = pass("2");
  finish(broke.run, "failed");
  assert.equal(getTicket(w, broke.ticket.id)?.ended, "failed");
  assert.deepEqual(ended().map((one) => (one as { ended: string }).ended), ["failed"]);
  const of = { module: "notes", job: "compile", subject: null };
  assert.equal(latestTicket(w, of)?.id, broke.ticket.id);
  assert.equal(latestTicket(w, { ...of, state: "done" })?.id, quiet.ticket.id, "the last time it came off");
});
