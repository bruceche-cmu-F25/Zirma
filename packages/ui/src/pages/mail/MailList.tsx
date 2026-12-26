/** The list beside the reader: the messages of a place, or the drafts. */
import type { MailMessage } from "@zirma/module-mail/types";
import { getAssistant, t } from "../../i18n/index.ts";
import { messageKey, when } from "./model.ts";
import { ArchiveButton, FavoriteButton, MailEntry } from "./parts.tsx";
import type { Drafts } from "./useDrafts.ts";
import type { MailView } from "./useMailView.ts";
import type { MessageActions } from "./useMessageActions.ts";

type Picking = Pick<MailView, "picked" | "pick">;

export function MessageRows({ view, drafts, replied, actions, phone }: {
  view: Picking & Pick<MailView, "shown" | "filter" | "tags">; drafts: Pick<Drafts, "answering">;
  /** The messages a reply has gone out to. */
  replied: ReadonlySet<string>;
  actions: MessageActions; phone: boolean;
}) {
  return (
    <>
      {view.shown.length === 0 && <li className="quiet empty-list">{t("mail.empty")}</li>}
      {view.shown.map((message) => {
        const key = messageKey(message);
        // On a phone a row that can be swiped away does not need its own archive button as well.
        const swipe = phone && message.inInbox !== false && actions.canModify(message);
        return (
          <MailEntry key={key} swipe={swipe} leaves={view.filter === "inbox" || view.filter === "unread"}
            onArchive={() => actions.archiveNow(message)}>
            <button type="button" className="mail-row" data-unread={message.unread || undefined} aria-current={view.picked === key || undefined} onClick={() => view.pick(key)}>
              <span className="mail-dot" aria-hidden="true" />
              <span className="mail-who">{message.from}</span>
              <span className="mail-meta">
                {drafts.answering(key) ? <span className="tag" data-k="zirma">{t("mail.tag.draft")}</span> : replied.has(key) && <span className="tag">{t("mail.tag.replied")}</span>}
                {view.tags.has(message.account) && <span className="mail-box" title={message.account}>{view.tags.get(message.account)}</span>}
                <time>{when(message.receivedAt)}</time>
              </span>
              <span className="mail-subject">{message.subject}</span>
              <span className="mail-snippet">{message.snippet}</span>
            </button>
            <FavoriteButton {...actions.favorite(message)} compact />
            {!swipe && <ArchiveButton {...actions.archive(message)} compact />}
          </MailEntry>
        );
      })}
    </>
  );
}

export function DraftRows({ view, drafts, messages, composing }: {
  view: Picking; drafts: Drafts; messages: readonly MailMessage[];
  /** Zirma is writing a new email: it has a row before there is a draft. */
  composing: boolean;
}) {
  return (
    <>
      {composing && <li><button type="button" className="mail-row" aria-current={view.picked === "d:new" || undefined} onClick={() => view.pick("d:new")}><span className="mail-dot" aria-hidden="true" /><span className="mail-who working-label">{t("mail.writing")}</span></button></li>}
      {drafts.all.length === 0 && !composing && <li className="quiet empty-list">{t("mail.empty.drafts")}</li>}
      {drafts.all.toSorted((a, b) => b.at.localeCompare(a.at)).map((draft) => {
        // A draft shown under its message is opened there; any other opens by itself.
        const under = drafts.answers(draft);
        const inReader = under && drafts.answering(under)?.key === draft.key && messages.some((message) => messageKey(message) === under);
        const target = inReader ? under : `d:${draft.key}`;
        const recipients = draft.input.to.map((address) => address.trim()).filter(Boolean).join(", ");
        const preview = draft.input.body.trim().slice(0, 160);
        return (
          <li key={draft.key}>
            <button type="button" className="mail-row mail-draft-row" aria-current={view.picked === target || undefined} onClick={() => view.pick(target)}>
              <span className="mail-draft-title">{draft.input.subject.trim() || t("mail.draft.untitled")}</span>
              <span className="mail-meta">{draft.kind === "zirma" && <span className="tag" data-k="zirma">{getAssistant()}</span>}<time dateTime={draft.at}>{when(draft.at)}</time></span>
              {recipients && <span className="mail-draft-to">{t("mail.to")} {recipients}</span>}
              {preview && <span className="mail-snippet">{preview}</span>}
            </button>
          </li>
        );
      })}
    </>
  );
}
