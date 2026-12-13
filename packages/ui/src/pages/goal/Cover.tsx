/** A thing's workbench page, its folder's cover (docs/design/workbench.md §4): the page 工作台 of the notes, whose
 * `zirma` blocks the notes' editor draws as components. It is looked at in two ways.
 *
 * `Pieces`: on a desk (§16.5; D3) the components are the small pieces beside the work, one column at the right of
 * the middle, there whatever is in the middle. The column narrows to a rail or is put away as the desk says
 * (pieces.ts); at its foot, how far along the thing is (Progress.tsx) and what is done to the cover itself: 「摆桌子」
 * arranges which pieces there are and in what order (§4.3), and behind ···, 「原文」 (the page as the blocks it is, to
 * change by hand, in the middle's place), its history and 「存成模板」.
 *
 * `Cover`: by itself, where there is no desk (a phone, §16.9): the components in three places, as W2 laid them out,
 * with the same things to do over it.
 *
 * A folder with no cover yet offers to set one up; nothing is written into the user's notes before they ask. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import type { GoalDetail, GoalOp, GoalTemplates } from "@zirma/module-goals/types";
import type { HistoryEntry, NoteOp, NotePage, PageDetail } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { quietly, refusal } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { useOpAnswer } from "../../shell/useOpAnswer.ts";
import { HistoryPanel, usePageHistory, type PageHistory } from "../note/History.tsx";
import { NoteEditor, type EditorHandle, type SaveState } from "../note/NoteEditor.tsx";
import { undoWhy } from "../note/notesModel.ts";
import { useBenchColumn } from "../note/widgets/world.ts";
import type { ColumnAs } from "./pieces.ts";
import { Progress } from "./Progress.tsx";

type Answer = { error?: string; code?: string; id?: string; page?: string };
const useOp = () => useOpAnswer<GoalOp, Answer>();

/** What is being done to the cover itself: arranged by hand, or looked at as the page it is. */
export type CoverMode = "arranging" | "source" | null;

/** What a desk hands the column of its small pieces. */
export interface PiecesHands {
  /** How the column stands now (pieces.ts). */
  as: ColumnAs;
  mode: CoverMode;
  setMode(mode: CoverMode): void;
  /** The desk is too narrow for the column beside the work: arranged, it lies over the work. */
  narrow: boolean;
  /** A page opened from one of the pieces: it goes beside the work. */
  onPage(page: string): void;
}

/* ── The page itself: read, kept in step, saved by the editor ── */

interface CoverPage {
  page: PageDetail | null;
  failed: unknown;
  retry(): void;
  save: SaveState;
  setSave(save: SaveState): void;
  editor: RefObject<EditorHandle | null>;
  history: PageHistory;
  /** A change in the cover's history taken back, or done again: the editor shows the page as it is after it. */
  flip(entry: HistoryEntry): Promise<void>;
  /** The file changed elsewhere and the user takes that version. */
  theirs(current: { text: string; fp: string }): void;
}

function useCover(bench: string | null, mtime: number | undefined): CoverPage {
  const api = useClient();
  const noteOp = useOpAnswer<NoteOp, { ok?: boolean; reason?: string }>();
  const tell = useTell();
  const act = useAct();
  const [page, setPage] = useState<PageDetail | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const editor = useRef<EditorHandle>(null);
  const loadedAt = useRef(0);
  const history = usePageHistory(bench, mtime);

  useEffect(() => {
    setPage(null);
    setFailed(null);
    if (!bench) return;
    let live = true;
    api.query<PageDetail & { error?: string }>("note.page", { id: bench }).then((found) => {
      if (!live) return;
      if (found.error) { setFailed(refusal(found)); return; }
      loadedAt.current = found.mtime;
      setPage(found);
    }, (error: unknown) => { if (live) setFailed(error); });
    return () => { live = false; };
  }, [api, bench, tries]);
  // Changed elsewhere (in the notes, by another device): taken in while nothing here is waiting to be saved.
  useEffect(() => {
    if (!bench || !page || mtime === undefined || mtime <= loadedAt.current) return;
    loadedAt.current = mtime;
    void quietly(api.query<PageDetail>("note.page", { id: bench }).then((found) => {
      if (found.fp === editor.current?.fp() || editor.current?.dirty()) return;
      editor.current?.load(found.text, found.fp);
    }), "refresh");
  }, [api, bench, page, mtime]);

  const flip = act(async (entry: HistoryEntry) => {
    if (!bench) return;
    await editor.current?.flush();
    const answer = await noteOp("note.undo", { entry: entry.id, redo: entry.undone });
    if (answer.ok === false) tell.say({ text: t(undoWhy(answer.reason)) });
    const found = await api.query<PageDetail>("note.page", { id: bench });
    editor.current?.load(found.text, found.fp);
    loadedAt.current = found.mtime;
    history.refresh();
  });
  return {
    page, failed, retry: () => setTries((n) => n + 1), save, setSave, editor, history, flip,
    theirs: (current) => { editor.current?.load(current.text, current.fp); setSave({ kind: "saved" }); },
  };
}

/** Sets a cover up for a folder that has none. */
function useMakeCover(goal: string, onMade: () => void): { busy: boolean; make(): Promise<void> } {
  const op = useOp();
  const tell = useTell();
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const make = act(async () => {
    setBusy(true);
    try {
      const made = await op("goal.page", { id: goal, which: "bench" });
      if (made.error) tell.failed(refusal(made)); else onMade();
    } finally { setBusy(false); }
  });
  return { busy, make };
}

/** A menu behind ···, shut by a press elsewhere or Escape. */
function useMenu(): { open: boolean; at: RefObject<HTMLSpanElement | null>; toggle(): void; shut(): void } {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (down: PointerEvent) => { if (!at.current?.contains(down.target as Node)) setOpen(false); };
    const pressed = (press: KeyboardEvent) => { if (press.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", pressed);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", pressed); };
  }, [open]);
  return { open, at, toggle: () => setOpen((was) => !was), shut: () => setOpen(false) };
}

/** What is said above a page of the notes written here when a save did not go through: the file changed elsewhere
 * (the user chooses), or it was not saved. */
function SaveLines({ save, onTheirs }: { save: SaveState; onTheirs(current: { text: string; fp: string }): void }) {
  if (save.kind === "changed") {
    const current = save.current;
    return (
      <div className="nt-banner" role="alert">
        <span>{t("goals.edit.changed")}</span>
        {current && <button type="button" className="nt-btn" onClick={() => onTheirs(current)}>{t("goals.edit.theirs")}</button>}
      </div>
    );
  }
  return save.kind === "failed" || save.kind === "library" || save.kind === "unsaved" ? <p className="nt-banner" role="alert">{t("goals.edit.notSaved")}</p> : null;
}

/* ── On a desk: the column of small pieces ── */

export function Pieces({ goal, readFailed, reload, templates, mtime, linked, hands }: {
  /** The thing as its files say it; null until read. */
  goal: GoalDetail | null;
  /** Why the thing could not be read, while there is none to show. */
  readFailed: unknown;
  /** Reads the thing again: after its cover was made, or to try once more. */
  reload(): void;
  templates: GoalTemplates | undefined;
  /** When the cover's file last changed, as the notes' page list has it. */
  mtime: number | undefined;
  linked(target: string): NotePage | undefined;
  hands: PiecesHands;
}) {
  const tell = useTell();
  const column = useBenchColumn();
  const bench = goal?.pages.bench ?? null;
  const cover = useCover(bench, mtime);
  const maker = useMakeCover(goal?.id ?? "", reload);
  const menu = useMenu();
  const [keeping, setKeeping] = useState(false);
  const { mode, setMode, onPage } = hands;
  const source = mode === "source", arranging = mode === "arranging";
  // What could not be read (the thing itself, or its workbench page) is said here, where the pieces would be
  // (errors.md §4.4): a rail has no room for the words, so the column stands wide until it is read.
  const unread = (!goal && !!readFailed) || (!!bench && !cover.page && !!cover.failed);
  // Arranged, every piece is whole and within reach; as the page it is, the cover has the middle's place.
  const as = source ? "source" : arranging || (unread && hands.as === "rail") ? "full" : hands.as;
  const rail = as === "rail";
  // The cover is gone (its page deleted elsewhere): nothing is being done to it.
  const there = !!cover.page;
  useEffect(() => { if (!there && mode) setMode(null); }, [there, mode, setMode]);
  const { history, editor } = cover;

  const todo = (
    <span className="nt-menu-wrap" ref={menu.at}>
      <button type="button" className={rail ? "bw-rb" : "nt-ib"} onClick={menu.toggle} aria-label={t("bench.col.more")} title={t("bench.col.more")} aria-expanded={menu.open}><Icon name="more" /></button>
      {menu.open && (
        <div className="nt-menu" role="menu">
          {rail && <button type="button" role="menuitem" className="bench-arrange" onClick={() => { menu.shut(); history.close(); column?.setPeek(null); setMode("arranging"); }}>{t("bench.arrange")}</button>}
          <button type="button" role="menuitem" className="bench-as" onClick={() => { menu.shut(); history.close(); column?.setPeek(null); setMode("source"); }}>{t("bench.source")}</button>
          <button type="button" role="menuitem" onClick={() => { menu.shut(); column?.setPeek(null); history.toggle(); }}>{t("notes.history")}</button>
          <button type="button" role="menuitem" onClick={() => { menu.shut(); setKeeping(true); }}>{t("bench.saveAs")}</button>
        </div>
      )}
    </span>
  );
  let inside: ReactNode = null;
  if (!goal) inside = readFailed ? <ReadFailed error={readFailed} retry={reload} /> : null;
  else if (!bench) {
    inside = rail ? null : (
      <div className="dk-nocover">
        <p className="dk-nocover-title">{t("bench.none")}</p>
        <p>{t("bench.noneHint")}</p>
        <button type="button" className="nt-btn nt-pri" disabled={maker.busy} onClick={() => void maker.make()}><Icon name="desk" />{t("bench.make")}</button>
      </div>
    );
  } else if (!cover.page) inside = cover.failed ? <ReadFailed error={cover.failed} retry={cover.retry} /> : null;
  else {
    const page = cover.page;
    inside = (
      <div className="dk-pieces" data-arranging={arranging || undefined}>
        {source && (
          <div className="dk-source-top">
            <button type="button" className="chip bench-as" aria-pressed="true" onClick={() => setMode(null)}><Icon name="code" />{t("bench.source")}</button>
            <span className="gl-saved" data-state={cover.save.kind} role="status">{cover.save.kind === "saving" ? t("goals.edit.saving") : ""}</span>
          </div>
        )}
        {/* Arranged: said at the top of the column, with the way out of it, wherever the column is scrolled to. */}
        {arranging && (
          <div className="dk-arrange-top">
            <span><Icon name="grid" />{t("bench.arrange")}</span>
            <button type="button" className="nt-btn nt-pri" onClick={() => setMode(null)}><Icon name="check" />{t("bench.arrange.done")}</button>
          </div>
        )}
        <SaveLines save={cover.save} onTheirs={cover.theirs} />
        <NoteEditor key={`${page.library}:${page.id}`} detail={page} readOnly={false} mode={source ? "page" : "bench"} shape="column" arranging={arranging} handle={editor} onState={cover.setSave}
          onLink={(target) => { const to = linked(target); if (to) void editor.current?.flush().then(() => onPage(to.id)); }}
          exists={(target) => !!linked(target)} onError={(message) => tell.say({ text: message })} />
        {!source && !arranging && goal && <Progress goal={goal} />}
        {!source && !arranging && (
          <div className="dk-col-foot">
            {!rail && <button type="button" className="chip bench-arrange" onClick={() => { history.close(); setMode("arranging"); }}><Icon name="grid" />{t("bench.arrange")}</button>}
            {todo}
          </div>
        )}
      </div>
    );
  }
  return (
    <>
      <aside className="dk-col" data-as={as} data-over={(arranging && hands.narrow) || undefined} aria-label={t("desk.pieces")} hidden={as === "away"}>{inside}</aside>
      {/* The page as it is written is one press away (「原文」); a tidying's original is not something a cover has. */}
      {history.open && <HistoryPanel history={history} onMarkdown={() => { history.close(); setMode("source"); }} onOriginal={() => undefined} onFlip={(entry) => void cover.flip(entry)} />}
      {keeping && goal && <TemplateCard goal={goal} templates={templates} before={() => editor.current?.flush() ?? Promise.resolve()} onClose={() => setKeeping(false)} />}
    </>
  );
}

/* ── By itself: three places (a phone) ── */

export function Cover({ goal, top, templates, mtime, linked, onPage, onMade }: {
  goal: GoalDetail;
  /** The thing's own line, at the left of the row over the bench. */
  top: ReactNode;
  templates: GoalTemplates | undefined;
  /** When the cover's file last changed, as the notes' page list has it. */
  mtime: number | undefined;
  linked(target: string): NotePage | undefined;
  onPage(id: string): void;
  /** The cover was just made: the goal is read again. */
  onMade(): void;
}) {
  const tell = useTell();
  const bench = goal.pages.bench;
  const cover = useCover(bench, mtime);
  const maker = useMakeCover(goal.id, onMade);
  // What is done to the bench less often sits behind ···, as a page's does on Notes.
  const menu = useMenu();
  const [source, setSource] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const { page, history, editor } = cover;

  if (!bench) {
    return (
      <div className="gl-col">
        {top && <div className="gl-bench-top">{top}</div>}
        <div className="gl-empty">
          <p className="gl-empty-title">{t("bench.none")}</p>
          <p>{t("bench.noneHint")}</p>
          <button type="button" className="nt-btn nt-pri" disabled={maker.busy} onClick={() => void maker.make()}><Icon name="desk" />{t("bench.make")}</button>
        </div>
      </div>
    );
  }
  if (!page) return cover.failed ? <div className="gl-col"><ReadFailed error={cover.failed} retry={cover.retry} /></div> : null;
  return (
    <div className="gl-col gl-bench" data-arranging={arranging || undefined}>
      <div className="gl-bench-top">
        {top ?? <span className="gl-grow" />}
        <span className="gl-saved" data-state={cover.save.kind} role="status">{cover.save.kind === "saving" ? t("goals.edit.saving") : ""}</span>
        <span className="gl-bench-tools">
          {arranging ? <button type="button" className="nt-btn nt-pri" onClick={() => setArranging(false)}><Icon name="check" />{t("bench.arrange.done")}</button> : (
            <>
              {source
                ? <button type="button" className="chip bench-as" aria-pressed="true" onClick={() => setSource(false)}><Icon name="code" />{t("bench.source")}</button>
                : <button type="button" className="chip bench-arrange" onClick={() => { history.close(); setArranging(true); }}><Icon name="grid" />{t("bench.arrange")}</button>}
              <span className="nt-menu-wrap" ref={menu.at}>
                <button type="button" className="nt-ib" onClick={menu.toggle} aria-label={t("notes.more")} aria-expanded={menu.open}><Icon name="more" /></button>
                {menu.open && (
                  <div className="nt-menu" role="menu">
                    {!source && <button type="button" role="menuitem" className="bench-as" onClick={() => { menu.shut(); history.close(); setSource(true); }}>{t("bench.source")}</button>}
                    <button type="button" role="menuitem" onClick={() => { menu.shut(); history.toggle(); }}>{t("notes.history")}</button>
                    {!source && <button type="button" role="menuitem" onClick={() => { menu.shut(); setKeeping(true); }}>{t("bench.saveAs")}</button>}
                  </div>
                )}
              </span>
            </>
          )}
        </span>
      </div>
      <SaveLines save={cover.save} onTheirs={cover.theirs} />
      <NoteEditor key={`${page.library}:${page.id}`} detail={page} readOnly={false} mode={source ? "page" : "bench"} arranging={arranging} handle={editor} onState={cover.setSave}
        onLink={(target) => { const to = linked(target); if (to) void editor.current?.flush().then(() => onPage(to.id)); }}
        exists={(target) => !!linked(target)} onError={(message) => tell.say({ text: message })} />
      {/* The page as it is written is one press away (「原文」); a tidying's original is not something a cover has. */}
      {history.open && <HistoryPanel history={history} onMarkdown={() => { history.close(); setSource(true); }} onOriginal={() => undefined} onFlip={(entry) => void cover.flip(entry)} />}
      {keeping && <TemplateCard goal={goal} templates={templates} before={() => editor.current?.flush() ?? Promise.resolve()} onClose={() => setKeeping(false)} />}
    </div>
  );
}

/** 「存成模板」 (docs/design/workbench.md §7): this bench's arrangement kept under a name, without what is on it. One
 * of that name already is replaced, which is how a template is changed. */
function TemplateCard({ goal, templates, before, onClose }: {
  goal: GoalDetail; templates: GoalTemplates | undefined;
  /** What is not saved of the bench yet is, first: the home node reads the page as it is kept. */
  before(): Promise<void>;
  onClose(): void;
}) {
  const op = useOp();
  const tell = useTell();
  const [name, setName] = useState(goal.name);
  const [busy, setBusy] = useState(false);
  const named = name.trim();
  const replaces = (templates?.list ?? []).some((one) => one.name.toLowerCase() === named.toLowerCase());
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!named || busy) return;
    setBusy(true);
    try {
      await before();
      const answer = await op("goal.template_save", { id: goal.id, name: named });
      if (answer.error) { tell.failed(refusal(answer)); return; }
      tell.say({ text: t("bench.saveAs.done", { name: named }) });
      onClose();
    } catch (error) { tell.failed(error); } finally { setBusy(false); }
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit gl-card" data-k="violet" onSubmit={(event) => void submit(event)} aria-label={t("bench.saveAs")}>
        <p className="gl-card-title">{t("bench.saveAs")}</p>
        <label className="gl-field">
          <span>{t("bench.saveAs.name")}</span>
          <input autoFocus value={name} maxLength={40} onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} />
        </label>
        <p className="gl-hint">{t(replaces ? "bench.saveAs.replaces" : "bench.saveAs.hint")}</p>
        <div className="gl-foot">
          <span className="gl-grow" />
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="nt-btn nt-pri" disabled={busy || !named}>{t("bench.saveAs.go")}</button>
        </div>
      </form>
    </Pop>
  );
}
