/** The notes page (docs/design/notes-two-layers.md v0.2, prototype/notes.html v5): only pages. On the left, Recent,
 * the user's pages as a tree, and the pages the assistant keeps. On the right, one page: its icon, its title (the
 * file name), its words written as they look, the pages under it and the pages that mention it. Every page has a
 * history, and a change in it can be taken back. A file changed elsewhere is never written over: the page asks. */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CoreEvent, Proposal, Run } from "@zirma/protocol";
import type { HistoryEntry, NotePage, NotesSnapshot, PageDetail, Suggestion, TidyStart, TidyState } from "@zirma/module-notes/types";
import { PAGE_ICONS } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { useNotesAddresses } from "./addresses.ts";
import { intlLocale, t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { when } from "../../shell/Nav.tsx";
import { NoteEditor, type EditorHandle, type SaveState } from "./NoteEditor.tsx";
import { PageGlyph } from "./pageIcons.tsx";
import { CheatSheet } from "./CheatSheet.tsx";
import { KeptView } from "./KeptView.tsx";
import { TidyLine, TidyRules, worthTidying, type Pasted } from "./Tidy.tsx";
import { pastedWords } from "../../shell/pasted.ts";
import type { PageLine } from "../../shell/about.ts";
import type { Selected } from "./ask.ts";
import "../../side-tree.css";
import "./notes.css";

/** The key of selected words in the bar under the page: `note:ask:<page>:<from>-<to>`. */
const ASK = "note:ask:";
/** A proposal drawn as a suggestion: its id after this. */
const PROPOSAL = "proposal:";
/** A run that is still going. */
const GOING = new Set<Run["state"]>(["queued", "running", "cancelling"]);

type OpAnswer = { error?: string; code?: string; id?: string; ok?: boolean; reason?: string; entry?: string | null };

/** A notes op, answered with its result alone. */
function useOp(): (name: string, input: unknown) => Promise<OpAnswer> {
  const api = useClient();
  return async (name, input) => ((await api.op(name as never, input)).result ?? {}) as OpAnswer;
}

const byTime = (a: NotePage, b: NotePage) => b.mtime - a.mtime;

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
/** Where the user dragged it among the pages beside it, then by name: pages never placed come after (notes.md 4.5). */
export const byPlace = (a: NotePage, b: NotePage) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.title.localeCompare(b.title);

const DRAG_NOTE = "application/x-zirma-note";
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

function Tree({ pages, under, depth, at, open, marked, onOpen, onToggle, onAdd, drag }: {
  pages: NotePage[]; under: string | null; depth: number; at: string | null; open: ReadonlySet<string>;
  /** Pages with the assistant's suggestions waiting: a small dot. */
  marked?: ReadonlySet<string>;
  onOpen(id: string): void; onToggle(id: string): void; onAdd?(parent: string): void;
  drag?: TreeDrag;
}): ReactNode {
  const here = pages.filter((page) => page.parent === under).sort(byPlace);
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
        <div className="nt-node" style={{ "--d": depth } as React.CSSProperties} data-current={at === page.id || undefined}
          data-drop={dropping} data-held={drag?.held === page.id || undefined} draggable={!!drag}
          onDragStart={drag && ((event) => {
            event.dataTransfer.setData(DRAG_NOTE, page.id);
            event.dataTransfer.effectAllowed = "move";
            drag.start(page.id);
          })}
          onDragOver={drag && ((event) => {
            if (blocked || !event.dataTransfer.types.includes(DRAG_NOTE)) return;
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
          <button type="button" className="nt-node-main" onClick={() => onOpen(page.id)}>
            <PageGlyph name={page.icon} />
            <span className="nt-name">{page.title}</span>
            {marked?.has(page.id) && <span className="nt-dot" aria-label={t("notes.sug.label")} />}
          </button>
          {onAdd && <button type="button" className="nt-add" onClick={() => onAdd(page.id)} aria-label={t("notes.newSub")} title={t("notes.newSub")}><Icon name="plus" /></button>}
        </div>
        {kids && expanded && <div role="group"><Tree pages={pages} under={page.id} depth={depth + 1} at={at} open={open} marked={marked} onOpen={onOpen} onToggle={onToggle} onAdd={onAdd} drag={drag} /></div>}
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

const isField = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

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
  const op = useOp();
  const pages = useMemo(() => snapshot?.pages ?? [], [snapshot]);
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
  const tidy = at ? tidyAll.findLast((one) => one.page === at) ?? null : null;
  const shownTidy = useRef<{ id: string; page: string } | null>(null);
  const renamed = at && shownTidy.current?.page === at ? tidyAll.find((one) => one.id === shownTidy.current!.id && one.page !== at) : undefined;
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
  const [toast, setToast] = useState<{ text: string; undo?: () => void; look?: () => void } | null>(null);
  /** The words to flash in the page being opened (from a source number on one of the assistant's pages). */
  const [flash, setFlash] = useState<{ page: string; words: string } | null>(null);
  const suggestions = useMemo(() => snapshot?.suggestions ?? [], [snapshot]);
  const marked = useMemo(() => new Set(suggestions.map((one) => one.page)), [suggestions]);
  /** The assistant's last change seen here: a newer one is told once, with Look and Undo. */
  const seenKept = useRef<string | null | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [help, setHelp] = useState(false);
  const editor = useRef<EditorHandle>(null);
  const loadedAt = useRef<number>(0);
  /** Pages made here, and those of them touched (anything typed). Made and left untouched, a page is not kept. */
  const made = useRef(new Set<string>());
  const touched = useRef(new Set<string>());
  const [choose, setChoose] = useState<{ name: string; pages: NotePage[] } | null>(null);
  /** Pages something was pasted into while they were empty: each may be tidied, until the user says no. */
  const [offers, setOffers] = useState<Record<string, Pasted>>({});
  const offered = useRef(new Map<string, Pasted>());
  /** The page whose tidying was just asked for (and the tidying, once the home node has answered), until the page
   * list from the home node carries it. */
  const [starting, setStarting] = useState<{ page: string; id: string | null } | null>(null);
  /** A line the page says once instead of tidying (the web is off for a page that is only an address). */
  const [tidyNote, setTidyNote] = useState<{ page: string; text: string } | null>(null);
  /** The page the assistant just made from what was said in the bar, and whether pasted words went with it. */
  const [madeFor, setMadeFor] = useState<{ page: string; pasted: boolean } | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  /** Words pasted onto Recent, for the page made for them. */
  const pending = useRef<{ page: string; text: string } | null>(null);
  /** What leaving the open page closes: the line a finished tidying left there. */
  const leaving = useRef<TidyState | null>(null);

  const page = at ? pages.find((one) => one.id === at) ?? null : null;
  // A drop shows its order at once; the page list from the home node takes over once it has it.
  const [placed, setPlaced] = useState<{ parent: string | null; ids: string[] } | null>(null);
  useEffect(() => {
    if (placed && placed.ids.every((id, rank) => pages.find((one) => one.id === id)?.rank === rank)) setPlaced(null);
  }, [pages, placed]);
  const yours = pages.filter((one) => !one.zirma)
    .map((one) => (placed && one.parent === placed.parent && placed.ids.includes(one.id) ? { ...one, rank: placed.ids.indexOf(one.id) } : one));
  const kept = pages.filter((one) => one.zirma);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const kept = snapshot?.kept;
    if (!snapshot) return;
    if (seenKept.current === undefined) { seenKept.current = kept?.entry ?? null; return; }
    if (!kept || kept.entry === seenKept.current) return;
    seenKept.current = kept.entry;
    // Only a change of the last few minutes: an old one is in the page's history.
    if (Date.now() - Date.parse(kept.at) > 5 * 60_000) return;
    const name = kept.page.split("/").pop()!;
    setToast({
      text: t("notes.kept.updated", { title: name }),
      look: () => void openPage(kept.page),
      undo: async () => {
        const answer = await op("note.undo", { entry: kept.entry });
        if (answer.ok === false) setToast({ text: t(UNDO_WHY[answer.reason ?? "changed"] ?? "notes.undo.changed") });
        else if (at === kept.page) await reload(kept.page).catch(() => {});
      },
    });
  }, [snapshot?.kept?.entry]);

  // The page's words, read when it opens.
  useEffect(() => {
    setDetail(null);
    setSave({ kind: "saved" });
    setMenu(null);
    if (!at) return;
    let live = true;
    api.query<PageDetail & { error?: string }>("note.page", { id: at }).then((found) => {
      if (!live || found.error) return;
      setDetail(found);
      setTitle(found.title);
      loadedAt.current = found.mtime;
    }).catch(() => {});
    // The way to this page is open in the tree.
    setOpen((was) => {
      const next = new Set(was);
      for (let up = at.includes("/") ? at.slice(0, at.lastIndexOf("/")) : null; up; up = up.includes("/") ? up.slice(0, up.lastIndexOf("/")) : null) next.add(up);
      return next;
    });
    return () => {
      live = false;
      // Leaving a page made here and never touched: it is not kept (the home node checks it is as it was made).
      if (made.current.delete(at) && !touched.current.has(at)) void op("note.discard", { id: at });
      // The line a finished tidying left here goes with the page.
      if (leaving.current?.page === at) void op("note.tidy_close", { id: leaving.current.id });
      setTidyNote(null);
      setMadeFor((was) => (was?.page === at ? null : was));
    };
  }, [at]);
  // After the cleanup above has run for the page that was left.
  useEffect(() => {
    leaving.current = tidy && (tidy.state === "done" || tidy.state === "failed") ? tidy : null;
    if (tidy) shownTidy.current = { id: tidy.id, page: tidy.page };
    else if (shownTidy.current?.page !== at) shownTidy.current = null;
  });
  // The page was given its name by the tidying: the window goes with it.
  useEffect(() => {
    if (renamed) openNew(renamed.page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renamed?.page]);
  // The home node has it: the line now comes from there. A page that was tidied is not offered again.
  useEffect(() => {
    if (starting?.id && tidyAll.some((one) => one.id === starting.id)) setStarting(null);
    const over = tidyAll.filter((one) => (one.state === "done" || one.state === "held") && offers[one.page]);
    if (over.length) setOffers((was) => Object.fromEntries(Object.entries(was).filter(([page]) => !over.some((one) => one.page === page))));
  }, [tidyAll, starting, offers]);
  // A tidying that was stopped at once never shows up: the line does not wait for it for ever.
  useEffect(() => {
    if (!starting) return;
    const timer = window.setTimeout(() => setStarting(null), 8000);
    return () => window.clearTimeout(timer);
  }, [starting]);

  // Pasting onto Recent, with the cursor nowhere: a new page at the top, with the words in it.
  useEffect(() => {
    if (at) return;
    const onPaste = (event: ClipboardEvent) => {
      if (isField(event.target) || event.clipboardData?.files.length) return;
      const text = event.clipboardData?.getData("text/plain")?.trim();
      if (!text) return;
      event.preventDefault();
      void pasteNew(text);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);

  // A page the assistant made from what was said in the bar under this page: opened, unless words are being written
  // in another page right now (then it is only told).
  const seenMade = useRef<Set<string> | null>(null);
  useEffect(() => {
    const asked = (runs ?? []).filter((run) => run.context?.view === "note.list");
    const events = asked.flatMap((run) => (receipts?.[run.id] ?? []).filter((event) => event.kind === "note.created" && event.actor === "alfred").map((event) => ({ event, run })));
    if (!seenMade.current) { seenMade.current = new Set(events.map((one) => one.event.id)); return; }
    // Only what was made just now: an older turn read in later (a conversation scrolled back) opens nothing.
    const fresh = events.filter((one) => !seenMade.current!.has(one.event.id) && Date.now() - Date.parse(one.event.at) < 60_000);
    for (const one of events) seenMade.current.add(one.event.id);
    const last = fresh.at(-1);
    const id = last ? String(last.event.payload.page ?? "") : "";
    if (!last || !id) return;
    setMadeFor({ page: id, pasted: pastedWords.waiting() });
    if (document.activeElement?.closest(".nt-doc")) setToast({ text: t("notes.tidy.madeToast", { title: id.split("/").pop()! }), look: () => void openPage(id) });
    else openNew(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runs, receipts]);

  // Changed elsewhere (another app, an undo): taken in while nothing here is waiting to be saved.
  useEffect(() => {
    if (!at || !page || !detail || page.mtime <= loadedAt.current) return;
    loadedAt.current = page.mtime;
    api.query<PageDetail>("note.page", { id: at }).then((found) => {
      if (found.fp === editor.current?.fp() || editor.current?.dirty()) return;
      editor.current?.load(found.text, found.fp);
      setDetail(found);
    }).catch(() => {});
  }, [page?.mtime, at, detail]);

  // A suggestion made on the open page after it was read (a tidying suggests where the page belongs once it has
  // written it): the page's suggestions are read again.
  const waiting = suggestions.filter((one) => one.page === at).map((one) => one.id).sort().join(",");
  useEffect(() => {
    if (!at || detail?.id !== at || (detail.suggestions ?? []).map((one) => one.id).sort().join(",") === waiting) return;
    api.query<PageDetail>("note.page", { id: at }).then((found) => setDetail((was) => (was && was.id === found.id ? { ...was, suggestions: found.suggestions } : was))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, at, detail?.id]);

  const refreshHistory = () => { if (at) api.query<HistoryEntry[]>("note.history", { id: at }).then(setHistory).catch(() => {}); };
  useEffect(() => { if (historyOpen) refreshHistory(); }, [historyOpen, at, page?.mtime]);

  /** Opens a page this window has just made or moved, which the page list may not have yet. */
  const openNew = (id: string) => {
    known.current.set(id, Date.now());
    go("note.list", id);
  };

  const openPage = async (id: string | null, words?: string) => {
    await editor.current?.flush();
    setFlash(id && words ? { page: id, words } : null);
    setDrawer(false);
    setHistoryOpen(false);
    if (id) go("note.list", id); else go("note.list");
  };

  const reload = async (id: string) => {
    const found = await api.query<PageDetail>("note.page", { id });
    editor.current?.load(found.text, found.fp);
    setDetail(found);
    loadedAt.current = found.mtime;
  };

  const madeHere = made;
  const newPage = async (parent: string | null, text?: string, name?: string) => {
    await editor.current?.flush();
    const made = await op("note.create", { parent, title: name ?? t("notes.untitled") });
    if (!made.id) { setToast({ text: made.error ?? t("notes.failed") }); return; }
    if (!text) madeHere.current.add(made.id);
    if (text) {
      const found = await api.query<PageDetail>("note.page", { id: made.id });
      await notes.save({ library: found.library, id: made.id, base: found.fp, text });
    }
    if (parent) setOpen((was) => new Set(was).add(parent));
    openNew(made.id);
  };

  /** Words pasted onto Recent: a new page for them, which pastes them in as it opens (NoteEditor `paste`). */
  const pasteNew = async (text: string) => {
    const made = await op("note.create", { parent: null, title: t("notes.untitled") });
    if (!made.id) { setToast({ text: made.error ?? t("notes.failed") }); return; }
    touched.current.add(made.id);
    pending.current = { page: made.id, text };
    openNew(made.id);
  };

  const offer = (id: string, pasted: Pasted | null) => {
    if (pasted) offered.current.set(id, pasted);
    setOffers((was) => { const next = { ...was }; if (pasted) next[id] = pasted; else delete next[id]; return next; });
  };

  /** "Tidy into a note": the page as it is saved now goes to the model (the home node starts it, with a permit for
   * exactly this version). */
  const tidyNow = async () => {
    if (!detail || starting) return;
    const id = detail.id;
    await editor.current?.flush();
    const fp = editor.current?.fp() ?? detail.fp;
    if (!fp) return;
    setStarting({ page: id, id: null });
    setTidyNote(null);
    const answer = await notes.tidy({ library: detail.library, id, fp });
    if (answer?.ok) {
      // Known by its id from here on: finished quickly, it may come back already under the page's new name.
      shownTidy.current = { id: answer.id, page: id };
      setStarting({ page: id, id: answer.id });
      return;
    }
    setStarting(null);
    if (answer?.reason === "web_off") { offer(id, null); setTidyNote({ page: id, text: t("notes.tidy.webOff") }); }
    else setToast({ text: t(answer?.reason === "changed" ? "notes.tidy.changed" : answer ? "notes.failed" : "notes.offline") });
  };

  /** Stop: the permit goes first, so nothing can be written from this moment; then the run is told to end. */
  const stopTidy = async (state: TidyState) => {
    await op("note.tidy_close", { id: state.id });
    if (state.run) await api.cancel(state.run).catch(() => {});
  };

  const showOriginal = async (entry: string) => {
    const found = await api.query<{ text?: string; error?: string }>("note.original", { entry }).catch(() => null);
    if (found?.text !== undefined) setSheet({ path: t("notes.tidy.original"), text: found.text });
    else setToast({ text: t("notes.tidy.noOriginal") });
  };

  /** Takes a tidying back, or puts in one that was held: the page may have another name afterwards. */
  const settleTidy = async (name: "note.tidy_undo" | "note.tidy_apply", state: TidyState) => {
    if (!detail) return;
    await editor.current?.flush();
    const answer = await op(name, { id: state.id });
    if (answer.ok === false || !answer.id) { setToast({ text: t(UNDO_WHY[answer.reason ?? "changed"] ?? "notes.undo.changed") }); return; }
    // Taken back, the page is what was pasted again, and can be tidied again.
    const was = offered.current.get(detail.id);
    if (name === "note.tidy_undo" && was) { offered.current.set(answer.id, was); offer(answer.id, was); }
    if (answer.id !== detail.id) openNew(answer.id);
    else await reload(detail.id).catch(() => {});
    refreshHistory();
  };

  /** Takes back the page the assistant made from what was said in the bar; pasted words go back to the bar. */
  const unmake = async () => {
    if (!detail) return;
    const id = detail.id;
    const entries = await api.query<HistoryEntry[]>("note.history", { id });
    const entry = entries.find((one) => one.kind === "create" && one.actor === "alfred" && !one.undone);
    const answer = entry ? await op("note.undo", { entry: entry.id }) : { ok: false, reason: "changed" };
    if (answer.ok === false) { setToast({ text: t(UNDO_WHY[answer.reason ?? "changed"] ?? "notes.undo.changed") }); return; }
    setMadeFor(null);
    go("note.list");
    setToast({ text: t(pastedWords.giveBack() ? "notes.tidy.unmadeBack" : "notes.tidy.unmade") });
  };

  const rename = async () => {
    if (!detail || !page || page.zirma) return;
    const next = title.trim();
    if (!next || next === detail.title) { setTitle(detail.title); return; }
    await editor.current?.flush();
    const moved = await op("note.move", { id: detail.id, title: next });
    if (!moved.id) { setTitle(detail.title); setToast({ text: moved.code === "exists" ? t("notes.renameExists") : moved.error ?? t("notes.failed") }); return; }
    // A file name cannot hold some characters: say so when the title had any, instead of changing it quietly.
    const became = moved.id.split("/").pop()!;
    if (became !== next) { setTitle(became); setToast({ text: t("notes.titleCleaned", { title: became }) }); }
    openNew(moved.id);
  };

  const setIcon = async (icon: string | null) => {
    if (!detail) return;
    setMenu(null);
    await editor.current?.flush();
    await op("note.icon", { id: detail.id, icon });
    await reload(detail.id);
  };

  const remove = async () => {
    if (!detail) return;
    setMenu(null);
    await editor.current?.flush();
    const id = detail.id, name = detail.title;
    const done = await op("note.delete", { id });
    if (done.error) { setToast({ text: done.error }); return; }
    go("note.list");
    setToast({
      text: t("notes.deleted", { title: name }),
      undo: async () => {
        const entries = await api.query<HistoryEntry[]>("note.history", { id });
        const entry = entries.find((one) => one.kind === "delete" && !one.undone);
        if (entry) await op("note.undo", { entry: entry.id });
        openNew(id);
      },
    });
  };

  const flip = async (entry: HistoryEntry) => {
    if (!detail) return;
    await editor.current?.flush();
    const answer = await op("note.undo", { entry: entry.id, redo: entry.undone });
    if (answer.ok === false) setToast({ text: t(UNDO_WHY[answer.reason ?? "changed"] ?? "notes.undo.changed") });
    if (entry.kind === "rename" && answer.ok) { openNew((entry.undone ? entry.extra.to : entry.extra.from) ?? detail.id); return; }
    if (entry.kind === "create" && answer.ok && !entry.undone) { go("note.list"); return; }
    await reload(detail.id).catch(() => {});
    refreshHistory();
  };

  /** Moves the page (with the pages under it) under another page, or to the top. Links that would lose it follow. */
  const move = async (parent: string | null) => {
    if (!detail) return;
    setMenu(null);
    await editor.current?.flush();
    const moved = await op("note.move", { id: detail.id, parent });
    if (!moved.id) { setToast({ text: moved.code === "exists" ? t("notes.renameExists") : moved.error ?? t("notes.failed") }); return; }
    setToast({ text: parent ? t("notes.moved", { to: parent.split("/").pop()! }) : t("notes.movedTop") });
    if (parent) setOpen((was) => new Set(was).add(parent));
    openNew(moved.id);
  };

  const showMarkdown = async () => {
    if (!detail) return;
    setMenu(null);
    await editor.current?.flush();
    const found = await api.query<PageDetail>("note.page", { id: detail.id });
    setSheet({ path: `${snapshot?.library.root ?? ""}/${detail.id}.md`, text: found.text });
  };

  // Asking about selected words (notes-zirma.md 2.4): they go to the bar under the page with their source, and the
  // question carries them as its `selection`, so what comes of it shows here (a change is a suggestion where the
  // words are) and the answer card stays down while it works. The words stay marked until then.
  const [askedRun, setAskedRun] = useState<{ page: string; run: string | null; at: number } | null>(null);
  const askSelected = (picked: Selected) => {
    if (!line || !detail || detail.zirma) return;
    const id = detail.id, name = detail.title;
    const about = (title: string) => t(picked.lines === 1 ? "notes.ask.about.one" : "notes.ask.about", { title, n: picked.lines });
    line.attach({
      key: `${ASK}${id}:${picked.from}-${picked.to}`,
      label: about(name.length > 18 ? `${name.slice(0, 17)}…` : name),
      placeholder: t("notes.ask.placeholder"),
      chips: [t("notes.ask.chip.short"), t("notes.ask.chip.explain"), t("notes.ask.chip.translate")],
      send: async (words) => {
        // The page as it is now: what was typed is saved before the question goes, so what Zirma reads is what is shown.
        await editor.current?.flush();
        setAskedRun({ page: id, run: null, at: Date.now() });
        try {
          const run = await line.ask(words, { id, title: about(name).slice(0, 200), text: picked.text });
          setAskedRun({ page: id, run, at: Date.now() });
        } catch (reason) { setAskedRun(null); throw reason; }
      },
    });
  };
  const followed = askedRun && detail && askedRun.page === detail.id
    ? (askedRun.run ? (runs ?? []).find((run) => run.id === askedRun.run) : undefined) : undefined;
  const askingHere = !!detail && (
    !!line?.about?.startsWith(`${ASK}${detail.id}:`)
    || (askedRun?.page === detail.id && (followed ? GOING.has(followed.state) : Date.now() - askedRun.at < 15_000))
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

  /** The user's yes or no to one of the assistant's suggestions. A yes can be taken back from the toast. */
  const decide = async (suggestion: Suggestion, accept: boolean) => {
    await editor.current?.flush();
    if (suggestion.id.startsWith(PROPOSAL)) {
      const id = suggestion.id.slice(PROPOSAL.length).split("#")[0];
      try {
        const { proposal } = await (accept ? api.accept(id) : api.decline(id));
        if (accept) setToast({ text: t(proposal.outcome?.error ? "notes.sug.stale" : "notes.sug.done") });
      } catch { setToast({ text: t("notes.sug.stale") }); }
      if (detail) await reload(detail.id).catch(() => {});
      return;
    }
    const answer = await op("note.suggestion", { id: suggestion.id, accept });
    if (answer.ok === false) setToast({ text: t("notes.sug.stale") });
    else if (accept) setToast({ text: t("notes.sug.done"), ...(answer.entry ? { undo: async () => { await op("note.undo", { entry: answer.entry }); if (detail) await reload(answer.id ?? detail.id).catch(() => {}); } } : {}) });
    if (answer.ok && accept && suggestion.kind === "move" && answer.id && answer.id !== detail?.id) { openNew(answer.id); return; }
    if (detail) await reload(detail.id).catch(() => {});
  };

  const rejectLine = async (index: number, words: string) => {
    if (!detail) return;
    const answer = await op("note.reject", { id: detail.id, index, words });
    if (answer.ok === false) setToast({ text: t("notes.undo.changed") });
    else setToast({ text: t("notes.kept.removed"), ...(answer.entry ? { undo: async () => { await op("note.undo", { entry: answer.entry }); await reload(detail.id).catch(() => {}); } } : {}) });
    await reload(detail.id).catch(() => {});
  };

  const adopt = async () => {
    if (!detail) return;
    setMenu(null);
    const answer = await op("note.adopt", { id: detail.id });
    if (!answer.id) { setToast({ text: answer.error ?? t("notes.failed") }); return; }
    setToast({ text: t("notes.kept.adopted", { title: detail.title }), ...(answer.entry ? { undo: async () => { await op("note.undo", { entry: answer.entry }); openNew(detail.id); } } : {}) });
    openNew(answer.id);
  };

  const giveBack = async () => {
    if (!detail) return;
    const answer = await op("note.return", { id: detail.id });
    if (answer.ok === false) { setToast({ text: answer.error ?? t("notes.failed") }); return; }
    setToast({ text: t("notes.kept.returned") });
    if (answer.id) await reload(detail.id).catch(() => {}); else go("note.list");
  };

  const toggle = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });

  // Dragging in the tree (notes.md 4.5): a page dropped on another's top or bottom edge goes before or after it, on its
  // middle inside it. Under another parent it moves (its file and the pages under it, links following), then takes
  // its place there.
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<TreeDrag["over"]>(null);
  const dropPage = async () => {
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
      if (!moved.id) { setToast({ text: moved.code === "exists" ? t("notes.renameExists") : moved.error ?? t("notes.failed") }); return; }
      now = moved.id;
      setToast({ text: parent ? t("notes.moved", { to: parent.split("/").pop()! }) : t("notes.movedTop") });
      if (opened) openNew(now + at!.slice(id.length));
    }
    if (target.where === "inside") { setOpen((was) => new Set(was).add(onto.id)); return; }
    siblings.splice(siblings.indexOf(onto.id) + (target.where === "after" ? 1 : 0), 0, now);
    setPlaced({ parent, ids: siblings });
    const answer = await op("note.order", { parent, ids: siblings });
    if (answer.error) { setPlaced(null); setToast({ text: answer.error }); }
  };
  const drag: TreeDrag = {
    held, over,
    start: setHeld,
    hover: setOver,
    drop: () => void dropPage(),
    end: () => { setHeld(null); setOver(null); },
  };
  const tree = (
    <div className="nt-side-scroll" role="tree">
          <div className="nt-node" data-current={!at || undefined}>
            <span className="nt-tw-space" />
            <button type="button" className="nt-node-main" onClick={() => void openPage(null)}><Icon name="clock" /><span className="nt-name">{t("notes.recent")}</span></button>
          </div>
          <div className="nt-label">{t("notes.yours")}</div>
          {yours.length ? <Tree pages={yours} under={null} depth={0} at={at} open={open} marked={marked} onOpen={(id) => void openPage(id)} onToggle={toggle} onAdd={(parent) => void newPage(parent)} drag={drag} />
            : <p className="nt-hint">{t("notes.empty")}</p>}
          <div className="nt-label"><Icon name="zirma" />{t("notes.zirma")}</div>
          {kept.length ? <Tree pages={kept} under={null} depth={0} at={at} open={open} marked={marked} onOpen={(id) => void openPage(id)} onToggle={toggle} />
            : <p className="nt-hint">{t("notes.zirma.empty")}</p>}
        </div>
  );
  // The one line about tidying at the top of the open page. What the home node knows comes first; then what this
  // window knows (a page the assistant just made, something just pasted).
  const tidyLine = !detail || detail.id !== at ? null
    : tidy?.state === "running" || (starting?.page === at && !renamed) ? <TidyLine kind="running" onStop={() => { if (tidy) void stopTidy(tidy); else if (starting?.id) void op("note.tidy_close", { id: starting.id }).then(() => setStarting(null)); }} />
    : tidy?.state === "done" ? <TidyLine kind="done" state={tidy} onOriginal={() => { if (tidy.entry) void showOriginal(tidy.entry); }} onUndo={() => void settleTidy("note.tidy_undo", tidy)} onClose={() => void op("note.tidy_close", { id: tidy.id })} />
    : tidy?.state === "held" ? <TidyLine kind="held" onDecline={() => void op("note.tidy_close", { id: tidy.id })} onApply={() => void settleTidy("note.tidy_apply", tidy)}
        onLook={() => void api.query<{ text?: string }>("note.held", { id: tidy.id }).then((found) => { if (found.text !== undefined) setSheet({ path: t("notes.tidy.heldTitle"), text: found.text }); }).catch(() => {})} />
    : tidy?.state === "failed" ? <TidyLine kind="failed" onAgain={() => void tidyNow()} onClose={() => void op("note.tidy_close", { id: tidy.id })} />
    : tidyNote?.page === at ? <TidyLine kind="note" text={tidyNote.text} onClose={() => setTidyNote(null)} />
    : madeFor?.page === at ? <TidyLine kind="made" pasted={madeFor.pasted} onUndo={() => void unmake()} onClose={() => setMadeFor(null)} />
    : offers[at] ? <TidyLine kind="offer" pasted={offers[at]} first={!snapshot?.tidied} busy={!!starting} onTidy={() => void tidyNow()} onSkip={() => offer(at, null)} onRules={() => setRulesOpen(true)} />
    : null;
  // Up top, only the pages above this one: the page's own name is its title just below.
  const crumbs = at ? at.split("/").slice(0, -1) : [];
  // The page above this one (the assistant's own folder is not a page).
  const above = at && at.includes("/") && at.slice(0, at.lastIndexOf("/")) !== "zirma_notes" ? at.slice(0, at.lastIndexOf("/")) : null;
  const backLabel = above ? t("notes.back", { to: above.split("/").pop()! }) : t("notes.backRecent");
  const kids = page ? pages.filter((one) => one.parent === page.id).sort(byPlace) : [];

  return (
    <section className="notes" aria-label={t("page.notes")} data-drawer={drawer || undefined} data-side={side ? "app" : undefined}>
      {!side && (
        <nav className="nt-side" aria-label={t("notes.pages")}>
          <div className="nt-side-head">
            <b>{t("page.notes")}</b>
            <button type="button" className="nt-ib" onClick={() => void newPage(null)} aria-label={t("notes.new")} title={t("notes.new")}><Icon name="plus" /></button>
          </div>
          {tree}
        </nav>
      )}
      {side && createPortal(
        <nav className="nt-side nt-in-app" aria-label={t("notes.pages")}>
          <div className="nt-node nt-new-row"><span className="nt-tw-space" /><button type="button" className="nt-node-main" onClick={() => void newPage(null)}><Icon name="plus" /><span className="nt-name">{t("notes.new")}</span></button></div>
          {tree}
        </nav>,
        side,
      )}
      <button type="button" className="nt-scrim" aria-label={t("common.close")} onClick={() => setDrawer(false)} />
      <div className="nt-main">
        {/* The bar over the page spans the page's column, so its buttons sit at the words' right edge, not the window's. */}
        <div className="nt-top"><div className="nt-top-in">
          {!side && <button type="button" className="nt-ib nt-only-narrow" onClick={() => setDrawer(true)} aria-label={t("notes.pages")}><Icon name="rail" /></button>}
          {/* One step up: the page this one is in, or Recent from a page at the top. */}
          {at && <button type="button" className="nt-ib nt-back" onClick={() => void openPage(above)} aria-label={backLabel} title={backLabel}><Icon name="back" /></button>}
          <div className="nt-crumbs">
            {crumbs.map((part, i) => {
              const id = crumbs.slice(0, i + 1).join("/");
              const one = pages.find((p) => p.id === id);
              return <span key={id} className="nt-crumb">{i > 0 && <span className="nt-sl">/</span>}<button type="button" onClick={() => void openPage(id)}><PageGlyph name={one?.icon} size={14} /><span>{part === "zirma_notes" ? t("notes.zirma") : part}</span></button></span>;
            })}
          </div>
          {at && <span className="nt-status" aria-live="polite">{save.kind === "saving" ? t("notes.saving") : ""}</span>}
          {at && <button type="button" className="nt-ib" onClick={() => setHistoryOpen((was) => !was)} aria-label={t("notes.history")} title={t("notes.history")} aria-pressed={historyOpen}><Icon name="history" /></button>}
          {at && <div className="nt-menu-wrap">
            <button type="button" className="nt-ib" onClick={() => setMenu(menu === "more" ? null : "more")} aria-label={t("notes.more")} aria-expanded={menu === "more"}><Icon name="more" /></button>
            {menu === "more" && <div className="nt-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => void showMarkdown()}>{t("notes.markdown")}</button>
              {page && !page.zirma && <button type="button" role="menuitem" className="nt-help-item" onClick={() => { setMenu(null); setHelp(true); }}>{t("notes.help.open")}</button>}
              {page && !page.zirma && <button type="button" role="menuitem" onClick={() => { setMenu(null); void newPage(page.id); }}>{t("notes.newSub")}</button>}
              {page && !page.zirma && page.file && <button type="button" role="menuitem" onClick={() => setMenu("icon")}>{detail?.icon ? t("notes.icon.change") : t("notes.icon.add")}</button>}
              {page && !page.zirma && <button type="button" role="menuitem" onClick={() => { setMoveFilter(""); setMenu("move"); }}>{t("notes.moveTo")}</button>}
              {onThisMac && <button type="button" role="menuitem" onClick={() => { setMenu(null); void notes.reveal(at ?? undefined); }}>{t("notes.reveal")}</button>}
              {page?.zirma && page.file && <button type="button" role="menuitem" onClick={() => void adopt()}>{t("notes.kept.adopt")}</button>}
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
              </div>
              {suggestions.length > 0 && (
                <button type="button" className="nt-sug-count" onClick={() => void openPage(suggestions[0].page)}>
                  <span className="nt-dot" />{t("notes.sug.count", { n: suggestions.length })}
                </button>
              )}
              {snapshot?.compile?.running && <p className="nt-hint nt-running"><Icon name="zirma" />{t("notes.kept.running")}</p>}
              {/* One line a page, grouped by day: the page it is in before its name (the tree keeps the shape). */}
              {pages.length ? <div className="nt-recent">{DAYS.map((day) => {
                const rows = [...pages].filter((one) => one.file).sort(byTime).map((one) => ({ one, ...dayOf(one.mtime) })).filter((row) => row.day === day);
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
              })}</div> : <div className="nt-empty"><p>{t("notes.empty")}</p><button type="button" className="nt-btn nt-pri" onClick={() => void newPage(null)}><Icon name="plus" />{t("notes.new")}</button></div>}
            </div>
          )}
          {/* Only the open page's own words: for the moment between choosing another page and its words being read, the
              page before is not shown under the new page's path. */}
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
                    : <input className="nt-title" value={title} aria-label={t("notes.title")} placeholder={t("notes.untitled")} maxLength={120}
                      onChange={(event) => { touched.current.add(detail.id); setTitle(event.target.value); }} onBlur={() => void rename()}
                      onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); (event.target as HTMLInputElement).blur(); } }} />}
                </div>
                {detail.zirma && !detail.kept && <p className="nt-meta"><Icon name="zirma" />{t("notes.readonly")}</p>}
                {kids.length > 0 && <div className="nt-kids" role="group" aria-label={t("notes.subpages")}>{kids.map((one) => (
                  <button type="button" key={one.id} className="nt-kid" onClick={() => void openPage(one.id)}><PageGlyph name={one.icon} size={15} /><span>{one.title}</span></button>
                ))}</div>}
              </div>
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
              {save.kind === "offline" && <p className="nt-banner">{t("notes.offline")}</p>}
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
              ) : <NoteEditor key={`${detail.library}:${detail.id}`} detail={detail} readOnly={detail.zirma} handle={editor} onState={setSave}
                flash={flash?.page === detail.id ? flash.words : null}
                suggestions={detail.zirma ? undefined : edits}
                onDecide={(one, accept) => void decide(one, accept)}
                onEdit={() => touched.current.add(detail.id)}
                paste={pending.current?.page === detail.id ? pending.current.text : null}
                onPasted={(text) => { pending.current = null; offer(detail.id, worthTidying(text)); }}
                onAsk={line ? askSelected : undefined} onAskPage={line ? () => line.focus() : undefined} asked={askingHere}
                onSubpage={async () => {
                  const made = await op("note.create", { parent: detail.id, title: t("notes.untitled") });
                  if (!made.id) { setToast({ text: made.error ?? t("notes.failed") }); return null; }
                  setOpen((was) => new Set(was).add(detail.id));
                  return made.id;
                }}
                exists={exists} focus={focus} onError={(message) => setToast({ text: message })}
                tasks={{
                  listed,
                  put: (ref, words) => {
                    void api.op("todo.add", { title: words.slice(0, 500), source: { kind: "note", ref, label: detail.title } })
                      .then(() => setToast({ text: t("notes.putInTodo") }), (error: Error) => setToast({ text: error.message }));
                  },
                }}
                onLink={(target) => {
                  const said = target.split(/[#^]/)[0].trim(), name = said.toLowerCase();
                  const exact = pages.find((one) => one.id.toLowerCase() === name);
                  if (exact) { void openPage(exact.id); return; }
                  const named = pages.filter((one) => one.title.toLowerCase() === name);
                  // Two pages of that name: the one in this page's folder, as the index takes it; else the user picks.
                  const here = named.filter((one) => one.parent === (detail.parent ?? null));
                  if (named.length === 1 || here.length === 1) void openPage((named.length === 1 ? named[0] : here[0]).id);
                  else if (named.length > 1) setChoose({ name: said, pages: named });
                  else void newPage(null, undefined, said);
                }} />}
              {detail.mentions.length > 0 && <div className="nt-sec"><h3>{t("notes.mentions")}</h3>{detail.mentions.map((one) => (
                <button type="button" key={one.id} className="nt-link-row" onClick={() => void openPage(one.id)}><PageGlyph name={one.icon} /><span>{one.title}</span>{one.zirma && <span className="nt-tag">{t("notes.tag")}</span>}</button>
              ))}</div>}
            </div>
          )}
        </div>
        {historyOpen && at && (
          <aside className="nt-history" aria-label={t("notes.history")}>
            <div className="nt-history-head"><b>{t("notes.history")}</b><button type="button" className="nt-ib" onClick={() => setHistoryOpen(false)} aria-label={t("common.close")}><Icon name="close" /></button></div>
            <div className="nt-history-list">
              {history.length ? history.map((entry) => (
                <div key={entry.id} className="nt-entry" data-undone={entry.undone || undefined}>
                  <div className="nt-entry-who"><b>{entry.actor === "alfred" ? t("notes.by.assistant") : t("notes.by.you")}</b><span>{when(entry.at)}{entry.undone ? ` · ${t("notes.undone")}` : ""}</span></div>
                  <p>{historyLine(entry)}</p>
                  {entry.lines.length > 0 && <div className="nt-lines">{entry.lines.map((line, i) => <div key={i} className={`nt-ln nt-ln-${line.k}`}>{line.text}</div>)}</div>}
                  <div className="nt-entry-acts">
                    {entry.summary === "tidy" && entry.undoable && <button type="button" className="nt-btn" onClick={() => void showOriginal(entry.id)}>{t("notes.tidy.original")}</button>}
                    {entry.undoable && <button type="button" className="nt-btn" onClick={() => void flip(entry)}>{entry.undone ? t("notes.redo") : t("notes.undo")}</button>}
                  </div>
                </div>
              )) : <p className="nt-hint">{t("notes.history.none")}</p>}
            </div>
          </aside>
        )}
        {/* How to write, from a quiet corner of a page you can write in. */}
        {page && !page.zirma && <button type="button" className="nt-help-btn" onClick={() => setHelp((was) => !was)} aria-expanded={help} aria-label={t("notes.help.open")} title={t("notes.help.open")}>?</button>}
        {help && page && !page.zirma && <CheatSheet onClose={() => setHelp(false)} />}
        {toast && (
          <div className="nt-toast" role="status">
            <span>{toast.text}</span>
            {toast.look && <button type="button" onClick={() => { const look = toast.look!; setToast(null); look(); }}>{t("notes.kept.look")}</button>}
            {toast.undo && <button type="button" onClick={() => { const undo = toast.undo!; setToast(null); undo(); }}>{t("notes.undo")}</button>}
          </div>
        )}
      </div>
      {rulesOpen && (
        <div className="nt-sheet-back" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRulesOpen(false); }}>
          <div className="nt-sheet" role="dialog" aria-label={t("notes.rules.title")}>
            <div className="nt-history-head"><b>{t("notes.rules.title")}</b><button type="button" className="nt-ib" onClick={() => setRulesOpen(false)} aria-label={t("common.close")}><Icon name="close" /></button></div>
            <TidyRules id="notes-rules-here" />
          </div>
        </div>
      )}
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
