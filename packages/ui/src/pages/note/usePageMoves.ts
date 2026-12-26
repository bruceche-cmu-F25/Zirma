/** Pages this window has just made, renamed or moved: opened before the home node's page list has them. And the open
 * page renamed or moved elsewhere, which the window goes with (`useWent`). The order of the pages under one follows it
 * in the notes themselves (follow.ts). */
import { useEffect, useRef, useState } from "react";
import { movedPath } from "@zirma/module-notes/moves";
import { pageMoves } from "./pageMoves.ts";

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

/** Where the page opened as `at` is now, when this window heard that it, or a page it is under, was renamed or moved
 * since; null when it was not. Forgotten when the page is left: another page may be made under the name it had. */
export function useWent(at: string | null): string | null {
  const [went, setWent] = useState<{ from: string; to: string } | null>(null);
  useEffect(() => {
    if (at === null) return;
    const stop = pageMoves.onMove((move) => setWent((was) => {
      const to = movedPath(was?.from === at ? was.to : at, move);
      return to === null ? was : { from: at, to };
    }));
    return () => { stop(); setWent(null); };
  }, [at]);
  return went && went.from === at ? went.to : null;
}
