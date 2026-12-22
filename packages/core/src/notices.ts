/** Nothing is spoken or shown directly: results, interruptions and requests
 * become notices, and only a device's report that it actually presented one
 * marks it delivered. A notice is information, never an instruction.
 *
 * Who a notice was handed to, where it was shown and when the user dismissed it are events (`notice.assigned`,
 * `notice.presented`, `notice.acknowledged`), so "where was I told about this?" has an answer.
 *
 * This file, and away.ts for what the welcome counts, are the only ones that read or write the notices' table
 * (docs/design/core-state-rules.md §3.2). A notice stops being open (pending, claimed or presented) in four ways:
 * the user dismisses it (acknowledgeNotice), what it was about is settled (settleNotices, acknowledged), what it
 * was about no longer holds (retireNotices, expired), or its time runs out (expired). Settling and retiring keep
 * these rules:
 *
 * 1. Only inside a world transaction, next to the event that settled or retired it; outside one they throw.
 * 2. A notice acknowledged or expired stays so. The one exception: an edition taken off the Inbox becomes
 *    history (`delivery`), whatever became of its notice.
 * 3. A notice that closes is nobody's any more (no holder, no claim time), and its `updated_at` is now.
 * 4. When a result told in the Inbox closes, by whichever way, the welcomes that counted it count again, in the
 *    same transaction. Only the locked migration core:20 asks not to (`recaps: false`).
 * 5. They return how many notices closed; none is 0, not an error.
 * 6. Settle first, then make the notice that takes its place.
 *
 * Closing a notice is not an event of its own: it happens with the event that caused it (`run.answered`,
 * `proposal.accepted`, `presence.returned`, …), which devices redraw on. `notice.acknowledged` is the user's.
 */
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { noticeClass } from "./attention.ts";
import { awayResults } from "./away.ts";
import { appendEvent } from "./events.ts";
import { iso, newId } from "./ids.ts";
import { nowOf, type World } from "./world.ts";
import { type Notice as WireNotice, NOTICE_STATES, type NoticeState } from "@zirma/protocol";

/** A notice as the core gives it: `class` always set, read from its kind and payload each time (attention.ts), not
 * stored. */
export type Notice = Required<WireNotice>;

export class NoticeStateError extends Error {
  override readonly name = "NoticeStateError";
  readonly code: "missing" | "state" | "claim";
  constructor(code: "missing" | "state" | "claim") {
    super(code === "missing" ? "No such notice" : code === "claim" ? "Notice is claimed by another device" : "Notice is not in a state that allows this");
    this.code = code;
  }
}

const CLIENT = /^[A-Za-z0-9._:-]{1,80}$/;
function client(value: string): string {
  if (!CLIENT.test(value)) throw new Error("Invalid client id");
  return value;
}

function toNotice(row: Record<string, unknown>): Notice {
  const payload = JSON.parse(row.payload as string) as Record<string, unknown>;
  return {
    id: row.id as string, eventSeq: row.event_seq as number, kind: row.kind as string, state: row.state as NoticeState,
    createdAt: row.created_at as string, updatedAt: row.updated_at as string, claimedBy: row.claimed_by as string | null,
    claimUntil: row.claim_until as string | null, expiresAt: row.expires_at as string | null, payload,
    class: noticeClass(row.kind as string, payload),
  };
}

/** Only inside a world transaction, next to the event it is about. */
export function createNotice(db: DatabaseSync, input: { eventSeq: number; kind: string; payload: Record<string, unknown>; ttlMs?: number; now?: number }): Notice {
  const now = input.now ?? nowOf(db);
  const id = newId();
  db.prepare(`INSERT INTO core_notices (id, event_seq, kind, state, created_at, updated_at, expires_at, payload)
    VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`)
    .run(id, input.eventSeq, input.kind, iso(now), iso(now), input.ttlMs ? iso(now + input.ttlMs) : null, JSON.stringify(input.payload));
  return load(db, id);
}

function load(db: DatabaseSync, id: string): Notice {
  const row = db.prepare("SELECT * FROM core_notices WHERE id = ?").get(id);
  if (!row) throw new NoticeStateError("missing");
  return toNotice(row);
}

/** Not dismissed, settled or retired yet: a welcome counts a result as waiting while it is open. */
const OPEN = "state IN ('pending', 'claimed', 'presented')";
/** What a notice that closed says about itself, for rule 4. */
const CLOSED = "kind, created_at, json_extract(payload, '$.delivery') = 'inbox' AS inbox";
type Closed = { kind: string; created_at: string; inbox: number };

/** The thing is decided, so the notice has said its piece: it is recorded as acknowledged. */
export type Settled =
  /** The run's question, or its interruption: it was answered, resumed, stopped or done again. */
  | { waitingOn: string }
  /** The proposal's notice, and the result of the run that made it (that result was "I proposed this"). */
  | { proposal: { id: string; runId: string | null } };

/** The thing no longer holds, so the notice is taken back: it is recorded as expired. */
export type Retired =
  /** An automation's earlier editions of this status, all but `except`'s: one stands in the Inbox. */
  | { editionsOf: string; status: "completed" | "failed"; except: string }
  /** Reminders not shown yet about none of these things any more (they moved, ended or were done). */
  | { remindersNotIn: ReadonlySet<string> }
  /** Welcomes nobody showed: only the newest one matters. */
  | { unshownWelcomes: true };

function inTransaction(db: DatabaseSync): void {
  if (!db.isTransaction) throw new Error("Notices are settled and retired only inside a world transaction");
}

/** Rule 4 and 5. */
function closed(db: DatabaseSync, rows: readonly Closed[], recaps: boolean): number {
  const results = rows.filter((row) => row.kind === "run_result" && row.inbox).map((row) => row.created_at);
  if (recaps && results.length) recountWelcomes(db, results);
  return rows.length;
}

/** The open welcomes that counted a result made at one of `times` count the user's time away again. */
function recountWelcomes(db: DatabaseSync, times: readonly string[]): void {
  const recaps = db.prepare(`SELECT id, created_at, json_extract(payload, '$.since') AS since FROM core_notices
    WHERE kind = 'welcome' AND ${OPEN}
      AND EXISTS (SELECT 1 FROM json_each(?) WHERE value > json_extract(payload, '$.since') AND value <= created_at)`).all(JSON.stringify(times));
  const update = db.prepare("UPDATE core_notices SET payload = json_set(payload, '$.runs', json(?)) WHERE id = ?");
  for (const row of recaps) update.run(JSON.stringify(awayResults(db, String(row.since), String(row.created_at))), row.id);
}

/** Closes the open notices about something now decided, as acknowledged. Returns how many. */
export function settleNotices(db: DatabaseSync, about: Settled, options: { now?: number } = {}): number {
  inTransaction(db);
  const now = iso(options.now ?? nowOf(db));
  const close = (where: string, ...args: SQLInputValue[]) => db.prepare(`UPDATE core_notices
    SET state = 'acknowledged', claimed_by = NULL, claim_until = NULL, updated_at = ? WHERE ${OPEN} AND ${where} RETURNING ${CLOSED}`).all(now, ...args) as Closed[];
  const rows = "waitingOn" in about
    ? close("kind IN ('run_request', 'run_interrupted') AND json_extract(payload, '$.runId') = ?", about.waitingOn)
    : [
      ...close("kind = 'proposal' AND json_extract(payload, '$.proposalId') = ?", about.proposal.id),
      ...(about.proposal.runId ? close("kind = 'run_result' AND json_extract(payload, '$.runId') = ?", about.proposal.runId) : []),
    ];
  return closed(db, rows, true);
}

/** Takes back the open notices about something that no longer holds, as expired. Returns how many. */
export function retireNotices(db: DatabaseSync, about: Retired, options: { now?: number; recaps?: boolean } = {}): number {
  inTransaction(db);
  const now = iso(options.now ?? nowOf(db));
  const retire = (where: string, ...args: SQLInputValue[]) => db.prepare(`UPDATE core_notices
    SET state = 'expired', claimed_by = NULL, claim_until = NULL, updated_at = ? WHERE ${where} RETURNING ${CLOSED}`).all(now, ...args) as Closed[];
  let rows: Closed[];
  if ("editionsOf" in about) {
    const editions = `kind = 'run_result' AND json_extract(payload, '$.automationId') = ? AND json_extract(payload, '$.delivery') = 'inbox'
      AND json_extract(payload, '$.status') = ? AND json_extract(payload, '$.runId') != ?`;
    const args = [about.editionsOf, about.status, about.except];
    rows = retire(`${OPEN} AND ${editions}`, ...args);
    db.prepare(`UPDATE core_notices SET payload = json_set(payload, '$.delivery', 'history') WHERE ${editions}`).run(...args);
  } else if ("remindersNotIn" in about) {
    const unshown = db.prepare("SELECT id, payload FROM core_notices WHERE kind = 'reminder' AND state IN ('pending', 'claimed')").all() as { id: string; payload: string }[];
    const current = about.remindersNotIn;
    rows = unshown.filter((row) => !((JSON.parse(row.payload) as { keys?: string[] }).keys ?? []).some((key) => current.has(key)))
      .flatMap((row) => retire("id = ?", row.id));
  } else {
    rows = retire("kind = 'welcome' AND state IN ('pending', 'claimed')");
  }
  return closed(db, rows, options.recaps ?? true);
}

/** Whether the user was told how this run ended: its result, or that it was interrupted. */
export function toldAboutRun(db: DatabaseSync, runId: string): boolean {
  return db.prepare(`SELECT 1 FROM core_notices WHERE kind = 'run_result' AND json_extract(payload, '$.runId') = ?
    UNION ALL SELECT 1 FROM core_notices WHERE kind = 'run_interrupted' AND json_extract(payload, '$.runId') = ? LIMIT 1`).get(runId, runId) !== undefined;
}

/** How many open notices wait on the user to decide something (attention.ts's `needs_you`), welcomes and ones out of
 * time not counted. */
export function waitingOnYou(db: DatabaseSync, now: number): number {
  const open = db.prepare(`SELECT kind, payload FROM core_notices WHERE kind != 'welcome' AND ${OPEN}
    AND (expires_at IS NULL OR expires_at > ?)`).all(iso(now)) as { kind: string; payload: string }[];
  return open.filter((row) => noticeClass(row.kind, JSON.parse(row.payload) as Record<string, unknown>) === "needs_you").length;
}

/** The keys of the things every reminder made since `since` is about, told or on its way. */
export function remindersToldSince(db: DatabaseSync, since: number): Set<string> {
  const rows = db.prepare(`SELECT DISTINCT key.value AS key FROM core_notices, json_each(core_notices.payload, '$.keys') AS key
    WHERE core_notices.kind = 'reminder' AND core_notices.created_at >= ?`).all(iso(since)) as { key: string }[];
  return new Set(rows.map((row) => row.key));
}

function expire(db: DatabaseSync, now: number): void {
  db.prepare(`UPDATE core_notices SET state = 'expired', updated_at = ?, claimed_by = NULL, claim_until = NULL
    WHERE state IN ('pending', 'claimed') AND expires_at IS NOT NULL AND expires_at <= ?`).run(iso(now), iso(now));
}

/** Hands a notice to `to` until `until`, and records it. Only inside a world transaction. The one way a notice
 * gets a holder, whoever chose it: a device taking it for itself, the home node sending it somewhere (server
 * attention.ts), or the welcome going to the device that saw the user come back. */
export function handNotice(db: DatabaseSync, notice: Pick<Notice, "id" | "kind">, to: string, until: number, now: number): void {
  db.prepare("UPDATE core_notices SET state = 'claimed', claimed_by = ?, claim_until = ?, updated_at = ? WHERE id = ?").run(to, iso(until), iso(now), notice.id);
  appendEvent(db, { kind: "notice.assigned", subject: `notice:${notice.id}`, actor: "system", runId: null, now, payload: { noticeId: notice.id, kind: notice.kind, to } });
}

/** Who holds what the welcome told (`claimed_by`). It is no outlet's name, so no window shows any of it again. */
export const WELCOME_HOLDER = "welcome";

/** The user is back after a while, and the welcome is about to say so. Everything not shown anywhere yet (nobody's,
 * or handed to someone who has not shown it) is told by that welcome, once: it says what was done and how many
 * things wait, and none of them is said one by one afterwards. They stay in the list until dismissed. Only inside
 * a world transaction, next to the welcome. Returns how many there were. */
export function tellInWelcome(db: DatabaseSync, now: number): number {
  expire(db, now);
  // A reminder is not something that waited: still in time, it is told on its own (an event in five minutes must
  // not slip by inside "welcome back"); out of time, it has already lapsed (docs/design/reminders.md §3).
  const waiting = db.prepare("SELECT id, kind FROM core_notices WHERE state IN ('pending', 'claimed') AND kind NOT IN ('welcome', 'reminder') ORDER BY created_at, rowid").all() as { id: string; kind: string }[];
  for (const notice of waiting) {
    db.prepare("UPDATE core_notices SET state = 'presented', claimed_by = ?, claim_until = NULL, updated_at = ? WHERE id = ?").run(WELCOME_HOLDER, iso(now), notice.id);
    appendEvent(db, { kind: "notice.presented", subject: `notice:${notice.id}`, actor: "system", runId: null, now, payload: { noticeId: notice.id, kind: notice.kind, by: WELCOME_HOLDER } });
  }
  return waiting.length;
}

/** The notices not shown anywhere yet, oldest first: nobody's (`pending`), or handed to someone who has not shown
 * it (`claimed`). Unlike `listNotices` it only reads (no expiry pass), so it can be called after every commit
 * without causing one. */
export function undeliveredNotices(world: World, now: number = world.now()): Notice[] {
  return world.db.prepare(`SELECT * FROM core_notices WHERE state IN ('pending', 'claimed') AND (expires_at IS NULL OR expires_at > ?)
    ORDER BY created_at, rowid`).all(iso(now)).map(toNotice);
}

/** Nobody holds it right now: it was never handed to anyone, or whoever got it ran out of time to show it. */
export function isOpen(notice: Pick<Notice, "state" | "claimUntil">, now: number): boolean {
  return notice.state === "pending" || (notice.state === "claimed" && Date.parse(notice.claimUntil!) <= now);
}

/** Undelivered notices, oldest first. When there are more than `limit`, the newest ones: old notices nobody
 * dismissed must not keep a new one from being told. A lapsed claim counts as pending again. */
export function listNotices(world: World, options: {
  states?: NoticeState[]; limit?: number; now?: number; includeNeedsYou?: boolean; hiddenConversations?: readonly string[];
} = {}): Notice[] {
  const now = options.now ?? world.now();
  const states = options.states ?? ["pending", "claimed"];
  for (const state of states) if (!NOTICE_STATES.includes(state)) throw new Error("Unknown notice state");
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 50), 1), 200);
  return world.tx((db) => {
    expire(db, now);
    const scope = `FROM core_notices WHERE state IN (SELECT value FROM json_each(?))
      AND coalesce(json_extract(payload, '$.conversationId'), '') NOT IN (SELECT value FROM json_each(?))`;
    const args = [JSON.stringify(states), JSON.stringify(options.hiddenConversations ?? [])];
    const recent = db.prepare(`SELECT *, rowid AS position ${scope} ORDER BY created_at DESC, rowid DESC LIMIT ?`).all(...args, limit);
    if (options.includeNeedsYou && recent.length === limit) {
      const boundary = recent[limit - 1];
      // Ordinary results and greetings never require a decision. Inspect the remaining candidates using the
      // same classification as delivery, including receipts whose significance depends on the outcome.
      const older = db.prepare(`SELECT * ${scope} AND kind NOT IN ('run_result', 'welcome') AND (created_at, rowid) < (?, ?)
        ORDER BY created_at, rowid`).all(...args, boundary.created_at, boundary.position).map(toNotice);
      return [...older.filter((notice) => notice.class === "needs_you"), ...recent.map(toNotice).reverse()];
    }
    return recent.map(toNotice).reverse();
  });
}

/** Names the one who is to show a notice next, for `ttlMs`; after that it is open again. The home node's attention
 * does the naming (server attention.ts). A device may still name itself: clients from before that did, and the
 * welcome is taken that way. */
export function claimNotice(world: World, id: string, clientId: string, options: { ttlMs?: number; now?: number } = {}): Notice {
  const now = options.now ?? world.now();
  const by = client(clientId);
  return world.tx((db) => {
    expire(db, now);
    const notice = load(db, id);
    if (notice.state !== "claimed" && notice.state !== "pending") throw new NoticeStateError("state");
    if (!isOpen(notice, now) && notice.claimedBy !== by) throw new NoticeStateError("claim");
    const until = now + (options.ttlMs ?? 30_000);
    // Holding on to it a little longer is not news; a new holder is, and so is being handed it again after the
    // time to show it ran out.
    if (notice.state === "claimed" && notice.claimedBy === by && !isOpen(notice, now)) db.prepare("UPDATE core_notices SET claim_until = ?, updated_at = ? WHERE id = ?").run(iso(until), iso(now), id);
    else handNotice(db, notice, by, until, now);
    return load(db, id);
  });
}

/** Its holder ran out of time without showing it: it is nobody's again. Returns who that was; null when there is
 * nothing to take back (it is still held, or it was shown after all). Not an event: the next handing over is. */
export function releaseNotice(world: World, id: string, options: { now?: number } = {}): string | null {
  const now = options.now ?? world.now();
  return world.tx((db) => {
    const notice = load(db, id);
    if (notice.state !== "claimed" || !isOpen(notice, now)) return null;
    db.prepare("UPDATE core_notices SET state = 'pending', claimed_by = NULL, claim_until = NULL, updated_at = ? WHERE id = ?").run(iso(now), id);
    return notice.claimedBy;
  });
}

/** The device began playing or displaying it. Never replayed after this,
 * even if playback is then interrupted.
 */
export function presentNotice(world: World, id: string, clientId: string, options: { now?: number } = {}): Notice {
  const now = options.now ?? world.now();
  const by = client(clientId);
  return world.tx((db) => {
    const notice = load(db, id);
    if (notice.state === "presented" || notice.state === "acknowledged") return notice;
    if (notice.state !== "claimed") throw new NoticeStateError("state");
    if (notice.claimedBy !== by) throw new NoticeStateError("claim");
    db.prepare("UPDATE core_notices SET state = 'presented', claim_until = NULL, updated_at = ? WHERE id = ?").run(iso(now), id);
    appendEvent(db, { kind: "notice.presented", subject: `notice:${id}`, actor: "system", runId: null, now, payload: { noticeId: id, kind: notice.kind, by } });
    return load(db, id);
  });
}

/** The user dismissed or opened it. Allowed from any undelivered state. It is recorded as an event: devices redraw
 * when something happens, so without one the notice would stay on every screen, the one it was dismissed on too. */
export function acknowledgeNotice(world: World, id: string, options: { now?: number } = {}): Notice {
  const now = options.now ?? world.now();
  return world.tx((db) => {
    const notice = load(db, id);
    if (notice.state === "acknowledged") return notice;
    if (notice.state === "expired") throw new NoticeStateError("state");
    db.prepare("UPDATE core_notices SET state = 'acknowledged', claimed_by = NULL, claim_until = NULL, updated_at = ? WHERE id = ?").run(iso(now), id);
    if (notice.kind === "run_result" && notice.payload.delivery === "inbox") recountWelcomes(db, [notice.createdAt]);
    appendEvent(db, { kind: "notice.acknowledged", subject: `notice:${id}`, actor: "user", runId: null, now, payload: { noticeId: id, kind: notice.kind } });
    return load(db, id);
  });
}
