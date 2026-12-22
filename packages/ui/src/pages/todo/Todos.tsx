/** The todo page: what is open, day by day with today beside it, or as a board, or what repeats as a week (the user
 * picks; the device keeps it). Its parts: days.ts and model.ts (what a todo and the days say, nothing drawn),
 * parts.tsx (what every view draws a todo with), one file per view, the card and the sources.
 *
 * The page has no field of its own to add a todo: a todo is typed in the line under the page, lands at once as
 * typed, and Zirma makes it right where it is (useSaid.ts, docs/design/one-line.md). */
import { useCallback, useMemo, useState } from "react";
import type { Area, Automation, CoreEvent, Proposal, Run } from "@zirma/protocol";
import type { CalendarSnapshot } from "@zirma/module-calendar/types";
import { SAMPLE_OFF_WORDS, type TodoSnapshot } from "@zirma/module-todo/types";
import { useClient } from "../../client.tsx";
import { t, type Key } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { todoChange } from "../../shell/say.ts";
import { PHONE, useMedia } from "../../shell/layout.ts";
import "./todos.css";
import "./todos-phone.css";
import { opResult } from "../../failure.ts";
import { useProblem } from "../../shell/Problem.tsx";
import { useNow } from "../../shell/useNow.ts";
import { stored, store } from "../../stored.ts";
import { md, weekdayName } from "../../shell/days.ts";
import { localDate, localTime } from "../../time.ts";
import { areaChips, daysOffIn, quickDays, type Item } from "./model.ts";
import { Check, type TodayHeading, type ViewProps } from "./parts.tsx";
import { SaidProvider, useSaidLine } from "../../shell/useSaid.ts";
import { DoorButton } from "../../shell/Door.tsx";
import { Board } from "./Board.tsx";
import { ByDay } from "./ByDay.tsx";
import { Sources } from "./Sources.tsx";
import { TodayProgress, TodayRail } from "./TodayRail.tsx";
import { TodoCard } from "./TodoCard.tsx";
import { Week } from "./Week.tsx";

type View = "list" | "board" | "week";

const VIEWS: Array<[View, Key]> = [["list", "todo.view.list"], ["board", "todo.view.board"], ["week", "todo.view.week"]];
const VIEW_KEY = "zirma.todo.view";
const savedView = (): View => { const view = stored(VIEW_KEY); return VIEWS.some(([id]) => id === view) ? view as View : "list"; };
/** How long a ticked todo stays in the list: its check fills and draws, its title is struck through, and after a
 * beat to see it the row folds away (todos.css `todo-leave`: 240ms after 560ms). With reduced motion it does not
 * fold: it goes once the check is seen. */
const LEAVE_MS = 800;
const LEAVE_REDUCED_MS = 260;

/** What Zirma is doing, as far as the page follows the lines typed under it (useSaid.ts). */
export interface TodoTalk { runs: readonly Run[]; proposals: readonly Proposal[]; receipts: Readonly<Record<string, CoreEvent[]>> }
const NO_TALK: TodoTalk = { runs: [], proposals: [], receipts: {} };

export function Todos({ snapshot, fresh, areas, automations, calendar, talk = NO_TALK, line, go }: { snapshot: TodoSnapshot; fresh: ReadonlySet<string>; areas: Area[]; automations?: Automation[]; calendar?: CalendarSnapshot; talk?: TodoTalk; line?: PageLine; go?(page: string, item?: string): void }) {
  const api = useClient();
  const [filter, setFilter] = useState<string>("all");
  const [error, setError] = useProblem();
  const [showDone, setShowDone] = useState(false);
  const [view, setView] = useState<View>(savedView);
  const [opened, setOpened] = useState<string | null>(null);
  const now = useNow(60_000);
  const phone = useMedia(PHONE);
  const { today, todos } = snapshot;
  /** Puts a todo in the line under the page: a day, an hour or "done" changes it at once (shell/say.ts); words that
   * say more go to Zirma with the todo. */
  const say = (todo: Item) => {
    if (!line) return;
    setOpened(null);
    line.attach({
      key: `todo:say:${todo.id}`, label: todo.title.length > 24 ? `${todo.title.slice(0, 23)}…` : todo.title, placeholder: t("say.placeholder"),
      chips: [...quickDays(today).map(([, word]) => word), t("say.done")],
      send: async (words) => {
        const change = todoChange(words, today, todo);
        if (!change) { await line.ask(t("say.goal.todo", { title: todo.title, text: words }), { id: `todo:${todo.id}`, title: todo.title.slice(0, 200) }); return; }
        opResult("done" in change
          ? await api.op("todo.complete", { id: todo.id })
          : await api.op("todo.update", { id: todo.id, patch: { ...change.patch, startDate: "" } }));
      },
    });
  };

  // A suggestion is not a todo until it is kept: it is drawn apart and counted nowhere.
  const shown = (todo: Item) => filter === "all" || (filter === "none" ? !todo.area : todo.area === filter);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());
  const leave = useCallback((id: string) => {
    setLeaving((was) => new Set(was).add(id));
    const wait = matchMedia("(prefers-reduced-motion: reduce)").matches ? LEAVE_REDUCED_MS : LEAVE_MS;
    window.setTimeout(() => setLeaving((was) => { const next = new Set(was); next.delete(id); return next; }), wait);
  }, []);
  const open = todos.filter((todo) => (!todo.done || leaving.has(todo.id)) && !todo.suggested);
  const suggested = todos.filter((todo) => todo.suggested && !todo.done);
  const chips = areaChips(areas, open, filter);
  const done = todos.filter((todo) => todo.done && !leaving.has(todo.id) && shown(todo)).sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")).slice(0, 30);
  // What repeats weekly (one todo each, from the calendar) can also be seen as a week.
  const weekly = open.filter((todo) => todo.source?.repeat?.days.length);
  const current: View = view === "week" && weekly.length === 0 ? "list" : view;
  const events = calendar?.events ?? [];
  const daysOff = useMemo(() => daysOffIn(events, snapshot.settings?.offWords ?? SAMPLE_OFF_WORDS), [events, snapshot.settings?.offWords]);

  const pickView = (next: View) => { setView(next); store(VIEW_KEY, next); };
  // A todo typed in the line under the page lands here as typed, in the area being looked at, and Zirma reads it.
  const said = useSaidLine({ line, ...talk, todos, calendar, today, area: areas.some((area) => area.id === filter) ? filter : undefined });
  const props: ViewProps = {
    open: open.filter(shown), suggested: suggested.filter(shown), all: todos, today, now, areas, fresh, leaving, onLeave: leave, daysOff, events,
    onOpen: setOpened, onError: setError, phone,
  };
  const openedTodo = todos.find((todo) => todo.id === opened);
  const nothing = props.open.length === 0 && props.suggested.length === 0;
  const todayHeading: TodayHeading | undefined = phone ? (heading) => (
    <details className="todo-summary">
      <summary className="todo-day-head" title={t("todo.restOfToday")}>
        {heading}
        <TodayProgress all={todos.filter(shown)} today={today} hideEmpty />
      </summary>
      <TodayRail {...props} inHeading />
    </details>
  ) : undefined;
  const emptyList = nothing && <>
    {todayHeading?.(<><h3>{t("todo.today")}</h3><span className="date">{md(today)} {weekdayName(today)}</span></>)}
    <p className="quiet empty-list">{t(filter === "all" ? "todo.emptyAll" : "todo.emptyArea")}</p>
  </>;

  return (
    <SaidProvider value={said}>
    <section className="todos" data-view={current} aria-label={t("todo.label")}>
      <div className="todo-bar">
        <div className="chips" role="group" aria-label={t("todo.byArea")}>
          {chips.length > 1 && chips.map((chip) => (
            <button type="button" key={chip.id} className="chip" aria-pressed={filter === chip.id} onClick={() => setFilter(chip.id)}>
              {chip.k && <span className="mark" data-k={chip.k} />}{chip.label}<span className="count">{chip.count}</span>
            </button>
          ))}
        </div>
        <div className="todo-views" role="group" aria-label={t("todo.view.label")}>
          {VIEWS.filter(([id]) => id !== "week" || weekly.length > 0).map(([id, key]) => (
            <button type="button" key={id} aria-pressed={current === id} onClick={() => pickView(id)} title={id === "week" ? t("todo.view.weekHint") : undefined}>{t(key)}</button>
          ))}
        </div>
        <Sources mode={snapshot.settings?.fromCalendar ?? "allday"} words={snapshot.settings?.offWords ?? [...SAMPLE_OFF_WORDS]} skip={snapshot.settings?.skipCalendars ?? []} calendars={calendar?.sources ?? []} picking={automations?.find((automation) => automation.template === "mail_todos")} />
        {/* The page's door, at the end of its row: a todo is said in the line under the page (one-line.md 7.3). */}
        <DoorButton line={line} label={t("door.todo")} hint={t("door.todo.hint")} />
      </div>

      {error && <p className="problem small" role="alert">{error}</p>}

      <div className="todo-groups">
        {current === "week"
          ? <Week todos={weekly.filter(shown)} today={today} areas={areas} onOpen={setOpened} onError={setError} />
          : <>
              {current === "list" && (
                <div className="todo-split">
                  <div className="todo-split-list">
                    {nothing ? emptyList : <ByDay {...props} todayHeading={todayHeading} />}
                  </div>
                  {!phone && <TodayRail {...props} />}
                </div>
              )}
              {current === "board" && (nothing ? emptyList : <Board {...props} todayHeading={todayHeading} />)}
            </>}
        {done.length > 0 && current !== "week" && (
          <div className="todo-group todo-done">
            <button type="button" className="disclosure" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
              {t("todo.done")} <span className="count">{done.length}</span>
            </button>
            {showDone && (
              <ul>
                {done.map((todo) => (
                  <li key={todo.id} className="todo todo-line" data-done data-k={areas.find((area) => area.id === todo.area)?.k} onClick={() => setOpened(todo.id)}>
                    <Check todo={todo} today={today} onError={setError} />
                    <span className="todo-title">{todo.title}</span>
                    <span className="todo-when">{todo.completedAt ? `${md(localDate(new Date(todo.completedAt)))} ${localTime(todo.completedAt)}` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {openedTodo && <TodoCard todo={openedTodo} today={today} all={todos} areas={areas} now={now} go={go} onClose={() => setOpened(null)} onError={setError} onSay={line && !openedTodo.source?.repeat ? () => say(openedTodo) : undefined} />}
    </section>
    </SaidProvider>
  );
}
