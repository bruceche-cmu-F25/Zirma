import { defineOp, enqueueOutbound, listOutbound, localeOf, recordDomainEvent, Type, userLocale, type Delivered, type ModuleServices, type Outbound, type World } from "@zirma/module-kit";
import { changeGmailLabel, MailLabelError } from "./labels.ts";

interface ArchiveInput { account: string; id: string }

/** The archives still on their way to Gmail. */
const pendingArchives = (world: World): Outbound[] => listOutbound(world, { module: "mail", action: "archive", states: ["queued", "sending"] });

/** The messages as the inbox shows them: one whose archive is still on its way to Gmail is out of the inbox at once
 * (`visible_inbox`), while Gmail's last known membership is kept, so a failed delivery puts it back even if the next
 * inbox refresh is offline. `sql` goes where a table would; `pending` is its one parameter, first in the statement. */
export function visibleMail(world: World): { sql: string; pending: string } {
  const keys = pendingArchives(world).map((outbound) => { const { account, id } = outbound.payload as ArchiveInput; return [account, id]; });
  return {
    sql: `(SELECT m.*, (m.in_inbox = 1 AND NOT EXISTS (SELECT 1 FROM json_each(?) AS p
      WHERE json_extract(p.value, '$[0]') = m.account AND json_extract(p.value, '$[1]') = m.id)) AS visible_inbox FROM mail_messages AS m)`,
    pending: JSON.stringify(keys),
  };
}

export const archiveOp = defineOp({
  name: "mail.archive",
  input: Type.Object({
    account: Type.String({ minLength: 1, maxLength: 320 }),
    id: Type.String({ minLength: 1, maxLength: 64 }),
  }),
  run(world, { account, id }) {
    return world.tx((db) => {
      const row = db.prepare(`SELECT m.in_inbox, m.subject, s.can_read, s.can_modify FROM mail_messages AS m
        LEFT JOIN mail_sources AS s ON s.account = m.account WHERE m.account = ? AND m.id = ?`).get(account, id);
      if (!row) throw new MailLabelError("missing", "This message is no longer in Zirma Mail");
      if (!row.can_read || !row.can_modify) throw new MailLabelError("permission", "Enable Gmail star and archive sync for this account in Settings");
      const pending = pendingArchives(world).find((outbound) => { const given = outbound.payload as ArchiveInput; return given.account === account && given.id === id; });
      if (pending) return { queued: pending.id };
      if (!row.in_inbox) return { queued: null };
      const subject = (row.subject as string) || id;
      const preview = userLocale(world) === "zh" ? `在 Gmail 中归档「${subject}」` : `Archive “${subject}” in Gmail`;
      const outbound = enqueueOutbound(world, { module: "mail", action: "archive", payload: { account, id }, preview, idempotent: true, quiet: true });
      recordDomainEvent(world, { kind: "mail.archive", subject: `mail:${account}`, payload: { id } });
      return { queued: outbound.id };
    });
  },
});

export async function deliverArchive(world: World, outbound: Outbound, services: ModuleServices, signal?: AbortSignal): Promise<Delivered> {
  const { account, id } = outbound.payload as ArchiveInput;
  const outcome = await changeGmailLabel(services, account, id, "INBOX", false, localeOf(world.db), signal);
  if (outcome.state === "done") {
    world.tx((db) => db.prepare("UPDATE mail_messages SET in_inbox = 0, labels_checked_at = 0 WHERE account = ? AND id = ?").run(account, id));
  }
  return outcome;
}
