/** Getting around the mailbox: its places (in the app's sidebar, or as buttons above the list), the toolbar, and
 * the category of mail shown. */
import { useId } from "react";
import { createPortal } from "react-dom";
import type { MailSnapshot } from "@zirma/module-mail/types";
import { SourceBar } from "../../shell/SourceBar.tsx";
import { Icon } from "../../shell/icons.tsx";
import { Select } from "../../shell/Select.tsx";
import { t } from "../../i18n/index.ts";
import { CATEGORIES, FILTERS, FILTER_ICONS, type CategoryFilter, type Filter } from "./model.ts";
import { PhoneMailSelect } from "./parts.tsx";
import type { MailView } from "./useMailView.ts";

type Places = Pick<MailView, "filter" | "chooseView"> & { count(view: Filter): number };

/** In the sidebar: a new letter on top, then the places with their counts (workspace-architecture.md §6). */
export function MailPlaces({ side, view, hasViews, onNew }: { side: HTMLElement; view: Places; hasViews: boolean; onNew(): void }) {
  return createPortal(
    <nav className="st-list" aria-label={t("mail.filters")}>
      <button type="button" className="st-node" onClick={onNew}><span className="st-space" /><Icon name="plus" /><span className="st-name">{t("mail.new")}</span></button>
      {hasViews && FILTERS.map(([id, label]) => (
        <button type="button" key={id} className="st-node" aria-current={view.filter === id ? "true" : undefined} onClick={() => view.chooseView(id)}>
          <span className="st-space" /><Icon name={FILTER_ICONS[id]} /><span className="st-name">{t(label)}</span><span className="st-count">{view.count(id) || ""}</span>
        </button>
      ))}
    </nav>,
    side,
  );
}

interface ToolbarProps {
  view: Places & Pick<MailView, "category" | "chooseCategory">;
  sources: MailSnapshot["sources"];
  hasViews: boolean;
  /** The places are in the sidebar, so a new letter is started there. */
  inSide: boolean;
  /** "A new email" is what the bar under the page is about. */
  asking: boolean;
  onAsk(): void;
  onNew(): void;
}

const sourceBar = (sources: MailSnapshot["sources"]) => <SourceBar module="mail" mark="gmail" sources={sources} notConnected={t("src.notConnected.mail")} />;

export function MailToolbar({ sources, hasViews, inSide, asking, onAsk, onNew }: Omit<ToolbarProps, "view">) {
  return (
    <div className="mail-toolbar">
      {sourceBar(sources)}
      <div className="mail-toolbar-actions">
        {hasViews && <button type="button" className="mail-compose" aria-pressed={asking} onClick={onAsk}>{t("mail.compose")}</button>}
        {!inSide && <button type="button" className="mail-new" onClick={onNew}><Icon name="plus" />{t("mail.new")}</button>}
      </div>
    </div>
  );
}

/** A phone has one row: the place and the category as two menus, a new letter, and the rest behind "more". */
export function PhoneMailToolbar({ view, sources, hasViews, asking, onAsk, onNew }: Omit<ToolbarProps, "inSide">) {
  const moreId = useId();
  const needsConnection = !sources.length || sources.some((source) => source.error);
  return (
    <div className="mail-toolbar mail-phone-toolbar">
      <div className="mail-phone-row">
        {hasViews && <>
          <PhoneMailSelect label={t("mail.filters")} options={FILTERS} value={view.filter} onChange={view.chooseView} count={view.count} />
          {view.filter !== "drafts" && <PhoneMailSelect label={t("mail.category")} options={CATEGORIES} value={view.category} onChange={view.chooseCategory} />}
        </>}
        <button type="button" className="mail-phone-new" onClick={onNew} aria-label={t("mail.new")} title={t("mail.new")}><Icon name="write" /></button>
        {hasViews && <button type="button" popoverTarget={moreId} aria-label={t("mail.moreActions")} title={t("mail.moreActions")}><Icon name="more" /></button>}
      </div>
      {needsConnection && sourceBar(sources)}
      {hasViews && <div id={moreId} popover="auto" className="mail-phone-actions" role="group" aria-label={t("mail.moreActions")}>
        <div className="mail-phone-actions-head">
          <strong>{t("mail.moreActions")}</strong>
          <button type="button" popoverTarget={moreId} popoverTargetAction="hide" aria-label={t("common.close")}><Icon name="close" /></button>
        </div>
        <button type="button" className="mail-phone-draft" popoverTarget={moreId} popoverTargetAction="hide"
          aria-pressed={asking} onClick={onAsk}>{t("mail.compose")}</button>
        {!needsConnection && sourceBar(sources)}
      </div>}
    </div>
  );
}

/** Above the list on a wide page: the places (unless the sidebar has them) and the category. */
export function MailFilterBar({ view, inSide }: Pick<ToolbarProps, "view" | "inSide">) {
  return (
    <div className="mail-filterbar">
      {!inSide && <div className="mail-filters" role="group" aria-label={t("mail.filters")}>
        {FILTERS.map(([id, label]) => (
          <button type="button" key={id} aria-pressed={view.filter === id} onClick={() => view.chooseView(id)}>
            {t(label)} <span className="count">{view.count(id)}</span>
          </button>
        ))}
      </div>}
      {view.filter !== "drafts" && (
        <span className="mail-category">
          <span aria-hidden="true">{t("mail.category")}</span>
          <Select className="field-select" label={t("mail.category")} value={view.category} onChange={(next) => view.chooseCategory(next as CategoryFilter)}
            options={CATEGORIES.map(([id, label]) => ({ value: id, label: t(label) }))} />
        </span>
      )}
    </div>
  );
}
