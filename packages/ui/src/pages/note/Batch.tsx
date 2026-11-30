/** A batch of files put on a page, one page each (docs/design/notes-study.md 4): a course and its lectures' slides.
 * The files are put in the notes' attachments first (nothing goes to a model for that); then a list over the blurred
 * page says what each will become: its page's name (which the user can change), the page it matched, which cannot be
 * read. Only "start" sends anything to the model. Files left out, or the whole list cancelled, go to the trash. While
 * it runs, and after, the course's page has one line: how far, stop, go on, take it all back. */
import { useState } from "react";
import type { BatchState, NotePage, PageDetail } from "@zirma/module-notes/types";
import { useClient } from "../../client.tsx";
import { getLocale, t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { useNotesAddresses, type FileInfo } from "./addresses.ts";
import { count } from "./Tidy.tsx";
import { quietly } from "../../failure.ts";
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

const readable = (path: string) => /\.(pdf|txt)$/i.test(path);

export function useBatch({ detail, pages, say }: { detail: PageDetail | null; pages: readonly NotePage[]; say(text: string): void }) {
  const api = useClient();
  const notes = useNotesAddresses();
  const [list, setList] = useState<List | null>(null);
  const [busy, setBusy] = useState(false);

  // Files dropped and not used: tidying up after the list. A file left behind is still the user's, in the notes.
  const trash = (paths: string[]) => { if (paths.length) void quietly(api.op("note.files_trash", { paths }), "housekeeping"); };

  return {
    list, busy,
    /** Files dropped or pasted on the open page: put in the notes, then the list. */
    async open(files: File[]) {
      if (!detail || detail.zirma || !files.length) return;
      const parent = detail.id;
      const picked = byLecture(files.filter((file) => !file.name.startsWith(".")));
      if (picked.length > MAX) { say(t("notes.batch.tooMany", { n: MAX })); return; }
      const children = pages.filter((page) => page.parent === parent && !page.zirma);
      const locale = getLocale() === "zh" ? "zh" : "en";
      setList({ parent, rows: [], putting: { n: 0, total: picked.length } });
      const rows: Row[] = [];
      for (const [index, file] of picked.entries()) {
        try {
          const kept = await notes.attach(file, parent);
          const match = readable(file.name) ? matchPage(file.name, children) : null;
          const why = !readable(file.name) ? t("notes.batch.unsupported")
            : kept.file?.state === "scan" ? t("notes.batch.scan")
            : kept.file && kept.file.state !== "read" ? t("notes.batch.big") : null;
          rows.push({
            name: file.name, path: kept.path, info: kept.file, title: guessTitle(file.name, locale), match, merge: !!match,
            on: readable(file.name) && kept.file?.state === "read", why,
          });
        } catch { /* not kept: the attach said why already, or it is simply not in the list */ }
        setList({ parent, rows: [...rows], putting: { n: index + 1, total: picked.length } });
      }
      setList({ parent, rows, putting: null });
    },
    set(index: number, change: Partial<Row>) {
      setList((was) => (was ? { ...was, rows: was.rows.map((row, at) => (at === index ? { ...row, ...change } : row)) } : was));
    },
    /** The list put away without starting: the files go to the trash. */
    cancel() {
      if (!list) return;
      trash(list.rows.map((row) => row.path));
      setList(null);
    },
    async start() {
      if (!list || !detail || busy) return;
      const chosen = list.rows.filter((row) => row.on);
      setBusy(true);
      const answer = await notes.batch({
        library: detail.library, parent: list.parent,
        items: chosen.map((row) => ({ path: row.path, title: row.title.trim() || row.name, ...(row.match && row.merge ? { into: row.match } : {}) })),
      });
      setBusy(false);
      if (!answer?.ok) { say(t(answer?.reason === "busy" ? "notes.batch.busy" : answer ? "notes.failed" : "notes.offline")); return; }
      trash(list.rows.filter((row) => !row.on).map((row) => row.path));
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
  const amount = getLocale() === "zh" ? t("notes.batch.amount", { n: count(Math.max(1, Math.round(chars / 10_000))) }) : t("notes.batch.amount", { n: count(Math.max(1, Math.round(chars / 1000))) });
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
              <input type="checkbox" checked={row.on} disabled={!readable(row.name) || (row.info?.state !== "read" && row.info?.state !== "scan")} aria-label={row.name}
                onChange={(event) => batch.set(index, { on: event.target.checked })} />
              <span className="nt-batch-what">
                <small>{row.name}</small>
                {row.match && row.merge
                  ? <span className="nt-batch-into"><Icon name="forward" />{t("notes.batch.into", { page: pageTitle(row.match) })}</span>
                  : <input className="nt-batch-name" value={row.title} disabled={!row.on} aria-label={t("notes.batch.label")} onChange={(event) => batch.set(index, { title: event.target.value })} />}
              </span>
              <span className="nt-batch-pages">{row.info?.kind === "pdf" && row.info.pages ? t("notes.batch.pages", { n: count(row.info.pages) }) : ""}</span>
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
export function BatchLine({ state, onStop, onGo, onUndo, onClose }: { state: BatchState; onStop(): void; onGo(): void; onUndo(): void; onClose(): void }) {
  const parts = [t("notes.batch.made", { n: count(state.made) })];
  if (state.tidied) parts.push(t("notes.batch.tidied", { n: count(state.tidied) }));
  if (state.held) parts.push(t("notes.batch.held", { n: count(state.held) }));
  if (state.unread) parts.push(t("notes.batch.unread", { n: count(state.unread) }));
  if (state.failed) parts.push(t("notes.batch.failed", { n: count(state.failed) }));
  const running = state.state === "running";
  const said = running
    ? <span className="nt-tidy-busy" role="status">{t("notes.batch.running", { i: count(Math.min(state.finished + 1, state.total)), n: count(state.total), title: state.current?.title ?? "" })}</span>
    : `${state.state === "stopped" ? `${t("notes.batch.stopped")} · ` : ""}${parts.join(" · ")}`;
  return (
    <div className="nt-tidy" role="group" aria-label={t("notes.batch.label")} data-kind={`batch-${state.state}`}>
      <Icon name="zirma" />
      <p className="nt-tidy-said">{said}</p>
      <div className="nt-tidy-acts">
        {running && <button type="button" className="nt-btn" onClick={onStop}>{t("notes.tidy.stop")}</button>}
        {state.state === "stopped" && <button type="button" className="nt-btn nt-pri" onClick={onGo}>{t("notes.batch.go")}</button>}
        {!running && <button type="button" className="nt-btn" onClick={onUndo}>{t("notes.batch.undo")}</button>}
        {!running && <button type="button" className="nt-ib" onClick={onClose} aria-label={t("common.close")}><Icon name="close" /></button>}
      </div>
      {running && <span className="nt-batch-bar" aria-hidden="true"><i style={{ width: `${Math.round((state.finished / Math.max(1, state.total)) * 100)}%` }} /></span>}
    </div>
  );
}
