/** What is typed in the line under the todo page, Today and the calendar (docs/design/one-line.md 2.2, 2.8): a sentence lands at once as a todo
 * for today, word for word, and is then said to Zirma with that todo named; Zirma makes it right where it is (what it
 * is called, its day, its hour, its area), or proposes the event it is, or takes it back when the words were a
 * question after all. An event whose day and hour the words said outright, with nothing in the calendar then, is
 * written straight in from here (the window the words were typed in says the yes they amount to, 2.4); any other
 * waits for one tap where the page shows it. Meanwhile the row says Zirma is reading; when it is done, the line at the window's foot says
 * where the todo went, with a way to take the whole thing back.
 *
 * Nothing of this is kept on the todo: "being read" is a run still going whose message names the todo, so it shows on
 * every device and never sticks. A line typed with no model to read it stays as typed, on today (2.6). */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CoreEvent, Proposal, Run } from "@zirma/protocol";
import type { TodoSnapshot } from "@zirma/module-todo/types";
import type { Client } from "../api.ts";
import { useClient } from "../client.tsx";
import { opResult, quietly } from "../failure.ts";
import { t } from "../i18n/index.ts";
import type { PageLine } from "./about.ts";
import { needsDetails } from "./ProposalSteps.tsx";
import { standing } from "./ask.ts";
import { lands, readLine } from "./read.ts";
import { useTell } from "./Tell.tsx";
import { NOTHING_SAID, plain, saidOf, toldText, type CalendarSeen, type Said, type Slip } from "./said.ts";

type Item = TodoSnapshot["todos"][number];

const SaidContext = createContext<Said>(NOTHING_SAID);
export const SaidProvider = SaidContext.Provider;
/** What the rows show of the lines being read (said.ts). */
export const useSaid = () => useContext(SaidContext);

/** The todos a run added that are still there, from its receipts. */
function addedBy(receipts: readonly CoreEvent[] | undefined, todos: readonly Item[]): Item[] {
  const ids = new Set((receipts ?? []).filter((event) => event.kind === "todo.added").map((event) => String(event.payload.todoId)));
  return todos.filter((todo) => ids.has(todo.id) && !todo.done);
}

/** A line this window put down: its todo as it was put down (`revision`), the words, and the day they were typed. */
interface Put { todo: string; revision: string; words: string; day: string }

/** With no model to read it (not signed in, off line, a run that failed), a line the rule reader reads whole, one
 * thing with its day or hour, gets that title and day; any other stays as typed (one-line.md 2.6). The day it was
 * put down is the day its words are read from. Only a todo still as it was put down: one changed since (by hand, on
 * another device, by the run before it failed) is refused by the home node and keeps what it has. */
async function byRules(api: Pick<Client, "op">, put: Put): Promise<void> {
  const read = readLine(put.words, put.day);
  if (read.length !== 1) return;
  const [one] = read;
  opResult(await api.op("todo.update", { id: put.todo, revision: put.revision, patch: { title: one.title, due: one.day ?? put.day, ...(one.start ? { at: one.start } : {}) } }));
}

export interface SaidInput {
  line: PageLine | undefined;
  runs: readonly Run[];
  proposals: readonly Proposal[];
  receipts: Readonly<Record<string, CoreEvent[]>>;
  todos: readonly Item[];
  /** What is in the calendar, to say what a proposed event runs into; none connected: nothing. */
  calendar?: CalendarSeen;
  today: string;
  /** The area being looked at: a line put down while it is picked goes into it. */
  area?: string;
  /** The page shows no todos (the calendar): the foot says so of a line that turned out to be only a todo. */
  away?: boolean;
}

/** Takes the line's plain words as todos, follows what Zirma makes of them, and answers what the rows show. */
export function useSaidLine(input: SaidInput): Said {
  const api = useClient();
  const tell = useTell();
  const { line, runs, proposals, receipts, todos, calendar } = input;
  const now = useRef(input);
  now.current = input;
  /** The lines this window put down and has not yet said the end of, by their run. */
  const mine = useRef(new Map<string, Put>());

  const take = useCallback((typed: string) => {
    const words = typed.trim();
    const page = now.current.line;
    if (!page || !lands(words)) return null;
    return (async () => {
      const { today: day, area } = now.current;
      const todo = opResult(await api.op("todo.add", { title: words, said: words, due: day, ...(area ? { area } : {}) })) as { id: string; revision: string };
      const put: Put = { todo: todo.id, revision: todo.revision, words, day };
      try {
        const run = await page.land(words, { id: `todo:${todo.id}`, title: words.slice(0, 200) });
        mine.current.set(run.id, put);
      } catch {
        // Zirma was not reached. The todo is down, and that was the point: nothing is said of the failure, nor of the
        // rules' reading not going in (the todo then stays as typed).
        await quietly(byRules(api, put), "best-effort");
      }
    })();
  }, [api]);
  const placeAsk = line?.placeAsk;
  // What the line says on this page is the page's (page.tsx `hint`); here it is only told to take the words.
  useEffect(() => placeAsk?.({ take }), [placeAsk, take]);

  // Detailed and amended proposals wait in the full view. A time on the row cannot stand in for those steps.
  const all = useMemo(() => saidOf(runs, proposals.filter((proposal) =>
    proposal.updatedAt === proposal.createdAt && !proposal.steps.some(needsDetails)), todos, calendar), [runs, proposals, todos, calendar]);
  /** Events of this window's lines that are being written straight in, and the ones that would not go in. */
  const writing = useRef(new Set<string>());
  const [refused, setRefused] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    /** Once a line is read: its plain events go into the calendar, and the foot says where the todo is, with Undo. */
    const finish = async (runId: string, made: Item[], slips: Slip[]) => {
      const written: Slip[] = [];
      const automatic = slips.filter(plain);
      for (const slip of automatic) {
        // One that does not go in stays on the row as a slip to tap, which says why when tapped.
        await quietly(api.accept(slip.proposal).then(() => written.push(slip)), "best-effort");
        if (!written.includes(slip)) setRefused((was) => new Set(was).add(slip.proposal.id));
      }
      // The todos as they stand when the line says where they are: Undo removes those, and leaves one changed after.
      const added = made.map((one) => now.current.todos.find((todo) => todo.id === one.id) ?? one);
      const undo = () => {
        const waiting = now.current.proposals.filter((proposal) => proposal.runId === runId && proposal.state === "open");
        Promise.all([
          ...added.map((one) => api.op("todo.delete", { id: one.id, revision: one.revision }).then(opResult)),
          ...waiting.map((proposal) => api.decline(proposal.id)),
          ...written.flatMap((slip) => (slip.made ? [api.op("calendar.delete", slip.made).then(opResult)] : [])),
        ]).then(() => tell.say({ text: t("said.undone") }), (error: unknown) => tell.failed(error));
      };
      const text = written.length < automatic.length ? t("said.checkCalendar") : toldText(added, now.current.today, { written: written.length > 0, away: now.current.away && !slips.length });
      tell.say({ text, undo });
    };
    for (const [runId, put] of mine.current) {
      const run = runs.find((candidate) => candidate.id === runId);
      const where = run ? standing(run) : "busy";
      if (!run || where === "busy") continue;
      mine.current.delete(runId);
      const todo = todos.find((candidate) => candidate.id === put.todo);
      // It asks something, or the words were not a todo and its answer is in words: that is the card's to show.
      if (where === "waiting" || !todo) { now.current.line?.showTurn(run.conversationId); continue; }
      if (run.state !== "completed") { void quietly(byRules(api, put), "best-effort"); continue; }
      const slips = [...all.slips.values()].filter((slip) => slip.proposal.runId === runId);
      for (const slip of slips.filter(plain)) writing.current.add(slip.proposal.id);
      void finish(runId, [todo, ...addedBy(receipts[runId], todos).filter((other) => other.id !== todo.id)], slips);
    }
  }, [runs, todos, receipts, all, api, tell]);

  // A plain event of a line typed here never shows as a slip: it is on its way into the calendar, unless it would
  // not go in.
  return useMemo(() => {
    const hidden = (slip: Slip) => plain(slip) && !refused.has(slip.proposal.id) && (writing.current.has(slip.proposal.id) || (!!slip.proposal.runId && mine.current.has(slip.proposal.runId)));
    const slips = new Map([...all.slips].filter(([, slip]) => !hidden(slip)));
    return slips.size === all.slips.size ? all : { ...all, slips, writing: new Set([...all.slips.values()].filter(hidden).map((slip) => slip.proposal.id)) };
  }, [all, refused]);
}
