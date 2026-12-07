import type { DatabaseSync } from "node:sqlite";
import { TEMPLATE_TEXT, type AutomationTemplate } from "./automation-templates.ts";
import type { AwayDigest } from "./presence.ts";
import { localeOf } from "./settings.ts";
import { RUN_WORK_SQL } from "./events.ts";
import { ASSISTANT_ACTOR } from "./actor.ts";

/** `goal` is no longer read; it stays because a locked migration (migrateResultDelivery, core:28's apply) passes it. */
type DeliveryRun = { id: string; goal?: string; automationId: string | null };
/** Where a finished run's result goes, and how it is drawn and kept (its options). Only an automation's result is told:
 * a conversation's is an unread reply, shown beside the conversation and in Today (docs/design/status-and-speech.md). */
export function resultDestination(db: DatabaseSync, run: DeliveryRun, status: string): { delivery: "inbox"; template?: AutomationTemplate; layout?: "sections"; keep?: "latest" } | null {
  if (!run.automationId) return null;
  const rule = db.prepare("SELECT * FROM core_automations WHERE id = ?").get(run.automationId);
  const template = rule?.template as AutomationTemplate | undefined;
  // Columns a world at an older migration does not have yet read as their defaults.
  const options = { layout: rule?.layout ?? "text", keep: rule?.keep ?? (template === "brief" ? "latest" : "all"), notify: rule?.notify ?? (template === "mail_todos" ? "changes" : "always") };
  // "Only when there is something": a run that changed nothing and proposed nothing stays quiet.
  if (options.notify === "changes" && status === "completed" &&
      !db.prepare(`SELECT 1 FROM core_events WHERE run_id = ? AND ${RUN_WORK_SQL} LIMIT 1`).get(run.id)) return null;
  return {
    delivery: "inbox", ...(template ? { template } : {}),
    ...(options.layout === "sections" ? { layout: "sections" as const } : {}), ...(options.keep === "latest" ? { keep: "latest" as const } : {}),
  };
}

/** Whether conversations have their unread reply here. Not yet while core:20's upgrade runs: it calls the summaries
 * below before core:21 adds the column, and a locked migration cannot be changed to say so. */
const hasUnreadReply = (db: DatabaseSync) => db.prepare("SELECT 1 FROM pragma_table_info('core_conversations') WHERE name = 'unread_reply_id'").get() !== undefined;

/** What Zirma finished while the user was away: interrupted runs, results it told (an automation's), and
 * conversations whose reply the user has not read yet. */
export function awayResults(db: DatabaseSync, since: string, until: string): AwayDigest["runs"] {
  const rows = db.prepare(`SELECT r.id, r.conversation_id, r.updated_at, r.state, r.goal, c.project_id,
      a.name, a.template, json_extract(n.payload, '$.goal') AS notice_goal
    FROM core_runs r JOIN core_conversations c ON c.id = r.conversation_id
    LEFT JOIN core_automations a ON a.id = r.automation_id
    LEFT JOIN core_notices n ON n.kind = 'run_result' AND json_extract(n.payload, '$.runId') = r.id
      AND json_extract(n.payload, '$.delivery') = 'inbox' AND n.state IN ('pending','claimed','presented')
    WHERE r.updated_at > ? AND r.updated_at <= ? AND (r.state = 'interrupted' OR (n.id IS NOT NULL AND r.state IN ('completed','failed'))
      ${hasUnreadReply(db) ? "OR (r.state = 'completed' AND c.unread_reply_id = r.id)" : ""})
    ORDER BY r.updated_at, r.rowid`).all(since, until);
  const completed = rows.filter((row) => row.state === "completed");
  const recent = completed.filter((row) => !row.project_id).slice(-3);
  const locale = localeOf(db);
  const results = recent.map((row) => ({
    runId: String(row.id), conversationId: String(row.conversation_id), at: String(row.updated_at),
    name: (row.name as string | null) ?? (row.template ? TEMPLATE_TEXT[row.template as AutomationTemplate][locale].name : null),
  }));
  return {
    completed: completed.length, failed: rows.filter((row) => row.state === "failed").length,
    interrupted: rows.filter((row) => row.state === "interrupted").length,
    goals: recent.map((row, i) => results[i].name ?? String(row.notice_goal ?? row.goal).slice(0, 80)), results,
  };
}

/** For an automation that keeps only its latest result (`keep: latest`, like the morning brief): one successful
 * edition in the Inbox. Failed editions leave the last good one available.
 * A return summary covers a time interval; refresh affected summaries so an old link cannot restore a retired edition. */
export function retirePreviousEditions(db: DatabaseSync, automationId: string, latestRunId: string, updateWelcomes = true): void {
  const retired = db.prepare(`UPDATE core_notices SET payload = json_set(payload, '$.delivery', 'history'),
      state = CASE WHEN state IN ('pending','claimed','presented') THEN 'expired' ELSE state END,
      claimed_by = NULL, claim_until = NULL
    WHERE kind = 'run_result' AND json_extract(payload, '$.automationId') = ? AND json_extract(payload, '$.delivery') = 'inbox'
      AND json_extract(payload, '$.status') = 'completed'
      AND json_extract(payload, '$.runId') != ? RETURNING created_at`).all(automationId, latestRunId);
  if (retired.length && updateWelcomes) refreshResultRecaps(db, retired.map((row) => String(row.created_at)));
}

/** For an automation that has failed several firings in a row: the notice that says so takes the place of the
 * earlier failures', so the Inbox holds one. */
export function retireFailedEditions(db: DatabaseSync, automationId: string, latestRunId: string): void {
  const retired = db.prepare(`UPDATE core_notices SET payload = json_set(payload, '$.delivery', 'history'),
      state = CASE WHEN state IN ('pending','claimed','presented') THEN 'expired' ELSE state END,
      claimed_by = NULL, claim_until = NULL
    WHERE kind = 'run_result' AND json_extract(payload, '$.automationId') = ? AND json_extract(payload, '$.delivery') = 'inbox'
      AND json_extract(payload, '$.status') = 'failed'
      AND json_extract(payload, '$.runId') != ? RETURNING created_at`).all(automationId, latestRunId);
  if (retired.length) refreshResultRecaps(db, retired.map((row) => String(row.created_at)));
}

export function refreshResultRecaps(db: DatabaseSync, times: string[]): void {
  const recaps = db.prepare(`SELECT id, created_at, json_extract(payload, '$.since') AS since FROM core_notices
    WHERE kind = 'welcome' AND state IN ('pending','claimed','presented')
      AND EXISTS (SELECT 1 FROM json_each(?) WHERE value > json_extract(payload, '$.since') AND value <= created_at)`).all(JSON.stringify(times));
  const update = db.prepare("UPDATE core_notices SET payload = json_set(payload, '$.runs', json(?)) WHERE id = ?");
  for (const row of recaps) update.run(JSON.stringify(awayResults(db, String(row.since), String(row.created_at))), row.id);
}

export function migrateResultDelivery(db: DatabaseSync): void {
  // Dismissed results from before the oldest visible recap (or last presence) are already
  // history. Reclassify only open notifications and results a return can still summarize.
  const cutoff = db.prepare(`SELECT min(at) AS at FROM (
    SELECT active_at AS at FROM core_presence UNION ALL
    SELECT json_extract(payload, '$.since') FROM core_notices WHERE kind = 'welcome' AND state IN ('pending','claimed','presented')
  )`).get()?.at;
  const rows = db.prepare(`SELECT n.id, r.id AS runId, r.automation_id, r.goal, json_extract(n.payload, '$.status') AS status
    FROM core_notices n JOIN core_runs r ON r.id = json_extract(n.payload, '$.runId') WHERE n.kind = 'run_result' AND (n.state IN ('pending','claimed','presented') OR n.created_at >= ?)`).all(cutoff ?? '9999');
  const mark = db.prepare("UPDATE core_notices SET payload = json_patch(payload, ?) WHERE id = ?");
  const expire = db.prepare("UPDATE core_notices SET state = 'expired', claimed_by = NULL, claim_until = NULL WHERE id = ? AND state IN ('pending','claimed','presented')");
  for (const row of rows) {
    const destination = resultDestination(db, { id: String(row.runId), goal: String(row.goal), automationId: row.automation_id as string | null }, String(row.status));
    if (destination) mark.run(JSON.stringify(destination), row.id);
    else expire.run(row.id);
  }
  const briefs = db.prepare("SELECT id FROM core_automations WHERE template = 'brief'").all();
  for (const brief of briefs) {
    const latest = db.prepare("SELECT id FROM core_runs WHERE automation_id = ? AND state = 'completed' ORDER BY updated_at DESC, rowid DESC LIMIT 1").get(brief.id);
    if (latest) retirePreviousEditions(db, String(brief.id), String(latest.id), false);
  }
  const welcomes = db.prepare("SELECT id, payload, created_at, event_seq FROM core_notices WHERE kind = 'welcome' AND state IN ('pending','claimed','presented')").all();
  // Only the upgrade reconstructs sequence cursors from timestamps. Keep the lookup cheap
  // even for a long history without adding a permanent index to every event write.
  if (welcomes.length) db.exec("CREATE INDEX core_delivery_upgrade_events_at ON core_events(at)");
  for (const row of welcomes) {
    const digest = JSON.parse(String(row.payload)) as AwayDigest;
    if (typeof digest.since !== "string") continue;
    const before = db.prepare("SELECT seq FROM core_events WHERE at <= ? ORDER BY at DESC, seq DESC LIMIT 1").get(digest.since);
    const changes = awayChanges(db, Number(before?.seq ?? 0), Number(row.event_seq));
    const runs = awayResults(db, digest.since, String(row.created_at));
    db.prepare("UPDATE core_notices SET payload = ? WHERE id = ?").run(JSON.stringify({ ...digest, runs, changes }), row.id);
  }
  if (welcomes.length) db.exec("DROP INDEX core_delivery_upgrade_events_at");
}

export function awayChanges(db: DatabaseSync, sinceSeq: number, untilSeq: number): Record<string, number> {
  const changes: Record<string, number> = {};
  const rows = db.prepare(`SELECT e.kind, sum(coalesce(json_extract(e.payload, '$.count'), 1)) AS n FROM core_events e
    WHERE e.seq > ? AND e.seq <= ? AND e.kind NOT LIKE 'run.%' AND e.kind NOT LIKE 'presence.%' AND e.kind NOT LIKE 'notice.%'
      AND e.actor IN (?, 'system') AND (e.run_id IS NULL OR EXISTS (
        SELECT 1 FROM core_notices n WHERE n.kind = 'run_result' AND json_extract(n.payload, '$.runId') = e.run_id
          AND json_extract(n.payload, '$.delivery') = 'inbox' AND n.state IN ('pending','claimed','presented'))
        ${hasUnreadReply(db) ? "OR EXISTS (SELECT 1 FROM core_runs r JOIN core_conversations c ON c.id = r.conversation_id WHERE r.id = e.run_id AND c.unread_reply_id = r.id)" : ""})
    GROUP BY e.kind`).all(sinceSeq, untilSeq, ASSISTANT_ACTOR);
  for (const row of rows) {
    const module = String(row.kind).split(".")[0];
    changes[module] = (changes[module] ?? 0) + Number(row.n);
  }
  return changes;
}
