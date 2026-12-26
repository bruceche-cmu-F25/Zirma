/** What a goal's main thread draws under one of its turns (docs/design/desk.md §17.3), from what that turn did, besides
 * the drafts of its two pages (ThreadDrafts.tsx):
 *
 * - The user's own words went to the top of the overview: a line, with the way back.
 * - What Zirma found in their notes and links: a short list, each with a ＋ that makes it the goal's. A press on a name
 *   opens it.
 * - To-dos told outright are on the list already: a line each, with the way back. Those that came of the chat wait as a
 *   list: what is not wanted is unticked, and 「放进接下来」 puts the rest on.
 * - What the goal's automations came back with after the turn, before the next: a line for the latest of each, which opens
 *   the conversation it is in.
 *
 * The first turn also works with no model to answer it: what they have with the same words in it is listed then, and
 * said to be found that way, and their words can be put on the overview by hand. */
import { useState, type ReactNode } from "react";
import { SENTENCE_MAX, type FoundItem, type GoalListed, type GoalResult, type GoalSummary } from "@zirma/module-goals/types";
import type { Todo } from "@zirma/module-todo/types";
import type { CoreEvent, Proposal, StateResponse } from "@zirma/protocol";
import { useClient } from "../../client.tsx";
import type { TurnShown } from "../../conversation/Conversation.tsx";
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { ProposalNotExecuted } from "../../proposalResult.ts";
import { query } from "../../reads.ts";
import { Icon } from "../../shell/icons.tsx";
import { turnTime } from "../../shell/talkTime.ts";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { useRead } from "../../useRead.ts";
import { useWidgetWorld } from "../note/widgets/world.ts";
import { dueWord } from "./goalTodos.ts";
import { ItemMark } from "./names.tsx";
import { isPage, isWeb, chatItem, webItem } from "./middle.ts";
import { isTheirs, type OpenGoal } from "./openGoal.ts";
import { dayOf } from "./threadDay.ts";
import "./thread.css";

/* ── What it is drawn from ── */

/** What a turn did that this page draws itself, so the turn does not list it as well: the words kept, what was found, the
 * to-dos, and the proposals that wait here. */
export const drawnHere = (event: CoreEvent): boolean =>
  event.kind === "goal.worded" || event.kind === "goal.found" || event.kind === "todo.added" || event.kind === "part.put" || (event.kind === "proposal.opened" && event.payload.quiet === true);

/** A list of to-dos waiting in a thread. */
export const waitingList = (proposal: Proposal): boolean => proposal.state === "open" && proposal.steps[0]?.op === "goal.next_add";
interface NextStep { title: string; due?: string; mark: string }

const resultsChange = (state: StateResponse) => `${state.revisions?.goal} ${(state.automations ?? []).map((one) => `${one.id} ${one.name} ${one.lastRun?.id} ${one.lastRun?.state}`).join()}`;
const NO_RESULTS: readonly GoalResult[] = [];
/** What a goal's automations came back with, oldest first; read again when one ends. */
export const useResults = (goal: string): readonly GoalResult[] => useRead<GoalResult[]>(query("goal.results", { id: goal }, { follows: resultsChange })).data ?? NO_RESULTS;

/** The latest of each automation's between two moments, oldest first. */
export function resultsBetween(results: readonly GoalResult[], from: string, to: string | undefined): GoalResult[] {
  const latest = new Map<string, GoalResult>();
  for (const one of results) if (one.at >= from && (to === undefined || one.at < to)) { latest.delete(one.conversation); latest.set(one.conversation, one); }
  return [...latest.values()];
}

/* ── Drawn ── */

export function ThreadTurn({ turn: { run, receipts, next, first }, opened, proposals, listed, results, reread }: {
  turn: TurnShown;
  opened: OpenGoal;
  proposals: readonly Proposal[] | undefined;
  /** The lists agreed in this thread. */
  listed: readonly GoalListed[];
  results: readonly GoalResult[];
  /** Reads the goal again. */
  reread(): void;
}) {
  const { goal } = opened;
  // The to-dos as they stand, to say of one told here whether it is still there; and the user's own day.
  const list = snapshotOf(useWidgetWorld(), "todo"), today = list?.today ?? null;
  const of = (kind: string) => receipts.filter((event) => event.kind === kind);
  const worded = of("goal.worded").at(-1)?.payload as { sentence: string; was: string } | undefined;
  const found = of("goal.found").at(-1)?.payload.items as FoundItem[] | undefined;
  const told = of("todo.added").flatMap((event) => list?.todos.find((todo) => `todo:${todo.id}` === event.subject) ?? []);
  const waiting = proposals?.find((one) => one.runId === run.id && waitingList(one)), agreed = listed.filter((one) => one.runId === run.id);
  const said = run.goal.replace(/\s+/g, " ").trim();
  return (
    <>
      {worded && worded.sentence === goal.sentence && <Worded goal={goal} was={worded.was} />}
      {!!found?.length && <Found items={found} opened={opened} />}
      {first && run.state === "failed" && (!goal.sentence || goal.sentence === said) && <ByLetter opened={opened} said={said} />}
      {told.map((todo) => <Told key={todo.id} todo={todo} today={today} />)}
      {agreed.map((one) => <p key={one.id} className="th-receipt"><Icon name="check" /><span>{t("thread.next.set", { n: one.n, date: dayOf(one.at) })}</span></p>)}
      {waiting && !agreed.some((one) => one.id === waiting.id) && <NextList key={waiting.id} proposal={waiting} today={today} reread={reread} />}
      {/* What came before anything was said stood in the empty thread; it stays, under the first turn. */}
      <Results results={resultsBetween(results, first ? "" : run.createdAt, next?.createdAt)} open={opened.open} />
    </>
  );
}

/** Their own words are at the top of the overview; taken back, what stood there before is. */
function Worded({ goal, was }: { goal: GoalSummary; was: string }) {
  const api = useClient(), act = useAct();
  const back = act(async () => { await api.op("goal.update", { id: goal.id, sentence: was }); });
  return <p className="th-receipt"><Icon name="check" /><span>{t("thread.worded")}</span><button type="button" onClick={() => void back()}>{t("mem.undo")}</button></p>;
}

/** What they have that fits, each with the way to make it the goal's; one no longer there is left out. */
function Found({ items, opened, note }: { items: readonly FoundItem[]; opened: OpenGoal; note?: ReactNode }) {
  const { info } = opened.pool;
  const rows = items.map((one) => ({ ...one, item: isWeb(one.ref) ? webItem(one.ref) : one.ref })).filter(({ item }) => !isPage(item) || opened.there(item));
  if (!rows.length) return null;
  return (
    <div className="th-found" role="group" aria-label={t("thread.found")}>
      {note && <p className="th-found-note">{note}</p>}
      <ul>
        {rows.map(({ item, name, at }) => {
          const theirs = isTheirs(opened, item), word = t(theirs ? "theme.take" : "thread.found.take");
          return (
            <li key={item} data-in={theirs || undefined}>
              <button type="button" className="th-found-name" title={at ? `${name}\n${at}` : name} onClick={() => opened.open(item)}><ItemMark item={item} info={info} /><span>{name}</span>{at && <small>{at.slice(at.lastIndexOf("/") + 1)}</small>}</button>
              <button type="button" className="th-found-take" aria-pressed={theirs} aria-label={`${word}: ${name}`} title={word} onClick={() => (theirs ? opened.take(item, "kept", true) : opened.keep([item]))}><Icon name={theirs ? "check" : "plus"} /></button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** With no model: the same list, by the words themselves; and since nothing could judge whether what they said is what
 * it is for, they put it on the overview themselves. */
function ByLetter({ opened, said }: { opened: OpenGoal; said: string }) {
  const { goal } = opened, api = useClient(), act = useAct();
  const { data } = useRead<FoundItem[]>(query("goal.look", { id: goal.id, said: said.slice(0, 4000) }));
  const put = act(async () => { await api.op("goal.update", { id: goal.id, sentence: said }); });
  return (
    <>
      {goal.sentence ? <Worded goal={goal} was="" />
        : said.length <= SENTENCE_MAX && <p className="th-receipt"><Icon name="write" /><button type="button" onClick={() => void put()}>{t("thread.word")}</button></p>}
      {data && <Found items={data} opened={opened} note={t("thread.byLetter")} />}
    </>
  );
}

/** A to-do told outright, on the list already. Taken back, it is off the list, and so is this line. */
function Told({ todo, today }: { todo: Todo; today: string | null }) {
  const api = useClient(), act = useAct();
  const back = act(async () => { await api.op("todo.delete", { id: todo.id }); });
  return (
    <p className="th-receipt">
      <Icon name="check" /><span>{t("thread.told", { title: todo.title })}{todo.due && ` · ${dueWord(todo.due, today)}`}</span>
      {!todo.done && <button type="button" onClick={() => void back()}>{t("mem.undo")}</button>}
    </p>
  );
}

/** The to-dos that came of the chat: ticked, less those the user unticks, they go on the list together, and come off it
 * together from the line at the foot. */
function NextList({ proposal, today, reread }: { proposal: Proposal; today: string | null; reread(): void }) {
  const api = useClient(), act = useAct(), tell = useTell();
  const [off, setOff] = useState<ReadonlySet<number>>(() => new Set());
  /** Answered here: gone at once, before the list of what waits says so. */
  const [answered, setAnswered] = useState(false);
  const steps = proposal.steps.map((step) => step.input as NextStep), chosen = steps.length - off.size;
  const toggle = (nth: number) => setOff((was) => { const next = new Set(was); if (!next.delete(nth)) next.add(nth); return next; });
  const answer = async (work: () => Promise<void>) => {
    setAnswered(true);
    try { await work(); } catch (error) {
      if (!(error instanceof ProposalNotExecuted)) setAnswered(false);
      throw error;
    } finally { reread(); }
  };
  const put = act(() => answer(async () => {
    await api.accept(proposal, undefined, [...off]);
    tell.say({ text: t("thread.next.done", { n: chosen }), undo: act(async () => { await api.op("goal.next_take", { mark: steps[0].mark }); reread(); }) });
  }));
  const none = act(() => answer(async () => { await api.decline(proposal.id); }));
  if (answered) return null;
  return (
    <div className="th-next" role="group" aria-label={t("thread.next")}>
      <ul>
        {steps.map((step, nth) => (
          <li key={step.title}>
            <button type="button" role="checkbox" aria-checked={!off.has(nth)} onClick={() => toggle(nth)}><i className="th-tick"><Icon name="check" /></i><span>{step.title}</span>{step.due && <small>{dueWord(step.due, today)}</small>}</button>
          </li>
        ))}
      </ul>
      <div className="th-next-acts">
        <button type="button" className="nt-btn" onClick={() => void none()}>{t("thread.next.none")}</button>
        <button type="button" className="nt-btn nt-pri" disabled={!chosen} onClick={() => void put()}>{t("thread.next.put")}</button>
      </div>
    </div>
  );
}

/** What automations came back with: a line each, which opens the conversation it is in. One in view needs no notice of
 * its own (useNotices). */
export function Results({ results, open }: { results: readonly GoalResult[]; open(item: string): void }) {
  return results.map((one) => (
    <button key={one.id} type="button" className="th-result" data-notice-item={`result:${one.id}`} data-failed={one.failed || undefined} onClick={() => open(chatItem(one.conversation))}>
      <Icon name="clock" /><b>{one.title}</b><span>{one.failed ? t("thread.result.failed") : one.line}</span><time dateTime={one.at}>{turnTime(one.at)}</time>
    </button>
  ));
}
