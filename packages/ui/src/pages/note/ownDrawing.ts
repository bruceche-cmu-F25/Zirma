import type { NodeView, ViewMutationRecord } from "prosemirror-view";

/** Whether a change in a block's DOM is its view's own drawing (its marker, its title, its button), which the editor is
 * to leave alone. A block put into it or taken out of it is not: on a phone the editor lets Enter split the line in
 * the DOM first, then takes that back and splits the page's words. Not told of it, it kept the half the phone had
 * moved out of the words as deleted, and the block the phone made stayed in the row. (A view changes its own children
 * only while the editor redraws it, when nothing is watched.) */
export function ownDrawing(view: NodeView, mutation: ViewMutationRecord): boolean {
  if (mutation.type === "selection" || view.contentDOM?.contains(mutation.target)) return false;
  return !(mutation.type === "childList" && mutation.target === view.dom);
}
