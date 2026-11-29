/** Asking Zirma about words selected on a page (docs/design/notes-zirma.md 2.4): what the selection is in the page's
 * own Markdown, and a soft mark that keeps the words in view while the question is written and answered (the
 * editor's own selection is gone once the cursor is in the bar). The mark is a decoration: it is never saved. */
import type { EditorState } from "prosemirror-state";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { writeBlocks } from "@zirma/module-notes/markdown";
import { docToBlocks, schema } from "./schema.ts";

/** What a run is handed of a selection at most (core `SELECTED_TEXT`); a longer one is clipped, and Zirma reads the
 * page for the rest. */
export const SELECTED_MAX = 4000;

/** Words selected on a page: their source as the file would have it, and where they are. */
export interface Selected {
  text: string;
  /** How many lines it spans, for the bar ("3 lines from …"). */
  lines: number;
  from: number;
  to: number;
}

const textish = (type: unknown) => type === schema.nodes.code_block || type === schema.nodes.raw;

/** The selected words as Markdown, the way the page's file has them, so a change Zirma proposes can name them
 * exactly. Within one block: only the words (no `- ` or `## ` before them, which the file has around more words).
 * Across blocks: the blocks as written. Null when nothing is selected. */
export function selectedSource(state: EditorState): Selected | null {
  const { from, to, empty, $from, $to } = state.selection;
  if (empty) return null;
  let text = "";
  try {
    if ($from.sameParent($to) && $from.parent.isTextblock) {
      text = textish($from.parent.type)
        ? state.doc.textBetween(from, to, "\n")
        : writeBlocks(docToBlocks(schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, $from.parent.content.cut($from.parentOffset, $to.parentOffset)))));
    } else {
      text = writeBlocks(docToBlocks(schema.nodes.doc.create(null, state.doc.slice(from, to).content)));
    }
  } catch {
    text = "";
  }
  if (!text.trim()) text = state.doc.textBetween(from, to, "\n", " ");
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return null;
  const lines = text.split("\n").filter((line) => line.trim()).length;
  return { text: text.length > SELECTED_MAX ? `${text.slice(0, SELECTED_MAX - 1)}…` : text, lines, from, to };
}

/** The words a question is about, marked while it is written and answered. Meta: a range to mark, or null. */
export const askedKey = new PluginKey<{ from: number; to: number } | null>("asked");

export function askedPlugin(): Plugin {
  return new Plugin<{ from: number; to: number } | null>({
    key: askedKey,
    state: {
      init: () => null,
      apply(tr, range) {
        const meta = tr.getMeta(askedKey) as { from: number; to: number } | null | undefined;
        if (meta !== undefined) return meta;
        if (!range || !tr.docChanged) return range;
        // The words move with what is typed around them; gone when they are deleted.
        const from = tr.mapping.map(range.from, 1), to = tr.mapping.map(range.to, -1);
        return from < to ? { from, to } : null;
      },
    },
    props: {
      decorations(state) {
        const range = askedKey.getState(state);
        return range ? DecorationSet.create(state.doc, [Decoration.inline(range.from, range.to, { class: "nt-asked" })]) : null;
      },
    },
  });
}
