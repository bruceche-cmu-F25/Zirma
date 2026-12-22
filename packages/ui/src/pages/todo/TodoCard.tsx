/** A todo's card, over the blurred page as an event's is on the calendar: its title to rename, its day and hour, what
 * repeats, its area, where it came from, and keeping, starting or deleting it. */
import { useState } from "react";
import type { Area } from "@zirma/protocol";
import type { TodoOp } from "@zirma/module-todo/types";
import { useChanged } from "../../changed.ts";
import { PickerPill } from "../../shell/AddBar.tsx";
import { OutLink } from "../../markdown/Linked.tsx";
import { t } from "../../i18n/index.ts";
import { Pop } from "../../shell/Pop.tsx";
import { useRun } from "../../shell/useRun.ts";
import { addDays, between, md, span, weekdayName } from "../../shell/days.ts";
import { addedDay, dueLabel, dueTime, notYet, noteItem, originLong, originOf, quickDays, repeatLabel, streakOf, type Item, type OnError } from "./model.ts";
import { Icon, KeepDrop, Lead } from "./parts.tsx";

export function TodoCard({ todo, today, all, areas, now, go, onClose, onError, onSay }: { todo: Item; today: string; all: Item[]; areas: Area[]; now: number; go?(page: string, item?: string): void; onClose(): void; onError: OnError; onSay?: () => void }) {
  const { busy, run } = useRun<TodoOp>(onError);
  const [title, setTitle] = useState(todo.title);
  const [confirming, setConfirming] = useState(false);
  if (useChanged(todo.title)) setTitle(todo.title);
  const patch = (change: Record<string, unknown>) => void run("todo.update", { id: todo.id, revision: todo.revision, patch: change });
  const saveTitle = () => { const next = title.trim(); if (next && next !== todo.title) patch({ title: next }); else setTitle(todo.title); };
  const area = areas.find((candidate) => candidate.id === todo.area);
  const repeat = todo.source?.repeat;
  const streak = streakOf(todo, all);
  const due = dueTime(todo);
  const left = due !== null && !todo.done && !repeat && todo.at ? (due - now) / 60_000 : null;
  const days: Array<[string, string]> = [...quickDays(today), ["", t("todo.noDate")]];
  const origin = originOf(todo);
  const age = between(addedDay(todo), today);
  return (
    <Pop onClose={onClose}>
      <div className="ev-edit todo-card" data-k={area?.k} role="dialog" aria-modal="true" aria-label={todo.title}>
        <div className="todo-card-head">
          <Lead todo={todo} today={today} onError={onError} />
          <textarea className="todo-card-title" value={title} rows={1} maxLength={500} aria-label={t("todo.titleOf")} disabled={busy}
            onChange={(event) => setTitle(event.target.value)} onBlur={saveTitle}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); (event.target as HTMLTextAreaElement).blur(); } }} />
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>×</button>
        </div>

        <div className="todo-fact">
          <Icon name="cal" />
          <div>
            <p>
              {todo.due ? <>{dueLabel(todo, today)} · {md(todo.due)} {weekdayName(todo.due)}{!todo.at && !todo.startDate ? ` · ${t("todo.allDay")}` : ""}</> : t("todo.noDate")}
              {left !== null && <span className="quiet"> · {left < 0 ? t("todo.late", { span: span(left) }) : t("todo.left", { span: span(left) })}</span>}
            </p>
            {!repeat && !todo.done && (
              <div className="todo-card-row">
                {days.map(([date, word]) => (
                  <button type="button" key={word} className="mini" aria-pressed={(todo.due ?? "") === date && !todo.startDate} disabled={busy}
                    onClick={() => patch(date ? { due: date, startDate: "" } : { due: "", startDate: "" })}>{word}</button>
                ))}
                <PickerPill type="date" icon="day" value={todo.due ?? ""} empty={t("todo.pickDay")} text={todo.due ? md(todo.due) : undefined} label={t("todo.due")} onChange={(value) => patch({ due: value, ...(value ? {} : { startDate: "" }) })} />
                {todo.due && <PickerPill type="time" icon="hour" value={todo.at ?? ""} empty={t("todo.pickHour")} label={t("todo.at")} onChange={(value) => patch({ at: value })} />}
              </div>
            )}
          </div>
        </div>

        {repeat && (
          <div className="todo-fact">
            <Icon name="repeat" />
            <div>
              <p>{repeatLabel(repeat)}{streak > 0 && <span className="quiet"> · {t("todo.streak", { n: streak })}</span>}</p>
              {repeat.days.length >= 7 && (
                <span className="streak" aria-hidden="true">
                  {Array.from({ length: 14 }, (_, index) => { const day = addDays(todo.due!, index - 14); return <i key={day} data-on={streak >= 14 - index || undefined} data-today={day === today || undefined} />; })}
                </span>
              )}
              {notYet(todo, today) && <p className="quiet">{t("todo.notYet", { date: dueLabel(todo, today) ?? "" })}</p>}
            </div>
          </div>
        )}

        <div className="todo-fact">
          <svg className="ti" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 3.5h6l7 7-6 6-7-7z" /><circle cx="7" cy="7" r="1" /></svg>
          <div className="todo-card-row">
            {areas.map((candidate) => (
              <button type="button" key={candidate.id} className="mini" data-k={candidate.k} aria-pressed={todo.area === candidate.id} disabled={busy}
                onClick={() => patch({ area: todo.area === candidate.id ? "" : candidate.id })}>{candidate.name}</button>
            ))}
          </div>
        </div>

        <div className="todo-fact">
          <Icon name={origin} />
          <div>
            <p>
              {originLong(todo)}
              {todo.source?.link && <> · <OutLink href={todo.source.link}>{t("todo.openSource")}</OutLink></>}
              {todo.source?.kind === "note" && go && <> · <button type="button" className="todo-note-link" onClick={() => go("note.list", noteItem(todo.source!.ref))}>{t("todo.openNote")}</button></>}
            </p>
            <p className="quiet">{t("todo.addedOn", { date: md(addedDay(todo)) })}{age >= 1 && !todo.done ? ` · ${t("todo.daysAgo", { n: age })}` : ""}</p>
            {/* The sentence it was typed as, kept when the title was made the thing itself (one-line.md 2.2). */}
            {todo.said && todo.said !== todo.title && <p className="quiet">{t("todo.said", { words: todo.said })}</p>}
          </div>
        </div>

        {todo.url && (
          <div className="todo-fact"><Icon name="link" /><p className="todo-card-url"><OutLink href={todo.url}>{todo.url}</OutLink></p></div>
        )}

        <div className="todo-card-foot">
          {todo.suggested
            ? <KeepDrop todo={todo} onError={onError} />
            : !todo.done && <button type="button" className="mini" aria-pressed={todo.status === "doing"} disabled={busy} onClick={() => patch({ status: todo.status === "doing" ? "todo" : "doing" })}>{t("todo.doing")}</button>}
          {/* Words about it go in the line under the page: the card steps aside. */}
          {onSay && !todo.suggested && !todo.done && <button type="button" className="mini" disabled={busy} onClick={onSay}>{t("say.open")}</button>}
          <span className="grow" />
          {!todo.suggested && (
            <button type="button" className={confirming ? "mini danger" : "mini quiet-danger"} disabled={busy}
              onClick={() => { if (!confirming) return setConfirming(true); void run("todo.delete", { id: todo.id, revision: todo.revision }, onClose); }}>
              {confirming ? t("todo.confirmDelete", { title: "" }).replace(/[“”「」]/g, "").trim() : t("todo.deleteShort")}
            </button>
          )}
        </div>
      </div>
    </Pop>
  );
}
