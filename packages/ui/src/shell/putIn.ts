/** 「放进这一页」 (docs/design/notes-agent.md §3.4): every answer in Zirma's panel offers to put itself into the page
 * open beside it, while that page takes it. The page says it does (PageLine.offerPut, the notes page with one of the
 * user's pages open); the panel draws the button under each reply (conversation/Conversation.tsx). Where it lands and
 * what is said after are the page's: at the cursor, under the part the question named, else at the end. */
import { createContext, useContext } from "react";

/** One answer to put in. */
export interface PutReply {
  text: string;
  conversation: string;
  run: string;
  /** What was asked: an answer about one part of the page goes under that part. */
  question: string;
}

export interface PutIn {
  /** The page it would go into, by its id, and its title for the button's. */
  page: string;
  title: string;
  /** Where the cursor is in that page (its block's fingerprint), if it was put in the words: what Zirma is asked to
   * put in, in words, goes there too (docs/design/notes-links-chats.md §5). */
  at(): string | null;
  /** Puts the answer in. Resolves true when it went in (the page says so itself, with undo). */
  put(reply: PutReply): Promise<boolean>;
}

export const PutInContext = createContext<PutIn | null>(null);

export const usePutIn = (): PutIn | null => useContext(PutInContext);
