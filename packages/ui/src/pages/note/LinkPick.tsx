/** 「从链接里选」 (docs/design/links-notes.md §2): the links saved in Links, to put some in the page. A card over the
 * blurred page (item cards are pop-ups): a search field, then the saved links one to a row, the latest first; a row
 * pressed is chosen, and 「放进来」 puts the chosen ones where the cursor was, a web page as its card and a video as its
 * cover, as if each address had been pasted on a line of its own. Nothing more happens: Zirma writes from one when its
 * square is pressed.
 *
 * The links come from the Links module's snapshot, handed in by the notes page (page.tsx), as the notes page is
 * handed the todos: the notes know nothing else of Links. */
import { useMemo, useState } from "react";
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { linkMatches, type PickLink } from "./pickLinks.ts";

export type { PickLink };

/** How many rows show at once: the newest, or the best matches. */
const SHOWN = 80;

export function LinkPick({ links, title, onPut, onClose }: {
  links: readonly PickLink[];
  /** What the card is called: 「从链接里选」 into a page, 「从链接导入」 as pages of their own. */
  title?: string;
  /** The chosen links, in the order they were chosen. */
  onPut(chosen: readonly PickLink[]): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const shown = useMemo(() => [...links].sort((a, b) => b.savedAt.localeCompare(a.savedAt)).filter((link) => linkMatches(link, query)).slice(0, SHOWN), [links, query]);
  const toggle = (id: string) => setChosen((was) => (was.includes(id) ? was.filter((one) => one !== id) : [...was, id]));
  const put = () => { const byId = new Map(links.map((link) => [link.id, link])); onPut(chosen.map((id) => byId.get(id)!).filter(Boolean)); };

  return (
    <Pop onClose={onClose}>
      <div className="ev-edit nt-linkpick" role="dialog" aria-modal="true" aria-label={title ?? t("notes.links.title")}>
        <div className="ev-card-head"><b>{title ?? t("notes.links.title")}</b><button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>×</button></div>
        {links.length === 0 ? <p className="quiet">{t("notes.links.none")}</p> : <>
          <label className="nt-linkpick-find">
            <Icon name="search" />
            <input value={query} autoFocus placeholder={t("notes.links.find")} aria-label={t("notes.links.find")} maxLength={200}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing && chosen.length) { event.preventDefault(); put(); } }} />
          </label>
          {shown.length === 0 ? <p className="quiet">{t("notes.links.nothing")}</p> : (
            <ul className="nt-linkpick-list" role="listbox" aria-multiselectable="true" aria-label={t("notes.links.title")}>
              {shown.map((link) => (
                <li key={link.id} role="option" aria-selected={chosen.includes(link.id)}>
                  <button type="button" onClick={() => toggle(link.id)}>
                    <Icon name={link.video ? "video" : "globe"} />
                    <span className="nt-linkpick-words">
                      <span className="nt-linkpick-title">{link.title}</span>
                      <small>{[link.site, link.topic].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span className="nt-linkpick-tick" aria-hidden="true">{chosen.includes(link.id) ? <Icon name="check" /> : null}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>}
        <div className="ev-foot">
          <span className="quiet">{chosen.length ? t("notes.links.chosen", { n: chosen.length }) : t("notes.links.hint")}</span>
          <button type="button" className="nt-btn nt-pri" disabled={!chosen.length} onClick={put}>{t("notes.links.put")}</button>
        </div>
      </div>
    </Pop>
  );
}
