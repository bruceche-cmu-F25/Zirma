/** What is typed in the line under the todo page (docs/design/one-line.md 2.2): a sentence lands at once as a todo
 * for today, word for word, and is then said to Zirma with that todo named; Zirma makes it right where it is (what it
 * is called, its day, its hour, its area), or proposes the event it is, or takes it back when the words were a
 * question after all. Meanwhile the row says Zirma is reading; when it is done, the line at the window's foot says
 * where the todo went, with a way to take the whole thing back.
 *
 * Nothing of this is kept on the todo: "being read" is a run still going whose message names the todo, so it shows on
 * every device and never sticks. A line typed with no model to read it stays as typed, on today (2.6). */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import type { CoreEvent, Proposal, Run } from "@zirma/protocol";
import type { CalendarEvent } from "@zirma/module-calendar/types";
import type { Client } from "../../api.ts";
import { useClient } from "../../client.tsx";
import { opResult, quietly } from "../../failure.ts";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { standing } from "../../shell/ask.ts";
import { lands, readLine } from "../../shell/read.ts";
import { useTell } from "../../shell/Tell.tsx";
import type { Item } from "./model.ts";
import { NOTHING_SAID, saidOf, toldText, type Said } from "./said.ts";

const SaidContext = createContext<Said>(NOTHING_SAID);
export const SaidProvider = SaidContext.Provider;
/** What the rows show of the lines being read (said.ts). */
export const useSaid = () => useContext(SaidContext);

/** The todos a run added that are still there, from its receipts. */
function addedBy(receipts: readonly CoreEvent[] | undefined, todos: readonly Item[]): Item[] {
  const ids = new Set((receipts ?? []).filter((event) => event.kind === "todo.added").map((event) => String(event.payload.todoId)));
  return todos.filter((todo) => ids.has(todo.id) && !todo.done);
}

/** With no model to read it (not signed in, off line, a run that failed), a line the rule reader reads whole, one
 * thing with its day or hour, gets that title and day; any other stays as typed (one-line.md 2.6). The day it was
 * put down is the day its words are read from. */
async function byRules(api: Pick<Client, "op">, todo: string, words: string, day: string): Promise<void> {
  const read = readLine(words, day);
  if (read.length !== 1) return;
  const [one] = read;
  opResult(await api.op("todo.update", { id: todo, patch: { title: one.title, due: one.day ?? day, ...(one.start ? { at: one.start } : {}) } }));
}

export interface SaidInput {
  line: PageLine | undefined;
  runs: readonly Run[];
  proposals: readonly Proposal[];
  receipts: Readonly<Record<string, CoreEvent[]>>;
  todos: readonly Item[];
  /** What is in the calendar, to say what a proposed event runs into. */
  events: readonly CalendarEvent[];
  today: string;
  /** The area being looked at: a line put down while it is picked goes into it. */
  area?: string;
}

/** Takes the line's plain words as todos, follows what Zirma makes of them, and answers what the rows show. */
export function useSaidLine(input: SaidInput): Said {
  const api = useClient();
  const tell = useTell();
  const { line, runs, proposals, receipts, todos, events, today } = input;
  const now = useRef(input);
  now.current = input;
  /** The lines this window put down and has not yet said the end of, by their run. */
  const mine = useRef(new Map<string, { todo: string; words: string; day: string }>());

  const take = useCallback((typed: string) => {
    const words = typed.trim();
    const page = now.current.line;
    if (!page || !lands(words)) return null;
    return (async () => {
      const { today: day, area } = now.current;
      const todo = opResult(await api.op("todo.add", { title: words, said: words, due: day, ...(area ? { area } : {}) })) as { id: string };
      try {
        const run = await page.land(words, { id: `todo:${todo.id}`, title: words.slice(0, 200) });
        mine.current.set(run.id, { todo: todo.id, words, day });
      } catch {
        // Zirma was not reached. The todo is down, and that was the point: nothing is said of the failure, nor of the
        // rules' reading not going in (the todo then stays as typed).
        await quietly(byRules(api, todo.id, words, day), "best-effort");
      }
    })();
  }, [api]);
  const placeAsk = line?.placeAsk;
  // Said again when the language changes: the hint is in it.
  const hint = t("todo.line.hint");
  useEffect(() => placeAsk?.({ hint, take }), [placeAsk, take, hint]);

  useEffect(() => {
    for (const [runId, put] of mine.current) {
      const run = runs.find((candidate) => candidate.id === runId);
      const where = run ? standing(run) : "busy";
      if (!run || where === "busy") continue;
      mine.current.delete(runId);
      const todo = todos.find((candidate) => candidate.id === put.todo);
      // It asks something, or the words were not a todo and its answer is in words: that is the card's to show.
      if (where === "waiting" || !todo) { now.current.line?.showTurn(run.conversationId); continue; }
      if (run.state !== "completed") { void quietly(byRules(api, put.todo, put.words, put.day), "best-effort"); continue; }
      const added = [todo, ...addedBy(receipts[runId], todos).filter((other) => other.id !== todo.id)];
      const undo = () => {
        const waiting = now.current.proposals.filter((proposal) => proposal.runId === runId && proposal.state === "open");
        Promise.all([...added.map((one) => api.op("todo.delete", { id: one.id }).then(opResult)), ...waiting.map((proposal) => api.decline(proposal.id))])
          .then(() => tell.say({ text: t("take.undone") }), (error: unknown) => tell.failed(error));
      };
      tell.say({ text: toldText(added, today), undo });
    }
  }, [runs, todos, receipts, today, api, tell]);

  return useMemo(() => saidOf(runs, proposals, todos, events), [runs, proposals, todos, events]);
}
