/** What can be done to a message from the list or the reader: star it, archive it, and be reminded when its sender
 * writes again. Each is handed to its button as props. */
import { useState } from "react";
import type { MailMessage, MailSnapshot } from "@zirma/module-mail/types";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { messageKey } from "./model.ts";
import type { ArchiveProps, FavoriteProps, WatchProps } from "./parts.tsx";
import type { Notice } from "./useNotice.ts";
import { failureText, failureWhy } from "../../failure.ts";

export interface MessageActions {
  canModify(message: MailMessage): boolean;
  favorite(message: MailMessage): FavoriteProps;
  archive(message: MailMessage): ArchiveProps;
  /** Whether it went: a swiped row that did not comes back. */
  archiveNow(message: MailMessage): Promise<boolean>;
  watch(message: MailMessage): WatchProps;
}

export function useMessageActions({ sources, watched, refresh, notice }: {
  sources: MailSnapshot["sources"];
  /** The senders whose new mail is told (Settings → Reminders): the list lives in the settings, so every device shows the same. */
  watched: readonly string[];
  refresh(): void;
  notice: Notice;
}): MessageActions {
  const api = useClient();
  const [savingFavorites, setSavingFavorites] = useState<string[]>([]);
  const [archiving, setArchiving] = useState<string[]>([]);
  const [watchPending, setWatchPending] = useState(false);

  const changeFavorite = async (message: MailMessage, starred: boolean) => {
    const key = messageKey(message);
    if (savingFavorites.includes(key)) return;
    setSavingFavorites((keys) => [...keys, key]);
    notice.clear();
    try {
      // Gmail's half goes out after this answers; if Gmail refuses it, Zirma says so in a notice.
      const saved = (await api.op("mail.favorite", { account: message.account, id: message.id, starred })).result as { starred: boolean; scope: "gmail" | "local" };
      refresh();
      notice.say(saved.scope === "gmail"
        ? t(saved.starred ? "mail.favorite.gmailOn" : "mail.favorite.gmailOff")
        : t(saved.starred ? "mail.favorite.localOn" : "mail.favorite.localOff"));
    } catch (reason) {
      notice.fail(t("mail.favorite.failed", { subject: message.subject, error: failureWhy(reason) }));
    } finally {
      setSavingFavorites((keys) => keys.filter((saving) => saving !== key));
    }
  };

  const archiveNow = async (message: MailMessage): Promise<boolean> => {
    const key = messageKey(message);
    if (archiving.includes(key)) return false;
    setArchiving((keys) => [...keys, key]);
    notice.clear();
    try {
      const { result } = await api.op("mail.archive", { account: message.account, id: message.id });
      const { queued } = result as { queued: string | null };
      notice.say(t(queued ? "mail.archive.queued" : "mail.archive.already", { subject: message.subject }));
      return true;
    } catch (reason) {
      notice.fail(t("mail.archive.failed", { subject: message.subject, error: failureWhy(reason) }));
      return false;
    } finally {
      refresh();
      setArchiving((keys) => keys.filter((saving) => saving !== key));
    }
  };

  const canModify = (message: MailMessage) => sources.some((source) => source.account === message.account && source.canModify);
  return {
    canModify, archiveNow,
    favorite: (message) => ({ message, canModify: canModify(message), pending: savingFavorites.includes(messageKey(message)), onChange: changeFavorite }),
    archive: (message) => ({ message, canModify: canModify(message), pending: archiving.includes(messageKey(message)), onArchive: archiveNow }),
    watch(message) {
      const address = message.fromEmail.toLowerCase();
      return {
        watching: watched.includes(address), pending: watchPending,
        onChange: (on) => {
          setWatchPending(true);
          notice.fail(null);
          api.settings({ reminders: { mail: { senders: on ? [...watched, address] : watched.filter((known) => known !== address) } } })
            .catch((reason: unknown) => notice.fail(failureText(reason).text))
            .finally(() => setWatchPending(false));
        },
      };
    },
  };
}
