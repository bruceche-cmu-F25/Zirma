/** Math in a page, drawn (notes.md 4.12 kept math as written, "drawing it is for later"; docs/research/notes-editor.md
 * 3.1). The file never changes for it: a block `$$…$$` stays a block kept as written, shown as its formula until the
 * cursor goes into it, when its source is there to edit; an inline `$…$` stays one piece, its formula shown and its
 * source in the tooltip. KaTeX is loaded the first time a page has math, so other pages do not wait for it. */
import { NodeSelection, Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "prosemirror-view";
import type { Node as PmNode } from "prosemirror-model";
import { schema } from "./schema.ts";
import { quietly } from "../../failure.ts";

/** The formula of a block that is only `$$…$$`; null for any other block kept as written. */
export function blockMath(text: string): string | null {
  const found = /^\s*\$\$([\s\S]*?)\$\$\s*$/.exec(text);
  return found && found[1].trim() ? found[1].trim() : null;
}

/** The formula of an inline piece `$…$` (or `$$…$$` in a line), and whether it is drawn on its own line. */
export function inlineMath(raw: string): { tex: string; display: boolean } | null {
  const display = /^\$\$([\s\S]+)\$\$$/.exec(raw);
  if (display) return display[1].trim() ? { tex: display[1].trim(), display: true } : null;
  const found = /^\$([^$][\s\S]*)\$$/.exec(raw);
  return found && found[1].trim() ? { tex: found[1].trim(), display: false } : null;
}

type Katex = typeof import("katex").default;
let loading: Promise<Katex> | null = null;
/** KaTeX and its stylesheet, once. */
function katex(): Promise<Katex> {
  loading ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(([module]) => module.default);
  return loading;
}

/** Draws a formula into `into`; until KaTeX is there (or if it cannot be had), the source is shown. A formula KaTeX
 * cannot read is drawn with its mistake marked, never thrown. */
export function drawMath(into: HTMLElement, tex: string, display: boolean): void {
  into.textContent = display ? `$$${tex}$$` : `$${tex}$`;
  into.dataset.tex = tex;
  // Not loaded (offline, say): the source stays shown, and nothing is lost.
  void quietly(katex().then((found) => {
    if (into.dataset.tex !== tex) return;
    found.render(tex, into, { displayMode: display, throwOnError: false, strict: "ignore", output: "htmlAndMathml" });
  }), "best-effort");
}

/** The block kept as written that the cursor is in, marked `nt-editing`: a formula shows its source there. */
export const editingRaw = new Plugin({
  props: {
    decorations(state) {
      const { selection } = state;
      if (selection instanceof NodeSelection && selection.node.type === schema.nodes.raw) {
        return DecorationSet.create(state.doc, [Decoration.node(selection.from, selection.to, { class: "nt-editing" })]);
      }
      const { $from } = selection;
      if ($from.depth < 1 || $from.node(1).type !== schema.nodes.raw) return null;
      const at = $from.before(1);
      return DecorationSet.create(state.doc, [Decoration.node(at, at + $from.node(1).nodeSize, { class: "nt-editing" })]);
    },
  },
});

/** A block kept as written: its source, and when it is only a formula, the formula drawn above it, shown instead of
 * the source while the cursor is elsewhere. A click on the formula puts the cursor at the end of its source. */
export class RawView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private preview: HTMLElement;
  private tex: string | null = null;
  constructor(node: PmNode, view: EditorView, getPos: () => number | undefined) {
    this.dom = document.createElement("div");
    this.dom.className = "nt-rawblock";
    this.preview = document.createElement("div");
    this.preview.className = "nt-math";
    this.preview.contentEditable = "false";
    this.preview.addEventListener("mousedown", (event) => {
      const pos = getPos();
      if (pos === undefined) return;
      event.preventDefault();
      const end = pos + 1 + view.state.doc.nodeAt(pos)!.content.size;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
      view.focus();
    });
    const pre = document.createElement("pre");
    pre.className = "nt-raw";
    this.contentDOM = document.createElement("code");
    pre.append(this.contentDOM);
    this.dom.append(this.preview, pre);
    this.draw(node);
  }
  private draw(node: PmNode) {
    const tex = blockMath(node.textContent);
    if (tex === this.tex) return;
    this.tex = tex;
    this.dom.toggleAttribute("data-math", tex !== null);
    if (tex === null) this.preview.replaceChildren();
    else drawMath(this.preview, tex, true);
  }
  update(node: PmNode) {
    if (node.type !== schema.nodes.raw) return false;
    this.draw(node);
    return true;
  }
  stopEvent(event: Event) { return this.preview.contains(event.target as Node); }
  ignoreMutation(mutation: MutationRecord | { type: "selection"; target: Node }) {
    return mutation.type !== "selection" && !this.contentDOM.contains(mutation.target as Node);
  }
}
