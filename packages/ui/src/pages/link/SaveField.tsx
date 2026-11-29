/** The field on top of the Links page (useLinkField): search, or an address to keep, with what will be kept under it. */
import type { RefObject } from "react";
import type { Area } from "@zirma/protocol";
import type { Topic } from "@zirma/module-links/types";
import { t, type Key } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { platformName } from "./model.tsx";
import { TopicPill } from "./TopicPick.tsx";
import type { LinkField } from "./useLinkField.ts";

export function SaveField({ field, input, topics, areas, busy, scope }: {
  field: LinkField; input: RefObject<HTMLInputElement | null>; topics: Topic[]; areas: Area[]; busy: boolean;
  /** The node a search is kept to, by name. */
  scope: string | null;
}) {
  const { found, kind, pick, draft } = field;
  return <>
    <div className="lk-save">
      <form className="add-bar lk-field" role="search" onSubmit={(event) => { event.preventDefault(); field.save(); }}>
        <Icon name={found ? "link" : "search"} />
        {scope !== null && <span className="lk-scope">{t("links.search.in", { name: scope })}
          <button type="button" aria-label={t("links.search.everywhere")} onClick={field.everywhere}><Icon name="close" /></button></span>}
        <input ref={input} className="add-text" value={draft} maxLength={2400} spellCheck={false} placeholder={t("links.field")} aria-label={t("links.field")}
          onChange={(event) => field.type(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Escape" && draft) { event.preventDefault(); field.clear(); } }} />
        {found && <span className="add-pills"><TopicPill topics={topics} areas={areas} pick={pick} onPick={field.setPick} /></span>}
        {found && <button type="submit" className="add-go" disabled={busy}>{t("links.save")}</button>}
      </form>
    </div>
    {found && kind && (
      <p className="lk-will">
        <span className="tag" data-k="gray">{t(`links.type.${kind.type}` as Key)}</span>
        <span>{platformName(kind.platform) ?? kind.host}</span>
        {found.title && <span className="lk-share-title">{found.title}</span>}
        {found.note && <span className="lk-note">{found.note}</span>}
        {"topic" in pick && <span className="tag" data-k="zirma">{pick.topic} · {t("links.topic.isNew")}</span>}
      </p>
    )}
  </>;
}
