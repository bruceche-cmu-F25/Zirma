/** What the user does with a goal's workbenches (docs/design/desk.md §17.4): a name given to the two side by side, changed,
 * taken away again; their order. A workbench is only that name: nothing done here touches what is on it. */
import { useMemo, useRef } from "react";
import type { GoalSummary } from "@zirma/module-goals/types";
import { t } from "../../i18n/index.ts";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { benchesNow, doHere, letBenchGo, movedBeside, whenSent } from "./benchBook.ts";
import { newId } from "./benches.ts";
import { useGoalOp } from "./goalOp.ts";
import { middleScope, entriesOf } from "./middle.ts";
import { storeShare, readShare } from "./split.ts";

export interface BenchActs {
  /** 「留作工作台」: these two, called `name`, as wide as they stand now. */
  save(name: string, pair: readonly [string, string]): void;
  rename(id: string, name: string): void;
  /** 「不留了」. */
  drop(id: string, name: string): void;
  /** One archived, back among the others. */
  restore(id: string): void;
  /** One put before or after another. */
  move(id: string, beside: string, edge: "before" | "after"): void;
}

export function useBenchActs(goal: GoalSummary): BenchActs {
  const op = useGoalOp(), act = useAct(), tell = useTell();
  const now = useRef(goal);
  now.current = goal;
  const at = goal.id;
  return useMemo(() => {
    /** Only the home node can put a workbench's page back, so it is asked there at once; made here a moment ago, it is told
     * of it first. */
    const drop = act(async (id: string, name: string, quiet = false) => {
      await whenSent(at);
      const { entry } = await op("goal.bench_remove", { id: at, bench: id });
      letBenchGo(at, id);
      if (!quiet) tell.say({ text: t("bench.dropped", { name }), ...(entry ? { undo: act(async () => { await op("goal.bench_restore", { id: at, entry }); }) } : {}) });
    });
    return {
      save(name, pair) {
        const id = newId();
        storeShare(middleScope(at, id), readShare(middleScope(at)));
        doHere(at, { op: "goal.bench_make", bench: id, name, items: entriesOf(pair) });
        tell.say({ text: t("bench.kept", { name }), undo: () => void drop(id, name, true) });
      },
      rename: (id, name) => doHere(at, { op: "goal.bench_change", bench: id, name }),
      drop: (id, name) => void drop(id, name),
      restore: (id) => doHere(at, { op: "goal.bench_change", bench: id, archived: false }),
      move(id, beside, edge) {
        const all = benchesNow(now.current).map((one) => one.id), next = movedBeside(all, id, beside, edge);
        if (next.join() !== all.join()) doHere(at, { op: "goal.bench_order", benches: next });
      },
    };
  }, [at, op, act, tell]);
}
