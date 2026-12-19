/** The card that puts things from elsewhere in a page (docs/design/links-notes.md §2, notes-links-chats.md §4): over
 * the blurred page (item cards are pop-ups), a search field, then the things one to a row in the order given; a row
 * pressed is chosen, and 「放进来」 hands over the chosen ones in the order they were chosen. Links and conversations
 * each say what a row shows and what is typed matches (LinkPick.tsx, ChatPick.tsx); the card is the same. */
import { useMemo, useState } from "react";
import { t } from "../../i18n/index.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import "./pick-card.css";

/** How many rows show at once: the first, or the best matches. */
const SHOWN = 80;

/** What one row shows. */
export interface PickRow { icon: IconName; title: string; sub: string }

/** What the card says, in the caller's words. */
export interface PickWords { title: string; find: string; none: string; chosen(n: number): string; /** The button that hands them over; 「放进来」 when not said. */ put?: string }

export function PickCard<T extends { id: string }>({ items, row, matches, words, one = false, onPut, onClose }: {
  /** The things, in the order the card lists them. */
  items: readonly T[];
  row(item: T): PickRow;
  /** Whether everything typed is found in the thing. */
  matches(item: T, query: string): boolean;
  words: PickWords;
  /** One thing only: a row pressed is handed over at once, and there is no 「放进来」. */
  one?: boolean;
  onPut(chosen: readonly T[]): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const shown = useMemo(() => items.filter((item) => matches(item, query)).slice(0, SHOWN), [items, matches, query]);
  const toggle = (id: string) => setChosen((was) => (was.includes(id) ? was.filter((one) => one !== id) : [...was, id]));
  const put = () => { const byId = new Map(items.map((item) => [item.id, item])); onPut(chosen.map((id) => byId.get(id)!).filter(Boolean)); };

  return (
    <Pop onClose={onClose}>
      <div className="ev-edit nt-linkpick" role="dialog" aria-modal="true" aria-label={words.title}>
        <div className="ev-card-head"><b>{words.title}</b><button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>×</button></div>
        {items.length === 0 ? <p className="quiet">{words.none}</p> : <>
          <label className="nt-linkpick-find">
            <Icon name="search" />
            <input value={query} autoFocus placeholder={words.find} aria-label={words.find} maxLength={200}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                if (one && shown.length) { event.preventDefault(); onPut([shown[0]]); } else if (chosen.length) { event.preventDefault(); put(); }
              }} />
          </label>
          {shown.length === 0 ? <p className="quiet">{t("notes.links.nothing")}</p> : (
            <ul className="nt-linkpick-list" role="listbox" aria-multiselectable={!one} aria-label={words.title}>
              {shown.map((item) => (
                <PickItem key={item.id} row={row(item)} chosen={chosen.includes(item.id)} onPress={() => (one ? onPut([item]) : toggle(item.id))} />
              ))}
            </ul>
          )}
        </>}
        {!one && <div className="ev-foot">
          <span className="quiet">{chosen.length ? words.chosen(chosen.length) : t("notes.links.hint")}</span>
          <button type="button" className="nt-btn nt-pri" disabled={!chosen.length} onClick={put}>{words.put ?? t("notes.links.put")}</button>
        </div>}
      </div>
    </Pop>
  );
}

/** One row of a card that picks things (this one, OfferCard.tsx): what the thing is, and whether it is chosen. */
export function PickItem({ row, chosen, onPress }: { row: PickRow; chosen: boolean; onPress(): void }) {
  return (
    <li role="option" aria-selected={chosen}>
      <button type="button" onClick={onPress}>
        <Icon name={row.icon} />
        <span className="nt-linkpick-words">
          <span className="nt-linkpick-title">{row.title}</span>
          {row.sub && <small>{row.sub}</small>}
        </span>
        <span className="nt-linkpick-tick" aria-hidden="true">{chosen ? <Icon name="check" /> : null}</span>
      </button>
    </li>
  );
}
