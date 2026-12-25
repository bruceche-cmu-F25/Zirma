/** The page open in the notes: which one the address names, its words as the home node has them and as this window
 * holds them (docs/design/reads.md §3.3), its history, and the way from it to another page. Everything done to the
 * open page works with this. */
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import type { NotePage, NotesSnapshot, PageDetail } from "@zirma/module-notes/types";
import { query } from "../../reads.ts";
import { useRead } from "../../useRead.ts";
import { usePageHistory, type PageHistory } from "./History.tsx";
import type { EditorHandle } from "./NoteEditor.tsx";
import type { PageMoves } from "./usePageMoves.ts";
import type { SaveState } from "./usePageSave.ts";

/** Words to bring into view in a page as it opens: some of its words, or one of its headings. */
export type Flash = { page: string; words: string | { heading: string } };

export interface OpenPage {
  /** The open page, or null on Recent. */
  at: string | null;
  /** Its words and what is around them, once read. A page that was open stays here when it vanishes from the library. */
  detail: PageDetail | null;
  title: string;
  setTitle(title: string): void;
  save: SaveState;
  /** The editor says how saving goes. */
  onSave(next: SaveState): void;
  editor: RefObject<EditorHandle | null>;
  /** Why the page could not be read, while it has not been; and the way to read it again. */
  readFailed: unknown;
  readAgain(): Promise<boolean>;
  /** The open page is no longer in the list of pages (deleted or renamed elsewhere). */
  unlisted: boolean;
  /** The open page is still a page (it has pages under it), but its file is gone. */
  fileGone: boolean;
  /** Saves the editor's words now. False when they could not be saved, or the editor is no longer the same one: a blur
   * and the action that follows it may share one save, and only the same, saved editor is acted on. */
  saved(): Promise<boolean>;
  /** After something done here to the open page: settles once it is read again, its words taken in as any answer's
   * are. Another page is not read: it is read when it is opened. */
  reload(id: string): Promise<unknown>;
  history: PageHistory;
  /** The words to flash in the page being opened (from a source number on one of the assistant's pages, a link's
   * heading). */
  flash: Flash | null;
  /** Leaves the open page for another (null: Recent), its words saved first. */
  openPage(id: string | null, words?: Flash["words"]): Promise<void>;
}

export function useOpenPage({ item, snapshot, pages, moves, go, tuck }: {
  /** The page the address names. */
  item: string | null;
  snapshot: NotesSnapshot | undefined;
  pages: readonly NotePage[];
  moves: PageMoves;
  go(page: string, item?: string): void;
  /** Folds the tree away again where it is a drawer: the page opened from it is to be seen. */
  tuck(): void;
}): OpenPage {
  // A page that was open stays open when it vanishes from the library (deleted or renamed elsewhere): its words may
  // not be saved yet, and the page says what happened instead of dropping them.
  const [detail, setDetail] = useState<PageDetail | null>(null);
  const at = item && (pages.some((page) => page.id === item) || !snapshot || detail?.id === item || moves.isKnown(item)) ? item : null;
  const [title, setTitle] = useState("");
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [flash, setFlash] = useState<Flash | null>(null);
  const editor = useRef<EditorHandle>(null);
  const history = usePageHistory(at);

  // The open page as the home node has it: read when it opens, and again whenever the notes change, so who mentions it
  // and what is suggested on it follow. Not read, the page says so where its words would be (errors.md §4.4).
  const opened = useRead<PageDetail>(at ? query("note.page", { id: at }) : null);
  const here = !!(at && detail && detail.fp !== null);
  const unlisted = !!(here && snapshot && !pages.some((page) => page.id === at) && !moves.isKnown(at!));
  const fileGone = here && opened.data?.id === at && opened.data.fp === null;
  useEffect(() => {
    setDetail(null);
    setSave({ kind: "saved" });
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
  // the page still has a file (`fileGone` says so when not), nothing here waits to be saved, and no save of this
  // window's landed since the answer was asked.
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

  const saved = async () => {
    const current = editor.current;
    return !current || (await current.flush() && editor.current?.id === current.id && !editor.current.dirty());
  };
  const openPage = async (id: string | null, words?: Flash["words"]) => {
    if (!await saved()) return;
    setFlash(id && words ? { page: id, words } : null);
    tuck();
    history.close();
    if (id) go("note.list", id); else go("note.list");
  };

  return {
    at, detail, title, setTitle, save, onSave, editor, readFailed: opened.failed, readAgain: opened.again, unlisted, fileGone, saved,
    reload: (id) => (id === at ? opened.again() : Promise.resolve()),
    history, flash, openPage,
  };
}
