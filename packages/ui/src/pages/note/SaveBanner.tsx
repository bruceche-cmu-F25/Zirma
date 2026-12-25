/** What the open page says when its words could not simply be saved: its file went away elsewhere, or changed
 * elsewhere (take what is there now, or keep these words as a copy), the notes moved to another folder, the words would
 * not read back as shown, or saving failed (try again). A copy is a new page with the editor's words. */
import { failureKind, failureWhy } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import type { SaveState } from "./usePageSave.ts";

export function SaveBanner({ save, gone, title, parent, leave, onTheirs, onCopy, onLeave, onRetry }: {
  save: SaveState;
  /** The page's file is gone from the notes (deleted or renamed elsewhere). */
  gone: boolean;
  title: string;
  /** The folder the page is in, where a copy of a page changed elsewhere goes. */
  parent: string | null;
  /** What leaving the page is called here: to Recent, to a folder's own first page, or a desk's sheet closed. */
  leave: string;
  onTheirs(current: { text: string; fp: string }): void;
  /** Keeps the editor's words as a new page, in this folder (null: at the top), named this. */
  onCopy(parent: string | null, name: string): void;
  onLeave(): void; onRetry(): void;
}) {
  // Gone elsewhere is said with whatever else is to say about saving, as two lines.
  const goneLine = gone && save.kind !== "changed" && (
    <div className="nt-banner" role="alert">
      <span>{t("notes.goneElsewhere")}</span>
      <button type="button" className="nt-btn nt-pri" onClick={() => onCopy(null, title)}>{t("notes.keepMine")}</button>
      <button type="button" className="nt-btn" onClick={onLeave}>{leave}</button>
    </div>
  );
  const saveLine = save.kind === "changed" ? (
    <div className="nt-banner" role="alert">
      <span>{save.current ? t("notes.changed") : t("notes.gone")}</span>
      {save.current && <button type="button" className="nt-btn" onClick={() => onTheirs(save.current!)}>{t("notes.useTheirs")}</button>}
      <button type="button" className="nt-btn nt-pri" onClick={() => onCopy(parent, t("notes.copy", { title }))}>{t("notes.keepMine")}</button>
    </div>
  ) : save.kind === "unsaved" || save.kind === "library" ? (
    <div className="nt-banner" role="alert">
      <span>{save.kind === "library" ? t("notes.libraryChanged") : t("notes.unsaved")}</span>
      <button type="button" className="nt-btn nt-pri" onClick={() => onCopy(null, t("notes.copy", { title }))}>{t("notes.saveAs")}</button>
    </div>
  ) : save.kind === "failed" ? (
    <div className="nt-banner" role="alert">
      <span>{failureKind(save.error) === "offline" ? t("notes.offline") : t("notes.saveFailed", { why: failureWhy(save.error) })}</span>
      <button type="button" className="nt-btn" onClick={onRetry}>{t("fail.retry")}</button>
      {/* The home node said no, and may go on saying it (a file that may not be written): the words can go elsewhere. */}
      {failureKind(save.error) === "refused" && <button type="button" className="nt-btn" onClick={() => onCopy(null, t("notes.copy", { title }))}>{t("notes.saveAs")}</button>}
    </div>
  ) : null;
  return <>{goneLine}{saveLine}</>;
}
