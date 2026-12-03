import type { Node as PmNode } from "prosemirror-model";
import { closeHistory } from "prosemirror-history";
import { NodeSelection } from "prosemirror-state";
import type { EditorView, NodeView } from "prosemirror-view";
import { t } from "../../i18n/index.ts";

export interface ImageSource {
  src: string;
  alt: string;
  width: number | null;
  resize(width: number | null): Record<string, unknown>;
}

const MIN_WIDTH = 32;

export class ImageView implements NodeView {
  readonly dom = document.createElement("span");
  private readonly image = document.createElement("img");
  private readonly read: (node: PmNode) => ImageSource | null;
  private source: ImageSource;

  constructor(source: ImageSource, read: (node: PmNode) => ImageSource | null, view: EditorView, getPos: () => number | undefined) {
    this.source = source;
    this.read = read;
    this.dom.className = "nt-embed";
    this.image.loading = "lazy";
    this.image.draggable = false;
    this.image.addEventListener("error", () => {
      this.dom.classList.add("nt-broken");
      this.image.replaceWith(document.createTextNode(this.source.alt));
    });
    this.dom.append(this.image);
    this.paint();
    if (!view.editable) return;

    const grip = document.createElement("span");
    grip.className = "nt-image-resize";
    grip.tabIndex = 0;
    grip.setAttribute("role", "slider");
    grip.title = t("notes.image.resize");
    grip.setAttribute("aria-label", grip.title);
    this.dom.append(grip);

    const width = () => Math.round(this.image.getBoundingClientRect().width);
    const maxWidth = () => this.dom.parentElement?.clientWidth || view.dom.clientWidth;
    const clamp = (value: number) => Math.min(maxWidth(), Math.max(MIN_WIDTH, Math.round(value)));
    const describe = () => {
      grip.setAttribute("aria-valuemin", String(Math.min(width(), MIN_WIDTH)));
      grip.setAttribute("aria-valuemax", String(maxWidth()));
      grip.setAttribute("aria-valuenow", String(width()));
    };
    this.image.addEventListener("load", describe);
    grip.addEventListener("focus", describe);
    const save = (width: number | null) => {
      const pos = getPos();
      const node = pos === undefined ? null : view.state.doc.nodeAt(pos);
      if (pos === undefined || !node || width === this.source.width) return;
      const tr = view.state.tr.setNodeMarkup(pos, undefined, this.source.resize(width), node.marks);
      if (view.state.selection instanceof NodeSelection && view.state.selection.from === pos) tr.setSelection(NodeSelection.create(tr.doc, pos));
      view.dispatch(closeHistory(tr));
      describe();
    };

    this.image.addEventListener("mousedown", event => event.preventDefault());
    this.image.addEventListener("click", event => {
      const pos = getPos();
      if (pos === undefined) return;
      event.preventDefault();
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
      if (event instanceof PointerEvent && event.pointerType === "mouse") view.focus();
    });

    let drag: { id: number; x: number; width: number; preview: number | null } | null = null;
    grip.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      drag = { id: event.pointerId, x: event.clientX, width: width(), preview: null };
      grip.setPointerCapture(event.pointerId);
    });
    grip.addEventListener("pointermove", event => {
      if (drag?.id !== event.pointerId || Math.abs(event.clientX - drag.x) < 2 && drag.preview === null) return;
      drag.preview = clamp(drag.width + event.clientX - drag.x);
      this.paintWidth(drag.preview);
    });
    grip.addEventListener("pointerup", event => {
      if (drag?.id !== event.pointerId) return;
      const { preview, width } = drag;
      drag = null;
      if (preview !== null && preview !== width) save(preview);
      else this.paintWidth(this.source.width);
    });
    grip.addEventListener("lostpointercapture", () => {
      if (!drag) return;
      drag = null;
      this.paintWidth(this.source.width);
    });
    grip.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const step = event.shiftKey ? 40 : 10;
      if (event.key === "Home") save(null);
      else if (event.key === "End") save(clamp(maxWidth()));
      else save(clamp(width() + (event.key === "ArrowRight" || event.key === "ArrowUp" ? step : -step)));
    });
    grip.addEventListener("dblclick", () => save(null));
  }

  private paintWidth(width: number | null) {
    if (width === null) this.dom.style.removeProperty("--nt-image-width");
    else this.dom.style.setProperty("--nt-image-width", `${width}px`);
    this.dom.toggleAttribute("data-sized", width !== null);
  }

  private paint() {
    this.image.src = this.source.src;
    this.image.alt = this.source.alt;
    this.paintWidth(this.source.width);
  }

  update(node: PmNode) {
    const source = this.read(node);
    if (!source || source.src !== this.source.src || this.dom.classList.contains("nt-broken")) return false;
    this.source = source;
    this.image.alt = source.alt;
    this.paintWidth(source.width);
    return true;
  }

  ignoreMutation() { return true; }
  stopEvent(event: Event) {
    return event.target === this.image && event.type === "click" || (event.target as Element | null)?.closest?.(".nt-image-resize") != null;
  }
}
