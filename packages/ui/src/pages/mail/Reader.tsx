/** One message, open: its text, what was answered, and the reply being made under it. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { MailDetail, MailMessage, MailSent, SendInput } from "@zirma/module-mail/types";
import { useClient } from "../../client.tsx";
import { ApiError } from "../../api.ts";
import { Linked, OutLink } from "../../markdown/Linked.tsx";
import type { PageLine } from "../../shell/about.ts";
import { intlLocale, t } from "../../i18n/index.ts";
import { openSettings } from "../../shell/settingsTab.ts";
import { DraftCard, SentCard, Writing } from "./DraftCard.tsx";
import { messageKey, replySubject, short, type Acts, type Draft } from "./model.ts";
import { trimMail } from "./trim.ts";
import { ArchiveButton, FavoriteButton, MailBack, WatchButton, type ArchiveProps, type FavoriteProps, type WatchProps } from "./parts.tsx";
import { useTell } from "../../shell/Tell.tsx";
import { useProblem } from "../../shell/Problem.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { query } from "../../reads.ts";
import { useRead } from "../../useRead.ts";
interface ReaderProps {
  message: MailMessage;
  draft: Draft | undefined;
  writing: boolean;
  sent: MailSent[];
  canSend: boolean;
  favorite: FavoriteProps;
  archive: ArchiveProps;
  /** Whether new mail from this sender is told (Settings → Reminders), and how to change that. */
  watch: WatchProps;
  line: PageLine;
  acts: Acts;
  /** The draft has just come from Zirma, and has not been written out yet. */
  written: boolean;
  onWritten(): void;
  /** Asks Zirma for a reply to this mail; `words` is what it should say, if the user gave any. */
  onDraft(words?: string): Promise<void>;
  /** Starts the user's own reply, empty or from a failed send. */
  onOwn(retry?: SendInput): void;
  onBack(): void;
}

/** The mail's words, links by their words, with the earlier mail it quotes and the signature folded until asked for. */
function MailText({ text, subject }: { text: string; subject: string }) {
  const trimmed = useMemo(() => trimMail(text, subject), [text, subject]);
  const [open, setOpen] = useState(false);
  if (!trimmed) return <div className="mail-body"><Linked text={text} worded /></div>;
  return (
    <>
      <div className="mail-body"><Linked text={trimmed.shown} worded /></div>
      <button type="button" className="mail-trimmed" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t("mail.trimmed.hide") : trimmed.kind === "quote" ? t("mail.trimmed.quote") : t("mail.trimmed.signature")}
      </button>
      {open && <div className="mail-body mail-body-rest"><Linked text={trimmed.rest} worded /></div>}
    </>
  );
}

export function Reader({ message, draft, writing, sent, canSend, favorite, archive, watch, line, acts, written, onWritten, onDraft, onOwn, onBack }: ReaderProps) {
  const api = useClient();
  const tell = useTell();
  // The message as Zirma Mail has it, read again as the mail changes (reads.md). `gone`: the home node read the account
  // and the message is not in it. A read that failed on the way is not that: it is said as a failure, with Retry
  // (errors.md §4.4).
  const read = useRead(query<MailDetail>("mail.message", { id: message.id, account: message.account }));
  const detail = read.data;
  const gone = !detail && read.failed instanceof ApiError && read.failed.code === "missing";
  const [error, setError] = useProblem();
  // Marked read once, when it is seen: a read again before the mark is in still says unread.
  const key = messageKey(message);
  const marked = useRef<string | null>(null);
  useEffect(() => {
    if (!detail?.unread || marked.current === key) return;
    const markRead = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", markRead);
      marked.current = key;
      void api.op("mail.mark_read", { account: detail.account, id: detail.id }).catch((reason: Error) => { marked.current = null; setError(reason); });
    };
    document.addEventListener("visibilitychange", markRead);
    markRead();
    return () => document.removeEventListener("visibilitychange", markRead);
  }, [detail, key]);
  const replyKey = `mail:reply:${key}`;
  const start = (words?: string) => { setError(null); return onDraft(words).catch((reason: Error) => { setError(reason); throw reason; }); };
  const inLine = () => line.attach(line.about === replyKey ? null : {
    key: replyKey, label: t("mail.reply.about", { who: short(message.from, 24) }), placeholder: t("mail.reply.placeholder"),
    chips: [t("mail.chip.yes"), t("mail.chip.no"), t("mail.chip.thanks")],
    send: (words) => start(words),
  });
  return (
    <article className="mail-read" aria-label={message.subject}>
      <MailBack onBack={onBack} />
      <h2>{message.subject}</h2>
      <p className="mail-from"><b>{message.from}</b>{message.from !== message.fromEmail && <span className="quiet"> &lt;{message.fromEmail}&gt;</span>}</p>
      <p className="quiet small">
        {new Date(message.receivedAt).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" })}
        {detail?.to && ` · ${t("mail.to")} ${detail.to}`}
      </p>
      <div className="mail-message-actions">
        <FavoriteButton {...favorite} />
        <ArchiveButton {...archive} />
        <WatchButton {...watch} />
        {message.localSaved && !message.starred && favorite.canModify &&
          <button type="button" className="ghost small" disabled={favorite.pending} onClick={() => favorite.onChange(message, true)}>{t("mail.favorite.sync")}</button>}
        {!favorite.canModify && <a className="small" href="#p=core.settings" onClick={(event) => { event.preventDefault(); openSettings("accounts"); }}>{t("mail.favorite.enable")}</a>}
      </div>
      {!detail && !read.failed && <p className="quiet">{t("mail.loading")}</p>}
      {gone && <p className="quiet">{t("mail.gone")}</p>}
      {!detail && !gone && !!read.failed && <ReadFailed error={read.failed} retry={read.again} />}
      {detail && (
        <>
          <MailText key={key} text={detail.body || detail.snippet} subject={message.subject} />
          {detail.attachments.length > 0 && <p className="quiet small">{t("mail.attachments", { names: detail.attachments.join(", ") })}</p>}
          {detail.bodyIncomplete && <p className="quiet small">{t("mail.incomplete")}</p>}
        </>
      )}
      {sent.map((one) => <SentCard key={one.id} sent={one} onAgain={!draft && canSend && one.retry ? () => onOwn(one.retry) : undefined} />)}
      {draft ? <DraftCard key={draft.key} heading={draft.kind === "own" && draft.input.subject !== replySubject(message)} draft={draft} acts={acts} changing={line.about === `mail:change:${draft.key}`} written={written} onWritten={onWritten} />
        : writing ? <Writing to={message.fromEmail} />
        : (
          <div className="mail-reply">
            <div className="inbox-actions">
              {/* Once answered, another reply is possible but no longer the thing to do. */}
              <button type="button" className={sent.some((one) => one.state === "done") ? "ghost" : undefined} onClick={() => { void start().catch((error: unknown) => tell.failed(error)); }}>{t("mail.reply.draft")}</button>
              <button type="button" className="ghost" aria-pressed={line.about === replyKey} onClick={inLine}>{t("mail.reply.line")}</button>
              {canSend && <button type="button" className="ghost" onClick={() => onOwn()}>{t("mail.reply.own")}</button>}
            </div>
            {!canSend && <p className="quiet small"><a href="#p=core.settings">{t("mail.nosend")}</a></p>}
            {error && <p className="problem small" role="alert">{error}</p>}
          </div>
        )}
      <p><OutLink href={message.link}>{t("mail.open")}</OutLink></p>
    </article>
  );
}
