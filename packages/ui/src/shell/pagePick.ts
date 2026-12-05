/** Pages brought into a question (docs/design/notes-agent.md §3.5): picked in the input itself, shown there as chips,
 * sent with each message as its scope (ViewContext.scope), so Zirma answers from those pages alone. One set for the
 * whole window: the bar under the page and Zirma's panel show and change the same chips, and the 规整 row in the notes
 * tree picks into it too.
 *
 * The page that offers pages (the notes page) says which there are, which to suggest and what a set is called
 * (`PageOffer`); without an offer there is no 「页」 button, but a conversation about some pages still shows them. */
import { createContext, useContext } from "react";
import type { Scope } from "./about.ts";

export interface PickPage {
  id: string;
  title: string;
  /** How far in it is in the tree: the list indents by it when nothing is searched. */
  depth: number;
}

export interface PageOffer {
  /** Every page that can be brought in, in the tree's order. */
  pages: readonly PickPage[];
  /** The ones most likely wanted (what the open page links to and is linked from, what changed lately). */
  suggested: readonly string[];
  /** The page open now: its chip says 「这一页」, and it goes in first when picking starts. */
  at: string | null;
  /** What a set of pages is called: the conversation is named after it. */
  titleOf(ids: readonly string[]): string;
  /** Questions to start with, once pages are picked and nothing has been asked about them yet. */
  starters: readonly string[];
}

export interface PagePick {
  offer: PageOffer | null;
  /** The pages the next message is about, in the order they were picked. */
  picked: readonly string[];
  /** The scope the next message carries; null when it carries none (nothing picked, or no page to name it from). */
  scope: Scope | null;
  /** The open conversation is about pages already (its scope); picks then change them from the next message on. */
  started: boolean;
  /** Picking is open in one of the inputs. */
  editing: "bar" | "panel" | null;
  edit(where: "bar" | "panel" | null): void;
  toggle(id: string): void;
  remove(id: string): void;
  /** A page's title, for its chip. */
  titleOf(id: string): string;
}

export const PagePickContext = createContext<PagePick | null>(null);
export const usePagePick = (): PagePick | null => useContext(PagePickContext);

/** The same pages in the same order are the same set. */
export const samePages = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
