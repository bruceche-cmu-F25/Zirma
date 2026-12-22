/** One page, written as it looks (docs/research/notes-editor.md 3.2): ProseMirror, with our own keys and Markdown
 * shortcuts. It saves a moment after you stop typing: the blocks you did not change are copied from the file, the
 * ones you changed are written, and the result must read back as what you see, or it is not saved (3.1). One save
 * is on its way at a time, each from the version the last one left (3.4); a file changed elsewhere is never
 * written over: you choose. */
import { useKeepLink } from "../../shell/keepLink.ts";
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { baseKeymap, setBlockType, splitBlock, splitBlockAs, toggleMark, chainCommands, exitCode } from "prosemirror-commands";
import { dropCursor } from "prosemirror-dropcursor";
import { history, redo, undo } from "prosemirror-history";
import { InputRule, inputRules, textblockTypeInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import type { Node as PmNode } from "prosemirror-model";
import { EditorState, Plugin, TextSelection, type Command } from "prosemirror-state";
import { EditorView, type Decoration, type NodeView } from "prosemirror-view";
import { assignSources, blanksBefore, compose, isImageName, newWidget, opensSafely, parsePage, writeBlocks, type ParsedPage } from "@zirma/module-notes/markdown";
import type { PageDetail, PageMark, Suggestion } from "@zirma/module-notes/types";
import { blocksToDoc, docToBlocks, looksLikeMarkdown, markdownSlice, pastedHTML, schema } from "./schema.ts";
import { Fragment, Slice } from "prosemirror-model";
import { iconMarkup } from "../../shell/icons.tsx";
import { headingBlock, likeliestBlock, placeEdits, suggestionCard, suggestKey, suggestPlugin } from "./suggest.ts";
import type { AskOn, Material } from "./square.ts";
import { carriesOwnPicture } from "./ownPicture.ts";
import { clipboardSerializer, copyPicture } from "./copyPicture.ts";
import { embedView, fileUrl, isFileName, linkName, putFiles, showTask, taskOf, tasksKey, tasksPlugin, type PageContext, type TaskMark } from "./embeds.ts";
import { CalloutView, cellAt, menuAt, menuItems, Overlays, tableCommands, type AddressAsk, type MenuAt } from "./blocks.tsx";
import type { LinkPage } from "./linkMenu.ts";
import { t } from "../../i18n/index.ts";
import { useNotesAddresses } from "./addresses.ts";
import { askedKey, askedPlugin, insertAfterAsked, replaceAsked, selectedSource, type AskKind, type Selected } from "./ask.ts";
import { fileTarget, studyPlugin } from "./study.ts";
import { marksByPrint, marksKey, marksPlugin, nodePrint } from "./marks.ts";
import type { Attached } from "./embeds.ts";
import { filesOf } from "./Batch.tsx";
import { REVEAL_CARET, revealInScroll } from "../../viewport.ts";
import { goTo as goBack, placeOf, type NotePlace } from "./place.ts";
import { editingRaw, RawView } from "./math.ts";
import { addressAs, cardsPlugin, stampsPlugin } from "./materials.ts";
import { LinkPick, type PickLink } from "./LinkPick.tsx";
import { ChatPick } from "./ChatPick.tsx";
import { chatLine } from "@zirma/protocol";
import type { NoteChats, PickChat } from "./chats.ts";
import { videoOf } from "@zirma/module-notes/media";
import { KeyboardBar } from "./keyboardBar.tsx";
import { arrangeIn, benchPlugin, codeView, unfoldBench, widgetKey, type Face, type Faces } from "./widgets/view.ts";
import { BenchTray, WidgetFace } from "./widgets/Widget.tsx";
import { folderOf } from "./widgets/where.ts";
import { WidgetPageContext, type WidgetPage } from "./widgets/world.ts";
import { changedRuns, mergeBlocks } from "./merge.ts";
import { heldEdits, type HeldEdit } from "./heldEdits.ts";

/** A change brought into the editor from the file (its changes made elsewhere, merge.ts): not the user's typing, so
 * not in their ⌘Z and not a reason to save. */
const ELSEWHERE = "zirma-elsewhere";
/** A block of the page as text, to compare it with another. */
const blockKey = (node: PmNode) => JSON.stringify(node.toJSON());
const blocksOf = (doc: PmNode) => { const out: PmNode[] = []; doc.forEach((node) => out.push(node)); return out; };
const docOf = (parsed: ParsedPage) => blocksToDoc(parsed.blocks.map((source) => source.block), blanksBefore(parsed));

function revealCaret(view: EditorView): boolean {
  if (!document.documentElement.hasAttribute("data-keyboard")) return false;
  const scroll = view.dom.closest<HTMLElement>(".workspace[data-phone] .nt-scroll");
  if (!scroll) return false;
  const { selection } = view.state;
  if (selection instanceof TextSelection) {
    const caret = view.coordsAtPos(selection.head);
    revealInScroll(scroll, caret);
    const { node } = view.domAtPos(selection.head);
    const table = (node instanceof Element ? node : node.parentElement)?.closest(".nt-table");
    if (table) {
      const bounds = table.getBoundingClientRect();
      if (caret.left < bounds.left) table.scrollLeft += caret.left - bounds.left;
      else if (caret.right > bounds.right) table.scrollLeft += caret.right - bounds.right;
    }
  }
  return true;
}

export type SaveState =
  | { kind: "saved" }
  | { kind: "saving" }
  /** The words would not read back as shown: not saved; they are still here, and can go to a new page. */
  | { kind: "unsaved" }
  /** The file changed elsewhere since: what is there now (null: the page is gone). */
  | { kind: "changed"; current: { text: string; fp: string } | null }
  /** The notes moved to another folder while this page was open. */
  | { kind: "library" }
  /** The save failed on the way (the home node not reached, or it broke): not written; the words are still here, and
   * the next change (or Retry) tries again. */
  | { kind: "failed"; error: unknown };

/** How a page is looked at. `page`: its words, written as they look. `bench`: a folder's cover as the workbench it
 * is (docs/design/workbench.md §4): its `zirma` blocks drawn as components in three places (widgets/view.ts), used
 * but not typed in. A cover looked at as a `page` is the code blocks it is written as. */
export type EditorMode = "page" | "bench";

export interface EditorHandle {
  readonly id: string;
  /** Saves now (before leaving the page, changing its icon). False if the latest edit is still unsaved. */
  flush(): Promise<boolean>;
  /** Takes the file's version and shows it (after "changed elsewhere": use theirs). */
  load(text: string, fp: string | null): void;
  /** The page as Markdown, for "save as a new page" when this one cannot be saved. */
  markdown(): string;
  /** The user kept these words as a separate page. Only later edits need recovery. */
  copied(): void;
  /** The page as it read right after words were pasted into it while it was empty (Markdown), or null: what tidying
   * them may reshape. A line not in it is one the user wrote since. */
  pastedAs(): string | null;
  /** The version of the file this page last read or saved. */
  fp(): string | null;
  /** Whether there are words not saved yet. */
  dirty(): boolean;
  /** The asked words as they read now (plain), or null when they are no longer marked: changed since they were asked
   * about, a translation of them is not put in their place. */
  askedText(): string | null;
  /** The asked words as the file would have them now (Markdown), for a follow-up question about them. */
  askedSource(): string | null;
  /** Takes back the last change, as ⌘Z does (a translation put in, from the toast). */
  undo(): void;
  /** The asked words replaced by `markdown`, or `markdown` put after their block (`quote`: as quote lines). Written
   * like typing: ⌘Z takes it back, and the page saves. False when the words are no longer marked. */
  putAsked(markdown: string, where: "replace" | "after", quote?: boolean): boolean;
  /** The fingerprint of the block the cursor is in (on an empty line, the nearest above with words), when the user has put it somewhere on this page since it was
   * loaded; null otherwise (「放进这一页」 then goes under the part the question named, or at the end). */
  cursorBlock(): string | null;
  /** Scrolls to the heading a link names (`[[#小标题]]`) and flashes it; false when the page has no such heading. */
  reveal(heading: string): boolean;
  /** Saved links put in where the cursor is (or at the end), each on a line of its own (「从链接里选」 on an empty page). */
  putLinks(links: readonly PickLink[]): void;
  /** Where the page stands in `scroller`: its top block, and the cursor if it was put in the words (place.ts). */
  placeIn(scroller: HTMLElement): NotePlace | null;
  /** Back to where it stood (place.ts `goTo`); false while its block is not drawn yet. */
  goTo(place: NotePlace, scroller: HTMLElement): boolean;
  /** The cursor where it is, the keyboard given to the words, and nothing scrolled for it. */
  focusQuiet(): void;
}

/** Scrolls the block at `at` into the middle and flashes it for a moment. */
function flashAt(editor: EditorView, at: number): boolean {
  const dom = at === -1 ? null : editor.nodeDOM(at) as HTMLElement | null;
  if (!dom?.classList) return false;
  dom.scrollIntoView({ block: "center" });
  dom.classList.add("nt-flash");
  window.setTimeout(() => dom.classList.remove("nt-flash"), 2200);
  return true;
}

/* ── Keys ── */

const isTextish = (node: PmNode) => node.type === schema.nodes.code_block || node.type === schema.nodes.raw;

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
    if (node.type !== schema.nodes.item) return by === 1 ? false : false;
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

const keys = keymap({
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

/* ── Markdown as you type, at the start of a line ── */

function toItem(pattern: RegExp, attrs: (match: RegExpMatchArray) => Record<string, unknown>) {
  return textblockTypeInputRule(pattern, schema.nodes.item, attrs);
}

const rules = inputRules({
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
const trailing = new Plugin({
  appendTransaction(_transactions, _old, state) {
    const last = state.doc.lastChild;
    if (last && last.type === schema.nodes.paragraph) return null;
    return state.tr.insert(state.doc.content.size, schema.nodes.paragraph.create()).setMeta("addToHistory", false);
  },
});

/* ── How some blocks look ── */

/** A list item: its marker (a to-do's box), its words, and, on a to-do of a page being written, "to todos" or "on your
 * todos" (`tasksPlugin`) at the row's end, beside the words: they wrap before it, so it never drops onto a line of its
 * own or moves as they are typed. */
class ItemView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private node: PmNode;
  private task: TaskMark | undefined;
  private taskEl: HTMLElement | null = null;
  constructor(node: PmNode, view: EditorView, getPos: () => number | undefined, editable: boolean, decorations: readonly Decoration[], private put: (ref: string, words: string) => void) {
    this.node = node;
    this.dom = document.createElement("div");
    const marker = document.createElement(node.attrs.list === "task" ? "button" : "span");
    marker.className = "nt-marker";
    marker.contentEditable = "false";
    if (node.attrs.list === "task") {
      const box = marker as HTMLButtonElement;
      box.type = "button";
      box.setAttribute("role", "checkbox");
      box.setAttribute("aria-label", t("notes.done"));
      box.disabled = !editable;
      box.addEventListener("mousedown", (event) => event.preventDefault());
      box.addEventListener("click", () => {
        const pos = getPos();
        if (pos === undefined) return;
        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, checked: !this.node.attrs.checked }));
      });
    }
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "nt-item-text";
    this.dom.append(marker, this.contentDOM);
    this.paint();
    this.showTask(taskOf(decorations));
  }
  /** The classes paint() put on, the item's own: others on it are decorations' (a line from a file), kept. */
  private painted: string[] = [];
  private paint() {
    const { list, depth, checked, number } = this.node.attrs as { list: string; depth: number; checked: boolean; number: number };
    this.dom.classList.remove(...this.painted);
    this.painted = ["nt-item", `nt-${list}`, ...(checked ? ["nt-checked"] : [])];
    this.dom.classList.add(...this.painted);
    this.dom.style.setProperty("--depth", String(depth));
    const marker = this.dom.firstElementChild as HTMLElement;
    if (list === "task") marker.setAttribute("aria-checked", String(!!checked));
    else marker.textContent = list === "ordered" ? `${number}.` : "";
  }
  /** "To todos" (a button) or "on your todos"; nothing when the row is not a to-do with words, or the page is read. */
  private showTask(task: TaskMark | undefined) {
    const was = this.task;
    this.task = task;
    if (was?.taskThere === task?.taskThere && !!was === !!task) return;
    this.taskEl?.remove();
    this.taskEl = null;
    if (!task) return;
    const el = document.createElement(task.taskThere ? "span" : "button");
    el.className = task.taskThere ? "nt-in-todo" : "nt-to-todo";
    el.contentEditable = "false";
    el.textContent = task.taskThere ? t("notes.inTodo") : t("notes.toTodo");
    if (!task.taskThere) {
      (el as HTMLButtonElement).type = "button";
      el.addEventListener("mousedown", (event) => event.preventDefault());
      el.addEventListener("click", () => { if (this.task && !this.task.taskThere) this.put(this.task.taskRef, this.task.taskWords); });
    }
    this.taskEl = el;
    this.dom.append(el);
  }
  update(node: PmNode, decorations: readonly Decoration[]) {
    if (node.type !== this.node.type || node.attrs.list !== this.node.attrs.list) return false;
    this.node = node;
    this.paint();
    this.showTask(taskOf(decorations));
    return true;
  }
  /** A press on "to todos" is the button's, not the editor's (no cursor put there, no selection started). */
  stopEvent(event: Event) {
    return !!this.taskEl && this.taskEl.contains(event.target as Node);
  }
  ignoreMutation(mutation: MutationRecord | { type: "selection"; target: Node }) {
    return mutation.type !== "selection" && !this.contentDOM.contains(mutation.target as Node);
  }
}

/** A page with nothing written in it yet: one empty line. */
const isBlank = (doc: PmNode) => doc.childCount <= 1 && !doc.firstChild?.content.size;
const ADDRESS = /^https?:\/\/\S+$/i;
/** HTML that carries its own formatting (a web page, a chat's rendered reply), pasted as it is. */
const SEMANTIC_HTML = /<(?:strong|b|em|i|s|del|h[1-6]|ul|ol|li|table|a|code|blockquote|img)[\s>]/i;

export function NoteEditor({ detail, readOnly, mode = "page", arranging = false, onLink, onState, onBlank, handle, exists, tasks, focus, flash, suggestions, onDecide, onError, onEdit, onMerged, onSubpage, onPasted, onAdded, onFiled, onSource, onSquare, onBatch, paste, onAsk, onAskPage, asked, answer, onLetGo, marks, lit, onMark, pages, savedLinks, chats, onFindRelated }: {
  detail: PageDetail;
  readOnly: boolean;
  /** How the page is looked at; its words as they are, unless said. */
  mode?: EditorMode;
  /** A bench being arranged by hand (docs/design/workbench.md §4.3): each component shows what can be done to it,
   * and under them what can be put on. */
  arranging?: boolean;
  /** A link to a page was clicked. */
  onLink(target: string): void;
  onState(state: SaveState): void;
  /** Whether the page has no words at all, said when it changes (an empty page offers ways to start it). */
  onBlank?(blank: boolean): void;
  handle?: Ref<EditorHandle>;
  /** Whether a page by this name is in the library (a link to one that is not is dashed). */
  exists(target: string): boolean;
  /** The to-dos of this page already on the todo list (by ref), and how to put one there. */
  tasks?: { listed: ReadonlySet<string>; put(ref: string, words: string): void };
  /** One to-do to bring into view when the page opens: `<words key>:<which>`. */
  focus?: string | null;
  /** Words to find and flash when the page opens (a line the assistant gathered from here), or a heading a link named. */
  flash?: string | { heading: string } | null;
  /** The assistant's suggestions to change words here, shown in place. */
  suggestions?: readonly Suggestion[];
  onDecide?(suggestion: Suggestion, accept: boolean): void;
  /** Something the user did could not be done (a file not put in). */
  onError(message: string): void;
  /** The words changed here (typed, pasted, a to-do ticked). */
  onEdit?(): void;
  /** The page's file changed elsewhere while it was written in, and those changes were brought in beside the user's
   * (they touched other blocks); the page is saved again with both. */
  onMerged?(): void;
  /** Makes a page under this one (from the / menu) and answers its name. */
  onSubpage?(): Promise<string | null>;
  /** Words were pasted into the page while it had nothing in it: the page may offer to tidy them (Notes.tsx). */
  onPasted?(text: string): void;
  /** Words were pasted into the page while it had words of its own (notes-study.md 3.1): it may offer to merge them. */
  onAdded?(text: string): void;
  /** Files were put in the page (pasted, dropped, picked), with what the home node read of each PDF or text file. */
  onFiled?(kept: Attached[]): void;
  /** A line's `p.12` was clicked: the link to that page of a file (`Attachments/x.pdf#page=12`). */
  onSource?(target: string): void;
  /** Zirma's square on a material in the page was pressed (square.ts): the page opens the ways to ask beside it. */
  onSquare?: AskOn;
  /** Two files or more, or a folder, put on the page: a batch, one page each (notes-study.md 4), not embeds here. */
  onBatch?(files: Promise<File[]>): void;
  /** Words to paste in as the page opens (pasted onto Recent, which made this page for them). */
  paste?: string | null;
  /** The user asks Zirma about the selected words (the bar over them: explain, translate, ask; ⌘J asks), or about the
   * page (`/ask`). */
  onAsk?(selected: Selected, kind: AskKind): void;
  onAskPage?(): void;
  /** Whether the words last asked about are still being asked about (in the bar, or being answered): they stay
   * marked until not. */
  asked?: boolean;
  /** Where the answer to the asked words is drawn (Notes' answer card), under their block while they are marked. */
  answer?: HTMLElement | null;
  /** Escape in the page while the answer is open: it goes. */
  onLetGo?(): void;
  /** The blocks Zirma wrote (notes-agent.md §3.7): a mark beside the first of each write, and where a click goes. */
  marks?: readonly PageMark[];
  /** The run whose reply is pointed at in Zirma's panel: the blocks it wrote light up. */
  lit?: string | null;
  onMark?(mark: PageMark): void;
  /** The pages `[[` offers to link to. */
  pages?: readonly LinkPage[];
  /** The links saved in Links, for 「从链接里选」 (absent when Links is not there). */
  savedLinks?: readonly PickLink[];
  /** The user's conversations: how a card put in the page reads and opens one, and those 「对话」 offers. */
  chats?: NoteChats;
  /** 「找相关的」 in the + list: asks Zirma for what belongs with this page (absent where it cannot be asked). */
  onFindRelated?(): void;
}) {
  const notes = useNotesAddresses();
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  /** A web address is being asked for (the list's Link or Video), to go where the cursor is. */
  const [addressAsk, setAddressAsk] = useState<AddressAsk | null>(null);
  /** 「从链接里选」 is open. */
  const [pickingLinks, setPickingLinks] = useState(false);
  const [pickingChats, setPickingChats] = useState(false);
  /** The cursor is in the page's words: the bar over a phone's keyboard is theirs (keyboardBar.tsx). */
  const [focused, setFocused] = useState(false);
  const view = useRef<EditorView | null>(null);
  /** The components on the page, as the editor has them now: each is drawn into the place the editor made for it. */
  const [faces, setFaces] = useState<readonly Face[]>([]);
  const faceList = useRef<Faces>({
    put: (face) => setFaces((was) => (was.some((one) => one.id === face.id) ? was.map((one) => (one.id === face.id ? face : one)) : [...was, face])),
    drop: (id) => setFaces((was) => was.filter((one) => one.id !== id)),
  });
  /** The words as they stood when the page was last looked at another way (`mode`): what is not saved yet stays. */
  const keptDoc = useRef<PmNode | null>(null);
  const copied = useRef<PmNode | null>(null);
  /** A cover is used, not typed in; what its components change is still saved. */
  const typed = !readOnly && mode !== "bench";
  /** The user put the cursor in the words (since the page was loaded): it marks where 「放进这一页」 goes. */
  const placed = useRef(false);
  /** The page as a paste into it while empty left it (EditorHandle.pastedAs). */
  const pastedAs = useRef<string | null>(null);
  /** Changes with every change to the editor, for what floats over it. */
  const [tick, setTick2] = useState(0);
  const [slashIndex, setSlashIndex] = useState(0);
  /** The `/` that was closed with Escape: its menu stays closed until the cursor leaves it. */
  const dismissed = useRef<number | null>(null);
  /** The menu typed into the words (`/` or `[[`), if one is open, and its chosen line. */
  const slashRef = useRef<{ at: MenuAt | null; index: number }>({ at: null, index: 0 });
  /** The selected words go to the bar under the page, and stay marked here while they are asked about. */
  const askSelected = (kind: AskKind = "ask"): boolean => {
    const editor = view.current;
    const picked = editor && latest.current.onAsk ? selectedSource(editor.state) : null;
    if (!editor || !picked) return false;
    // The mark shows the words from now on; the selection's own bar goes (the cursor is about to leave for the bar).
    const tr = editor.state.tr.setMeta(askedKey, { from: picked.from, to: picked.to }).setMeta("addToHistory", false);
    editor.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(picked.to))));
    latest.current.onAsk!(picked, kind);
    return true;
  };
  const slashContext = {
    newSubpage: () => latest.current.onSubpage?.() ?? Promise.resolve(null),
    pickFiles: (from?: "photos" | "camera") => (from === "photos" ? photos : from === "camera" ? camera : files).current?.click(),
    askAddress: (kind: AddressAsk) => setAddressAsk(kind),
    ask: askSelected,
    askPage: () => latest.current.onAskPage?.(),
    links: () => ({ pages: latest.current.pages ?? [], here: latest.current.here }),
    ...(savedLinks ? { pickLinks: () => setPickingLinks(true) } : {}),
    ...(chats ? { pickChats: () => setPickingChats(true) } : {}),
    ...(onFindRelated ? { findRelated: onFindRelated } : {}),
  };
  // The editor's keys are set up once per page: they read the menu's choices as drawn now, not as they were then
  // (saved links, conversations or 「找相关」 can arrive after the page opens).
  const slashNow = useRef(slashContext);
  slashNow.current = slashContext;
  /** Saved links put where the cursor was, each on a line of its own: a web page as its card, a video as its cover
   * (docs/design/links-notes.md §2), after the cursor's line, or in its place when that line is empty. */
  const putLinks = (chosen: readonly PickLink[]) => {
    setPickingLinks(false);
    putLines(chosen.map((link) => (link.video && videoOf(link.url) ? addressAs(link.url, "embed") : link.url)));
  };
  /** Conversations put where the cursor was, each on a line of its own as its card (notes-links-chats.md §4). */
  const putChats = (chosen: readonly PickChat[]) => {
    setPickingChats(false);
    putLines(chosen.map((chat) => chatLine(chat.id, chat.title)));
  };
  /** Pieces kept as written (addresses, conversations), each on a line of its own, after the cursor's line, or in its
   * place when that line is empty; the cursor after them. */
  const putLines = (raws: readonly string[]) => {
    const editor = view.current;
    if (!editor || !raws.length) return;
    const lines = raws.map((raw) => schema.nodes.paragraph.create(null, schema.nodes.atom.create({ raw })));
    const { $from } = editor.state.selection;
    const inBlock = $from.depth >= 1;
    const empty = inBlock && !$from.parent.content.size && $from.parent.type === schema.nodes.paragraph;
    const start = inBlock ? (empty ? $from.before(1) : $from.after(1)) : editor.state.doc.content.size;
    let tr = empty ? editor.state.tr.replaceWith(start, $from.after(1), lines) : editor.state.tr.insert(start, lines);
    const after = start + lines.reduce((size, line) => size + line.nodeSize, 0);
    if (after >= tr.doc.content.size) tr = tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
    editor.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(after + 1, tr.doc.content.size)))).scrollIntoView());
    editor.focus();
  };
  const page = useRef<{ parsed: ParsedPage; text: string; fp: string | null; busy: boolean; again: boolean; stuck: boolean }>({
    parsed: parsePage(detail.text), text: detail.text, fp: detail.fp, busy: false, again: false, stuck: false,
  });
  const timer = useRef<number | undefined>(undefined);
  const settled = useRef<Array<(saved: boolean) => void>>([]);
  const [, setTick] = useState(0);
  const report = useRef(onState);
  report.current = onState;
  const blankNow = useRef<boolean | null>(null);
  const tellBlank = (doc: PmNode) => {
    const blank = isBlank(doc);
    if (blank === blankNow.current) return;
    blankNow.current = blank;
    latest.current.onBlank?.(blank);
  };
  const linkTo = useRef(onLink);
  linkTo.current = onLink;
  const keep = useKeepLink();
  const latest = useRef({ exists, tasks, onError, onEdit, onMerged, onSubpage, suggestions, onDecide, onPasted, onAdded, onFiled, onSource, onSquare, onBatch, onAsk, onAskPage, answer, onLetGo, marks, lit, onMark, onBlank, pages, chats, keep, here: detail.id });
  latest.current = { exists, tasks, onError, onEdit, onMerged, onSubpage, suggestions, onDecide, onPasted, onAdded, onFiled, onSource, onSquare, onBatch, onAsk, onAskPage, answer, onLetGo, marks, lit, onMark, onBlank, pages, chats, keep, here: detail.id };
  const hooks = { list: () => latest.current.suggestions ?? [], decide: (one: Suggestion, accept: boolean) => latest.current.onDecide?.(one, accept), mark: iconMarkup("zirma") };
  const context = (): PageContext => ({
    page: detail.id, library: detail.library, exists: (target) => latest.current.exists(target),
    ...(latest.current.onSquare ? { square: (at: HTMLElement, material: Material) => latest.current.onSquare?.(at, material) } : {}),
    source: (target: string) => latest.current.onSource?.(target),
    card: notes.card,
    // Without the conversations a card keeps the title the file wrote: never 「不在了」 for want of asking.
    ...(latest.current.chats ? { chat: (id: string) => latest.current.chats?.read(id) ?? Promise.resolve(null) } : {}),
    ...(latest.current.chats?.open ? { openChat: (id: string) => latest.current.chats?.open?.(id) } : {}),
    // Read when the cursor comes to an address's line, so it says what is saved now.
    ...(latest.current.keep ? { keep: { saved: (url: string) => latest.current.keep?.saved(url) ?? true, save: (url: string) => latest.current.keep?.save(url) } } : {}),
  });
  /** Files into the page where they landed; then the page hears what was kept. */
  const putHere = (editor: EditorView, chosen: File[], at: number) => {
    void putFiles(editor, chosen, at, detail.id, notes.attach, (message) => latest.current.onError(message)).then((kept) => { if (kept.length) latest.current.onFiled?.(kept); });
  };

  /** The file changed elsewhere since this page read it: its changes are put into the editor where they touch none of
   * the user's (merge.ts), as one step outside ⌘Z, and the page then stands on that version of the file. False, with
   * nothing changed, when they touch the same blocks: the user chooses (SaveBanner). */
  const bringIn = (editor: EditorView, current: typeof page.current, theirs: { text: string; fp: string }): boolean => {
    const theirsParsed = parsePage(theirs.text);
    const base = blocksOf(docOf(current.parsed)), mine = blocksOf(editor.state.doc), elsewhere = blocksOf(docOf(theirsParsed));
    const taken = mergeBlocks(base.map(blockKey), mine.map(blockKey), elsewhere.map(blockKey));
    if (!taken?.length) return false;
    const merged = taken.map((one) => (one.side === "mine" ? mine : elsewhere)[one.at]);
    const runs = changedRuns(mine.map(blockKey), merged.map(blockKey));
    if (!runs) return false;
    // Where each of the editor's blocks starts; the runs come last first, so each place still holds when its turn comes.
    const starts = [0];
    for (const node of mine) starts.push(starts[starts.length - 1] + node.nodeSize);
    const tr = editor.state.tr;
    for (const run of runs) tr.replaceWith(starts[run.from], starts[run.to], merged.slice(run.withFrom, run.withTo));
    editor.dispatch(tr.setMeta("addToHistory", false).setMeta(ELSEWHERE, true));
    current.text = theirs.text;
    current.fp = theirs.fp;
    current.parsed = theirsParsed;
    return true;
  };

  const dirty = () => {
    const editor = view.current;
    if (!editor || readOnly) return false;
    const current = page.current;
    const composed = compose(current.parsed, assignSources(current.parsed, docToBlocks(editor.state.doc)));
    return !composed.ok || composed.text !== current.text;
  };

  const flush = async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    const current = page.current;
    const editor = view.current;
    if (readOnly) return true;
    if (!editor || current.stuck) return false;
    if (current.busy) { current.again = true; return new Promise((resolve) => settled.current.push(resolve)); }
    const sent = editor.state.doc;
    const blocks = docToBlocks(sent);
    const composed = compose(current.parsed, assignSources(current.parsed, blocks));
    if (!composed.ok) { report.current({ kind: "unsaved" }); return false; }
    if (composed.text === current.text) { report.current({ kind: "saved" }); return true; }
    current.busy = true;
    report.current({ kind: "saving" });
    let answer: Awaited<ReturnType<typeof notes.save>> | { failed: unknown };
    try {
      answer = await notes.save({ library: detail.library, id: detail.id, base: current.fp, text: composed.text });
    } catch (error) {
      answer = { failed: error };
    }
    current.busy = false;
    if (view.current !== editor || page.current !== current) {
      // An unmounted editor must not report a late failure or merge into the next page. What it wrote is still noted:
      // words of it held after it closed stand on that version (heldEdits.ts).
      if ("ok" in answer && answer.ok) { current.fp = answer.fp; current.text = composed.text; current.parsed = parsePage(composed.text); }
      const saved = "ok" in answer && answer.ok && editor.state.doc === sent;
      for (const resolve of settled.current.splice(0)) resolve(saved);
      return saved;
    }
    if ("failed" in answer) report.current({ kind: "failed", error: answer.failed });
    else if (answer.ok) {
      current.fp = answer.fp;
      current.text = composed.text;
      current.parsed = parsePage(composed.text);
      // Typing during a slow save may still be inside the debounce interval when navigation resumes.
      if (editor.state.doc !== sent) current.again = true;
      else report.current({ kind: "saved" });
    } else if (answer.reason === "changed" && answer.current && bringIn(editor, current, answer.current)) {
      // What changed elsewhere is in the editor now, beside the user's words, and the page stands on that version:
      // saved again at once, on top of it.
      current.again = true;
      latest.current.onMerged?.();
    } else {
      // Not written: nothing more is tried until the user chooses.
      current.stuck = true;
      report.current(answer.reason === "changed" ? { kind: "changed", current: answer.current } : { kind: answer.reason === "library" ? "library" : "unsaved" });
    }
    let saved = "ok" in answer && answer.ok;
    if (current.again && !current.stuck) { current.again = false; saved = await flush(); }
    for (const resolve of settled.current.splice(0)) resolve(saved);
    return saved;
  };

  useImperativeHandle(handle, () => ({
    id: detail.id,
    flush,
    load(text, fp) {
      placed.current = false;
      const parsed = parsePage(text);
      page.current = { parsed, text, fp, busy: false, again: false, stuck: false };
      const editor = view.current;
      if (editor) { editor.updateState(stateFor(parsed)); tellBlank(editor.state.doc); }
      report.current({ kind: "saved" });
      setTick((n) => n + 1);
    },
    markdown() {
      return view.current ? writeBlocks(docToBlocks(view.current.state.doc)) : page.current.text;
    },
    copied() { copied.current = view.current?.state.doc ?? null; },
    pastedAs: () => pastedAs.current,
    fp: () => page.current.fp,
    dirty,
    askedSource() {
      const editor = view.current;
      const range = editor ? askedKey.getState(editor.state) : null;
      return editor && range ? selectedSource(editor.state, range)?.text ?? null : null;
    },
    undo() {
      const editor = view.current;
      if (editor) undo(editor.state, editor.dispatch);
    },
    askedText() {
      const editor = view.current;
      const range = editor ? askedKey.getState(editor.state) : null;
      return editor && range ? editor.state.doc.textBetween(range.from, range.to, "\n", " ") : null;
    },
    reveal(heading) {
      const editor = view.current;
      return !!editor && flashAt(editor, headingBlock(editor.state.doc, heading));
    },
    putLinks(links) { putLinks(links); },
    placeIn(scroller) {
      const editor = view.current;
      return editor ? placeOf(editor, scroller, placed.current && !readOnly) : null;
    },
    goTo(place, scroller) {
      const editor = view.current;
      if (!editor || !goBack(editor, scroller, readOnly ? { top: place.top } : place)) return false;
      if (place.caret && !readOnly) placed.current = true;
      return true;
    },
    focusQuiet() {
      const editor = view.current;
      if (editor && !readOnly) (editor.dom as HTMLElement).focus({ preventScroll: true });
    },
    cursorBlock() {
      const editor = view.current;
      if (!editor || !placed.current) return null;
      // On an empty line (the + list opened there), the nearest line above with words in it.
      const { $from } = editor.state.selection;
      if ($from.depth < 1) return null;
      for (let index = $from.index(0); index >= 0; index--) {
        const print = nodePrint(editor.state.doc.child(index));
        if (print) return print;
      }
      return null;
    },
    putAsked(markdown, where, quote) {
      const editor = view.current;
      const range = editor && !readOnly ? askedKey.getState(editor.state) : null;
      if (!editor || !range) return false;
      const tr = where === "replace" ? replaceAsked(editor.state, range, markdown) : insertAfterAsked(editor.state, range, markdown, quote);
      if (!tr) return false;
      editor.dispatch(tr.scrollIntoView());
      return true;
    },
  }));

  // ⌘J with words selected asks about them; with none, the workspace's ⌘J puts the cursor in the bar (the page).
  const pluginsFor = () => mode === "bench" ? [benchPlugin(), cardsPlugin({ forms: false }), stampsPlugin()]
    : readOnly ? [studyPlugin(), marksPlugin(() => latest.current.onMark), editingRaw, cardsPlugin({ forms: false }), stampsPlugin()] : [studyPlugin(), marksPlugin(() => latest.current.onMark), editingRaw, cardsPlugin({ forms: true }), stampsPlugin(), rules, keymap({ "Mod-j": () => askSelected("ask") }), keys, keymap(baseKeymap), history(), dropCursor({ color: "var(--alf)" }), trailing,
      tasksPlugin(context), suggestPlugin(hooks), askedPlugin(() => latest.current.answer ?? null)];
  const stateFor = (parsed: ParsedPage) => EditorState.create({
    doc: blocksToDoc(parsed.blocks.map((source) => source.block), blanksBefore(parsed)), plugins: pluginsFor(),
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: made again only for another page, library, mode or read-only state: remaking it at every render would lose the cursor and the undo history
  useEffect(() => {
    const editable = typed;
    const key = JSON.stringify([detail.library, detail.id]);
    // Words not saved when this page last closed (back or forward, another module): they are put back, and saved.
    const taken = readOnly ? null : heldEdits.take(key);
    if (taken) {
      keptDoc.current = taken.edit.doc;
      page.current = { text: taken.edit.text, fp: taken.edit.fp, parsed: parsePage(taken.edit.text), busy: false, again: false, stuck: false };
    }
    const editor = new EditorView(host.current!, {
      // Looked at another way: the same words, with what was not saved yet.
      state: keptDoc.current ? EditorState.create({ doc: keptDoc.current, plugins: pluginsFor() }) : stateFor(page.current.parsed),
      editable: () => editable,
      attributes: { class: "nt-doc", spellcheck: "false", "aria-label": t("notes.body") },
      nodeViews: {
        item: (node, v, getPos, decorations) => new ItemView(node, v, getPos, editable, decorations, (ref, words) => latest.current.tasks?.put(ref, words)),
        callout: (node, v, getPos) => new CalloutView(node, v, getPos, editable),
        wiki: (node, v, getPos) => embedView(node, context(), v, getPos),
        atom: (node, v, getPos, decorations) => embedView(node, context(), v, getPos, decorations),
        raw: (node, v, getPos) => new RawView(node, v, getPos),
        ...(mode === "bench" ? { code_block: (node: PmNode, v: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[]) => codeView(node, v, getPos, decorations, faceList.current) } : {}),
      },
      handleClickOn(_view, _pos, node) {
        if (node.type !== schema.nodes.wiki) return false;
        const name = linkName(node.attrs.target as string);
        // A picture is selected by a click; a file opens; a page is gone to.
        // A line's `p.12` opens that page of the file itself (WikiView), not the whole file.
        if (!node.attrs.embed && fileTarget(node.attrs.target as string)) return true;
        if (isFileName(name)) {
          if (node.attrs.embed && isImageName(name)) return false;
          window.open(fileUrl(name, detail.id), "_blank", "noopener,noreferrer");
          return true;
        }
        linkTo.current(node.attrs.target as string);
        return true;
      },
      handleDOMEvents: {
        // The cursor left the words (for the bar under the page, say): they are saved now, so a question asked
        // next is about the page as it stands.
        blur() { setFocused(false); void flush(); return false; },
        // A picture copied or cut alone goes on the clipboard as the picture too, not only its address (copyPicture.ts).
        copy(view) { copyPicture(view.state, latest.current.here); return false; },
        cut(view) { copyPicture(view.state, latest.current.here); return false; },
        focus() { placed.current = true; setFocused(true); return false; },
        [REVEAL_CARET](view, event) {
          if (!revealCaret(view)) return false;
          event.preventDefault();
          return true;
        },
        // A link in the words opens, in a new tab, as it does on a page you read; one a page may not open, never.
        click(_view, event) {
          const link = (event.target as Element).closest?.("a.nt-link, a.nt-file, a.nt-card") as HTMLAnchorElement | null;
          if (!link) return false;
          event.preventDefault();
          if (opensSafely(link.href)) window.open(link.href, "_blank", "noopener,noreferrer");
          return true;
        },
      },
      handleScrollToSelection: revealCaret,
      handlePaste(view, event) {
        if (!editable) return false;
        // A picture copied out of a page comes with its bytes: it is the same picture, not a new file to keep.
        const own = carriesOwnPicture(event.clipboardData?.getData("text/html") ?? "");
        const files = own ? [] : [...(event.clipboardData?.files ?? [])];
        if (files.length >= 2 && latest.current.onBatch) { latest.current.onBatch(Promise.resolve(files)); return true; }
        if (files.length) {
          putHere(view, files, view.state.selection.from);
          return true;
        }
        const text = event.clipboardData?.getData("text/plain")?.trim() ?? "";
        if (text && isBlank(view.state.doc)) {
          latest.current.onPasted?.(text);
          // The page as the paste leaves it, read once it is in (it goes in after this).
          const editor = view;
          window.setTimeout(() => { pastedAs.current = writeBlocks(docToBlocks(editor.state.doc)); }, 0);
        } else if (text) latest.current.onAdded?.(text);
        // Markdown copied from a code editor comes with HTML that is only its source, coloured: read the Markdown.
        const html = event.clipboardData?.getData("text/html") ?? "";
        const { $from } = view.state.selection;
        if (html && !SEMANTIC_HTML.test(html) && looksLikeMarkdown(text) && !isTextish($from.parent) && $from.parent.type !== schema.nodes.table_cell) {
          view.dispatch(view.state.tr.replaceSelection(markdownSlice(text)).scrollIntoView());
          return true;
        }
        // An address pasted: a link on the words picked, or the address itself, which opens when clicked.
        if (!ADDRESS.test(text)) return false;
        const { from, to, empty } = view.state.selection;
        if (!empty && view.state.doc.resolve(from).parent.inlineContent && !isTextish(view.state.doc.resolve(from).parent)) {
          view.dispatch(view.state.tr.addMark(from, to, schema.marks.link.create({ href: text })));
          return true;
        }
        if (isTextish(view.state.selection.$from.parent)) return false;
        view.dispatch(view.state.tr.replaceSelectionWith(schema.nodes.atom.create({ raw: text }), false));
        return true;
      },
      // Lists from a web page stay lists (one block per item, with its depth); a table's cells keep their words.
      transformPastedHTML: (html) => pastedHTML(html),
      clipboardSerializer: clipboardSerializer(schema, () => latest.current.here),
      // Plain text: Markdown is read as Markdown; other text is one block per line, as words only, and the formatting
      // at the cursor is not put on it.
      clipboardTextParser(text, $context) {
        if ($context.parent.type !== schema.nodes.table_cell && looksLikeMarkdown(text)) return markdownSlice(text);
        const lines = text.replace(/\r\n?/g, "\n").split("\n");
        const blocks = lines.filter((line) => line.trim()).map((line) => schema.nodes.paragraph.create(null, schema.text(line)));
        return new Slice(Fragment.from(blocks.length ? blocks : [schema.nodes.paragraph.create()]), 1, 1);
      },
      handleDrop(view, event) {
        if (!editable) return false;
        const transfer = (event as DragEvent).dataTransfer;
        const files = [...(transfer?.files ?? [])];
        if (!files.length) return false;
        // Two files or more, or a folder: a batch (its entries are taken now, while the drop still holds them).
        const folder = [...(transfer?.items ?? [])].some((item) => item.webkitGetAsEntry?.()?.isDirectory);
        if (transfer && (files.length >= 2 || folder) && latest.current.onBatch) { event.preventDefault(); latest.current.onBatch(filesOf(transfer)); return true; }
        const at = view.posAtCoords({ left: (event as DragEvent).clientX, top: (event as DragEvent).clientY })?.pos ?? view.state.selection.from;
        event.preventDefault();
        putHere(view, files, at);
        return true;
      },
      handleKeyDown(_view, event) {
        const open = slashRef.current;
        if (event.isComposing) return false;
        // Escape lets an answer under asked words go (when no / menu is open to close first).
        if (event.key === "Escape" && !open.at && latest.current.answer && latest.current.onLetGo) { latest.current.onLetGo(); return true; }
        if (!open.at) return false;
        const items = menuItems(open.at, slashNow.current);
        if (!items.length) return false;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const next = (open.index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
          slashRef.current.index = next; setSlashIndex(next);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          items[Math.min(open.index, items.length - 1)].choose(editor);
          slashRef.current.at = null;
          return true;
        }
        if (event.key === "Escape") { dismissed.current = open.at.from; slashRef.current.at = null; setTick2((n) => n + 1); return true; }
        return false;
      },
      dispatchTransaction(transaction) {
        editor.updateState(editor.state.apply(transaction));
        if (transaction.docChanged) tellBlank(editor.state.doc);
        const at = editable ? menuAt(editor.state) : null;
        if (at && dismissed.current !== at.from) {
          if (slashRef.current.at?.from !== at.from || slashRef.current.at.query !== at.query) { slashRef.current.index = 0; setSlashIndex(0); }
          slashRef.current.at = at;
        } else {
          slashRef.current.at = null;
          if (!at) dismissed.current = null;
        }
        setTick2((n) => n + 1);
        if (transaction.docChanged && !readOnly && !transaction.getMeta(ELSEWHERE)) {
          latest.current.onEdit?.();
          window.clearTimeout(timer.current);
          // What a component changed (a door put on) is saved now; typing, a moment after it stops.
          if (transaction.getMeta(widgetKey)) void flush();
          else timer.current = window.setTimeout(() => void flush(), 700);
        }
      },
    });
    view.current = editor;
    if (taken) {
      const standing = page.current;
      void taken.landed.then((written) => {
        // A save from heldEdits wrote them while the page opened: the page stands on that version, so its own save is
        // not refused as changed elsewhere.
        if (written && page.current === standing && standing.fp === taken.edit.fp && !standing.busy) {
          standing.text = written.text;
          standing.fp = written.fp;
          standing.parsed = parsePage(written.text);
        }
        if (view.current === editor) void flush();
      });
    }
    tellBlank(editor.state.doc);
    if (mode !== "bench") editor.dispatch(editor.state.tr.setMeta(marksKey, { marks: marksByPrint(latest.current.marks), lit: latest.current.lit ?? null }).setMeta("addToHistory", false));
    if (editable) editor.dispatch(editor.state.tr.setMeta(tasksKey, latest.current.tasks?.listed ?? new Set()).setMeta("addToHistory", false));
    if (focus) {
      const [key, nth] = focus.split(":");
      requestAnimationFrame(() => showTask(editor, { library: detail.library, page: detail.id }, key, Number(nth)));
    }
    // Opened from a source number on one of the assistant's pages: the line it came from flashes.
    if (flash) {
      // Or, opened from a link to one of its headings (`[[页#小标题]]`), that heading.
      requestAnimationFrame(() => void flashAt(editor, typeof flash === "string" ? likeliestBlock(editor.state.doc, flash) : headingBlock(editor.state.doc, flash.heading)));
    }
    // A new page opens with the cursor in its first line.
    if (editable && !detail.text.trim()) editor.dispatch(editor.state.tr.setSelection(TextSelection.atStart(editor.state.doc)));
    // Made for words pasted onto Recent: they go in as a paste here would, and are saved at once.
    const pasted = editable ? paste?.trim() : "";
    if (pasted && isBlank(editor.state.doc)) {
      latest.current.onPasted?.(pasted);
      if (ADDRESS.test(pasted)) editor.dispatch(editor.state.tr.replaceSelectionWith(schema.nodes.atom.create({ raw: pasted }), false));
      else editor.pasteText(pasted);
      pastedAs.current = writeBlocks(docToBlocks(editor.state.doc));
      void flush();
    }
    const warn = (event: BeforeUnloadEvent) => {
      if (page.current.busy || dirty()) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    const leave = () => void flush();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("pagehide", leave);
      const current = page.current;
      if (copied.current !== editor.state.doc && (current.busy || dirty())) {
        // Held in this window, and saved from there if this last save does not get through (heldEdits.ts).
        const edit: HeldEdit = { key, library: detail.library, id: detail.id, title: detail.title, doc: editor.state.doc, text: current.text, fp: current.fp };
        const { save } = notes;
        heldEdits.hold(edit);
        void flush().then((saved) => {
          if (saved) { heldEdits.settle(edit, { saved: true }); return; }
          const composed = compose(current.parsed, assignSources(current.parsed, docToBlocks(edit.doc)));
          heldEdits.settle(edit, { saved: false, text: current.text, fp: current.fp, write: composed.ok ? composed.text : null, stuck: current.stuck, save });
        });
      }
      keptDoc.current = editor.state.doc;
      editor.destroy();
      view.current = null;
    };
    // One editor per page and way of looking at it: the page's id and library pick it; later changes to the detail are
    // loaded on purpose.
  }, [detail.id, detail.library, readOnly, mode]);

  // New or answered suggestions: drawn again.
  useEffect(() => {
    const editor = view.current;
    if (editor && typed) editor.dispatch(editor.state.tr.setMeta(suggestKey, true).setMeta("addToHistory", false));
  }, [suggestions, typed]);
  const unplaced = view.current && suggestions?.length ? placeEdits(view.current.state.doc, suggestions).unplaced : [];

  // The answer's card came or went: drawn again under the words.
  useEffect(() => {
    const editor = view.current;
    if (editor && typed) editor.dispatch(editor.state.tr.setMeta("answer", true).setMeta("addToHistory", false));
  }, [answer, typed]);

  // Asked and answered (or let go of): the words are no longer marked.
  useEffect(() => {
    const editor = view.current;
    if (editor && !asked && askedKey.getState(editor.state)) editor.dispatch(editor.state.tr.setMeta(askedKey, null).setMeta("addToHistory", false));
  }, [asked]);

  // What Zirma wrote here was read again (the page changed), or a reply is pointed at in the panel.
  useEffect(() => {
    const editor = view.current;
    if (editor && mode !== "bench") editor.dispatch(editor.state.tr.setMeta(marksKey, { marks: marksByPrint(marks), lit: lit ?? null }).setMeta("addToHistory", false));
  }, [marks, lit, mode]);

  // The todo list changed (a to-do was put there): the marks at the to-dos follow.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the marks follow the listed to-dos, not every change to the todo bridge
  useEffect(() => {
    const editor = view.current;
    if (editor && typed && tasks) editor.dispatch(editor.state.tr.setMeta(tasksKey, tasks.listed).setMeta("addToHistory", false));
  }, [tasks?.listed, typed]);

  // A bench being arranged shows every small component, the folded ones too.
  useEffect(() => {
    if (arranging && mode === "bench" && view.current) unfoldBench(view.current);
  }, [arranging, mode]);

  /** The page the components are on, as each reads it (widgets/world.ts). */
  const widgetPage = useMemo<WidgetPage>(() => ({ id: detail.id, folder: folderOf(detail.id), writable: !readOnly, card: notes.card }), [detail.id, readOnly, notes]);

  return (
    <div className="nt-editor-wrap" ref={wrap}>
      {unplaced.map((one) => (
        <div key={one.id} className="nt-sug-loose">
          <p><del>{one.find}</del> → <ins>{one.replace}</ins></p>
          <div ref={(node) => { if (node && !node.firstChild) node.append(suggestionCard(one, hooks)); }} />
        </div>
      ))}
      <div className="nt-editor" ref={host} data-readonly={readOnly || undefined} data-mode={mode} />
      {/* Each component, drawn where the editor keeps its block (widgets/view.ts). */}
      {faces.length > 0 && (
        <WidgetPageContext value={widgetPage}>
          {faces.map((face) => createPortal(<WidgetFace face={face} arranging={arranging && mode === "bench"} />, face.host, String(face.id)))}
        </WidgetPageContext>
      )}
      {arranging && mode === "bench" && <BenchTray faces={faces} add={(kind) => { if (view.current) arrangeIn(view.current, { do: "add", text: newWidget(kind) }); }} />}
      {typed && <Overlays view={view.current} host={wrap.current} tick={tick}
        slash={slashRef.current.at ? { at: slashRef.current.at, index: slashIndex, setIndex: (n) => { slashRef.current.index = n; setSlashIndex(n); }, close: () => { slashRef.current.at = null; setTick2((n) => n + 1); } } : null}
        context={slashContext} address={addressAsk ? { kind: addressAsk, close: () => setAddressAsk(null) } : null} />}
      {pickingLinks && savedLinks && <LinkPick links={savedLinks} onPut={putLinks} onClose={() => { setPickingLinks(false); view.current?.focus(); }} />}
      {pickingChats && chats && <ChatPick chats={chats.list} onPut={putChats} onClose={() => { setPickingChats(false); view.current?.focus(); }} />}
      {/* The bar over a phone's keyboard is the page's last row, under the words that scroll (notes.css shows it only
          on a phone with its keyboard up). */}
      {typed && focused && view.current && wrap.current?.closest(".nt-main") && createPortal(
        <KeyboardBar view={view.current} context={slashContext} tick={tick} />, wrap.current.closest(".nt-main")!)}
      {/* Any files; pictures alone (a phone then offers its photo library); one picture straight from the camera. */}
      {([[files, {}], [photos, { accept: "image/*" }], [camera, { accept: "image/*", capture: "environment", multiple: false }]] as const).map(([ref, more], i) => (
        <input key={i} ref={ref} type="file" multiple hidden tabIndex={-1} {...more} onChange={(event) => {
          const chosen = [...(event.target.files ?? [])];
          event.target.value = "";
          if (view.current && chosen.length) putHere(view.current, chosen, view.current.state.selection.from);
        }} />
      ))}
    </div>
  );
}
