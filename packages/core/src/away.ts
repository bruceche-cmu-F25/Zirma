/** What the welcome tells about the time the user was away (docs/design/core-state-rules.md §3.2): what Zirma finished,
 * and what it changed. Only reads: the welcome's notice is written by presence.ts, and kept up to date by notices.ts
 * when a result it counted closes. */
import type { DatabaseSync } from "node:sqlite";
import { TEMPLATE_TEXT } from "./automation-templates.ts";
import { localeOf } from "./settings.ts";
import { ASSISTANT_ACTOR, type AutomationTemplate, type AwayDigest } from "@zirma/protocol";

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
