/** The pages renamed or moved while this window is open: in it, in another window, on another device, by Zirma. A
 * page's id is its path, so a page gets another one whenever a page above it does. The home node tells of each move in
 * its events, in order and with none left out after a drop, so what this window holds by a page's id follows it from
 * here: words not saved when their page closed (heldEdits.ts), the save of the page being written (usePageSave.ts),
 * and the page that is open (usePageMoves.ts `useWent`). */
import { moveOf, type Move } from "@zirma/module-notes/moves";
import type { PageDetail } from "@zirma/module-notes/types";
import type { CoreEvent } from "@zirma/protocol";

export class PageMoves {
  private readonly listeners = new Set<(move: Move) => void>();

  /** An event as it arrives (App.tsx). */
  heard(event: Pick<CoreEvent, "kind" | "payload">): void {
    const move = moveOf(event);
    if (move) for (const listener of [...this.listeners]) listener(move);
  }

  onMove(listener: (move: Move) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}

/** The moves this window hears of. */
export const pageMoves = new PageMoves();

/** A page as it was read, under the id it has now. */
export function movedPage(page: PageDetail, id: string): PageDetail {
  const at = id.lastIndexOf("/");
  return id === page.id ? page : { ...page, id, title: id.slice(at + 1), parent: at === -1 ? null : id.slice(0, at) };
}
