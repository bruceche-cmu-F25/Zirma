/** The todo page: what is open, day by day with today beside it, or as a board, or what repeats as a week (the user
 * picks; the device keeps it). Its parts: days.ts and model.ts (what a todo and the days say, nothing drawn),
 * parts.tsx (what every view draws a todo with), one file per view, the card and the sources. */
import { useCallback, useMemo, useRef, useState } from "react";
import type { Area, Automation } from "@zirma/protocol";
import type { CalendarSnapshot } from "@zirma/module-calendar/types";
import { SAMPLE_OFF_WORDS, type TodoOp, type TodoSnapshot } from "@zirma/module-todo/types";
import { useChanged } from "../../changed.ts";
import { useClient } from "../../client.tsx";
import { AddBar, Pill, PickerPill } from "../../shell/AddBar.tsx";
import { t, type Key } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { todoChange } from "../../shell/say.ts";
import { PHONE, useMedia } from "../../shell/layout.ts";
import { Select } from "../../shell/Select.tsx";
import "./todos.css";
import "./todos-phone.css";
import { opResult } from "../../failure.ts";
import { useProblem } from "../../shell/Problem.tsx";
import { useNow } from "../../shell/useNow.ts";
import { useRun } from "../../shell/useRun.ts";
import { stored, store } from "../../stored.ts";
import { dayWord, md, weekdayName } from "./days.ts";
import { localDate, localTime } from "../../time.ts";
import { areaChips, daysOffIn, quickDays, type Item } from "./model.ts";
import { Check, type TodayHeading, type ViewProps } from "./parts.tsx";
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
/** How long a ticked todo stays in the list: its check draws, then the row folds away (todos.css `todo-leave`:
 * 220ms after 260ms). With reduced motion it does not fold: it goes once the check is seen. */
const LEAVE_MS = 480;
const LEAVE_REDUCED_MS = 260;

export function Todos({ snapshot, fresh, areas, automations, calendar, line, go }: { snapshot: TodoSnapshot; fresh: ReadonlySet<string>; areas: Area[]; automations?: Automation[]; calendar?: CalendarSnapshot; line?: PageLine; go?(page: string, item?: string): void }) {
  const api = useClient();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [at, setAt] = useState("");
  const [filter, setFilter] = useState<string>("all");
  const [newArea, setNewArea] = useState("");
  const [error, setError] = useProblem();
  const [showDone, setShowDone] = useState(false);
  const [view, setView] = useState<View>(savedView);
  const [opened, setOpened] = useState<string | null>(null);
  const { run } = useRun<TodoOp>(setError);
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

  // New todos go into the area being looked at: chosen again when the filter or the list of areas changes, not each
  // time the areas come in anew with nothing changed (that took back an area picked for the next todo).
  if (useChanged(`${filter}|${areas.map((area) => area.id).join(",")}`)) setNewArea(areas.some((area) => area.id === filter) ? filter : "");
  const pickView = (next: View) => { setView(next); store(VIEW_KEY, next); };

  // What is in the add bar now, read when an add fails: its words go back only into an empty bar.
  const typing = useRef(title);
  typing.current = title;
  // The bar is cleared as the todo is sent, so the next one can be typed straight away.
  const add = () => {
    const sent = { title: title.trim(), due, at };
    setTitle(""); setDue(""); setAt("");
    void run("todo.add", { title: sent.title, ...(sent.due ? { due: sent.due } : {}), ...(sent.due && sent.at ? { at: sent.at } : {}), ...(newArea ? { area: newArea } : {}) },
      undefined,
      () => { if (!typing.current.trim()) { setTitle(sent.title); setDue(sent.due); setAt(sent.at); } });
  };
  const addArea = areas.find((area) => area.id === newArea);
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
      </div>

      <AddBar value={title} onChange={setTitle} onSubmit={add} ready={!!title.trim()} maxLength={500}
        placeholder={t("todo.placeholder")} label={t("todo.new")} submitLabel={t("todo.add")}>
        <PickerPill type="date" icon="day" value={due} onChange={(value) => { setDue(value); if (!value) setAt(""); }} empty={t("todo.pickDay")}
          text={due ? dayWord(due, today) : undefined} label={t("todo.due")} />
        {due && <PickerPill type="time" icon="hour" value={at} onChange={setAt} empty={t("todo.pickHour")} label={t("todo.at")} />}
        <Pill icon="tag" text={addArea ? addArea.name : t("todo.pickArea")} set={!!addArea} k={addArea?.k} label={t("todo.newArea")} onClear={() => setNewArea("")}>
          <Select cover value={newArea} onChange={setNewArea} label={t("todo.newArea")}
            options={[{ value: "", label: t("todo.noArea") }, ...areas.map((area) => ({ value: area.id, label: area.name }))]} />
        </Pill>
      </AddBar>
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
  );
}
