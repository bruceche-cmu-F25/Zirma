/** Recent, where the notes open when no page is: the pages last written in, a line each, grouped by day, with the page
 * each is in before its name (the tree keeps the shape). Above them: Import, a batch of files put at the top, 规整,
 * and how many suggestions wait. */
import { Fragment, type ReactNode } from "react";
import type { NotePage } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { DAYS, dayOf, pathOf } from "./notesModel.ts";
import { PageGlyph } from "./pageIcons.tsx";

export function Recent({ pages, limit, any, side, waiting, firstWaiting, compiling, above, onOpen, onNew, onImport, onMore }: {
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
  onOpen(id: string): void; onNew(): void; onImport(): void; onMore(): void;
}) {
  const rows = pages.slice(0, limit).map((one) => ({ one, ...dayOf(one.mtime) }));
  return (
    <div className="nt-doc-wrap">
      <div className="nt-recent-head">
        <h1 className="nt-title-static">{t("notes.recent")}</h1>
        {/* The tree beside it has a New page row; folded into the drawer, the page needs its own. */}
        {any && !side && <button type="button" className="nt-btn nt-only-narrow" onClick={onNew}><Icon name="plus" />{t("notes.new")}</button>}
        <button type="button" className="nt-btn" onClick={onImport}><Icon name="import" />{t("notes.import.button")}</button>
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
                  <span className="nt-row-first">{one.first}</span>
                  <span className="nt-row-when">{time}</span>
                </button>
              );
            })}
          </section>;
        })}
          {pages.length > limit && <button type="button" className="nt-btn" onClick={onMore}>{t("notes.moreRecent")}</button>}
        </div> : <div className="nt-empty"><p>{t("notes.empty")}</p><button type="button" className="nt-btn nt-pri" onClick={onNew}><Icon name="plus" />{t("notes.new")}</button></div>}
      </div>
    </div>
  );
}
