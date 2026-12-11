/** What becomes a todo without the user writing it, behind a button on the todo page: calendar events (which ones,
 * and from which calendars: one the user only follows, a school's term dates, is switched off here), and what Zirma
 * picks out of mail (an automation, switched on and off here and run on its schedule); with the words a day off on
 * the calendar is named by, folded to one line until opened. A change that did not work is said in the panel, which
 * covers the page's own line on a phone. */
import { useEffect, useState } from "react";
import type { Automation } from "@zirma/protocol";
import type { CalendarSource } from "@zirma/module-calendar/types";
import { calendarKey, type CalendarMode } from "@zirma/module-todo/types";
import { useClient } from "../../client.tsx";
import { opResult } from "../../failure.ts";
import { t, type Key } from "../../i18n/index.ts";
import { useProblem } from "../../shell/Problem.tsx";
import { Select } from "../../shell/Select.tsx";
import { useAction } from "../../shell/useAction.ts";
import { Icon } from "../../shell/icons.tsx";
import { calendarName } from "../../calendarName.ts";

const MODES: CalendarMode[] = ["off", "allday", "all"];

export function Sources({ mode, words, skip, calendars, picking }: { mode: CalendarMode; words: string[]; skip: string[]; calendars: readonly CalendarSource[]; picking?: Automation }) {
  const api = useClient();
  const [word, setWord] = useState("");
  const [open, setOpen] = useState(false);
  const [wordsOpen, setWordsOpen] = useState(false);
  // Every calendar of every account, by name; a switch each when there is more than one to choose between.
  const books = calendars.flatMap((source) => source.calendars.map((calendar) => ({ key: calendarKey(source.account, calendar.id), name: calendarName(calendar.name, source.account), account: source.account })));
  const [problem, setProblem] = useProblem();
  const { busy, act: run } = useAction(setProblem);
  /** One change at a time; the panel's line is cleared as it starts and says why it did not work, a refusal too. */
  const act = (action: () => Promise<unknown>, then?: () => void) => void run(async () => { await action(); then?.(); });
  const sources = (change: { fromCalendar: CalendarMode } | { offWords: string[] } | { skipCalendars: string[] }, then?: () => void) =>
    act(() => api.op("todo.sources", change).then(opResult), then);
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => { if (!(event.target as Element).closest?.(".todo-sources, .choice-menu")) setOpen(false); };
    const escape = (press: KeyboardEvent) => { if (press.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", escape); };
  }, [open]);
  return (
    <div className="todo-sources">
      <button type="button" className="chip" aria-expanded={open} onClick={() => { setOpen(!open); setProblem(null); }} title={t("todo.sources")} aria-label={t("todo.sources")}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h8M15 6h1M4 14h2M9 14h7" /><circle cx="13.5" cy="6" r="1.5" /><circle cx="7.5" cy="14" r="1.5" /></svg>
        <span className="todo-sources-word">{t("todo.sourcesShort")}</span>
      </button>
      {open && (
        <div className="todo-sources-pop" role="group" aria-label={t("todo.sources")}>
          <span className="todo-pick">
            <span>{t("todo.src.calendar")}</span>
            <Select className="tag area-pick" value={mode} disabled={busy} label={t("todo.src.calendarWhich")}
              onChange={(next) => sources({ fromCalendar: next as CalendarMode })}
              options={MODES.map((candidate) => ({ value: candidate, label: t(`todo.src.cal.${candidate}` as Key) }))} />
          </span>
          {mode !== "off" && books.length > 1 && (
            <ul className="todo-books" aria-label={t("todo.src.calendars")}>
              {books.map((book) => {
                const on = !skip.includes(book.key);
                return (
                  <li key={book.key} className="todo-pick" title={book.account}>
                    <span className="todo-book">{book.name}</span>
                    <button type="button" className="switch" role="switch" aria-checked={on} disabled={busy} aria-label={t("todo.src.fromBook", { name: book.name })}
                      onClick={() => sources({ skipCalendars: on ? [...skip, book.key] : skip.filter((key) => key !== book.key) })} />
                  </li>
                );
              })}
            </ul>
          )}
          {picking && (
            <span className="todo-pick">
              <span>{t("todo.src.mail")}</span>
              <span className="grow" />
              {picking.enabled && <span className="quiet">{picking.schedule.at}</span>}
              <button type="button" className="switch" role="switch" aria-checked={picking.enabled} disabled={busy} aria-label={t("todo.src.mailPick")} title={t("todo.src.mailPick")}
                onClick={() => act(() => api.updateAutomation(picking.id, { enabled: !picking.enabled }))} />
              <button type="button" className="pick-now" disabled={busy} onClick={() => act(() => api.runAutomation(picking.id))}>{t("todo.src.pickNow")}</button>
            </span>
          )}
          <button type="button" className="todo-pick todo-words-toggle" aria-expanded={wordsOpen} onClick={() => setWordsOpen(!wordsOpen)}>
            <span>{t("todo.offWords")}</span>
            <span className="grow" />
            <span className="quiet">{words.length}</span>
            <Icon name="down" />
          </button>
          {wordsOpen && <p className="quiet">{t("todo.daysOffHint")}</p>}
          {/* The words a day off is named by: the user's own list (samples until they change it). */}
          {wordsOpen && <div className="off-words" role="group" aria-label={t("todo.offWords")}>
            {words.map((one) => (
              <span key={one} className="off-word">{one}
                <button type="button" aria-label={t("todo.offWords.remove", { word: one })} disabled={busy}
                  onClick={() => sources({ offWords: words.filter((other) => other !== one) })}>×</button>
              </span>
            ))}
            <form onSubmit={(event) => {
              event.preventDefault();
              const next = word.trim();
              if (next) sources({ offWords: [...words, next] }, () => setWord(""));
            }}>
              <input value={word} maxLength={40} placeholder={t("todo.offWords.add")} aria-label={t("todo.offWords.add")} disabled={busy} onChange={(event) => setWord(event.target.value)} />
            </form>
          </div>}
          {problem && <p className="problem small" role="alert">{problem}</p>}
        </div>
      )}
    </div>
  );
}
