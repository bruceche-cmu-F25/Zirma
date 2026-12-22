/** Where a finished run's result goes. The notices themselves are made and closed in notices.ts. */
import type { DatabaseSync } from "node:sqlite";
import { RUN_WORK_SQL } from "./events.ts";
import { retireNotices } from "./notices.ts";
import type { AutomationTemplate } from "@zirma/protocol";

/** `goal` is no longer read; it stays because a locked migration (migrateResultDelivery, core:20's apply) passes it. */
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

/** For an automation that keeps only its latest result (`keep: latest`, like the morning brief): one successful
 * edition in the Inbox. Its name and arguments stay because a locked migration (core:20's apply) calls it by them;
 * the rules are retireNotices'. */
export function retirePreviousEditions(db: DatabaseSync, automationId: string, latestRunId: string, updateWelcomes = true): void {
  retireNotices(db, { editionsOf: automationId, status: "completed", except: latestRunId }, { recaps: updateWelcomes });
}
