/** The notes page (docs/design/notes-two-layers.md v0.2, prototype/notes.html v5): only pages. On the left, Recent,
 * the user's pages as a tree, and the pages the assistant keeps. On the right, one page: its icon, its title (the
 * file name), its words written as they look, the pages under it and the pages that mention it. Every page has a
 * history, and a change in it can be taken back. A file changed elsewhere is never written over: the page asks. */
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type DragEvent } from "react";
import { createPortal } from "react-dom";
import type { ExecutedProposal } from "../../proposalResult.ts";
import { ASSISTANT_ACTOR, chatOf, runIs, type Conversation, type CoreEvent, type Proposal, type Run } from "@zirma/protocol";
import { ApiError } from "../../api.ts";
import { chatReader, pickChats, type NoteChats } from "./chats.ts";
import type { BatchState, HistoryEntry, NoteOp, NotePage, NotesSnapshot, PageDetail, PageMark, Suggestion, TidyState, UndoBatchAnswer } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { query } from "../../reads.ts";
import { useRead } from "../../useRead.ts";
import { jumpToTalks } from "../../shell/pageTalks.ts";
import { TalksMenu } from "../../shell/TalksMenu.tsx";
import type { PageHeadSlots } from "../../shell/page.ts";
import { useTurnPointed } from "../../shell/turnHover.ts";
import { notesReason, useNotesAddresses } from "./addresses.ts";
import { askedOfNotes, topLine, useMadeFromNotes, useTidying, useWrittenFromNotes, type PutFor, type TopLine } from "./tidying.ts";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { holdCard } from "../../shell/inUse.ts";
import { NoteEditor, type EditorHandle } from "./NoteEditor.tsx";
import type { SaveState } from "./usePageSave.ts";
import { PageGlyph } from "./pageIcons.tsx";
import { CheatSheet } from "./CheatSheet.tsx";
import { KeptView } from "./KeptView.tsx";
import { NORMAL_TEXT_WIDTH, TextWidthBar, useTextWidth } from "./TextWidth.tsx";
import { TidyLine, worthTidying, type Pasted } from "./Tidy.tsx";
import { SlideCard, StudyBar, useStudy } from "./Study.tsx";
import { BatchCard, BatchLine, useBatch } from "./Batch.tsx";
import { fileTarget, guessTitle } from "./study.ts";
import { DeletedCard } from "./Deleted.tsx";
import { useConnect } from "./Connect.tsx";
import { usePickOffer } from "./pickOffer.ts";
import { StartPage } from "./StartPage.tsx";
import { fileMaterial, type Material } from "./square.ts";
import { SquareMenu } from "./SquareMenu.tsx";
import { usePrintNote } from "./print.ts";
import { levelAbove, orderChoices, orderOf, PageOrdersContext, pagesUnder, type PageOrder } from "./order.ts";
import { useLevelOrders } from "./useLevelOrders.ts";
import { Select } from "../../shell/Select.tsx";
import { pastedWords } from "../../shell/pasted.ts";
import type { PageLine } from "../../shell/about.ts";
import type { PutReply } from "../../shell/putIn.ts";
import { useAnswer } from "./answer.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { failureKind, quietly, refusedCode } from "../../failure.ts";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { isEditable } from "../../editable.ts";
import { HistoryPanel, usePageHistory } from "./History.tsx";
import { FolderTree, NotesSide, TopOrder, type RowAct, type SideConnect, type TreeDrag } from "./NoteTree.tsx";
import { besideOf, byTime, dropPlan, linkTarget, pageAbove, pagesAbove, proposalOf, proposedEdits, proposedMoves, proposedOffer, proposedPages, putWhy, undoWhy, type OfferThing } from "./notesModel.ts";
import { marksOf, receiptOf, takeBack, type Receipt } from "./receipt.ts";
import { OfferCard } from "./OfferCard.tsx";
import { PageFoot } from "./PageFoot.tsx";
import { PageMenu, type PageMenuOpen } from "./PageMenu.tsx";
import { Recent } from "./Recent.tsx";
import { useKeptNews } from "./keptNews.ts";
import { SaveBanner } from "./SaveBanner.tsx";
import type { PickLink } from "./pickLinks.ts";
import { LinkPick } from "./LinkPick.tsx";
import { videoOf } from "@zirma/module-notes/media";
import "../../shell/side-tree.css";
import "./notes.css";
import { useKeptPlace, type PlaceKeeper } from "./useKeptPlace.ts";
import { usePageMoves } from "./usePageMoves.ts";

/** A run that is still going. */

/** What a notes op answers with, when it answers: what was made or moved, whether a step back worked and why not. */
/** What a notes op answers when it is done (a refusal is thrown: refusals.md §3.3). */
type OpAnswer = { id?: string; entry?: string | null; added?: number; stale?: true };

const RECENT_BATCH = 80;
/** At most this many files dropped on Recent become pages at once (a folder of hundreds is not meant to be). */
const DROP_MAX = 40;

/** The notes shown inside one folder: a long-term thing's (docs/design/workbench.md §3). The same page, the same
 * editor, history and tree; only the folder's own pages are listed, its cover stands where Recent does, and a new
 * page is made in the folder. */
export interface NotesScope {
  /** The folder: the tree's top. */
  root: string;
  /** The thing's name: the first step of the path above a page. */
  name: string;
  /** What stands where Recent does: the folder's cover. On a desk (`part`, the side) it is everything beside the
   * side, and is handed what only the side can do or say. */
  home: ReactNode | ((side: SideHands) => ReactNode);
  /** Above the search: the way out of the folder, and whose it is. */
  head: ReactNode;
  /** The whole side, in place of the search and the tree: a goal has its own (docs/design/desk.md §17.1), with the
   * folder's tree in it. */
  side?(folder: FolderSide): ReactNode;
}

/** What a folder's own side is handed. */
export interface FolderSide {
  /** Folds the side away again where it is a drawer, so that what a row of it opened is seen. */
  tuck(): void;
  /** The folder's pages, in the notes' own tree; and whether there are any. */
  tree: ReactNode; has: boolean;
  /** Which order its top level is in, to choose another; null with fewer than two pages there. */
  order: ReactNode;
}
/** How a folder's own side draws its tree, and what it is told of it: its pages may be open in the desk's sheets. */
export interface SideTree {
  /** The page in use on the desk, and the one out beside it. */
  used: string | null; beside: string | null;
  /** What else can be done with a page there: the first rows of its menu. */
  acts(page: NotePage): readonly RowAct[];
  /** What else a page dragged from it carries. */
  carry(event: DragEvent, page: NotePage): void;
  /** Saves the words of every sheet: before a page is moved, renamed or deleted in the tree. */
  flush(): Promise<boolean>;
  /** A page went from one id to another, the pages under it with it. */
  moved(from: string, to: string): void;
  /** A page was deleted. */
  removed(page: string): void;
}

/** What the side of a desk hands the desk drawn beside it. */
export interface SideHands {
  /** Opens the side, where it is folded away into a drawer (the app's sidebar is closed). */
  showPages(): void;
  /** What a talk about several pages is doing (规整: saving, putting in), to say over the middle. */
  status: ReactNode;
}

/** What the parts of one desk know together: the pages one of them made, touched or moved a moment ago, which the
 * page list from the home node may not have yet. A page made from the tree opens in a sheet as one made there would
 * (its name selected, and not kept if left untouched). */
export interface NotesShared { known: Map<string, number>; made: Set<string>; touched: Set<string> }
export const notesShared = (): NotesShared => ({ known: new Map(), made: new Set(), touched: new Set() });

/** The notes drawn as a part of a long-term thing's desk (docs/design/workbench.md §16.5; D2). A desk has one side
 * (`scope.side`, with the desk itself where Recent would be: `scope.home`) and, in its middle, one or two
 * sheets, each a page in the notes' own editor with everything a page has. They are this same component, so nothing
 * of a page is written twice; each part leaves out what belongs to the other, and what only one of them may do at a
 * time (answer the bar, take an answer put into the page, print) is done by the sheet in use. */
export type NotesPart =
  | {
    role: "side"; shared: NotesShared;
    /** The middle is empty, so a page Zirma makes from the bar is opened from here. */
    empty: boolean;
    /** The folder's tree, for its own side (`scope.side`). */
    tree: SideTree;
  }
  | {
    role: "sheet"; shared: NotesShared;
    /** The one in use: the bar under the page is about this page. */
    active: boolean;
    /** A page opened from this one's words (a link) goes beside it; this sheet stays as it is (§16.5). */
    beside(page: string, words?: string | { heading: string }): void;
    /** Words to bring into view in the page this sheet was just given (a link's heading). */
    flash?: { page: string; words: string | { heading: string } } | null;
    /** The desk holds each sheet's way to save its words now (before a page is moved in the tree); what comes back
     * lets go of it. */
    hold(flush: () => Promise<boolean>): () => void;
    /** The page shown here was renamed or moved from here: the desk follows it, the pages under it and what it
     * remembers of them too. */
    moved(from: string, to: string): void;
    /** Where this thing's Desk keeps each page's place: the page opens there again (useKeptPlace.ts). */
    place?: PlaceKeeper;
  };

export function Notes({ snapshot, item: asked, go, side, head, top, todos, hidden, covers, thingOf, things, scope, part, runs, receipts, proposals, line: pageLine, savedLinks, conversations }: {
  snapshot: NotesSnapshot | undefined; item: string | null; go(page: string, item?: string): void; side?: HTMLElement | null;
  /** On a phone, the page's head: the row of buttons goes there (PageProps.head). */
  head?: PageHeadSlots | null;
  /** A sheet on a desk: the desk's own buttons, in the page's row (desk.md §14: no row of the desk's own over the
   * pages). `start` before everything, `end` before the page's ···. */
  top?: { start?: ReactNode; end?: ReactNode };
  /** The pages that are in a long-term thing's folder (modules.ts `thingPages`): reached from that thing's own
   * place, so not listed here (the tree, Recent, the pages under a page). A link may still name one. One opened here
   * all the same (by its address) is the page it is written as, and says whose it is and the way there (`thingOf`). */
  hidden?: ReadonlySet<string>;
  /** The covers among them: each thing's workbench, which a link does not offer either. */
  covers?: ReadonlySet<string>;
  thingOf?(page: string): { name: string; open(): void } | null;
  /** The long-term things a page can be put into (「放进这件事」), each by its folder; none without them. */
  things?: ReadonlyArray<{ id: string; name: string; folder: string }>;
  /** Shown inside one folder; absent on the notes' own page. */
  scope?: NotesScope;
  /** Drawn as a part of a desk: its side, or one of the sheets in its middle. */
  part?: NotesPart;
  /** The bar under the page: selected words are asked about there (notes-zirma.md 2.4). */
  line?: PageLine;
  /** Changes Zirma proposed from a conversation (`note_edit`): one to this page is shown where its words are. */
  proposals?: readonly Proposal[];
  /** The todo list, to show which to-dos of a page are on it. */
  todos?: ReadonlyArray<{ source?: { kind: string; ref: string } }>;
  /** The links saved in Links, to put in a page (「从链接里选」); absent when Links is not there. */
  savedLinks?: readonly PickLink[];
  /** The user's conversations (the workspace's list): those put in a page show as their cards, and 「对话」 in the +
   * list offers the everyday ones (notes-links-chats.md §4). Absent: no cards read, nothing offered. */
  conversations?: readonly Conversation[];
  /** The turns asked of the assistant and what each changed: a page one of them made from here is opened. */
  runs?: readonly Run[];
  receipts?: Readonly<Record<string, readonly CoreEvent[]>>;
}) {
  const api = useClient();
  const notes = useNotesAddresses();
  const tell = useTell();
  /** A notes op, answered with what it did (`{}` when it says nothing). A refusal is thrown (refusals.md 3.3). */
  const op = (name: NoteOp, input: unknown) => api.op(name, input).then(({ result }) => (result ?? {}) as OpAnswer);
  const act = useAct();
  /** A move or rename refused because another page has the name is said as that; any other failure goes on, for
   * `act` to say. */
  const nameTaken = (error: unknown): null => {
    if (!(error instanceof ApiError && error.code === "exists")) throw error;
    tell.say({ text: t("notes.renameExists") });
    return null;
  };
  const pages = useMemo(() => snapshot?.pages ?? [], [snapshot?.pages]);
  const root = scope?.root ?? null;
  const asSheet = part?.role === "sheet" ? part : null, deskSide = part?.role === "side" ? part : null, sideTree = deskSide?.tree;
  /** The bar under the page is about this page: always, but for a sheet that is not the one in use. */
  const active = !asSheet || asSheet.active;
  // The conversations at a page's foot are about the page in use: the other sheet lists none of them.
  const line = useMemo(() => (pageLine && !active ? { ...pageLine, talks: { ...pageLine.talks, list: [] } } : pageLine), [pageLine, active]);
  /** The pages listed: on the notes' own page, every page that is not a long-term thing's; inside a thing's folder,
   * that folder's pages but its cover. `pages` stays all of them, for what is opened or linked. */
  const inLists = useMemo(() => {
    if (root !== null) return pages.filter((page) => page.id.startsWith(`${root}/`) && !covers?.has(page.id));
    const out = hidden ?? covers;
    return out?.size ? pages.filter((page) => !out.has(page.id)) : pages;
  }, [pages, hidden, covers, root]);
  /** The pages a link can name as it is typed: every page but the covers. */
  const linkable = useMemo(() => (covers?.size ? pages.filter((page) => !covers.has(page.id)) : pages), [pages, covers]);
  const [recent, setRecent] = useState<{ library: string | undefined; count: number }>({ library: undefined, count: RECENT_BATCH });
  const libraryId = snapshot?.library.id;
  const recentLimit = recent.library === libraryId ? recent.count : RECENT_BATCH;
  // The item is a page, and after `#`, one to-do on it to bring into view (from the todo list).
  const hash = asked ? asked.indexOf("#") : -1;
  const item = asked && hash !== -1 ? asked.slice(0, hash) : asked;
  const focus = asked && hash !== -1 ? asked.slice(hash + 1) : null;
  // A page that was open stays open when it vanishes from the library (deleted or renamed elsewhere): its words may
  // not be saved yet, and the page says what happened instead of dropping them.
  const [detail, setDetail] = useState<PageDetail | null>(null);
  const { isKnown, followed, openNew, openMoved } = usePageMoves({ go, part });
  const at = item && (pages.some((page) => page.id === item) || !snapshot || detail?.id === item || isKnown(item)) ? item : null;
  // Tidying (docs/design/notes-zirma.md 2.2): the one being done or just done on the open page, and one that was on
  // this page a moment ago and now names another: the page was given its name, and the window follows it there.
  const tidyAll = useMemo(() => snapshot?.tidy ?? [], [snapshot]);
  const tidying = useTidying({ at, tidyAll, close: act((id: string) => op("note.tidy_close", { id })), onRenamed: (from, to) => openMoved(from, to) });
  const { tidy, renamed, starting, setStarting, offers, offer, madeFor, setMadeFor } = tidying;
  const recentPages = useMemo(() => at ? [] : inLists.filter((page) => page.file).sort(byTime), [at, inLists]);
  const listed = useMemo(() => new Set((todos ?? []).filter((todo) => todo.source?.kind === "note").map((todo) => todo.source!.ref)), [todos]);
  const exists = (target: string) => {
    const name = target.toLowerCase().replace(/\.md$/, "");
    return pages.some((one) => one.id.toLowerCase() === name || one.title.toLowerCase() === name);
  };
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState(false);
  const drawerNav = useRef<HTMLElement>(null);
  // Open, where the tree is folded into a drawer (narrow: it lies over the page), it is a sheet the user opened: what
  // comes up on its own keeps off it (shell/inUse.ts). Before it is drawn, so the bottom line already under it is out
  // of sight by then.
  useLayoutEffect(() => {
    const nav = drawerNav.current;
    return drawer && nav && getComputedStyle(nav).position !== "static" ? holdCard(nav) : undefined;
  }, [drawer]);
  const [menu, setMenu] = useState<PageMenuOpen>(null);
  const [sheet, setSheet] = useState<{ path: string; text: string } | null>(null);
  /** The words to flash in the page being opened (from a source number on one of the assistant's pages). */
  const [flash, setFlash] = useState<{ page: string; words: string | { heading: string } } | null>(null);
  const suggestions = useMemo(() => snapshot?.suggestions ?? [], [snapshot]);
  /** The user's ways to start a page (notes-agent.md §3.3b): on an empty page, and above the input once files are in. */
  const starters = useMemo(() => snapshot?.starters ?? [], [snapshot]);
  /** The open page when it has no words at all (the editor says). */
  const [blank, setBlank] = useState<string | null>(null);
  /** Pages just made of files dropped on Recent, by id, with the file in each: each asks at its top, once, whether
   * Zirma should make notes of it (notes-interaction.md §4.1). Only this window's: a reload forgets them. */
  const [toKeep, setToKeep] = useState<Readonly<Record<string, Material>>>({});
  // A dot on each page with a change of Zirma's waiting: the tidying's suggestions, and changes proposed in a
  // conversation (docs/design/notes-suggestions.md S1).
  const marked = useMemo(() => new Set([...suggestions.map((one) => one.page), ...proposedPages(proposals ?? [])]), [suggestions, proposals]);
  const [title, setTitle] = useState("");
  const [help, setHelp] = useState(false);
  const [textWidth, setTextWidth] = useTextWidth();
  // This device's order for each level of pages, kept in the notes (order.ts): handed down to the tree below.
  const ordersHere = useLevelOrders(snapshot?.orders, (row) => op("note.sort", row), (error) => tell.failed(error));
  const { orders } = ordersHere;
  const textColumn = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // A page on a Desk opens where it was read and written, unless it was opened to show something (desk.md §3.2).
  const shownId = detail && detail.id === at ? detail.id : null;
  useKeptPlace({
    keeper: asSheet?.place, page: shownId, scroller, editor, active: !!asSheet?.active,
    elsewhere: !!focus || (!!shownId && (flash?.page === shownId || asSheet?.flash?.page === shownId)),
  });
  /** Pages made here, and those of them touched (anything typed). Made and left untouched, a page is not kept. */
  const made = useRef(part?.shared.made ?? new Set<string>());
  const touched = useRef(part?.shared.touched ?? new Set<string>());
  const titleField = useRef<HTMLTextAreaElement>(null);
  const [choose, setChoose] = useState<{ name: string; pages: NotePage[] } | null>(null);
  /** The rules shown in a sheet over the page: for tidying, or for explaining a file. */
  /** Words pasted onto Recent, for the page made for them. */
  const pending = useRef<{ page: string; text: string } | null>(null);

  const page = at ? pages.find((one) => one.id === at) ?? null : null;
  /** The open page is in a long-term thing's folder (docs/design/workbench.md §3), opened here by its address: its
   * place is that thing's, one press from here. */
  const thing = !scope && detail && detail.id === at ? thingOf?.(detail.id) ?? null : null;
  const history = usePageHistory(at);
  // A drop shows its order at once; the page list from the home node takes over once it has it (put down while
  // rendering, so the order never flickers back).
  const [placed, setPlaced] = useState<{ parent: string | null; ids: string[] } | null>(null);
  if (placed?.ids.every((id, rank) => pages.find((one) => one.id === id)?.rank === rank)) setPlaced(null);
  const yours = inLists.filter((one) => !one.zirma)
    .map((one) => (placed && one.parent === placed.parent && placed.ids.includes(one.id) ? { ...one, rank: placed.ids.indexOf(one.id) } : one));
  // Zirma's own layer is the notes': inside a thing's folder it is not listed.
  const kept = root !== null ? [] : pages.filter((one) => one.zirma);

  // Zirma changed one of its pages: told once in a corner (keptNews.ts), with Look and Undo.
  const { news: keptNews, dismiss: dismissKept } = useKeptNews(snapshot, at);
  const undoKept = act(async (kept: { page: string; entry: string }) => {
    dismissKept();
    const why = await op("note.undo", { entry: kept.entry }).then(() => null, refusedCode);
    if (why !== null) tell.say({ text: t(undoWhy(why)) });
    else if (at === kept.page) await reload(kept.page);
  });

  // The open page as the home node has it (docs/design/reads.md §3.3): read when it opens, and again whenever the notes
  // change, so who mentions it and what is suggested on it follow. Not read, the page says so where its words would
  // be (errors.md §4.4).
  const opened = useRead<PageDetail>(at ? query("note.page", { id: at }) : null);
  const openFailed = opened.failed;
  // The open page's file is gone (deleted or renamed elsewhere): no longer in the list, or, with pages under it, still
  // a page there but one with no file.
  const gone = !!(at && detail && detail.fp !== null && ((snapshot && !pages.some((page) => page.id === at) && !isKnown(at) && !renamed) || (opened.data?.id === at && opened.data.fp === null)));
  useEffect(() => {
    setDetail(null);
    setSave({ kind: "saved" });
    setMenu(null);
  }, [at]);
  /** Saves of this window's that landed and have not been read past yet: an answer asked before one of them holds the
   * words as they were before it. */
  const writes = useRef(0);
  const writing = useRef(false);
  /** Counts up when every save here has been read past: an answer whose words were held back is taken in then. Not when
   * that read failed: the answer still here may be from before the save. */
  const [readPast, setReadPast] = useState(0);
  const onSave = (next: SaveState) => {
    setSave(next);
    if (next.kind === "saving") { writing.current = true; return; }
    if (!writing.current) return;
    writing.current = false;
    writes.current++;
    void opened.again().then((read) => { if (--writes.current === 0 && read) setReadPast((n) => n + 1); });
  };
  // What comes back is taken in: what is around the words every time; the words only when they are not the editor's,
  // the page still has a file (`gone` says so when not), nothing here waits to be saved, and no save of this window's
  // landed since the answer was asked.
  const take = useEffectEvent((found: PageDetail) => {
    const current = editor.current;
    if (!detail || detail.id !== found.id) { setDetail(found); setTitle(found.title); return; }
    if (!current || current.id !== found.id || found.fp === current.fp()) { setDetail(found); return; }
    if (found.fp === null || current.dirty() || writes.current) { setDetail({ ...found, text: detail.text, fp: detail.fp, mtime: detail.mtime }); return; }
    current.follow(found.text, found.fp);
    setDetail(found);
  });
  useEffect(() => {
    const found = opened.data;
    if (at && found) take(found);
  }, [at, opened.data, readPast]);
  const hold = asSheet?.hold;
  // A blur and the action that follows it may share one save. Only act on the same, saved editor.
  const saved = useCallback(async () => {
    const current = editor.current;
    return !current || (await current.flush() && editor.current?.id === current.id && !editor.current.dirty());
  }, []);
  useEffect(() => hold?.(saved), [hold, saved]);
  // The way to the open page is open in the tree.
  const shownIn = at ?? sideTree?.used ?? null;
  useEffect(() => {
    if (shownIn) setOpen((was) => new Set([...was, ...pagesAbove(shownIn)]));
  }, [shownIn]);
  // A blank page just made here opens with its name selected, so typing names it (the name is the file's: it cannot
  // be empty, and "Untitled" is only until then).
  useEffect(() => {
    const id = detail?.id;
    if (!id || !made.current.has(id) || touched.current.has(id)) return;
    const field = titleField.current;
    if (field) { field.focus(); field.select(); }
  }, [detail?.id]);
  // Leaving a page made here and never touched: it is not kept (the home node checks it is as it was made). A page
  // Zirma was asked about is kept, written in or not yet: what is dropped on an empty page, or a way to start it, goes
  // to Zirma's input, not into the page, and Zirma may still be writing it when the user goes.
  const discard = useEffectEvent((id: string) => {
    if ((runs ?? []).some((run) => run.context?.open?.id === id || run.context?.selection?.id === id)) return;
    void quietly(op("note.discard", { id }), "housekeeping");
  });
  useEffect(() => () => {
    if (at && made.current.delete(at) && !touched.current.has(at)) discard(at);
  }, [at]);

  // Pasting onto Recent, with the cursor nowhere: a new page at the top, with the words in it.
  const pasteOnRecent = useEffectEvent((text: string) => void pasteNew(text));
  useEffect(() => {
    // Not onto a thing's workbench: what is pasted there is a component's (its quick note). Nor onto a desk's sheet
    // that has no page to show.
    if (at || root !== null || part) return;
    const onPaste = (event: ClipboardEvent) => {
      if (isEditable(event.target) || event.clipboardData?.files.length) return;
      const text = event.clipboardData?.getData("text/plain")?.trim();
      if (!text) return;
      event.preventDefault();
      pasteOnRecent(text);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [at, root, part]);

  // A page the assistant made from what was said in the bar under this page: opened, unless words are being written
  // in another page right now (then it is only told).
  useMadeFromNotes(runs, receipts, (id) => {
    // On a desk one part opens it: the sheet in use, or the side while the middle is empty.
    if (asSheet ? !asSheet.active : deskSide ? !deskSide.empty : false) return;
    setMadeFor({ page: id, pasted: pastedWords.waiting() });
    if (editor.current?.dirty() || document.activeElement?.closest(".nt-doc")) tell.say({ text: t("notes.tidy.madeToast", { title: id.split("/").pop()! }), look: () => void openPage(id) });
    else openNew(id);
  });

  // 「放进这一页」 (notes-agent.md §3.4): an answer in Zirma's panel goes into the user's page open here, where the
  // cursor was, else under the part the question named, else at the end; it is Zirma's, marked, and can be taken back.
  const putNow = useRef<(reply: PutReply) => Promise<boolean>>(async () => false);
  /** The answer last put into a page from here: its line at the top of that page (notes-agent.md §3.4). */
  const [putFor, setPutFor] = useState<PutFor | null>(null);
  // What Zirma wrote into a page asked in words from the bar or the panel: the same line, at the top of that page;
  // 「起草了这一页」 when it had no words before.
  useWrittenFromNotes(runs, receipts, (written) => setPutFor({ page: written.page, entry: written.entry, drafted: written.drafted }));
  const undoPut = act(async (put: { page: string; entry: string }) => {
    if (!await saved()) return;
    const why = await op("note.undo", { entry: put.entry }).then(() => null, refusedCode);
    if (why !== null) tell.say({ text: t(undoWhy(why)) });
    setPutFor(null);
    await reload(put.page);
    history.refresh();
  });
  putNow.current = async (reply) => {
    if (!detail || detail.zirma) return false;
    const id = detail.id;
    try {
      if (!await saved()) return false;
      const after = editor.current?.cursorBlock() ?? null;
      const answer = await op("note.put", { id, text: reply.text, after, near: reply.question, from: { conversation: reply.conversation, run: reply.run } })
        .catch((error: unknown) => ({ refused: refusedCode(error) }));
      if ("refused" in answer) { tell.say({ text: t(putWhy(answer.refused)) }); return false; }
      if (!answer.entry) { tell.say({ text: t("notes.put.same") }); return false; }
      await reload(id);
      history.refresh();
      // Said at the top of the page, with what else can be done with it there (§3.4).
      setPutFor({ page: id, entry: answer.entry, added: answer.added ?? 0, text: reply.text });
      return true;
    } catch (error) {
      tell.failed(error);
      return false;
    }
  };
  const putPage = detail && !detail.zirma && detail.id === at ? detail.id : null;
  const putTitle = putPage ? detail?.title ?? null : null;
  const offerPut = line?.offerPut;
  useEffect(() => {
    if (!offerPut || !putPage || putTitle === null || !active) return;
    return offerPut({ page: putPage, title: putTitle, put: (reply) => putNow.current(reply), at: () => editor.current?.cursorBlock() ?? null });
  }, [offerPut, putPage, putTitle, active]);

  // A source mark (notes-agent.md §3.7) opens the conversation the block came from at the reply that wrote it; a
  // write with no conversation the user can open (a job's) opens the history at its entry.
  const pointed = useTurnPointed();
  const onMark = (mark: PageMark) => {
    if (mark.conversation && line) { line.open(mark.conversation, mark.run ?? undefined); return; }
    history.seek(mark.entry);
  };

  const openPage = async (id: string | null, words?: string | { heading: string }) => {
    if (!await saved()) return;
    setFlash(id && words ? { page: id, words } : null);
    setDrawer(false);
    history.close();
    if (id) go("note.list", id); else go("note.list");
  };

  /** After something done here to the open page: settles once it is read again, its words taken in as any answer's
   * are. Another page is not read: it is read when it is opened. */
  const reload = (id: string) => (id === at ? opened.again() : Promise.resolve());

  const madeHere = made;
  const newPage = act(async (under: string | null, text?: string, name?: string) => {
    // Save As is the way out of a conflict. It must work even when saving the original cannot.
    if (text === undefined && !await saved()) return;
    // Inside a thing's folder, a page made "at the top" is made in the folder.
    const parent = under ?? root;
    const made = await op("note.create", { parent, title: name ?? t("notes.untitled") });
    if (!made.id) return;
    if (text === undefined) madeHere.current.add(made.id);
    else {
      const found = await api.query<PageDetail>("note.page", { id: made.id });
      await notes.save({ library: found.library, id: made.id, base: found.fp, text });
      if (editor.current?.id !== at || editor.current.markdown() !== text) return;
      editor.current.copied();
    }
    if (parent) setOpen((was) => new Set(was).add(parent));
    openNew(made.id);
  });

  /** Files dropped on Recent: a page each, made one after another, at most DROP_MAX at once. One is opened; of
   * several, how many came in is said, with a look at the first. A file that could not come in is said, the rest
   * still come. */
  const dropNew = async (dropped: Promise<File[]>) => {
    let files: File[];
    try { files = await dropped; } catch (error) { tell.failed(error); return; }
    if (!files.length) return;
    const made: string[] = [];
    let failure: unknown = null;
    for (const file of files.slice(0, DROP_MAX)) {
      try {
        // Inside a thing's folder, a file comes into the folder, as a page made there does.
        const page = await notes.drop(file, root ?? undefined);
        made.push(page.id);
        // Its page asks, once it is open, whether Zirma should make notes of it: a file Zirma reads (a PDF, a text or a
        // table; a Markdown file is a page already).
        if (page.name && fileTarget(page.name)) { const name = page.name; setToKeep((was) => ({ ...was, [page.id]: fileMaterial(name) })); }
      } catch (error) { failure ??= error; }
    }
    if (!made.length) { tell.failed(failure); return; }
    if (made.length < files.length) tell.say({ text: t("notes.home.droppedSome", { n: made.length, m: files.length - made.length }), look: () => void openPage(made[0]!) });
    else if (made.length > 1) tell.say({ text: t("notes.home.dropped", { n: made.length }), look: () => void openPage(made[0]!) });
    else void openPage(made[0]!);
  };

  /** Words pasted onto Recent: a new page for them, which pastes them in as it opens (NoteEditor `paste`). */
  /** 「从链接里选」 or 「从链接导入」 is open (links-notes.md §2): into the open page, or each link a page of its own. */
  const [linkPick, setLinkPick] = useState<"here" | "pages" | null>(null);
  /** 「从链接导入」: each chosen link a page of its own at the top, named after it and holding it (a video as its cover),
   * as a file dropped on the home becomes a page; a web page's asks, once open, whether Zirma should make notes of it
   * (a video's does not yet: Zirma cannot read one). */
  const importLinks = async (chosen: readonly PickLink[]) => {
    setLinkPick(null);
    const made: string[] = [];
    let failure: unknown = null;
    for (const link of chosen) {
      try {
        const video = link.video && !!videoOf(link.url);
        const page = await op("note.create", { parent: null, title: link.title, body: `${video ? `![](${link.url})` : link.url}\n` });
        if (!page.id) continue;
        made.push(page.id);
        if (!video) { const id = page.id; setToKeep((was) => ({ ...was, [id]: { ref: link.url, name: link.site || link.title } })); }
      } catch (error) { failure ??= error; }
    }
    if (!made.length) { tell.failed(failure); return; }
    if (made.length < chosen.length) tell.say({ text: t("notes.home.droppedSome", { n: made.length, m: chosen.length - made.length }), look: () => void openPage(made[0]!) });
    else if (made.length > 1) tell.say({ text: t("notes.home.dropped", { n: made.length }), look: () => void openPage(made[0]!) });
    else void openPage(made[0]!);
  };
  /** 「从链接里选」 on an empty page: the links put in it; one web page asks whether Zirma should make notes of it. */
  const linksHere = (chosen: readonly PickLink[]) => {
    setLinkPick(null);
    if (!at || !chosen.length) return;
    touched.current.add(at);
    editor.current?.putLinks(chosen);
    const [only] = chosen;
    if (chosen.length === 1 && !(only.video && videoOf(only.url))) setToKeep((was) => ({ ...was, [at]: { ref: only.url, name: only.site || only.title } }));
  };

  const pasteNew = act(async (text: string) => {
    const made = await op("note.create", { parent: null, title: t("notes.untitled") });
    if (!made.id) return;
    touched.current.add(made.id);
    pending.current = { page: made.id, text };
    openNew(made.id);
  });

  /** "Tidy into a note": the page as it is saved now goes to the model (the home node starts it, with a permit for
   * exactly this version). With a file or words added to a page of the user's own notes (what the line offered, or
   * `with`), the page is tidied with them (docs/design/notes-study.md 3). */
  const tidyNow = act(async (with_?: Pasted) => {
    if (!detail || starting) return;
    const id = detail.id;
    const offered = with_ ?? offers[id];
    if (!await saved()) return;
    // Words pasted into the empty page go with the page as the paste left it: what the user wrote beside them since is
    // theirs, kept word for word (the home node decides, tidy.ts askTidy).
    const pastedAs = !offered?.file && offered?.added === undefined ? editor.current?.pastedAs() ?? null : null;
    const fp = editor.current?.fp() ?? detail.fp;
    if (!fp) return;
    setStarting({ page: id, id: null });
    tidying.setNote(null);
    let answer: { id: string };
    try {
      answer = await notes.tidy({
        library: detail.library, id, fp,
        ...(offered?.file ? { material: offered.file.path } : {}), ...(offered?.added !== undefined ? { pasted: offered.added } : pastedAs !== null ? { pasted: pastedAs } : {}),
      });
    } catch (error) {
      setStarting(null);
      // Refused: said by the notes' own reason where this page has words for it.
      const why = failureKind(error) === "refused" ? notesReason(error) : undefined;
      if (why === "web_off") { offer(id, null); tidying.setNote({ page: id, text: t("notes.tidy.webOff") }); }
      else if (why === "unreadable" && offered?.file) { offer(id, null); tidying.setNote({ page: id, text: t("notes.study.unreadable", { name: offered.file.name }) }); }
      else if (why === "changed") tell.say({ text: t("notes.tidy.changed") });
      else tell.failed(error);
      return;
    }
    // Known by its id from here on: finished quickly, it may come back already under the page's new name.
    tidying.follow({ id: answer.id, page: id });
    setStarting({ page: id, id: answer.id });
  });

  /** A file put in a page of the user's words, explained on a page of its own under it instead of merged in: a batch
   * of one, so its line is the queue's (Batch.tsx). */
  const explainNew = act(async () => {
    const file = at ? offers[at]?.file : undefined;
    if (!detail || !file || starting) return;
    const started = await notes.batch({ library: detail.library, parent: detail.id, items: [{ path: file.path, title: guessTitle(file.name) }] })
      .then(() => true, (error: unknown) => {
        if (notesReason(error) !== "too_many") throw error;
        tell.say({ text: t("notes.batch.tooMany", { n: 40 }) });
        return false;
      });
    if (started) offer(detail.id, null);
  });

  // A card reads its conversation from the list as it is now, so it follows a rename; one not listed (archived, or
  // older than the list) is asked of the home node once, and one it does not have is gone.
  const chatsNow = useRef(conversations ?? []);
  chatsNow.current = conversations ?? [];
  const readChat = useMemo(() => chatReader(() => chatsNow.current, async (id) => {
    try { return (await api.conversation(id, { runs: [] })).conversation; } catch (error) {
      if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
      throw error;
    }
  }), [api]);
  const chatList = useMemo(() => pickChats(conversations ?? []), [conversations]);
  const chats = useMemo<NoteChats | undefined>(() => conversations && {
    list: chatList, read: readChat, ...(line ? { open: (id: string) => line.open(id) } : {}),
  }, [conversations, chatList, readChat, line]);
  const batch = useBatch({ library: snapshot?.library.id ?? null, pages, say: (text) => tell.say({ text }), failed: (error) => tell.failed(error) });
  // What a desk offers to bring into a question, and its talks about several pages, are the side's: the tree is there.
  usePickOffer({ line: asSheet ? undefined : line, pages: yours, at, detail, begin: starters, blank: !!at && blank === at, orders });
  const connect = useConnect({ pages: yours, line: asSheet ? undefined : line, library: snapshot?.library.id, notes, connects: snapshot?.connects ?? [], at, onOpen: (id) => void openPage(id) });
  /** 「最近删除」 is open: the pages in the trash, to put back. */
  const [deletedOpen, setDeletedOpen] = useState(false);
  // ⌘P, the menu's 打印, the Mac app's File → Print: the open page alone (print.ts).
  usePrintNote(active && detail && detail.id === at ? detail.title : null);
  const study = useStudy({ detail, offer, setNote: tidying.setNote, failed: (error) => tell.failed(error) });
  /** Zirma's square on a material was pressed (notes-interaction.md §3.3): the ways to ask open beside it. */
  const [squareAt, setSquareAt] = useState<{ at: HTMLElement; material: Material } | null>(null);
  const closeSquare = useCallback(() => setSquareAt(null), []);
  /** Words said to Zirma about a material in the open page, the material named in them: Zirma writes what comes of
   * it into this page (the notes module's drafting rule), and the page says so at its top. A web page's words are kept
   * as a text file first (Bruce, 2026-12-06: 「原文副本也存一下」), so the page as it was stays when the site changes or
   * goes; Zirma reads that copy and points to it. */
  const sayAbout = (words: string, material: Material) => {
    setSquareAt(null);
    if (at) { touched.current.add(at); setToKeep(({ [at]: _done, ...rest }) => rest); }
    if (!line) return;
    if (chatOf(material.ref)) { line.say(t("notes.square.sayChat", { words, title: material.name, address: material.ref })); return; }
    if (!/^https?:\/\//i.test(material.ref)) { line.say(t("notes.square.say", { words, what: material.ref })); return; }
    void notes.keepWeb({ url: material.ref, page: at }).then((kept) => line.say(t("notes.square.sayWeb", { words, what: `[[${kept.name}]]`, url: material.ref })), (error: unknown) => {
      if (notesReason(error) === "web_off") tell.say({ text: t("notes.square.webOff") });
      // Nothing to keep (a page of pictures, a site that will not be read this way): Zirma tries the address itself.
      else if (failureKind(error) === "refused") line.say(t("notes.square.say", { words, what: material.ref }));
      else tell.failed(error);
    });
  };

  /** Stop: the permit goes first, so nothing can be written from this moment; then the run is told to end. */
  const stopTidy = act(async (state: TidyState) => {
    await op("note.tidy_close", { id: state.id });
    if (state.run) await api.cancel(state.run).catch((error: unknown) => tell.failed(error, { retry: () => void stopTidy(state) }));
  });

  const showOriginal = async (entry: string) => {
    let found: { text: string };
    try { found = await api.query<{ text: string }>("note.original", { entry }); } catch (error) {
      // Refused: the page as it was is no longer kept.
      if (error instanceof ApiError && failureKind(error) === "refused") tell.say({ text: t("notes.tidy.noOriginal") });
      else tell.failed(error, { retry: () => void showOriginal(entry) });
      return;
    }
    setSheet({ path: t("notes.tidy.original"), text: found.text });
  };

  /** Takes a tidying back, or puts in one that was held: the page may have another name afterwards. */
  const settleTidy = act(async (name: "note.tidy_undo" | "note.tidy_apply", state: TidyState) => {
    if (!detail) return;
    if (!await saved()) return;
    const answer = await op(name, { id: state.id }).catch((error: unknown) => ({ refused: refusedCode(error) }));
    if ("refused" in answer || !answer.id) { tell.say({ text: t(undoWhy("refused" in answer ? answer.refused : undefined)) }); return; }
    // Taken back, the page is what was pasted again, and can be tidied again.
    const was = tidying.pasted(detail.id);
    if (name === "note.tidy_undo" && was) offer(answer.id, was);
    if (answer.id !== detail.id) openMoved(detail.id, answer.id);
    else await reload(detail.id);
    history.refresh();
  });

  /** Takes back the page the assistant made from what was said in the bar; pasted words go back to the bar. */
  const unmake = act(async () => {
    if (!detail) return;
    if (!await saved()) return;
    const id = detail.id;
    const entries = await api.query<HistoryEntry[]>("note.history", { id });
    const entry = entries.find((one) => one.kind === "create" && one.actor === ASSISTANT_ACTOR && !one.undone);
    const why = entry ? await op("note.undo", { entry: entry.id }).then(() => null, refusedCode) : "changed";
    if (why !== null) { tell.say({ text: t(undoWhy(why)) }); return; }
    setMadeFor(null);
    go("note.list");
    tell.say({ text: t(pastedWords.giveBack() ? "notes.tidy.unmadeBack" : "notes.tidy.unmade") });
  });

  const rename = act(async () => {
    if (!detail || !page || page.zirma) return;
    const next = title.trim();
    if (!next || next === detail.title) { setTitle(detail.title); return; }
    if (!await saved()) { setTitle(detail.title); return; }
    // A rename that did not get through leaves the title as it is.
    const moved = await op("note.move", { id: detail.id, title: next }).catch((error: unknown) => { setTitle(detail.title); throw error; })
      .catch(nameTaken);
    if (!moved?.id) return;
    // A file name cannot hold some characters: say so when the title had any, instead of changing it quietly.
    const became = moved.id.split("/").pop()!;
    if (became !== next) { setTitle(became); tell.say({ text: t("notes.titleCleaned", { title: became }) }); }
    openMoved(detail.id, moved.id);
  });

  const setIcon = act(async (icon: string | null) => {
    if (!detail) return;
    setMenu(null);
    if (!await saved()) return;
    await op("note.icon", { id: detail.id, icon });
    await reload(detail.id);
  });

  /** A page put in the trash: said, with the way to have it back. `gone` once it is there, `back` once it is not. */
  const toTrash = async (id: string, title: string, gone: () => void, back: () => void) => {
    await op("note.delete", { id });
    gone();
    tell.say({
      text: t("notes.deleted", { title }),
      undo: act(async () => {
        const entries = await api.query<HistoryEntry[]>("note.history", { id });
        const entry = entries.find((one) => one.kind === "delete" && !one.undone);
        if (entry) await op("note.undo", { entry: entry.id });
        back();
      }),
    });
  };
  const remove = act(async () => {
    if (!detail) return;
    setMenu(null);
    if (!await saved()) return;
    const { id, title } = detail;
    await toTrash(id, title, () => go("note.list"), () => openNew(id));
  });

  const flip = act(async (entry: HistoryEntry) => {
    if (!detail) return;
    if (!await saved()) return;
    const why = await op("note.undo", { entry: entry.id, redo: entry.undone }).then(() => null, refusedCode);
    if (why !== null) tell.say({ text: t(undoWhy(why)) });
    if (entry.kind === "rename" && why === null) {
      const to = (entry.undone ? entry.extra.to : entry.extra.from) ?? detail.id;
      openMoved(detail.id, to);
      return;
    }
    if (entry.kind === "create" && why === null && !entry.undone) { go("note.list"); return; }
    await reload(detail.id);
    history.refresh();
  });

  /** Moves the page (with the pages under it) under another page, or to the top. Links that would lose it follow. */
  const move = act(async (parent: string | null) => {
    if (!detail) return;
    setMenu(null);
    if (!await saved()) return;
    const moved = await op("note.move", { id: detail.id, parent }).catch(nameTaken);
    if (!moved?.id) return;
    tell.say({ text: parent ? t("notes.moved", { to: parent.split("/").pop()! }) : t("notes.movedTop") });
    if (parent) setOpen((was) => new Set(was).add(parent));
    openMoved(detail.id, moved.id);
  });

  /** 「放进这件事」 (workbench.md §3): the page, with the pages under it, goes into a long-term thing's folder, and the
   * window goes with it; taken back from the line at the foot. */
  const intoThing = act(async (to: { name: string; folder: string }) => {
    if (!detail) return;
    setMenu(null);
    if (!await saved()) return;
    const from = detail.id;
    const moved = await op("note.move", { id: from, parent: to.folder }).catch(nameTaken);
    if (!moved?.id) return;
    const now = moved.id;
    tell.say({
      text: t("notes.thing.put", { name: to.name }),
      undo: act(async () => {
        const entries = await api.query<HistoryEntry[]>("note.history", { id: now });
        const entry = entries.find((one) => one.kind === "rename" && !one.undone);
        const why = entry ? await op("note.undo", { entry: entry.id }).then(() => null, refusedCode) : "changed";
        if (why !== null) { tell.say({ text: t(undoWhy(why)) }); return; }
        go("note.list", from);
      }),
    });
    openMoved(from, now);
  });

  const showMarkdown = act(async () => {
    if (!detail) return;
    setMenu(null);
    if (!await saved()) return;
    const found = await api.query<PageDetail>("note.page", { id: detail.id });
    setSheet({ path: `${snapshot?.library.root ?? ""}/${detail.id}.md`, text: found.text });
  });

  // Asking about selected words (notes-zirma.md 2.4, 2.6): explain, translate or ask; the answer shows under the words,
  // and a change Zirma proposes shows where they are. The words stay marked while the answer is open or a change to
  // them is being worked on.
  const answer = useAnswer({ line, detail, editor, runs, proposals });
  const askingHere = !!detail && (answer.open
    || (runs ?? []).some((run) => runIs(run.state, "going") && askedOfNotes(run) && run.context?.selection?.id === detail.id));

  // A change to this page proposed in a conversation is drawn where its words are, as the suggestions are; a yes or no
  // here is the proposal's own.
  const proposed = useMemo(() => detail ? proposedEdits(proposals ?? [], detail) : [], [proposals, detail]);
  const edits = useMemo(() => [...(detail?.suggestions ?? []).filter((one) => one.kind === "edit"), ...proposed], [detail, proposed]);

  // What Zirma found for this page (notes-links-chats.md §5): its card comes up over the page, everything ticked.
  // Closed undecided, it waits in the line at the top of the page; decided, it is gone once the node says so.
  const found = useMemo(() => (detail && !detail.zirma && detail.id === at ? proposedOffer(proposals ?? [], detail.id) : null), [proposals, detail, at]);
  const [foundAside, setFoundAside] = useState<{ id: string; decided: boolean } | null>(null);
  const offerTitle = (thing: OfferThing): string | undefined =>
    thing.kind === "link" ? savedLinks?.find((link) => link.url === thing.address)?.title
    : thing.kind === "chat" ? conversations?.find((one) => one.id === thing.address)?.title
    : snapshot?.pages.find((one) => one.id.toLowerCase() === thing.address.toLowerCase())?.title;
  /** A yes to a proposal that changed pages went through: what it wrote is said on the bottom line (`said`, from the
   * receipt), with the way to take it back, last first (receipt.ts). The one path for a suggestion said yes to and
   * for what Zirma found. Taking it back says what it could not take back, and why: the page changed there since,
   * or the home node could not be asked (then it can be tried again). Only a yes known to have written nothing
   * offers no undo. */
  const sayDone = async (proposal: ExecutedProposal, said: (receipt: Receipt) => string, page: string | null) => {
    const applied = (marks: readonly string[]) => api.query<Record<string, string | null>>("note.applied", { marks });
    const receipt = await receiptOf(marksOf(proposal), applied);
    const undo = act(async () => {
      const back = await takeBack(receipt, { applied, undo: (entry) => op("note.undo", { entry }) });
      if (page) await reload(page);
      history.refresh();
      if (back.error !== undefined) tell.failed(back.error, { retry: () => void undo() });
      else if (back.kept.length) tell.say({ text: back.undone ? t("notes.undo.some", { n: back.kept.length }) : t(undoWhy(back.kept[0].reason)) });
    });
    tell.say({ text: said(receipt), ...(receipt.read && !receipt.entries.length ? {} : { undo }) });
  };
  /** A decision on what was found is out of sight at once. When it did not reach the home node, or the home node
   * failed, the offer is still open, so it comes back as it was (the card, or the line at the top). A refusal means it
   * was settled elsewhere or can no longer be done: it stays away. */
  const decideFound = async (id: string, decision: () => Promise<void>, failed: (error: unknown) => void) => {
    const was = foundAside?.id === id ? foundAside : null;
    setFoundAside({ id, decided: true });
    try {
      await decision();
    } catch (error) {
      if (failureKind(error) !== "refused") setFoundAside((now) => (now?.id === id && now.decided ? was : now));
      failed(error);
    }
  };
  /** The yes to what was found, without what was unticked or not shown: one change to the page, taken back as one. */
  const putOffer = act(async (id: string, drop: readonly number[]) => {
    if (!detail) return;
    const page = detail.id;
    if (!await saved()) return;
    await decideFound(id, async () => {
      const { proposal } = await api.accept(id, undefined, drop);
      // How many went in is the receipt's to say: a thing the page came to name while the offer waited is not put in
      // twice, and when the receipt could not be read no number is said.
      await sayDone(proposal, (receipt) => !receipt.read ? t("notes.offer.in") : receipt.applied ? t("notes.offer.done", { n: receipt.applied }) : t("notes.offer.already"), page);
    }, (error) => {
      if (error instanceof ApiError && failureKind(error) === "refused") tell.say({ text: t("notes.offer.failed") });
      else tell.failed(error);
    });
    await reload(page);
    history.refresh();
  });
  /** 「找相关的」 in the + list: said to Zirma as if typed, the page saved first so the cursor's line is in it. */
  const findRelated = line && detail && !detail.zirma && detail.id === at
    ? () => { void saved().then((ok) => { if (ok) line.say(t("notes.related.say")); }); }
    : undefined;
  /** 「都不要」: none of it, and none of it again on this page. */
  const noOffer = act(async (id: string) => {
    await decideFound(id, async () => { await api.decline(id); }, (error) => { if (failureKind(error) !== "refused") tell.failed(error); });
  });

  /** The user's yes or no to one of the assistant's suggestions. A yes can be taken back from the line at the foot. */
  const decide = act(async (suggestion: Suggestion, accept: boolean) => {
    if (!await saved()) return;
    const id = proposalOf(suggestion.id);
    if (id) {
      try {
        if (!accept) await api.decline(id);
        else {
          const { proposal } = await api.accept(id);
          // As a yes to a suggestion: it can be taken back. Each change went into the page's history under the mark it
          // was proposed with (docs/design/notes-suggestions.md S1); taken back last first.
          await sayDone(proposal, () => t("notes.sug.done"), detail?.id ?? null);
          // A move said yes to: the page is now under the other one, by its own name there; the window goes with it.
          if (suggestion.kind === "move" && detail) {
            const name = detail.id.split("/").pop()!;
            openMoved(detail.id, suggestion.under ? `${suggestion.under}/${name}` : name);
            return;
          }
        }
      } catch (error) {
        if (error instanceof ApiError && failureKind(error) === "refused") tell.say({ text: t("notes.sug.stale") });
        else tell.failed(error);
      }
      if (detail) await reload(detail.id);
      return;
    }
    const answer = await op("note.suggestion", { id: suggestion.id, accept }).catch((error: unknown) => ({ refused: refusedCode(error) }));
    // Refused (gone, or the page changed), or no longer fitting the page and put away: said the same.
    if ("refused" in answer || answer.stale) tell.say({ text: t("notes.sug.stale") });
    else if (accept) tell.say({ text: t("notes.sug.done"), ...(answer.entry ? { undo: act(async () => { await op("note.undo", { entry: answer.entry }); if (detail) await reload(answer.id ?? detail.id); }) } : {}) });
    if (!("refused" in answer) && !answer.stale && accept && suggestion.kind === "move" && answer.id && answer.id !== detail?.id) {
      if (detail) openMoved(detail.id, answer.id);
      else openNew(answer.id);
      return;
    }
    if (detail) await reload(detail.id);
  });

  const rejectLine = act(async (index: number, words: string) => {
    if (!detail) return;
    const answer = await op("note.reject", { id: detail.id, index, words }).catch((error: unknown) => ({ refused: refusedCode(error) }));
    if ("refused" in answer) tell.say({ text: t("notes.undo.changed") });
    else tell.say({ text: t("notes.kept.removed"), ...(answer.entry ? { undo: act(async () => { await op("note.undo", { entry: answer.entry }); await reload(detail.id); }) } : {}) });
    await reload(detail.id);
  });

  const adopt = act(async () => {
    if (!detail) return;
    setMenu(null);
    const answer = await op("note.adopt", { id: detail.id });
    if (!answer.id) return;
    tell.say({ text: t("notes.kept.adopted", { title: detail.title }), ...(answer.entry ? { undo: act(async () => { await op("note.undo", { entry: answer.entry }); openNew(detail.id); }) } : {}) });
    openNew(answer.id);
  });

  const giveBack = act(async () => {
    if (!detail) return;
    const answer = await op("note.return", { id: detail.id });
    tell.say({ text: t("notes.kept.returned") });
    if (answer.id) await reload(detail.id); else go("note.list");
  });

  const toggle = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });

  // Dragging in the tree (notes.md 4.5): a page dropped on another's top or bottom edge goes before or after it, on its
  // middle inside it. Under another parent it moves (its file and the pages under it, links following), then takes
  // its place there.
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<TreeDrag["over"]>(null);
  const dropPage = act(async () => {
    const id = held, target = over;
    setHeld(null);
    setOver(null);
    const plan = id && target ? dropPlan(pages, yours, id, target) : null;
    if (!id || !plan) return;
    let now = id;
    if (plan.move) {
      const opened = !!at && (at === id || at.startsWith(`${id}/`));
      if (opened && !await saved()) return;
      // On a desk the page may be open in a sheet: its words are saved first, and the sheet follows it.
      if (sideTree && !await sideTree.flush()) return;
      const moved = await op("note.move", { id, parent: plan.parent }).catch(nameTaken);
      if (!moved?.id) return;
      now = moved.id;
      followed(id, now);
      tell.say({ text: plan.parent ? t("notes.moved", { to: plan.parent.split("/").pop()! }) : t("notes.movedTop") });
      if (opened) openNew(now + at!.slice(id.length));
    }
    if (plan.into) { const into = plan.into; setOpen((was) => new Set(was).add(into)); return; }
    const ids = plan.order(now);
    // Put before or after another: the user's own order for the pages there, so the tree shows them in that order.
    ordersHere.set(plan.parent, "place");
    setPlaced({ parent: plan.parent, ids });
    await op("note.order", { parent: plan.parent, ids }).catch((error: unknown) => { setPlaced(null); throw error; });
  });
  const drag: TreeDrag = {
    held, over,
    start: setHeld,
    carry: sideTree?.carry,
    hover: setOver,
    drop: () => void dropPage(),
    end: () => { setHeld(null); setOver(null); },
  };
  const connecting: SideConnect = {
    bar: connect.bar, chosen: connect.chosen, choosing: connect.choosing, choose: line ? connect.choose : undefined,
    // 「和 Zirma 一起看」 on a right-clicked page: the pages being chosen with it, or it alone.
    together: line ? { pages: (id) => (connect.choosing ? [...new Set([...connect.chosen, id])] : [id]), go: connect.start } : undefined,
  };
  /** A page renamed, or deleted, in its row on a folder's own side. */
  const renameRow = act(async (id: string, said: string) => {
    const next = said.trim();
    if (!sideTree || !next || next === pages.find((one) => one.id === id)?.title || !await sideTree.flush()) return;
    const moved = await op("note.move", { id, title: next }).catch(nameTaken);
    if (!moved?.id) return;
    const became = moved.id.split("/").pop()!;
    if (became !== next) tell.say({ text: t("notes.titleCleaned", { title: became }) });
    followed(id, moved.id);
  });
  const removeRow = act(async (id: string) => {
    if (!sideTree || !await sideTree.flush()) return;
    await toTrash(id, pages.find((one) => one.id === id)?.title ?? id.split("/").pop()!, () => sideTree.removed(id), () => undefined);
  });
  const sideParts = scope?.side && sideTree ? scope.side({
    tuck: () => setDrawer(false),
    has: yours.length > 0,
    order: <TopOrder pages={yours} top={scope.root} />,
    tree: <FolderTree pages={yours} root={scope.root} used={sideTree.used} beside={sideTree.beside} open={open} marked={marked} connect={connecting} drag={drag} acts={sideTree.acts}
      onOpen={(id) => void openPage(id)} onNew={(parent) => void newPage(parent)} onToggle={toggle} onRename={(id, name) => void renameRow(id, name)} onRemove={(id) => void removeRow(id)} />,
  }) : (
    <NotesSide pages={inLists} yours={yours} kept={kept} at={at} open={open} marked={marked} fresh={keptNews?.page ?? null} deleted={scope ? 0 : snapshot?.deleted ?? 0}
      scope={scope && { root: scope.root, head: scope.head }}
      connect={connecting} drag={drag}
      onOpen={(id) => void openPage(id)} onNew={(parent, name) => void newPage(parent, undefined, name)} onToggle={toggle} onDeleted={() => setDeletedOpen(true)}
      onLinks={savedLinks && !scope ? () => setLinkPick("pages") : undefined} />
  );
  // An empty page of the user's: ways to start it (notes-agent.md §3.3b), until the first word, or while nothing else is
  // said at its top (a paste offered for tidying, a tidying under way).
  const startsHere = !!detail && blank === detail.id && detail.id === at && !detail.zirma && !!line && !offers[detail.id] && !starting && tidy?.state !== "running";

  // The one line at the top of the open page (tidying.ts `topLine` says which), with what each kind can do.
  const closeTidy = (id: string) => void act(op)("note.tidy_close", { id });
  const drawTop = (at: string, shown: TopLine): ReactNode => {
    switch (shown.kind) {
      case "running": return <TidyLine kind="running" merging={shown.merging} explaining={shown.explaining}
        onStop={() => { if (tidy) void stopTidy(tidy); else if (starting?.id) void act(async (id: string) => { await op("note.tidy_close", { id }); setStarting(null); })(starting.id); }} />;
      case "done": { const done = shown.tidy; return <TidyLine kind="done" state={done} onOriginal={() => { if (done.entry) void showOriginal(done.entry); }} onUndo={() => void settleTidy("note.tidy_undo", done)} onClose={() => closeTidy(done.id)} />; }
      case "held": { const held = shown.tidy; return <TidyLine kind="held" altered={held.altered} sourceProblem={held.sourceProblem || held.mode === "explain"} onDecline={() => closeTidy(held.id)} onApply={() => void settleTidy("note.tidy_apply", held)}
        onLook={() => { const look = () => void api.query<{ text?: string }>("note.held", { id: held.id }).then((found) => { if (found.text !== undefined) setSheet({ path: t("notes.tidy.heldTitle"), text: found.text }); }).catch((error: unknown) => tell.failed(error, { retry: look })); look(); }} />; }
      case "failed": { const failed = shown.tidy; return <TidyLine kind="failed" onAgain={() => void tidyNow()} onClose={() => closeTidy(failed.id)} />; }
      case "note": return <TidyLine kind="note" text={shown.text} onClose={() => tidying.setNote(null)} />;
      case "drafted": { const put = shown.put; return <TidyLine kind="drafted" onUndo={() => void undoPut(put)} onClose={() => setPutFor(null)} />; }
      case "put": { const put = shown.put, words = put.text; return <TidyLine kind="put" added={put.added} busy={!!starting}
        onMerge={words === undefined ? undefined : () => { setPutFor(null); void tidyNow({ chars: [...words].length, link: false, added: words }); }}
        onRetidy={() => { setPutFor(null); void tidyNow({ chars: 0, link: false }); }}
        onUndo={() => void undoPut(put)} onClose={() => setPutFor(null)} />; }
      case "keep": { const material = shown.material, keep = starters[0] ?? t("notes.drop.keep"); return <TidyLine kind="keep" act={keep} onKeep={() => sayAbout(keep, material)}
        onClose={() => setToKeep(({ [at]: _done, ...rest }) => rest)} />; }
      case "found": { const id = shown.id; return <TidyLine kind="found" n={shown.n} onLook={() => setFoundAside(null)} onNone={() => void noOffer(id)} />; }
      case "made": return <TidyLine kind="made" pasted={shown.pasted} onUndo={() => void unmake()} onClose={() => setMadeFor(null)} />;
      case "offer": return <TidyLine kind="offer" pasted={shown.pasted} first={!snapshot?.tidied} busy={!!starting} onTidy={() => void tidyNow()} onSkip={() => offer(at, null)} onExplainNew={() => void explainNew()} />;
    }
  };
  const here = detail && detail.id === at ? detail.id : null;
  const atTop = here ? topLine(here, { tidy, starting, renamed, offers, note: tidying.note, put: putFor, toKeep, bar: !!line, found, foundAside, madeFor }) : null;
  const tidyLine = here && atTop ? drawTop(here, atTop) : null;
  // A batch of files put on this page (notes-study.md 4): its line, above the tidying's.
  const batchHere = at ? (snapshot?.batches ?? []).findLast((one) => one.page === at) : undefined;
  // A batch put at the top level has its line on Recent.
  const batchRecent = !at ? (snapshot?.batches ?? []).findLast((one) => one.page === "") : undefined;
  const batchLine = (state: BatchState) => (
    <BatchLine state={state}
      onStop={() => void act(async () => { const { run } = await op("note.batch_stop", { id: state.id }) as { run?: string | null }; if (run) await api.cancel(run); })()}
      onGo={() => void act(op)("note.batch_go", { id: state.id })}
      onUndo={() => void act(async () => {
        const answer = await op("note.batch_undo", { id: state.id }) as UndoBatchAnswer;
        tell.say({ text: answer.conflicts.length ? t("notes.batch.undoPartial", { n: answer.conflicts.length }) : t("notes.batch.undone", { n: answer.pages }) });
      })()}
      onClose={() => void act(op)("note.batch_close", { id: state.id })}
      onRetry={(index) => void act(op)("note.batch_retry", { id: state.id, index })}
      onOpen={(id) => void openPage(id)} />
  );
  // 规整's bar lives above the tree; where the tree is folded into a drawer (a phone, a narrow window), it is on the page
  // too, so 存成一页 and 结束 are where the conversation is going on.
  const connectHere = !side && connect.bar ? <div className="nt-connect-here nt-only-narrow">{connect.bar}</div> : null;
  // Up top, only the pages above this one: the page's own name is its title just below. Inside a thing's folder the
  // path starts at the folder.
  const base = root !== null ? root.split("/") : [];
  const crumbs = at ? at.split("/").slice(base.length, -1) : [];
  // One level up: the page this one is in, or Recent (inside a thing's folder, its workbench) from a page at the top.
  const up = at ? pageAbove(at) : null;
  const above = up === root ? null : up;
  const backLabel = above ? t("notes.back", { to: above.split("/").pop()! }) : scope ? t("notes.backDesk") : t("notes.backRecent");
  // The pages under this one, in their own order, chosen beside them and in the ··· menu.
  const kidsOrder = orderOf(orders, page?.id ?? null);
  const kids = page ? pagesUnder(inLists, page.id, kidsOrder) : [];
  const ordering = kids.length > 1 && page ? { value: kidsOrder, options: orderChoices(), set: (value: string) => ordersHere.set(page.id, value as PageOrder) } : undefined;
  // The previous and next page beside this one, at its foot, so a series reads one page after another.
  const { previous, next } = page ? besideOf(inLists, page, orderOf(orders, levelAbove(page))) : { previous: null, next: null };
  // The conversations about this page (notes-agent.md §3.1): at its foot, and a way down to them from the top.
  const talks = at && line?.talks.list.length ? line.talks : null;

  // The page's row of controls, up top: in a row of their own, or on a phone in the page's head (`head`).
  const drawerButton = <button type="button" className="nt-ib nt-only-narrow" onClick={() => setDrawer(true)} aria-label={t("notes.pages")}><Icon name="rail" /></button>;
  // A sheet on a desk has no Recent to go up to: it stays on the desk whatever it shows.
  const backButton = at && (!asSheet || above) && <button type="button" className="nt-ib nt-back" onClick={() => void openPage(above)} aria-label={backLabel} title={backLabel}><Icon name="up" /></button>;
  const crumbsRow = (
    <div className="nt-crumbs">
      {scope && at && !asSheet && <span className="nt-crumb"><button type="button" onClick={() => void openPage(null)}><Icon name="desk" /><span>{scope.name}</span></button></span>}
      {crumbs.map((part, i) => {
        const id = [...base, ...crumbs.slice(0, i + 1)].join("/");
        const one = pages.find((p) => p.id === id);
        return <span key={id} className="nt-crumb">{(i > 0 || (!!scope && !asSheet)) && <span className="nt-sl">/</span>}<button type="button" onClick={() => void openPage(id)}><PageGlyph name={one?.icon} size={14} /><span>{part === "zirma_notes" ? t("notes.zirma") : part}</span></button></span>;
      })}
    </div>
  );
  const saving = at && <span className="nt-status" aria-live="polite">{save.kind === "saving" ? t("notes.saving") : ""}</span>;
  // On a desk the page has no foot of talks (workbench.md §16.18 4): 「N 段对话」 opens their list where it is.
  const jump = talks && (asSheet
    ? <TalksMenu talks={talks} what={t("notes.talks")} className="nt-jump">{t("notes.talks.jump", { n: talks.list.length })}<Icon name="down" /></TalksMenu>
    : <button type="button" className="nt-jump" onClick={jumpToTalks}>{t("notes.talks.jump", { n: talks.list.length })}<Icon name="down" /></button>);
  const pageMenu = at && <PageMenu menu={menu} setMenu={setMenu} page={page} detail={detail} yours={yours} historyOpen={history.open} things={scope || thing ? undefined : things}
    order={ordering} acts={{
    newSub: () => { if (page) void newPage(page.id); },
    history: history.toggle,
    connect: line && page && !asSheet ? () => connect.startWith(page.id) : undefined,
    print: () => requestAnimationFrame(() => window.print()),
    reveal: () => { const reveal = () => notes.reveal(at ?? undefined).catch((error: unknown) => tell.failed(error, { retry: reveal })); void reveal(); },
    adopt: () => void adopt(), help: () => setHelp(true), remove: () => void remove(),
    icon: (name) => void setIcon(name), move: (parent) => void move(parent), intoThing: (to) => void intoThing(to),
  }} />;
  // With the buttons in the page's head there is no room there for the pages above this one or the way down to the
  // talks: they stand on a line of their own above the title, when there are any.
  const pathLine = head && (crumbs.length > 0 || jump) ? <div className="nt-path">{crumbsRow}{jump}</div> : null;

  const notesHere = (
    <section className="notes" aria-label={asSheet && detail?.id === at ? detail.title : scope ? scope.name : t("page.notes")} data-drawer={drawer || undefined} data-side={side ? "app" : undefined} data-scope={scope ? "" : undefined}
      data-part={part?.role}>
      {!side && !asSheet && (
        <nav ref={drawerNav} className="nt-side" aria-label={t("notes.pages")}>
          {!scope && <div className="nt-side-head"><b>{t("page.notes")}</b></div>}
          {sideParts}
        </nav>
      )}
      {answer.card}
      {side && createPortal(
        <nav className="nt-side nt-in-app" aria-label={t("notes.pages")}>
          {sideParts}
        </nav>,
        side,
      )}
      {!asSheet && <button type="button" className="nt-scrim" aria-label={t("common.close")} onClick={() => setDrawer(false)} />}
      {/* The path, buttons and title span the page; the words keep the reading width the user chose (TextWidth.tsx). */}
      <div className="nt-main" style={{ "--nt-text": `${textWidth ?? NORMAL_TEXT_WIDTH}px` } as CSSProperties}>
        {head ? (
          // A phone: the buttons go into the page's head, the drawer and up before 笔记, the menu after its arrows at
          // the right edge; the path and the jump to the talks go above the title (pathLine). One row less above the page.
          <>
            {createPortal(<>{drawerButton}{backButton}</>, head.start)}
            {createPortal(<>{saving}{pageMenu}</>, head.end)}
          </>
        ) : !deskSide && (at || !scope || !side) ? (
          // A thing's workbench brings its own row of buttons: the bar stands over it only to open the drawer. A
          // desk's side has no row at all: the desk says what the row would (`scope.home`).
          <div className="nt-top"><div className="nt-top-in">
            {top?.start}
            {!side && !asSheet && drawerButton}
            {backButton}
            {crumbsRow}
            {saving}
            {jump}
            {top?.end}
            {pageMenu}
          </div></div>
        ) : null}
        {snapshot?.library.error && <p className="nt-banner">{t("notes.libraryMissing", { root: snapshot.library.root })}</p>}
        <div className="nt-scroll" ref={scroller}>
          {!at && scope && (typeof scope.home === "function" ? scope.home({ showPages: () => setDrawer(true), status: connect.status }) : scope.home)}
          {!at && !scope && !asSheet && <Recent pages={recentPages} limit={recentLimit} any={pages.length > 0} side={!!side} waiting={suggestions.length} firstWaiting={suggestions[0]?.page}
            compiling={!!snapshot?.compile?.running} above={<>{connectHere}{batchRecent && batchLine(batchRecent)}{connect.status}</>}
            onOpen={(id) => void openPage(id)} onNew={() => void newPage(null)} onDrop={(files) => void dropNew(files)}
            onLinks={savedLinks ? () => setLinkPick("pages") : undefined}
            onMore={() => setRecent({ library: libraryId, count: recentLimit + RECENT_BATCH })} />}
          {/* Only the open page's own words: for the moment between choosing another page and its words being read, the
              page before is not shown under the new page's path. */}
          {at && detail?.id !== at && openFailed !== null && (
            <div className="nt-doc-wrap"><ReadFailed error={openFailed} retry={() => void opened.again()} /></div>
          )}
          {at && detail?.id === at && (
            <div className="nt-doc-wrap">
              {pathLine}
              {/* The page's icon stands beside its title (and its name in the tree); a click on it changes it. The pages under
                  it follow straight after: part of what the page is, not an appendix at its end. */}
              <div className="nt-head">
                <div className="nt-head-row">
                  {detail.icon && (detail.zirma
                    ? <span className="nt-head-icon"><PageGlyph name={detail.icon} size={26} /></span>
                    : <button type="button" className="nt-head-icon" onClick={() => setMenu("icon")} aria-label={t("notes.icon.change")} title={t("notes.icon.change")}><PageGlyph name={detail.icon} size={26} /></button>)}
                  {detail.zirma
                    ? <h1 className="nt-title-static">{detail.title}</h1>
                    // A title is one line of words, but a long one wraps (a phone is narrow) rather than going out of
                    // sight: a field of one row that grows with what is in it, as a to-do's title is (TodoCard.tsx).
                    // Enter ends it; a line break pasted in is a space.
                    : <textarea ref={titleField} className="nt-title" value={title} rows={1} aria-label={t("notes.title")} placeholder={t("notes.untitled")} maxLength={120}
                      onChange={(event) => { touched.current.add(detail.id); setTitle(event.target.value.replace(/\s*[\r\n]+\s*/g, " ")); }} onBlur={() => void rename()}
                      onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); (event.target as HTMLTextAreaElement).blur(); } }} />}
                </div>
                {detail.zirma && !detail.kept && <p className="nt-meta"><Icon name="zirma" />{t("notes.readonly")}</p>}
                {thing && (covers?.has(detail.id)
                  ? <p className="nt-meta nt-desk-of"><Icon name="gauge" /><span>{t("notes.desk.of", { name: thing.name })}</span><button type="button" className="link" onClick={() => void saved().then((ok) => { if (ok) thing.open(); })}>{t("notes.desk.go")}</button></p>
                  : <p className="nt-meta nt-desk-of"><Icon name="folder" /><span>{t("notes.thing.of", { name: thing.name })}</span><button type="button" className="link" onClick={() => void saved().then((ok) => { if (ok) thing.open(); })}>{t("notes.thing.go")}</button></p>)}
                {kids.length > 0 && <div className="nt-kids" role="group" aria-label={t("notes.subpages")}>{kids.map((one) => (
                  <button type="button" key={one.id} className="nt-kid" onClick={() => void openPage(one.id)}><PageGlyph name={one.icon} size={15} /><span>{one.title}</span></button>
                ))}{ordering && <Select label={t("notes.order.kids")} value={ordering.value} options={ordering.options} onChange={ordering.set}
                  className="nt-order" icon={<Icon name="list" />} title={t("notes.order.kids")} />}</div>}
              </div>
              <div ref={textColumn} className="nt-text">
              <TextWidthBar column={textColumn} width={textWidth} onWidth={setTextWidth} />
              <SaveBanner save={save} gone={gone} title={detail.title} parent={page?.parent ?? null} leave={t(part ? "common.close" : scope ? "thing.home" : "notes.recent")}
                onTheirs={(current) => editor.current?.load(current.text, current.fp)} onCopy={(parent, name) => void newPage(parent, editor.current?.markdown(), name)}
                onLeave={() => void openPage(null)} onRetry={() => void editor.current?.flush()} />
              {choose && (
                <div className="nt-banner nt-choose" role="dialog" aria-label={t("notes.choose", { name: choose.name, n: choose.pages.length })}>
                  <span>{t("notes.choose", { name: choose.name, n: choose.pages.length })}</span>
                  {choose.pages.map((one) => <button type="button" key={one.id} className="nt-btn" onClick={() => { setChoose(null); if (asSheet) asSheet.beside(one.id); else void openPage(one.id); }}>{one.id}</button>)}
                  <button type="button" className="nt-ib" onClick={() => setChoose(null)} aria-label={t("common.close")}><Icon name="close" /></button>
                </div>
              )}
              {connectHere}
              {!detail.zirma && batchHere && batchLine(batchHere)}
              {connect.status}
              {!detail.zirma && tidyLine}
              {!detail.zirma && [...(detail.suggestions ?? []).filter((one) => one.kind === "move"), ...proposedMoves(proposals ?? [], detail)].map((one) => (
                <div key={one.id} className="nt-sug nt-sug-card nt-sug-move" role="group" aria-label={t("notes.sug.label")}>
                  <Icon name="zirma" />
                  <p className="nt-sug-fact">{one.under ? t("notes.sug.move", { to: one.under.split("/").pop()! }) : t("notes.sug.moveTop")}</p>
                  <div className="nt-tidy-line">
                    <p className="nt-sug-why">{one.reason}</p>
                    <div className="nt-tidy-acts">
                      <button type="button" className="nt-btn" onClick={() => void decide(one, false)}>{t("notes.sug.no")}</button>
                      <button type="button" className="nt-btn nt-pri" onClick={() => void decide(one, true)}>{t("notes.sug.yes")}</button>
                    </div>
                  </div>
                </div>
              ))}
              {detail.zirma && detail.kept ? (
                <KeptView detail={detail} onSource={(id, words) => void openPage(id, words)} onReject={(index, words) => void rejectLine(index, words)}
                  onAdopt={() => void adopt()} onReturn={() => void giveBack()} onDecide={(one, accept) => void decide(one, accept)} />
              ) : <>
              {!detail.zirma && <StudyBar text={detail.text} onlyMine={study.onlyMine} onToggle={() => study.setOnlyMine(!study.onlyMine)} />}
              <div className="nt-study-wrap" data-only-mine={study.onlyMine || undefined} data-blank={startsHere || undefined}
                style={startsHere ? { "--nt-hint": JSON.stringify(t("notes.start.hint")) } as CSSProperties : undefined}>
              <NoteEditor key={`${detail.library}:${detail.id}`} detail={detail} readOnly={detail.zirma} handle={editor}
                save={{ onState: onSave, onMerged: () => tell.say({ text: t("notes.merged") }) }}
                onEdit={() => { touched.current.add(detail.id); answer.edited(); }}
                onBlank={(empty) => setBlank(empty ? detail.id : null)}
                onError={(message) => tell.say({ text: message })}
                opening={{ focus, flash: flash?.page === detail.id ? flash.words : asSheet?.flash?.page === detail.id ? asSheet.flash.words : null }}
                menu={{
                  pages: linkable, savedLinks, chats, onFindRelated: findRelated,
                  onSubpage: async () => {
                    const made = await op("note.create", { parent: detail.id, title: t("notes.untitled") }).catch((error: unknown) => { tell.failed(error); return null; });
                    if (!made?.id) return null;
                    setOpen((was) => new Set(was).add(detail.id));
                    return made.id;
                  },
                }}
                input={{
                  paste: pending.current?.page === detail.id ? pending.current.text : null,
                  onPasted: (text) => { pending.current = null; offer(detail.id, worthTidying(text)); },
                  onAdded: study.onAdded, onFiled: study.onFiled,
                  onBatch: detail.zirma ? undefined : (files) => void files.then((all) => batch.open({ parent: detail.id, files: all })),
                }}
                ask={{ asked: askingHere, answer: answer.host, onLetGo: answer.close, ...(line ? { onAsk: answer.ask, onAskPage: () => line.focus() } : {}) }}
                zirma={{ lit: pointed, onMark, ...(detail.zirma ? {} : { marks: detail.marks, suggestions: edits, onDecide: (one: Suggestion, accept: boolean) => void decide(one, accept) }) }}
                tasks={{
                  listed,
                  put: (ref, words) => {
                    void api.op("todo.add", { title: words.slice(0, 500), source: { kind: "note", ref, label: detail.title } })
                      .then(() => tell.say({ text: t("notes.putInTodo") }), (error: unknown) => tell.failed(error));
                  },
                }}
                links={{
                  exists,
                  onSource: (target) => void study.onSource(target),
                  onSquare: detail.zirma || !line ? undefined : (square, material) => setSquareAt({ at: square, material }),
                  onLink: (target) => {
                    const to = linkTarget(target, pages, detail);
                    // A heading after the `#`: `[[#小标题]]` is this page's own, scrolled to; `[[页#小标题]]` opens there.
                    if (to.kind === "here") { if (!editor.current?.reveal(to.heading)) tell.say({ text: t("notes.noHeading", { heading: to.heading }) }); }
                    // On a desk what a page links to opens beside it: the page being written stays where it is.
                    else if (to.kind === "open" && asSheet) asSheet.beside(to.id, to.heading ? { heading: to.heading } : undefined);
                    else if (to.kind === "open") void openPage(to.id, to.heading ? { heading: to.heading } : undefined);
                    else if (to.kind === "choose") setChoose({ name: to.name, pages: to.pages });
                    else if (to.kind === "make") void newPage(null, undefined, to.name);
                  },
                }} />
              </div>
              {startsHere && <StartPage starters={starters} bring={(input) => { touched.current.add(detail.id); line!.bring(input); }} onLinks={savedLinks ? () => setLinkPick("here") : undefined} />}
              </>}
              {/* On a desk the side says what is beside a page (「左」「右」), and 「N 段对话」 lists its talks (§16.18 4). */}
              <PageFoot previous={asSheet ? null : previous} next={asSheet ? null : next} talks={asSheet ? null : talks} mentions={detail.mentions} onOpen={(id) => void openPage(id)} />
              </div>
            </div>
          )}
        </div>
        {history.open && at && <HistoryPanel history={history} onMarkdown={() => void showMarkdown()} onOriginal={(entry) => void showOriginal(entry)} onFlip={(entry) => void flip(entry)}
          onTalk={line ? (conversation, run) => line.open(conversation, run) : undefined} />}
        {!scope && !part && keptNews?.shown && (
          <div className="nt-whisper" role="status">
            <Icon name="zirma" /><span className="nt-whisper-text">{t("notes.kept.updated", { title: keptNews.page.split("/").pop()! })}</span>
            <button type="button" onClick={() => void openPage(keptNews.page)}>{t("notes.kept.look")}</button>
            <button type="button" onClick={() => void undoKept(keptNews)}>{t("notes.undo")}</button>
          </div>
        )}
        {help && page && !page.zirma && <CheatSheet onClose={() => setHelp(false)} />}
      </div>
      {connect.card}
      {deletedOpen && <DeletedCard onClose={() => setDeletedOpen(false)} onOpen={(id) => openNew(id)} />}
      {linkPick && savedLinks && <LinkPick links={savedLinks} title={t(linkPick === "pages" ? "notes.links.import" : "notes.links.title")}
        onPut={(chosen) => void (linkPick === "pages" ? importLinks(chosen) : linksHere(chosen))} onClose={() => setLinkPick(null)} />}
      {squareAt && <SquareMenu at={squareAt.at} material={squareAt.material} starters={chatOf(squareAt.material.ref) ? [t("notes.chat.conclusion"), t("notes.chat.asNote")] : starters} onClose={closeSquare} onSay={(words) => sayAbout(words, squareAt.material)} />}
      {batch.list && <BatchCard batch={batch} parentTitle={batch.list.parent ? pages.find((one) => one.id === batch.list!.parent)?.title ?? batch.list.parent : t("notes.import.top")}
        pageTitle={(id) => pages.find((one) => one.id === id)?.title ?? id.split("/").pop()!} />}
      {study.slide && detail && <SlideCard slide={study.slide} page={detail.id} onClose={study.closeSlide} />}
      {found && foundAside?.id !== found.id && <OfferCard key={found.id} things={found.things} steps={found.steps} titleOf={offerTitle}
        onPut={(drop) => void putOffer(found.id, drop)} onNone={() => void noOffer(found.id)} onClose={() => setFoundAside({ id: found.id, decided: false })} />}
      {sheet && (
        <Pop onClose={() => setSheet(null)}>
          <div className="nt-sheet" role="dialog" aria-label={sheet.path}>
            <div className="nt-history-head"><code>{sheet.path}</code><button type="button" className="nt-ib" onClick={() => setSheet(null)} aria-label={t("common.close")}><Icon name="close" /></button></div>
            <pre>{sheet.text}</pre>
          </div>
        </Pop>
      )}
    </section>
  );
  return <PageOrdersContext.Provider value={ordersHere}>{notesHere}</PageOrdersContext.Provider>;
}
