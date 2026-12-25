/** Where a page was read and written (docs/design/desk.md §3.2 step 2, §9): the block at the top of its scroller and how
 * far into it, and the cursor if the page was being written in. Told by the blocks themselves, not by pixels alone, so
 * it holds when the window is another width or the page grew above: a block is found again by what it says
 * (`nodePrint`), else by where it stood. No model, nothing guessed: what cannot be found again is left where the page
 * opens. */
import type { Node as PmNode } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { nodePrint } from "./marks.ts";

/** One top-level block: where it stood, and what it says. */
export interface BlockAt { block: number; print: string | null }
export interface NotePlace {
  /** The block at the top of the scroller, and how many pixels of it were above the top. */
  top: BlockAt & { dy: number };
  /** The cursor, if it was in the words: its block, and how far into that block. */
  caret?: BlockAt & { at: number };
}

const blocksOf = (doc: PmNode) => {
  const out: { node: PmNode; pos: number }[] = [];
  doc.forEach((node, pos) => out.push({ node, pos }));
  return out;
};

/** The block at `at` still, or the one nearest it that says the same, or the one at `at` if nothing says it. */
function find(doc: PmNode, at: BlockAt): { node: PmNode; pos: number } | null {
  const blocks = blocksOf(doc);
  if (!blocks.length) return null;
  if (at.print) {
    for (let step = 0; step < blocks.length; step++) {
      for (const index of step ? [at.block - step, at.block + step] : [at.block]) {
        const one = blocks[index];
        if (one && nodePrint(one.node) === at.print) return one;
      }
    }
  }
  return blocks[Math.min(Math.max(at.block, 0), blocks.length - 1)] ?? null;
}

/** Where the page stands in `scroller` now; null before it has any blocks. `caret`: the cursor is in the words. */
export function placeOf(view: EditorView, scroller: HTMLElement, caret: boolean): NotePlace | null {
  const blocks = blocksOf(view.state.doc);
  const edge = scroller.getBoundingClientRect().top;
  let top: NotePlace["top"] | null = null;
  for (let index = 0; index < blocks.length; index++) {
    const dom = view.nodeDOM(blocks[index].pos) as HTMLElement | null;
    if (!dom?.getBoundingClientRect) continue;
    const box = dom.getBoundingClientRect();
    if (box.bottom > edge || index === blocks.length - 1) {
      top = { block: index, print: nodePrint(blocks[index].node), dy: Math.round((edge - box.top) * 10) / 10 };
      break;
    }
  }
  if (!top) return null;
  if (!caret) return { top };
  const { $head } = view.state.selection;
  if ($head.depth < 1) return { top };
  const block = $head.index(0);
  return { top, caret: { block, print: nodePrint($head.node(1)), at: $head.pos - $head.before(1) } };
}

/** Scrolls `scroller` back to `place`, and puts the cursor back if it is told. False if its block is not there yet. */
export function goTo(view: EditorView, scroller: HTMLElement, place: NotePlace): boolean {
  const top = find(view.state.doc, place.top);
  const dom = top ? view.nodeDOM(top.pos) as HTMLElement | null : null;
  if (!dom?.getBoundingClientRect) return false;
  // Less than nothing: the block stood below the edge, with the page's title or a gap above it.
  scroller.scrollTop += dom.getBoundingClientRect().top - scroller.getBoundingClientRect().top + place.top.dy;
  if (place.caret) {
    const block = find(view.state.doc, place.caret);
    if (block) {
      const pos = Math.min(block.pos + Math.max(place.caret.at, 1), block.pos + block.node.nodeSize - 1);
      try {
        view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
      } catch { /* a block with no place for a cursor: the scroll alone */ }
    }
  }
  return true;
}
