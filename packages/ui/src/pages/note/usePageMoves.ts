/** Pages this window has just made, renamed or moved: opened before the home node's page list has them. The order of
 * the pages under one follows it in the notes themselves (follow.ts). */
import { useRef } from "react";

export interface PageMoves {
  /** Whether the page was made, renamed or moved here a few seconds ago: it counts as there, so it opens at once
   * instead of Recent (or the "gone" banner) flashing first. */
  isKnown(id: string): boolean;
  /** Opens a page this window has just made or moved. */
  openNew(id: string): void;
  /** Opens the page `from` became (moved or renamed, by this window, a yes to a proposal or a tidying). */
  openMoved(from: string, to: string): void;
}

export function usePageMoves({ go }: { go(page: string, item?: string): void }): PageMoves {
  const known = useRef(new Map<string, number>());
  const openNew = (id: string) => {
    known.current.set(id, Date.now());
    go("note.list", id);
  };
  return {
    isKnown: (id) => Date.now() - (known.current.get(id) ?? 0) < 5000,
    openNew,
    openMoved: (_from, to) => openNew(to),
  };
}
