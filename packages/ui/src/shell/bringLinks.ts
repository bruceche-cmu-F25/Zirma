/** 「从链接里选」 in an input's + (docs/design/notes-links-chats.md §6): links saved in Links, brought to the next message
 * from that input, which Zirma then reads. One set for the window, held for the input it was chosen in, so it shows
 * and goes from there alone. Provided with the card the links are chosen on (pages/note/bringLinks.tsx): the inputs
 * know only this. */
import { createContext, useContext } from "react";
import type { BroughtLink } from "@zirma/protocol";

export type { BroughtLink };
/** The two inputs a message is typed in: the bar under the page, and a conversation's own (Zirma's panel, Chats). */
export type AskInput = "bar" | "panel";

export interface BringLinks {
  /** The links the next message from this input brings, in the order they were chosen. */
  brought(where: AskInput): readonly BroughtLink[];
  /** Opens the list of saved links to choose from, for this input; `onDone` once it is put away. */
  choose(where: AskInput, onDone?: () => void): void;
  remove(url: string): void;
  /** The message went: they went with it. */
  sent(where: AskInput): void;
}

export const BringLinksContext = createContext<BringLinks | null>(null);
export const useBringLinks = (): BringLinks | null => useContext(BringLinksContext);
