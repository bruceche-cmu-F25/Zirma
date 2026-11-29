/** The small controls of the mail page: a row in the list, and the buttons on a message. */
import type { ReactNode } from "react";
import type { MailMessage } from "@zirma/module-mail/types";
import { Icon } from "../../shell/icons.tsx";
import { Select } from "../../shell/Select.tsx";
import { useRowSwipe } from "../../swipe.ts";
import { t, type Key } from "../../i18n/index.ts";
import { isFavorite } from "./model.ts";
/** Size the trigger to its current label. The menu displays all choices and counts. */
export function PhoneMailSelect<T extends string>({ label, options, value, onChange, count }: {
  label: string; options: Array<[T, Key]>; value: T; onChange(value: T): void; count?(value: T): number;
}) {
  const selected = options.find(([id]) => id === value)!;
  return <span className="mail-phone-select">
    <span aria-hidden="true">{t(value === "all" ? "common.all" : selected[1])}</span><Icon name="down" />
    <Select cover label={label} value={value} onChange={(next) => onChange(next as T)}
      options={options.map(([id, key]) => ({ value: id, label: count ? `${t(key)} · ${count(id)}` : t(key) }))} />
  </span>;
}


export interface FavoriteProps {
  message: MailMessage;
  canModify: boolean;
  pending: boolean;
  onChange(message: MailMessage, starred: boolean): void;
}

/** A read-only Gmail star can be seen here; changing it needs the account's star-sync permission. */
export function FavoriteButton({ message, canModify, pending, onChange, compact = false }: FavoriteProps & { compact?: boolean }) {
  const active = isFavorite(message);
  const locked = message.starred && !canModify;
  const label = locked ? t("mail.favorite.gmailOn")
    : active ? t(message.starred ? "mail.favorite.removeGmail" : "mail.favorite.removeLocal")
    : t(canModify ? "mail.favorite.addGmail" : "mail.favorite.addLocal");
  const title = compact ? `${label} · ${message.subject}` : label;
  return <button type="button" className={`mail-message-action${compact ? " compact" : ""}`} aria-pressed={active}
    disabled={pending || locked} title={title} aria-label={title} onClick={() => onChange(message, !active)}>
    <Icon name="star" />{!compact && label}
  </button>;
}

export interface ArchiveProps {
  message: MailMessage;
  canModify: boolean;
  pending: boolean;
  onArchive(message: MailMessage): unknown;
}

/** A message in the list. On a phone a finger swipes it leftwards to archive it (swipe.ts); where an archived
 * message stays in view (Favorites, Important) it slides back once archived, without its archive button. */
export function MailEntry({ swipe, leaves, onArchive, children }: { swipe: boolean; leaves: boolean; onArchive(): Promise<boolean>; children: ReactNode }) {
  const row = useRowSwipe(swipe, async () => { if (!(await onArchive()) || !leaves) row.reset(); });
  return (
    <li className="mail-list-entry" data-swipe={swipe || undefined} data-armed={row.armed || undefined} data-gone={row.gone || undefined} {...(swipe ? row.handlers : {})}>
      {swipe && <span className="mail-swipe-under" data-k="green" aria-hidden="true"><Icon name="archive" />{t("mail.archive")}</span>}
      <div className="mail-list-face" data-dragging={row.dragging || undefined} style={row.offset ? { transform: `translateX(${row.offset}px)` } : undefined}>{children}</div>
    </li>
  );
}

export function ArchiveButton({ message, canModify, pending, onArchive, compact = false }: ArchiveProps & { compact?: boolean }) {
  if (message.inInbox === false) return null;
  const label = t("mail.archive");
  const hint = canModify ? label : t("mail.favorite.enable");
  const title = compact ? `${hint} · ${message.subject}` : hint;
  return <button type="button" className={`mail-message-action${compact ? " compact" : ""}`}
    disabled={!canModify || pending} title={title} aria-label={compact ? `${label} · ${message.subject}` : label}
    onClick={() => onArchive(message)}>
    <Icon name="archive" />{!compact && label}
  </button>;
}


export function MailBack({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" className="mail-back small" onClick={onBack}>
      <Icon name="back" />{t("mail.back")}
    </button>
  );
}

export interface WatchProps { watching: boolean; pending: boolean; onChange(on: boolean): void }

/** "Remind me when they write": the sender joins the reminders' list (docs/design/reminders.md §5). */
export function WatchButton({ watching, pending, onChange }: WatchProps) {
  return watching
    ? <button type="button" className="ghost small mail-watch" aria-pressed="true" disabled={pending} title={t("rem.mail.unwatch")} onClick={() => onChange(false)}><Icon name="check" />{t("rem.mail.watching")}</button>
    : <button type="button" className="ghost small mail-watch" aria-pressed="false" disabled={pending} onClick={() => onChange(true)}>{t("rem.mail.watch")}</button>;
}
