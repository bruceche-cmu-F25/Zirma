/** Mail in the workspace: how its view is named, summed up in a line, and drawn. */
import type { MailSnapshot } from "@zirma/module-mail/types";
import { t } from "../../i18n/index.ts";
import { modulePage } from "../../shell/page.ts";
import { Mail } from "./Mail.tsx";

/** The page counts unread mail across categories; the sidebar badge tracks the primary inbox. */
function unreadMail(snapshot: MailSnapshot | undefined) {
  const { messages = [], sources = [] } = snapshot ?? {};
  const inbox = messages.filter((message) => message.inInbox !== false);
  const unread = inbox.filter((message) => message.unread);
  return { sources, canRead: sources.some((source) => source.canRead !== false), all: inbox.length, unread: unread.length,
    primaryUnread: unread.filter((message) => message.category === "primary").length, broken: sources.some((source) => source.error) };
}

export const mailPages = [
  modulePage("mail", {
    key: "mail.inbox", get title() { return t("page.mail"); }, icon: "mail", k: "teal", group: "modules", side: true,
    badge: (snapshot) => unreadMail(snapshot).primaryUnread || undefined,
    summary: (snapshot) => {
      const mail = unreadMail(snapshot);
      if (!mail.sources.length) return t("src.notConnected.mail");
      return mail.canRead ? t("mail.sum", { unread: mail.unread, n: mail.all }) : t("mail.sendOnly");
    },
    headline: (snapshot) => {
      const mail = unreadMail(snapshot);
      if (!mail.sources.length) return t("head.mail.connect");
      if (!mail.canRead) return t("mail.sendOnly");
      if (mail.broken) return t("head.mail.error");
      return mail.unread ? t("head.mail.unread", { n: mail.unread }) : t("head.mail.clear");
    },
    suggestions: (snapshot) => unreadMail(snapshot).canRead ? ["sug.mail.reply", "sug.mail.today", "sug.mail.important"] : [],
    render: ({ snapshot, state, line, item, onItem, refresh, side }) => <Mail snapshot={snapshot} state={state} line={line} focus={item} onFocused={onItem} refresh={refresh} side={side} />,
  }),
];
