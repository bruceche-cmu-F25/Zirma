/** A goal's workbenches and lists (benchBook.ts) in the page: as they are now, and what was done to them here sent to the
 * home node. */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { GoalBench } from "@zirma/module-goals/types";
import { useClient } from "../../client.tsx";
import { useTell } from "../../shell/Tell.tsx";
import { benchesNow, booksVersion, listed, nextOwed, onBooks, type Bench, type GoalBenches } from "./benchBook.ts";
import { sendOwed } from "./benchSend.ts";

export const useBooksVersion = (): number => useSyncExternalStore(onBooks, booksVersion);

export function useBenches(goal: GoalBenches): readonly Bench[] {
  const version = useBooksVersion();
  return useMemo(() => benchesNow(goal), [goal, version]);
}

/** Tried again after this long when it did not go through. */
const AGAIN_MS = 8000;

/** What was done to the goals' workbenches and lists on this device, sent: when it is done, when the goals change, and
 * again after a while when it did not go through: which is said once, until all has. A change let go of is said each time. */
export function useBenchesSent(goals: readonly GoalBenches[]): void {
  const api = useClient();
  const tell = useTell();
  const version = useBooksVersion();
  const [again, setAgain] = useState(0);
  const [said] = useState(() => new Set<string>());
  useEffect(() => { for (const goal of goals) listed(goal); }, [goals]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    for (const { id } of goals) {
      const failed = (error: unknown, letGo: boolean) => {
        if (!letGo && said.has(id)) return;
        if (!letGo) said.add(id);
        tell.failed(error);
      };
      void sendOwed(id, async (op, input) => ((await api.op(op, input)).result ?? {}) as { benches?: GoalBench[] }, failed)
        .then((later) => { if (!nextOwed(id)) said.delete(id); if (later) timer ??= setTimeout(() => setAgain((n) => n + 1), AGAIN_MS); });
    }
    return () => clearTimeout(timer);
  }, [goals, version, again, api, tell, said]);
}
