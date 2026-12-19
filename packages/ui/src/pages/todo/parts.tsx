/** The small parts every view of the todo page draws a todo with: its check, the facts under its title, how long is
 * left, and the keep-or-drop of a suggestion. */
import { useState, type ReactNode } from "react";
import type { Area } from "@zirma/protocol";
import type { CalendarEvent } from "@zirma/module-calendar/types";
import type { TodoOp } from "@zirma/module-todo/types";
import { useClient } from "../../client.tsx";
import { t } from "../../i18n/index.ts";
import { CheckMark } from "../../shell/CheckMark.tsx";
import { useRun } from "../../shell/useRun.ts";
import { slipWhen } from "./said.ts";
import { useSaid } from "./useSaid.ts";
import { between, md, span } from "./days.ts";
import { localDate, localTime } from "../../time.ts";
import { dueLabel, dueTime, notYet, originLong, originOf, originShort, repeatLabel, STALE_DAYS, streakOf, waited, type DayOff, type Item, type OnError, type Origin } from "./model.ts";

/** What the list, the board and today's rail are all given. */
export interface ViewProps {
  open: Item[];
  suggested: Item[];
  all: Item[];
  today: string;
  now: number;
  areas: Area[];
  fresh: ReadonlySet<string>;
  /** Todos just ticked off, kept in the list while they are struck through and fold away (Todos.tsx LEAVE_MS). */
  leaving: ReadonlySet<string>;
  onLeave(id: string): void;
  daysOff: DayOff[];
  events: CalendarEvent[];
  onOpen(id: string): void;
  onError: OnError;
  /** A phone: one column, facts on one line under the title, lanes one at a time. */
  phone?: boolean;
}
/** How today's heading is drawn when it is more than a heading (on a phone: today's rail folded under it). */
export type TodayHeading = (title: ReactNode) => ReactNode;

const ICON: Record<Origin | "repeat" | "wait" | "link" | "off" | "cal" | "note", ReactNode> = {
  calendar: <path d="M3.5 5.5h13v11h-13zM3.5 8.5h13M7 3.5v3M13 3.5v3" />,
  mail: <><rect x="3" y="5" width="14" height="10.5" rx="2" /><path d="M3.5 6.5l6.5 4.5 6.5-4.5" /></>,
  zirma: <><path d="M10 2.8l6.2 3.6v7.2L10 17.2l-6.2-3.6V6.4z" /><path d="M10 10l6.2-3.6M10 10v7.2M10 10L3.8 6.4" /></>,
  you: <><circle cx="10" cy="7" r="3" /><path d="M4.5 16.5c.8-2.8 3-4.2 5.5-4.2s4.7 1.4 5.5 4.2" /></>,
  repeat: <><path d="M4.5 9a5.5 5.5 0 0 1 9.6-3.4L15.5 7M15.5 3.5V7H12M15.5 11a5.5 5.5 0 0 1-9.6 3.4L4.5 13M4.5 16.5V13H8" /></>,
  wait: <path d="M6 3.5h8M6 16.5h8M7 3.5c0 3.8 6 3.8 6 6.5s-6 2.7-6 6.5M13 3.5c0 3.8-6 3.8-6 6.5s6 2.7 6 6.5" />,
  link: <path d="M8.5 11.5l3-3M7 9.5L5.5 11a2.5 2.5 0 0 0 3.5 3.5L10.5 13M13 10.5l1.5-1.5A2.5 2.5 0 0 0 11 5.5L9.5 7" />,
  off: <><circle cx="10" cy="10" r="3" /><path d="M10 3v1.5M10 15.5V17M3 10h1.5M15.5 10H17M5 5l1 1M14 14l1 1M5 15l1-1M14 6l1-1" /></>,
  cal: <path d="M3.5 5.5h13v11h-13zM3.5 8.5h13M7 3.5v3M13 3.5v3" />,
  note: <path d="M5 3.5h7l3 3v10H5zM8 9.5h4M8 12.5h4" />,
};
export const Icon = ({ name }: { name: keyof typeof ICON }) => <svg className="ti" viewBox="0 0 20 20" aria-hidden="true">{ICON[name]}</svg>;

/** Under a day or an hour away (or past it): how long is left. Nothing for what repeats; its days come by themselves. */
export function Countdown({ todo, now }: { todo: Item; now: number }) {
  const due = dueTime(todo);
  if (todo.done || todo.suggested || due === null || todo.source?.repeat) return null;
  const minutes = (due - now) / 60_000;
  // A day without an hour has no clock to count down to: it only says, once past, how many days late it is.
  if (!todo.at) {
    const late = todo.due ? between(todo.due, localDate(new Date(now))) : 0;
    return late > 0 ? <span className="left" data-k="now"><i />{t("todo.late", { span: t("todo.span.d", { d: late }) })}</span> : null;
  }
  if (minutes > 1440) return null;
  const k = minutes < 0 || minutes <= 180 ? "now" : "warm";
  return <span className="left" data-k={k}><i />{minutes < 0 ? t("todo.late", { span: span(minutes) }) : t("todo.left", { span: span(minutes) })}</span>;
}

/** The small facts under a title: area, the days it runs over (unless the caller says them: `ownRange`), in progress,
 * repeat, where from, how long it has waited, a link. */
export function Meta({ todo, today, all, areas, hour, ownRange, children }: { todo: Item; today: string; all: Item[]; areas: Area[]; hour?: string | null; ownRange?: boolean; children?: ReactNode }) {
  const area = areas.find((candidate) => candidate.id === todo.area);
  const origin = originOf(todo);
  const streak = streakOf(todo, all);
  const days = waited(todo, today);
  const said = useSaid();
  const reading = said.reading.has(todo.id);
  return (
    <span className="todo-meta">
      {hour && <span className="hour">{hour}</span>}
      {children}
      {reading && <span className="working-label" role="status">{t("todo.reading")}</span>}
      {said.inCalendar.has(todo.id) && <span><Icon name="cal" />{t("todo.inCalendar")}</span>}
      {todo.suggested && <span className="by">{t("todo.g.suggested")}</span>}
      {area && <span className="tag" data-k={area.k}>{area.name}</span>}
      {!ownRange && todo.startDate && todo.due && todo.startDate !== todo.due && <span className="due">{md(todo.startDate)} – {md(todo.due)}</span>}
      {todo.status === "doing" && !todo.done && <span className="doing">{t("todo.doing")}</span>}
      {todo.plannedOn && !todo.done && <span className="due">{t("todo.planned", { date: md(todo.plannedOn) })}</span>}
      {todo.source?.repeat && !todo.done && (
        <span><Icon name="repeat" />{repeatLabel(todo.source.repeat)}{streak > 0 && ` · ${t("todo.streak", { n: streak })}`}</span>
      )}
      {origin !== "you" && <span className={origin === "zirma" ? "by" : undefined} title={originLong(todo)}>{origin !== "zirma" && <Icon name={origin} />}{originShort(todo)}</span>}
      {days >= STALE_DAYS && <span className="stale" title={t("todo.waitedLong", { n: days })}><Icon name="wait" />{t("todo.waited", { n: days })}</span>}
      {todo.url && <span><Icon name="link" />{t("todo.hasLink")}</span>}
    </span>
  );
}

export function Check({ todo, today, onError, onLeave }: { todo: Item; today: string; onError: OnError; onLeave?(id: string): void }) {
  // Ticked here before the home node answers, so the check draws at once; put back if it did not go through. Only
  // a check ticked here celebrates (data-pop): one already done when the list comes up is just drawn.
  const [ticked, setTicked] = useState(false);
  const { busy, run } = useRun<TodoOp>((problem) => { if (problem) setTicked(false); onError(problem); });
  const later = notYet(todo, today);
  const toggle = (row: HTMLElement | null) => {
    if (todo.done) {
      setTicked(false);
      return run("todo.update", { id: todo.id, revision: todo.revision, patch: { done: false } });
    }
    setTicked(true);
    if (onLeave) { row?.style.setProperty("--h", `${row.offsetHeight}px`); onLeave(todo.id); }
    return run("todo.complete", { id: todo.id, revision: todo.revision });
  };
  const checked = todo.done || ticked;
  return (
    <button type="button" className="check" role="checkbox" aria-checked={checked} disabled={busy || later} data-later={later || undefined} data-pop={ticked || undefined}
      onClick={(event) => { event.stopPropagation(); void toggle(event.currentTarget.closest("li")); }}
      aria-label={t(checked ? "todo.uncheck" : "todo.check", { title: todo.title })} title={later ? t("todo.notYet", { date: dueLabel(todo, today) ?? "" }) : undefined}>
      <CheckMark />
    </button>
  );
}

/** Zirma's suggestion: keep it as a todo, or drop it (it is not suggested again). */
export function KeepDrop({ todo, onError }: { todo: Item; onError: OnError }) {
  const { busy, run } = useRun<TodoOp>(onError);
  return (
    <span className="keep-drop" onClick={(event) => event.stopPropagation()}>
      <button type="button" className="keep" disabled={busy} onClick={() => void run("todo.accept", { id: todo.id, revision: todo.revision })} aria-label={t("todo.keepIt", { title: todo.title })}>{t("todo.keep")}</button>
      <button type="button" className="drop" disabled={busy} onClick={() => void run("todo.delete", { id: todo.id, revision: todo.revision })} aria-label={t("todo.dropIt", { title: todo.title })}>{t("todo.drop")}</button>
    </span>
  );
}

/** The event Zirma proposes for a line typed under the page, on the row of its todo: when it is, what it runs into,
 * and one tap to put it in the calendar or not (docs/design/one-line.md 2.4). A proposal that is more than that one
 * event (several steps, or an event that repeats) lists every step it would do, as the home node words them, so the
 * yes and the no are about exactly what is shown. Nothing where no event waits. */
export function Slip({ todo, today, onError }: { todo: Item; today: string; onError: OnError }) {
  const slip = useSaid().slips.get(todo.id);
  const api = useClient();
  const [busy, setBusy] = useState(false);
  if (!slip) return null;
  const decide = (action: () => Promise<unknown>) => {
    setBusy(true);
    onError(null);
    action().catch((problem: unknown) => onError(problem)).finally(() => setBusy(false));
  };
  const { steps } = slip.proposal;
  return (
    <span className="todo-slip" data-notice-item={`p:${slip.proposal.id}`} onClick={(event) => event.stopPropagation()}>
      {slip.alone ? (
        <span className="todo-slip-what">
          <Icon name="cal" />{slipWhen(slip.when, today)}
          {slip.start === "guessed" && "start" in slip.when && <span className="todo-slip-clash">{t("todo.slip.guessed", { time: localTime(slip.when.start) })}</span>}
          {slip.clash.length > 0 && <span className="todo-slip-clash">{t("todo.slip.clash", { names: slip.clash.map((name) => t("todo.slip.name", { name })).join(t("todo.slip.and")) })}</span>}
        </span>
      ) : (
        <ol className="todo-slip-all">
          {/* biome-ignore lint/suspicious/noArrayIndexKey: a proposal's steps have no ids, and never change places */}
          {steps.map((step, n) => <li key={n}>{step.preview}</li>)}
        </ol>
      )}
      <span className="keep-drop">
        {!slip.proposal.stale && (
          <button type="button" className="keep" disabled={busy} onClick={() => decide(() => api.accept(slip.proposal.id))} aria-label={slip.alone ? t("todo.slip.addIt", { title: todo.title }) : undefined}>
            {steps.length > 1 ? t("todo.slip.addN", { n: steps.length }) : t("todo.slip.add")}
          </button>
        )}
        <button type="button" className="drop" disabled={busy} onClick={() => decide(() => api.decline(slip.proposal.id))} aria-label={slip.alone ? t("todo.slip.noIt", { title: todo.title }) : undefined}>{steps.length > 1 ? t("todo.slip.noN") : t("todo.slip.no")}</button>
      </span>
    </span>
  );
}

/** A check, or the empty ring of what is only suggested. */
export const Lead = ({ todo, today, onError, onLeave }: { todo: Item; today: string; onError: OnError; onLeave?(id: string): void }) =>
  todo.suggested ? <span className="check" data-suggested aria-hidden="true" /> : <Check todo={todo} today={today} onError={onError} onLeave={onLeave} />;
