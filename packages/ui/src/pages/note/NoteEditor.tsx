/** One page, written as it looks (docs/research/notes-editor.md 3.2): ProseMirror, with our own keys and Markdown
 * shortcuts (editorKeys.ts). It saves a moment after you stop typing, and a file changed elsewhere is never written
 * over (usePageSave.ts). The menu typed into the words is useSlashMenu.ts; what is picked to put in, Pickers.tsx. */
import { useKeepLink } from "../../shell/keepLink.ts";
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { baseKeymap } from "prosemirror-commands";
import { dropCursor } from "prosemirror-dropcursor";
import { history, undo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { Fragment, Slice, type Node as PmNode } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView, type Decoration } from "prosemirror-view";
import { blanksBefore, isImageName, newWidget, opensSafely, parsePage, writeBlocks, type ParsedPage } from "@zirma/module-notes/markdown";
import type { PageDetail, PageMark, Suggestion } from "@zirma/module-notes/types";
import { blocksToDoc, docToBlocks, looksLikeMarkdown, markdownSlice, pastedHTML, schema } from "./schema.ts";
import { iconMarkup } from "../../shell/icons.tsx";
import { headingBlock, likeliestBlock, placeEdits, suggestionCard, suggestKey, suggestPlugin } from "./suggest.ts";
import type { AskOn, Material } from "./square.ts";
import { carriesOwnPicture } from "./ownPicture.ts";
import { clipboardSerializer, copyPicture } from "./copyPicture.ts";
import { embedView, fileUrl, isFileName, linkName, putFiles, showTask, tasksKey, tasksPlugin, type Attached, type PageContext } from "./embeds.ts";
import { CalloutView, Overlays, type AddressAsk } from "./blocks.tsx";
import type { LinkPage } from "./linkMenu.ts";
import { t } from "../../i18n/index.ts";
import { useNotesAddresses } from "./addresses.ts";
import { askedKey, askedPlugin, insertAfterAsked, replaceAsked, selectedSource, type AskKind, type Selected } from "./ask.ts";
import { fileTarget, studyPlugin } from "./study.ts";
import { marksByPrint, marksKey, marksPlugin, nodePrint } from "./marks.ts";
import { filesOf } from "./Batch.tsx";
import { REVEAL_CARET, revealInScroll } from "../../viewport.ts";
import { goTo as goBack, placeOf, type NotePlace } from "./place.ts";
import { editingRaw, RawView } from "./math.ts";
import { cardsPlugin, stampsPlugin } from "./materials.ts";
import type { PickLink } from "./LinkPick.tsx";
import type { NoteChats } from "./chats.ts";
import { KeyboardBar } from "./keyboardBar.tsx";
import { arrangeIn, benchPlugin, codeView, unfoldBench, widgetKey, type Face, type Faces } from "./widgets/view.ts";
import { BenchTray, WidgetFace } from "./widgets/Widget.tsx";
import { folderOf } from "./widgets/where.ts";
import { WidgetPageContext, type WidgetPage } from "./widgets/world.ts";
import { heldEdits } from "./heldEdits.ts";
import { isTextish, keys, rules, trailing } from "./editorKeys.ts";
import { ItemView } from "./itemView.ts";
import { ELSEWHERE, standingOn, usePageSave, type SaveState } from "./usePageSave.ts";
import { useSlashMenu } from "./useSlashMenu.ts";
import { FileChooser, Pickers, putLinks, type FileChooserHandle, type Picking } from "./Pickers.tsx";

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
  /** Nothing here waits to be saved and the file changed elsewhere: what changed is put in where it stands, the cursor
   * and ⌘Z staying with the words they are in. */
  follow(text: string, fp: string): void;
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

/** A page with nothing written in it yet: one empty line. */
const isBlank = (doc: PmNode) => doc.childCount <= 1 && !doc.firstChild?.content.size;
const ADDRESS = /^https?:\/\/\S+$/i;
/** HTML that carries its own formatting (a web page, a chat's rendered reply), pasted as it is. */
const SEMANTIC_HTML = /<(?:strong|b|em|i|s|del|h[1-6]|ul|ol|li|table|a|code|blockquote|img)[\s>]/i;

export interface NoteEditorProps {
  detail: PageDetail;
  readOnly: boolean;
  /** How the page is looked at; its words as they are, unless said. */
  mode?: EditorMode;
  /** A bench being arranged by hand (docs/design/workbench.md §4.3): each component shows what can be done to it,
   * and under them what can be put on. */
  arranging?: boolean;
  handle?: Ref<EditorHandle>;
  /** How saving goes (usePageSave.ts). */
  save: {
    onState(state: SaveState): void;
    /** The page's file changed elsewhere while it was written in, and those changes were brought in beside the user's
     * (they touched other blocks); the page is saved again with both. */
    onMerged?(): void;
  };
  /** The words changed here (typed, pasted, a to-do ticked). */
  onEdit?(): void;
  /** Whether the page has no words at all, said when it changes (an empty page offers ways to start it). */
  onBlank?(blank: boolean): void;
  /** Something the user did could not be done (a file not put in). */
  onError(message: string): void;
  /** What the page points to, and where a press on it goes. */
  links: {
    /** A link to a page was clicked. */
    onLink(target: string): void;
    /** Whether a page by this name is in the library (a link to one that is not is dashed). */
    exists(target: string): boolean;
    /** A line's `p.12` was clicked: the link to that page of a file (`Attachments/x.pdf#page=12`). */
    onSource?(target: string): void;
    /** Zirma's square on a material in the page was pressed (square.ts): the page opens the ways to ask beside it. */
    onSquare?: AskOn;
  };
  /** What the + list and the / menu offer to put in the page. */
  menu?: {
    /** Makes a page under this one and answers its name. */
    onSubpage?(): Promise<string | null>;
    /** The pages `[[` offers to link to. */
    pages?: readonly LinkPage[];
    /** The links saved in Links, for 「从链接里选」 (absent when Links is not there). */
    savedLinks?: readonly PickLink[];
    /** The user's conversations: those 「对话」 offers, and how a card put in the page reads and opens one. */
    chats?: NoteChats;
    /** 「找相关的」: asks Zirma for what belongs with this page (absent where it cannot be asked). */
    onFindRelated?(): void;
  };
  /** Words and files put into the page by pasting or dropping. */
  input?: {
    /** Words to paste in as the page opens (pasted onto Recent, which made this page for them). */
    paste?: string | null;
    /** Words were pasted into the page while it had nothing in it: the page may offer to tidy them (NoteSheet.tsx). */
    onPasted?(text: string): void;
    /** Words were pasted into the page while it had words of its own (notes-study.md 3.1): it may offer to merge them. */
    onAdded?(text: string): void;
    /** Files were put in the page (pasted, dropped, picked), with what the home node read of each PDF or text file. */
    onFiled?(kept: Attached[]): void;
    /** Two files or more, or a folder, put on the page: a batch, one page each (notes-study.md 4), not embeds here. */
    onBatch?(files: Promise<File[]>): void;
  };
  /** Asking Zirma about the page's words, and its answer under them. */
  ask?: {
    /** The user asks Zirma about the selected words (the bar over them: explain, translate, ask; ⌘J asks). */
    onAsk?(selected: Selected, kind: AskKind): void;
    /** The user asks Zirma about the page (`/ask`). */
    onAskPage?(): void;
    /** Whether the words last asked about are still being asked about (in the bar, or being answered): they stay
     * marked until not. */
    asked?: boolean;
    /** Where the answer to the asked words is drawn (Notes' answer card), under their block while they are marked. */
    answer?: HTMLElement | null;
    /** Escape in the page while the answer is open: it goes. */
    onLetGo?(): void;
  };
  /** What Zirma did here. */
  zirma?: {
    /** The blocks Zirma wrote (notes-agent.md §3.7): a mark beside the first of each write, and where a click goes. */
    marks?: readonly PageMark[];
    /** The run whose reply is pointed at in Zirma's panel: the blocks it wrote light up. */
    lit?: string | null;
    onMark?(mark: PageMark): void;
    /** Zirma's suggestions to change words here, shown in place. */
    suggestions?: readonly Suggestion[];
    onDecide?(suggestion: Suggestion, accept: boolean): void;
  };
  /** What the page brings into view as it opens. */
  opening?: {
    /** One to-do: `<words key>:<which>`. */
    focus?: string | null;
    /** Words to find and flash (a line the assistant gathered from here), or a heading a link named. */
    flash?: string | { heading: string } | null;
  };
  /** The to-dos of this page already on the todo list (by ref), and how to put one there. */
  tasks?: { listed: ReadonlySet<string>; put(ref: string, words: string): void };
}

export function NoteEditor(props: NoteEditorProps) {
  const { detail, readOnly, mode = "page", arranging = false, handle, menu, ask, zirma, tasks } = props;
  const notes = useNotesAddresses();
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const chooser = useRef<FileChooserHandle>(null);
  /** A web address is being asked for (the list's Link or Video), to go where the cursor is. */
  const [addressAsk, setAddressAsk] = useState<AddressAsk | null>(null);
  /** 「从链接里选」 or 「对话」 is open. */
  const [picking, setPicking] = useState<Picking | null>(null);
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
  /** A cover is used, not typed in; what its components change is still saved. */
  const typed = !readOnly && mode !== "bench";
  /** The user put the cursor in the words (since the page was loaded): it marks where 「放进这一页」 goes. */
  const placed = useRef(false);
  /** The page as a paste into it while empty left it (EditorHandle.pastedAs). */
  const pastedAs = useRef<string | null>(null);
  /** Changes with every change to the editor, for what floats over it. */
  const [tick, setTick] = useState(0);
  const redraw = () => setTick((n) => n + 1);
  const keep = useKeepLink();
  const latest = useRef({ ...props, keep, here: detail.id });
  latest.current = { ...props, keep, here: detail.id };
  const saving = usePageSave({ detail, readOnly, view, onState: props.save.onState, onMerged: props.save.onMerged });
  /** The selected words go to the bar under the page, and stay marked here while they are asked about. */
  const askSelected = (kind: AskKind = "ask"): boolean => {
    const editor = view.current;
    const onAsk = latest.current.ask?.onAsk;
    const picked = editor && onAsk ? selectedSource(editor.state) : null;
    if (!editor || !onAsk || !picked) return false;
    // The mark shows the words from now on; the selection's own bar goes (the cursor is about to leave for the bar).
    const tr = editor.state.tr.setMeta(askedKey, { from: picked.from, to: picked.to }).setMeta("addToHistory", false);
    editor.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(picked.to))));
    onAsk(picked, kind);
    return true;
  };
  const slashContext = {
    newSubpage: () => latest.current.menu?.onSubpage?.() ?? Promise.resolve(null),
    pickFiles: (from?: "photos" | "camera") => chooser.current?.choose(from),
    askAddress: (kind: AddressAsk) => setAddressAsk(kind),
    ask: askSelected,
    askPage: () => latest.current.ask?.onAskPage?.(),
    links: () => ({ pages: latest.current.menu?.pages ?? [], here: latest.current.here }),
    ...(menu?.savedLinks ? { pickLinks: () => setPicking("links") } : {}),
    ...(menu?.chats ? { pickChats: () => setPicking("chats") } : {}),
    ...(menu?.onFindRelated ? { findRelated: menu.onFindRelated } : {}),
  };
  // The editor's keys are set up once per page: they read the menu's choices as drawn now, not as they were then
  // (saved links, conversations or 「找相关」 can arrive after the page opens).
  const slashNow = useRef(slashContext);
  slashNow.current = slashContext;
  const slash = useSlashMenu(() => slashNow.current, redraw);
  const blankNow = useRef<boolean | null>(null);
  const tellBlank = (doc: PmNode) => {
    const blank = isBlank(doc);
    if (blank === blankNow.current) return;
    blankNow.current = blank;
    latest.current.onBlank?.(blank);
  };
  const hooks = { list: () => latest.current.zirma?.suggestions ?? [], decide: (one: Suggestion, accept: boolean) => latest.current.zirma?.onDecide?.(one, accept), mark: iconMarkup("zirma") };
  const context = (): PageContext => ({
    page: detail.id, library: detail.library, exists: (target) => latest.current.links.exists(target),
    ...(latest.current.links.onSquare ? { square: (at: HTMLElement, material: Material) => latest.current.links.onSquare?.(at, material) } : {}),
    source: (target: string) => latest.current.links.onSource?.(target),
    card: notes.card,
    // Without the conversations a card keeps the title the file wrote: never 「不在了」 for want of asking.
    ...(latest.current.menu?.chats ? { chat: (id: string) => latest.current.menu?.chats?.read(id) ?? Promise.resolve(null) } : {}),
    ...(latest.current.menu?.chats?.open ? { openChat: (id: string) => latest.current.menu?.chats?.open?.(id) } : {}),
    // Read when the cursor comes to an address's line, so it says what is saved now.
    ...(latest.current.keep ? { keep: { saved: (url: string) => latest.current.keep?.saved(url) ?? true, save: (url: string) => latest.current.keep?.save(url) } } : {}),
  });
  /** Files into the page where they landed; then the page hears what was kept. */
  const putHere = (editor: EditorView, chosen: File[], at: number) => {
    void putFiles(editor, chosen, at, detail.id, notes.attach, (message) => latest.current.onError(message)).then((kept) => { if (kept.length) latest.current.input?.onFiled?.(kept); });
  };

  const load = (text: string, fp: string | null) => {
    placed.current = false;
    saving.standOn(text, fp);
    const editor = view.current;
    if (editor) { editor.updateState(stateFor(saving.page.current.parsed)); tellBlank(editor.state.doc); }
    redraw();
  };
  useImperativeHandle(handle, () => ({
    id: detail.id,
    flush: saving.flush,
    load,
    follow(text, fp) { if (!saving.follow({ text, fp })) load(text, fp); },
    markdown() {
      return view.current ? writeBlocks(docToBlocks(view.current.state.doc)) : saving.page.current.text;
    },
    copied() { saving.copied(view.current?.state.doc ?? null); },
    pastedAs: () => pastedAs.current,
    fp: () => saving.page.current.fp,
    dirty: saving.dirty,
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
    putLinks(links) {
      setPicking((was) => (was === "links" ? null : was));
      putLinks(view.current, links);
    },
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
    : readOnly ? [studyPlugin(), marksPlugin(() => latest.current.zirma?.onMark), editingRaw, cardsPlugin({ forms: false }), stampsPlugin()] : [studyPlugin(), marksPlugin(() => latest.current.zirma?.onMark), editingRaw, cardsPlugin({ forms: true }), stampsPlugin(), rules, keymap({ "Mod-j": () => askSelected("ask") }), keys, keymap(baseKeymap), history(), dropCursor({ color: "var(--alf)" }), trailing,
      tasksPlugin(context), suggestPlugin(hooks), askedPlugin(() => latest.current.ask?.answer ?? null)];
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
      saving.page.current = standingOn(taken.edit.text, taken.edit.fp);
    }
    const editor = new EditorView(host.current!, {
      // Looked at another way: the same words, with what was not saved yet.
      state: keptDoc.current ? EditorState.create({ doc: keptDoc.current, plugins: pluginsFor() }) : stateFor(saving.page.current.parsed),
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
        latest.current.links.onLink(node.attrs.target as string);
        return true;
      },
      handleDOMEvents: {
        // The cursor left the words (for the bar under the page, say): they are saved now, so a question asked
        // next is about the page as it stands.
        blur() { setFocused(false); void saving.flush(); return false; },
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
        const onBatch = latest.current.input?.onBatch;
        if (files.length >= 2 && onBatch) { onBatch(Promise.resolve(files)); return true; }
        if (files.length) {
          putHere(view, files, view.state.selection.from);
          return true;
        }
        const text = event.clipboardData?.getData("text/plain")?.trim() ?? "";
        if (text && isBlank(view.state.doc)) {
          latest.current.input?.onPasted?.(text);
          // The page as the paste leaves it, read once it is in (it goes in after this).
          const editor = view;
          window.setTimeout(() => { pastedAs.current = writeBlocks(docToBlocks(editor.state.doc)); }, 0);
        } else if (text) latest.current.input?.onAdded?.(text);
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
        const onBatch = latest.current.input?.onBatch;
        if (transfer && (files.length >= 2 || folder) && onBatch) { event.preventDefault(); onBatch(filesOf(transfer)); return true; }
        const at = view.posAtCoords({ left: (event as DragEvent).clientX, top: (event as DragEvent).clientY })?.pos ?? view.state.selection.from;
        event.preventDefault();
        putHere(view, files, at);
        return true;
      },
      handleKeyDown(_view, event) {
        if (event.isComposing) return false;
        // Escape lets an answer under asked words go (when no / menu is open to close first).
        const asking = latest.current.ask;
        if (event.key === "Escape" && !slash.isOpen() && asking?.answer && asking.onLetGo) { asking.onLetGo(); return true; }
        return slash.key(editor, event);
      },
      dispatchTransaction(transaction) {
        editor.updateState(editor.state.apply(transaction));
        if (transaction.docChanged) tellBlank(editor.state.doc);
        slash.follow(editor.state, editable);
        redraw();
        if (transaction.docChanged && !readOnly && !transaction.getMeta(ELSEWHERE)) {
          latest.current.onEdit?.();
          // What a component changed (a door put on) is saved now; typing, a moment after it stops.
          saving.changed(!!transaction.getMeta(widgetKey));
        }
      },
    });
    view.current = editor;
    if (taken) {
      const standing = saving.page.current;
      void taken.landed.then((written) => {
        // A save from heldEdits wrote them while the page opened: the page stands on that version, so its own save is
        // not refused as changed elsewhere.
        if (written && saving.page.current === standing && standing.fp === taken.edit.fp && !standing.busy) {
          standing.text = written.text;
          standing.fp = written.fp;
          standing.parsed = parsePage(written.text);
        }
        if (view.current === editor) void saving.flush();
      });
    }
    tellBlank(editor.state.doc);
    if (mode !== "bench") editor.dispatch(editor.state.tr.setMeta(marksKey, { marks: marksByPrint(latest.current.zirma?.marks), lit: latest.current.zirma?.lit ?? null }).setMeta("addToHistory", false));
    if (editable) editor.dispatch(editor.state.tr.setMeta(tasksKey, latest.current.tasks?.listed ?? new Set()).setMeta("addToHistory", false));
    const { focus, flash } = latest.current.opening ?? {};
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
    const pasted = editable ? latest.current.input?.paste?.trim() : "";
    if (pasted && isBlank(editor.state.doc)) {
      latest.current.input?.onPasted?.(pasted);
      if (ADDRESS.test(pasted)) editor.dispatch(editor.state.tr.replaceSelectionWith(schema.nodes.atom.create({ raw: pasted }), false));
      else editor.pasteText(pasted);
      pastedAs.current = writeBlocks(docToBlocks(editor.state.doc));
      void saving.flush();
    }
    const warn = (event: BeforeUnloadEvent) => {
      if (saving.page.current.busy || saving.dirty()) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    const leave = () => void saving.flush();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("pagehide", leave);
      // Words not saved yet are held in this window (heldEdits.ts).
      saving.close(editor, key);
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
  }, [zirma?.suggestions, typed]);
  const unplaced = view.current && zirma?.suggestions?.length ? placeEdits(view.current.state.doc, zirma.suggestions).unplaced : [];

  // The answer's card came or went: drawn again under the words.
  useEffect(() => {
    const editor = view.current;
    if (editor && typed) editor.dispatch(editor.state.tr.setMeta("answer", true).setMeta("addToHistory", false));
  }, [ask?.answer, typed]);

  // Asked and answered (or let go of): the words are no longer marked.
  useEffect(() => {
    const editor = view.current;
    if (editor && !ask?.asked && askedKey.getState(editor.state)) editor.dispatch(editor.state.tr.setMeta(askedKey, null).setMeta("addToHistory", false));
  }, [ask?.asked]);

  // What Zirma wrote here was read again (the page changed), or a reply is pointed at in the panel.
  useEffect(() => {
    const editor = view.current;
    if (editor && mode !== "bench") editor.dispatch(editor.state.tr.setMeta(marksKey, { marks: marksByPrint(zirma?.marks), lit: zirma?.lit ?? null }).setMeta("addToHistory", false));
  }, [zirma?.marks, zirma?.lit, mode]);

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
        slash={slash.drawn}
        context={slashContext} address={addressAsk ? { kind: addressAsk, close: () => setAddressAsk(null) } : null} />}
      <Pickers picking={picking} view={view} savedLinks={menu?.savedLinks} chats={menu?.chats} onDone={() => setPicking(null)} />
      {/* The bar over a phone's keyboard is the page's last row, under the words that scroll (notes.css shows it only
          on a phone with its keyboard up). */}
      {typed && focused && view.current && wrap.current?.closest(".nt-main") && createPortal(
        <KeyboardBar view={view.current} context={slashContext} tick={tick} />, wrap.current.closest(".nt-main")!)}
      {/* Any files; pictures alone (a phone then offers its photo library); one picture straight from the camera. */}
      <FileChooser handle={chooser} onChosen={(chosen) => { if (view.current) putHere(view.current, chosen, view.current.state.selection.from); }} />
    </div>
  );
}
