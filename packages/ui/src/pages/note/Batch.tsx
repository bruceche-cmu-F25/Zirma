/** A batch of files put on a page, one page each (docs/design/notes-study.md 4): a course and its lectures' slides.
 * The files are put in the notes' attachments first (nothing goes to a model for that); then a list over the blurred
 * page says what each will become: its page's name (which the user can change), the page it matched, which cannot be
 * read. Only "start" sends anything to the model. Files left out, or the whole list cancelled, go to the trash. While
 * it runs, and after, the course's page has one line: how far, stop, go on, take it all back. */
import { useState } from "react";
import type { BatchState, NotePage, UndoBatchAnswer } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { getLocale, t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { notesReason, useNotesAddresses, type FileInfo } from "./addresses.ts";
import { useNoteOps } from "./ops.ts";
import { Slip } from "./Slip.tsx";
import { count } from "./Tidy.tsx";
import { failureWhy, quietly } from "../../failure.ts";
import { byLecture, guessTitle, matchPage } from "./study.ts";

/** Files dropped on the page, folders opened up (a folder's own files, then its folders'), hidden files left out. */
export async function filesOf(transfer: DataTransfer): Promise<File[]> {
  const entries = [...transfer.items].map((item) => item.webkitGetAsEntry?.()).filter((entry): entry is FileSystemEntry => !!entry);
  if (!entries.some((entry) => entry.isDirectory)) return [...transfer.files];
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.name.startsWith(".")) return;
    if (entry.isFile) { out.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))); return; }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!some.length) break;
      for (const one of some) await walk(one);
    }
  };
  for (const entry of entries) await walk(entry);
  return out;
}

/** At most this many files in one batch (the module's BATCH_MAX). */
const MAX = 40;

interface Row {
  /** The file's name as dropped. */
  name: string;
  /** Where it is in the notes now. */
  path: string;
  info?: FileInfo;
  title: string;
  /** The page it matched, and whether to merge into it (else a page of its own). */
  match: string | null;
  merge: boolean;
  on: boolean;
  /** Why it is not read, when it is not. */
  why: string | null;
}

interface List { parent: string; rows: Row[]; putting: { n: number; total: number } | null }

const readable = (path: string) => /\.(pdf|txt|csv)$/i.test(path);

export function useBatch({ library, pages, say, failed }: {
  /** The open library's id (a batch is started in it, and refused in another). */
  library: string | null;
  pages: readonly NotePage[];
  say(text: string): void;
  /** A request that failed (not reached, broken, or refused for another reason than too many files), said on the
   * bottom line. */
  failed(error: unknown): void;
}) {
  const api = useClient();
  const notes = useNotesAddresses();
  const [list, setList] = useState<List | null>(null);
  const [busy, setBusy] = useState(false);

  // Files dropped and not used: tidying up after the list. A file left behind is still the user's, in the notes.
  const trash = (paths: string[]) => { if (paths.length) void quietly(api.op("note.files_trash", { paths }), "housekeeping"); };

  return {
    list, busy,
    /** Files to explain under `parent`, dropped on a page: put in the notes, then the list. Nothing goes to a model
     * yet. */
    async open(input: { parent: string; files: File[] }) {
      const { parent } = input;
      const picked = byLecture(input.files.filter((file) => !file.name.startsWith(".")));
      const total = picked.length;
      if (!total) return;
      if (total > MAX) { say(t("notes.batch.tooMany", { n: MAX })); return; }
      const children = pages.filter((page) => (page.parent ?? "") === parent && !page.zirma);
      setList({ parent, rows: [], putting: { n: 0, total } });
      const rows: Row[] = [];
      let done = 0;
      for (const file of picked) {
        try {
          const kept = await notes.attach(file, parent || "");
          const why = !readable(file.name) ? t("notes.batch.unsupported")
            : kept.file?.state === "scan" ? t("notes.batch.scan")
            : kept.file && kept.file.state !== "read" ? t("notes.batch.big") : null;
          // A page with the same number is offered, not chosen: a new page is the default (notes-study.md 4.3).
          rows.push({ name: file.name, path: kept.path, info: kept.file, title: guessTitle(file.name), match: readable(file.name) ? matchPage(file.name, children) : null, merge: false, on: readable(file.name) && kept.file?.state === "read", why });
        } catch (error) {
          // Not kept: in the list all the same, switched off, with why.
          rows.push({ name: file.name, path: "", title: file.name, match: null, merge: false, on: false, why: failureWhy(error) });
        }
        setList({ parent, rows: [...rows], putting: { n: ++done, total } });
      }
      setList({ parent, rows, putting: null });
    },
    set(index: number, change: Partial<Row>) {
      setList((was) => (was ? { ...was, rows: was.rows.map((row, at) => (at === index ? { ...row, ...change } : row)) } : was));
    },
    /** The list put away without starting: the files go to the trash. */
    cancel() {
      if (!list) return;
      trash(list.rows.map((row) => row.path).filter(Boolean));
      setList(null);
    },
    async start() {
      if (!list || !library || busy) return;
      const chosen = list.rows.filter((row) => row.on);
      setBusy(true);
      try {
        await notes.batch({
          library, parent: list.parent,
          items: chosen.map((row) => ({ path: row.path, title: row.title.trim() || row.name, ...(row.match && row.merge ? { into: row.match } : {}) })),
        });
      } catch (error) {
        // Refused for too many files: said in the list's words; anything else as it is.
        if (notesReason(error) === "too_many") say(t("notes.batch.tooMany", { n: MAX }));
        else failed(error);
        return;
      } finally {
        setBusy(false);
      }
      trash(list.rows.filter((row) => !row.on).map((row) => row.path).filter(Boolean));
      setList(null);
    },
  };
}

type BatchHandle = ReturnType<typeof useBatch>;

/** The list over the blurred page: what each file will become, and what start sends. */
export function BatchCard({ batch, parentTitle, pageTitle }: { batch: BatchHandle; parentTitle: string; pageTitle(id: string): string }) {
  const list = batch.list!;
  const chosen = list.rows.filter((row) => row.on);
  const chars = chosen.reduce((sum, row) => sum + (row.info?.chars ?? 0), 0);
  // In Chinese, ten thousand characters is one 万; less than that is said in 千, so two short files are not "1 万字".
  const amount = getLocale() === "zh" && chars >= 10_000 ? t("notes.batch.amount", { n: count(Math.round(chars / 10_000)) }) : t("notes.batch.amountSmall", { n: count(Math.max(1, Math.round(chars / 1000))) });
  return (
    <Pop onClose={batch.cancel}>
      <div className="ev-edit nt-batch" role="dialog" aria-label={t("notes.batch.title", { page: parentTitle })}>
        <div className="nt-slide-head">
          <b>{t("notes.batch.title", { page: parentTitle })}</b>
          <button type="button" className="nt-ib" onClick={batch.cancel} aria-label={t("common.cancel")}><Icon name="close" /></button>
        </div>
        <p className="nt-slide-note">{list.putting ? t("notes.batch.uploading", { n: list.putting.n, total: list.putting.total }) : t("notes.batch.sorted")}</p>
        <div className="nt-batch-rows">
          {list.rows.map((row, index) => (
            <div key={row.path} className="nt-batch-row" data-off={!row.on || undefined}>
              <input type="checkbox" checked={row.on} disabled={!row.path || !readable(row.name) || (row.info?.state !== "read" && row.info?.state !== "scan")} aria-label={row.name}
                onChange={(event) => batch.set(index, { on: event.target.checked })} />
              <span className="nt-batch-what">
                <small>{row.name}</small>
                {row.match && row.merge
                  ? <span className="nt-batch-into"><Icon name="forward" />{t("notes.batch.into", { page: pageTitle(row.match) })}</span>
                  : <input className="nt-batch-name" value={row.title} disabled={!row.on} aria-label={t("notes.batch.label")} onChange={(event) => batch.set(index, { title: event.target.value })} />}
              </span>
              <span className="nt-batch-pages">{row.info?.kind === "pdf" && row.info.pages ? t("notes.batch.pages", { n: count(row.info.pages) })
                : row.info?.kind === "table" ? t("notes.batch.rows", { rows: count(row.info.pages), cols: count(row.info.cols ?? 0) }) : ""}</span>
              {(row.why || row.match) && (
                <span className="nt-batch-why" data-warn={row.why ? true : undefined}>
                  {row.why ?? t("notes.batch.matched")}
                  {row.match && <button type="button" onClick={() => batch.set(index, { merge: !row.merge })}>{t(row.merge ? "notes.batch.separate" : "notes.batch.merge")}</button>}
                </span>
              )}
            </div>
          ))}
        </div>
        <div className="nt-batch-foot">
          <span>{chosen.length > 0 && !list.putting ? t("notes.batch.sends", { n: count(chosen.length), amount }) : ""}</span>
          <button type="button" className="nt-btn" onClick={batch.cancel}>{t("common.cancel")}</button>
          <button type="button" className="nt-btn nt-pri" disabled={!chosen.length || !!list.putting || batch.busy} onClick={() => void batch.start()}>{t("notes.batch.start", { n: count(chosen.length) })}</button>
        </div>
      </div>
    </Pop>
  );
}

/** The course page's line for its batch: how far it is, and stop, go on, take it all back. */
export function BatchLine({ state, onStop, onGo, onUndo, onClose, onRetry, onOpen }: {
  state: BatchState; onStop(): void; onGo(): void; onUndo(): void; onClose(): void;
  /** One failed file, tried again (its place in the queue). */
  onRetry(index: number): void;
  onOpen(page: string): void;
}) {
  // The queue file by file: shut by default, open by itself while something failed or waits for a look.
  const [opened, setOpen] = useState<boolean | null>(null);
  const items = state.items ?? [];
  const conflicts = items.filter((item) => item.undo === "conflict");
  const open = opened ?? (state.failed > 0 || state.held > 0 || conflicts.length > 0);
  const parts = [t("notes.batch.made", { n: count(state.made) })];
  if (state.tidied) parts.push(t("notes.batch.tidied", { n: count(state.tidied) }));
  if (state.held) parts.push(t("notes.batch.held", { n: count(state.held) }));
  if (state.unread) parts.push(t("notes.batch.unread", { n: count(state.unread) }));
  if (state.failed) parts.push(t("notes.batch.failed", { n: count(state.failed) }));
  const running = state.state === "running";
  const said = running
    ? t("notes.batch.running", { i: count(Math.min(state.finished + 1, state.total)), n: count(state.total), title: state.current?.title ?? "" })
    : conflicts.length ? t("notes.batch.undoPartial", { n: count(conflicts.length) })
      : `${state.state === "stopped" ? `${t("notes.batch.stopped")} · ` : ""}${parts.join(" · ")}`;
  return (
    <Slip kind={`batch-${state.state}`} label={t("notes.batch.label")} own={running} busy={running} said={said} acts={<>
        {items.length > 0 && <button type="button" className="nt-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? "notes.batch.hideEach" : "notes.batch.each")}</button>}
        {running && <button type="button" className="nt-btn" onClick={onStop}>{t("notes.tidy.stop")}</button>}
        {state.state === "stopped" && <button type="button" className="nt-btn nt-pri" onClick={onGo}>{t("notes.batch.go")}</button>}
        {!running && <button type="button" className="nt-btn" onClick={onUndo}>{t("notes.batch.undo")}</button>}
        {!running && <button type="button" className="nt-ib" onClick={onClose} aria-label={t("common.close")}><Icon name="close" /></button>}
      </>}>
      {running && <span className="nt-batch-bar" aria-hidden="true"><i style={{ width: `${Math.round((state.finished / Math.max(1, state.total)) * 100)}%` }} /></span>}
      {open && (
        <ol className="nt-queue-items">
          {items.map((item, index) => (
            <li key={index} data-status={item.status}>
              <span className="nt-queue-state">{item.undo === "conflict" ? t("notes.batch.undoConflict")
                : item.undo === "done" ? t("notes.batch.item.undone") : t(`notes.batch.item.${item.status}`)}</span>
              {item.page && item.status !== "waiting" && item.undo !== "done"
                ? <button type="button" className="nt-queue-name" onClick={() => onOpen(item.page!)}>{item.title}</button>
                : <span className="nt-queue-name">{item.title}</span>}
              {!item.undo && item.status === "failed" && item.why && <small>{t(`notes.batch.why.${item.why}`)}</small>}
              {!item.undo && item.status === "kept" && <small>{t("notes.batch.why.kept")}</small>}
              {!item.undo && item.status === "failed" && item.why !== "gone" && <button type="button" className="nt-btn" onClick={() => onRetry(index)}>{t("notes.batch.retry")}</button>}
            </li>
          ))}
        </ol>
      )}
    </Slip>
  );
}

/** A batch's line with what its buttons do: stop it, let it go on, take all of it back, put it away, try one file
 * again. Drawn where the batch was put: on its page, or on Recent for one put at the top. */
export function BatchLineOf({ state, onOpen }: { state: BatchState; onOpen(page: string): void }) {
  const { api, tell, act, op } = useNoteOps();
  return (
    <BatchLine state={state}
      onStop={() => void act(async () => { const { run } = await op("note.batch_stop", { id: state.id }) as { run?: string | null }; if (run) await api.cancel(run); })()}
      onGo={() => void act(op)("note.batch_go", { id: state.id })}
      onUndo={() => void act(async () => {
        const answer = await op("note.batch_undo", { id: state.id }) as UndoBatchAnswer;
        tell.say({ text: answer.conflicts.length ? t("notes.batch.undoPartial", { n: answer.conflicts.length }) : t("notes.batch.undone", { n: answer.pages }) });
      })()}
      onClose={() => void act(op)("note.batch_close", { id: state.id })}
      onRetry={(index) => void act(op)("note.batch_retry", { id: state.id, index })}
      onOpen={onOpen} />
  );
}
