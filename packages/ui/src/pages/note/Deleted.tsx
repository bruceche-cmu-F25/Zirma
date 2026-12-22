/** 「最近删除」: the pages in the notes' trash (a deleted page goes to the library's `.trash/`, notes.md 4.4 #5), each
 * put back from here where it was, with the pages under it. A card over the blurred page (item cards are pop-ups). */
import { useEffect, useState } from "react";
import type { DeletedPage } from "@zirma/module-notes/types";
import { ApiError } from "../../api.ts";
import { useClient } from "../../client.tsx";
import { failureKind } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { useProblem } from "../../shell/Problem.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { ago } from "../../shell/talkTime.ts";

/** Why a page could not be put back, as the page's history says it. */
const WHY: Partial<Record<string, "notes.undo.changed" | "notes.deleted.gone" | "notes.deleted.exists">> = { changed: "notes.undo.changed", missing: "notes.deleted.gone", exists: "notes.deleted.exists", state: "notes.deleted.gone" };

/** `onOpen`: a page put back is opened from its row. */
export function DeletedCard({ onClose, onOpen }: { onClose(): void; onOpen(page: string): void }) {
  const api = useClient();
  const [list, setList] = useState<DeletedPage[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  const [problem, setProblem] = useProblem();
  const [busy, setBusy] = useState<string | null>(null);
  /** Pages put back while the card is open: their rows open them now. */
  const [restored, setRestored] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let live = true;
    setFailed(null);
    api.query<DeletedPage[]>("note.deleted", {}).then((found) => { if (live) setList(found); }, (error: unknown) => { if (live) setFailed(error); });
    return () => { live = false; };
  }, [api, tries]);

  /** Putting a page back is its delete taken back, or (a page whose making was taken back) that done again. */
  const back = async (one: DeletedPage) => {
    if (busy) return;
    setBusy(one.entry);
    setProblem(null);
    try {
      await api.op("note.undo", { entry: one.entry, ...(one.redo ? { redo: true } : {}) });
      setRestored((was) => new Set([...was, one.entry]));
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
        {failed !== null ? <ReadFailed error={failed} retry={() => setTries((n) => n + 1)} />
          : list === null ? null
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
