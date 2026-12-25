/** Pages this window has just made, renamed or moved: opened before the home node's page list has them, and on a
 * desk followed by what is out there (onDesk.ts `movedTo`). The order of the pages under one follows it in the notes
 * themselves (follow.ts). */
import { useRef } from "react";
import type { NotesPart } from "./Notes.tsx";

export interface PageMoves {
  /** Whether the page was made, renamed or moved here a few seconds ago: it counts as there, so it opens at once
   * instead of Recent (or the "gone" banner) flashing first. */
  isKnown(id: string): boolean;
  /** A page renamed or moved from here: on a desk, what is out follows it, whether this is its side or a sheet in its
   * middle. */
  followed(from: string, to: string): void;
  /** Opens a page this window has just made or moved. */
  openNew(id: string): void;
  /** Opens the page `from` became (moved or renamed, by this window, a yes to a proposal or a tidying): what follows a
   * page follows it first. A sheet of a desk only follows it: it shows the page still, or by now another one the user went
   * to, which the answer coming late is no reason to leave. */
  openMoved(from: string, to: string): void;
}

export function usePageMoves({ go, part }: { go(page: string, item?: string): void; part?: NotesPart }): PageMoves {
  // On a desk the side and its sheets keep one list (NotesShared): a page moved in the side counts as there for them.
  const known = useRef(part?.shared.known ?? new Map<string, number>());
  const followed = (from: string, to: string) => {
    if (part?.role === "side") know(to);
    if (from === to) return;
    if (part?.role === "side") part.tree.moved(from, to);
    else part?.moved(from, to);
  };
  const know = (id: string) => known.current.set(id, Date.now());
  const openNew = (id: string) => {
    know(id);
    go("note.list", id);
  };
  return {
    isKnown: (id) => Date.now() - (known.current.get(id) ?? 0) < 5000,
    followed,
    openNew,
    openMoved: (from, to) => { followed(from, to); if (part?.role === "sheet") know(to); else openNew(to); },
  };
}
