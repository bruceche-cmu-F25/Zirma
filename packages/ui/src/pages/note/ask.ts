/** Asking Zirma about words selected on a page (docs/design/notes-zirma.md 2.4): what the selection is in the page's
 * own Markdown, and a soft mark that keeps the words in view while the question is written and answered (the
 * editor's own selection is gone once the cursor is in the bar). The mark is a decoration: it is never saved. */
import { Slice, type Node as PmNode } from "prosemirror-model";
import type { EditorState, Transaction } from "prosemirror-state";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { readBlocks, writeBlocks } from "@zirma/module-notes/markdown";
import { blocksToDoc, docToBlocks, schema } from "./schema.ts";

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
 * Across blocks: the blocks as written. Null when nothing is selected. `range`: other words than the selection (the
 * ones asked about, as they read now). */
export function selectedSource(state: EditorState, range?: { from: number; to: number }): Selected | null {
  const { from, to } = range ?? state.selection;
  if (from >= to) return null;
  const $from = state.doc.resolve(from), $to = state.doc.resolve(to);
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

/** What the user asks of selected words (notes-zirma.md 2.6): one click to explain or translate them, or a question
 * written in the bar. */
export type AskKind = "explain" | "translate" | "ask";

/** Where a translation of `text` goes: mostly Chinese to English, mostly Latin script to Chinese, any other writing
 * to the app's language. Counted by words: a Chinese character against a Latin word (a few names in a Chinese line
 * do not make it English). */
export function translateTo(text: string, app: "zh" | "en"): "zh" | "en" {
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0, latin = text.match(/\p{Script=Latin}+/gu)?.length ?? 0;
  if (han && han >= latin) return "en";
  if (latin) return "zh";
  return app;
}

/** The asked words' block ends here: the answer to them is drawn after it, in the page (not inside a table cell or
 * a callout: after the top block that holds them). */
export function afterAsked(doc: PmNode, to: number): number {
  const $to = doc.resolve(Math.min(to, doc.content.size));
  return $to.depth >= 1 ? $to.after(1) : to;
}

/** Markdown as nodes of this editor. */
function nodesOf(markdown: string): PmNode {
  return blocksToDoc(readBlocks(markdown.trim()));
}

/** The asked words replaced by `markdown` (a translation): within one line, its words in place of them; across
 * lines, its blocks. Null when there is nothing to put. */
export function replaceAsked(state: EditorState, range: { from: number; to: number }, markdown: string): Transaction | null {
  const doc = nodesOf(markdown);
  if (!doc.childCount || !doc.textContent.trim()) return null;
  const $from = state.doc.resolve(range.from), $to = state.doc.resolve(range.to);
  const inline = $from.sameParent($to) && $from.parent.isTextblock && doc.childCount === 1 && doc.firstChild!.isTextblock;
  const tr = state.tr;
  if (inline) tr.replaceWith(range.from, range.to, doc.firstChild!.content);
  else tr.replaceRange(range.from, range.to, new Slice(doc.content, 0, 0));
  return tr;
}

/** `markdown` put after the asked words' block, leaving them as they are: a translation beside its original, or an
 * answer kept in the page as a quote (`quote`: each line of words becomes a quote line). */
export function insertAfterAsked(state: EditorState, range: { from: number; to: number }, markdown: string, quote = false): Transaction | null {
  const doc = nodesOf(markdown);
  if (!doc.childCount || !doc.textContent.trim()) return null;
  const nodes: PmNode[] = [];
  // Under a list item, one line of words is another item like it (a translation stays in its list).
  const block = state.doc.resolve(range.to).node(1);
  const item = !quote && block?.type === schema.nodes.item && doc.childCount === 1 && doc.firstChild!.type === schema.nodes.paragraph;
  doc.forEach((node) => nodes.push(
    quote && node.type === schema.nodes.paragraph ? schema.nodes.quote.create(null, node.content)
      : item ? schema.nodes.item.create({ ...block!.attrs, ...("checked" in block!.attrs ? { checked: false } : {}) }, node.content) : node));
  return state.tr.insert(afterAsked(state.doc, range.to), nodes);
}

/** The words a question is about, marked while it is written and answered. Meta: a range to mark, or null. */
export const askedKey = new PluginKey<{ from: number; to: number } | null>("asked");

/** `card`: the answer to the asked words, when there is one to show (Notes' answer card), drawn under their block. */
export function askedPlugin(card: () => HTMLElement | null = () => null): Plugin {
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
        if (!range) return null;
        const host = card();
        return DecorationSet.create(state.doc, [
          Decoration.inline(range.from, range.to, { class: "nt-asked" }),
          ...(host ? [Decoration.widget(afterAsked(state.doc, range.to), host, { side: 1, key: "answer", ignoreSelection: true, stopEvent: () => true })] : []),
        ]);
      },
    },
  });
}
