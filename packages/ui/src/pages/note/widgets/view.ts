/** A component on a folder's cover (docs/design/workbench.md §4.1): there, a code block whose language is `zirma`
 * and whose words say `widget: <name>` is drawn as that component by the notes' editor, the way a web address is
 * drawn as a card. The file keeps the block as written; this is only how the cover looks. Anywhere else (the notes
 * page, the cover looked at as 「原文」) the block is the code block it is.
 *
 * The editor draws the frame and keeps the block's words under it, out of sight; what is inside the frame is React's
 * (Widget.tsx), handed over through `Faces`: the editor says which components are on the cover, the page draws each
 * into the place the editor made for it.
 *
 * The components sit in three places (§4.2): one strip, one main component, a column of small ones. `benchPlugin`
 * says which block goes where; bench.css lays them out. */
import type { Node as PmNode } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "prosemirror-view";
import { layoutBench, readWidget, SMALL_SHOWN, WIDGET_LANG, writeWidget, type Widget } from "@zirma/module-notes/markdown";
import { t } from "../../../i18n/index.ts";
import { schema } from "../schema.ts";

/** Where on a cover a component is; null for the moment before the cover has said. */
export type FacePlace = "strip" | "main" | "small" | null;

/** One component on the page, as the editor hands it to be drawn. */
export interface Face {
  id: number;
  /** Where it is drawn: an element of the editor's, kept out of the words. */
  host: HTMLElement;
  widget: Widget;
  place: FacePlace;
  /** Writes the component's block anew (a door added): the page saves, as when its words change. */
  change(next: Widget): void;
}

/** The page's side: it draws what is put, until it is dropped. */
export interface Faces { put(face: Face): void; drop(id: number): void }

/** A transaction that came from a component (not from typing): the page is saved at once. */
export const widgetKey = new PluginKey("note-widget");

const isWidgetBlock = (node: PmNode) => node.type === schema.nodes.code_block && String(node.attrs.lang).trim().toLowerCase() === WIDGET_LANG;
/** The component a block of the editor's is, if it is one. */
export const widgetOfNode = (node: PmNode): Widget | null => (isWidgetBlock(node) ? readWidget(node.textContent) : null);

const placeOf = (decorations: readonly Decoration[]): FacePlace =>
  (decorations.find((one) => (one.spec as { place?: FacePlace }).place)?.spec as { place?: FacePlace } | undefined)?.place ?? null;

let count = 0;

/** A component: its face (drawn by the page); the block's words stay in the document, under it and unseen. */
class WidgetView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private readonly id = ++count;
  private readonly host: HTMLElement;
  private text = "";
  private place: FacePlace = null;
  constructor(node: PmNode, private readonly view: EditorView, private readonly getPos: () => number | undefined, decorations: readonly Decoration[], private readonly faces: Faces) {
    this.dom = document.createElement("div");
    this.dom.className = "nt-widget";
    this.host = document.createElement("div");
    this.host.className = "nt-widget-face";
    this.host.contentEditable = "false";
    const pre = document.createElement("pre");
    pre.className = "nt-widget-source";
    pre.dataset.lang = WIDGET_LANG;
    this.contentDOM = document.createElement("code");
    pre.append(this.contentDOM);
    this.dom.append(this.host, pre);
    this.show(node, decorations, true);
  }
  private show(node: PmNode, decorations: readonly Decoration[], first = false): boolean {
    const text = node.textContent, place = placeOf(decorations);
    if (!first && text === this.text && place === this.place) return true;
    const widget = readWidget(text);
    if (!widget) return false;
    this.text = text;
    this.place = place;
    this.dom.dataset.kind = widget.kind;
    this.faces.put({ id: this.id, host: this.host, widget, place, change: (next) => this.write(writeWidget(next)) });
    return true;
  }
  /** The block's words replaced: the same block, so the component stays where it is. */
  private write(text: string) {
    const pos = this.getPos();
    const node = pos === undefined ? null : this.view.state.doc.nodeAt(pos);
    if (pos === undefined || !node || text === node.textContent) return;
    const tr = this.view.state.tr.setMeta(widgetKey, true);
    this.view.dispatch(text ? tr.replaceWith(pos + 1, pos + 1 + node.content.size, schema.text(text)) : tr.delete(pos + 1, pos + 1 + node.content.size));
  }
  /** Still a component (its words may have changed); a block that is one no longer is drawn again, as code. */
  update(node: PmNode, decorations: readonly Decoration[]) {
    return isWidgetBlock(node) && this.show(node, decorations);
  }
  destroy() { this.faces.drop(this.id); }
  /** What is pressed or typed in the face is the component's own. */
  stopEvent(event: Event) { return this.host.contains(event.target as Node); }
  /** The face is drawn by the page, and a selection made in it (a title's words) is not the editor's. */
  ignoreMutation(mutation: MutationRecord | { type: "selection"; target: Node }) {
    if (this.host.contains(mutation.target as Node)) return true;
    return mutation.type !== "selection" && !this.contentDOM.contains(mutation.target as Node);
  }
}

/** Any other code block of a cover, drawn as the editor draws code. One that becomes a component is drawn again, as
 * one. */
class CodeView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  constructor(node: PmNode) {
    this.dom = document.createElement("pre");
    this.contentDOM = document.createElement("code");
    this.dom.append(this.contentDOM);
    this.paint(node);
  }
  private paint(node: PmNode) {
    const lang = String(node.attrs.lang ?? "");
    if (lang) this.dom.dataset.lang = lang; else delete this.dom.dataset.lang;
  }
  update(node: PmNode) {
    if (node.type !== schema.nodes.code_block || widgetOfNode(node)) return false;
    this.paint(node);
    return true;
  }
}

/** How a code block of a cover is drawn: a component when it is one, else code. */
export function codeView(node: PmNode, view: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[], faces: Faces): NodeView {
  return widgetOfNode(node) ? new WidgetView(node, view, getPos, decorations, faces) : new CodeView(node);
}

/* ── A cover: three places ── */

const benchKey = new PluginKey<{ more: boolean }>("note-bench");

/** A paragraph with nothing in it: on a cover it takes no room. */
const isBlankLine = (node: PmNode) => node.type === schema.nodes.paragraph && !node.content.size;

/** On a cover: marks each block with its place, folds the small components past the first five into 「还有几个」,
 * and tells the page's own grid how many rows stand before and beside the main component (bench.css). */
export function benchPlugin(): Plugin<{ more: boolean }> {
  const read = (doc: PmNode, more: boolean) => {
    const blocks: Array<{ node: PmNode; offset: number }> = [];
    doc.forEach((node, offset) => blocks.push({ node, offset }));
    const layout = layoutBench(blocks.map((block) => widgetOfNode(block.node)));
    const hidden = more ? 0 : Math.max(0, layout.small.length - SMALL_SHOWN);
    const words = blocks.filter((block, index) => layout.places[index].at === "words" && !isBlankLine(block.node)).length;
    return { blocks, layout, hidden, lead: words + (layout.strip === null ? 0 : 1), rail: layout.small.length - hidden + (hidden ? 1 : 0) };
  };
  return new Plugin<{ more: boolean }>({
    key: benchKey,
    state: { init: () => ({ more: false }), apply: (tr, value) => (tr.getMeta(benchKey) as { more: boolean } | undefined) ?? value },
    props: {
      attributes(state) {
        const { lead, rail } = read(state.doc, benchKey.getState(state)!.more);
        // The rows before the main component and beside it are as tall as what is in them; one more, under the
        // column, takes what a taller main component needs, so the small ones stay together at the top.
        return { "data-bench": "", style: `--bench-rows: ${"auto ".repeat(lead + rail)}minmax(0, 1fr); --bench-span: ${rail + 1}` };
      },
      decorations(state) {
        const { blocks, layout, hidden } = read(state.doc, benchKey.getState(state)!.more);
        const marks: Decoration[] = [];
        blocks.forEach(({ node, offset }, index) => {
          const place = layout.places[index];
          const folded = place.at === "small" && place.folded && hidden > 0;
          marks.push(Decoration.node(offset, offset + node.nodeSize,
            { "data-place": place.at, ...(folded ? { "data-folded": "" } : {}), ...(place.at === "words" && isBlankLine(node) ? { "data-blank": "" } : {}) },
            { place: place.at === "words" ? null : place.at }));
        });
        if (hidden) {
          const last = blocks[layout.small[SMALL_SHOWN - 1]];
          marks.push(Decoration.widget(last.offset + last.node.nodeSize, (view) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "nt-bench-more";
            button.textContent = t("bench.more", { n: hidden });
            button.addEventListener("mousedown", (event) => event.preventDefault());
            button.addEventListener("click", () => view.dispatch(view.state.tr.setMeta(benchKey, { more: true }).setMeta("addToHistory", false)));
            return button;
          }, { side: -1, key: `more:${hidden}`, ignoreSelection: true, stopEvent: () => true }));
        }
        return DecorationSet.create(state.doc, marks);
      },
    },
  });
}
