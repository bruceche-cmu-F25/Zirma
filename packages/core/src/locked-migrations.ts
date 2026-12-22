/** Migrations whose `apply` is locked: migrations.lock.json holds a fingerprint of each one's source text
 * (server migration-lock.ts), so not a character of these functions may change, not even a comment. What they call,
 * they call by name, from where those names live now. */
import type { DatabaseSync } from "node:sqlite";
import { awayChanges, awayResults } from "./away.ts";
import { resultDestination, retirePreviousEditions } from "./result-delivery.ts";
import type { AwayDigest } from "@zirma/protocol";

/** core:20: results told before they had a place say where they go now. */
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
