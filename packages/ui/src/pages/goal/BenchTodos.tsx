/** The to-dos of a long-term thing (docs/design/workbench.md §5.2 清单), a component of its bench: the todos put on
 * the goal whose folder the page is in, read by whose hands they are in (`goal.hands`, modules/goals hands.ts). First
 * what is in the user's hands, then what waits on someone else and for how many days. From here a to-do is ticked
 * off, one is added, and the user says who they wait on; all of it is the todo list's own, so the Todos page shows
 * the same. It is drawn by the notes' editor (pages/note/widgets), which is told of it in page.tsx. */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { GoalHands, GoalSummary } from "@zirma/module-goals/types";
import { useClient } from "../../client.tsx";
import { opResult, quietly, refusal } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { CheckMark, checkSeen } from "../../shell/CheckMark.tsx";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import { useProblem } from "../../shell/Problem.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { useWidgetPage, useWidgetWorld } from "../note/widgets/world.ts";
import { dueOf, goalOfFolder } from "./benchHands.ts";

type Mine = GoalHands["mine"][number];
type Card = { kind: "add" } | { kind: "wait"; todo: Mine };

export function BenchTodos() {
  const world = useWidgetWorld();
  const page = useWidgetPage();
  const goal = goalOfFolder(snapshotOf(world, "goal")?.goals ?? [], page.folder);
  return goal ? <GoalTodos goal={goal} /> : <p className="bw-empty">{t("bench.todos.noGoal")}</p>;
}

/** A due day beside a to-do that is not late: today, tomorrow, else the day. */
function dueWord(due: string, days: number): string {
  return days === 0 ? t("todo.today") : days === 1 ? t("todo.tomorrow") : `${Number(due.slice(5, 7))}/${Number(due.slice(8))}`;
}

function GoalTodos({ goal }: { goal: GoalSummary }) {
  const api = useClient();
  const world = useWidgetWorld();
  const tell = useTell();
  const act = useAct();
  const [hands, setHands] = useState<GoalHands | null>(null);
  /** Why the to-dos could not be read, while there are none to show (errors.md §4.4). */
  const [failed, setFailed] = useState<unknown>(null);
  const [card, setCard] = useState<Card | null>(null);
  /** Ticked here before the home node answers, so the check draws at once (as on the Todos page). */
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());

  const read = useCallback(async () => {
    const found = await api.query<GoalHands & { error?: string; code?: string }>("goal.hands", { id: goal.id });
    if (found.error) throw refusal(found);
    setHands(found);
    setFailed(null);
  }, [api, goal.id]);
  // Read when the bench opens, and again whenever the todo list changes (here, on the Todos page, by Zirma).
  const todos = snapshotOf(world, "todo");
  useEffect(() => {
    let live = true;
    read().catch((error: unknown) => { if (live) setFailed(error); });
    return () => { live = false; };
  }, [read, todos]);
  /** After something done here: what the bench shows is read again; if that fails, it keeps what it had. */
  const again = () => quietly(read(), "refresh");

  const done = act(async (todo: { id: string; title: string }) => {
    setTicked((was) => new Set(was).add(todo.id));
    const untick = () => setTicked((was) => { const next = new Set(was); next.delete(todo.id); return next; });
    // The check's answer plays out before the list is read again and the to-do leaves it.
    const seen = checkSeen();
    try { opResult(await api.op("todo.complete", { id: todo.id })); } catch (error) { untick(); throw error; }
    await seen;
    await again();
    untick();
    tell.say({
      text: t("bench.todos.done", { title: todo.title }),
      undo: act(async () => { opResult(await api.op("todo.update", { id: todo.id, patch: { done: false } })); await again(); }),
    });
  });
  /** Who the user waits on for a to-do; no one once the answer came. */
  const wait = act(async (id: string, who: string) => {
    opResult(await api.op("todo.update", { id, patch: { waitingOn: who } }));
    await again();
  });

  if (!hands) return failed ? <ReadFailed error={failed} retry={() => { setFailed(null); read().catch(setFailed); }} /> : null;
  const add = (empty: boolean) => <button type="button" className={empty ? "nt-btn" : "bw-add"} onClick={() => setCard({ kind: "add" })}><Icon name="plus" />{t("bench.todos.add")}</button>;
  const today = todos?.today ?? null;
  /** A to-do's colour is its area's, as on the Todos page; one of no area has the todo list's own. */
  const colour = (id: string) => world.areas.find((area) => area.id === todos?.todos.find((todo) => todo.id === id)?.area)?.k ?? "blue";
  return (
    <>
      {!hands.mine.length && !hands.others.length ? <div className="bw-none"><p className="bw-empty">{t("bench.todos.empty")}</p>{add(true)}</div> : (
        <>
          {hands.mine.length ? (
            <ul className="bw-list">
              {hands.mine.map((todo) => {
                const due = todo.due && today ? dueOf(todo.due, today) : null;
                return (
                  <li key={todo.id} className="bw-todo" data-k={colour(todo.id)}>
                    <button type="button" className="check" role="checkbox" aria-checked={ticked.has(todo.id)} data-pop={ticked.has(todo.id) || undefined} disabled={ticked.has(todo.id)} onClick={() => void done(todo)} aria-label={t("todo.check", { title: todo.title })}>
                      <CheckMark />
                    </button>
                    <button type="button" className="bw-title" onClick={() => setCard({ kind: "wait", todo })} title={t("bench.todos.waitAsk")}>{todo.title}</button>
                    {todo.doing && <span className="doing">{t("todo.doing")}</span>}
                    {/* Past its day: said as the Todos page says it, a red mark with its words. */}
                    {due?.late ? <span className="bw-late" data-k="now"><i />{t("bench.todos.late", { n: -due.days })}</span>
                      : due && <span className="bw-when">{dueWord(todo.due!, due.days)}{todo.at ? ` ${todo.at}` : ""}</span>}
                  </li>
                );
              })}
            </ul>
          ) : <p className="bw-empty">{t("bench.todos.noneMine")}</p>}
          {hands.others.length > 0 && (
            <>
              <p className="bw-h">{t("bench.todos.others")}</p>
              <ul className="bw-list">
                {hands.others.map((todo) => (
                  <li key={todo.id} className="bw-todo" data-waits="">
                    <Icon name="wait" />
                    <span className="bw-title">{todo.title}</span>
                    <span className="bw-when">{todo.days ? t("bench.todos.waited", { who: todo.waitingOn, n: todo.days }) : todo.waitingOn}</span>
                    <button type="button" className="bw-lite" onClick={() => void wait(todo.id, "")}>{t("bench.todos.got")}</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {add(false)}
        </>
      )}
      {card && <TodoCard card={card} goal={goal} onClose={() => setCard(null)} onDone={() => { setCard(null); void again(); }} />}
    </>
  );
}

/** Adding a to-do to the goal, or saying who the user waits on for one: a card over the page. */
function TodoCard({ card, goal, onClose, onDone }: { card: Card; goal: GoalSummary; onClose(): void; onDone(): void }) {
  const api = useClient();
  const [title, setTitle] = useState("");
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useProblem();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || (card.kind === "add" ? !title.trim() : !who.trim())) return;
    setBusy(true);
    setProblem(null);
    try {
      if (card.kind === "add") {
        // The to-do is the todo list's; putting it on the goal is what makes it this bench's.
        const made = opResult(await api.op("todo.add", { title: title.trim(), ...(who.trim() ? { waitingOn: who.trim() } : {}) })) as { id: string };
        opResult(await api.op("goal.attach", { id: goal.id, part: `todo:${made.id}` }));
      } else {
        opResult(await api.op("todo.update", { id: card.todo.id, patch: { waitingOn: who.trim() } }));
      }
      onDone();
    } catch (error) {
      setProblem(error);
      setBusy(false);
    }
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit bw-card" onSubmit={(event) => void submit(event)} aria-label={t(card.kind === "add" ? "bench.todos.add" : "bench.todos.waitAsk")}>
        {card.kind === "add" ? (
          <label className="bw-field">
            <span>{t("bench.todos.what")}</span>
            <input autoFocus value={title} maxLength={500} onChange={(event) => setTitle(event.target.value)} />
          </label>
        ) : <p className="bw-card-title">{card.todo.title}</p>}
        <label className="bw-field">
          <span>{t("bench.todos.who")}</span>
          <input autoFocus={card.kind === "wait"} value={who} maxLength={80} placeholder={card.kind === "add" ? t("bench.todos.whoHint") : undefined} onChange={(event) => setWho(event.target.value)} />
        </label>
        {problem && <p className="bw-problem" role="alert">{problem}</p>}
        <div className="bw-foot">
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="nt-btn nt-pri" disabled={busy || (card.kind === "add" ? !title.trim() : !who.trim())}>{t(card.kind === "add" ? "bench.todos.add" : "bench.todos.save")}</button>
        </div>
      </form>
    </Pop>
  );
}
