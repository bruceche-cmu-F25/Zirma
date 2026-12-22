/** The board (view B): today, tomorrow, the rest of this week, later, any time; a card dragged to another column moves
 * there. On a phone one lane fills the width and the next peeks in at the edge: swiped between, or picked by name in
 * the row above (a card is moved with the days in its own card; there is no dragging on a touch screen). */
import { useRef, useState } from "react";
import type { TodoOp } from "@zirma/module-todo/types";
import { Linked } from "../../markdown/Linked.tsx";
import { t } from "../../i18n/index.ts";
import { useRun } from "../../shell/useRun.ts";
import { md } from "../../shell/days.ts";
import { dueLabel, fillLanes, laneDaysOff, lanesFor, type Lane } from "./model.ts";
import { Countdown, Icon, KeepDrop, Slip, Lead, Meta, type TodayHeading, type ViewProps } from "./parts.tsx";

export function Board({ open, suggested, all, today, now, areas, fresh, leaving, onLeave, daysOff, onOpen, onError, phone, todayHeading }: ViewProps & { todayHeading?: TodayHeading }) {
  const { run } = useRun<TodoOp>(onError);
  const [over, setOver] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(0);
  const lanesOf = () => Array.from(strip.current?.children ?? []) as HTMLElement[];
  const showLane = (index: number) => {
    const board = strip.current, lane = lanesOf()[index];
    if (board && lane) board.scrollTo({ left: lane.offsetLeft - board.offsetLeft - parseFloat(getComputedStyle(board).paddingLeft), behavior: "smooth" });
  };
  const followScroll = () => {
    const board = strip.current;
    if (!board) return;
    const lanes = lanesOf();
    const at = board.scrollLeft + board.offsetLeft + parseFloat(getComputedStyle(board).paddingLeft);
    let nearest = 0;
    lanes.forEach((lane, index) => { if (Math.abs(lane.offsetLeft - at) < Math.abs(lanes[nearest].offsetLeft - at)) nearest = index; });
    setInView(nearest);
  };
  /** A card dropped on another lane takes that lane's first day; dropped back on its own, it keeps its days. */
  const move = (id: string, lane: Lane) => {
    const todo = open.find((candidate) => candidate.id === id);
    if (!todo || todo.source?.repeat || lane.test(todo)) return;
    void run("todo.update", { id: todo.id, revision: todo.revision, patch: { due: lane.to, startDate: "" } });
  };
  const filled = fillLanes(lanesFor(today), [...open, ...suggested]);
  return (
    <>
    {phone && (
      <div className="lane-tabs" role="group" aria-label={t("todo.view.board")}>
        {filled.map(({ lane, items }, index) => (
          <button type="button" key={lane.id} aria-pressed={inView === index} data-today={lane.id === "today" || undefined} onClick={() => showLane(index)}>
            {lane.name}{items.length > 0 && <span className="count">{items.length}</span>}
          </button>
        ))}
      </div>
    )}
    <div className="todo-board" ref={strip} onScroll={phone ? followScroll : undefined}>
      {filled.map(({ lane, items }) => {
        const heading = <h3>{lane.name}<span className="date">{lane.sub}</span><span className="count">{items.length}</span></h3>;
        return (
          <section key={lane.id} className="todo-lane" data-today={lane.id === "today" || undefined} data-over={over === lane.id || undefined}
            onDragOver={(event) => { if (event.dataTransfer.types.includes("text/todo")) { event.preventDefault(); setOver(lane.id); } }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(null); }}
            onDrop={(event) => { event.preventDefault(); setOver(null); move(event.dataTransfer.getData("text/todo"), lane); }}>
            {lane.id === "today" && todayHeading ? todayHeading(heading) : heading}
            {laneDaysOff(lane, daysOff).map((off) => <span className="ctx" key={off.from + off.title}><Icon name="off" />{lane.id === "today" || lane.id === "tomorrow" ? "" : `${md(off.from)}${off.to !== off.from ? `–${md(off.to)}` : ""} `}{off.title}</span>)}
            <ul>
              {items.map((todo) => {
                const area = areas.find((candidate) => candidate.id === todo.area);
                const movable = !todo.suggested && !todo.source?.repeat;
                return (
                  <li key={todo.id} className="todo-tile" data-k={area?.k} data-suggested={todo.suggested || undefined} data-fresh={fresh.has(`todo:${todo.id}`) || undefined} data-leaving={leaving.has(todo.id) || undefined}
                    draggable={movable} onDragStart={(event) => { event.dataTransfer.setData("text/todo", todo.id); event.dataTransfer.effectAllowed = "move"; }}
                    onClick={() => onOpen(todo.id)}>
                    <div className="todo-tile-top"><Lead todo={todo} today={today} onError={onError} onLeave={onLeave} /><span className="todo-title"><span className="todo-strike"><Linked text={todo.title} /></span></span></div>
                    {todo.due && !phone && <div className="todo-tile-when"><span className="due">{todo.due < today && !todo.startDate ? md(todo.due) : dueLabel(todo, today)}</span><Countdown todo={todo} now={now} /></div>}
                    {/* A phone: the day joins the other facts on one line, and only says what the lane does not. The tile
                        says a range's days itself, on either. */}
                    <Meta todo={todo} today={today} all={all} areas={areas} ownRange hour={phone && todo.due === lane.to && !todo.startDate ? todo.at : null}>
                      {phone && todo.due && !(todo.due === lane.to && !todo.startDate) && <span className="due">{todo.due < today && !todo.startDate ? md(todo.due) : dueLabel(todo, today)}</span>}
                      {phone && <Countdown todo={todo} now={now} />}
                    </Meta>
                    {todo.suggested && <KeepDrop todo={todo} onError={onError} />}
                    <Slip todo={todo} today={today} onError={onError} />
                  </li>
                );
              })}
            </ul>
            {items.length === 0 && <p className="quiet todo-lane-empty">{t(phone ? "todo.laneEmpty" : "todo.dropHere")}</p>}
          </section>
        );
      })}
    </div>
    </>
  );
}
