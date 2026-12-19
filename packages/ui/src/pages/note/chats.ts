/** Conversations as the notes see them (docs/design/notes-links-chats.md §4): what a chat card in a page says (its
 * title, the day it began, what was first asked in it) and the conversations 「对话」 offers to put in a page. Read from
 * the workspace's list of conversations, so a card follows a rename; one not in that list (archived, or older than
 * the list holds) is asked of the home node once, and one the home node does not have is gone. */
import type { Conversation } from "@zirma/protocol";
import { getLocale, t } from "../../i18n/index.ts";
import { hasWords } from "./pickLinks.ts";

/** What a chat card shows. */
export interface ChatHead { id: string; title: string; at: string; asked: string | null; archived: boolean }

/** A conversation's card, or null when the home node has no such conversation (deleted, or never this one's). */
export type ChatReader = (id: string) => Promise<ChatHead | null>;

/** What a page is handed of the conversations: those 「对话」 offers, how a card reads one, and how a card opens one
 * beside the page (absent where nothing opens beside). */
export interface NoteChats { list: readonly PickChat[]; read: ChatReader; open?(id: string): void }

/** A conversation 「对话」 lists: its title and when it last moved. */
export interface PickChat { id: string; title: string; updatedAt: string }

type Listed = Pick<Conversation, "id" | "title" | "createdAt" | "archivedAt" | "firstGoal">;

const headOf = (conversation: Listed): ChatHead => ({
  id: conversation.id, title: conversation.title, at: conversation.createdAt, asked: conversation.firstGoal ?? null, archived: !!conversation.archivedAt,
});

/** Cards read from `listed()` (the workspace's list as it is now); the rest asked of the home node by `fetchOne`
 * (null when it has none), once each while the notes are open. A request that failed is asked again next time. */
export function chatReader(listed: () => readonly Listed[], fetchOne: (id: string) => Promise<Listed | null>): ChatReader {
  const asked = new Map<string, Promise<ChatHead | null>>();
  return (id) => {
    const found = listed().find((one) => one.id === id);
    if (found) return Promise.resolve(headOf(found));
    const kept = asked.get(id);
    if (kept) return kept;
    const asking = fetchOne(id).then((one) => (one ? headOf(one) : null));
    asked.set(id, asking);
    asking.catch(() => asked.delete(id));
    return asking;
  };
}

/** A day as a card says it: 「12月3日」, "Dec 3"; with its year when it is not this year's. */
export function chatDay(iso: string, now = new Date()): string {
  const day = new Date(iso);
  return day.toLocaleDateString(getLocale() === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric", ...(day.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}

/** The line under a card's title: the day, and what was first asked (the card cuts it to one line). */
export function chatSub(head: ChatHead): string {
  const asked = head.asked?.replace(/\s+/g, " ").trim();
  return asked ? t("notes.chat.sub", { day: chatDay(head.at), asked }) : chatDay(head.at);
}

/** The everyday conversations, the latest first: what 「对话」 offers (a development session or an automation's own
 * transcript is not something to put in a note). */
export function pickChats(conversations: readonly Conversation[]): PickChat[] {
  return conversations.filter((one) => !one.projectId && !one.automationOnly && !one.archivedAt)
    .map((one) => ({ id: one.id, title: one.title, updatedAt: one.updatedAt }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Whether every word typed is in the conversation's title. */
export const chatMatches = (chat: PickChat, query: string): boolean => hasWords(chat.title, query);
