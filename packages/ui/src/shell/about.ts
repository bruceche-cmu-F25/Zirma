/** What the next words in the ask bar are about, when the user picked a thing on the page to say something about: a
 * mail to answer, a draft to change. The words then go to that thing, not to Zirma as a new question, so every
 * page has one place to write (shell/AskBar.tsx) and nothing on a page needs a field of its own. */
import type { ReactNode } from "react";
import type { ViewContext } from "@zirma/protocol";
import type { PageTalks } from "./pageTalks.ts";
import type { PageOffer } from "./pagePick.ts";
import type { PutIn } from "./putIn.ts";

export interface About {
  /** Which thing it is. The button that attached it stays pressed while this is the one in the bar. */
  key: string;
  /** A few words in the bar, before the field ("回 Leo"). */
  label: string;
  placeholder: string;
  /** Likely words, one tap each. */
  chips?: string[];
  /** Takes the words. The thing leaves the bar once this resolves, unless it `stays`. */
  send(text: string): Promise<void>;
  /** It stays in the bar after the words go: a conversation about it goes on (a note's selected words while their
   * answer is open under them, notes-zirma.md 2.6). The page takes it out. */
  stays?: boolean;
  /** Only its × takes it out of the bar, not Esc or Backspace in an empty field: a conversation's scope (规整), which a
   * stray key should not end. */
  sticky?: boolean;
}

/** A page's door (docs/design/one-line.md 7.3): the pill at the end of the page's own row that sends you to the line
 * under the page. Pressed, it flies down and becomes the line's label, and the line says what to tell it. Unlike an
 * `About` it names no thing on the page and takes no words itself: they go the way plain words go on that page (the
 * page puts them down, AskPlace.take, or Zirma reads them). */
export interface Door {
  /** The pill's words, and the label's. */
  label: string;
  /** What the empty field says while the label is there. */
  hint: string;
  /** The pill it was pressed on, to fly from; none (reduced motion, put there by keys): the label is simply there. */
  from?: HTMLElement | null;
}

/** Where a page wants the ask bar, and what it says there (a goal's desk, docs/design/workbench.md §16.17 5): the
 * bar is the page's one, with its voice, its + and its send, only drawn elsewhere. */
export interface AskPlace {
  /** The place on the page the bar goes into (the foot of the sheet in use); none: under the page, as always. */
  slot?: HTMLElement | null;
  /** What the empty field says: what a question asked there is about (「问这一页…」). */
  hint?: string;
  /** Put after the field, before the bar's own buttons (a web page's eye). */
  extra?: ReactNode;
  /** Plain words typed in the bar (nothing picked, no files), before they are said to Zirma: the page may put them
   * down itself, as they stand (a todo, docs/design/one-line.md 2.2). It answers null for words it leaves to Zirma.
   * Otherwise the bar is cleared at once for the next line, and the promise settles when the words are down; if it
   * rejects, they go back into the bar with the reason. */
  take?(words: string): Promise<void> | null;
}

/** A page that shows its conversations with Zirma itself (a goal's desk and overview, workbench.md §16.17 6, 7): a
 * question from the bar goes where the page says, and its answer shows on the page, not in a card over the bar. */
export interface TalkHold {
  /** The conversation the next question goes on with; null: a new one. */
  goesOn: string | null;
  /** The question went to this conversation: the page puts it out. */
  take(conversationId: string): void;
  /** The conversation the page shows, if any: its turns are the page's to show, one that failed too (the card stays
   * down for them unless one asks something). */
  holding: string | null;
}

/** The pages a conversation is about, as a run hears about them (ViewContext.scope). */
export type Scope = NonNullable<ViewContext["scope"]>;

/** What was picked on the page, as a run hears about it (ViewContext.selection). */
export type Picked = NonNullable<ViewContext["selection"]>;

/** How a page reaches the bar under it. */
export interface PageLine {
  /** The key of what is in the bar now, if anything. */
  about: string | null;
  /** Puts a thing in the bar and the cursor after it; null takes it out. The bar comes up for it (taking the panel's
   * place) unless `show` is false: a thing put back in the bar for a conversation already open in the panel. */
  attach(about: About | null, how?: { show?: boolean }): void;
  /** The cursor into the bar with nothing in it: a question about the page as a whole (Notes' `/ask`). */
  focus(): void;
  /** The page's door, while its label is in the line (Zirma's panel's input when the panel is open). */
  door: Door | null;
  /** Opens the page's door: its label goes into the line, or the panel's input while the panel is open (which stays
   * open), and the cursor after it. Null takes it back out. */
  openDoor(door: Door | null): void;
  /** Asks Zirma about something picked on this page. What it makes of it shows on the page, where the thing is.
   * Resolves with the run's id, for the page to follow. It joins the open conversation while that is recent and at
   * rest, unless `conversation` says which: null starts a new one, an id goes on with that one. */
  ask(goal: string, picked: Picked, how?: { conversation?: string | null }): Promise<string>;
  /** Says to Zirma words this page has already put down as they stand, as `picked` (one-line.md 2.2): Zirma makes
   * that thing right where it is. A turn of its own, kept out of the user's chats, that the page follows; the open
   * conversation stays the open one and no card comes up. Resolves with the run and its conversation. */
  land(words: string, picked: Picked): Promise<{ id: string; conversation: string }>;
  /** A turn the page was following is the card's after all: it asks the user something, or it answered in words
   * (what was put down turned out to be a question). Its conversation becomes the open one, among the user's chats. */
  showTurn(conversation: string): void;
  /** The turns whose answers this page shows itself (under a note's selected words): the card over the bar stays down
   * for them, unless one asks the user something or fails. `by` names the part of the page that says so, where a page
   * has several that show answers (the two sheets of a desk): each part's turns stand until that part changes them. */
  show(runIds: readonly string[], by?: string): void;
  /** Talks about some pages the user chose (规整, notes-study.md 5.2): a new conversation when `conversation` is null,
   * else that one; it opens in Zirma's panel. The scope goes with the first message and stays with the conversation.
   * Resolves with the conversation's id. */
  talk(goal: string, how: { conversation: string | null; scope: Scope }): Promise<string>;
  /** The open conversation, when it is about some pages (its scope, kept by core for every turn of it): the notes page
   * shows it and offers to save it. */
  scoped: { conversation: string; scope: Scope } | null;
  /** Leaves the open conversation: the next question starts a new one. */
  leave(): void;
  /** Opens a conversation in Zirma's panel (to go on with it at length); at one of its replies when `runId` is given
   * (a source mark, notes-agent.md §3.7). */
  open(conversationId: string, runId?: string): void;
  /** The conversations about the thing open on this page, listed at its foot (notes-agent.md §3.1). */
  talks: PageTalks;
  /** The pages this page offers to bring into a question (the 「页」 button in the inputs, notes-agent.md §3.5).
   * Answers with what takes this offer back (when the page goes, or offers another). */
  offerPages(offer: PageOffer): () => void;
  /** The pages the next message is about (shell/pagePick.ts). */
  picked: readonly string[];
  /** Puts these pages in as the next message's (the 规整 row in the notes tree); null takes them out. */
  pick(ids: readonly string[] | null): void;
  /** Asks for a change to a proposal that is shown on this page, with the thing it is about. Resolves with the id
   * of the run that writes the new version. */
  revise(proposalId: string, text: string, picked: Picked): Promise<string | null>;
  /** The page takes answers from the panel (「放进这一页」, shell/putIn.ts) while it shows one it can write. Returns
   * how to take that back: only this offer, so a page drawn again does not lose a newer one's. */
  offerPut(offer: PutIn): () => void;
  /** Puts words (in place of what is there) and files in the input, the cursor after them: a way to start an empty
   * page, or files dropped on it (notes-agent.md §3.3b). */
  bring(input: { text?: string; files?: readonly File[] }): void;
  /** Says these words to Zirma as if typed in the input and sent, from this page: a short ask picked on the page
   * (a material's square, notes-interaction.md §3.3). The answer comes where answers come; a failure is told. */
  say(text: string): void;
  /** Puts the bar in a place of this page's, or says what it asks about there. Answers what takes it back: only this
   * one, so a page drawn again does not lose a newer one's. */
  placeAsk(place: AskPlace): () => void;
  /** This page shows its conversations itself. Answers what takes it back: only this one. */
  holdTalks(hold: TalkHold): () => void;
}
