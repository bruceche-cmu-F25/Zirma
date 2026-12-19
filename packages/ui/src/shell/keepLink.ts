/** 「收进链接」 (docs/design/notes-links-chats.md §6): a web address shown as a card in a note, or alone on a line of a
 * reply, can be kept among the saved links, only when the user presses it; nothing written in one place shows up in
 * another unasked (links-notes.md §5). The Links page's side provides it (pages/link/keep.ts); a note and a
 * conversation know only this. Absent where there are no saved links to keep it in. */
import { createContext, useContext } from "react";

export interface KeepLink {
  /** Whether the address is among the saved links already: two ways of writing one page are one. */
  saved(url: string): boolean;
  /** Keeps it. What came of it is said in the bottom line, with a way to take it back. */
  save(url: string): void;
}

export const KeepLinkContext = createContext<KeepLink | null>(null);

export const useKeepLink = (): KeepLink | null => useContext(KeepLinkContext);
