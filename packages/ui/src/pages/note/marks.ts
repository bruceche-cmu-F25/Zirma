/** Source marks (docs/design/notes-agent.md §3.7): a small cube in Zirma's colour at the right of a block Zirma wrote,
 * on the first block of each write only (a page drafted at once is not marked all over). The home node says which
 * blocks are Zirma's by their fingerprints (PageDetail.marks); a block the user changed has another fingerprint, so
 * its mark goes as they type. Pointing at a reply in Zirma's panel lights the blocks that reply wrote (§3.2). */
import type { Node as PmNode } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { blockPrint } from "@zirma/module-notes/markdown";
import type { PageMark } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { nodeToBlock } from "./schema.ts";

export interface MarksState {
  /** Zirma's blocks on the page, by fingerprint. */
  marks: ReadonlyMap<string, PageMark>;
  /** The run whose reply is pointed at in the panel: its blocks are lit. */
  lit: string | null;
}

export const marksKey = new PluginKey<MarksState>("note-marks");

/** The fingerprint of one of the editor's blocks; none for an empty line or a rule. */
export function nodePrint(node: PmNode): string | null {
  const block = nodeToBlock(node);
  return block ? blockPrint(block) : null;
}

/** The mark: a small cube, Zirma's tesseract reduced to the one cube that still reads at this size. */
const CUBE = "M10 2.5l6.5 3.75v7.5L10 17.5l-6.5-3.75v-7.5zM3.5 6.25L10 10l6.5-3.75M10 10v7.5";

function markButton(mark: PageMark, open: (mark: PageMark) => void): HTMLElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "nt-mark";
  button.contentEditable = "false";
  const label = t(mark.conversation ? "notes.mark.talk" : "notes.mark.history");
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${CUBE}"/></svg>`;
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", () => open(mark));
  return button;
}

/** `open`: a mark was clicked; read when it is, so the page's latest handler answers. */
export function marksPlugin(open: () => ((mark: PageMark) => void) | undefined): Plugin<MarksState> {
  return new Plugin<MarksState>({
    key: marksKey,
    state: {
      init: () => ({ marks: new Map(), lit: null }),
      apply: (tr, value) => {
        const meta = tr.getMeta(marksKey) as Partial<MarksState> | undefined;
        return meta ? { ...value, ...meta } : value;
      },
    },
    props: {
      decorations(state) {
        const { marks, lit } = marksKey.getState(state)!;
        if (!marks.size) return null;
        const found: Decoration[] = [];
        // The write the block above belongs to: a block of the same write is not marked again.
        let above: string | null = null;
        state.doc.forEach((node, offset) => {
          const fp = nodePrint(node);
          if (!fp) return;
          const mark = marks.get(fp);
          if (!mark) { above = null; return; }
          if (lit && mark.run === lit) found.push(Decoration.node(offset, offset + node.nodeSize, { "data-lit": "" }));
          if (above !== mark.entry) {
            // In a block of text the mark sits at the start of its first line, so it lines up with that line; a list,
            // a table or a picture has it just before.
            const at = node.isTextblock ? offset + 1 : offset;
            found.push(Decoration.widget(at, () => markButton(mark, (clicked) => open()?.(clicked)), {
              side: node.isTextblock ? -1 : 1, key: `mark:${mark.entry}:${fp}:${!!mark.conversation}`, ignoreSelection: true, stopEvent: () => true,
            }));
          }
          above = mark.entry;
        });
        return DecorationSet.create(state.doc, found);
      },
    },
  });
}

/** The marks as the plugin keeps them. */
export const marksByPrint = (marks: readonly PageMark[] | undefined): ReadonlyMap<string, PageMark> => new Map((marks ?? []).map((mark) => [mark.fp, mark]));
