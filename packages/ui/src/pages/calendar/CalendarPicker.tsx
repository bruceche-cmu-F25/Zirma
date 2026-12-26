import { useRef, useState } from "react";
import type { CalendarSource } from "@zirma/module-calendar/types";
import { t } from "../../i18n/index.ts";
import { calendarName } from "../../calendarName.ts";
import { Icon } from "../../shell/icons.tsx";
import { usePressAway } from "../../shell/useMenu.ts";

/** At most this many colour dots on the button; the card has every calendar. */
const DOTS = 4;

/** Which calendars are shown. They are set once and then left alone, so they are not a row of the page: a small
 * button at the end of the source's row (their colours, and how many are on when some are off), and a card of them
 * under it. */
export function CalendarPicker({ sources, hidden, onToggle }: { sources: CalendarSource[]; hidden: ReadonlySet<string>; onToggle(key: string): void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  usePressAway(open, root, () => setOpen(false));
  const all = sources.flatMap((source) => source.calendars.map((calendar) => ({ ...calendar, key: `${source.account}|${calendar.id}` })));
  const on = all.filter((calendar) => !hidden.has(calendar.key)).length;
  const mark = (calendar: (typeof all)[number]) => (
    <span key={calendar.key} className={hidden.has(calendar.key) ? "mark dim" : "mark"} data-k={calendar.varied ? undefined : calendar.k} data-varied={calendar.varied || undefined} />
  );
  return (
    <div className="cal-pick" ref={root}>
      <button type="button" className="cal-pick-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`${t("cal.calendars")} ${on}/${all.length}`} onClick={() => setOpen(!open)}>
        <span className="cal-dots">{all.slice(0, DOTS).map(mark)}</span>
        <span className="cal-pick-name">{t("cal.calendars")}</span>
        {on < all.length && <span className="count">{on}/{all.length}</span>}
        <Icon name="down" />
      </button>
      {open && (
        <div className="cal-card" role="menu" aria-label={t("cal.calendars")}>
          {sources.map((source) => (
            <div key={source.account} role="group" aria-label={source.name ?? source.account}>
              {sources.length > 1 && <p className="cal-card-label" title={source.account}>{source.name ?? source.account}</p>}
              {source.calendars.map((calendar) => {
                const item = { ...calendar, key: `${source.account}|${calendar.id}` };
                return (
                  <button type="button" key={item.key} role="menuitemcheckbox" aria-checked={!hidden.has(item.key)} onClick={() => onToggle(item.key)} title={t("cal.hide", { name: calendarName(calendar.name, source.account) })}>
                    {mark(item)}<span>{calendarName(calendar.name, source.account)}</span><Icon name="check" />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
