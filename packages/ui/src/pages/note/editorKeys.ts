/** The keys of a page being written (Enter, Backspace and Tab as a page expects them, marks, undo), Markdown turned
 * into what it means as it is typed (docs/research/notes-editor.md 3.2), and the empty line kept at the page's end. */
import { chainCommands, exitCode, setBlockType, splitBlock, splitBlockAs, toggleMark } from "prosemirror-commands";
import { redo, undo } from "prosemirror-history";
import { InputRule, inputRules, textblockTypeInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import type { Node as PmNode } from "prosemirror-model";
import { Plugin, TextSelection, type Command } from "prosemirror-state";
import { schema } from "./schema.ts";
import { cellAt, tableCommands } from "./blocks.tsx";

/** Code and blocks kept as written: their words are text, typed as they are. */
export const isTextish = (node: PmNode) => node.type === schema.nodes.code_block || node.type === schema.nodes.raw;

const enter: Command = (state, dispatch) => {
  const { $from } = state.selection;
  const node = $from.parent;
  // In a table: the cell below (a new row past the last).
  if (cellAt(state)) return tableCommands.down(state, dispatch);
  if (isTextish(node)) { dispatch?.(state.tr.insertText("\n").scrollIntoView()); return true; }
  if (node.type === schema.nodes.item) {
    // An empty item ends the list.
    if (!node.content.size) return setBlockType(schema.nodes.paragraph)(state, dispatch);
    return splitBlockAs(() => ({ type: schema.nodes.item, attrs: { ...node.attrs, checked: false, number: (node.attrs.number as number) + 1 } }))(state, dispatch);
  }
  return splitBlock(state, dispatch);
};

/** At the start of a heading, item, quote or code: it becomes words first, then joins the block above. */
const backspace: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0 || $from.parent.type === schema.nodes.paragraph) return false;
  // At the start of a cell nothing joins across cells.
  if ($from.parent.type === schema.nodes.table_cell) return true;
  return setBlockType(schema.nodes.paragraph)(state, dispatch);
};

function indent(by: 1 | -1): Command {
  return (state, dispatch) => {
    const { $from } = state.selection;
    const node = $from.parent;
    if (node.type !== schema.nodes.item) return false;
    const index = $from.index(0);
    const above = index > 0 ? state.doc.child(index - 1) : null;
    const most = above?.type === schema.nodes.item ? (above.attrs.depth as number) + 1 : 0;
    const depth = Math.max(0, Math.min(most, (node.attrs.depth as number) + by));
    if (depth === node.attrs.depth) return true;
    dispatch?.(state.tr.setNodeMarkup($from.before(1), undefined, { ...node.attrs, depth }));
    return true;
  };
}

/** Tab where it is neither a table cell nor a list item. In code, a tab. In words, a tab between words only: one at
 * the start of a line would make the line code once saved as Markdown. Either way the keys stay in the page, never
 * jumping to the next button. */
const tab: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if (isTextish($from.parent) || $from.parent.inlineContent && $from.parentOffset > 0) dispatch?.(state.tr.insertText("\t"));
  return true;
};

export const keys = keymap({
  Enter: enter,
  "Shift-Enter": chainCommands(exitCode, (state, dispatch) => { dispatch?.(state.tr.insertText("\n")); return true; }),
  Backspace: backspace,
  Tab: chainCommands(tableCommands.move(1), indent(1), tab),
  "Shift-Tab": chainCommands(tableCommands.move(-1), indent(-1), () => true),
  "Mod-b": toggleMark(schema.marks.strong),
  "Mod-i": toggleMark(schema.marks.em),
  "Mod-e": toggleMark(schema.marks.code),
  "Mod-Shift-x": toggleMark(schema.marks.strike),
  "Mod-Shift-h": toggleMark(schema.marks.highlight),
  "Mod-z": undo,
  "Shift-Mod-z": redo,
  "Mod-y": redo,
});

/* ── Markdown as it is typed, at the start of a line ── */

function toItem(pattern: RegExp, attrs: (match: RegExpMatchArray) => Record<string, unknown>) {
  return textblockTypeInputRule(pattern, schema.nodes.item, attrs);
}

export const rules = inputRules({
  rules: [
    textblockTypeInputRule(/^(#{1,3})\s$/, schema.nodes.heading, (match) => ({ level: match[1].length })),
    toItem(/^\[( |x)?\]\s$/, (match) => ({ list: "task", depth: 0, checked: match[1] === "x" })),
    toItem(/^[-*+]\s$/, () => ({ list: "bullet", depth: 0 })),
    toItem(/^(\d+)\.\s$/, (match) => ({ list: "ordered", depth: 0, number: Number(match[1]) })),
    textblockTypeInputRule(/^>\s$/, schema.nodes.quote),
    textblockTypeInputRule(/^```$/, schema.nodes.code_block),
    // `---` on a line of its own: a rule, and the cursor in a new line under it.
    new InputRule(/^---$/, (state, _match, start, end) => {
      const $start = state.doc.resolve(start);
      if ($start.parent.type !== schema.nodes.paragraph || $start.parent.content.size !== end - start) return null;
      const before = $start.before();
      const tr = state.tr.replaceWith(before, $start.after(), [schema.nodes.rule.create(), schema.nodes.paragraph.create()]);
      return tr.setSelection(TextSelection.create(tr.doc, before + 2));
    }, { undoable: true }),
    // `[[name]]`: a link to a page, one piece.
    new InputRule(/\[\[([^[\]\n|]+)(?:\|([^[\]\n]+))?\]\]$/, (state, match, start, end) => {
      if (isTextish(state.doc.resolve(start).parent)) return null;
      return state.tr.replaceWith(start, end, schema.nodes.wiki.create({ target: match[1].trim(), alias: match[2] ?? null, raw: "" }));
    }),
    new InputRule(/\*\*([^*\n]+)\*\*$/, (state, match, start, end) => state.tr.replaceWith(start, end, schema.text(match[1], [schema.marks.strong.create()]))),
    new InputRule(/(?:^|[^`])`([^`\n]+)`$/, (state, match, _start, end) => {
      // The match may begin with the character before the opening backtick; only the backtick and the words go.
      const from = end - match[1].length - 1;
      return state.tr.replaceWith(from, end, schema.text(match[1], [schema.marks.code.create()]));
    }),
  ],
});

/** Only one block may claim the space of an empty line at the end: a click below the last block lands in a new
 * empty line there, never in a code block or a kept-as-written block. */
export const trailing = new Plugin({
  appendTransaction(_transactions, _old, state) {
    const last = state.doc.lastChild;
    if (last && last.type === schema.nodes.paragraph) return null;
    return state.tr.insert(state.doc.content.size, schema.nodes.paragraph.create()).setMeta("addToHistory", false);
  },
});
