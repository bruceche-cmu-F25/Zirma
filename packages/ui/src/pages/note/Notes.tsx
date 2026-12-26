/** The notes page (docs/design/notes-two-layers.md v0.2, prototype/notes.html v5): only pages. On the left, Recent,
 * the user's pages as a tree, and the pages the assistant keeps. On the right, one page: its icon, its title (the
 * file name), its words written as they look, the pages under it and the pages that mention it. Every page has a
 * history, and a change in it can be taken back. A file changed elsewhere is never written over: the page asks.
 *
 * This file only puts the page together. Which page is open and how it is read and saved is useOpenPage.ts; the open
 * page with all it does is useNoteSheet.ts, drawn by NoteSheet.tsx; making pages is useNewPages.ts; dragging in the
 * tree is useTreeDrag.ts. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Conversation, CoreEvent, Proposal, Run } from "@zirma/protocol";
import type { NotesSnapshot } from "@zirma/module-notes/types";
import { refusedCode } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { Icon } from "../../shell/icons.tsx";
import { holdCard } from "../../shell/inUse.ts";
import type { PageHeadSlots } from "../../shell/page.ts";
import { pastedWords } from "../../shell/pasted.ts";
import { BatchLineOf } from "./Batch.tsx";
import { useConnect } from "./Connect.tsx";
import { DeletedCard } from "./Deleted.tsx";
import { useKeptNews } from "./keptNews.ts";
import { LinkPick } from "./LinkPick.tsx";
import { SheetCards, SheetDoc, SheetHelp, SheetHistory, SheetTop, sheetWidth } from "./NoteSheet.tsx";
import { byTime, pagesAbove, proposedPages, undoWhy } from "./notesModel.ts";
import { NotesSide } from "./NoteTree.tsx";
import { useNoteOps } from "./ops.ts";
import { PageOrdersContext } from "./order.ts";
import type { PickLink } from "./pickLinks.ts";
import { usePickOffer } from "./pickOffer.ts";
import { Recent } from "./Recent.tsx";
import { useMadeFromNotes } from "./tidying.ts";
import { useLevelOrders } from "./useLevelOrders.ts";
import { useNewPages } from "./useNewPages.ts";
import { useNoteSheet } from "./useNoteSheet.ts";
import { useOpenPage } from "./useOpenPage.ts";
import { usePageMoves } from "./usePageMoves.ts";
import { useTreeDrag } from "./useTreeDrag.ts";
import "../../shell/side-tree.css";
import "./notes.css";

const RECENT_BATCH = 80;

export function Notes({ snapshot, item: asked, go, side, head, todos, runs, receipts, proposals, line, savedLinks, conversations }: {
  snapshot: NotesSnapshot | undefined; item: string | null; go(page: string, item?: string): void; side?: HTMLElement | null;
  /** On a phone, the page's head: the row of buttons goes there (PageProps.head). */
  head?: PageHeadSlots | null;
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
  const { notes, tell, act, op } = useNoteOps();
  const pages = useMemo(() => snapshot?.pages ?? [], [snapshot?.pages]);
  const [recent, setRecent] = useState<{ library: string | undefined; count: number }>({ library: undefined, count: RECENT_BATCH });
  const libraryId = snapshot?.library.id;
  const recentLimit = recent.library === libraryId ? recent.count : RECENT_BATCH;
  // The item is a page, and after `#`, one to-do on it to bring into view (from the todo list).
  const hash = asked ? asked.indexOf("#") : -1;
  const item = asked && hash !== -1 ? asked.slice(0, hash) : asked;
  const focus = asked && hash !== -1 ? asked.slice(hash + 1) : null;

  const [drawer, setDrawer] = useState(false);
  const drawerNav = useRef<HTMLElement>(null);
  // Open, where the tree is folded into a drawer (narrow: it lies over the page), it is a sheet the user opened: what
  // comes up on its own keeps off it (shell/inUse.ts). Before it is drawn, so the bottom line already under it is out
  // of sight by then.
  useLayoutEffect(() => {
    const nav = drawerNav.current;
    return drawer && nav && getComputedStyle(nav).position !== "static" ? holdCard(nav) : undefined;
  }, [drawer]);

  const moves = usePageMoves({ go });
  const open = useOpenPage({ item, snapshot, pages, moves, go, tuck: () => setDrawer(false) });
  const { at, detail, editor, openPage, reload } = open;
  const recentPages = useMemo(() => at ? [] : pages.filter((page) => page.file).sort(byTime), [at, pages]);

  /** The rows of the tree that are open. The way to the open page is. */
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  const expand = (id: string) => setUnfolded((was) => new Set(was).add(id));
  const toggle = (id: string) => setUnfolded((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  useEffect(() => {
    if (at) setUnfolded((was) => new Set([...was, ...pagesAbove(at)]));
  }, [at]);

  const suggestions = useMemo(() => snapshot?.suggestions ?? [], [snapshot]);
  // A dot on each page with a change of Zirma's waiting: the tidying's suggestions, and changes proposed in a
  // conversation (docs/design/notes-suggestions.md S1).
  const marked = useMemo(() => new Set([...suggestions.map((one) => one.page), ...proposedPages(proposals ?? [])]), [suggestions, proposals]);
  // This device's order for each level of pages, kept in the notes (order.ts): handed down to the tree below.
  const ordersHere = useLevelOrders(snapshot?.orders, (row) => op("note.sort", row), (error) => tell.failed(error));
  const { drag, yours } = useTreeDrag({ pages, open, moves, orders: ordersHere, expand });
  const kept = pages.filter((one) => one.zirma);

  // Zirma changed one of its pages: told once in a corner (keptNews.ts), with Look and Undo.
  const { news: keptNews, dismiss: dismissKept } = useKeptNews(snapshot, at);
  const undoKept = act(async (changed: { page: string; entry: string }) => {
    dismissKept();
    const why = await op("note.undo", { entry: changed.entry }).then(() => null, refusedCode);
    if (why !== null) tell.say({ text: t(undoWhy(why)) });
    else if (at === changed.page) await reload(changed.page);
  });

  const connect = useConnect({ pages: yours, line, library: snapshot?.library.id, notes, connects: snapshot?.connects ?? [], at, onOpen: (id) => void openPage(id) });
  const makes = useNewPages({ open, moves, runs, expand });
  const sheet = useNoteSheet({ snapshot, pages, yours, open, moves, makes, go, focus, line, runs, receipts, proposals, todos, savedLinks, conversations, orders: ordersHere, connect, expand });

  // A page the assistant made from what was said in the bar under this page: opened, unless words are being written
  // in another page right now (then it is only told).
  useMadeFromNotes(runs, receipts, (id) => {
    sheet.tidying.setMadeFor({ page: id, pasted: pastedWords.waiting() });
    if (editor.current?.dirty() || document.activeElement?.closest(".nt-doc")) tell.say({ text: t("notes.tidy.madeToast", { title: id.split("/").pop()! }), look: () => void openPage(id) });
    else moves.openNew(id);
  });
  usePickOffer({ line, pages: yours, at, detail, begin: sheet.starters, blank: sheet.blank, orders: ordersHere.orders });

  /** 「最近删除」 is open: the pages in the trash, to put back. */
  const [deletedOpen, setDeletedOpen] = useState(false);
  /** 「从链接导入」 is open (links-notes.md §2): each link chosen becomes a page of its own. */
  const [importing, setImporting] = useState(false);

  const sideParts = (
    <NotesSide pages={pages} yours={yours} kept={kept} at={at} open={unfolded} marked={marked} fresh={keptNews?.page ?? null} deleted={snapshot?.deleted ?? 0}
      connect={{
        bar: connect.bar, chosen: connect.chosen, choosing: connect.choosing, choose: line ? connect.choose : undefined,
        // 「和 Zirma 一起看」 on a right-clicked page: the pages being chosen with it, or it alone.
        together: line ? { pages: (id) => (connect.choosing ? [...new Set([...connect.chosen, id])] : [id]), go: connect.start } : undefined,
      }} drag={drag}
      onOpen={(id) => void openPage(id)} onNew={(parent, name) => void makes.newPage(parent, undefined, name)} onToggle={toggle} onDeleted={() => setDeletedOpen(true)}
      onLinks={savedLinks ? () => setImporting(true) : undefined} />
  );
  // 规整's bar lives above the tree; where the tree is folded into a drawer (a phone, a narrow window), it is on the page
  // too, so 存成一页 and 结束 are where the conversation is going on.
  const connectHere = !side && connect.bar ? <div className="nt-connect-here nt-only-narrow">{connect.bar}</div> : null;
  // A batch put at the top level has its line on Recent.
  const batchRecent = !at ? (snapshot?.batches ?? []).findLast((one) => one.page === "") : undefined;
  // The way to the tree where it is a drawer: in the page's row, or on a phone in the page's head.
  const drawerButton = head || !side ? <button type="button" className="nt-ib nt-only-narrow" onClick={() => setDrawer(true)} aria-label={t("notes.pages")}><Icon name="rail" /></button> : null;

  return (
    <PageOrdersContext.Provider value={ordersHere}>
      <section className="notes" aria-label={t("page.notes")} data-drawer={drawer || undefined} data-side={side ? "app" : undefined}>
        {!side && (
          <nav ref={drawerNav} className="nt-side" aria-label={t("notes.pages")}>
            <div className="nt-side-head"><b>{t("page.notes")}</b></div>
            {sideParts}
          </nav>
        )}
        {sheet.answer.card}
        {side && createPortal(
          <nav className="nt-side nt-in-app" aria-label={t("notes.pages")}>
            {sideParts}
          </nav>,
          side,
        )}
        <button type="button" className="nt-scrim" aria-label={t("common.close")} onClick={() => setDrawer(false)} />
        <div className="nt-main" style={sheetWidth(sheet)}>
          <SheetTop sheet={sheet} head={head} lead={drawerButton} />
          {snapshot?.library.error && <p className="nt-banner">{t("notes.libraryMissing", { root: snapshot.library.root })}</p>}
          <div className="nt-scroll">
            {!at && <Recent pages={recentPages} limit={recentLimit} any={pages.length > 0} side={!!side} waiting={suggestions.length} firstWaiting={suggestions[0]?.page}
              compiling={!!snapshot?.compile?.running} above={<>{connectHere}{batchRecent && <BatchLineOf state={batchRecent} onOpen={(id) => void openPage(id)} />}{connect.status}</>}
              onOpen={(id) => void openPage(id)} onNew={() => void makes.newPage(null)} onDrop={(files) => void makes.dropNew(files)}
              onLinks={savedLinks ? () => setImporting(true) : undefined}
              onMore={() => setRecent({ library: libraryId, count: recentLimit + RECENT_BATCH })} />}
            <SheetDoc sheet={sheet} head={head} connectBar={connectHere} />
          </div>
          <SheetHistory sheet={sheet} />
          {keptNews?.shown && (
            <div className="nt-whisper" role="status">
              <Icon name="zirma" /><span className="nt-whisper-text">{t("notes.kept.updated", { title: keptNews.page.split("/").pop()! })}</span>
              <button type="button" onClick={() => void openPage(keptNews.page)}>{t("notes.kept.look")}</button>
              <button type="button" onClick={() => void undoKept(keptNews)}>{t("notes.undo")}</button>
            </div>
          )}
          <SheetHelp sheet={sheet} />
        </div>
        {connect.card}
        {deletedOpen && <DeletedCard onClose={() => setDeletedOpen(false)} onOpen={(id) => moves.openNew(id)} />}
        {importing && savedLinks && <LinkPick links={savedLinks} title={t("notes.links.import")} onPut={(chosen) => { setImporting(false); void makes.importLinks(chosen); }} onClose={() => setImporting(false)} />}
        <SheetCards sheet={sheet} />
      </section>
    </PageOrdersContext.Provider>
  );
}
