/** Pages brought into a question (docs/design/notes-agent.md §3.5): picked in the input itself, shown there as chips,
 * sent with each message as its scope (ViewContext.scope), so Zirma answers from those pages alone. One set for the
 * whole window: the bar under the page and Zirma's panel show and change the same chips, and the 规整 row in the notes
 * tree picks into it too.
 *
 * The page that offers pages (the notes page) says which there are, which to suggest and what a set is called
 * (`PageOffer`); without an offer there is no 「页」 button, but a conversation about some pages still shows them. */
import { createContext, useContext, useSyncExternalStore, type DragEvent } from "react";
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
  /** Ways to start a page (the user's own, notes-agent.md §3.3b): offered above the input once something is put in
   * it and nothing is typed; files sent with no words go as the first. */
  begin: readonly string[];
  /** Examples of what can be asked, one shown in the panel's empty input at a time (§3.3b #3); the bar under the page
   * keeps saying what it is for (finding a page, or asking). */
  hints: readonly string[];
}

/** Chooses the example the panel's empty input shows: the next one each time another page is opened, the same one
 * while it stays open (no flicker). The offer is made again whenever the open page's words or any page's save time
 * change, so the choice goes by the page and the examples' words, never by the offer object (going by it changed the
 * example on every keystroke and every save). */
export function hintPicker(): (hints: readonly string[] | undefined, at: string | null | undefined) => string | null {
  let turn = 0;
  let shown: { at: string | null; words: string; hint: string } | null = null;
  return (hints, at) => {
    if (!hints?.length) return null;
    const words = hints.join("\n");
    const page = at ?? null;
    if (shown?.at === page && shown.words === words) return shown.hint;
    const hint = hints[turn++ % hints.length];
    shown = { at: page, words, hint };
    return hint;
  };
}
const pickHint = hintPicker();
export function useHint(offer: PageOffer | null | undefined): string | null {
  return pickHint(offer?.hints, offer?.at);
}

/* The first time the 「页」 button is shown, a small tip beside it (§3.3b #5); gone once it is closed or the button
 * used, on this computer for good. */
const TIP_KEY = "zirma.tip.pages";
const tipListeners = new Set<() => void>();
let tipGone = (() => { try { return localStorage.getItem(TIP_KEY) === "1"; } catch { return true; } })();
export function dismissPagesTip(): void {
  if (tipGone) return;
  tipGone = true;
  try { localStorage.setItem(TIP_KEY, "1"); } catch { /* not kept: shown again next time */ }
  for (const listener of tipListeners) listener();
}
export function usePagesTip(): boolean {
  return !useSyncExternalStore((listener) => { tipListeners.add(listener); return () => { tipListeners.delete(listener); }; }, () => tipGone);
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

/** What a page dragged from the notes tree carries: its id. The tree reorders by it, and an input takes it as a chip. */
export const DRAG_PAGE = "application/x-zirma-note";
/** Carried besides DRAG_PAGE by a page that can be laid on a long-term thing's Desk (not a folder only, nor its cover):
 * the Desk offers its places only for one (a drag's words cannot be read before it is let go). */
export const DRAG_SHEET = "application/x-zirma-sheet";

/** An input's drop handlers with pages taken too (notes-agent.md §3.5): a page dragged from the tree onto it becomes one
 * of the picked pages; anything else (files) goes to `files`. */
export function withPageDrop(pick: PagePick | null, files: { onDrop(event: DragEvent): void; onDragOver(event: DragEvent): void }) {
  const takes = (event: DragEvent) => !!pick?.offer && event.dataTransfer.types.includes(DRAG_PAGE);
  return {
    onDragOver(event: DragEvent) {
      if (!takes(event)) { files.onDragOver(event); return; }
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    onDrop(event: DragEvent) {
      if (!takes(event)) { files.onDrop(event); return; }
      event.preventDefault();
      const id = event.dataTransfer.getData(DRAG_PAGE);
      if (id && pick!.offer!.pages.some((page) => page.id === id) && !pick!.picked.includes(id)) pick!.toggle(id);
    },
  };
}
