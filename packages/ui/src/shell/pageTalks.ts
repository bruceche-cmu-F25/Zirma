/** A page's conversations (docs/design/notes-agent.md §3.1): what the page and Zirma's panel share about them. */
import type { ThingConversation } from "@zirma/protocol";

/** One conversation about the thing open on the page, with its title and time as the conversation list has them now. */
export type PageTalk = ThingConversation;

export interface PageTalks {
  /** Newest first; empty when nothing is open or the open thing has none. */
  list: readonly PageTalk[];
  /** The conversation open in the panel, when it is one of these. */
  current: string | null;
  /** The page's last conversation, while the panel holds a new one: offered there to go back to. */
  last: PageTalk | null;
  /** Opens one of them in the panel. */
  open(id: string): void;
  /** A new conversation on this page: the panel empties, and the next question starts it. */
  fresh(): void;
}

export const NO_TALKS: PageTalks = { list: [], current: null, last: null, open: () => {}, fresh: () => {} };

/** Where the page lists them: its foot. */
export const TALKS_ID = "page-talks";

/** Scrolls the page to its list of conversations and lights it up for a moment. */
export function jumpToTalks(): void {
  const section = document.getElementById(TALKS_ID);
  if (!section) return;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  section.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
  section.removeAttribute("data-flash");
  // Read the layout so the animation starts over when it was already running.
  void section.offsetWidth;
  section.setAttribute("data-flash", "");
  window.setTimeout(() => section.removeAttribute("data-flash"), 1600);
}
