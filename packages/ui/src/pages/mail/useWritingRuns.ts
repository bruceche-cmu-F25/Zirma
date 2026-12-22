/** Whether Zirma is writing for something on the page right now (a reply to a message, or a new email). */
import { useState } from "react";
import type { StateResponse } from "@zirma/protocol";
import { runIs } from "@zirma/protocol";
import { VIEW } from "./model.ts";

/** How long a run asked from here counts as going before the state has shown it. */
const UNSEEN_MS = 15_000;

export interface WritingRuns {
  /** `thing` is what the run was asked about from here (a message's key, or COMPOSE); `selection` is what a run
   * asked anywhere would have picked. */
  writing(thing: string, selection: string): boolean;
  /** Takes the run just asked for `thing`, to follow it until the state has caught up. */
  following(thing: string): (runId: string | null) => void;
  runFor(thing: string): string | undefined;
}

export function useWritingRuns(runs: StateResponse["runs"]): WritingRuns {
  const [follow, setFollow] = useState<Record<string, { run: string; at: number }>>({});
  return {
    writing(thing, selection) {
      const followed = follow[thing];
      if (followed) {
        const run = runs.find((candidate) => candidate.id === followed.run);
        if (run ? runIs(run.state, "going") : Date.now() - followed.at < UNSEEN_MS) return true;
      }
      return runs.some((run) => runIs(run.state, "going") && run.context?.view === VIEW && run.context.selection?.id === selection);
    },
    following: (thing) => (runId) => { if (runId) setFollow((now) => ({ ...now, [thing]: { run: runId, at: Date.now() } })); },
    runFor: (thing) => follow[thing]?.run,
  };
}
