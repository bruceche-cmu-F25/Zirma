/** A page's history beside it: each change, by whom and when, its lines, and taking it back (or doing it again). It is
 * read while it is open and again when that page changes (reads.ts, following only its page's time in the snapshot,
 * docs/design/reads.md §9.1); a source mark on the page can open it at one change. */
import { ASSISTANT_ACTOR } from "@zirma/protocol";
import { useEffect, useState } from "react";
import type { HistoryEntry, NotesSnapshot } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { query } from "../../reads.ts";
import { useRead } from "../../useRead.ts";
import { Icon } from "../../shell/icons.tsx";
import { when } from "../../shell/when.ts";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { historyLine } from "./notesModel.ts";

export interface PageHistory {
  open: boolean;
  entries: HistoryEntry[];
  /** Whether they have been read: until then the panel says nothing, not that there are none. */
  read: boolean;
  failed: unknown;
  /** The change looked for (from a source mark): scrolled to and marked for a moment. */
  sought: string | null;
  toggle(): void;
  close(): void;
  /** Opens the history at one change. */
  seek(entry: string): void;
  retry(): void;
  /** Reads it again after a change made from here. */
  refresh(): void;
}

const NONE: HistoryEntry[] = [];

/** A page's changes, read while they are shown: again whenever that page's file is written (its every change is). */
const pageHistory = (id: string) => query<HistoryEntry[]>("note.history", { id }, {
  follows: (state) => (state.modules?.note as NotesSnapshot | undefined)?.pages.find((one) => one.id === id)?.mtime,
});

export function usePageHistory(at: string | null): PageHistory {
  const [open, setOpen] = useState(false);
  const [sought, setSought] = useState<string | null>(null);
  const read = useRead(open && at ? pageHistory(at) : null);
  const entries = read.data ?? NONE;
  useEffect(() => {
    if (!sought || !entries.some((entry) => entry.id === sought)) return;
    document.getElementById(`h-${sought}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    const done = window.setTimeout(() => setSought(null), 2400);
    return () => window.clearTimeout(done);
  }, [sought, entries]);
  return {
    open, entries, read: read.data !== undefined, failed: read.failed, sought,
    toggle: () => setOpen((was) => !was),
    close: () => { setOpen(false); setSought(null); },
    seek: (entry) => { setOpen(true); setSought(entry); },
    retry: () => void read.again(),
    refresh: () => void read.again(),
  };
}

export function HistoryPanel({ history, onMarkdown, onOriginal, onFlip, onTalk }: {
  history: PageHistory;
  onMarkdown(): void; onOriginal(entry: string): void; onFlip(entry: HistoryEntry): void;
  /** Opens the conversation a change was asked in, at its reply. */
  onTalk?(conversation: string, run?: string): void;
}) {
  return (
    <aside className="nt-history" aria-label={t("notes.history")}>
      <div className="nt-history-head"><b>{t("notes.history")}</b><button type="button" className="nt-btn nt-history-md" onClick={onMarkdown}>{t("notes.markdown")}</button><button type="button" className="nt-ib" onClick={history.close} aria-label={t("common.close")}><Icon name="close" /></button></div>
      <div className="nt-history-list">
        {history.entries.length ? history.entries.map((entry) => (
          <div key={entry.id} id={`h-${entry.id}`} className="nt-entry" data-undone={entry.undone || undefined} data-sought={entry.id === history.sought || undefined}>
            <div className="nt-entry-who"><b>{entry.actor === ASSISTANT_ACTOR ? t("notes.by.assistant") : t("notes.by.you")}</b><span>{when(entry.at)}{entry.undone ? ` · ${t("notes.undone")}` : ""}</span></div>
            <p>{historyLine(entry)}</p>
            {entry.lines.length > 0 && <div className="nt-lines">{entry.lines.map((line, i) => <div key={i} className={`nt-ln nt-ln-${line.k}`}>{line.text}</div>)}</div>}
            <div className="nt-entry-acts">
              {entry.conversation && onTalk && <button type="button" className="nt-btn" onClick={() => onTalk(entry.conversation!, entry.run ?? undefined)}>{t("notes.history.fromTalk")}</button>}
              {entry.summary === "tidy" && entry.undoable && <button type="button" className="nt-btn" onClick={() => onOriginal(entry.id)}>{t("notes.tidy.original")}</button>}
              {entry.undoable && <button type="button" className="nt-btn" onClick={() => onFlip(entry)}>{entry.undone ? t("notes.redo") : t("notes.undo")}</button>}
            </div>
          </div>
        )) : history.failed ? <div className="nt-hint"><ReadFailed error={history.failed} retry={history.retry} /></div>
          : history.read ? <p className="nt-hint">{t("notes.history.none")}</p> : null}
      </div>
    </aside>
  );
}
