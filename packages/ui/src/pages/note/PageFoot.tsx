/** Under a page's words: the previous and next page beside it, the conversations about it (notes-agent.md §3.1), and
 * the pages that mention it. */
import type { NotePage, PageDetail } from "@zirma/module-notes/types";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { Icon } from "../../shell/icons.tsx";
import { TALKS_ID } from "../../shell/pageTalks.ts";
import { ago } from "../../shell/talkTime.ts";
import { PageGlyph } from "./pageIcons.tsx";

export function PageFoot({ previous, next, talks, mentions, onOpen }: {
  previous: NotePage | null; next: NotePage | null;
  /** The conversations about this page, when it has any. */
  talks: PageLine["talks"] | null;
  mentions: PageDetail["mentions"];
  onOpen(id: string): void;
}) {
  const stepLabel = (to: NotePage, key: "previous" | "next") => t(`notes.${key}To`, { to: to.title });
  return <>
    {(previous || next) && <nav className="nt-steps" aria-label={t("notes.steps")}>
      {previous ? <button type="button" className="nt-step nt-prev" onClick={() => onOpen(previous.id)} aria-label={stepLabel(previous, "previous")} title={stepLabel(previous, "previous")}><Icon name="back" /><span>{previous.title}</span></button> : <span />}
      {next && <button type="button" className="nt-step nt-next" onClick={() => onOpen(next.id)} aria-label={stepLabel(next, "next")} title={stepLabel(next, "next")}><span>{next.title}</span><Icon name="forward" /></button>}
    </nav>}
    {talks && <div className="nt-sec nt-talks" id={TALKS_ID}><h3>{t("notes.talks")}</h3>
      {talks.list.map((one) => (
        <button type="button" key={one.id} className="nt-link-row nt-talk" aria-current={one.id === talks.current ? "true" : undefined} onClick={() => talks.open(one.id)}>
          <span className="nt-square" aria-hidden="true" /><span className="nt-talk-title">{one.title}</span>
          {one.how !== "asked" && <span className="nt-how" title={t(one.how === "cited" ? "notes.talks.cited" : "notes.talks.wrote")} aria-label={t(one.how === "cited" ? "notes.talks.cited" : "notes.talks.wrote")}><Icon name={one.how === "cited" ? "link" : "write"} /></span>}
          <span className="nt-ago">{ago(one.updatedAt)}</span>
        </button>
      ))}
      <button type="button" className="nt-link-row nt-talk nt-talk-new" onClick={talks.fresh}><Icon name="plus" /><span>{t("notes.talks.new")}</span></button>
    </div>}
    {mentions.length > 0 && <div className="nt-sec"><h3>{t("notes.mentions")}</h3>{mentions.map((one) => (
      <button type="button" key={one.id} className="nt-link-row" onClick={() => onOpen(one.id)}><PageGlyph name={one.icon} /><span>{one.title}</span>{one.zirma && <span className="nt-tag">{t("notes.tag")}</span>}</button>
    ))}</div>}
  </>;
}
