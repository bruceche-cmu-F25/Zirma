/** What a page shows that is not words: pictures and files put in it (`![[图.png]]`, `![](a.png)`), links that open
 * when clicked, links to pages that do not exist yet (dashed), and on each to-do a way to put it on the todo list
 * (research 3.5). The file keeps them as written; this is only how they look and what a click does. */
import type { Node as PmNode } from "prosemirror-model";
import { Plugin, PluginKey, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "prosemirror-view";
import { isImageName, readableBlock, splitImageLabel, wordsKey } from "@zirma/module-notes/markdown";
import { mediaKind, videoOf } from "@zirma/module-notes/media";
import { nodeToBlock, schema } from "./schema.ts";
import { t } from "../../i18n/index.ts";
import type { NotesAddresses } from "./addresses.ts";
import { failureWhy } from "../../failure.ts";
import { fileTarget } from "./study.ts";
import { ImageView, type ImageSource } from "./ImageView.ts";
import { drawMath, inlineMath } from "./math.ts";
import { chatOfLine } from "@zirma/protocol";
import { addressOf, CardView, ChatCardView, ChatWordView, FileView, isCard, LinkView, MediaView, VideoView, type CardReader } from "./materials.ts";
import type { ChatReader } from "./chats.ts";
import type { KeepLink } from "../../shell/keepLink.ts";
import { PdfView } from "./pdfPages.ts";
import { fileMaterial, squareButton, type AskOn } from "./square.ts";

/** A file, not a page: a name with an extension other than `.md`. */
const FILE = /\.(?!md$)[A-Za-z0-9]{1,8}$/;
const IMAGE_MD = /^!\[((?:\\.|[^\\\]])*)\](\(\s*(?:<([^<>\n]+)>|([^)\s>]+))(?:\s+["'(].*)?\s*\))$/;
const BREAK = /^(?: {2,}|\\)\r?\n$/;
const CLIP = "M14.5 9.5 9.6 14.4a3 3 0 0 1-4.2-4.2l5.6-5.6a2 2 0 0 1 2.8 2.8L8.3 12.9a1 1 0 0 1-1.4-1.4l4.6-4.6";

export interface PageContext {
  /** The page being shown (its id): pictures are found from its folder. */
  page: string;
  library: string;
  /** Whether a page of this name or path is in the library. */
  exists(target: string): boolean;
  /** Zirma's square on a material Zirma can read (square.ts): a PDF, a text or table file, a web page's card. Absent
   * where Zirma is not asked from the page. */
  square?: AskOn;
  /** A line's `p.12` was clicked or tapped: that page of the file (`Attachments/x.pdf#page=12`). */
  source?(target: string): void;
  /** What the home node read of a web address, for its card or a video's cover (materials.ts). */
  card?: CardReader;
  /** What a conversation put in the page is now (its title, the day it began, what was first asked), for its card. */
  chat?: ChatReader;
  /** A conversation's card was clicked: it opens beside the page. Absent where nothing can be opened beside. */
  openChat?(id: string): void;
  /** 「收进链接」 for a web address on a line of its own (shell/keepLink.ts). Absent where there are no saved links. */
  keep?: KeepLink;
}

export const fileUrl = (name: string, page: string) => `/api/notes/file?name=${encodeURIComponent(name)}&from=${encodeURIComponent(page)}`;
const pathUrl = (path: string, page: string) => `/api/notes/file?path=${encodeURIComponent(path)}&from=${encodeURIComponent(page)}`;
export const linkName = (target: string) => target.split(/[#^]/)[0].trim();
export const isFileName = (name: string) => FILE.test(name);

const sizedLabel = (alt: string, width: number | null) => width === null ? alt : alt ? `${alt}|${width}` : String(width);

/** The picture a node shows, if it is one: a `![[picture.png]]` or a `![alt](address)`. */
export function imageSource(node: PmNode, page: string): ImageSource | null {
  if (node.type === schema.nodes.wiki && node.attrs.embed) {
    const target = node.attrs.target as string;
    const name = linkName(target);
    if (!isImageName(name)) return null;
    const { alt, width } = splitImageLabel(node.attrs.alias ?? "");
    return {
      src: fileUrl(name, page), alt: alt || name, width,
      resize: (next) => ({ ...node.attrs, raw: "", alias: sizedLabel(alt, next) || null }),
    };
  }
  if (node.type !== schema.nodes.atom) return null;
  const match = IMAGE_MD.exec(node.attrs.raw);
  if (!match) return null;
  const [, label, destination, enclosed, bare] = match;
  const url = enclosed ?? bare;
  const { alt, width } = splitImageLabel(label);
  return {
    src: /^https?:\/\//i.test(url) ? url : pathUrl(url, page), alt: alt || url, width,
    resize: (next) => ({ raw: `![${sizedLabel(alt, next)}]${destination}` }),
  };
}

/** How a piece that is not words is drawn. `decorations` are the marks on it (a bare address with its line to itself
 * is marked as a card, materials.ts): they change, and the piece is drawn again. */
export function embedView(node: PmNode, context: PageContext, view: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[] = []): NodeView {
  if (node.type === schema.nodes.atom) {
    const raw = node.attrs.raw as string;
    const chat = chatOfLine(raw);
    if (chat) {
      const side = { read: context.chat, open: context.openChat, square: context.square };
      return isCard(decorations) ? new ChatCardView(raw, chat.id, chat.title, side) : new ChatWordView(raw, chat.id, chat.title, side);
    }
    const address = addressOf(raw);
    const drawn = { view, getPos, decorations };
    const video = address?.form === "embed" ? videoOf(address.url) : null;
    if (address && video) return new VideoView(raw, video, address.url, context.card, drawn, context.keep);
    if (address?.form === "card" && isCard(decorations)) return new CardView(address.url, context.card, drawn, context.square, context.keep);
    if (address) return new LinkView(raw, address.url, address.form, drawn, context.keep);
  } else if (node.attrs.embed) {
    const target = node.attrs.target as string, name = linkName(target);
    const kind = mediaKind(name);
    const chip = () => fileChip(fileUrl(name, context.page), (node.attrs.alias as string | null) ?? name);
    if (kind) return new MediaView(target, name, fileUrl(name, context.page), kind, chip);
    // A PDF: its card, or one page of it (`#page=12`) as a picture; either opens it to read in the page.
    const file = fileTarget(target);
    if (file && /\.pdf$/i.test(file.name)) return new PdfView(target, name, fileUrl(name, context.page), file.page, context, chip);
    // Any other file but a picture: one row, its kind, name and size.
    if (FILE.test(name) && !isImageName(name)) return new FileView(target, name, fileUrl(name, context.page), file && context.square ? squareButton(fileMaterial(name), context.square) : null);
  }
  const read = (current: PmNode) => imageSource(current, context.page);
  const image = read(node);
  if (image) return new ImageView(image, read, view, getPos);
  return node.type === schema.nodes.wiki ? new WikiView(node, context) : new AtomView(node);
}

function fileChip(href: string, name: string): HTMLElement {
  const chip = document.createElement("a");
  chip.className = "nt-file";
  chip.href = href;
  chip.target = "_blank";
  chip.rel = "noopener noreferrer";
  chip.title = t("notes.openFile");
  chip.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${CLIP}"/></svg>`;
  const label = document.createElement("span");
  label.textContent = name;
  chip.append(label);
  return chip;
}

/** `[[page]]`, `[[page|alias]]`, `![[picture.png]]`, `![[file.pdf]]`, and `[[file.pdf#page=12|p.12]]`: where a line
 * from a file came from (notes-study.md 3.2), a small `p.12` that opens that page's words. */
class WikiView implements NodeView {
  dom: HTMLElement;
  constructor(node: PmNode, context: PageContext) {
    const { target, alias, embed } = node.attrs as { target: string; alias: string | null; embed: boolean };
    const name = linkName(target);
    const file = fileTarget(target);
    if (file && !embed) {
      const chip = document.createElement("a");
      chip.className = "nt-pn";
      chip.dataset.target = target;
      chip.title = file.name.split("/").pop()!;
      chip.textContent = alias ?? (file.page ? `p.${file.page}` : chip.title);
      // Its own listener: a tap on a phone does not reach the editor's own click handling of an inline node.
      chip.addEventListener("mousedown", (event) => event.preventDefault());
      chip.addEventListener("click", (event) => { event.preventDefault(); context.source?.(target); });
      this.dom = chip;
    } else if (FILE.test(name)) {
      this.dom = fileChip(fileUrl(name, context.page), alias ?? name);
    } else {
      const link = document.createElement("a");
      // `[[#小标题]]`: a heading of this page, never a page that is missing; it reads as the heading's words.
      link.className = `nt-wiki${embed ? " nt-embed-page" : ""}${!name || context.exists(name) ? "" : " nt-missing"}`;
      link.dataset.target = target;
      link.textContent = alias ?? (name ? target : target.replace(/^#/, ""));
      this.dom = link;
    }
  }
  ignoreMutation() { return true; }
  stopEvent(event: Event) { return (event.target as Element | null)?.closest?.(".nt-pn") != null; }
}

/** Something kept as written that is neither a picture nor an address (those have their own views): a line break, a
 * formula in a line, or the source itself. */
class AtomView implements NodeView {
  dom: HTMLElement;
  constructor(node: PmNode) {
    const raw = node.attrs.raw as string;
    if (BREAK.test(raw)) this.dom = document.createElement("br");
    else if (inlineMath(raw)) {
      // A formula in a line, drawn; its source in the tooltip and in the file.
      const { tex, display } = inlineMath(raw)!;
      const span = document.createElement("span");
      span.className = "nt-math-inline";
      span.title = raw;
      drawMath(span, tex, display);
      this.dom = span;
    } else {
      const span = document.createElement("span");
      span.className = "nt-atom";
      span.title = raw;
      span.textContent = raw.replace(/\r?\n/g, " ");
      this.dom = span;
    }
  }
  ignoreMutation() { return true; }
}

/* ── To-dos onto the todo list ── */

export const tasksKey = new PluginKey<ReadonlySet<string>>("note-tasks");

/** Each to-do in the page with its todo `ref` (`taskRef` in the module: the same words, which of them). */
export function eachTask(doc: PmNode, context: { library: string; page: string }, visit: (ref: string, words: string, offset: number, node: PmNode) => void): void {
  const counts = new Map<string, number>();
  doc.forEach((node, offset) => {
    if (node.type !== schema.nodes.item || node.attrs.list !== "task") return;
    const words = readableBlock(nodeToBlock(node)!);
    const key = wordsKey(words);
    const nth = counts.get(key) ?? 0;
    counts.set(key, nth + 1);
    if (words.trim()) visit(`note:${context.library}:${context.page}#${key}:${nth}`, words, offset, node);
  });
}

/** What a to-do's row offers (ItemView draws it beside the words, not in them, so the words wrap before it and it never
 * takes a line of its own): put it on the todo list, or say it is there. Flat, so an unchanged to-do keeps an equal
 * decoration and its row is not drawn again at every keystroke. */
export interface TaskMark { taskRef: string; taskWords: string; taskThere: boolean }

/** The to-do a row is, from its decorations (tasksPlugin), if it has words to put on the list. */
export function taskOf(decorations: readonly Decoration[]): TaskMark | undefined {
  const spec = decorations.find((decoration) => typeof decoration.spec.taskRef === "string")?.spec as TaskMark | undefined;
  return spec && { taskRef: spec.taskRef, taskWords: spec.taskWords, taskThere: spec.taskThere };
}

/** Marks each to-do with its todo `ref` and whether it is on the list already; the item's row shows "to todos" or
 * "on your todos" from it (ItemView). */
export function tasksPlugin(context: () => PageContext): Plugin {
  return new Plugin<ReadonlySet<string>>({
    key: tasksKey,
    state: { init: () => new Set<string>(), apply: (tr, value) => (tr.getMeta(tasksKey) as ReadonlySet<string> | undefined) ?? value },
    props: {
      decorations(state) {
        const listed = tasksKey.getState(state) ?? new Set<string>();
        const marks: Decoration[] = [];
        eachTask(state.doc, context(), (ref, words, offset, node) => {
          const mark: TaskMark = { taskRef: ref, taskWords: words, taskThere: listed.has(ref) };
          marks.push(Decoration.node(offset, offset + node.nodeSize, {}, mark));
        });
        return DecorationSet.create(state.doc, marks);
      },
    },
  });
}

/** Scrolls to one to-do of the page and shows which (from the todo list's "open the note"). */
export function showTask(view: EditorView, context: { library: string; page: string }, key: string, nth: number): boolean {
  let found = -1;
  eachTask(view.state.doc, context, (ref, _words, offset) => { if (found === -1 && ref.endsWith(`#${key}:${nth}`)) found = offset; });
  if (found === -1) return false;
  const dom = view.nodeDOM(found) as HTMLElement | null;
  if (!dom) return false;
  dom.scrollIntoView({ block: "center" });
  dom.classList.remove("nt-flash");
  void dom.offsetWidth;
  dom.classList.add("nt-flash");
  return true;
}

/* ── Files put in a page ── */

/** The files of a paste or a drop, put in the page where they landed, one after another, as `![[name]]`, each on a
 * line of its own (`onItsOwnLine`). Answers what was kept of each, with what the home node read of a PDF or text file. */
export async function putFiles(view: EditorView, files: File[], at: number, page: string, attach: NotesAddresses["attach"], onError: (message: string) => void): Promise<Attached[]> {
  let pos = at;
  const kept: Attached[] = [];
  for (const file of files) {
    try {
      const attached = await attach(file, page);
      const { name } = attached;
      kept.push(attached);
      const node = schema.nodes.wiki.create({ target: name, embed: true, raw: "" });
      const tr = view.state.tr;
      pos = onItsOwnLine(tr, Math.min(pos, view.state.doc.content.size), node);
      view.dispatch(tr);
    } catch (error) {
      onError(t("notes.uploadFailed", { why: failureWhy(error) }));
    }
  }
  return kept;
}

export type Attached = Awaited<ReturnType<NotesAddresses["attach"]>>;

/** Puts a picture or file at `at`. In a paragraph with words in it, it goes on a line of its own, the words after it
 * on the next: pasted at the end of a sentence it was saved as `Words.![[a.png]]`, one line, the picture inside the
 * sentence. In a list item, a heading or a table cell it stays where it landed. Answers where the next one goes. */
function onItsOwnLine(tr: Transaction, at: number, node: PmNode): number {
  const block = tr.doc.resolve(at).parent;
  if (block.type !== schema.nodes.paragraph || !block.content.size) {
    tr.insert(at, node);
    return at + node.nodeSize;
  }
  let pos = at;
  // Splitting closes this paragraph and opens the next: two positions on.
  if (tr.doc.resolve(pos).parentOffset > 0) { tr.split(pos); pos += 2; }
  tr.insert(pos, node);
  pos += node.nodeSize;
  const $end = tr.doc.resolve(pos);
  if ($end.parentOffset < $end.parent.content.size) { tr.split(pos); pos += 2; }
  return pos;
}
