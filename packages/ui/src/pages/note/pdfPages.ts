/** A PDF put in a page (docs/design/notes-interaction.md §3.2): `![[讲义.pdf]]` is a card with its first page small, its
 * name and how many pages it has; a press opens it under the card to read, a page under a page, in a window of the
 * page's own height, and from there over the whole window. `![[讲义.pdf#page=12]]` is that page as a picture, which
 * opens the same reader at that page.
 *
 * The pages are drawn here, in the browser, by PDF.js: the home node reads a PDF's words (for Zirma to search and
 * read) and draws nothing. PDF.js is loaded the first time a PDF is on screen, and only the parts of the file a drawn
 * page needs are asked for, so a card costs its first page, not the whole lecture. */
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import type { Node as PmNode } from "prosemirror-model";
import type { NodeView } from "prosemirror-view";
import { quietly } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { schema } from "./schema.ts";

type Pdfjs = typeof import("pdfjs-dist");

let library: Promise<Pdfjs> | undefined;
/** PDF.js and its worker, which reads the file off the page's own thread. */
function pdfjs(): Promise<Pdfjs> {
  library ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  });
  // A load that failed (the home node away for a moment) is tried again by the next PDF drawn.
  library.catch(() => { library = undefined; });
  return library;
}

/** The open documents, by address, with how many pieces of a page are showing each. One file put in a page twice (its
 * card, and one of its pages as a picture) is opened once. Let go of a little after the last piece goes, so a page
 * drawn again at once (the editor redraws its pieces) does not open the file anew. */
const open = new Map<string, { doc: Promise<PDFDocumentProxy>; users: number; closing?: number }>();
const KEEP_MS = 20_000;

function openPdf(src: string): Promise<PDFDocumentProxy> {
  let entry = open.get(src);
  if (!entry) {
    const doc = pdfjs().then((lib) => {
      // What a PDF may need beyond its own bytes is beside the interface (vite.config.ts `pdfjsFiles`).
      const files = `/assets/pdfjs-${lib.version}/`;
      return lib.getDocument({
        url: src,
        cMapUrl: `${files}cmaps/`, cMapPacked: true, standardFontDataUrl: `${files}standard_fonts/`,
        // Scanned pages are decoded by plain JavaScript: the page's Content-Security-Policy runs no WebAssembly.
        wasmUrl: `${files}wasm/`, useWasm: false,
        // Only the parts of the file the drawn pages need, not the rest of it after them.
        disableAutoFetch: true, disableStream: true,
      }).promise;
    });
    open.set(src, entry = { doc, users: 0 });
    doc.catch(() => { if (open.get(src)?.doc === doc) open.delete(src); });
  }
  window.clearTimeout(entry.closing);
  entry.users++;
  return entry.doc;
}

function closePdf(src: string): void {
  const entry = open.get(src);
  if (!entry || --entry.users > 0) return;
  entry.closing = window.setTimeout(() => {
    open.delete(src);
    void quietly(entry.doc.then((doc) => doc.loadingTask.destroy()), "housekeeping");
  }, KEEP_MS);
}

/** The most pixels one page is drawn with: past this a phone's browser gives no canvas at all. */
const MAX_PIXELS = 6_000_000;

interface Drawing { done: Promise<{ width: number; height: number }>; cancel(): void }

/** Draws page `number` on `canvas`, `width` CSS pixels wide, sharp on the screen it is shown on. Answers the page's
 * size in CSS pixels. Cancelled, it stops and `done` fails. */
function drawPage(doc: PDFDocumentProxy, number: number, canvas: HTMLCanvasElement, width: number): Drawing {
  let task: RenderTask | null = null, cancelled = false;
  const done = doc.getPage(number).then(async (page) => {
    const natural = page.getViewport({ scale: 1 });
    let scale = (width / natural.width) * Math.min(window.devicePixelRatio || 1, 2);
    const pixels = natural.width * natural.height * scale * scale;
    if (pixels > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / pixels);
    const viewport = page.getViewport({ scale });
    if (cancelled) throw new Error("cancelled");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    task = page.render({ canvas, viewport });
    await task.promise;
    return { width, height: width * natural.height / natural.width };
  });
  return { done, cancel() { cancelled = true; task?.cancel(); } };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  if (text !== undefined) made.textContent = text;
  return made;
}

/** Calls `seen` once, when `target` first comes near the screen. Answers how to stop waiting. */
function whenSeen(target: Element, seen: () => void): () => void {
  const watch = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    watch.disconnect();
    seen();
  }, { rootMargin: "300px" });
  watch.observe(target);
  return () => watch.disconnect();
}

/** The pages of an open PDF one under another, in a window that scrolls: each is drawn as it comes near and let go
 * of when it is far, so a long lecture costs the few pages on screen. Over them a line, right under the card that
 * opened them: which page, close, and the whole window (a dialog over the app, Escape to come back). */
class Reader {
  readonly dom = el("span", "nt-pdf-reader");
  /** The window the pages scroll in; each sheet's `offsetTop` is its place in it (notes.css makes it their frame). */
  private readonly pages = el("span", "nt-pdf-pages");
  private readonly where = el("span", "nt-pdf-where");
  private readonly sheets: HTMLElement[] = [];
  private readonly drawn = new Map<number, { drawing: Drawing; width: number }>();
  private readonly near: IntersectionObserver;
  private readonly sized: ResizeObserver;
  private full: HTMLDialogElement | null = null;
  private gone = false;

  constructor(private readonly doc: PDFDocumentProxy, private readonly name: string, from: number, private readonly host: HTMLElement, onClose: () => void) {
    this.pages.tabIndex = 0;
    this.pages.setAttribute("role", "document");
    this.pages.setAttribute("aria-label", name);
    const bar = el("span", "nt-pdf-bar");
    const close = el("button", "", t("notes.pdf.close"));
    close.type = "button";
    close.addEventListener("click", () => (this.full ? this.leaveFull() : onClose()));
    const whole = el("button", "nt-pdf-whole", t("notes.pdf.full"));
    whole.type = "button";
    whole.addEventListener("click", () => this.enterFull());
    const actions = el("span", "nt-pdf-acts");
    actions.append(close, whole);
    bar.append(this.where, actions);
    this.dom.append(bar, this.pages);

    // Every page has its place from the start, shaped like the first; each takes its own shape when it is drawn.
    for (let number = 1; number <= doc.numPages; number++) {
      const sheet = el("span", "nt-pdf-page");
      sheet.dataset.page = String(number);
      this.sheets.push(sheet);
    }
    this.pages.append(...this.sheets);
    void quietly(doc.getPage(1).then((first) => {
      const { width, height } = first.getViewport({ scale: 1 });
      this.pages.style.setProperty("--nt-pdf-shape", `${width} / ${height}`);
    }), "best-effort");

    this.near = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const number = Number((entry.target as HTMLElement).dataset.page);
        if (entry.isIntersecting) this.draw(number);
        else this.forget(number);
      }
    }, { root: this.pages, rootMargin: "150% 0px" });
    for (const sheet of this.sheets) this.near.observe(sheet);
    // A window that changed width (the whole window, a phone turned): what is drawn is drawn again at that width.
    this.sized = new ResizeObserver(() => { for (const number of [...this.drawn.keys()]) this.draw(number); });
    this.sized.observe(this.pages);
    this.pages.addEventListener("scroll", () => this.say(), { passive: true });
    this.say(from);
    if (from > 1) requestAnimationFrame(() => { this.pages.scrollTop = this.sheets[from - 1]!.offsetTop; });
  }

  private draw(number: number) {
    const sheet = this.sheets[number - 1]!;
    const width = Math.round(sheet.clientWidth);
    const had = this.drawn.get(number);
    if (!width || this.gone || (had && Math.abs(had.width - width) < 8)) return;
    had?.drawing.cancel();
    const canvas = document.createElement("canvas");
    const drawing = drawPage(this.doc, number, canvas, width);
    this.drawn.set(number, { drawing, width });
    // A page that could not be drawn (cancelled as it scrolled away, or broken in the file) keeps its blank place.
    void quietly(drawing.done.then((size) => {
      if (this.drawn.get(number)?.drawing !== drawing) return;
      sheet.style.aspectRatio = `${size.width} / ${size.height}`;
      sheet.replaceChildren(canvas);
    }), "best-effort");
  }

  private forget(number: number) {
    const had = this.drawn.get(number);
    if (!had) return;
    had.drawing.cancel();
    this.drawn.delete(number);
    this.sheets[number - 1]!.replaceChildren();
  }

  /** Which page is at the top of the window now. */
  private say(page?: number) {
    let at = page ?? 1;
    if (page === undefined) {
      const top = this.pages.scrollTop + this.pages.clientHeight / 3;
      for (const sheet of this.sheets) {
        if (sheet.offsetTop > top) break;
        at = Number(sheet.dataset.page);
      }
    }
    this.where.textContent = t("notes.pdf.page", { n: at, of: this.doc.numPages });
  }

  private enterFull() {
    if (this.full) return;
    const at = this.pageAtTop();
    const dialog = this.full = el("dialog", "nt-pdf-full");
    dialog.setAttribute("aria-label", this.name);
    dialog.append(this.dom);
    document.body.append(dialog);
    dialog.addEventListener("close", () => this.leaveFull());
    dialog.showModal();
    this.dom.dataset.full = "";
    (this.dom.querySelector(".nt-pdf-acts button") as HTMLElement).textContent = t("notes.pdf.back");
    this.scrollTo(at);
    this.pages.focus();
  }

  private leaveFull() {
    const dialog = this.full;
    if (!dialog) return;
    const at = this.pageAtTop();
    this.full = null;
    delete this.dom.dataset.full;
    (this.dom.querySelector(".nt-pdf-acts button") as HTMLElement).textContent = t("notes.pdf.close");
    if (!this.gone) this.host.append(this.dom);
    dialog.remove();
    this.scrollTo(at);
  }

  private pageAtTop(): number {
    const top = this.pages.scrollTop;
    return 1 + Math.max(0, this.sheets.findIndex((sheet) => sheet.offsetTop + sheet.offsetHeight > top + 1));
  }

  private scrollTo(page: number) {
    requestAnimationFrame(() => { this.pages.scrollTop = this.sheets[page - 1]!.offsetTop; this.say(); });
  }

  destroy() {
    this.gone = true;
    this.near.disconnect();
    this.sized.disconnect();
    for (const { drawing } of this.drawn.values()) drawing.cancel();
    this.drawn.clear();
    this.full?.remove();
    this.dom.remove();
  }
}

/** How wide the first page is drawn on a card. */
const THUMB_WIDTH = 56;

/** What the page tells a PDF in it. */
export interface PdfContext {
  /** Tidy the page with this file (the star beside a PDF until the materials get their own Zirma, notes-study.md 3.1). */
  tidyWith?(name: string): void;
}

/** Zirma's mark (the small four-point star), drawn. */
const STAR = "M10 3.5c.5 3.4 3.1 6 6.5 6.5-3.4.5-6 3.1-6.5 6.5-.5-3.4-3.1-6-6.5-6.5 3.4-.5 6-3.1 6.5-6.5z";

/** A PDF among the notes' files, embedded in a page: its card (`page` null) or one of its pages as a picture; either
 * opens the reader under it. A file that will not open as a PDF turns back into the file's chip (`fallback`). */
export class PdfView implements NodeView {
  dom: HTMLElement;
  private readonly opener: HTMLButtonElement;
  private readonly sub: HTMLElement | null = null;
  private doc: Promise<PDFDocumentProxy> | null = null;
  private reader: Reader | null = null;
  private stopWaiting: () => void;
  private drawing: Drawing | null = null;
  private gone = false;

  constructor(private readonly target: string, private readonly name: string, private readonly src: string, private readonly page: number | null, context: PdfContext, private readonly fallback: () => HTMLElement) {
    const shown = name.split("/").pop()!;
    this.dom = el("span", "nt-pdf");
    this.dom.dataset.name = shown;
    this.opener = el("button", page === null ? "nt-pdf-card" : "nt-pdf-sheet");
    this.opener.type = "button";
    this.opener.setAttribute("aria-expanded", "false");
    const thumb = el("span", "nt-pdf-thumb");
    if (page === null) {
      const meta = el("span", "nt-card-meta");
      this.sub = el("span", "nt-card-sub", "PDF");
      meta.append(el("span", "nt-card-title", shown), this.sub);
      this.opener.append(thumb, meta);
    } else {
      this.opener.setAttribute("aria-label", `${shown} · ${t("notes.pdf.pageOnly", { n: page })}`);
      this.opener.append(thumb, el("span", "nt-pdf-tag", `${shown} · ${t("notes.pdf.pageOnly", { n: page })}`));
    }
    this.opener.addEventListener("mousedown", (event) => event.preventDefault());
    this.opener.addEventListener("click", (event) => { event.preventDefault(); this.toggle(); });
    const row = el("span", "nt-pdf-row");
    row.append(this.opener);
    if (page === null && context.tidyWith) {
      const tidy = el("button", "nt-file-tidy");
      tidy.type = "button";
      tidy.title = t("notes.study.tidyWith");
      tidy.setAttribute("aria-label", tidy.title);
      tidy.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${STAR}"/></svg>`;
      tidy.addEventListener("mousedown", (event) => event.preventDefault());
      tidy.addEventListener("click", (event) => { event.preventDefault(); context.tidyWith?.(name); });
      row.append(tidy);
    }
    this.dom.append(row);
    // Nothing of the file, or of PDF.js, is asked for until the piece is near the screen.
    this.stopWaiting = whenSeen(this.dom, () => this.show(thumb));
  }

  private file(): Promise<PDFDocumentProxy> {
    return this.doc ??= openPdf(this.src);
  }

  /** The first page small on the card and the number of pages beside the name; or the one page, as wide as it is given. */
  private show(thumb: HTMLElement) {
    const canvas = document.createElement("canvas");
    void this.file().then((doc) => {
      if (this.gone) return;
      if (this.sub) this.sub.textContent = `PDF · ${doc.numPages === 1 ? t("notes.pdf.onePage") : t("notes.pdf.pages", { n: doc.numPages })}`;
      const number = Math.min(this.page ?? 1, doc.numPages);
      const width = this.page === null ? THUMB_WIDTH : Math.max(120, Math.round(thumb.clientWidth || this.dom.clientWidth));
      this.drawing = drawPage(doc, number, canvas, width);
      return this.drawing.done.then((size) => {
        thumb.style.aspectRatio = `${size.width} / ${size.height}`;
        // A page as a picture is no taller than a picture may be (notes.css): an upright page is drawn narrower.
        this.opener.style.setProperty("--nt-pdf-ratio", String(size.width / size.height));
        thumb.replaceChildren(canvas);
        thumb.dataset.drawn = "";
      });
    }).catch(() => {
      // Not a PDF PDF.js opens (damaged, or locked with a password): the file as any other file is shown.
      if (this.gone) return;
      this.dom.className = "nt-pdf-none";
      this.dom.replaceChildren(this.fallback());
    });
  }

  private toggle() {
    if (this.reader) { this.close(); return; }
    this.opener.setAttribute("aria-expanded", "true");
    this.dom.dataset.open = "";
    void quietly(this.file().then((doc) => {
      if (this.gone || this.reader || !("open" in this.dom.dataset)) return;
      this.reader = new Reader(doc, this.name.split("/").pop()!, Math.min(this.page ?? 1, doc.numPages), this.dom, () => this.close());
      this.dom.append(this.reader.dom);
    }), "best-effort");
  }

  private close() {
    this.reader?.destroy();
    this.reader = null;
    delete this.dom.dataset.open;
    this.opener.setAttribute("aria-expanded", "false");
  }

  /** The same file (and page): it stays as it is, open or not, when the page around it is drawn again. */
  update(node: PmNode) { return node.type === schema.nodes.wiki && node.attrs.embed === true && node.attrs.target === this.target; }
  ignoreMutation() { return true; }
  stopEvent(event: Event) { return !event.type.startsWith("drag"); }
  destroy() {
    this.gone = true;
    this.stopWaiting();
    this.drawing?.cancel();
    this.reader?.destroy();
    if (this.doc) closePdf(this.src);
  }
}
