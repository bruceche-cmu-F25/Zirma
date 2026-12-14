/** A component on a folder's cover (docs/design/workbench.md §4.1): there, a code block whose language is `zirma`
 * and whose words say `widget: <name>` is drawn as that component by the notes' editor, the way a web address is
 * drawn as a card. The file keeps the block as written; this is only how the cover looks. Anywhere else (the notes
 * page, the cover looked at as 「原文」) the block is the code block it is.
 *
 * The editor draws the frame and keeps the block's words under it, out of sight; what is inside the frame is React's
 * (Widget.tsx), handed over through `Faces`: the editor says which components are on the cover, the page draws each
 * into the place the editor made for it.
 *
 * The components sit in three places (§4.2): one strip, one main component, a column of small ones; beside the work
 * on a desk (§16.5) they are one column, in the page's order (`BenchShape`). `benchPlugin` says which block goes
 * where; bench.css lays them out. Arranging the bench by hand (§4.3) changes the page's blocks
 * and nothing else: what they become is the format's to say (`arrangeBench`), here it is put into the editor in one
 * step and saved at once. */
import type { Node as PmNode } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "prosemirror-view";
import { arrangeBench, kindNow, layoutBench, readWidget, SMALL_SHOWN, WIDGET_LANG, writeWidget, type BenchAct, type BenchShape, type Widget } from "@zirma/module-notes/markdown";
import { t } from "../../../i18n/index.ts";
import { schema } from "../schema.ts";

/** Where on a cover a component is: one of the three places, or `off` (taken off the bench, kept in the page, not
 * drawn); null for the moment before the cover has said. */
export type FacePlace = "strip" | "main" | "small" | "off" | null;

/** What is done to the bench at one component while it is arranged (§4.3): made the main one, taken off, put back,
 * moved one place among the small ones, or another component dropped on it (onto the main one: that one is the main
 * one now; onto a small one: before or after it). */
export type FaceAct =
  | { do: "main" | "off" | "back" }
  | { do: "step"; by: -1 | 1 }
  | { do: "drop"; face: number; where: "before" | "after" | "main" };

/** One component on the page, as the editor hands it to be drawn. */
export interface Face {
  id: number;
  /** What it is, the same from one visit to the next (its name and its own settings): what this device keeps about
   * it (folded to a line) is kept under this. */
  key: string;
  /** Where it is drawn: an element of the editor's, kept out of the words. */
  host: HTMLElement;
  widget: Widget;
  place: FacePlace;
  /** Among the small ones: whether one stands above it, and below it. */
  up: boolean;
  down: boolean;
  /** The only component laid out: a bench is never left with nothing on it, so it stays. */
  only: boolean;
  /** Writes the component's block anew (a link added): the page saves, as when its words change. */
  change(next: Widget): void;
  /** Changes the bench at this component. Answers how to take the change back (false when the bench has changed
   * again since), or null when there was nothing to change. */
  arrange(act: FaceAct): (() => boolean) | null;
}

/** The page's side: it draws what is put, until it is dropped. */
export interface Faces { put(face: Face): void; drop(id: number): void }

/** A transaction that came from a component (not from typing): the page is saved at once. */
export const widgetKey = new PluginKey("note-widget");

const isWidgetBlock = (node: PmNode) => node.type === schema.nodes.code_block && String(node.attrs.lang).trim().toLowerCase() === WIDGET_LANG;
/** The component a block of the editor's is, if it is one. */
export const widgetOfNode = (node: PmNode): Widget | null => (isWidgetBlock(node) ? readWidget(node.textContent) : null);

/** What the cover says about a block (benchPlugin's decoration). */
interface Spot { place: FacePlace; up: boolean; down: boolean; only: boolean }
const NO_SPOT: Spot = { place: null, up: false, down: false, only: false };
const spotOf = (decorations: readonly Decoration[]): Spot =>
  (decorations.find((one) => (one.spec as Partial<Spot>).place)?.spec as Spot | undefined) ?? NO_SPOT;

/** What makes a component the one it is: its name and its settings, but where it sits. A frame is kept for the same
 * component (its rows or its place may change); another component's block gets a frame of its own, so nothing typed
 * in one (a quick note not kept yet) turns up in another after the bench is rearranged. */
const sameAs = (widget: Widget) => [kindNow(widget.kind), ...widget.lines.flatMap((line) => (line.t === "prop" && !["widget", "size", "hidden"].includes(line.key) ? [`${line.key}: ${line.value}`] : []))].join("\n");

/** The page's blocks changed as `arrangeBench` says, in one step, saved at once. Answers how to take it back, or null
 * when the change is none. */
export function arrangeIn(view: EditorView, act: BenchAct): (() => boolean) | null {
  const before: PmNode[] = [];
  view.state.doc.forEach((node) => before.push(node));
  const next = arrangeBench(before.map(widgetOfNode), act, benchKey.getState(view.state)?.shape);
  if (!next) return null;
  const block = (text: string, like?: PmNode) => schema.nodes.code_block.create(like?.attrs ?? { lang: WIDGET_LANG }, text ? schema.text(text) : null);
  const put = (nodes: readonly PmNode[]) => view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, nodes).setMeta(widgetKey, true));
  put(next.map((one) => (one.from === null ? block(one.text) : one.text === undefined ? before[one.from] : block(one.text, before[one.from]))));
  const after = view.state.doc;
  return () => {
    // Changed again since (another change to the bench, a link put on): this one is no longer the last to take back.
    if (view.isDestroyed || !view.state.doc.eq(after)) return false;
    put(before);
    return true;
  };
}

/** The frames on screen, by their id: a component dropped on another is found by it. */
const VIEWS = new Map<number, WidgetView>();
let count = 0;

/** A component: its face (drawn by the page); the block's words stay in the document, under it and unseen. */
class WidgetView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private readonly id = ++count;
  private readonly host: HTMLElement;
  private text = "";
  private spot: Spot = NO_SPOT;
  private same = "";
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
    VIEWS.set(this.id, this);
    this.show(node, decorations, true);
  }
  private show(node: PmNode, decorations: readonly Decoration[], first = false): boolean {
    const text = node.textContent, spot = spotOf(decorations);
    if (!first && text === this.text && spot.place === this.spot.place && spot.up === this.spot.up && spot.down === this.spot.down && spot.only === this.spot.only) return true;
    const widget = readWidget(text);
    if (!widget) return false;
    const same = sameAs(widget);
    if (!first && same !== this.same) return false;
    this.text = text;
    this.spot = spot;
    this.same = same;
    this.dom.dataset.kind = widget.kind;
    this.faces.put({ id: this.id, key: same, host: this.host, widget, ...spot, change: (next) => this.write(writeWidget(next)), arrange: (act) => this.arrange(act) });
    return true;
  }
  /** Which block of the page this is, counted from 0. */
  private index(): number | null {
    const pos = this.getPos();
    return pos === undefined ? null : this.view.state.doc.resolve(pos).index(0);
  }
  private arrange(act: FaceAct): (() => boolean) | null {
    const at = this.index();
    if (at === null) return null;
    if (act.do === "step") return arrangeIn(this.view, { do: "step", at, by: act.by });
    if (act.do !== "drop") return arrangeIn(this.view, { do: act.do, at });
    const from = VIEWS.get(act.face)?.index() ?? null;
    if (from === null || from === at) return null;
    if (act.where === "main") return arrangeIn(this.view, { do: "main", at: from });
    return arrangeIn(this.view, { do: "put", at: from, before: act.where === "before" ? at : at + 1 < this.view.state.doc.childCount ? at + 1 : null });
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
  destroy() { VIEWS.delete(this.id); this.faces.drop(this.id); }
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

interface BenchState { more: boolean; shape: BenchShape }
const benchKey = new PluginKey<BenchState>("note-bench");

/** A paragraph with nothing in it: on a cover it takes no room. */
const isBlankLine = (node: PmNode) => node.type === schema.nodes.paragraph && !node.content.size;

/** Every small component shown, the folded ones too: while the bench is arranged each must be within reach. */
export function unfoldBench(view: EditorView): void {
  if (!benchKey.getState(view.state)?.more) view.dispatch(view.state.tr.setMeta(benchKey, { more: true }).setMeta("addToHistory", false));
}

/** On a cover: marks each block with its place, folds the small components past the first five into 「还有几个」,
 * and tells the page's own grid how many rows stand before and beside the main component (bench.css). As a column
 * (`shape`) every component is one of the column and none is folded. */
export function benchPlugin(shape: BenchShape = "bench"): Plugin<BenchState> {
  const read = (doc: PmNode, more: boolean) => {
    const blocks: Array<{ node: PmNode; offset: number }> = [];
    doc.forEach((node, offset) => blocks.push({ node, offset }));
    const layout = layoutBench(blocks.map((block) => widgetOfNode(block.node)), shape);
    const hidden = more || shape === "column" ? 0 : Math.max(0, layout.small.length - SMALL_SHOWN);
    const words = blocks.filter((block, index) => layout.places[index].at === "words" && !isBlankLine(block.node)).length;
    return { blocks, layout, hidden, lead: words + (layout.strip === null ? 0 : 1), rail: layout.small.length - hidden + (hidden ? 1 : 0) };
  };
  return new Plugin<BenchState>({
    key: benchKey,
    state: { init: () => ({ more: false, shape }), apply: (tr, value) => { const said = tr.getMeta(benchKey) as { more: boolean } | undefined; return said ? { ...value, more: said.more } : value; } },
    props: {
      attributes(state): Record<string, string> {
        if (shape === "column") return { "data-bench": "column" };
        const { lead, rail } = read(state.doc, benchKey.getState(state)!.more);
        // The rows before the main component and beside it are as tall as what is in them; one more, under the
        // column, takes what a taller main component needs, so the small ones stay together at the top.
        return { "data-bench": "", style: `--bench-rows: ${"auto ".repeat(lead + rail)}minmax(0, 1fr); --bench-span: ${rail + 1}` };
      },
      decorations(state) {
        const { blocks, layout, hidden } = read(state.doc, benchKey.getState(state)!.more);
        const marks: Decoration[] = [];
        const laidOut = layout.small.length + (layout.strip === null ? 0 : 1) + (layout.main === null ? 0 : 1);
        blocks.forEach(({ node, offset }, index) => {
          const place = layout.places[index];
          const folded = place.at === "small" && place.folded && hidden > 0;
          const spot: Spot = {
            place: place.at === "words" ? null : place.at,
            up: place.at === "small" && place.nth > 0, down: place.at === "small" && place.nth < layout.small.length - 1,
            only: laidOut === 1,
          };
          marks.push(Decoration.node(offset, offset + node.nodeSize,
            { "data-place": place.at, ...(folded ? { "data-folded": "" } : {}), ...(place.at === "words" && isBlankLine(node) ? { "data-blank": "" } : {}) }, spot));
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
