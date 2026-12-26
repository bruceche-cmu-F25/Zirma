/** Getting around the mailbox: its places (buttons above the list, or a menu on a phone), the toolbar, the category
 * of mail shown and, with more than one mailbox, which of them. Mail keeps the app sidebar's page list, like Calendar and Todos (workspace-architecture.md §6). */
import { useId, type ReactNode } from "react";
import type { MailSnapshot } from "@zirma/module-mail/types";
import { SourceBar } from "../../shell/SourceBar.tsx";
import { Icon } from "../../shell/icons.tsx";
import { Select } from "../../shell/Select.tsx";
import { t } from "../../i18n/index.ts";
import { CATEGORIES, FILTERS, type CategoryFilter, type Filter } from "./model.ts";
import { PhoneMailSelect } from "./parts.tsx";
import type { MailView } from "./useMailView.ts";

type Places = Pick<MailView, "filter" | "chooseView"> & { count(view: Filter): number };

interface ToolbarProps {
  view: Places & Pick<MailView, "category" | "chooseCategory" | "mailboxes" | "mailbox" | "chooseMailbox">;
  sources: MailSnapshot["sources"];
  hasViews: boolean;
  /** "A new email" is what the bar under the page is about. */
  asking: boolean;
  onAsk(): void;
  onNew(): void;
}

const sourceBar = (sources: MailSnapshot["sources"], children?: ReactNode) => (
  <SourceBar module="mail" mark="gmail" sources={sources} notConnected={t("src.notConnected.mail")}>{children}</SourceBar>
);

/** On a wide page, the same two rows as Calendar's: where the mail comes from, with the mailbox and the Gmail category
 * at its far end, then the places as one switch, and drafting and a new letter at the right. */
export function MailBars({ view, sources, hasViews, asking, onAsk, onNew }: ToolbarProps) {
  return (
    <div className="mail-toolbar">
      {sourceBar(sources, hasViews && view.filter !== "drafts" && (
        <span className="mail-picks">
          {view.mailboxes.length > 0 && <MailboxPick view={view} />}
          <MailCategory view={view} />
        </span>
      ))}
      <div className="mail-bar">
        {hasViews && <div className="mode-switch mail-filters" role="group" aria-label={t("mail.filters")}>
          {FILTERS.map(([id, label]) => (
            <button type="button" key={id} aria-pressed={view.filter === id} onClick={() => view.chooseView(id)}>
              {t(label)} <span className="count">{view.count(id)}</span>
            </button>
          ))}
        </div>}
        <div className="mail-bar-tools">
          {hasViews && <button type="button" className="chip mail-compose" aria-pressed={asking} onClick={onAsk}>{t("mail.compose")}</button>}
          <button type="button" className="new-pill mail-new" onClick={onNew}><Icon name="plus" /><span>{t("mail.new")}</span></button>
        </div>
      </div>
    </div>
  );
}

/** The Gmail category, a pill like Calendar's calendars. */
function MailCategory({ view }: Pick<ToolbarProps, "view">) {
  const shown = CATEGORIES.find(([id]) => id === view.category)?.[1];
  return (
    <span className="mail-category">
      <Select className="mail-category-pick" label={t("mail.category")} value={view.category} onChange={(next) => view.chooseCategory(next as CategoryFilter)}
        options={CATEGORIES.map(([id, label]) => ({ value: id, label: t(label) }))}>
        <span className="choice-value"><span className="mail-category-word">{t("mail.category")}</span>{shown && t(shown)}</span>
      </Select>
    </span>
  );
}

/** All the mailboxes, as a choice. */
const ALL = "";

/** Which mailbox is looked at, a pill beside the category: there only when there are two or more to choose among. */
function MailboxPick({ view }: Pick<ToolbarProps, "view">) {
  const shown = view.mailboxes.find((box) => box.account === view.mailbox)?.name ?? t("common.all");
  return (
    <span className="mail-mailbox">
      <Select className="mail-category-pick" label={t("mail.mailbox")} value={view.mailbox ?? ALL} onChange={(next) => view.chooseMailbox(next || null)}
        options={[{ value: ALL, label: t("common.all") }, ...view.mailboxes.map((box) => ({ value: box.account, label: box.name }))]}>
        <span className="choice-value"><span className="mail-category-word">{t("mail.mailbox")}</span><span className="mail-picked">{shown}</span></span>
      </Select>
    </span>
  );
}

/** A phone has one row: the place and the category as two menus, a new letter, and the rest behind "more". The row
 * has no room for a third menu, so which mailbox is looked at is behind "more" too; a dot on that button says one is. */
export function PhoneMailToolbar({ view, sources, hasViews, asking, onAsk, onNew }: ToolbarProps) {
  const moreId = useId();
  const needsConnection = !sources.length || sources.some((source) => source.error);
  const only = view.mailboxes.find((box) => box.account === view.mailbox);
  const more = only ? `${t("mail.moreActions")} · ${only.name}` : t("mail.moreActions");
  return (
    <div className="mail-toolbar mail-phone-toolbar">
      <div className="mail-phone-row">
        {hasViews && <>
          <PhoneMailSelect label={t("mail.filters")} options={FILTERS} value={view.filter} onChange={view.chooseView} count={view.count} />
          {view.filter !== "drafts" && <PhoneMailSelect label={t("mail.category")} options={CATEGORIES} value={view.category} onChange={view.chooseCategory} />}
        </>}
        <button type="button" className="mail-phone-new" onClick={onNew} aria-label={t("mail.new")} title={t("mail.new")}><Icon name="mailNew" /></button>
        {hasViews && <button type="button" popoverTarget={moreId} aria-label={more} title={more} data-narrowed={only ? true : undefined}><Icon name="more" /></button>}
      </div>
      {needsConnection && sourceBar(sources)}
      {hasViews && <div id={moreId} popover="auto" className="mail-phone-actions" role="group" aria-label={t("mail.moreActions")}>
        <div className="mail-phone-actions-head">
          <strong>{t("mail.moreActions")}</strong>
          <button type="button" popoverTarget={moreId} popoverTargetAction="hide" aria-label={t("common.close")}><Icon name="close" /></button>
        </div>
        <button type="button" className="mail-phone-draft" popoverTarget={moreId} popoverTargetAction="hide"
          aria-pressed={asking} onClick={onAsk}>{t("mail.compose")}</button>
        {view.mailboxes.length > 0 && view.filter !== "drafts" && (
          <div className="mail-phone-boxes" role="group" aria-label={t("mail.mailbox")}>
            <span className="mail-phone-boxes-word">{t("mail.mailbox")}</span>
            {[{ account: null, name: t("common.all") }, ...view.mailboxes].map((box) => (
              <button type="button" key={box.account ?? ALL} popoverTarget={moreId} popoverTargetAction="hide"
                aria-pressed={view.mailbox === box.account} onClick={() => view.chooseMailbox(box.account)}>
                <span>{box.name}</span><Icon name="check" />
              </button>
            ))}
          </div>
        )}
        {!needsConnection && sourceBar(sources)}
      </div>}
    </div>
  );
}
