/** Settling and retiring notices, the rules at the head of notices.ts (docs/design/core-state-rules.md §3.2), one test
 * each, and every thing a notice can be settled or retired about. The world's clock stands still unless a test moves
 * it, so what a welcome counts does not depend on when the test runs. */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  claimNextRun, CORE_MIGRATIONS, createAutomation, createNotice, finishRun, interruptOrphanedRuns, openRequest, openWorld, presentNotice,
  reportPresence, runAutomationNow, submitRun, type AwayDigest, type World,
} from "../src/index.ts";
import { appendEvent } from "../src/events.ts";
import { remindersToldSince, retireNotices, settleNotices, toldAboutRun, waitingOnYou } from "../src/notices.ts";
import { retirePreviousEditions } from "../src/result-delivery.ts";

const HOUR = 3_600_000;

function setup() {
  let now = Date.parse("2026-12-01T09:00:00Z");
  const w = openWorld(":memory:", CORE_MIGRATIONS, { clock: () => now });
  return { w, later: (ms: number) => { now += ms; } };
}

/** A notice next to an event of its own, the way the core makes one. */
function notice(w: World, kind: string, payload: Record<string, unknown>, ttlMs?: number): string {
  return w.tx((db) => createNotice(db, { eventSeq: appendEvent(db, { kind: "test.said", subject: "test", actor: "system", runId: null, payload: {} }).seq, kind, payload, ttlMs }).id);
}

type Row = { state: string; claimed_by: string | null; claim_until: string | null; updated_at: string; payload: string };
const row = (w: World, id: string) => w.db.prepare("SELECT state, claimed_by, claim_until, updated_at, payload FROM core_notices WHERE id = ?").get(id) as Row;
const stateOf = (w: World, id: string) => row(w, id).state;
const deliveryOf = (w: World, id: string) => (JSON.parse(row(w, id).payload) as { delivery?: string }).delivery;

/** The user dismisses it: the one way not in this file's rules, here to make a notice closed before a test starts. */
const dismiss = (w: World, id: string) => w.db.prepare("UPDATE core_notices SET state = 'acknowledged' WHERE id = ?").run(id);

/** An automation's run, taken up and ended: its result is told in the Inbox. */
function edition(w: World, automationId: string, slot: string, status: "completed" | "failed" = "completed"): { run: string; notice: string } {
  const run = runAutomationNow(w, automationId, slot, { profile: "automation" }).id;
  assert.equal(claimNextRun(w, "home")?.id, run);
  finishRun(w, run, "home", { status });
  const told = w.db.prepare("SELECT id FROM core_notices WHERE kind = 'run_result' AND json_extract(payload, '$.runId') = ?").get(run) as { id: string };
  return { run, notice: told.id };
}
const automation = (w: World) => createAutomation(w, { name: "Brief", goal: "What is on today?", schedule: { at: "07:30", days: [1, 2, 3, 4, 5, 6, 7] } }).id;

/** The user was here, went away for an hour while `meanwhile` happened, and is back: the welcome's id. */
function away(w: World, later: (ms: number) => void, meanwhile: () => void): string {
  reportPresence(w, { clientId: "mac", kind: "active" });
  later(60_000);
  meanwhile();
  later(HOUR);
  return reportPresence(w, { clientId: "mac", kind: "active" }).notice!.id;
}
const counted = (w: World, welcome: string) => (JSON.parse(row(w, welcome).payload) as AwayDigest).runs.completed;

test("rule 1: settling and retiring happen inside a world transaction, or not at all", () => {
  const { w } = setup();
  const asked = notice(w, "run_request", { runId: "r1" });
  assert.throws(() => settleNotices(w.db, { waitingOn: "r1" }), /inside a world transaction/);
  assert.throws(() => retireNotices(w.db, { unshownWelcomes: true }), /inside a world transaction/);
  assert.equal(stateOf(w, asked), "pending");
  assert.equal(w.tx((db) => settleNotices(db, { waitingOn: "r1" })), 1);
});

test("rule 2: a notice acknowledged or expired stays so; an edition taken off the Inbox still becomes history", () => {
  const { w } = setup();
  const done = notice(w, "run_request", { runId: "r1" });
  const lapsed = notice(w, "reminder", { keys: ["todo:gone"] });
  dismiss(w, done);
  w.db.prepare("UPDATE core_notices SET state = 'expired' WHERE id = ?").run(lapsed);
  const read = notice(w, "run_result", { runId: "old", automationId: "a1", status: "completed", delivery: "inbox" });
  dismiss(w, read);
  assert.equal(w.tx((db) => settleNotices(db, { waitingOn: "r1" }) + retireNotices(db, { remindersNotIn: new Set() })), 0);
  assert.equal(w.tx((db) => retireNotices(db, { editionsOf: "a1", status: "completed", except: "new" })), 0);
  assert.deepEqual([stateOf(w, done), stateOf(w, lapsed), stateOf(w, read)], ["acknowledged", "expired", "acknowledged"]);
  assert.equal(deliveryOf(w, read), "history", "read, and no longer the edition the Inbox holds");
});

test("rule 3: a notice that closes is nobody's any more, and says when", () => {
  const { w, later } = setup();
  const asked = notice(w, "run_request", { runId: "r1" });
  w.db.prepare("UPDATE core_notices SET state = 'claimed', claimed_by = 'mac', claim_until = '2026-12-01T09:01:00.000Z' WHERE id = ?").run(asked);
  later(5_000);
  w.tx((db) => settleNotices(db, { waitingOn: "r1" }));
  assert.deepEqual({ ...row(w, asked), payload: undefined },
    { state: "acknowledged", claimed_by: null, claim_until: null, updated_at: "2026-12-01T09:00:05.000Z", payload: undefined });
});

test("rule 4: a result the welcome counted, settled with its proposal, is no longer counted", () => {
  const { w, later } = setup();
  const brief = automation(w);
  let told = { run: "", notice: "" };
  const welcome = away(w, later, () => { told = edition(w, brief, "one"); });
  assert.equal(counted(w, welcome), 1);
  assert.equal(w.tx((db) => settleNotices(db, { proposal: { id: "p1", runId: told.run } })), 1);
  assert.equal(stateOf(w, told.notice), "acknowledged");
  assert.equal(counted(w, welcome), 0);
});

test("rule 4: retiring an edition the welcome counted recounts it; only the locked migration's way does not (rule 4's one exception)", () => {
  const { w, later } = setup();
  const brief = automation(w);
  let first = { run: "", notice: "" }, second = { run: "", notice: "" };
  const welcome = away(w, later, () => { first = edition(w, brief, "one"); second = edition(w, brief, "two"); });
  assert.equal(counted(w, welcome), 2);
  w.tx((db) => retirePreviousEditions(db, brief, second.run, false));
  assert.equal(stateOf(w, first.notice), "expired");
  assert.equal(counted(w, welcome), 2, "core:20 leaves the welcomes as they were");
  later(60_000);
  const third = edition(w, brief, "three");
  w.tx((db) => retirePreviousEditions(db, brief, third.run));
  assert.equal(stateOf(w, second.notice), "expired");
  assert.equal(counted(w, welcome), 0, "both earlier editions are off the Inbox, and the welcome says so");
});

test("rule 5: what closed is counted, and nothing to close is 0, not an error", () => {
  const { w } = setup();
  notice(w, "run_request", { runId: "r1" });
  notice(w, "run_interrupted", { runId: "r1" });
  assert.equal(w.tx((db) => settleNotices(db, { waitingOn: "r1" })), 2);
  assert.equal(w.tx((db) => settleNotices(db, { waitingOn: "r1" })), 0);
  assert.equal(w.tx((db) => settleNotices(db, { waitingOn: "nobody" }) + retireNotices(db, { editionsOf: "none", status: "failed", except: "x" })), 0);
});

test("rule 6: an interruption takes the place of the question it cut off: the question is settled first, then it is told", () => {
  const { w } = setup();
  const run = submitRun(w, { requestId: "r1", goal: "ask me", profile: "assistant" }).run;
  claimNextRun(w, "gone");
  openRequest(w, run.id, "gone", { kind: "input", question: "Which one?" });
  interruptOrphanedRuns(w, "home");
  const kinds = w.db.prepare("SELECT kind, state FROM core_notices WHERE json_extract(payload, '$.runId') = ? ORDER BY rowid").all(run.id);
  assert.deepEqual(kinds.map((one) => `${one.kind} ${one.state}`), ["run_request acknowledged", "run_interrupted pending"]);
});

test("settled when waiting on a run: its question and its interruption, not its result, not another run's", () => {
  const { w } = setup();
  const asked = notice(w, "run_request", { runId: "r1" });
  const cut = notice(w, "run_interrupted", { runId: "r1" });
  const result = notice(w, "run_result", { runId: "r1", status: "completed" });
  const other = notice(w, "run_request", { runId: "r2" });
  w.tx((db) => settleNotices(db, { waitingOn: "r1" }));
  assert.deepEqual([asked, cut, result, other].map((id) => stateOf(w, id)), ["acknowledged", "acknowledged", "pending", "pending"]);
});

test("settled with a proposal: its notice and the result of the run that made it; a proposal no run made, only its notice", () => {
  const { w } = setup();
  const offered = notice(w, "proposal", { proposalId: "p1" });
  const result = notice(w, "run_result", { runId: "r1", status: "completed" });
  const another = notice(w, "proposal", { proposalId: "p2" });
  const yours = notice(w, "proposal", { proposalId: "p3" });
  assert.equal(w.tx((db) => settleNotices(db, { proposal: { id: "p1", runId: "r1" } })), 2);
  assert.equal(w.tx((db) => settleNotices(db, { proposal: { id: "p3", runId: null } })), 1);
  assert.deepEqual([offered, result, another, yours].map((id) => stateOf(w, id)), ["acknowledged", "acknowledged", "pending", "acknowledged"]);
});

test("retired editions: this automation's of that status, all but the newest, and they leave the Inbox", () => {
  const { w } = setup();
  const make = (runId: string, automationId: string, status: string) => notice(w, "run_result", { runId, automationId, status, delivery: "inbox" });
  const older = make("r1", "a1", "completed"), newest = make("r2", "a1", "completed"), failed = make("r3", "a1", "failed"), others = make("r4", "a2", "completed");
  assert.equal(w.tx((db) => retireNotices(db, { editionsOf: "a1", status: "completed", except: "r2" })), 1);
  assert.deepEqual([older, newest, failed, others].map((id) => `${stateOf(w, id)} ${deliveryOf(w, id)}`),
    ["expired history", "pending inbox", "pending inbox", "pending inbox"]);
});

test("retired reminders: the ones not shown yet about nothing still current", () => {
  const { w } = setup();
  const gone = notice(w, "reminder", { keys: ["todo:1"] });
  const still = notice(w, "reminder", { keys: ["todo:1", "event:2"] });
  const shown = notice(w, "reminder", { keys: ["todo:1"] });
  w.db.prepare("UPDATE core_notices SET state = 'claimed', claimed_by = 'mac', claim_until = '2026-12-01T09:01:00.000Z' WHERE id = ?").run(shown);
  presentNotice(w, shown, "mac");
  assert.equal(w.tx((db) => retireNotices(db, { remindersNotIn: new Set(["event:2"]) })), 1);
  assert.deepEqual([gone, still, shown].map((id) => stateOf(w, id)), ["expired", "pending", "presented"]);
});

test("retired welcomes: the ones nobody showed", () => {
  const { w } = setup();
  const unseen = notice(w, "welcome", {});
  const seen = notice(w, "welcome", {});
  w.db.prepare("UPDATE core_notices SET state = 'presented' WHERE id = ?").run(seen);
  assert.equal(w.tx((db) => retireNotices(db, { unshownWelcomes: true })), 1);
  assert.deepEqual([unseen, seen].map((id) => stateOf(w, id)), ["expired", "presented"]);
});

test("the reads: was the user told how a run ended, how many things wait on them, which reminders went out", () => {
  const { w, later } = setup();
  assert.equal(toldAboutRun(w.db, "r1"), false);
  notice(w, "run_interrupted", { runId: "r1" });
  notice(w, "run_result", { runId: "r2", status: "failed" });
  assert.deepEqual([toldAboutRun(w.db, "r1"), toldAboutRun(w.db, "r2"), toldAboutRun(w.db, "r3")], [true, true, false]);

  const start = w.now();
  notice(w, "run_request", { runId: "r4" });
  notice(w, "proposal", { proposalId: "p1" }, 60_000);
  notice(w, "welcome", {});
  dismiss(w, notice(w, "run_request", { runId: "r5" }));
  assert.equal(waitingOnYou(w.db, w.now()), 3, "the interruption, the question and the proposal");
  assert.equal(waitingOnYou(w.db, w.now() + 60_000), 2, "a proposal out of time no longer waits");

  notice(w, "reminder", { keys: ["todo:1"] });
  later(HOUR);
  notice(w, "reminder", { keys: ["event:2", "todo:3"] });
  assert.deepEqual([...remindersToldSince(w.db, start)].sort(), ["event:2", "todo:1", "todo:3"]);
  assert.deepEqual([...remindersToldSince(w.db, w.now())].sort(), ["event:2", "todo:3"]);
});

test("no code outside notices.ts and away.ts reads or writes the notices' table", () => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const allowed = new Set([
    "packages/core/src/notices.ts", "packages/core/src/away.ts", "packages/core/src/schema.ts", "packages/core/src/locked-migrations.ts",
    // Until core-state-rules.md step S6, which settles a proposal's notices through settleNotices.
    "packages/core/src/proposals.ts",
  ]);
  const sources = [...readdirSync(join(root, "packages")).map((one) => join(root, "packages", one, "src")), ...readdirSync(join(root, "modules")).map((one) => join(root, "modules", one, "src"))];
  const files = sources.flatMap(function walk(dir: string): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
  });
  assert.ok(files.length > 100, "the sources were found");
  const outside = files.map((file) => relative(root, file)).filter((file) => !allowed.has(file) && readFileSync(join(root, file), "utf8").includes("core_notices"));
  assert.deepEqual(outside, []);
});
