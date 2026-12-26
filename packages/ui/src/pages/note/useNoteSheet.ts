/** One page as it is shown and worked on: what stands at its top, its words in the editor, what Zirma proposes for it,
 * its history and its menu. The page's own state is `useOpenPage`; each group of things done to it is a hook of its
 * own (usePageActs, usePageTidy, usePagePut, usePageDecisions). This puts them together for the page's views
 * (NoteSheet.tsx). */
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { chatOf, runIs, type Conversation, type CoreEvent, type Proposal, type Run } from "@zirma/protocol";
import type { NotePage, NotesSnapshot, PageMark } from "@zirma/module-notes/types";
import { videoOf } from "@zirma/module-notes/media";
import { ApiError } from "../../api.ts";
import { failureKind } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { useTurnPointed } from "../../shell/turnHover.ts";
import { notesReason } from "./addresses.ts";
import { useAnswer } from "./answer.tsx";
import { useBatch } from "./Batch.tsx";
import { chatReader, pickChats, type NoteChats } from "./chats.ts";
import type { useConnect } from "./Connect.tsx";
import { besideOf, pageAbove, proposedEdits, proposedMoves } from "./notesModel.ts";
import { useNoteOps } from "./ops.ts";
import { levelAbove, orderChoices, orderOf, pagesUnder, type OrdersHere, type PageOrder } from "./order.ts";
import type { PageMenuOpen } from "./PageMenu.tsx";
import type { PickLink } from "./pickLinks.ts";
import { usePrintNote } from "./print.ts";
import type { Material } from "./square.ts";
import { useStudy } from "./Study.tsx";
import { useTextWidth } from "./TextWidth.tsx";
import { askedOfNotes, topLine, useTidying } from "./tidying.ts";
import type { useNewPages } from "./useNewPages.ts";
import type { OpenPage } from "./useOpenPage.ts";
import { usePageActs } from "./usePageActs.ts";
import { usePageDecisions } from "./usePageDecisions.ts";
import type { PageMoves } from "./usePageMoves.ts";
import { usePagePut } from "./usePagePut.ts";
import { usePageTidy } from "./usePageTidy.ts";

export function useNoteSheet({ snapshot, pages, yours, open, moves, makes, go, focus, line, runs, receipts, proposals, todos, savedLinks, conversations, orders: ordersHere, connect, expand }: {
  snapshot: NotesSnapshot | undefined;
  pages: NotePage[];
  /** The user's pages (not Zirma's): where a page can be moved. */
  yours: NotePage[];
  open: OpenPage;
  moves: PageMoves;
  makes: ReturnType<typeof useNewPages>;
  go(page: string, item?: string): void;
  /** One to-do on the page to bring into view (from the todo list). */
  focus: string | null;
  /** The bar under the page: selected words are asked about there (notes-zirma.md 2.4). */
  line: PageLine | undefined;
  runs: readonly Run[] | undefined;
  receipts: Readonly<Record<string, readonly CoreEvent[]>> | undefined;
  proposals: readonly Proposal[] | undefined;
  todos: ReadonlyArray<{ source?: { kind: string; ref: string } }> | undefined;
  savedLinks: readonly PickLink[] | undefined;
  conversations: readonly Conversation[] | undefined;
  /** This device's order for each level of pages (order.ts). */
  orders: OrdersHere;
  /** 规整 (Connect.tsx): what it says on the page, and starting it with this page. */
  connect: ReturnType<typeof useConnect>;
  /** Opens a page's row in the tree. */
  expand(page: string): void;
}) {
  const { api, notes, tell, act, op } = useNoteOps();
  const { at, detail, editor, saved, history } = open;
  const { fresh, toKeep } = makes;
  const page = at ? pages.find((one) => one.id === at) ?? null : null;

  // Tidying (docs/design/notes-zirma.md 2.2): the one being done or just done on the open page, and one that was on
  // this page a moment ago and now names another: the page was given its name, and the window follows it there.
  const tidyAll = useMemo(() => snapshot?.tidy ?? [], [snapshot]);
  const tidying = useTidying({ at, tidyAll, close: act((id: string) => op("note.tidy_close", { id })), onRenamed: (from, to) => moves.openMoved(from, to) });
  const { tidy, renamed, starting, offers, offer, madeFor } = tidying;
  // The open page is in the list under another id, renamed or moved elsewhere: the window goes with it. Not when its
  // tidying gave it the name: that one is followed above, and read anew.
  const wentTo = renamed ? null : open.wentTo;
  const goWith = useEffectEvent(open.goWith);
  useEffect(() => { if (wentTo) goWith(wentTo); }, [wentTo]);
  // The open page's file is gone (deleted, or renamed by another app): no longer in the list under any id this window
  // knows it by, or, with pages under it, still a page there but one with no file.
  const gone = (open.unlisted && !renamed && !wentTo) || open.fileGone;

  const listed = useMemo(() => new Set((todos ?? []).filter((todo) => todo.source?.kind === "note").map((todo) => todo.source!.ref)), [todos]);
  const exists = (target: string) => {
    const name = target.toLowerCase().replace(/\.md$/, "");
    return pages.some((one) => one.id.toLowerCase() === name || one.title.toLowerCase() === name);
  };
  const [menu, setMenu] = useState<PageMenuOpen>(null);
  // Another page: its menu is shut. Not the same page gone on under another id.
  useEffect(() => setMenu(null), [open.opening]);
  /** Words shown as they are written, in a sheet over the page: the page's Markdown, the page as it was. */
  const [text, setText] = useState<{ path: string; text: string } | null>(null);
  /** The user's ways to start a page (notes-agent.md §3.3b): on an empty page, and above the input once files are in. */
  const starters = useMemo(() => snapshot?.starters ?? [], [snapshot]);
  /** The open page when it has no words at all (the editor says). */
  const [blank, setBlank] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [textWidth, setTextWidth] = useTextWidth();
  const textColumn = useRef<HTMLDivElement>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  /** A link names several pages: which one is asked. */
  const [choose, setChoose] = useState<{ name: string; pages: NotePage[] } | null>(null);
  // A blank page just made here opens with its name selected, so typing names it (the name is the file's: it cannot
  // be empty, and "Untitled" is only until then).
  const shown = detail?.id;
  useEffect(() => {
    if (!shown || !fresh.made.has(shown) || fresh.touched.has(shown)) return;
    const field = titleField.current;
    if (field) { field.focus(); field.select(); }
  }, [shown, fresh]);

  const put = usePagePut({ open, line, runs, receipts });

  // A source mark (notes-agent.md §3.7) opens the conversation the block came from at the reply that wrote it; a
  // write with no conversation the user can open (a job's) opens the history at its entry.
  const pointed = useTurnPointed();
  const onMark = (mark: PageMark) => {
    if (mark.conversation && line) { line.open(mark.conversation, mark.run ?? undefined); return; }
    history.seek(mark.entry);
  };

  const tidyActs = usePageTidy({ open, tidying, moves, go, showText: setText });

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
  const batch = useBatch({ library: snapshot?.library.id ?? null, pages, say: (said) => tell.say({ text: said }), failed: (error) => tell.failed(error) });
  // ⌘P, the menu's 打印, the Mac app's File → Print: the open page alone (print.ts).
  usePrintNote(detail && detail.id === at ? detail.title : null);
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
    if (at) { fresh.touched.add(at); toKeep.drop(at); }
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

  /** 「从链接里选」 is open on an empty page (links-notes.md §2): the links chosen are put in it; one web page asks
   * whether Zirma should make notes of it. */
  const [pickingLinks, setPickingLinks] = useState(false);
  const linksHere = (chosen: readonly PickLink[]) => {
    setPickingLinks(false);
    if (!at || !chosen.length) return;
    fresh.touched.add(at);
    editor.current?.putLinks(chosen);
    const [only] = chosen;
    if (chosen.length === 1 && !(only.video && videoOf(only.url))) toKeep.keep(at, { ref: only.url, name: only.site || only.title });
  };

  const acts = usePageActs({ open, page, moves, go, root: snapshot?.library.root ?? "", closeMenu: () => setMenu(null), showText: setText, expand });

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
  /** Where Zirma suggests the page should be: said in cards at its top. */
  const placings = detail && !detail.zirma ? [...(detail.suggestions ?? []).filter((one) => one.kind === "move"), ...proposedMoves(proposals ?? [], detail)] : [];
  const decisions = usePageDecisions({ open, moves, snapshot, proposals, savedLinks, conversations });

  /** 「找相关的」 in the + list: said to Zirma as if typed, the page saved first so the cursor's line is in it. */
  const findRelated = line && detail && !detail.zirma && detail.id === at
    ? () => { void saved().then((ok) => { if (ok) line.say(t("notes.related.say")); }); }
    : undefined;

  // An empty page of the user's: ways to start it (notes-agent.md §3.3b), until the first word, or while nothing else is
  // said at its top (a paste offered for tidying, a tidying under way).
  const startsHere = !!detail && blank === detail.id && detail.id === at && !detail.zirma && !!line && !offers[detail.id] && !starting && tidy?.state !== "running";

  // The one line at the top of the open page (tidying.ts `topLine` says which).
  const here = detail && detail.id === at ? detail.id : null;
  const atTop = here ? topLine(here, {
    tidy, starting, renamed, offers, note: tidying.note, put: put.putFor, toKeep: toKeep.all, bar: !!line,
    found: decisions.found, foundAside: decisions.foundAside, madeFor,
  }) : null;
  // A batch of files put on this page (notes-study.md 4): its line, above the tidying's.
  const batchHere = at ? (snapshot?.batches ?? []).findLast((one) => one.page === at) : undefined;

  // Up top, only the pages above this one: the page's own name is its title just below.
  const crumbs = at ? at.split("/").slice(0, -1) : [];
  // One level up: the page this one is in, or Recent from a page at the top.
  const above = at ? pageAbove(at) : null;
  const backLabel = above ? t("notes.back", { to: above.split("/").pop()! }) : t("notes.backRecent");
  // The pages under this one, in their own order, chosen beside them and in the ··· menu.
  const { orders } = ordersHere;
  const kidsOrder = orderOf(orders, page?.id ?? null);
  const kids = page ? pagesUnder(pages, page.id, kidsOrder) : [];
  const ordering = kids.length > 1 && page ? { value: kidsOrder, options: orderChoices(), set: (value: string) => ordersHere.set(page.id, value as PageOrder) } : undefined;
  // The previous and next page beside this one, at its foot, so a series reads one page after another.
  const { previous, next } = page ? besideOf(pages, page, orderOf(orders, levelAbove(page))) : { previous: null, next: null };
  // The conversations about this page (notes-agent.md §3.1): at its foot, and a way down to them from the top.
  const talks = at && line?.talks.list.length ? line.talks : null;

  return {
    snapshot, pages, yours, open, page, line, focus, savedLinks, makes, connect, expand, gone,
    menu, setMenu, text, setText, help, setHelp, textWidth, setTextWidth, textColumn, titleField, choose, setChoose,
    starters, blank: !!at && blank === at, setBlank, startsHere,
    tidying, tidyActs, put, acts, decisions, answer, askingHere, study, batch, chats,
    squareAt, setSquareAt, closeSquare, sayAbout, pickingLinks, setPickingLinks, linksHere,
    pointed, onMark, listed, exists, edits, placings, findRelated,
    atTop, batchHere, crumbs, above, backLabel, kids, ordering, previous, next, talks,
  };
}

/** The open page with everything it can do, as its views are handed it. */
export type Sheet = ReturnType<typeof useNoteSheet>;
