/** 「对话」 in the + list (docs/design/notes-links-chats.md §4): the everyday conversations, the latest first, to put
 * some in the page as their cards (PickCard.tsx), each on a line of its own where the cursor was. */
import { t } from "../../i18n/index.ts";
import { chatDay, chatMatches, type PickChat } from "./chats.ts";
import { PickCard } from "./PickCard.tsx";

export function ChatPick({ chats, onPut, onClose }: {
  chats: readonly PickChat[];
  /** The chosen conversations, in the order they were chosen. */
  onPut(chosen: readonly PickChat[]): void;
  onClose(): void;
}) {
  return (
    <PickCard items={chats} matches={chatMatches} onPut={onPut} onClose={onClose}
      row={(chat) => ({ icon: "chat", title: chat.title, sub: chatDay(chat.updatedAt) })}
      words={{ title: t("notes.chats.title"), find: t("notes.chats.find"), none: t("notes.chats.none"), chosen: (n) => t("notes.chats.chosen", { n }) }} />
  );
}
