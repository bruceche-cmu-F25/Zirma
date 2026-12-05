/** What becomes a todo without the user writing it, behind a button on the todo page: calendar events (which ones),
 * and what Zirma picks out of mail (an automation, switched on and off here and run on its schedule); with the words
 * a day off on the calendar is named by. A change that did not work is said in the panel, which covers the page's
 * own line on a phone. */
import { useEffect, useState } from "react";
import type { Automation } from "@zirma/protocol";
import type { CalendarMode } from "@zirma/module-todo/types";
import { useClient } from "../../client.tsx";
import { opResult } from "../../failure.ts";
import { t, type Key } from "../../i18n/index.ts";
import { useProblem } from "../../shell/Problem.tsx";
import { Select } from "../../shell/Select.tsx";

const MODES: CalendarMode[] = ["off", "allday", "all"];

export function Sources({ mode, words, picking }: { mode: CalendarMode; words: string[]; picking?: Automation }) {
  const api = useClient();
  const [word, setWord] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useProblem();
  /** One change at a time; the panel's line is cleared as it starts and says why it did not work, a refusal too. */
  const act = (action: () => Promise<unknown>, then?: () => void) => {
    setBusy(true);
    setProblem(null);
    action().then(() => then?.()).catch((reason: unknown) => setProblem(reason)).finally(() => setBusy(false));
  };
  const sources = (change: { fromCalendar: CalendarMode } | { offWords: string[] }, then?: () => void) =>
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
          <p className="quiet">{t("todo.daysOffHint")}</p>
          {/* The words a day off is named by: the user's own list (samples until they change it). */}
          <div className="off-words" role="group" aria-label={t("todo.offWords")}>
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
          </div>
          {problem && <p className="problem small" role="alert">{problem}</p>}
        </div>
      )}
    </div>
  );
}
