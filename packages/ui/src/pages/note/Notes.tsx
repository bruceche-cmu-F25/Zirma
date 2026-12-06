/** The notes page (docs/design/notes-two-layers.md v0.2, prototype/notes.html v5): only pages. On the left, Recent,
 * the user's pages as a tree, and the pages the assistant keeps. On the right, one page: its icon, its title (the
 * file name), its words written as they look, the pages under it and the pages that mention it. Every page has a
 * history, and a change in it can be taken back. A file changed elsewhere is never written over: the page asks. */
import { Fragment, useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CoreEvent, Proposal, Run } from "@zirma/protocol";
import type { BatchState, HistoryEntry, NoteOp, NotePage, NotesSnapshot, PageDetail, PageMark, Suggestion, TidyStart, TidyState, UndoBatchAnswer } from "@zirma/module-notes/types";
import { PAGE_ICONS } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { jumpToTalks, TALKS_ID } from "../../shell/pageTalks.ts";
import { ago } from "../../shell/talkTime.ts";
import { useTurnPointed } from "../../shell/turnHover.ts";
import { useNotesAddresses } from "./addresses.ts";
import { useMadeFromNotes, useTidying, useWrittenFromNotes } from "./tidying.ts";
import { intlLocale, t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { when } from "../../shell/Nav.tsx";
import { NoteEditor, type EditorHandle, type SaveState } from "./NoteEditor.tsx";
import { PageGlyph } from "./pageIcons.tsx";
import { CheatSheet } from "./CheatSheet.tsx";
import { KeptView } from "./KeptView.tsx";
import { NORMAL_TEXT_WIDTH, TextWidthBar, useTextWidth } from "./TextWidth.tsx";
import { fileName, TidyLine, worthTidying, type Pasted } from "./Tidy.tsx";
import { SlideCard, StudyBar, useStudy } from "./Study.tsx";
import { BatchCard, BatchLine, useBatch } from "./Batch.tsx";
import { guessTitle } from "./study.ts";
import { ImportCard } from "./Import.tsx";
import { DeletedCard } from "./Deleted.tsx";
import { useConnect } from "./Connect.tsx";
import { usePickOffer } from "./pickOffer.ts";
import { StartPage } from "./StartPage.tsx";
import { usePrintNote } from "./print.ts";
import { byPlace, PAGE_ORDERS, pagesUnder, setPageOrder, usePageOrder, type PageOrder } from "./order.ts";
import { Select } from "../../shell/Select.tsx";
import { pastedWords } from "../../shell/pasted.ts";
import type { PageLine } from "../../shell/about.ts";
import type { PutReply } from "../../shell/putIn.ts";
import { DRAG_PAGE } from "../../shell/pagePick.ts";
import { useAnswer } from "./answer.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { failureKind, failureWhy, quietly, refusal } from "../../failure.ts";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { isEditable } from "../../editable.ts";
import "../../shell/side-tree.css";
import "./notes.css";

/** A proposal drawn as a suggestion: its id after this. */
const PROPOSAL = "proposal:";
/** A run that is still going. */
const GOING = new Set<Run["state"]>(["queued", "running", "cancelling"]);

type OpAnswer = { error?: string; code?: string; id?: string; ok?: boolean; reason?: string; entry?: string | null; added?: number };

/** A notes op, answered with its result alone. */
function useOp(): (name: NoteOp, input: unknown) => Promise<OpAnswer> {
  const api = useClient();
  return async (name, input) => ((await api.op(name, input)).result ?? {}) as OpAnswer;
}

const byTime = (a: NotePage, b: NotePage) => b.mtime - a.mtime;
/** The pages a page is under: `a/b/c` is under `a` and `a/b`. */
const pagesAbove = (id: string) => id.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/"));

/** Recent's groups (prototype/notes-home.html B): which day a page was last changed, and the time or date beside it. */
type Day = "today" | "yesterday" | "earlier";
function dayOf(mtime: number, now = new Date()): { day: Day; at: string } {
  const at = new Date(mtime);
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((start(now) - start(at)) / 86_400_000);
  if (days <= 1) return { day: days <= 0 ? "today" : "yesterday", at: `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}` };
  return { day: "earlier", at: at.toLocaleDateString(intlLocale(), { month: "short", day: "numeric", ...(at.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) }) };
}
const DAYS: Day[] = ["today", "yesterday", "earlier"];
/** On the Mac the home node runs on, things can be shown in its Finder. */
const onThisMac = typeof location !== "undefined" && ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);

const RECENT_BATCH = 80;
/** How long the word that Zirma changed one of its pages stays in the corner; the dot in the tree stays longer. */
const KEPT_NEWS_MS = 6000;
export type Where = "before" | "after" | "inside";
/** The tree's drag: which page is held and where it would land. Only the user's pages can be dragged. */
export interface TreeDrag {
  held: string | null;
  over: { id: string; where: Where } | null;
  start(id: string): void;
  hover(target: { id: string; where: Where } | null): void;
  drop(): void;
  end(): void;
}

function Tree({ pages, under, depth, at, open, marked, fresh, chosen, choosing, onOpen, onChoose, onToggle, onAdd, drag }: {
  pages: NotePage[]; under: string | null; depth: number; at: string | null; open: ReadonlySet<string>;
  /** Pages with the assistant's suggestions waiting: a small dot. */
  marked?: ReadonlySet<string>;
  /** A page of Zirma's it changed just now, not yet looked at: the same dot (notes-interaction.md §3.4). */
  fresh?: string | null;
  /** Pages chosen to talk about together (规整, Connect.tsx): ⌘-click (Ctrl elsewhere) chooses one. */
  chosen?: ReadonlySet<string>;
  /** Choosing pages to 规整 (its row on the left): a click on a page picks it, and each page has a box to tick. */
  choosing?: boolean;
  onOpen(id: string): void; onChoose?(id: string): void; onToggle(id: string): void; onAdd?(parent: string): void;
  drag?: TreeDrag;
}): ReactNode {
  const here = pagesUnder(pages, under, usePageOrder());
  return here.map((page) => {
    const kids = pages.some((other) => other.parent === page.id);
    const expanded = open.has(page.id);
    // A page cannot go into itself or a page under it.
    const blocked = !drag?.held || drag.held === page.id || page.id.startsWith(`${drag.held}/`);
    const where = (event: React.DragEvent<HTMLElement>): Where => {
      const box = event.currentTarget.getBoundingClientRect();
      const y = (event.clientY - box.top) / box.height;
      // Below an open page with pages under it is its first place inside, so the bottom edge means inside there.
      return y < 0.28 ? "before" : y > 0.72 && !(kids && expanded) ? "after" : "inside";
    };
    const dropping = drag?.over?.id === page.id ? drag.over.where : undefined;
    return (
      <div key={page.id} role="treeitem" aria-expanded={kids ? expanded : undefined} aria-selected={at === page.id}>
        <div className="nt-node" style={{ "--d": depth } as React.CSSProperties} data-current={at === page.id || undefined} data-chosen={chosen?.has(page.id) || undefined}
          data-drop={dropping} data-held={drag?.held === page.id || undefined} data-choosing={choosing || undefined} draggable={!!drag && !choosing}
          onDragStart={drag && ((event) => {
            event.dataTransfer.setData(DRAG_PAGE, page.id);
            // Moved within the tree, or brought into a question when dropped on an input.
            event.dataTransfer.effectAllowed = "copyMove";
            drag.start(page.id);
          })}
          onDragOver={drag && ((event) => {
            if (blocked || !event.dataTransfer.types.includes(DRAG_PAGE)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            const next = where(event);
            if (dropping !== next) drag.hover({ id: page.id, where: next });
          })}
          onDragLeave={drag && ((event) => {
            if (dropping && !event.currentTarget.contains(event.relatedTarget as Node | null)) drag.hover(null);
          })}
          onDrop={drag && ((event) => { if (blocked) return; event.preventDefault(); drag.drop(); })}
          onDragEnd={drag?.end}>
          {kids
            ? <button type="button" className="nt-tw" data-open={expanded || undefined} onClick={() => onToggle(page.id)} aria-label={t("notes.expand")}><Icon name="forward" /></button>
            : <span className="nt-tw-space" />}
          <button type="button" className="nt-node-main" aria-pressed={choosing ? !!chosen?.has(page.id) : undefined}
            // ⌘ or Ctrl held, a click chooses without opening; held on a row that can be dragged, the press starts no drag.
            onMouseDown={(event) => { if (onChoose && (event.metaKey || event.ctrlKey)) event.preventDefault(); }}
            onClick={(event) => { if (onChoose && (choosing || event.metaKey || event.ctrlKey)) { event.preventDefault(); onChoose(page.id); } else onOpen(page.id); }}>
            <PageGlyph name={page.icon} />
            <span className="nt-name">{page.title}</span>
            {marked?.has(page.id) ? <span className="nt-dot" aria-label={t("notes.sug.label")} />
              : fresh === page.id && <span className="nt-dot" aria-label={t("notes.kept.changed")} />}
          </button>
          {onAdd && <button type="button" className="nt-add" onClick={() => onAdd(page.id)} aria-label={t("notes.newSub")} title={t("notes.newSub")}><Icon name="plus" /></button>}
        </div>
        {kids && expanded && <div role="group"><Tree pages={pages} under={page.id} depth={depth + 1} at={at} open={open} marked={marked} fresh={fresh} chosen={chosen} choosing={choosing} onOpen={onOpen} onChoose={onChoose} onToggle={onToggle} onAdd={onAdd} drag={drag} /></div>}
      </div>
    );
  });
}

const SUMMARY: Record<string, Parameters<typeof t>[0]> = {
  "todo.done": "notes.kind.todoDone", "todo.reopened": "notes.kind.todoReopened", "line.removed": "notes.kind.lineRemoved",
  "suggestion.accepted": "notes.kind.accepted", returned: "notes.kind.returned", tidy: "notes.kind.tidied",
};

function historyLine(entry: HistoryEntry): string {
  // The assistant says in its own words why it changed one of its pages.
  const said = entry.summary && SUMMARY[entry.summary] ? t(SUMMARY[entry.summary]) : entry.actor === "alfred" ? entry.summary || entry.extra.why || "" : "";
  switch (entry.kind) {
    case "edit": return said || t("notes.kind.edit");
    case "adopt": return t("notes.kind.adopt");
    case "create": return said || t("notes.kind.create");
    case "delete": return t("notes.kind.delete");
    case "rename": return t("notes.kind.rename", { from: (entry.extra.from ?? "").split("/").pop() ?? "", to: (entry.extra.to ?? "").split("/").pop() ?? "" });
    case "links": return t("notes.kind.links", { to: (entry.extra.to ?? "").split("/").pop() ?? "" });
  }
}

const UNDO_WHY: Record<string, Parameters<typeof t>[0]> = { changed: "notes.undo.changed", gone: "notes.undo.gone", exists: "notes.undo.exists", not_undoable: "notes.undo.changed" };

export function Notes({ snapshot, item: asked, go, side, todos, runs, receipts, proposals, line }: {
  snapshot: NotesSnapshot | undefined; item: string | null; go(page: string, item?: string): void; side?: HTMLElement | null;
  /** The bar under the page: selected words are asked about there (notes-zirma.md 2.4). */
  line?: PageLine;
  /** Changes Zirma proposed from a conversation (`note_edit`): one to this page is shown where its words are. */
  proposals?: readonly Proposal[];
  /** The todo list, to show which to-dos of a page are on it. */
  todos?: ReadonlyArray<{ source?: { kind: string; ref: string } }>;
  /** The turns asked of the assistant and what each changed: a page one of them made from here is opened. */
  runs?: readonly Run[];
  receipts?: Readonly<Record<string, readonly CoreEvent[]>>;
}) {
  const api = useClient();
  const notes = useNotesAddresses();
  const tell = useTell();
  const op = useOp();
  const act = useAct();
  const pages = useMemo(() => snapshot?.pages ?? [], [snapshot?.pages]);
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
  // Pages this window has just made, renamed or moved, opened before the page list from the home node has them: for a
  // few seconds they count as there, so the page opens at once instead of Recent (or the "gone" banner) flashing first.
  const known = useRef(new Map<string, number>());
  const isKnown = (id: string) => Date.now() - (known.current.get(id) ?? 0) < 5000;
  const at = item && (pages.some((page) => page.id === item) || !snapshot || detail?.id === item || isKnown(item)) ? item : null;
  // Tidying (docs/design/notes-zirma.md 2.2): the one being done or just done on the open page, and one that was on
  // this page a moment ago and now names another: the page was given its name, and the window follows it there.
  const tidyAll = useMemo(() => snapshot?.tidy ?? [], [snapshot]);
  const tidying = useTidying({ at, tidyAll, close: act((id: string) => op("note.tidy_close", { id })), onRenamed: (to) => openNew(to) });
  const { tidy, renamed, starting, setStarting, offers, offer, madeFor, setMadeFor } = tidying;
  const recentPages = useMemo(() => at ? [] : pages.filter((page) => page.file).sort(byTime), [at, pages]);
  const recentRows = recentPages.slice(0, recentLimit).map((one) => ({ one, ...dayOf(one.mtime) }));
  const gone = !!(at && detail && detail.fp !== null && snapshot && !pages.some((page) => page.id === at) && !isKnown(at) && !renamed);
  const listed = useMemo(() => new Set((todos ?? []).filter((todo) => todo.source?.kind === "note").map((todo) => todo.source!.ref)), [todos]);
  const exists = (target: string) => {
    const name = target.toLowerCase().replace(/\.md$/, "");
    return pages.some((one) => one.id.toLowerCase() === name || one.title.toLowerCase() === name);
  };
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [menu, setMenu] = useState<"more" | "icon" | "move" | null>(null);
  const [moveFilter, setMoveFilter] = useState("");
  const [sheet, setSheet] = useState<{ path: string; text: string } | null>(null);
  /** The words to flash in the page being opened (from a source number on one of the assistant's pages). */
  const [flash, setFlash] = useState<{ page: string; words: string | { heading: string } } | null>(null);
  const suggestions = useMemo(() => snapshot?.suggestions ?? [], [snapshot]);
  /** The user's ways to start a page (notes-agent.md §3.3b): on an empty page, and above the input once files are in. */
  const starters = useMemo(() => snapshot?.starters ?? [], [snapshot]);
  /** The open page when it has no words at all (the editor says). */
  const [blank, setBlank] = useState<string | null>(null);
  const marked = useMemo(() => new Set(suggestions.map((one) => one.page)), [suggestions]);
  /** The assistant's last change seen here: a newer one is told once, with Look and Undo. */
  const seenKept = useRef<string | null | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [help, setHelp] = useState(false);
  /** Words typed in the sidebar's 「搜索或新建」: the pages whose names have them, instead of the tree. */
  const [find, setFind] = useState("");
  const [textWidth, setTextWidth] = useTextWidth();
  const order = usePageOrder();
  const orders = PAGE_ORDERS.map((value) => ({ value, label: t(`notes.order.${value}`) }));
  const textColumn = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorHandle>(null);
  const loadedAt = useRef<number>(0);
  /** Pages made here, and those of them touched (anything typed). Made and left untouched, a page is not kept. */
  const made = useRef(new Set<string>());
  const touched = useRef(new Set<string>());
  const titleField = useRef<HTMLInputElement>(null);
  const [choose, setChoose] = useState<{ name: string; pages: NotePage[] } | null>(null);
  /** The rules shown in a sheet over the page: for tidying, or for explaining a file. */
  /** Words pasted onto Recent, for the page made for them. */
  const pending = useRef<{ page: string; text: string } | null>(null);

  const page = at ? pages.find((one) => one.id === at) ?? null : null;
  const mtime = page?.mtime;
  // A drop shows its order at once; the page list from the home node takes over once it has it (put down while
  // rendering, so the order never flickers back).
  const [placed, setPlaced] = useState<{ parent: string | null; ids: string[] } | null>(null);
  if (placed && placed.ids.every((id, rank) => pages.find((one) => one.id === id)?.rank === rank)) setPlaced(null);
  const yours = pages.filter((one) => !one.zirma)
    .map((one) => (placed && one.parent === placed.parent && placed.ids.includes(one.id) ? { ...one, rank: placed.ids.indexOf(one.id) } : one));
  const kept = pages.filter((one) => one.zirma);

  // The assistant changed one of its pages: told once, with Look and Undo. What it had done before this page first
  // looked is not new, and a change older than a few minutes is only in the page's history.
  // Said in a quiet corner, not over the page's words (notes-interaction.md §3.4): it is about another page. The dot in
  // the tree stays until that page is opened; Undo stays in the page's history.
  const [keptNews, setKeptNews] = useState<{ page: string; entry: string; shown: boolean } | null>(null);
  const keptChanged = useEffectEvent((kept: { page: string; entry: string }) => setKeptNews({ page: kept.page, entry: kept.entry, shown: true }));
  useEffect(() => {
    if (!keptNews?.shown) return;
    const quiet = setTimeout(() => setKeptNews((was) => was && { ...was, shown: false }), KEPT_NEWS_MS);
    return () => clearTimeout(quiet);
  }, [keptNews]);
  if (keptNews && at === keptNews.page && !keptNews.shown) setKeptNews(null);
  const undoKept = act(async (kept: { page: string; entry: string }) => {
    setKeptNews(null);
    const answer = await op("note.undo", { entry: kept.entry });
    if (answer.ok === false) tell.say({ text: t(UNDO_WHY[answer.reason ?? "changed"] ?? "notes.undo.changed") });
    else if (at === kept.page) await quietly(reload(kept.page), "refresh");
  });
  useEffect(() => {
    if (!snapshot) return;
    const kept = snapshot.kept;
    if (seenKept.current === undefined) { seenKept.current = kept?.entry ?? null; return; }
    if (!kept || kept.entry === seenKept.current) return;
    seenKept.current = kept.entry;
    if (Date.now() - Date.parse(kept.at) <= 5 * 60_000) keptChanged(kept);
  }, [snapshot]);

  // The page's words, read when it opens. Not read, the page says so where its words would be (errors.md §4.4).
  const [openFailed, setOpenFailed] = useState<{ page: string; error: unknown } | null>(null);
  const [openTries, setOpenTries] = useState(0);
  useEffect(() => {
    setDetail(null);
    setOpenFailed(null);
    setSave({ kind: "saved" });
    setMenu(null);
    if (!at) return;
    let live = true;
    api.query<PageDetail & { error?: string }>("note.page", { id: at }).then((found) => {
      if (!live) return;
      if (found.error) { setOpenFailed({ page: at, error: new Error(found.error) }); return; }
      setDetail(found);
      setTitle(found.title);
      loadedAt.current = found.mtime;
    }).catch((error: unknown) => { if (live) setOpenFailed({ page: at, error }); });
    return () => { live = false; };
  }, [api, at, openTries]);
  // The way to the open page is open in the tree.
  useEffect(() => {
    if (at) setOpen((was) => new Set([...was, ...pagesAbove(at)]));
  }, [at]);
  // A blank page just made here opens with its name selected, so typing names it (the name is the file's: it cannot
  // be empty, and "Untitled" is only until then).
  useEffect(() => {
    const id = detail?.id;
    if (!id || !made.current.has(id) || touched.current.has(id)) return;
    const field = titleField.current;
    if (field) { field.focus(); field.select(); }
  }, [detail?.id]);
  // Leaving a page made here and never touched: it is not kept (the home node checks it is as it was made).
  const discard = useEffectEvent((id: string) => void quietly(op("note.discard", { id }), "housekeeping"));
  useEffect(() => () => {
    if (at && made.current.delete(at) && !touched.current.has(at)) discard(at);
  }, [at]);

  // Pasting onto Recent, with the cursor nowhere: a new page at the top, with the words in it.
  const pasteOnRecent = useEffectEvent((text: string) => void pasteNew(text));
  useEffect(() => {
    if (at) return;
    const onPaste = (event: ClipboardEvent) => {
      if (isEditable(event.target) || event.clipboardData?.files.length) return;
      const text = event.clipboardData?.getData("text/plain")?.trim();
      if (!text) return;
      event.preventDefault();
      pasteOnRecent(text);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [at]);

  // A page the assistant made from what was said in the bar under this page: opened, unless words are being written
  // in another page right now (then it is only told).
  useMadeFromNotes(runs, receipts, (id) => {
    setMadeFor({ page: id, pasted: pastedWords.waiting() });
    if (document.activeElement?.closest(".nt-doc")) tell.say({ text: t("notes.tidy.madeToast", { title: id.split("/").pop()! }), look: () => void openPage(id) });
    else openNew(id);
  });

  // Changed elsewhere (another app, an undo): taken in while nothing here is waiting to be saved.
  useEffect(() => {
    if (!at || mtime === undefined || !detail || mtime <= loadedAt.current) return;
    loadedAt.current = mtime;
    void quietly(api.query<PageDetail>("note.page", { id: at }).then((found) => {
      if (found.fp === editor.current?.fp() || editor.current?.dirty()) return;
      editor.current?.load(found.text, found.fp);
      setDetail(found);
    }), "refresh");
  }, [api, at, mtime, detail]);

  // A suggestion made on the open page after it was read (a tidying suggests where the page belongs once it has
  // written it): the page's suggestions are read again.
  const waiting = suggestions.filter((one) => one.page === at).map((one) => one.id).sort().join(",");
  const shown = detail && detail.id === at ? (detail.suggestions ?? []).map((one) => one.id).sort().join(",") : null;
  useEffect(() => {
    if (!at || shown === null || shown === waiting) return;
    void quietly(api.query<PageDetail>("note.page", { id: at }).then((found) => setDetail((was) => (was && was.id === found.id ? { ...was, suggestions: found.suggestions } : was))), "refresh");
  }, [api, at, shown, waiting]);

  // 「放进这一页」 (notes-agent.md §3.4): an answer in Zirma's panel goes into the user's page open here, where the
  // cursor was, else under the part the question named, else at the end; it is Zirma's, marked, and can be taken back.
  const PUT_WHY: Record<string, Parameters<typeof t>[0]> = { own_words: "notes.put.own", repeated: "notes.put.repeated", changed: "notes.put.changed", not_found: "notes.put.gone", empty: "notes.put.empty" };
  const putNow = useRef<(reply: PutReply) => Promise<boolean>>(async () => false);
  /** The answer last put into a page from here: its line at the top of that page (notes-agent.md §3.4). */
  const [putFor, setPutFor] = useState<{ page: string; entry: string; added?: number; text?: string; drafted?: boolean } | null>(null);
  // What Zirma wrote into a page asked in words from the bar or the panel: the same line, at the top of that page;
  // 「起草了这一页」 when it had no words before.
  useWrittenFromNotes(runs, receipts, (written) => setPutFor({ page: written.page, entry: written.entry, drafted: written.drafted }));
  const undoPut = act(async (put: { page: string; entry: string }) => {
    await editor.current?.flush();
    const back = await op("note.undo", { entry: put.entry });
    if (back.ok === false) tell.say({ text: t(UNDO_WHY[back.reason ?? "changed"] ?? "notes.undo.changed") });
    setPutFor(null);
    await quietly(reload(put.page), "refresh");
    refreshHistory();
  });
  putNow.current = async (reply) => {
    if (!detail || detail.zirma) return false;
    const id = detail.id;
    try {
      await editor.current?.flush();
      const after = editor.current?.cursorBlock() ?? null;
      const answer = await op("note.put", { id, text: reply.text, after, near: reply.question, from: { conversation: reply.conversation, run: reply.run } });
      if (answer.ok === false) { tell.say({ text: t(PUT_WHY[answer.reason ?? "changed"] ?? "notes.put.changed") }); return false; }
      if (!answer.entry) { tell.say({ text: t("notes.put.same") }); return false; }
      await quietly(reload(id), "refresh");
      refreshHistory();
      // Said at the top of the page, with what else can be done with it there (§3.4).
      setPutFor({ page: id, entry: answer.entry, added: answer.added ?? 0, text: reply.text });
      return true;
    } catch (error) {
      tell.failed(error);
      return false;
    }
  };
  const putTitle = detail && !detail.zirma && detail.id === at ? detail.title : null;
  const offerPut = line?.offerPut;
  useEffect(() => {
    if (!offerPut || !putTitle) return;
    return offerPut({ title: putTitle, put: (reply) => putNow.current(reply) });
  }, [offerPut, putTitle]);

  const refreshHistory = () => { if (at) void quietly(api.query<HistoryEntry[]>("note.history", { id: at }).then(setHistory), "refresh"); };
  const [historyFailed, setHistoryFailed] = useState<unknown>(null);
  const [historyTries, setHistoryTries] = useState(0);
  // Read again while it is open and the page changes; an answer for a page already left is not shown.
  useEffect(() => {
    if (!historyOpen || !at) return;
    let live = true;
    api.query<HistoryEntry[]>("note.history", { id: at }).then((found) => { if (live) { setHistory(found); setHistoryFailed(null); } }, (error: unknown) => { if (live) setHistoryFailed(error); });
    return () => { live = false; };
  }, [api, historyOpen, at, mtime, historyTries]);

  // A source mark (notes-agent.md §3.7) opens the conversation the block came from at the reply that wrote it; a
  // write with no conversation the user can open (a job's) opens the history at its entry.
  const pointed = useTurnPointed();
  const [sought, setSought] = useState<string | null>(null);
  const onMark = (mark: PageMark) => {
    if (mark.conversation && line) { line.open(mark.conversation, mark.run ?? undefined); return; }
    setHistoryOpen(true);
    setSought(mark.entry);
  };
  useEffect(() => {
    if (!sought || !history.some((entry) => entry.id === sought)) return;
    document.getElementById(`h-${sought}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    const done = window.setTimeout(() => setSought(null), 2400);
    return () => window.clearTimeout(done);
  }, [sought, history]);

  /** Opens a page this window has just made or moved, which the page list may not have yet. */
  const openNew = (id: string) => {
    known.current.set(id, Date.now());
    go("note.list", id);
  };

  const openPage = async (id: string | null, words?: string | { heading: string }) => {
    await editor.current?.flush();
    setFlash(id && words ? { page: id, words } : null);
    setDrawer(false);
    setHistoryOpen(false);
    setSought(null);
    if (id) go("note.list", id); else go("note.list");
  };

  const reload = async (id: string) => {
    const found = await api.query<PageDetail>("note.page", { id });
    editor.current?.load(found.text, found.fp);
    setDetail(found);
    loadedAt.current = found.mtime;
  };

  const madeHere = made;
  const newPage = act(async (parent: string | null, text?: string, name?: string) => {
    await editor.current?.flush();
    const made = await op("note.create", { parent, title: name ?? t("notes.untitled") });
    if (!made.id) { tell.failed(refusal(made)); return; }
    if (!text) madeHere.current.add(made.id);
    if (text) {
      const found = await api.query<PageDetail>("note.page", { id: made.id });
      await notes.save({ library: found.library, id: made.id, base: found.fp, text });
    }
    if (parent) setOpen((was) => new Set(was).add(parent));
    openNew(made.id);
  });

  /** Words pasted onto Recent: a new page for them, which pastes them in as it opens (NoteEditor `paste`). */
  const pasteNew = act(async (text: string) => {
    const made = await op("note.create", { parent: null, title: t("notes.untitled") });
    if (!made.id) { tell.failed(refusal(made)); return; }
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
    await editor.current?.flush();
    // Words pasted into the empty page go with the page as the paste left it: what the user wrote beside them since is
    // theirs, kept word for word (the home node decides, tidy.ts askTidy).
    const pastedAs = !offered?.file && offered?.added === undefined ? editor.current?.pastedAs() ?? null : null;
    const fp = editor.current?.fp() ?? detail.fp;
    if (!fp) return;
    setStarting({ page: id, id: null });
    tidying.setNote(null);
    let answer: TidyStart;
    try {
      answer = await notes.tidy({
        library: detail.library, id, fp,
        ...(offered?.file ? { material: offered.file.path } : {}), ...(offered?.added !== undefined ? { pasted: offered.added } : pastedAs !== null ? { pasted: pastedAs } : {}),
      });
    } catch (error) {
      setStarting(null);
      tell.failed(error);
      return;
    }
    if (answer.ok) {
      // Known by its id from here on: finished quickly, it may come back already under the page's new name.
      tidying.follow({ id: answer.id, page: id });
      setStarting({ page: id, id: answer.id });
      return;
    }
    setStarting(null);
    if (answer.reason === "web_off") { offer(id, null); tidying.setNote({ page: id, text: t("notes.tidy.webOff") }); }
    else if (answer.reason === "unreadable" && offered?.file) { offer(id, null); tidying.setNote({ page: id, text: t("notes.study.unreadable", { name: offered.file.name }) }); }
    else tell.say({ text: t(answer.reason === "changed" ? "notes.tidy.changed" : "notes.failed") });
  });

  /** A file put in a page of the user's words, explained on a page of its own under it instead of merged in: a batch
   * of one, so its line is the queue's (Batch.tsx). */
  const explainNew = act(async () => {
    const file = at ? offers[at]?.file : undefined;
    if (!detail || !file || starting) return;
    const go = async () => {
      const answer = await notes.batch({ library: detail.library, parent: detail.id, items: [{ path: file.path, title: guessTitle(file.name) }] });
      if (answer.ok) { offer(detail.id, null); return; }
      tell.say({ text: answer.reason === "too_many" ? t("notes.batch.tooMany", { n: 40 }) : t("notes.failed") });
    };
    await go();
  });

  const batch = useBatch({ library: snapshot?.library.id ?? null, pages, say: (text) => tell.say({ text }), failed: (error) => tell.failed(error) });
  usePickOffer({ line, pages: yours, at, detail, begin: starters });
  const connect = useConnect({ pages: yours, line, library: snapshot?.library.id, notes, connects: snapshot?.connects ?? [], at, onOpen: (id) => void openPage(id) });
  /** "Import" (notes-study.md 4.2): files and addresses to explain, and where their pages go. */
  const [importing, setImporting] = useState(false);
  /** 「最近删除」 is open: the pages in the trash, to put back. */
  const [deletedOpen, setDeletedOpen] = useState(false);
  // ⌘P, the menu's 打印, the Mac app's File → Print: the open page alone (print.ts).
  usePrintNote(detail && detail.id === at ? detail.title : null);
  const study = useStudy({
    detail, offer, setNote: tidying.setNote, failed: (error) => tell.failed(error),
    tidyWith: (pasted) => { if (!detail) return; offer(detail.id, pasted); void tidyNow(pasted); },
  });

  /** Stop: the permit goes first, so nothing can be written from this moment; then the run is told to end. */
  const stopTidy = act(async (state: TidyState) => {
    await op("note.tidy_close", { id: state.id });
    if (state.run) await api.cancel(state.run).catch((error: unknown) => tell.failed(error, { retry: () => void stopTidy(state) }));
  });

  const showOriginal = async (entry: string) => {
    let found: { text?: string; error?: string };
    try { found = await api.query<{ text?: string; error?: string }>("note.original", { entry }); } catch (error) { tell.failed(error, { retry: () => void showOriginal(entry) }); return; }
    if (found.text !== undefined) setSheet({ path: t("notes.tidy.original"), text: found.text });
    else tell.say({ text: t("notes.tidy.noOriginal") });
  };

  /** Takes a tidying back, or puts in one that was held: the page may have another name afterwards. */
  const settleTidy = act(async (name: "note.tidy_undo" | "note.tidy_apply", state: TidyState) => {
    if (!detail) return;
    await editor.current?.flush();
    const answer = await op(name, { id: state.id });
    if (answer.ok === false || !answer.id) { tell.say({ text: t(UNDO_WHY[answer.reason ?? "changed"] ?? "notes.undo.changed") }); return; }
    // Taken back, the page is what was pasted again, and can be tidied again.
    const was = tidying.pasted(detail.id);
    if (name === "note.tidy_undo" && was) offer(answer.id, was);
    if (answer.id !== detail.id) openNew(answer.id);
    else await quietly(reload(detail.id), "refresh");
    refreshHistory();
  });

  /** Takes back the page the assistant made from what was said in the bar; pasted words go back to the bar. */
  const unmake = act(async () => {
    if (!detail) return;
    const id = detail.id;
    const entries = await api.query<HistoryEntry[]>("note.history", { id });
    const entry = entries.find((one) => one.kind === "create" && one.actor === "alfred" && !one.undone);
    const answer = entry ? await op("note.undo", { entry: entry.id }) : { ok: false, reason: "changed" };
    if (answer.ok === false) { tell.say({ text: t(UNDO_WHY[answer.reason ?? "changed"] ?? "notes.undo.changed") }); return; }
    setMadeFor(null);
    go("note.list");
    tell.say({ text: t(pastedWords.giveBack() ? "notes.tidy.unmadeBack" : "notes.tidy.unmade") });
  });

  const rename = act(async () => {
    if (!detail || !page || page.zirma) return;
    const next = title.trim();
    if (!next || next === detail.title) { setTitle(detail.title); return; }
    await editor.current?.flush();
    // A rename that did not get through leaves the title as it is.
    const moved = await op("note.move", { id: detail.id, title: next }).catch((error: unknown) => { setTitle(detail.title); throw error; });
    if (!moved.id) { setTitle(detail.title); (moved.code === "exists" ? tell.say({ text: t("notes.renameExists") }) : tell.failed(refusal(moved))); return; }
    // A file name cannot hold some characters: say so when the title had any, instead of changing it quietly.
    const became = moved.id.split("/").pop()!;
    if (became !== next) { setTitle(became); tell.say({ text: t("notes.titleCleaned", { title: became }) }); }
    openNew(moved.id);
  });

  const setIcon = act(async (icon: string | null) => {
    if (!detail) return;
    setMenu(null);
    await editor.current?.flush();
    await op("note.icon", { id: detail.id, icon });
    await quietly(reload(detail.id), "refresh");
  });

  const remove = act(async () => {
    if (!detail) return;
    setMenu(null);
    await editor.current?.flush();
    const id = detail.id, name = detail.title;
    const done = await op("note.delete", { id });
    if (done.error) { tell.failed(refusal(done)); return; }
    go("note.list");
    tell.say({
      text: t("notes.deleted", { title: name }),
      undo: act(async () => {
        const entries = await api.query<HistoryEntry[]>("note.history", { id });
        const entry = entries.find((one) => one.kind === "delete" && !one.undone);
        if (entry) await op("note.undo", { entry: entry.id });
        openNew(id);
      }),
    });
  });

  const flip = act(async (entry: HistoryEntry) => {
    if (!detail) return;
    await editor.current?.flush();
    const answer = await op("note.undo", { entry: entry.id, redo: entry.undone });
    if (answer.ok === false) tell.say({ text: t(UNDO_WHY[answer.reason ?? "changed"] ?? "notes.undo.changed") });
    if (entry.kind === "rename" && answer.ok) { openNew((entry.undone ? entry.extra.to : entry.extra.from) ?? detail.id); return; }
    if (entry.kind === "create" && answer.ok && !entry.undone) { go("note.list"); return; }
    await quietly(reload(detail.id), "refresh");
    refreshHistory();
  });

  /** Moves the page (with the pages under it) under another page, or to the top. Links that would lose it follow. */
  const move = act(async (parent: string | null) => {
    if (!detail) return;
    setMenu(null);
    await editor.current?.flush();
    const moved = await op("note.move", { id: detail.id, parent });
    if (!moved.id) { (moved.code === "exists" ? tell.say({ text: t("notes.renameExists") }) : tell.failed(refusal(moved))); return; }
    tell.say({ text: parent ? t("notes.moved", { to: parent.split("/").pop()! }) : t("notes.movedTop") });
    if (parent) setOpen((was) => new Set(was).add(parent));
    openNew(moved.id);
  });

  const showMarkdown = act(async () => {
    if (!detail) return;
    setMenu(null);
    await editor.current?.flush();
    const found = await api.query<PageDetail>("note.page", { id: detail.id });
    setSheet({ path: `${snapshot?.library.root ?? ""}/${detail.id}.md`, text: found.text });
  });

  // Asking about selected words (notes-zirma.md 2.4, 2.6): explain, translate or ask; the answer shows under the words,
  // and a change Zirma proposes shows where they are. The words stay marked while the answer is open or a change to
  // them is being worked on.
  const answer = useAnswer({ line, detail, editor, runs, proposals });
  const askingHere = !!detail && (answer.open
    || (runs ?? []).some((run) => GOING.has(run.state) && run.context?.view === "note.list" && run.context.selection?.id === detail.id));

  // A change to this page proposed in a conversation (asked about selected words, most often) is drawn where its words
  // are, as the suggestions are; a yes or no here is the proposal's own.
  // One proposal may change a few places in the page: each is drawn, and a yes or no to one is to all of them.
  const proposed = useMemo(() => !detail || detail.zirma ? [] : (proposals ?? []).flatMap((proposal): Suggestion[] => {
    if (proposal.state !== "open" || proposal.stale || proposal.revising) return [];
    const inputs = proposal.steps.map((step) => step.op === "note.edit" ? step.input as { id?: string; find?: string; replace?: string } : null);
    if (!inputs.every((input) => input?.id === detail.id && !!input.find && typeof input.replace === "string")) return [];
    const reason = proposal.summary || proposal.title;
    return inputs.map((input, i) => ({
      id: `${PROPOSAL}${proposal.id}${i ? `#${i}` : ""}`, page: detail.id, kind: "edit", find: input!.find!, replace: input!.replace!, under: null,
      reason: inputs.length > 1 ? `${reason} ${t("notes.sug.together", { n: inputs.length })}` : reason, sources: [], at: proposal.createdAt,
    }));
  }), [proposals, detail]);
  const edits = useMemo(() => [...(detail?.suggestions ?? []).filter((one) => one.kind === "edit"), ...proposed], [detail, proposed]);

  /** The user's yes or no to one of the assistant's suggestions. A yes can be taken back from the line at the foot. */
  const decide = act(async (suggestion: Suggestion, accept: boolean) => {
    await editor.current?.flush();
    if (suggestion.id.startsWith(PROPOSAL)) {
      const id = suggestion.id.slice(PROPOSAL.length).split("#")[0];
      try {
        const { proposal } = await (accept ? api.accept(id) : api.decline(id));
        if (accept) tell.say({ text: t(proposal.outcome?.error ? "notes.sug.stale" : "notes.sug.done") });
      } catch (error) {
        if (failureKind(error) === "refused") tell.say({ text: t("notes.sug.stale") });
        else tell.failed(error);
      }
      if (detail) await quietly(reload(detail.id), "refresh");
      return;
    }
    const answer = await op("note.suggestion", { id: suggestion.id, accept });
    if (answer.ok === false) tell.say({ text: t("notes.sug.stale") });
    else if (accept) tell.say({ text: t("notes.sug.done"), ...(answer.entry ? { undo: act(async () => { await op("note.undo", { entry: answer.entry }); if (detail) await quietly(reload(answer.id ?? detail.id), "refresh"); }) } : {}) });
    if (answer.ok && accept && suggestion.kind === "move" && answer.id && answer.id !== detail?.id) { openNew(answer.id); return; }
    if (detail) await quietly(reload(detail.id), "refresh");
  });

  const rejectLine = act(async (index: number, words: string) => {
    if (!detail) return;
    const answer = await op("note.reject", { id: detail.id, index, words });
    if (answer.ok === false) tell.say({ text: t("notes.undo.changed") });
    else tell.say({ text: t("notes.kept.removed"), ...(answer.entry ? { undo: act(async () => { await op("note.undo", { entry: answer.entry }); await quietly(reload(detail.id), "refresh"); }) } : {}) });
    await quietly(reload(detail.id), "refresh");
  });

  const adopt = act(async () => {
    if (!detail) return;
    setMenu(null);
    const answer = await op("note.adopt", { id: detail.id });
    if (!answer.id) { tell.failed(refusal(answer)); return; }
    tell.say({ text: t("notes.kept.adopted", { title: detail.title }), ...(answer.entry ? { undo: act(async () => { await op("note.undo", { entry: answer.entry }); openNew(detail.id); }) } : {}) });
    openNew(answer.id);
  });

  const giveBack = act(async () => {
    if (!detail) return;
    const answer = await op("note.return", { id: detail.id });
    if (answer.ok === false) { tell.failed(refusal(answer)); return; }
    tell.say({ text: t("notes.kept.returned") });
    if (answer.id) await quietly(reload(detail.id), "refresh"); else go("note.list");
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
    const page = pages.find((one) => one.id === id), onto = pages.find((one) => one.id === target?.id);
    if (!id || !target || !page || !onto) return;
    const parent = target.where === "inside" ? onto.id : onto.parent;
    if (target.where === "inside" && parent === page.parent) return;
    const siblings = yours.filter((one) => one.parent === parent && one.id !== id).sort(byPlace).map((one) => one.id);
    let now = id;
    if (parent !== page.parent) {
      const opened = !!at && (at === id || at.startsWith(`${id}/`));
      if (opened) await editor.current?.flush();
      const moved = await op("note.move", { id, parent });
      if (!moved.id) { (moved.code === "exists" ? tell.say({ text: t("notes.renameExists") }) : tell.failed(refusal(moved))); return; }
      now = moved.id;
      tell.say({ text: parent ? t("notes.moved", { to: parent.split("/").pop()! }) : t("notes.movedTop") });
      if (opened) openNew(now + at!.slice(id.length));
    }
    if (target.where === "inside") { setOpen((was) => new Set(was).add(onto.id)); return; }
    siblings.splice(siblings.indexOf(onto.id) + (target.where === "after" ? 1 : 0), 0, now);
    // Put before or after another: the user's own order, so the tree shows it in that order.
    setPageOrder("place");
    setPlaced({ parent, ids: siblings });
    const answer = await op("note.order", { parent, ids: siblings });
    if (answer.error) { setPlaced(null); tell.failed(refusal(answer)); }
  });
  const drag: TreeDrag = {
    held, over,
    start: setHeld,
    hover: setOver,
    drop: () => void dropPage(),
    end: () => { setHeld(null); setOver(null); },
  };
  // 「搜索或新建」 (notes-interaction.md §4.2): typed words list the pages whose names have them; Enter opens the first,
  // or, when none has them, makes a page of that name.
  const findWords = find.trim().toLowerCase();
  const found = findWords ? pages.filter((one) => one.title.toLowerCase().includes(findWords) || one.id.toLowerCase().includes(findWords)).slice(0, 30) : [];
  const findRow = (
    <div className="nt-find">
      <label className="nt-find-field"><Icon name="search" />
        <input value={find} placeholder={t("notes.find")} aria-label={t("notes.find")} onChange={(event) => setFind(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") { setFind(""); return; }
            if (event.key !== "Enter" || event.nativeEvent.isComposing || !findWords) return;
            event.preventDefault();
            const name = find.trim();
            setFind("");
            if (found.length) void openPage(found[0].id); else void newPage(null, undefined, name);
          }} />
      </label>
      <button type="button" className="nt-ib" onClick={() => void newPage(null)} aria-label={t("notes.new")} title={t("notes.new")}><Icon name="plus" /></button>
    </div>
  );
  const tree = (
    <div className="nt-side-scroll" role="tree">
          {connect.bar}
          {findWords ? <div className="nt-found" role="group" aria-label={t("notes.find")}>
            {found.map((one) => {
              const above = one.id.split("/").slice(0, -1).filter((part, i) => !(i === 0 && part === "zirma_notes"));
              return <div key={one.id} className="nt-node" data-current={one.id === at || undefined}><span className="nt-tw-space" />
                <button type="button" className="nt-node-main" onClick={() => { setFind(""); void openPage(one.id); }}><PageGlyph name={one.icon} />
                  <span className="nt-name">{one.title}</span>{above.length > 0 && <span className="nt-found-path">{above.join(" / ")}</span>}</button></div>;
            })}
            {!found.length && <div className="nt-node"><span className="nt-tw-space" />
              <button type="button" className="nt-node-main" onClick={() => { const name = find.trim(); setFind(""); void newPage(null, undefined, name); }}><Icon name="plus" />
                <span className="nt-name">{t("notes.findNew", { title: find.trim() })}</span></button></div>}
          </div> : <>
          <div className="nt-node" data-current={!at || undefined}>
            <span className="nt-tw-space" />
            <button type="button" className="nt-node-main" onClick={() => void openPage(null)}><Icon name="clock" /><span className="nt-name">{t("notes.recent")}</span></button>
          </div>
          <div className="nt-label">{t("notes.yours")}</div>
          {yours.length ? <Tree pages={yours} under={null} depth={0} at={at} open={open} marked={marked} chosen={connect.chosen} choosing={connect.choosing} onOpen={(id) => void openPage(id)} onChoose={line ? connect.choose : undefined} onToggle={toggle} onAdd={(parent) => void newPage(parent)} drag={drag} />
            : <p className="nt-hint">{t("notes.empty")}</p>}
          {/* Zirma's layer only once it has a page: an empty heading with a line explaining it is not something to read. */}
          {kept.length > 0 && <>
            <div className="nt-label"><Icon name="zirma" />{t("notes.zirma")}</div>
            <Tree pages={kept} under={null} depth={0} at={at} open={open} marked={marked} fresh={keptNews?.page ?? null} onOpen={(id) => void openPage(id)} onToggle={toggle} />
          </>}
          {/* Only while the trash has something to put back, like Zirma's layer only once it has a page. */}
          {(snapshot?.deleted ?? 0) > 0 && <div className="nt-node nt-deleted-row">
            <span className="nt-tw-space" />
            <button type="button" className="nt-node-main" onClick={() => setDeletedOpen(true)}><Icon name="trash" /><span className="nt-name">{t("notes.deleted.title")}</span><span className="nt-count">{snapshot!.deleted}</span></button>
          </div>}
          </>}
        </div>
  );
  // An empty page of the user's: ways to start it (notes-agent.md §3.3b), until the first word, or while nothing else is
  // said at its top (a paste offered for tidying, a tidying under way).
  const startsHere = !!detail && blank === detail.id && detail.id === at && !detail.zirma && !!line && !offers[detail.id] && !starting && tidy?.state !== "running";

  // The one line about tidying at the top of the open page. What the home node knows comes first; then what this
  // window knows (a page the assistant just made, something just pasted).
  const tidyLine = !detail || detail.id !== at ? null
    : tidy?.state === "running" || (starting?.page === at && !renamed) ? <TidyLine kind="running" merging={!!(tidy?.material || tidy?.pasted || offers[at]?.file || offers[at]?.added !== undefined)}
        explaining={tidy?.mode === "explain" && tidy.material ? fileName(tidy.material) : !tidy && offers[at]?.explain ? offers[at]?.file?.name : undefined} onStop={() => { if (tidy) void stopTidy(tidy); else if (starting?.id) void act(async (id: string) => { await op("note.tidy_close", { id }); setStarting(null); })(starting.id); }} />
    : tidy?.state === "done" ? <TidyLine kind="done" state={tidy} onOriginal={() => { if (tidy.entry) void showOriginal(tidy.entry); }} onUndo={() => void settleTidy("note.tidy_undo", tidy)} onClose={() => void act(op)("note.tidy_close", { id: tidy.id })} />
    : tidy?.state === "held" ? <TidyLine kind="held" altered={tidy.altered} sourceProblem={tidy.sourceProblem || tidy.mode === "explain"} onDecline={() => void act(op)("note.tidy_close", { id: tidy.id })} onApply={() => void settleTidy("note.tidy_apply", tidy)}
        onLook={() => { const look = () => void api.query<{ text?: string }>("note.held", { id: tidy.id }).then((found) => { if (found.text !== undefined) setSheet({ path: t("notes.tidy.heldTitle"), text: found.text }); }).catch((error: unknown) => tell.failed(error, { retry: look })); look(); }} />
    : tidy?.state === "failed" ? <TidyLine kind="failed" onAgain={() => void tidyNow()} onClose={() => void act(op)("note.tidy_close", { id: tidy.id })} />
    : tidying.note?.page === at ? <TidyLine kind="note" text={tidying.note.text} onClose={() => tidying.setNote(null)} />
    : putFor?.page === at && putFor.drafted ? <TidyLine kind="drafted" onUndo={() => void undoPut(putFor)} onClose={() => setPutFor(null)} />
    : putFor?.page === at ? <TidyLine kind="put" added={putFor.added} busy={!!starting}
        onMerge={putFor.text === undefined ? undefined : () => { const words = putFor.text!; setPutFor(null); void tidyNow({ chars: [...words].length, link: false, added: words }); }}
        onRetidy={() => { setPutFor(null); void tidyNow({ chars: 0, link: false }); }}
        onUndo={() => void undoPut(putFor)} onClose={() => setPutFor(null)} />
    : madeFor?.page === at ? <TidyLine kind="made" pasted={madeFor.pasted} onUndo={() => void unmake()} onClose={() => setMadeFor(null)} />
    : offers[at] ? <TidyLine kind="offer" pasted={offers[at]} first={!snapshot?.tidied} busy={!!starting} onTidy={() => void tidyNow()} onSkip={() => offer(at, null)} onExplainNew={() => void explainNew()} />
    : null;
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
        if (answer.ok) tell.say({ text: t("notes.batch.undone", { n: answer.pages }) });
        else if ("conflicts" in answer) tell.say({ text: t("notes.batch.undoPartial", { n: answer.conflicts.length }) });
      })()}
      onClose={() => void act(op)("note.batch_close", { id: state.id })}
      onRetry={(index) => void act(op)("note.batch_retry", { id: state.id, index })}
      onOpen={(id) => void openPage(id)} />
  );
  // 规整's bar lives above the tree; where the tree is folded into a drawer (a phone, a narrow window), it is on the page
  // too, so 存成一页 and 结束 are where the conversation is going on.
  const connectHere = !side && connect.bar ? <div className="nt-connect-here nt-only-narrow">{connect.bar}</div> : null;
  // Up top, only the pages above this one: the page's own name is its title just below.
  const crumbs = at ? at.split("/").slice(0, -1) : [];
  // The page above this one (the assistant's own folder is not a page).
  const above = at && at.includes("/") && at.slice(0, at.lastIndexOf("/")) !== "zirma_notes" ? at.slice(0, at.lastIndexOf("/")) : null;
  const backLabel = above ? t("notes.back", { to: above.split("/").pop()! }) : t("notes.backRecent");
  const kids = page ? pagesUnder(pages, page.id, order) : [];
  // The previous and next page among the pages beside this one, of the same layer (the user's, or Zirma's), in the
  // order chosen: up top on the right, so a series reads one page after another. One level up is on the left.
  const beside = page ? pagesUnder(pages, page.parent, order).filter((one) => one.zirma === page.zirma) : [];
  const here = page ? beside.findIndex((one) => one.id === page.id) : -1;
  const previous = here > 0 ? beside[here - 1] : null, next = here >= 0 ? beside[here + 1] ?? null : null;
  const stepLabel = (to: NotePage | null, key: "previous" | "next") => to ? t(`notes.${key}To`, { to: to.title }) : t(`notes.${key}`);
  // The conversations about this page (notes-agent.md §3.1): at its foot, and a way down to them from the top.
  const talks = at && line?.talks.list.length ? line.talks : null;

  return (
    <section className="notes" aria-label={t("page.notes")} data-drawer={drawer || undefined} data-side={side ? "app" : undefined}>
      {!side && (
        <nav className="nt-side" aria-label={t("notes.pages")}>
          <div className="nt-side-head"><b>{t("page.notes")}</b></div>
          {findRow}
          {tree}
        </nav>
      )}
      {answer.card}
      {side && createPortal(
        <nav className="nt-side nt-in-app" aria-label={t("notes.pages")}>
          {findRow}
          {tree}
        </nav>,
        side,
      )}
      <button type="button" className="nt-scrim" aria-label={t("common.close")} onClick={() => setDrawer(false)} />
      {/* The path, buttons and title span the page; the words keep the reading width the user chose (TextWidth.tsx). */}
      <div className="nt-main" style={{ "--nt-text": `${textWidth ?? NORMAL_TEXT_WIDTH}px` } as CSSProperties}>
        <div className="nt-top"><div className="nt-top-in">
          {!side && <button type="button" className="nt-ib nt-only-narrow" onClick={() => setDrawer(true)} aria-label={t("notes.pages")}><Icon name="rail" /></button>}
          {/* One level up: the page this one is in, or Recent from a page at the top. */}
          {at && <button type="button" className="nt-ib nt-back" onClick={() => void openPage(above)} aria-label={backLabel} title={backLabel}><Icon name="up" /></button>}
          <div className="nt-crumbs">
            {crumbs.map((part, i) => {
              const id = crumbs.slice(0, i + 1).join("/");
              const one = pages.find((p) => p.id === id);
              return <span key={id} className="nt-crumb">{i > 0 && <span className="nt-sl">/</span>}<button type="button" onClick={() => void openPage(id)}><PageGlyph name={one?.icon} size={14} /><span>{part === "zirma_notes" ? t("notes.zirma") : part}</span></button></span>;
            })}
          </div>
          {at && <span className="nt-status" aria-live="polite">{save.kind === "saving" ? t("notes.saving") : ""}</span>}
          {talks && <button type="button" className="nt-jump" onClick={jumpToTalks}>{t("notes.talks.jump", { n: talks.list.length })}<Icon name="down" /></button>}
          {at && <div className="nt-menu-wrap">
            <button type="button" className="nt-ib" onClick={() => setMenu(menu === "more" ? null : "more")} aria-label={t("notes.more")} aria-expanded={menu === "more"}><Icon name="more" /></button>
            {menu === "more" && <div className="nt-menu" role="menu">
              {page && !page.zirma && <button type="button" role="menuitem" onClick={() => { setMenu(null); void newPage(page.id); }}>{t("notes.newSub")}</button>}
              {page && !page.zirma && <button type="button" role="menuitem" onClick={() => { setMoveFilter(""); setMenu("move"); }}>{t("notes.moveTo")}</button>}
              {page && !page.zirma && page.file && <button type="button" role="menuitem" onClick={() => setMenu("icon")}>{detail?.icon ? t("notes.icon.change") : t("notes.icon.add")}</button>}
              <button type="button" role="menuitem" aria-pressed={historyOpen} onClick={() => { setMenu(null); setHistoryOpen((was) => !was); }}>{t("notes.history")}</button>
              {page && !page.zirma && page.file && line && <button type="button" role="menuitem" onClick={() => { setMenu(null); connect.startWith(page.id); }}>{t("notes.connect.withKids")}</button>}
              {page?.file && <button type="button" role="menuitem" onClick={() => { setMenu(null); requestAnimationFrame(() => window.print()); }}>{t("notes.print")}</button>}
              {onThisMac && <button type="button" role="menuitem" onClick={() => { setMenu(null); const reveal = () => notes.reveal(at ?? undefined).catch((error: unknown) => tell.failed(error, { retry: reveal })); void reveal(); }}>{t("notes.reveal")}</button>}
              {page?.zirma && page.file && <button type="button" role="menuitem" onClick={() => void adopt()}>{t("notes.kept.adopt")}</button>}
              {page && !page.zirma && <button type="button" role="menuitem" onClick={() => { setMenu(null); setHelp(true); }}>{t("notes.help.open")}</button>}
              {page?.file !== false && page && <button type="button" role="menuitem" className="nt-bad" onClick={() => void remove()}>{t("notes.delete")}</button>}
            </div>}
            {menu === "icon" && detail && (
              <div className="nt-menu nt-icons" role="menu" aria-label={t("notes.icon.change")}>
                {PAGE_ICONS.map((name) => <button type="button" key={name} role="menuitemradio" aria-checked={detail.icon === name} aria-label={name} title={name} onClick={() => void setIcon(name)}><PageGlyph name={name} size={18} /></button>)}
                {detail.icon && <button type="button" className="nt-icons-off" onClick={() => void setIcon(null)}>{t("notes.icon.remove")}</button>}
              </div>
            )}
            {menu === "move" && page && (
              <div className="nt-menu nt-move" role="dialog" aria-label={t("notes.moveTo")}>
                <input autoFocus value={moveFilter} placeholder={t("notes.moveFilter")} aria-label={t("notes.moveFilter")} onChange={(event) => setMoveFilter(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Escape") setMenu(null); }} />
                <div className="nt-move-list">
                  {page.parent !== null && !moveFilter && <button type="button" onClick={() => void move(null)}><Icon name="home" /><span>{t("notes.moveTop")}</span></button>}
                  {yours.filter((one) => one.id !== page.id && !one.id.startsWith(`${page.id}/`) && one.id !== page.parent && one.id.toLowerCase().includes(moveFilter.trim().toLowerCase()))
                    .sort((a, b) => a.id.localeCompare(b.id)).slice(0, 50).map((one) => (
                      <button type="button" key={one.id} onClick={() => void move(one.id)}><PageGlyph name={one.icon} /><span>{one.id}</span></button>
                    ))}
                </div>
              </div>
            )}
          </div>}
        </div></div>
        {snapshot?.library.error && <p className="nt-banner">{t("notes.libraryMissing", { root: snapshot.library.root })}</p>}
        <div className="nt-scroll">
          {!at && (
            <div className="nt-doc-wrap">
              <div className="nt-recent-head">
                <h1 className="nt-title-static">{t("notes.recent")}</h1>
                {/* The tree beside it has a New page row; folded into the drawer, the page needs its own. */}
                {pages.length > 0 && !side && <button type="button" className="nt-btn nt-only-narrow" onClick={() => void newPage(null)}><Icon name="plus" />{t("notes.new")}</button>}
                <button type="button" className="nt-btn" onClick={() => setImporting(true)}><Icon name="import" />{t("notes.import.button")}</button>
              </div>
              {connectHere}
              {batchRecent && batchLine(batchRecent)}
              {connect.status}
              <div className="nt-text">
              {suggestions.length > 0 && (
                <button type="button" className="nt-sug-count" onClick={() => void openPage(suggestions[0].page)}>
                  <span className="nt-dot" />{t("notes.sug.count", { n: suggestions.length })}
                </button>
              )}
              {snapshot?.compile?.running && <p className="nt-hint nt-running"><Icon name="zirma" />{t("notes.kept.running")}</p>}
              {/* One line a page, grouped by day: the page it is in before its name (the tree keeps the shape). */}
              {recentPages.length ? <div className="nt-recent">{DAYS.map((day) => {
                const rows = recentRows.filter((row) => row.day === day);
                return rows.length > 0 && <section key={day} className="nt-day" aria-label={t(`notes.day.${day}`)}>
                  <h3>{t(`notes.day.${day}`)}</h3>
                  {rows.map(({ one, at: time }) => {
                    const above = one.id.split("/").slice(0, -1).filter((part, i) => !(i === 0 && part === "zirma_notes"));
                    return (
                      <button type="button" key={one.id} className="nt-row" onClick={() => void openPage(one.id)}>
                        <PageGlyph name={one.icon} />
                        <span className="nt-row-name">{above.length > 0 && <span className="nt-row-path">{above.map((part) => <Fragment key={part}>{part}<i>/</i></Fragment>)}</span>}{one.title}</span>
                        {one.zirma && <span className="nt-tag">{t("notes.tag")}</span>}
                        <span className="nt-row-first">{one.first}</span>
                        <span className="nt-row-when">{time}</span>
                      </button>
                    );
                  })}
                </section>;
              })}
                {recentPages.length > recentLimit && <button type="button" className="nt-btn"
                  onClick={() => setRecent({ library: libraryId, count: recentLimit + RECENT_BATCH })}>{t("notes.moreRecent")}</button>}
              </div> : <div className="nt-empty"><p>{t("notes.empty")}</p><button type="button" className="nt-btn nt-pri" onClick={() => void newPage(null)}><Icon name="plus" />{t("notes.new")}</button></div>}
              </div>
            </div>
          )}
          {/* Only the open page's own words: for the moment between choosing another page and its words being read, the
              page before is not shown under the new page's path. */}
          {at && detail?.id !== at && openFailed?.page === at && (
            <div className="nt-doc-wrap"><ReadFailed error={openFailed.error} retry={() => setOpenTries((n) => n + 1)} /></div>
          )}
          {at && detail?.id === at && (
            <div className="nt-doc-wrap">
              {/* The page's icon stands beside its title (and its name in the tree); a click on it changes it. The pages under
                  it follow straight after: part of what the page is, not an appendix at its end. */}
              <div className="nt-head">
                <div className="nt-head-row">
                  {detail.icon && (detail.zirma
                    ? <span className="nt-head-icon"><PageGlyph name={detail.icon} size={26} /></span>
                    : <button type="button" className="nt-head-icon" onClick={() => setMenu("icon")} aria-label={t("notes.icon.change")} title={t("notes.icon.change")}><PageGlyph name={detail.icon} size={26} /></button>)}
                  {detail.zirma
                    ? <h1 className="nt-title-static">{detail.title}</h1>
                    : <input ref={titleField} className="nt-title" value={title} aria-label={t("notes.title")} placeholder={t("notes.untitled")} maxLength={120}
                      onChange={(event) => { touched.current.add(detail.id); setTitle(event.target.value); }} onBlur={() => void rename()}
                      onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); (event.target as HTMLInputElement).blur(); } }} />}
                </div>
                {detail.zirma && !detail.kept && <p className="nt-meta"><Icon name="zirma" />{t("notes.readonly")}</p>}
                {kids.length > 0 && <div className="nt-kids" role="group" aria-label={t("notes.subpages")}>{kids.map((one) => (
                  <button type="button" key={one.id} className="nt-kid" onClick={() => void openPage(one.id)}><PageGlyph name={one.icon} size={15} /><span>{one.title}</span></button>
                ))}{kids.length > 1 && <Select label={t("notes.order.label")} value={order} options={orders} onChange={(value) => setPageOrder(value as PageOrder)}
                  className="nt-order" icon={<Icon name="list" />} title={t("notes.order.label")} />}</div>}
              </div>
              <div ref={textColumn} className="nt-text">
              <TextWidthBar column={textColumn} width={textWidth} onWidth={setTextWidth} />
              {gone && save.kind !== "changed" && (
                <div className="nt-banner" role="alert">
                  <span>{t("notes.goneElsewhere")}</span>
                  <button type="button" className="nt-btn nt-pri" onClick={() => void newPage(null, editor.current?.markdown(), detail.title)}>{t("notes.keepMine")}</button>
                  <button type="button" className="nt-btn" onClick={() => void openPage(null)}>{t("notes.recent")}</button>
                </div>
              )}
              {choose && (
                <div className="nt-banner nt-choose" role="dialog" aria-label={t("notes.choose", { name: choose.name, n: choose.pages.length })}>
                  <span>{t("notes.choose", { name: choose.name, n: choose.pages.length })}</span>
                  {choose.pages.map((one) => <button type="button" key={one.id} className="nt-btn" onClick={() => { setChoose(null); void openPage(one.id); }}>{one.id}</button>)}
                  <button type="button" className="nt-ib" onClick={() => setChoose(null)} aria-label={t("common.close")}><Icon name="close" /></button>
                </div>
              )}
              {save.kind === "changed" && (
                <div className="nt-banner" role="alert">
                  <span>{save.current ? t("notes.changed") : t("notes.gone")}</span>
                  {save.current && <button type="button" className="nt-btn" onClick={() => { editor.current?.load(save.current!.text, save.current!.fp); }}>{t("notes.useTheirs")}</button>}
                  <button type="button" className="nt-btn nt-pri" onClick={() => void newPage(page?.parent ?? null, editor.current?.markdown(), t("notes.copy", { title: detail.title }))}>{t("notes.keepMine")}</button>
                </div>
              )}
              {(save.kind === "unsaved" || save.kind === "library") && (
                <div className="nt-banner" role="alert">
                  <span>{save.kind === "library" ? t("notes.libraryChanged") : t("notes.unsaved")}</span>
                  <button type="button" className="nt-btn nt-pri" onClick={() => void newPage(null, editor.current?.markdown(), t("notes.copy", { title: detail.title }))}>{t("notes.saveAs")}</button>
                </div>
              )}
              {save.kind === "failed" && (
                <div className="nt-banner" role="alert">
                  <span>{failureKind(save.error) === "offline" ? t("notes.offline") : t("notes.saveFailed", { why: failureWhy(save.error) })}</span>
                  <button type="button" className="nt-btn" onClick={() => void editor.current?.flush()}>{t("fail.retry")}</button>
                </div>
              )}
              {connectHere}
              {!detail.zirma && batchHere && batchLine(batchHere)}
              {connect.status}
              {!detail.zirma && tidyLine}
              {!detail.zirma && (detail.suggestions ?? []).filter((one) => one.kind === "move").map((one) => (
                <div key={one.id} className="nt-sug nt-sug-card nt-sug-move" role="group" aria-label={t("notes.sug.label")}>
                  <p className="nt-sug-fact">{one.under ? t("notes.sug.move", { to: one.under.split("/").pop()! }) : t("notes.sug.moveTop")}</p>
                  <p className="nt-sug-why">{one.reason}</p>
                  <div className="nt-sug-acts">
                    <button type="button" className="nt-btn" onClick={() => void decide(one, false)}>{t("notes.sug.no")}</button>
                    <button type="button" className="nt-btn nt-pri" onClick={() => void decide(one, true)}>{t("notes.sug.yes")}</button>
                  </div>
                </div>
              ))}
              {detail.zirma && detail.kept ? (
                <KeptView detail={detail} onSource={(id, words) => void openPage(id, words)} onReject={(index, words) => void rejectLine(index, words)}
                  onAdopt={() => void adopt()} onReturn={() => void giveBack()} onDecide={(one, accept) => void decide(one, accept)} />
              ) : <>
              {!detail.zirma && <StudyBar text={detail.text} onlyMine={study.onlyMine} onToggle={() => study.setOnlyMine(!study.onlyMine)} />}
              <div className="nt-study-wrap" data-only-mine={study.onlyMine || undefined} data-blank={startsHere || undefined}>
              <NoteEditor key={`${detail.library}:${detail.id}`} detail={detail} readOnly={detail.zirma} handle={editor} onState={setSave} onBlank={(empty) => setBlank(empty ? detail.id : null)}
                flash={flash?.page === detail.id ? flash.words : null}
                pages={pages}
                suggestions={detail.zirma ? undefined : edits}
                onDecide={(one, accept) => void decide(one, accept)}
                onEdit={() => { touched.current.add(detail.id); answer.edited(); }}
                paste={pending.current?.page === detail.id ? pending.current.text : null}
                onPasted={(text) => { pending.current = null; offer(detail.id, worthTidying(text)); }}
                onAdded={study.onAdded} onFiled={study.onFiled} onSource={(target) => void study.onSource(target)}
                tidyWith={detail.zirma ? undefined : (name) => void study.tidyWith(name)}
                onBatch={detail.zirma ? undefined : (files) => void files.then((all) => batch.open({ parent: detail.id, files: all }))}
                marks={detail.zirma ? undefined : detail.marks} lit={pointed} onMark={onMark}
                onAsk={line ? answer.ask : undefined} onAskPage={line ? () => line.focus() : undefined} asked={askingHere} answer={answer.host} onLetGo={answer.close}
                onSubpage={async () => {
                  const made = await op("note.create", { parent: detail.id, title: t("notes.untitled") }).catch((error: unknown) => { tell.failed(error); return null; });
                  if (!made) return null;
                  if (!made.id) { tell.failed(refusal(made)); return null; }
                  setOpen((was) => new Set(was).add(detail.id));
                  return made.id;
                }}
                exists={exists} focus={focus} onError={(message) => tell.say({ text: message })}
                tasks={{
                  listed,
                  put: (ref, words) => {
                    void api.op("todo.add", { title: words.slice(0, 500), source: { kind: "note", ref, label: detail.title } })
                      .then(({ result }) => {
                        const refused = result as { error?: string; code?: string } | null;
                        if (refused?.error) tell.failed(refusal(refused)); else tell.say({ text: t("notes.putInTodo") });
                      }, (error: unknown) => tell.failed(error));
                  },
                }}
                onLink={(target) => {
                  const said = target.split(/[#^]/)[0].trim(), name = said.toLowerCase();
                  // A heading after the `#`: `[[#小标题]]` is this page's own, scrolled to; `[[页#小标题]]` opens there.
                  const part = /^[^#]*#([^#^|]+)/.exec(target)?.[1]?.trim();
                  const there = part ? { heading: part } : undefined;
                  if (!said) {
                    if (part && !editor.current?.reveal(part)) tell.say({ text: t("notes.noHeading", { heading: part }) });
                    return;
                  }
                  const exact = pages.find((one) => one.id.toLowerCase() === name);
                  if (exact) { void (exact.id === detail.id && part ? editor.current?.reveal(part) : openPage(exact.id, there)); return; }
                  const named = pages.filter((one) => one.title.toLowerCase() === name);
                  // Two pages of that name: the one in this page's folder, as the index takes it; else the user picks.
                  const here = named.filter((one) => one.parent === (detail.parent ?? null));
                  if (named.length === 1 || here.length === 1) void openPage((named.length === 1 ? named[0] : here[0]).id, there);
                  else if (named.length > 1) setChoose({ name: said, pages: named });
                  else void newPage(null, undefined, said);
                }} />
              </div>
              {startsHere && <StartPage starters={starters} bring={line!.bring} />}
              </>}
              {(previous || next) && <nav className="nt-steps" aria-label={t("notes.steps")}>
                {previous ? <button type="button" className="nt-step nt-prev" onClick={() => void openPage(previous.id)} aria-label={stepLabel(previous, "previous")} title={stepLabel(previous, "previous")}><Icon name="back" /><span>{previous.title}</span></button> : <span />}
                {next && <button type="button" className="nt-step nt-next" onClick={() => void openPage(next.id)} aria-label={stepLabel(next, "next")} title={stepLabel(next, "next")}><span>{next.title}</span><Icon name="forward" /></button>}
              </nav>}
              {talks && <div className="nt-sec nt-talks" id={TALKS_ID}><h3>{t("notes.talks")}</h3>
                {talks.list.map((one) => (
                  <button type="button" key={one.id} className="nt-link-row nt-talk" aria-current={one.id === talks.current ? "true" : undefined} onClick={() => talks.open(one.id)}>
                    <span className="nt-dia" aria-hidden="true" /><span className="nt-talk-title">{one.title}</span>
                    {one.how !== "asked" && <span className="nt-how" title={t(one.how === "cited" ? "notes.talks.cited" : "notes.talks.wrote")} aria-label={t(one.how === "cited" ? "notes.talks.cited" : "notes.talks.wrote")}><Icon name={one.how === "cited" ? "link" : "write"} /></span>}
                    <span className="nt-ago">{ago(one.updatedAt)}</span>
                  </button>
                ))}
                <button type="button" className="nt-link-row nt-talk nt-talk-new" onClick={talks.fresh}><Icon name="plus" /><span>{t("notes.talks.new")}</span></button>
              </div>}
              {detail.mentions.length > 0 && <div className="nt-sec"><h3>{t("notes.mentions")}</h3>{detail.mentions.map((one) => (
                <button type="button" key={one.id} className="nt-link-row" onClick={() => void openPage(one.id)}><PageGlyph name={one.icon} /><span>{one.title}</span>{one.zirma && <span className="nt-tag">{t("notes.tag")}</span>}</button>
              ))}</div>}
              </div>
            </div>
          )}
        </div>
        {historyOpen && at && (
          <aside className="nt-history" aria-label={t("notes.history")}>
            <div className="nt-history-head"><b>{t("notes.history")}</b><button type="button" className="nt-btn nt-history-md" onClick={() => void showMarkdown()}>{t("notes.markdown")}</button><button type="button" className="nt-ib" onClick={() => setHistoryOpen(false)} aria-label={t("common.close")}><Icon name="close" /></button></div>
            <div className="nt-history-list">
              {history.length ? history.map((entry) => (
                <div key={entry.id} id={`h-${entry.id}`} className="nt-entry" data-undone={entry.undone || undefined} data-sought={entry.id === sought || undefined}>
                  <div className="nt-entry-who"><b>{entry.actor === "alfred" ? t("notes.by.assistant") : t("notes.by.you")}</b><span>{when(entry.at)}{entry.undone ? ` · ${t("notes.undone")}` : ""}</span></div>
                  <p>{historyLine(entry)}</p>
                  {entry.lines.length > 0 && <div className="nt-lines">{entry.lines.map((line, i) => <div key={i} className={`nt-ln nt-ln-${line.k}`}>{line.text}</div>)}</div>}
                  <div className="nt-entry-acts">
                    {entry.conversation && line && <button type="button" className="nt-btn" onClick={() => line.open(entry.conversation!, entry.run ?? undefined)}>{t("notes.history.fromTalk")}</button>}
                    {entry.summary === "tidy" && entry.undoable && <button type="button" className="nt-btn" onClick={() => void showOriginal(entry.id)}>{t("notes.tidy.original")}</button>}
                    {entry.undoable && <button type="button" className="nt-btn" onClick={() => void flip(entry)}>{entry.undone ? t("notes.redo") : t("notes.undo")}</button>}
                  </div>
                </div>
              )) : historyFailed ? <div className="nt-hint"><ReadFailed error={historyFailed} retry={() => setHistoryTries((n) => n + 1)} /></div>
                : <p className="nt-hint">{t("notes.history.none")}</p>}
            </div>
          </aside>
        )}
        {keptNews?.shown && (
          <div className="nt-whisper" role="status">
            <span className="nt-dia" aria-hidden="true" /><span className="nt-whisper-text">{t("notes.kept.updated", { title: keptNews.page.split("/").pop()! })}</span>
            <button type="button" onClick={() => void openPage(keptNews.page)}>{t("notes.kept.look")}</button>
            <button type="button" onClick={() => void undoKept(keptNews)}>{t("notes.undo")}</button>
          </div>
        )}
        {help && page && !page.zirma && <CheatSheet onClose={() => setHelp(false)} />}
      </div>
      {connect.card}
      {deletedOpen && <DeletedCard onClose={() => setDeletedOpen(false)} onOpen={(id) => openNew(id)} />}
      {importing && <ImportCard pages={pages} at={at} onClose={() => setImporting(false)} onNext={(input) => { setImporting(false); void batch.open(input); }} />}
      {batch.list && <BatchCard batch={batch} parentTitle={batch.list.parent ? pages.find((one) => one.id === batch.list!.parent)?.title ?? batch.list.parent : t("notes.import.top")}
        pageTitle={(id) => pages.find((one) => one.id === id)?.title ?? id.split("/").pop()!} />}
      {study.slide && detail && <SlideCard slide={study.slide} page={detail.id} onClose={study.closeSlide} />}
      {sheet && (
        <div className="nt-sheet-back" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSheet(null); }}>
          <div className="nt-sheet" role="dialog" aria-label={sheet.path}>
            <div className="nt-history-head"><code>{sheet.path}</code><button type="button" className="nt-ib" onClick={() => setSheet(null)} aria-label={t("common.close")}><Icon name="close" /></button></div>
            <pre>{sheet.text}</pre>
          </div>
        </div>
      )}
    </section>
  );
}
