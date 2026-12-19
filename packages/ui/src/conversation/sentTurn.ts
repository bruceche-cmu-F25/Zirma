/** A message just sent, shown as its turn before the home node's copy of that turn has loaded: on a slow network, or
 * a phone just woken, the words and a working line appear at once instead of a page that does not change. A new
 * conversation's page opens anew once the node names it, so its first message is handed to that page by the
 * conversation's id. The app's ask bar hands it on the same way to a conversation a page shows itself (a goal's desk,
 * talk-views.md V1), whose page is open already: that page hears of it. */
import type { BroughtLink, FileInfo } from "@zirma/protocol";

export interface SentTurn {
  goal: string;
  files: FileInfo[];
  /** Saved links brought to it (「从链接里选」). */
  links?: BroughtLink[];
  /** The run the node made of it, once it has answered; null while the message is on its way. */
  runId: string | null;
}

const handed = new Map<string, SentTurn>();
const hearing = new Map<string, Set<(sent: SentTurn | null) => void>>();

/** Hands a message to its conversation's page: a new conversation's first, to the page that opens for it; one asked
 * from the bar, to the page already showing it. */
export function handSent(conversationId: string, sent: SentTurn): void {
  handed.set(conversationId, sent);
  for (const hear of hearing.get(conversationId) ?? []) hear(sent);
}

/** A conversation's page hears what is handed to it while it is open, and that it was taken back. */
export function onSent(conversationId: string, hear: (sent: SentTurn | null) => void): () => void {
  const all = hearing.get(conversationId) ?? new Set();
  hearing.set(conversationId, all.add(hear));
  return () => {
    all.delete(hear);
    if (!all.size) hearing.delete(conversationId);
  };
}

/** What was handed to this conversation's page; it stays until the turn has loaded, so a page opened twice shows it too. */
export function handedSent(conversationId: string | null | undefined): SentTurn | null {
  return conversationId ? handed.get(conversationId) ?? null : null;
}

/** Its turn has loaded, or it was not sent after all: the stand-in goes, from every page showing it. */
export function dropSent(conversationId: string): void {
  if (!handed.delete(conversationId)) return;
  for (const hear of hearing.get(conversationId) ?? []) hear(null);
}

/** The node's copy of the turn is among those loaded: the stand-in can go. */
export function landed(sent: SentTurn, runIds: Iterable<string>): boolean {
  if (!sent.runId) return false;
  for (const id of runIds) if (id === sent.runId) return true;
  return false;
}
