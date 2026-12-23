/** 「最近删除」: the pages in the notes' trash (a deleted page goes to the library's `.trash/`, notes.md 4.4 #5), each
 * put back from here where it was, with the pages under it. A card over the blurred page (item cards are pop-ups). It
 * follows the notes while it is open (reads.ts): a page deleted elsewhere comes in, one put back elsewhere goes. */
import { useMemo, useState } from "react";
import type { DeletedPage } from "@zirma/module-notes/types";
import { ApiError } from "../../api.ts";
import { useClient } from "../../client.tsx";
import { query } from "../../reads.ts";
import { useRead } from "../../useRead.ts";
import { failureKind } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { useProblem } from "../../shell/Problem.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { ago } from "../../shell/talkTime.ts";

/** Why a page could not be put back, as the page's history says it. */
const WHY: Partial<Record<string, "notes.undo.changed" | "notes.deleted.gone" | "notes.deleted.exists">> = { changed: "notes.undo.changed", missing: "notes.deleted.gone", exists: "notes.deleted.exists", state: "notes.deleted.gone" };

const DELETED = query<DeletedPage[]>("note.deleted", {});

/** `onOpen`: a page put back is opened from its row. */
export function DeletedCard({ onClose, onOpen }: { onClose(): void; onOpen(page: string): void }) {
  const api = useClient();
  const read = useRead(DELETED);
  const [problem, setProblem] = useProblem();
  const [busy, setBusy] = useState<string | null>(null);
  /** Pages put back while the card is open, and where their rows were: no longer in the trash, their rows stay where
   * they were, and open them now. */
  const [restored, setRestored] = useState<ReadonlyMap<string, { row: DeletedPage; at: number }>>(new Map());
  const list = useMemo(() => {
    if (!read.data) return null;
    const rows = [...read.data];
    for (const { row, at } of [...restored.values()].sort((a, b) => a.at - b.at)) {
      if (!rows.some((one) => one.entry === row.entry)) rows.splice(Math.min(at, rows.length), 0, row);
    }
    return rows;
  }, [read.data, restored]);

  /** Putting a page back is its delete taken back, or (a page whose making was taken back) that done again. */
  const back = async (one: DeletedPage) => {
    if (busy) return;
    setBusy(one.entry);
    setProblem(null);
    try {
      await api.op("note.undo", { entry: one.entry, ...(one.redo ? { redo: true } : {}) });
      const at = list?.indexOf(one) ?? 0;
      setRestored((was) => new Map(was).set(one.entry, { row: one, at: Math.max(at, 0) }));
    } catch (error) {
      // Refused: said in this list's words, by why (the page changed there since, is gone, or its name is taken).
      const refused = error instanceof ApiError && failureKind(error) === "refused";
      setProblem(refused ? t(WHY[error.code ?? "changed"] ?? "notes.undo.changed", { title: one.title }) : error);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Pop onClose={onClose}>
      <div className="ev-edit nt-deleted" role="dialog" aria-modal="true" aria-label={t("notes.deleted.title")}>
        <div className="ev-card-head"><b>{t("notes.deleted.title")}</b><button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>×</button></div>
        {list === null ? (read.failed ? <ReadFailed error={read.failed} retry={() => void read.again()} /> : null)
          : list.length === 0 ? <p className="quiet">{t("notes.deleted.none")}</p>
          : <ul className="nt-deleted-list">{list.map((one) => {
            const above = one.page.split("/").slice(0, -1).filter((part, i) => !(i === 0 && part === "zirma_notes"));
            return (
              <li key={one.entry}>
                <Icon name={one.zirma ? "zirma" : "write"} />
                <span className="nt-deleted-words">
                  <span className="nt-deleted-name">{one.title}</span>
                  <small>{[one.zirma ? t("notes.zirma") : null, above.join(" / ") || null, ago(one.when)].filter(Boolean).join(" · ")}</small>
                </span>
                {restored.has(one.entry)
                  ? <button type="button" className="nt-btn nt-pri" onClick={() => { onClose(); onOpen(one.page); }}>{t("notes.deleted.open")}</button>
                  : <button type="button" className="nt-btn" disabled={busy !== null} onClick={() => void back(one)}>{t("notes.deleted.back")}</button>}
              </li>
            );
          })}</ul>}
        <div className="ev-foot"><span className={problem ? "ev-error" : "quiet"} role={problem ? "alert" : undefined}>{problem ?? t("notes.deleted.note")}</span></div>
      </div>
    </Pop>
  );
}
