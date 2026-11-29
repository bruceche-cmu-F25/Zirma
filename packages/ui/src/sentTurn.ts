/** A message just sent, shown as its turn before the home node's copy of that turn has loaded: on a slow network, or
 * a phone just woken, the words and a working line appear at once instead of a page that does not change. A new
 * conversation's page opens anew once the node names it, so its first message is handed to that page by the
 * conversation's id. */
import type { FileInfo } from "@zirma/protocol";

export interface SentTurn {
  goal: string;
  files: FileInfo[];
  /** The run the node made of it, once it has answered; null while the message is on its way. */
  runId: string | null;
}

const handed = new Map<string, SentTurn>();

/** Hands a new conversation's first message to the page that opens for it. */
export function handSent(conversationId: string, sent: SentTurn): void {
  handed.set(conversationId, sent);
}

/** What was handed to this conversation's page; it stays until the turn has loaded, so a page opened twice shows it too. */
export function handedSent(conversationId: string | null | undefined): SentTurn | null {
  return conversationId ? handed.get(conversationId) ?? null : null;
}

export function dropSent(conversationId: string): void {
  handed.delete(conversationId);
}

/** The node's copy of the turn is among those loaded: the stand-in can go. */
export function landed(sent: SentTurn, runIds: Iterable<string>): boolean {
  if (!sent.runId) return false;
  for (const id of runIds) if (id === sent.runId) return true;
  return false;
}
