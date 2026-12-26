/** Recent, where the notes open when no page is: the pages last written in, a line each, grouped by day (today, the
 * six days before, earlier), with the page each is in before its name (the tree keeps the shape) and a small mark for
 * each kind of thing put in it (a PDF, a video, a recording, a picture). Above them: a batch of files put at the top,
 * 规整, and how many suggestions wait.
 *
 * Files dropped anywhere on it become pages, one each, with the file in it (notes-interaction.md §4.1); nothing is
 * asked of a model until the user says so on the page (Notes' keep line). */
import { Fragment, useState, type DragEvent, type ReactNode } from "react";
import type { Material, NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { filesOf } from "./Batch.tsx";
import { DAYS, dayOf, pathOf } from "./notesModel.ts";
import { PageGlyph } from "./pageIcons.tsx";

/** Each kind's mark. */
const MARK: Record<Material, IconName> = { pdf: "page", video: "video", audio: "mic", image: "image" };

/** Whether what is dragged over is files (not words or a link picked on the page). */
const carriesFiles = (event: DragEvent) => [...event.dataTransfer.types].includes("Files");

export function Recent({ pages, limit, any, side, waiting, firstWaiting, compiling, above, onOpen, onNew, onMore, onDrop, onLinks }: {
  /** The pages with a file, last written first. */
  pages: NotePage[];
  /** How many are shown; more come a batch at a time. */
  limit: number;
  /** The library has pages at all. */
  any: boolean;
  /** The tree is in the app's side, with its own New page row. */
  side: boolean;
  /** Suggestions waiting, and the page of the first. */
  waiting: number; firstWaiting?: string;
  /** Zirma is writing its pages. */
  compiling: boolean;
  /** What is said above the pages: 规整 here, a batch's line, 规整's status. */
  above: ReactNode;
  onOpen(id: string): void; onNew(): void; onMore(): void;
  /** Files dropped on it (a folder's opened up), each to be a page. */
  onDrop(files: Promise<File[]>): void;
  /** 「从链接导入」: links saved in Links, each to be a page (links-notes.md §2); absent without Links. */
  onLinks?(): void;
}) {
  const rows = pages.slice(0, limit).map((one) => ({ one, ...dayOf(one.mtime) }));
  const [over, setOver] = useState(false);
  const drag = {
    onDragOver: (event: DragEvent) => { if (!carriesFiles(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setOver(true); },
    // Moving onto a row inside it is not a leave.
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); },
    onDrop: (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      setOver(false);
      // Read now: what was dropped is gone once the drop is over. Folders are opened up.
      onDrop(filesOf(event.dataTransfer));
    },
  };
  return (
    <div className="nt-doc-wrap nt-home" data-over={over || undefined} {...drag}>
      {over && <div className="nt-home-drop" aria-hidden="true"><Icon name="putin" />{t("notes.home.drop")}</div>}
      <div className="nt-recent-head">
        <h1 className="nt-title-static">{t("notes.recent")}</h1>
        {/* The tree beside it has a New page row; folded into the drawer, the page needs its own. */}
        <span className="nt-recent-acts">
          {onLinks && <button type="button" className="nt-btn" onClick={onLinks}><Icon name="link" />{t("notes.links.import")}</button>}
          {any && !side && <button type="button" className="nt-btn nt-only-narrow" onClick={onNew}><Icon name="plus" />{t("notes.new")}</button>}
        </span>
      </div>
      {above}
      <div className="nt-text">
        {waiting > 0 && firstWaiting && (
          <button type="button" className="nt-sug-count" onClick={() => onOpen(firstWaiting)}>
            <span className="nt-dot" />{t("notes.sug.count", { n: waiting })}
          </button>
        )}
        {compiling && <p className="nt-hint nt-running"><Icon name="zirma" />{t("notes.kept.running")}</p>}
        {pages.length ? <div className="nt-recent">{DAYS.map((day) => {
          const ofDay = rows.filter((row) => row.day === day);
          return ofDay.length > 0 && <section key={day} className="nt-day" aria-label={t(`notes.day.${day}`)}>
            <h3>{t(`notes.day.${day}`)}</h3>
            {ofDay.map(({ one, at: time }) => {
              const path = pathOf(one.id);
              return (
                <button type="button" key={one.id} className="nt-row" onClick={() => onOpen(one.id)}>
                  <PageGlyph name={one.icon} />
                  <span className="nt-row-name">{path.length > 0 && <span className="nt-row-path">{path.map((part) => <Fragment key={part}>{part}<i>/</i></Fragment>)}</span>}{one.title}</span>
                  {one.zirma && <span className="nt-tag">{t("notes.tag")}</span>}
                  <span className="nt-row-first"><span>{one.first}</span></span>
                  {one.materials && <span className="nt-row-kinds" role="img" aria-label={one.materials.map((kind) => t(`notes.kind.${kind}`)).join(", ")}>
                    {one.materials.map((kind) => <Icon key={kind} name={MARK[kind]} />)}
                  </span>}
                  <span className="nt-row-when">{time}</span>
                </button>
              );
            })}
          </section>;
        })}
          {pages.length > limit && <button type="button" className="nt-btn" onClick={onMore}>{t("notes.moreRecent")}</button>}
        </div> : <div className="nt-empty"><p>{t("notes.empty")}</p><p className="nt-hint nt-drop-hint">{t("notes.home.hint")}</p><button type="button" className="nt-btn nt-pri" onClick={onNew}><Icon name="plus" />{t("notes.new")}</button></div>}
      </div>
    </div>
  );
}
