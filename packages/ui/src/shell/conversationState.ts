import type { Conversation } from "@zirma/protocol";

/** What a conversation's dot says, the most pressing first: a question or a permission waiting on the user (or a run
 * cut short), work going on, the newest turn failed, a reply not read yet, nothing. */
export type ConversationState = "waiting" | "running" | "failed" | "unread" | "quiet";
export type StatusOf = Pick<Conversation, "unreadReplyId" | "attention" | "busy" | "lastState">;

const ORDER: readonly ConversationState[] = ["waiting", "running", "failed", "unread", "quiet"];

export function conversationState(conversation: StatusOf): ConversationState {
  if (conversation.attention > 0) return "waiting";
  if (conversation.busy > 0) return "running";
  if (conversation.lastState === "failed") return "failed";
  if (conversation.unreadReplyId) return "unread";
  return "quiet";
}

/** The most pressing state among several conversations: what a folded project shows for its sessions. */
export function mostPressing(conversations: readonly StatusOf[]): ConversationState {
  return conversations.map(conversationState).reduce((most, state) => ORDER.indexOf(state) < ORDER.indexOf(most) ? state : most, "quiet");
}
