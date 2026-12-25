import type { CoreEvent } from "@zirma/protocol";
import { t, type Key } from "../i18n/index.ts";

const FIELD: Record<string, Key> = {
  title: "field.title", due: "field.due", startDate: "field.startDate", plannedOn: "field.plannedOn", url: "field.url",
  status: "field.status", done: "field.done", area: "field.area",
};

/** A receipt about what Zirma knows of the user (docs/design/memory.md 4.3): a fact written from what they said,
 * a fact read elsewhere that waits for their yes, a fact forgotten on their asking. Each is drawn as a line that can
 * be answered or taken back (KeptReceipt.tsx). */
export type MemoryReceipt =
  | { how: "noted" | "forgot"; fact: string; page: string; entry: string | null }
  | { how: "asked"; fact: string; page: string; suggestion: string; from: string };

export function memoryReceipt(event: CoreEvent): MemoryReceipt | null {
  const { fact, page } = event.payload;
  if (typeof fact !== "string" || !fact || typeof page !== "string") return null;
  const entry = typeof event.payload.entry === "string" ? event.payload.entry : null;
  if (event.kind === "note.remembered") return { how: "noted", fact, page, entry };
  if (event.kind === "note.forgotten") return { how: "forgot", fact, page, entry };
  if (event.kind === "note.suggested" && event.payload.kind === "remember" && typeof event.payload.id === "string") {
    return { how: "asked", fact, page, suggestion: event.payload.id, from: typeof event.payload.from === "string" ? event.payload.from : "" };
  }
  return null;
}

/** The page's own record of a write ("edited", "created", "kept") says nothing more than the line about the fact
 * that was written: one write, one line. */
const WRITE = new Set(["note.edited", "note.created", "note.kept"]);

/** What became of a proposal while the turn ran (an older one withdrawn, one taken over by a new version) is the
 * proposals' bookkeeping: the turn's line is the one about what it proposed. Nor is the list of goals read again work. */
const BOOKKEEPING = (kind: string) => (kind.startsWith("proposal.") && kind !== "proposal.opened") || kind === "goal.indexed";

/** What a goal is for, kept in its own file (modules/goals purpose.ts): one line, not also one for the goal changed and
 * one for its file. */
const wordedFor = (events: readonly CoreEvent[]) => new Set(events.flatMap((event) => (event.kind === "goal.worded" ? [`goal.updated ${event.subject}`, `note.edited ${event.payload.page}`] : [])));

/** A run's receipts as they are listed: without the records that a line about a fact already stands for, and without
 * the proposals' bookkeeping. */
export function listedReceipts(events: readonly CoreEvent[]): CoreEvent[] {
  const pages = new Set(events.map((event) => memoryReceipt(event)?.page).filter(Boolean));
  const worded = wordedFor(events);
  return events.filter((event) => !BOOKKEEPING(event.kind) && !worded.has(`${event.kind} ${event.kind === "note.edited" ? event.payload.page : event.subject}`) && !(WRITE.has(event.kind) && pages.has(String(event.payload.page))));
}

/** One line per receipt, from what was recorded, not from the model's words. */
export function describeReceipt(event: CoreEvent): string {
  const title = typeof event.payload.title === "string" ? event.payload.title : "";
  switch (event.kind) {
    case "todo.added": return t("rcpt.added", { title });
    case "todo.suggested": return t("rcpt.suggested", { title });
    case "todo.completed": return t("rcpt.completed", { title });
    case "todo.deleted": return t("rcpt.deleted", { title });
    case "todo.updated": {
      const changes = Object.keys((event.payload.changes as Record<string, unknown> | undefined) ?? {});
      const fields = [...new Set(changes.map((field) => FIELD[field]).filter(Boolean))].map((key) => t(key));
      return fields.length ? t("rcpt.updatedFields", { title, fields: fields.join(t("list.sep")) }) : t("rcpt.updated", { title });
    }
    case "automation.created": return t("rcpt.auto.made", { name: String(event.payload.name ?? "") });
    case "automation.updated": return t("rcpt.auto.changed");
    case "automation.toggled": return t(event.payload.enabled ? "rcpt.auto.on" : "rcpt.auto.off");
    case "link.saved": return t("rcpt.link.saved", { title });
    case "link.pinned": return t("rcpt.link.pinned", { title });
    case "link.changed": return t("rcpt.link.changed", { title });
    case "link.removed": return t("rcpt.link.removed", { title });
    case "link.topic_added": return t("rcpt.link.topic", { title: String(event.payload.name ?? "") });
    case "todo.imported": return t("rcpt.imported", { n: Number(event.payload.imported) });
    // A quiet one waits where its module shows it (a draft under its turn, a change in its page), not in the inbox.
    case "proposal.opened": return t(event.payload.quiet ? "rcpt.proposedHere" : "rcpt.proposed", { title });
    case "note.remembered": case "note.forgotten": case "note.suggested": {
      const memory = memoryReceipt(event);
      if (!memory) return event.kind;
      return t(memory.how === "noted" ? "mem.noted" : memory.how === "forgot" ? "mem.forgot" : "mem.ask") + memory.fact;
    }
    // A page of the notes, by its name (the last part of its path).
    case "note.created": return t("rcpt.note.created", { title: String(event.payload.page ?? "").split("/").pop() ?? "" });
    case "note.edited": return t("rcpt.note.edited", { title: String(event.payload.page ?? "").split("/").pop() ?? "" });
    case "goal.worded": return t("rcpt.goal.worded", { sentence: String(event.payload.sentence ?? "") });
    case "goal.found": {
      const n = Array.isArray(event.payload.items) ? event.payload.items.length : 0;
      return n ? t("rcpt.goal.found", { n }) : t("rcpt.goal.none");
    }
    case "part.put": return t("rcpt.goal.put");
    case "file.changed": return t(event.payload.created ? "rcpt.fileNew" : "rcpt.file", { path: String(event.payload.path), added: Number(event.payload.added) || 0, removed: Number(event.payload.removed) || 0 });
    default: return event.kind;
  }
}

/** What a failed run's error code means, in the user's words. */
export function errorText(code: string | undefined): string {
  const key = `err.${code ?? ""}` as Key;
  return code && ["engine_failed", "engine_unavailable", "sign_in_expired", "timeout", "unknown_profile", "lease_lost", "engine_crashed", "rate_limited", "fast_unavailable"].includes(code) ? t(key) : "";
}
