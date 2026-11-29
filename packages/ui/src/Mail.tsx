/** The mail page: the Gmail inbox's last two weeks, read one message at a time, and answered from here.
 *
 * Under an open mail: draft a reply (Zirma writes one), reply in a line (a few words in the bar under the page, and
 * Zirma writes it out), or write it yourself. A draft is shown where it will go, under the mail it answers, and its
 * text can be changed by hand before it is sent. Zirma's drafts are proposals (they wait on the home node, and show
 * in 通知 too); a draft the user wrote, or took over by editing Zirma's, is kept on this device until it is sent.
 * Nothing goes out without a press on 发送: Zirma's as it stands is the proposal accepted, anything else is the
 * user's own `mail.send`.
 *
 * The page puts its pieces together and draws the pane; each piece is in `mail/`: which place and message are on
 * screen (`useMailView`), the drafts (`useDrafts`, `useOwnDrafts`), whether Zirma is writing (`useWritingRuns`),
 * what is done to a message (`useMessageActions`) or a draft (`useDraftActs`), and mail that answers nothing
 * (`useNewMail`).
 */
import type { StateResponse } from "@zirma/protocol";
import type { MailSnapshot } from "@zirma/module-mail/types";
import { NewMail } from "./NewMail.tsx";
import "./side-tree.css";
import { PHONE, useMedia } from "./shell/layout.ts";
import type { PageLine } from "./shell/about.ts";
import { t } from "./i18n/index.ts";
import { DraftCard, Writing } from "./mail/DraftCard.tsx";
import { DraftRows, MessageRows } from "./mail/MailList.tsx";
import { MailFilterBar, MailPlaces, MailToolbar, PhoneMailToolbar } from "./mail/MailNav.tsx";
import { messageKey, type Filter } from "./mail/model.ts";
import { MailBack } from "./mail/parts.tsx";
import { Reader } from "./mail/Reader.tsx";
import { useDraftActs } from "./mail/useDraftActs.ts";
import { useDrafts } from "./mail/useDrafts.ts";
import { useMailView } from "./mail/useMailView.ts";
import { useMessageActions } from "./mail/useMessageActions.ts";
import { useNewMail } from "./mail/useNewMail.ts";
import { useNotice } from "./mail/useNotice.ts";
import { useOwnDrafts } from "./mail/useOwnDrafts.ts";
import { useWritingRuns } from "./mail/useWritingRuns.ts";

export function Mail({ snapshot, state, line, focus, onFocused, refresh, side }: {
  snapshot: MailSnapshot | undefined; state: StateResponse; line: PageLine;
  refresh(): void;
  /** The app sidebar's slot while it has room (PageDef.side): the places go there, as Notes' tree does. */
  side?: HTMLElement | null;
  /** A letter to open (`<account>|<id>`), asked for from another page. */
  focus?: string | null; onFocused?(): void;
}) {
  const phone = useMedia(PHONE);
  const messages = snapshot?.messages ?? [];
  const sources = snapshot?.sources ?? [];
  const sentMail = snapshot?.sent ?? [];
  const senders = sources.filter((source) => source.canSend).map((source) => source.account);

  const notice = useNotice();
  const view = useMailView({ snapshot, line, focus, onFocused });
  const own = useOwnDrafts();
  const drafts = useDrafts(state, own.own);
  const runs = useWritingRuns(state.runs);
  const actions = useMessageActions({ sources, watched: state.settings.reminders?.mail.senders ?? [], refresh, notice });
  const { acts, sendOwn, draftReply, ownReply } = useDraftActs({ messages, drafts, own, line, view, runs, notice });
  const newMail = useNewMail({ messages, senders, drafts, own, line, view, runs, sendOwn });

  const { open, picked } = view;
  const close = () => view.pick(null);
  const waiting = !!picked?.startsWith("d:") && newMail.composing;
  const underOpen = open && drafts.answering(messageKey(open));
  const pane = open ? (
    <Reader key={picked} message={open} draft={underOpen} writing={runs.writing(messageKey(open), open.id)}
      favorite={actions.favorite(open)} archive={actions.archive(open)} watch={actions.watch(open)}
      sent={sentMail.filter((sent) => sent.replyTo === open.id && sent.account === open.account)}
      canSend={sources.find((source) => source.account === open.account)?.canSend ?? false}
      line={line} acts={acts} {...drafts.shownWritten(underOpen)} onDraft={draftReply(open)} onOwn={ownReply(open)} onBack={close} />
  ) : newMail.letter ? (
    <article className="mail-read" aria-label={newMail.letter.input.subject || t("mail.compose.about")}>
      <NewMail key={newMail.letter.key} input={newMail.letter.input} accounts={senders} busy={newMail.sending(newMail.letter.key)} onBack={close}
        onChange={(input) => own.put({ key: newMail.letter!.key, at: newMail.letter!.at, input })}
        onDiscard={() => { own.drop(newMail.letter!.key); close(); }}
        onSend={(input) => newMail.send(newMail.letter!, input)} />
    </article>
  ) : newMail.open ? (
    <article className="mail-read" aria-label={newMail.open.input.subject || t("mail.compose.about")}>
      <MailBack onBack={close} />
      <DraftCard key={newMail.open.key} draft={newMail.open} acts={acts} changing={line.about === `mail:change:${newMail.open.key}`} heading {...drafts.shownWritten(newMail.open)} />
    </article>
  ) : waiting ? (
    <article className="mail-read">
      <MailBack onBack={close} />
      <Writing />
    </article>
  ) : <p className="mail-read quiet mail-pick">{t("mail.pick")}</p>;

  const hasViews = sources.length > 0 || drafts.all.length > 0 || newMail.composing;
  const inSide = !!side && !phone;
  const places = { ...view, count: (which: Filter) => (which === "drafts" ? drafts.all.length : view.countOf(which)) };
  const toolbar = { sources, hasViews, asking: line.about === "mail:compose", onAsk: newMail.ask, onNew: newMail.start };
  const replied = new Set(sentMail.filter((sent) => sent.replyTo && sent.state === "done").map((sent) => `${sent.account}|${sent.replyTo}`));

  return (
    <section className="mail" data-composing={!!newMail.letter || undefined} data-side={inSide || undefined} aria-label={t("page.mail")}>
      {inSide && <MailPlaces side={side} view={places} hasViews={hasViews} onNew={newMail.start} />}
      {phone ? <PhoneMailToolbar {...toolbar} view={places} /> : <MailToolbar {...toolbar} inSide={inSide} />}
      {hasViews && (
        <>
          {!phone && <MailFilterBar view={places} inSide={inSide} />}
          {notice.said && <p className="inbox-said" role="status">{notice.said}</p>}
          {notice.error && <p className="problem small" role="alert">{notice.error}</p>}
          <div className="mail-split" data-reading={open || newMail.open || waiting ? true : undefined}>
            <ul className="mail-list">
              {view.filter === "drafts"
                ? <DraftRows view={view} drafts={drafts} messages={messages} composing={newMail.composing} />
                : <MessageRows view={view} drafts={drafts} replied={replied} actions={actions} phone={phone} />}
            </ul>
            {pane}
          </div>
        </>
      )}
    </section>
  );
}
